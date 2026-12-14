use crate::db::Database;
use crate::imap_client;
use crate::models::{
    Account, AccountSecrets, AddImapAccountInput, AppSettings, AttachmentPayload, CalendarEvent,
    ComposeEmailInput, Contact, EmailAddress, Folder, MessageDetail, MessageFilter, MessageSummary,
    SaveCalendarEventInput, SaveContactInput, StartOAuthInput, SyncResult,
};
use crate::oauth;
use crate::smtp_client;
use chrono::Utc;
use std::sync::Arc;
use tauri::{AppHandle, State};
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

/// Moves a message to Trash, or permanently deletes it if already in Trash.
/// Returns `true` if permanently deleted, `false` if moved to Deleted Items.
#[tauri::command]
pub async fn delete_message(
    state: State<'_, AppState>,
    message_id: String,
) -> Result<bool, String> {
    let detail = state.db.get_message_detail(&message_id)?;
    let current_folder = state.db.get_folder(&detail.summary.folder_id)?;
    let maybe_trash = state
        .db
        .find_folder_by_role(&detail.summary.account_id, "trash")?;

    let permanent = current_folder.role == "trash" || maybe_trash.is_none();

    if permanent {
        state.db.delete_message_permanently(&message_id)?;
    } else if let Some(ref trash) = maybe_trash {
        state.db.move_message(&message_id, &trash.id)?;
    }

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
                let src_remote = current_folder.remote_name;
                let trash_remote = maybe_trash.map(|t| t.remote_name);
                let _ = tokio::task::spawn_blocking(move || {
                    if permanent {
                        imap_client::delete_remote_message_permanently(
                            &secrets,
                            token.as_deref(),
                            &src_remote,
                            uid,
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
