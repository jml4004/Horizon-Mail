use crate::db::Database;
use crate::imap_client;
use crate::models::{
    Account, AccountSecrets, AddImapAccountInput, AppSettings, AttachmentPayload, CalendarEvent,
    ComposeEmailInput, Contact, EmailAddress, Folder, MessageDetail, MessageFilter, MessageSummary,
    SaveCalendarEventInput, SaveContactInput, StartOAuthInput, SyncResult, UpdateCheckResult,
};
use crate::oauth;
use crate::smtp_client;
use base64::Engine;
use chrono::{Duration, Utc};
use serde_json::Value;
use std::sync::Arc;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;
use uuid::Uuid;

pub struct AppState {
    pub db: Arc<Database>,
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    state.db.get_settings()
}

#[tauri::command]
pub fn save_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    state.db.save_settings(&settings)
}

#[tauri::command]
pub fn list_accounts(state: State<'_, AppState>) -> Result<Vec<Account>, String> {
    state.db.list_accounts()
}

#[tauri::command]
pub async fn add_imap_account(
    state: State<'_, AppState>,
    input: AddImapAccountInput,
) -> Result<Account, String> {
    let color = input
        .color
        .clone()
        .filter(|c| !c.is_empty())
        .unwrap_or_else(|| {
            if input.provider == "google" {
                "#D13438".to_string()
            } else {
                "#107C10".to_string()
            }
        });

    let secrets = AccountSecrets {
        account: Account {
            id: Uuid::new_v4().to_string(),
            provider: input.provider,
            display_name: input.display_name.trim().to_string(),
            email: input.email.trim().to_string(),
            imap_host: input.imap_host.trim().to_string(),
            imap_port: input.imap_port,
            imap_security: input.imap_security,
            smtp_host: input.smtp_host.trim().to_string(),
            smtp_port: input.smtp_port,
            smtp_security: input.smtp_security,
            auth_type: "password".to_string(),
            color,
            is_default: false,
            last_synced_at: None,
            signature_html: String::new(),
        },
        password: Some(input.password),
        access_token: None,
        refresh_token: None,
        token_expires_at: None,
    };

    // Verify IMAP credentials before persisting
    let verify_secrets = secrets.clone();
    tokio::task::spawn_blocking(move || imap_client::test_imap_connection(&verify_secrets, None))
        .await
        .map_err(|e| format!("Task join error: {e}"))??;

    state.db.insert_account(&secrets)?;
    state.db.ensure_default_folders(&secrets.account.id)?;

    // Run initial sync
    let db = state.db.clone();
    let sync_secrets = secrets.clone();
    let _ = tokio::task::spawn_blocking(move || {
        imap_client::sync_imap_account(&db, &sync_secrets, None, 40)
    })
    .await;

    Ok(secrets.account)
}

#[tauri::command]
pub async fn start_oauth_signin(
    app: AppHandle,
    state: State<'_, AppState>,
    input: StartOAuthInput,
) -> Result<Account, String> {
    let app_clone = app.clone();
    let secrets = oauth::run_oauth_signin(input, move |url| {
        app_clone
            .opener()
            .open_url(url, None::<&str>)
            .map_err(|e| format!("Could not open system browser for OAuth: {e}"))
    })
    .await?;

    state.db.insert_account(&secrets)?;
    state.db.ensure_default_folders(&secrets.account.id)?;

    // Perform initial IMAP sync in background blocking pool
    let db = state.db.clone();
    let token = secrets.access_token.clone();
    let sync_secrets = secrets.clone();
    let _ = tokio::task::spawn_blocking(move || {
        imap_client::sync_imap_account(&db, &sync_secrets, token.as_deref(), 40)
    })
    .await;

    Ok(secrets.account)
}

#[tauri::command]
pub fn delete_account(state: State<'_, AppState>, account_id: String) -> Result<(), String> {
    state.db.delete_account(&account_id)
}

#[tauri::command]
pub fn update_account_signature(
    state: State<'_, AppState>,
    account_id: String,
    signature_html: String,
) -> Result<(), String> {
    state
        .db
        .update_account_signature(&account_id, &signature_html)
}

#[tauri::command]
pub fn update_account_profile(
    state: State<'_, AppState>,
    account_id: String,
    display_name: String,
    color: String,
) -> Result<Account, String> {
    state
        .db
        .update_account_profile(&account_id, &display_name, &color)
}

