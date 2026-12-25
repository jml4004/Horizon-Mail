#![allow(dead_code)]

use crate::db::Database;
use crate::imap_client;
use crate::oauth;
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BgNotificationItem {
    pub id: String,
    pub folder_id: String,
    pub from_name: String,
    pub from_email: String,
    pub subject: String,
    pub snippet: String,
}

/// Syncs all live IMAP/OAuth2 accounts directly against SQLite and returns newly arrived
/// unread Inbox emails as a JSON array string (capped at the 5 newest messages).
pub fn sync_new_mail_json(data_dir: &Path) -> String {
    let _ = rustls::crypto::ring::default_provider().install_default();

    let db_path = data_dir.join("horizon_mail.db");
    if !db_path.exists() {
        return "[]".to_string();
    }
    let Ok(db) = Database::open(&db_path) else {
        return "[]".to_string();
    };
    let Ok(settings) = db.get_settings() else {
        return "[]".to_string();
    };
    if !settings.notifications_enabled {
        return "[]".to_string();
    }
    let Ok(accounts) = db.list_accounts() else {
        return "[]".to_string();
    };

    let Ok(rt) = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
    else {
        return "[]".to_string();
    };

    let mut arrived = Vec::new();
    if let Ok(woken) = db.wake_due_snoozed_messages() {
        for m in woken {
            arrived.push((
                m.date_iso,
                BgNotificationItem {
                    id: m.id,
                    folder_id: m.folder_id,
                    from_name: format!("Snoozed: {}", m.from_name),
                    from_email: m.from_email,
                    subject: m.subject,
                    snippet: m.snippet,
                },
            ));
        }
    }
    for acc in accounts {
        if acc.auth_type == "demo" {
            continue;
        }
        let Ok(secrets) = db.get_account_secrets(&acc.id) else {
            continue;
        };
        let oauth_token = if secrets.account.auth_type == "oauth2" {
            match rt.block_on(oauth::ensure_valid_access_token(&db, &secrets)) {
                Ok(t) => Some(t),
                Err(_) => continue,
            }
        } else {
            None
        };

        if let Ok(res) = imap_client::sync_imap_account(&db, &secrets, oauth_token.as_deref(), 25) {
            for m in res.new_inbox_messages {
                arrived.push((
                    m.date_iso,
                    BgNotificationItem {
                        id: m.id,
                        folder_id: m.folder_id,
                        from_name: m.from_name,
                        from_email: m.from_email,
                        subject: m.subject,
                        snippet: m.snippet,
                    },
                ));
            }
        }
    }

    arrived.sort_by(|a, b| b.0.cmp(&a.0));
    let top: Vec<BgNotificationItem> = arrived.into_iter().take(5).map(|(_, item)| item).collect();
    serde_json::to_string(&top).unwrap_or_else(|_| "[]".to_string())
}

