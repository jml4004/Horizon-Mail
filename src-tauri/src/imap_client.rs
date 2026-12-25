use crate::db::Database;
use crate::models::{AccountSecrets, AttachmentPayload, EmailAddress, MessageSummary, SyncResult};
use base64::Engine;
use chrono::Utc;
use imap::types::Flag;
use imap::Authenticator;
use mail_parser::{Address, MessageParser, MimeHeaders};
use rustls::pki_types::ServerName;
use rustls::{ClientConfig, ClientConnection, RootCertStore, StreamOwned};
use std::io::{BufRead, BufReader, Write};
use std::net::TcpStream;
use std::sync::Arc;

type TlsImapStream = StreamOwned<ClientConnection, TcpStream>;

struct XOAuth2Auth {
    user: String,
    access_token: String,
}

impl Authenticator for XOAuth2Auth {
    type Response = String;

    fn process(&self, _data: &[u8]) -> Self::Response {
        format!("user={}\x01auth=Bearer {}\x01\x01", self.user, self.access_token)
    }
}

fn build_tls_config() -> Result<Arc<ClientConfig>, String> {
    let root_store = RootCertStore {
        roots: webpki_roots::TLS_SERVER_ROOTS.to_vec(),
    };
    let config = ClientConfig::builder_with_provider(Arc::new(
        rustls::crypto::ring::default_provider(),
    ))
    .with_safe_default_protocol_versions()
    .map_err(|e| format!("TLS protocol config error: {e}"))?
    .with_root_certificates(root_store)
    .with_no_client_auth();
    Ok(Arc::new(config))
}

fn connect_imap(
    secrets: &AccountSecrets,
    oauth_token: Option<&str>,
) -> Result<imap::Session<TlsImapStream>, String> {
    let a = &secrets.account;
    let tls_config = build_tls_config()?;
    let server_name = ServerName::try_from(a.imap_host.clone())
        .map_err(|e| format!("Invalid IMAP hostname '{}': {e}", a.imap_host))?;

    let tcp = TcpStream::connect((a.imap_host.as_str(), a.imap_port)).map_err(|e| {
        format!(
            "IMAP TCP connection failed ({}:{}): {e}",
            a.imap_host, a.imap_port
        )
    })?;

    let client = if a.imap_security.eq_ignore_ascii_case("starttls") {
        let mut reader = BufReader::new(tcp);
        let mut greeting = String::new();
        reader
            .read_line(&mut greeting)
            .map_err(|e| format!("IMAP STARTTLS greeting error: {e}"))?;
        reader
            .get_mut()
            .write_all(b"A001 STARTTLS\r\n")
            .map_err(|e| format!("IMAP STARTTLS write error: {e}"))?;
        let mut resp = String::new();
        loop {
            resp.clear();
            let n = reader
                .read_line(&mut resp)
                .map_err(|e| format!("IMAP STARTTLS response error: {e}"))?;
            if n == 0 {
                return Err("IMAP server closed connection during STARTTLS".to_string());
            }
            if resp.starts_with("A001 ") {
                if !resp.starts_with("A001 OK") {
                    return Err(format!("IMAP STARTTLS rejected: {}", resp.trim()));
                }
                break;
            }
        }
        let plain_tcp = reader.into_inner();
        let tls_conn = ClientConnection::new(tls_config, server_name)
            .map_err(|e| format!("IMAP STARTTLS handshake init failed: {e}"))?;
        imap::Client::new(StreamOwned::new(tls_conn, plain_tcp))
    } else {
        let tls_conn = ClientConnection::new(tls_config, server_name)
            .map_err(|e| format!("IMAP TLS handshake init failed: {e}"))?;
        let mut c = imap::Client::new(StreamOwned::new(tls_conn, tcp));
        c.read_greeting().map_err(|e| {
            format!(
                "IMAP TLS greeting failed ({}:{}): {e}",
                a.imap_host, a.imap_port
            )
        })?;
        c
    };

    if a.auth_type == "oauth2" {
        let token = oauth_token.ok_or_else(|| "Missing OAuth2 access token".to_string())?;
        let auth = XOAuth2Auth {
            user: a.email.clone(),
            access_token: token.to_string(),
        };
        client
            .authenticate("XOAUTH2", &auth)
            .map_err(|(e, _)| format!("IMAP XOAUTH2 authentication failed: {e}"))
    } else {
        let pass = secrets
            .password
            .as_deref()
            .ok_or_else(|| "Missing password for IMAP account".to_string())?;
        client
            .login(&a.email, pass)
            .map_err(|(e, _)| format!("IMAP login failed: {e}"))
    }
}