#[tauri::command]
pub async fn sync_account(
    state: State<'_, AppState>,
    account_id: String,
) -> Result<SyncResult, String> {
    let secrets = state.db.get_account_secrets(&account_id)?;
    if secrets.account.auth_type == "demo" {
        state.db.update_account_last_synced(&account_id)?;
        return Ok(SyncResult {
            account_id,
            new_messages: 0,
            synced_folders: 6,
            status_message: "Demo account is up to date.".to_string(),
            new_inbox_messages: Vec::new(),
        });
    }

    let oauth_token = if secrets.account.auth_type == "oauth2" {
        Some(oauth::ensure_valid_access_token(&state.db, &secrets).await?)
    } else {
        None
    };

    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        imap_client::sync_imap_account(&db, &secrets, oauth_token.as_deref(), 40)
    })
    .await
    .map_err(|e| format!("Sync task failed: {e}"))?
}

#[tauri::command]
pub fn list_folders(
    state: State<'_, AppState>,
    account_id: Option<String>,
) -> Result<Vec<Folder>, String> {
    state.db.list_folders(account_id.as_deref())
}

#[tauri::command]
pub fn list_messages(
    state: State<'_, AppState>,
    filter: MessageFilter,
) -> Result<Vec<MessageSummary>, String> {
    state.db.list_messages(&filter)
}

#[tauri::command]
pub fn get_message_detail(
    state: State<'_, AppState>,
    message_id: String,
) -> Result<MessageDetail, String> {
    state.db.get_message_detail(&message_id)
}

#[tauri::command]
pub fn get_attachment_data(
    state: State<'_, AppState>,
    attachment_id: String,
) -> Result<(String, String, String), String> {
    state.db.get_attachment_content(&attachment_id)
}

#[tauri::command]
pub fn save_attachment_to_downloads(
    app: AppHandle,
    state: State<'_, AppState>,
    attachment_id: String,
) -> Result<String, String> {
    let (raw_name, _mime, b64) = state.db.get_attachment_content(&attachment_id)?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64.trim())
        .map_err(|e| format!("Failed decoding attachment data: {e}"))?;

    let safe_name: String = raw_name
        .replace('\\', "/")
        .rsplit('/')
        .next()
        .unwrap_or("attachment")
        .trim()
        .trim_start_matches('.')
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | ' ' | '(' | ')') {
                c
            } else {
                '_'
            }
        })
        .take(180)
        .collect();
    let final_name = if safe_name.is_empty() {
        "attachment".to_string()
    } else {
        safe_name
    };

    let download_dir = app
        .path()
        .download_dir()
        .or_else(|_| app.path().document_dir())
        .or_else(|_| app.path().app_data_dir())
        .map_err(|e| format!("Unable to resolve Downloads directory: {e}"))?;
    std::fs::create_dir_all(&download_dir)
        .map_err(|e| format!("Unable to create Downloads directory: {e}"))?;

    let mut target = download_dir.join(&final_name);
    if target.exists() {
        let stem = std::path::Path::new(&final_name)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("attachment");
        let ext = std::path::Path::new(&final_name)
            .extension()
            .and_then(|s| s.to_str());
        for idx in 1..1000 {
            let candidate = match ext {
                Some(e) => format!("{stem} ({idx}).{e}"),
                None => format!("{stem} ({idx})"),
            };
            let p = download_dir.join(candidate);
            if !p.exists() {
                target = p;
                break;
            }
        }
    }

    std::fs::write(&target, &bytes)
        .map_err(|e| format!("Failed writing attachment to {}: {e}", target.display()))?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
pub fn get_message_attachments(
    state: State<'_, AppState>,
    message_id: String,
) -> Result<Vec<AttachmentPayload>, String> {
    state.db.get_message_attachments_payloads(&message_id)
}