/// Executes a Mark-as-Read, Delete, or Restore action triggered from a background Android notification,
/// updating both SQLite and the remote IMAP server without needing the UI open.
/// Returns a non-empty status/metadata string on success (for "delete", returns the original `folder_id`
/// so the Android notification can offer an immediate Undo button).
pub fn handle_notification_action(
    data_dir: &Path,
    action: &str,
    message_id: &str,
) -> Result<String, String> {
    let _ = rustls::crypto::ring::default_provider().install_default();

    let db_path = data_dir.join("horizon_mail.db");
    let db = Database::open(&db_path)?;

    if action == "restore" {
        let Some((msg_id, orig_folder_id)) = message_id.split_once('|') else {
            return Err("Invalid restore payload".to_string());
        };
        let detail = db.get_message_detail(msg_id)?;
        let current_folder = db.get_folder(&detail.summary.folder_id)?;
        let target_folder = db.get_folder(orig_folder_id)?;
        let secrets = db.get_account_secrets(&detail.summary.account_id)?;

        db.move_message(msg_id, orig_folder_id)?;

        if let Some(uid) = detail.summary.remote_uid {
            if secrets.account.auth_type != "demo" {
                let rt = tokio::runtime::Builder::new_current_thread()
                    .enable_all()
                    .build()
                    .map_err(|e| format!("Tokio runtime init failed: {e}"))?;
                let token = if secrets.account.auth_type == "oauth2" {
                    rt.block_on(oauth::ensure_valid_access_token(&db, &secrets))
                        .ok()
                } else {
                    None
                };
                let _ = imap_client::move_remote_message(
                    &secrets,
                    token.as_deref(),
                    &current_folder.remote_name,
                    &target_folder.remote_name,
                    uid,
                );
            }
        }
        return Ok("restored".to_string());
    }

    let detail = db.get_message_detail(message_id)?;
    let current_folder = db.get_folder(&detail.summary.folder_id)?;
    let secrets = db.get_account_secrets(&detail.summary.account_id)?;

    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| format!("Tokio runtime init failed: {e}"))?;

    let token = if secrets.account.auth_type == "oauth2" {
        rt.block_on(oauth::ensure_valid_access_token(&db, &secrets))
            .ok()
    } else {
        None
    };

    match action {
        "mark-read" => {
            db.update_message_flags(message_id, Some(true), None, None, None)?;
            if let Some(uid) = detail.summary.remote_uid {
                if secrets.account.auth_type != "demo" {
                    let _ = imap_client::update_remote_flags(
                        &secrets,
                        token.as_deref(),
                        &current_folder.remote_name,
                        uid,
                        Some(true),
                        None,
                    );
                }
            }
            Ok("read".to_string())
        }
        "delete" => {
            let settings = db.get_settings()?;
            let behavior = settings.delete_behavior.as_str();
            let maybe_trash = db.find_folder_by_role(&detail.summary.account_id, "trash")?;
            let permanent = behavior == "server_permanent"
                || current_folder.role == "trash"
                || maybe_trash.is_none();
            if permanent {
                db.delete_message_permanently(message_id)?;
            } else if let Some(ref trash) = maybe_trash {
                db.move_message(message_id, &trash.id)?;
            }
            if let Some(uid) = detail.summary.remote_uid {
                if behavior == "local_only" {
                    let _ = db.suppress_remote_uid(
                        &detail.summary.account_id,
                        &current_folder.id,
                        uid,
                    );
                } else if secrets.account.auth_type != "demo" {
                    if permanent {
                        let _ = imap_client::delete_remote_message_permanently(
                            &secrets,
                            token.as_deref(),
                            &current_folder.remote_name,
                            uid,
                            maybe_trash.as_ref().map(|t| t.remote_name.as_str()),
                            detail.summary.message_id.as_deref(),
                        );
                    } else if let Some(trash) = maybe_trash {
                        let _ = imap_client::move_remote_message(
                            &secrets,
                            token.as_deref(),
                            &current_folder.remote_name,
                            &trash.remote_name,
                            uid,
                        );
                    }
                }
            }
            if permanent {
                Ok("permanent".to_string())
            } else {
                Ok(current_folder.id)
            }
        }
        _ => Ok("ok".to_string()),
    }
}

#[cfg(target_os = "android")]
#[no_mangle]
pub extern "system" fn Java_com_horizonmail_desktop_MailSyncWorker_nativeSyncNewMail<'local>(
    mut env: jni::JNIEnv<'local>,
    _this: jni::objects::JObject<'local>,
    data_dir: jni::objects::JString<'local>,
) -> jni::sys::jstring {
    let json = match env.get_string(&data_dir) {
        Ok(dir_str) => {
            let path_str: String = dir_str.into();
            sync_new_mail_json(Path::new(&path_str))
        }
        Err(_) => "[]".to_string(),
    };
    match env.new_string(json) {
        Ok(jstr) => jstr.into_raw(),
        Err(_) => std::ptr::null_mut(),
    }
}

#[cfg(target_os = "android")]
#[no_mangle]
pub extern "system" fn Java_com_horizonmail_desktop_NotificationActionReceiver_nativeHandleMailAction<
    'local,
>(
    mut env: jni::JNIEnv<'local>,
    _this: jni::objects::JObject<'local>,
    data_dir: jni::objects::JString<'local>,
    action: jni::objects::JString<'local>,
    message_id: jni::objects::JString<'local>,
) -> jni::sys::jstring {
    let result = (|| -> Result<String, String> {
        let dir_s: String = env
            .get_string(&data_dir)
            .map_err(|e| e.to_string())?
            .into();
        let act_s: String = env.get_string(&action).map_err(|e| e.to_string())?.into();
        let msg_s: String = env
            .get_string(&message_id)
            .map_err(|e| e.to_string())?
            .into();
        handle_notification_action(Path::new(&dir_s), &act_s, &msg_s)
    })()
    .unwrap_or_default();

    match env.new_string(result) {
        Ok(jstr) => jstr.into_raw(),
        Err(_) => std::ptr::null_mut(),
    }
}
