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

fn classify_folder(remote_name: &str) -> (&'static str, String, i64) {
    let lower = remote_name.to_lowercase();
    if lower == "inbox" {
        ("inbox", "Inbox".to_string(), 1)
    } else if lower.contains("draft") {
        ("drafts", "Drafts".to_string(), 2)
    } else if lower.contains("sent") {
        ("sent", "Sent Items".to_string(), 3)
    } else if lower.contains("archive") || lower.contains("all mail") {
        ("archive", "Archive".to_string(), 4)
    } else if lower.contains("junk") || lower.contains("spam") {
        ("junk", "Junk Email".to_string(), 5)
    } else if lower.contains("trash") || lower.contains("deleted") || lower.contains("bin") {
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
            let (role, display_name, sort_order) = classify_folder(&remote);
            let fid = db.upsert_folder(account_id, &display_name, &remote, role, sort_order)?;
            if matches!(role, "inbox" | "sent" | "drafts" | "archive" | "junk" | "trash") {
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
            let Some(raw) = fetch.body() else {
                continue;
            };
            let uid = fetch.uid;
            let flags = fetch.flags();
            let is_read = flags.iter().any(|f| matches!(f, Flag::Seen));
            let is_flagged = flags.iter().any(|f| matches!(f, Flag::Flagged));

            let Some(parsed) = MessageParser::default().parse(raw) else {
                continue;
            };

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
                .trim()
                .to_lowercase();

            let body_text = parsed
                .body_text(0)
                .map(|c| c.into_owned())
                .unwrap_or_default();
            let body_html = parsed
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
                // Keep inline DB attachment cache reasonable (<= 8 MB per attachment)
                if bytes.len() <= 8 * 1024 * 1024 {
                    attachments.push(AttachmentPayload {
                        filename,
                        mime_type,
                        content_base64: base64::engine::general_purpose::STANDARD.encode(bytes),
                    });
                }
            }

            if let Ok((saved_id, is_new)) = db.upsert_message_with_status(
                account_id,
                &folder_id,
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
            ) {
                if is_new {
                    total_new += 1;
                    if !is_initial_sync && role == "inbox" && !is_read {
                        new_inbox_messages.push(MessageSummary {
                            id: saved_id,
                            account_id: account_id.clone(),
                            folder_id: folder_id.clone(),
                            remote_uid: uid,
                            message_id: message_id.clone(),
                            thread_id: thread_id.clone(),
                            from_name: from_name.clone(),
                            from_email: from_email.clone(),
                            to: to.clone(),
                            subject: subject.clone(),
                            snippet: snippet.clone(),
                            date_iso: date_iso.clone(),
                            is_read,
                            is_flagged,
                            is_pinned: false,
                            is_focused,
                            has_attachments: !attachments.is_empty(),
                            categories: Vec::new(),
                        });
                    }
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
) -> Result<(), String> {
    let mut session = connect_imap(secrets, oauth_token)?;
    session
        .select(remote_folder)
        .map_err(|e| format!("Failed selecting {remote_folder}: {e}"))?;
    let uid_str = remote_uid.to_string();
    let _ = session.uid_store(&uid_str, "+FLAGS.SILENT (\\Deleted)");
    let _ = session.expunge();
    let _ = session.logout();
    Ok(())
}
