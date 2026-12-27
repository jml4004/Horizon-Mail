mod android_bg;
mod commands;
mod crypto;
mod db;
mod imap_client;
mod models;
mod oauth;
mod seed;
mod smtp_client;

use commands::AppState;
use db::Database;
use std::sync::Arc;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = rustls::crypto::ring::default_provider().install_default();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Unable to resolve app data dir: {e}"))?;
            let db_path = data_dir.join("horizon_mail.db");
            let database = Database::open(&db_path)?;
            seed::seed_demo_data_if_empty(&database)?;
            app.manage(AppState {
                db: Arc::new(database),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_settings,
            commands::save_settings,
            commands::list_accounts,
            commands::add_imap_account,
            commands::start_oauth_signin,
            commands::delete_account,
            commands::update_account_signature,
            commands::update_account_profile,
            commands::sync_account,
            commands::list_folders,
            commands::create_folder,
            commands::empty_folder,
            commands::load_older_messages,
            commands::list_messages,
            commands::get_message_detail,
            commands::get_thread_messages,
            commands::get_attachment_data,
            commands::save_attachment_to_downloads,
            commands::get_message_attachments,
            commands::update_message_flags,
            commands::move_message,
            commands::delete_message,
            commands::snooze_message,
            commands::wake_due_snoozed_messages,
            commands::send_email,
            commands::save_draft,
            commands::list_calendar_events,
            commands::save_calendar_event,
            commands::delete_calendar_event,
            commands::sync_google_calendar,
            commands::list_contacts,
            commands::save_contact,
            commands::delete_contact,
            commands::sync_google_contacts,
            commands::open_external_url,
            commands::check_for_updates,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Horizon Mail");
}