#[tauri::command]
pub async fn update_message_flags(
    state: State<'_, AppState>,
    message_id: String,
    is_read: Option<bool>,
    is_flagged: Option<bool>,
    is_pinned: Option<bool>,
    is_focused: Option<bool>,
) -> Result<(), String> {
    state
        .db
        .update_message_flags(&message_id, is_read, is_flagged, is_pinned, is_focused)?;

    // Mirror Read/Flagged updates back to IMAP for live accounts
    if is_read.is_some() || is_flagged.is_some() {
        if let Ok(detail) = state.db.get_message_detail(&message_id) {
            if let Some(uid) = detail.summary.remote_uid {
                if let Ok(secrets) = state.db.get_account_secrets(&detail.summary.account_id) {
                    if secrets.account.auth_type != "demo" {
                        if let Ok(folder) = state.db.get_folder(&detail.summary.folder_id) {
                            let token = if secrets.account.auth_type == "oauth2" {
                                oauth::ensure_valid_access_token(&state.db, &secrets)
                                    .await
                                    .ok()
                            } else {
                                None
                            };
                            let remote_name = folder.remote_name;
                            let _ = tokio::task::spawn_blocking(move || {
                                imap_client::update_remote_flags(
                                    &secrets,
                                    token.as_deref(),
                                    &remote_name,
                                    uid,
                                    is_read,
                                    is_flagged,
                                )
                            })
                            .await;
                        }
                    }
                }
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn move_message(
    state: State<'_, AppState>,
    message_id: String,
    target_folder_id: String,
) -> Result<(), String> {
    let detail = state.db.get_message_detail(&message_id)?;
    let source_folder = state.db.get_folder(&detail.summary.folder_id)?;
    let target_folder = state.db.get_folder(&target_folder_id)?;

    state.db.move_message(&message_id, &target_folder_id)?;

    if let Some(uid) = detail.summary.remote_uid {
        if let Ok(secrets) = state.db.get_account_secrets(&detail.summary.account_id) {
            if secrets.account.auth_type != "demo" {
                let token = if secrets.account.auth_type == "oauth2" {
                    oauth::ensure_valid_access_token(&state.db, &secrets)
                        .await
                        .ok()
                } else {
                    None
                };
                let src_remote = source_folder.remote_name;
                let dst_remote = target_folder.remote_name;
                let _ = tokio::task::spawn_blocking(move || {
                    imap_client::move_remote_message(
                        &secrets,
                        token.as_deref(),
                        &src_remote,
                        &dst_remote,
                        uid,
                    )
                })
                .await;
            }
        }
    }
    Ok(())
}

/// Moves a message to Trash or permanently deletes it according to `settings.delete_behavior`
/// (`"trash"` | `"server_permanent"` | `"local_only"`).
/// Returns `true` if permanently deleted, `false` if moved to Deleted Items.
#[tauri::command]
pub async fn delete_message(
    state: State<'_, AppState>,
    message_id: String,
) -> Result<bool, String> {
    let settings = state.db.get_settings()?;
    let behavior = settings.delete_behavior.as_str();
    let detail = state.db.get_message_detail(&message_id)?;
    let current_folder = state.db.get_folder(&detail.summary.folder_id)?;
    let maybe_trash = state
        .db
        .find_folder_by_role(&detail.summary.account_id, "trash")?;

    let permanent = behavior == "server_permanent"
        || current_folder.role == "trash"
        || maybe_trash.is_none();

    if permanent {
        state.db.delete_message_permanently(&message_id)?;
    } else if let Some(ref trash) = maybe_trash {
        state.db.move_message(&message_id, &trash.id)?;
    }

    if let Some(uid) = detail.summary.remote_uid {
        if behavior == "local_only" {
            // Keep copy on server, but remember not to re-download this UID during future syncs
            let _ = state.db.suppress_remote_uid(
                &detail.summary.account_id,
                &current_folder.id,
                uid,
            );
            return Ok(permanent);
        }

        if let Ok(secrets) = state.db.get_account_secrets(&detail.summary.account_id) {
            if secrets.account.auth_type != "demo" {
                let token = if secrets.account.auth_type == "oauth2" {
                    oauth::ensure_valid_access_token(&state.db, &secrets)
                        .await
                        .ok()
                } else {
                    None
                };
                let src_remote = current_folder.remote_name;
                let trash_remote = maybe_trash.map(|t| t.remote_name);
                let msg_id_hdr = detail.summary.message_id.clone();
                let _ = tokio::task::spawn_blocking(move || {
                    if permanent {
                        imap_client::delete_remote_message_permanently(
                            &secrets,
                            token.as_deref(),
                            &src_remote,
                            uid,
                            trash_remote.as_deref(),
                            msg_id_hdr.as_deref(),
                        )
                    } else if let Some(dst_remote) = trash_remote {
                        imap_client::move_remote_message(
                            &secrets,
                            token.as_deref(),
                            &src_remote,
                            &dst_remote,
                            uid,
                        )
                    } else {
                        Ok(())
                    }
                })
                .await;
            }
        }
    }

    Ok(permanent)
}

#[tauri::command]
pub async fn send_email(
    state: State<'_, AppState>,
    input: ComposeEmailInput,
) -> Result<String, String> {
    if input.to.is_empty() && input.cc.is_empty() && input.bcc.is_empty() {
        return Err("Please add at least one recipient.".to_string());
    }
    let secrets = state.db.get_account_secrets(&input.account_id)?;

    if secrets.account.auth_type != "demo" {
        let token = if secrets.account.auth_type == "oauth2" {
            Some(oauth::ensure_valid_access_token(&state.db, &secrets).await?)
        } else {
            None
        };
        let send_secrets = secrets.clone();
        let send_input = input.clone();
        tokio::task::spawn_blocking(move || {
            smtp_client::send_smtp_email(&send_secrets, token.as_deref(), &send_input)
        })
        .await
        .map_err(|e| format!("SMTP task failed: {e}"))??;
    }

    // Store copy in Sent Items
    let sent_folder = match state.db.find_folder_by_role(&input.account_id, "sent")? {
        Some(f) => f.id,
        None => state
            .db
            .upsert_folder(&input.account_id, "Sent Items", "Sent", "sent", 3)?,
    };

    let map_addrs = |items: &[String]| -> Vec<EmailAddress> {
        items
            .iter()
            .filter(|s| !s.trim().is_empty())
            .map(|e| EmailAddress {
                name: e.trim().to_string(),
                email: e.trim().to_string(),
            })
            .collect()
    };

    let snippet: String = input
        .body_text
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(160)
        .collect();

    let msg_id = state.db.insert_message(
        &input.account_id,
        &sent_folder,
        None,
        Some(&format!("<{}@horizon-mail.local>", Uuid::new_v4())),
        &input.subject.to_lowercase(),
        &secrets.account.display_name,
        &secrets.account.email,
        &map_addrs(&input.to),
        &map_addrs(&input.cc),
        &map_addrs(&input.bcc),
        if input.subject.trim().is_empty() {
            "(No subject)"
        } else {
            input.subject.trim()
        },
        &snippet,
        &input.body_html,
        &input.body_text,
        &Utc::now().to_rfc3339(),
        true,
        false,
        false,
        true,
        &[],
        &input.attachments,
    )?;

    if let Some(draft_id) = input.draft_id.as_deref().filter(|s| !s.is_empty()) {
        let _ = state.db.delete_message_permanently(draft_id);
    }

    Ok(msg_id)
}

#[tauri::command]
pub fn save_draft(
    state: State<'_, AppState>,
    input: ComposeEmailInput,
) -> Result<String, String> {
    let secrets = state.db.get_account_secrets(&input.account_id)?;
    let drafts_folder = match state.db.find_folder_by_role(&input.account_id, "drafts")? {
        Some(f) => f.id,
        None => state
            .db
            .upsert_folder(&input.account_id, "Drafts", "Drafts", "drafts", 2)?,
    };

    if let Some(old_draft) = input.draft_id.as_deref().filter(|s| !s.is_empty()) {
        let _ = state.db.delete_message_permanently(old_draft);
    }

    let map_addrs = |items: &[String]| -> Vec<EmailAddress> {
        items
            .iter()
            .filter(|s| !s.trim().is_empty())
            .map(|e| EmailAddress {
                name: e.trim().to_string(),
                email: e.trim().to_string(),
            })
            .collect()
    };

    let snippet: String = input
        .body_text
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(160)
        .collect();

    state.db.insert_message(
        &input.account_id,
        &drafts_folder,
        None,
        None,
        &format!("draft-{}", Uuid::new_v4()),
        &secrets.account.display_name,
        &secrets.account.email,
        &map_addrs(&input.to),
        &map_addrs(&input.cc),
        &map_addrs(&input.bcc),
        if input.subject.trim().is_empty() {
            "(No subject)"
        } else {
            input.subject.trim()
        },
        &snippet,
        &input.body_html,
        &input.body_text,
        &Utc::now().to_rfc3339(),
        true,
        false,
        false,
        true,
        &["Draft".to_string()],
        &input.attachments,
    )
}

#[tauri::command]
pub fn list_calendar_events(state: State<'_, AppState>) -> Result<Vec<CalendarEvent>, String> {
    state.db.list_calendar_events()
}

#[tauri::command]
pub fn save_calendar_event(
    state: State<'_, AppState>,
    input: SaveCalendarEventInput,
) -> Result<CalendarEvent, String> {
    state.db.save_calendar_event(&input)
}

#[tauri::command]
pub fn delete_calendar_event(state: State<'_, AppState>, event_id: String) -> Result<(), String> {
    state.db.delete_calendar_event(&event_id)
}

#[tauri::command]
pub fn list_contacts(state: State<'_, AppState>) -> Result<Vec<Contact>, String> {
    state.db.list_contacts()
}

#[tauri::command]
pub fn save_contact(
    state: State<'_, AppState>,
    input: SaveContactInput,
) -> Result<Contact, String> {
    state.db.save_contact(&input)
}

#[tauri::command]
pub fn delete_contact(state: State<'_, AppState>, contact_id: String) -> Result<(), String> {
    state.db.delete_contact(&contact_id)
}

#[tauri::command]
pub fn open_external_url(app: AppHandle, url: String) -> Result<(), String> {
    let trimmed = url.trim();
    let lower = trimmed.to_lowercase();
    if !(lower.starts_with("https://")
        || lower.starts_with("http://")
        || lower.starts_with("mailto:")
        || lower.starts_with("tel:"))
    {
        return Err(format!("Blocked unsupported link protocol: {trimmed}"));
    }
    app.opener()
        .open_url(trimmed, None::<&str>)
        .map_err(|e| format!("Could not open link: {e}"))
}

#[tauri::command]
pub fn get_thread_messages(
    state: State<'_, AppState>,
    account_id: String,
    thread_id: String,
) -> Result<Vec<MessageDetail>, String> {
    state.db.get_thread_messages(&account_id, &thread_id)
}

#[tauri::command]
pub async fn load_older_messages(
    state: State<'_, AppState>,
    folder_id: String,
    batch_size: Option<usize>,
) -> Result<usize, String> {
    let folder = state.db.get_folder(&folder_id)?;
    let secrets = state.db.get_account_secrets(&folder.account_id)?;
    if secrets.account.auth_type == "demo" {
        return Ok(0);
    }
    let token = if secrets.account.auth_type == "oauth2" {
        Some(oauth::ensure_valid_access_token(&state.db, &secrets).await?)
    } else {
        None
    };
    let db = state.db.clone();
    let remote_name = folder.remote_name.clone();
    let role = folder.role.clone();
    let count = batch_size.unwrap_or(40).clamp(10, 100);
    tokio::task::spawn_blocking(move || {
        imap_client::load_older_folder_messages(
            &db,
            &secrets,
            token.as_deref(),
            &folder_id,
            &remote_name,
            &role,
            count,
        )
    })
    .await
    .map_err(|e| format!("Load older messages task failed: {e}"))?
}

#[tauri::command]
pub async fn empty_folder(
    state: State<'_, AppState>,
    folder_id: String,
) -> Result<usize, String> {
    let settings = state.db.get_settings()?;
    let folder = state.db.get_folder(&folder_id)?;
    let secrets = state.db.get_account_secrets(&folder.account_id)?;
    let deleted = state.db.empty_folder(&folder_id)?;

    if secrets.account.auth_type != "demo" && settings.delete_behavior != "local_only" {
        let token = if secrets.account.auth_type == "oauth2" {
            oauth::ensure_valid_access_token(&state.db, &secrets)
                .await
                .ok()
        } else {
            None
        };
        let remote_name = folder.remote_name.clone();
        let _ = tokio::task::spawn_blocking(move || {
            imap_client::empty_remote_folder(&secrets, token.as_deref(), &remote_name)
        })
        .await;
    }

    Ok(deleted)
}

#[tauri::command]
pub async fn create_folder(
    state: State<'_, AppState>,
    account_id: String,
    name: String,
) -> Result<Folder, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Folder name cannot be empty.".to_string());
    }
    if trimmed.len() > 80 {
        return Err("Folder name is too long.".to_string());
    }
    let secrets = state.db.get_account_secrets(&account_id)?;
    if secrets.account.auth_type != "demo" {
        let token = if secrets.account.auth_type == "oauth2" {
            Some(oauth::ensure_valid_access_token(&state.db, &secrets).await?)
        } else {
            None
        };
        let folder_name = trimmed.to_string();
        tokio::task::spawn_blocking(move || {
            imap_client::create_remote_folder(&secrets, token.as_deref(), &folder_name)
        })
        .await
        .map_err(|e| format!("Create folder task failed: {e}"))??;
    }

    let folder_id = state
        .db
        .upsert_folder(&account_id, trimmed, trimmed, "custom", 20)?;
    state.db.get_folder(&folder_id)
}

#[tauri::command]
pub fn snooze_message(
    state: State<'_, AppState>,
    message_id: String,
    until_iso: Option<String>,
) -> Result<(), String> {
    state.db.snooze_message(&message_id, until_iso.as_deref())
}

#[tauri::command]
pub fn wake_due_snoozed_messages(
    state: State<'_, AppState>,
) -> Result<Vec<MessageSummary>, String> {
    state.db.wake_due_snoozed_messages()
}

#[tauri::command]
pub async fn sync_google_calendar(
    state: State<'_, AppState>,
    account_id: String,
) -> Result<usize, String> {
    let secrets = state.db.get_account_secrets(&account_id)?;
    if secrets.account.provider != "google" || secrets.account.auth_type != "oauth2" {
        return Err("Google Calendar sync requires a Google OAuth account.".to_string());
    }
    let token = oauth::ensure_valid_access_token(&state.db, &secrets).await?;
    let time_min = (Utc::now() - Duration::days(30)).to_rfc3339();
    let url = format!(
        "https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=100&timeMin={}",
        url::form_urlencoded::byte_serialize(time_min.as_bytes()).collect::<String>()
    );

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let resp = client
        .get(&url)
        .bearer_auth(&token)
        .send()
        .await
        .map_err(|e| format!("Google Calendar request failed: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        if status.as_u16() == 401 || status.as_u16() == 403 {
            return Err(
                "Google Calendar access was denied (403). Enable the Google Calendar API in Google Cloud Console, then remove and re-add your Gmail account to grant Calendar permission."
                    .to_string(),
            );
        }
        return Err(format!("Google Calendar API error ({status}): {body}"));
    }

    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("Failed parsing Google Calendar JSON: {e}"))?;

    let mut count = 0usize;
    if let Some(items) = json.get("items").and_then(|v| v.as_array()) {
        for item in items {
            if item.get("status").and_then(|s| s.as_str()) == Some("cancelled") {
                continue;
            }
            let Some(raw_id) = item.get("id").and_then(|v| v.as_str()) else {
                continue;
            };
            let title = item
                .get("summary")
                .and_then(|v| v.as_str())
                .unwrap_or("(No title)")
                .to_string();
            let description = item
                .get("description")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let location = item
                .get("location")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();

            let start_obj = item.get("start");
            let end_obj = item.get("end");
            let (start_iso, all_day) =
                if let Some(dt) = start_obj.and_then(|s| s.get("dateTime")).and_then(|v| v.as_str()) {
                    (dt.to_string(), false)
                } else if let Some(d) = start_obj.and_then(|s| s.get("date")).and_then(|v| v.as_str()) {
                    (format!("{d}T00:00:00"), true)
                } else {
                    continue;
                };
            let end_iso =
                if let Some(dt) = end_obj.and_then(|s| s.get("dateTime")).and_then(|v| v.as_str()) {
                    dt.to_string()
                } else if let Some(d) = end_obj.and_then(|s| s.get("date")).and_then(|v| v.as_str()) {
                    format!("{d}T23:59:00")
                } else {
                    start_iso.clone()
                };

            let attendees: Vec<String> = item
                .get("attendees")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|a| a.get("email").and_then(|e| e.as_str()).map(|s| s.to_string()))
                        .collect()
                })
                .unwrap_or_default();

            let input = SaveCalendarEventInput {
                id: Some(format!("gcal-{account_id}-{raw_id}")),
                account_id: account_id.clone(),
                title,
                description,
                location,
                start_iso,
                end_iso,
                all_day,
                color: secrets.account.color.clone(),
                attendees,
            };
            state.db.save_calendar_event(&input)?;
            count += 1;
        }
    }

    Ok(count)
}