pub fn test_imap_connection(secrets: &AccountSecrets, oauth_token: Option<&str>) -> Result<(), String> {
    let mut session = connect_imap(secrets, oauth_token)?;
    let _ = session.logout();
    Ok(())
}

fn classify_folder(remote_name: &str, attrs: &[imap::types::NameAttribute<'_>]) -> (&'static str, String, i64) {
    // 1. Check IMAP RFC 6154 SPECIAL-USE attributes first (works for Gmail/Outlook in any language)
    for attr in attrs {
        let dbg = format!("{attr:?}").to_lowercase();
        if dbg.contains("trash") {
            return ("trash", "Deleted Items".to_string(), 6);
        }
        if dbg.contains("junk") || dbg.contains("spam") {
            return ("junk", "Junk Email".to_string(), 5);
        }
        if dbg.contains("drafts") {
            return ("drafts", "Drafts".to_string(), 2);
        }
        if dbg.contains("sent") {
            return ("sent", "Sent Items".to_string(), 3);
        }
        if dbg.contains("archive") || dbg.contains("all") {
            return ("archive", "Archive".to_string(), 4);
        }
    }

    // 2. Fallback to folder name heuristics (including common international Gmail/IMAP names)
    let lower = remote_name.to_lowercase();
    if lower == "inbox" {
        ("inbox", "Inbox".to_string(), 1)
    } else if lower.contains("draft") || lower.contains("brouillon") || lower.contains("borrador") {
        ("drafts", "Drafts".to_string(), 2)
    } else if lower.contains("sent") || lower.contains("envoy") || lower.contains("enviado") {
        ("sent", "Sent Items".to_string(), 3)
    } else if lower.contains("archive") || lower.contains("all mail") || lower.contains("tous les messages") {
        ("archive", "Archive".to_string(), 4)
    } else if lower.contains("junk") || lower.contains("spam") || lower.contains("indésirable") || lower.contains("indesirable") {
        ("junk", "Junk Email".to_string(), 5)
    } else if lower.contains("trash")
        || lower.contains("deleted")
        || lower.contains("bin")
        || lower.contains("corbeille")
        || lower.contains("papelera")
        || lower.contains("papierkorb")
        || lower.contains("cestino")
    {
        ("trash", "Deleted Items".to_string(), 6)
    } else {
        let display = remote_name
            .rsplit(['/', '.'])
            .next()
            .unwrap_or(remote_name)
            .to_string();
        ("custom", display, 50)
    }
}

fn extract_addresses(addr: Option<&Address<'_>>) -> Vec<EmailAddress> {
    let Some(address) = addr else {
        return Vec::new();
    };
    address
        .iter()
        .filter_map(|a| {
            let email = a.address()?.to_string();
            let name = a
                .name()
                .map(|n| n.to_string())
                .filter(|n| !n.is_empty())
                .unwrap_or_else(|| email.clone());
            Some(EmailAddress { name, email })
        })
        .collect()
}

fn infer_focused(from_email: &str, subject: &str) -> bool {
    let lower_from = from_email.to_lowercase();
    let lower_subj = subject.to_lowercase();
    let bulk_markers = [
        "noreply",
        "no-reply",
        "newsletter",
        "notifications@",
        "digest",
        "promo",
        "marketing",
        "unsubscribe",
    ];
    !bulk_markers
        .iter()
        .any(|m| lower_from.contains(m) || lower_subj.contains(m))
}

fn build_snippet(body_text: &str, body_html: &str) -> String {
    let source = if !body_text.trim().is_empty() {
        body_text.to_string()
    } else {
        // Lightweight tag strip for snippet generation
        let mut out = String::with_capacity(body_html.len().min(300));
        let mut in_tag = false;
        for ch in body_html.chars() {
            match ch {
                '<' => in_tag = true,
                '>' => {
                    in_tag = false;
                    out.push(' ');
                }
                _ if !in_tag => out.push(ch),
                _ => {}
            }
            if out.len() > 260 {
                break;
            }
        }
        out
    };
    let compact: String = source.split_whitespace().collect::<Vec<_>>().join(" ");
    compact.chars().take(160).collect()
}

fn extract_unsubscribe_url(parsed: &mail_parser::Message<'_>) -> Option<String> {
    let raw = parsed.header_raw("List-Unsubscribe")?;
    let mut http_candidate: Option<String> = None;
    let mut mailto_candidate: Option<String> = None;
    for part in raw.split(',') {
        let cleaned = part
            .trim()
            .trim_start_matches('<')
            .trim_end_matches('>')
            .trim();
        let lower = cleaned.to_lowercase();
        if (lower.starts_with("https://") || lower.starts_with("http://"))
            && http_candidate.is_none()
        {
            http_candidate = Some(cleaned.to_string());
        } else if lower.starts_with("mailto:") && mailto_candidate.is_none() {
            mailto_candidate = Some(cleaned.to_string());
        }
    }
    http_candidate.or(mailto_candidate)
}

fn ingest_imap_fetch(
    db: &Database,
    account_id: &str,
    folder_id: &str,
    role: &str,
    is_initial_sync: bool,
    fetch: &imap::types::Fetch,
) -> Option<(bool, Option<MessageSummary>)> {
    let raw = fetch.body()?;
    let uid = fetch.uid;
    if let Some(u) = uid {
        if db.is_remote_uid_suppressed(folder_id, u).unwrap_or(false) {
            return None;
        }
    }
    let flags = fetch.flags();
    let is_read = flags.iter().any(|f| matches!(f, Flag::Seen));
    let is_flagged = flags.iter().any(|f| matches!(f, Flag::Flagged));

    let parsed = MessageParser::default().parse(raw)?;

    let from_list = extract_addresses(parsed.from());
    let (from_name, from_email) = from_list
        .first()
        .map(|a| (a.name.clone(), a.email.clone()))
        .unwrap_or_else(|| ("Unknown Sender".to_string(), "unknown@invalid".to_string()));

    let to = extract_addresses(parsed.to());
    let cc = extract_addresses(parsed.cc());
    let subject = parsed
        .subject()
        .map(|s| s.to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "(No subject)".to_string());
    let message_id = parsed.message_id().map(|s| s.to_string());
    let thread_id = subject
        .trim_start_matches("Re:")
        .trim_start_matches("RE:")
        .trim_start_matches("Fwd:")
        .trim_start_matches("FWD:")
        .trim()
        .to_lowercase();

    let body_text = parsed
        .body_text(0)
        .map(|c| c.into_owned())
        .unwrap_or_default();
    let mut body_html = parsed
        .body_html(0)
        .map(|c| c.into_owned())
        .unwrap_or_else(|| {
            let escaped = body_text
                .replace('&', "&amp;")
                .replace('<', "&lt;")
                .replace('>', "&gt;")
                .replace('\n', "<br/>");
            format!("<div style=\"font-family:'Segoe UI',system-ui,sans-serif;white-space:pre-wrap;\">{escaped}</div>")
        });

    let unsubscribe_url = extract_unsubscribe_url(&parsed);
    let mut ics_raw: Option<String> = None;

    // Resolve inline cid: images into data: URIs and capture any text/calendar invite part
    for part in &parsed.parts {
        let mime_type = part
            .content_type()
            .map(|ct| match ct.subtype() {
                Some(sub) => format!("{}/{sub}", ct.ctype()),
                None => ct.ctype().to_string(),
            })
            .unwrap_or_else(|| "application/octet-stream".to_string());
        let mime_lower = mime_type.to_lowercase();
        let bytes = part.contents();

        if ics_raw.is_none() && mime_lower.contains("text/calendar") {
            if let Ok(text) = std::str::from_utf8(bytes) {
                if text.contains("BEGIN:VEVENT") {
                    ics_raw = Some(text.to_string());
                }
            }
        }

        if let Some(cid_raw) = part.content_id() {
            let cid = cid_raw.trim().trim_start_matches('<').trim_end_matches('>');
            if !cid.is_empty() && mime_lower.starts_with("image/") && bytes.len() <= 2 * 1024 * 1024 {
                let data_uri = format!(
                    "data:{mime_type};base64,{}",
                    base64::engine::general_purpose::STANDARD.encode(bytes)
                );
                let needle = format!("cid:{cid}");
                if body_html.contains(&needle) {
                    body_html = body_html.replace(&needle, &data_uri);
                }
            }
        }
    }

    let snippet = build_snippet(&body_text, &body_html);
    let date_iso = parsed
        .date()
        .map(|d| d.to_rfc3339())
        .unwrap_or_else(|| Utc::now().to_rfc3339());
    let is_focused = infer_focused(&from_email, &subject);

    let mut attachments = Vec::new();
    for part in parsed.attachments() {
        let filename = part
            .attachment_name()
            .unwrap_or("attachment.bin")
            .to_string();
        let mime_type = part
            .content_type()
            .map(|ct| match ct.subtype() {
                Some(sub) => format!("{}/{sub}", ct.ctype()),
                None => ct.ctype().to_string(),
            })
            .unwrap_or_else(|| "application/octet-stream".to_string());
        let bytes = part.contents();
        if ics_raw.is_none()
            && (filename.to_lowercase().ends_with(".ics")
                || mime_type.to_lowercase().contains("text/calendar"))
        {
            if let Ok(text) = std::str::from_utf8(bytes) {
                if text.contains("BEGIN:VEVENT") {
                    ics_raw = Some(text.to_string());
                }
            }
        }
        // Keep inline DB attachment cache reasonable (<= 8 MB per attachment)
        if bytes.len() <= 8 * 1024 * 1024 {
            attachments.push(AttachmentPayload {
                filename,
                mime_type,
                content_base64: base64::engine::general_purpose::STANDARD.encode(bytes),
            });
        }
    }

    let Ok((saved_id, is_new)) = db.upsert_message_with_status(
        account_id,
        folder_id,
        uid,
        message_id.as_deref(),
        &thread_id,
        &from_name,
        &from_email,
        &to,
        &cc,
        &[],
        &subject,
        &snippet,
        &body_html,
        &body_text,
        &date_iso,
        is_read,
        is_flagged,
        false,
        is_focused,
        &[],
        &attachments,
    ) else {
        return None;
    };

    let _ = db.set_message_extras(&saved_id, unsubscribe_url.as_deref(), ics_raw.as_deref());

    let notify_summary = if is_new && !is_initial_sync && role == "inbox" && !is_read {
        Some(MessageSummary {
            id: saved_id,
            account_id: account_id.to_string(),
            folder_id: folder_id.to_string(),
            remote_uid: uid,
            message_id,
            thread_id,
            from_name,
            from_email,
            to,
            subject,
            snippet,
            date_iso,
            is_read,
            is_flagged,
            is_pinned: false,
            is_focused,
            has_attachments: !attachments.is_empty(),
            categories: Vec::new(),
            snoozed_until: None,
            thread_count: 1,
        })
    } else {
        None
    };

    Some((is_new, notify_summary))
}

pub fn sync_imap_account(
    db: &Database,
    secrets: &AccountSecrets,
    oauth_token: Option<&str>,
    max_per_folder: u32,
) -> Result<SyncResult, String> {
    let account_id = &secrets.account.id;
    let is_initial_sync = secrets.account.last_synced_at.is_none();
    let mut session = connect_imap(secrets, oauth_token)?;

    // Discover remote folders
    let mut folder_targets: Vec<(String, String, &'static str)> = Vec::new();
    if let Ok(names) = session.list(Some(""), Some("*")) {
        for item in names.iter() {
            let remote = item.name().to_string();
            if remote.eq_ignore_ascii_case("[Gmail]") {
                continue;
            }
            let (role, display_name, sort_order) = classify_folder(&remote, item.attributes());
            let fid = db.upsert_folder(account_id, &display_name, &remote, role, sort_order)?;
            if matches!(
                role,
                "inbox" | "sent" | "drafts" | "archive" | "junk" | "trash" | "custom"
            ) {
                folder_targets.push((fid, remote, role));
            }
        }
    }

    if folder_targets.is_empty() {
        let fid = db.upsert_folder(account_id, "Inbox", "INBOX", "inbox", 1)?;
        folder_targets.push((fid, "INBOX".to_string(), "inbox"));
    }

    let mut total_new = 0usize;
    let mut synced_folders = 0usize;
    let mut new_inbox_messages: Vec<MessageSummary> = Vec::new();

    for (folder_id, remote_name, role) in folder_targets {
        let Ok(mailbox) = session.select(&remote_name) else {
            continue;
        };
        synced_folders += 1;
        let exists = mailbox.exists;
        if exists == 0 {
            continue;
        }
        let start = exists.saturating_sub(max_per_folder.saturating_sub(1)).max(1);
        let range = format!("{start}:{exists}");

        let Ok(fetches) = session.fetch(&range, "(UID FLAGS BODY.PEEK[])") else {
            continue;
        };

        for fetch in fetches.iter() {
            if let Some((is_new, maybe_notify)) =
                ingest_imap_fetch(db, account_id, &folder_id, role, is_initial_sync, fetch)
            {
                if is_new {
                    total_new += 1;
                }
                if let Some(summary) = maybe_notify {
                    new_inbox_messages.push(summary);
                }
            }
        }
    }

    let _ = session.logout();
    db.update_account_last_synced(account_id)?;

    Ok(SyncResult {
        account_id: account_id.clone(),
        new_messages: total_new,
        synced_folders,
        status_message: if total_new == 0 {
            format!("Synced {synced_folders} folders — up to date.")
        } else {
            format!("Synced {synced_folders} folders ({total_new} new messages).")
        },
        new_inbox_messages,
    })
}

pub fn load_older_folder_messages(
    db: &Database,
    secrets: &AccountSecrets,
    oauth_token: Option<&str>,
    folder_id: &str,
    remote_folder: &str,
    role: &str,
    batch_size: usize,
) -> Result<usize, String> {
    let oldest_uid = db.get_oldest_remote_uid(folder_id)?;
    let mut session = connect_imap(secrets, oauth_token)?;
    let mailbox = session
        .select(remote_folder)
        .map_err(|e| format!("Failed selecting {remote_folder}: {e}"))?;
    if mailbox.exists == 0 {
        let _ = session.logout();
        return Ok(0);
    }

    let mut target_uids: Vec<u32> = match oldest_uid {
        Some(uid) if uid > 1 => {
            let query = format!("UID 1:{}", uid - 1);
            session
                .uid_search(&query)
                .map(|set| set.into_iter().collect())
                .unwrap_or_default()
        }
        Some(_) => Vec::new(),
        None => session
            .uid_search("ALL")
            .map(|set| set.into_iter().collect())
            .unwrap_or_default(),
    };

    target_uids.sort_unstable();
    let take_count = batch_size.min(target_uids.len());
    if take_count == 0 {
        let _ = session.logout();
        return Ok(0);
    }
    let slice = &target_uids[target_uids.len() - take_count..];
    let uid_list: String = slice
        .iter()
        .map(|u| u.to_string())
        .collect::<Vec<_>>()
        .join(",");

    let fetches = session
        .uid_fetch(&uid_list, "(UID FLAGS BODY.PEEK[])")
        .map_err(|e| format!("IMAP fetch older messages failed: {e}"))?;

    let mut loaded = 0usize;
    for fetch in fetches.iter() {
        if let Some((is_new, _)) =
            ingest_imap_fetch(db, &secrets.account.id, folder_id, role, true, fetch)
        {
            if is_new {
                loaded += 1;
            }
        }
    }
    let _ = session.logout();
    Ok(loaded)
}

pub fn empty_remote_folder(
    secrets: &AccountSecrets,
    oauth_token: Option<&str>,
    remote_folder: &str,
) -> Result<(), String> {
    let mut session = connect_imap(secrets, oauth_token)?;
    let mailbox = session
        .select(remote_folder)
        .map_err(|e| format!("Failed selecting {remote_folder}: {e}"))?;
    if mailbox.exists > 0 {
        let range = format!("1:{}", mailbox.exists);
        let _ = session.store(&range, "+FLAGS.SILENT (\\Deleted)");
        let _ = session.expunge();
    }
    let _ = session.logout();
    Ok(())
}

pub fn create_remote_folder(
    secrets: &AccountSecrets,
    oauth_token: Option<&str>,
    folder_name: &str,
) -> Result<(), String> {
    let mut session = connect_imap(secrets, oauth_token)?;
    session
        .create(folder_name)
        .map_err(|e| format!("Failed creating IMAP folder '{folder_name}': {e}"))?;
    let _ = session.logout();
    Ok(())
}

pub fn update_remote_flags(
    secrets: &AccountSecrets,
    oauth_token: Option<&str>,
    remote_folder: &str,
    remote_uid: u32,
    is_read: Option<bool>,
    is_flagged: Option<bool>,
) -> Result<(), String> {
    let mut session = connect_imap(secrets, oauth_token)?;
    session
        .select(remote_folder)
        .map_err(|e| format!("Failed selecting {remote_folder}: {e}"))?;
    let uid_str = remote_uid.to_string();
    if let Some(read) = is_read {
        let query = if read { "+FLAGS.SILENT (\\Seen)" } else { "-FLAGS.SILENT (\\Seen)" };
        let _ = session.uid_store(&uid_str, query);
    }
    if let Some(flagged) = is_flagged {
        let query = if flagged {
            "+FLAGS.SILENT (\\Flagged)"
        } else {
            "-FLAGS.SILENT (\\Flagged)"
        };
        let _ = session.uid_store(&uid_str, query);
    }
    let _ = session.logout();
    Ok(())
}

pub fn move_remote_message(
    secrets: &AccountSecrets,
    oauth_token: Option<&str>,
    source_folder: &str,
    target_folder: &str,
    remote_uid: u32,
) -> Result<(), String> {
    if source_folder == target_folder {
        return Ok(());
    }
    let mut session = connect_imap(secrets, oauth_token)?;
    session
        .select(source_folder)
        .map_err(|e| format!("Failed selecting {source_folder}: {e}"))?;
    let uid_str = remote_uid.to_string();
    if session.uid_mv(&uid_str, target_folder).is_err() {
        session
            .uid_copy(&uid_str, target_folder)
            .map_err(|e| format!("IMAP UID COPY failed: {e}"))?;
        let _ = session.uid_store(&uid_str, "+FLAGS.SILENT (\\Deleted)");
        let _ = session.expunge();
    }
    let _ = session.logout();
    Ok(())
}

pub fn delete_remote_message_permanently(
    secrets: &AccountSecrets,
    oauth_token: Option<&str>,
    remote_folder: &str,
    remote_uid: u32,
    trash_folder: Option<&str>,
    message_id_header: Option<&str>,
) -> Result<(), String> {
    let mut session = connect_imap(secrets, oauth_token)?;
    let is_gmail = secrets.account.imap_host.to_lowercase().contains("gmail")
        || secrets.account.imap_host.to_lowercase().contains("googlemail");
    let uid_str = remote_uid.to_string();

    // On Gmail IMAP, flagging \Deleted + EXPUNGE in INBOX only archives the message
    // into All Mail. To permanently delete from Gmail, move it to [Gmail]/Trash first
    // and then expunge it inside Trash.
    if is_gmail {
        if let Some(trash_name) = trash_folder {
            if !remote_folder.eq_ignore_ascii_case(trash_name) {
                session
                    .select(remote_folder)
                    .map_err(|e| format!("Failed selecting {remote_folder}: {e}"))?;
                if session.uid_mv(&uid_str, trash_name).is_err() {
                    let _ = session.uid_copy(&uid_str, trash_name);
                    let _ = session.uid_store(&uid_str, "+FLAGS.SILENT (\\Deleted)");
                    let _ = session.expunge();
                }
                if let Some(mid) = message_id_header.filter(|s| !s.trim().is_empty()) {
                    if session.select(trash_name).is_ok() {
                        let safe_mid = mid.replace('"', "");
                        if let Ok(uids) =
                            session.uid_search(format!("HEADER Message-ID \"{safe_mid}\""))
                        {
                            if !uids.is_empty() {
                                let list: String = uids
                                    .into_iter()
                                    .map(|u| u.to_string())
                                    .collect::<Vec<_>>()
                                    .join(",");
                                let _ = session.uid_store(&list, "+FLAGS.SILENT (\\Deleted)");
                                let _ = session.expunge();
                            }
                        }
                    }
                }
                let _ = session.logout();
                return Ok(());
            }
        }
    }

    session
        .select(remote_folder)
        .map_err(|e| format!("Failed selecting {remote_folder}: {e}"))?;
    let _ = session.uid_store(&uid_str, "+FLAGS.SILENT (\\Deleted)");
    let _ = session.expunge();
    let _ = session.logout();
    Ok(())
}