#[tauri::command]
pub async fn sync_google_contacts(
    state: State<'_, AppState>,
    account_id: String,
) -> Result<usize, String> {
    let secrets = state.db.get_account_secrets(&account_id)?;
    if secrets.account.provider != "google" || secrets.account.auth_type != "oauth2" {
        return Err("Google Contacts sync requires a Google OAuth account.".to_string());
    }
    let token = oauth::ensure_valid_access_token(&state.db, &secrets).await?;
    let url = "https://people.googleapis.com/v1/people/me/connections?personFields=names,emailAddresses,phoneNumbers,organizations&pageSize=200";

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let resp = client
        .get(url)
        .bearer_auth(&token)
        .send()
        .await
        .map_err(|e| format!("Google Contacts request failed: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        if status.as_u16() == 401 || status.as_u16() == 403 {
            return Err(
                "Google Contacts access was denied (403). Enable the Google People API in Google Cloud Console, then remove and re-add your Gmail account to grant Contacts permission."
                    .to_string(),
            );
        }
        return Err(format!("Google Contacts API error ({status}): {body}"));
    }

    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("Failed parsing Google Contacts JSON: {e}"))?;

    let palette = ["#0F6CBD", "#D13438", "#107C10", "#8764B8", "#CA5010", "#038387"];
    let mut count = 0usize;
    if let Some(connections) = json.get("connections").and_then(|v| v.as_array()) {
        for person in connections {
            let resource_name = person
                .get("resourceName")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let email = person
                .get("emailAddresses")
                .and_then(|v| v.as_array())
                .and_then(|a| a.first())
                .and_then(|e| e.get("value"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let display_name = person
                .get("names")
                .and_then(|v| v.as_array())
                .and_then(|a| a.first())
                .and_then(|n| n.get("displayName"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            if display_name.is_empty() && email.is_empty() {
                continue;
            }
            let phone = person
                .get("phoneNumbers")
                .and_then(|v| v.as_array())
                .and_then(|a| a.first())
                .and_then(|p| p.get("value"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let org = person
                .get("organizations")
                .and_then(|v| v.as_array())
                .and_then(|a| a.first());
            let company = org
                .and_then(|o| o.get("name"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let job_title = org
                .and_then(|o| o.get("title"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();

            let safe_res = resource_name.replace('/', "_");
            let color = palette[count % palette.len()].to_string();
            let input = SaveContactInput {
                id: if safe_res.is_empty() {
                    None
                } else {
                    Some(format!("gcontact-{account_id}-{safe_res}"))
                },
                display_name: if display_name.is_empty() {
                    email.clone()
                } else {
                    display_name
                },
                email,
                phone,
                company,
                job_title,
                notes: "Synced from Google Contacts".to_string(),
                avatar_color: Some(color),
                is_favorite: false,
            };
            state.db.save_contact(&input)?;
            count += 1;
        }
    }

    Ok(count)
}

fn parse_semver_tuple(v: &str) -> (u32, u32, u32) {
    let cleaned = v.trim().trim_start_matches('v').trim_start_matches('V');
    let core = cleaned.split('-').next().unwrap_or(cleaned);
    let mut parts = core.split('.');
    let major = parts.next().and_then(|p| p.parse().ok()).unwrap_or(0);
    let minor = parts.next().and_then(|p| p.parse().ok()).unwrap_or(0);
    let patch = parts.next().and_then(|p| p.parse().ok()).unwrap_or(0);
    (major, minor, patch)
}

#[tauri::command]
pub async fn check_for_updates() -> Result<UpdateCheckResult, String> {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .user_agent("Horizon-Mail")
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let resp = client
        .get("https://api.github.com/repos/jml4004/Horizon-Mail/releases/latest")
        .send()
        .await
        .map_err(|e| format!("Could not reach GitHub Releases: {e}"))?;

    if resp.status().as_u16() == 404 {
        return Ok(UpdateCheckResult {
            current_version: current.clone(),
            latest_version: current,
            has_update: false,
            release_url: "https://github.com/jml4004/Horizon-Mail/releases".to_string(),
            release_notes: "No published GitHub releases found yet.".to_string(),
        });
    }
    if !resp.status().is_success() {
        return Err(format!("GitHub API returned status {}", resp.status()));
    }

    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("Invalid GitHub release payload: {e}"))?;

    let tag = json
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or(&current);
    let latest_version = tag.trim_start_matches('v').trim_start_matches('V').to_string();
    let release_url = json
        .get("html_url")
        .and_then(|v| v.as_str())
        .unwrap_or("https://github.com/jml4004/Horizon-Mail/releases")
        .to_string();
    let release_notes = json
        .get("body")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .chars()
        .take(500)
        .collect();

    let has_update = parse_semver_tuple(&latest_version) > parse_semver_tuple(&current);
    Ok(UpdateCheckResult {
        current_version: current,
        latest_version,
        has_update,
        release_url,
        release_notes,
    })
}
