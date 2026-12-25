use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: String,
    pub provider: String, // "demo" | "microsoft" | "google" | "imap"
    pub display_name: String,
    pub email: String,
    pub imap_host: String,
    pub imap_port: u16,
    pub imap_security: String, // "tls" | "starttls"
    pub smtp_host: String,
    pub smtp_port: u16,
    pub smtp_security: String, // "starttls" | "tls"
    pub auth_type: String,     // "demo" | "oauth2" | "password"
    pub color: String,
    pub is_default: bool,
    pub last_synced_at: Option<String>,
    #[serde(default)]
    pub signature_html: String,
}

#[derive(Debug, Clone)]
pub struct AccountSecrets {
    pub account: Account,
    pub password: Option<String>,
    pub access_token: Option<String>,
    pub refresh_token: Option<String>,
    pub token_expires_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    pub id: String,
    pub account_id: String,
    pub name: String,
    pub remote_name: String,
    pub role: String, // "inbox" | "sent" | "drafts" | "archive" | "junk" | "trash" | "custom"
    pub unread_count: i64,
    pub total_count: i64,
    pub sort_order: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmailAddress {
    pub name: String,
    pub email: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentMeta {
    pub id: String,
    pub message_id: String,
    pub filename: String,
    pub mime_type: String,
    pub size_bytes: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentPayload {
    pub filename: String,
    pub mime_type: String,
    pub content_base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageSummary {
    pub id: String,
    pub account_id: String,
    pub folder_id: String,
    pub remote_uid: Option<u32>,
    pub message_id: Option<String>,
    pub thread_id: String,
    pub from_name: String,
    pub from_email: String,
    pub to: Vec<EmailAddress>,
    pub subject: String,
    pub snippet: String,
    pub date_iso: String,
    pub is_read: bool,
    pub is_flagged: bool,
    pub is_pinned: bool,
    pub is_focused: bool,
    pub has_attachments: bool,
    pub categories: Vec<String>,
    #[serde(default)]
    pub snoozed_until: Option<String>,
    #[serde(default)]
    pub thread_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarInviteInfo {
    pub summary: String,
    pub start_iso: String,
    pub end_iso: String,
    pub location: String,
    pub description: String,
    pub organizer: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageDetail {
    pub summary: MessageSummary,
    pub cc: Vec<EmailAddress>,
    pub bcc: Vec<EmailAddress>,
    pub body_html: String,
    pub body_text: String,
    pub attachments: Vec<AttachmentMeta>,
    #[serde(default)]
    pub unsubscribe_url: Option<String>,
    #[serde(default)]
    pub calendar_invite: Option<CalendarInviteInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComposeEmailInput {
    pub account_id: String,
    pub draft_id: Option<String>,
    pub to: Vec<String>,
    pub cc: Vec<String>,
    pub bcc: Vec<String>,
    pub subject: String,
    pub body_html: String,
    pub body_text: String,
    pub in_reply_to: Option<String>,
    pub attachments: Vec<AttachmentPayload>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddImapAccountInput {
    pub provider: String, // "imap" | "google"
    pub display_name: String,
    pub email: String,
    pub password: String,
    pub imap_host: String,
    pub imap_port: u16,
    pub imap_security: String,
    pub smtp_host: String,
    pub smtp_port: u16,
    pub smtp_security: String,
    pub color: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartOAuthInput {
    pub provider: String, // "microsoft" | "google"
    pub client_id: String,
    pub client_secret: Option<String>,
    pub tenant_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncResult {
    pub account_id: String,
    pub new_messages: usize,
    pub synced_folders: usize,
    pub status_message: String,
    #[serde(default)]
    pub new_inbox_messages: Vec<MessageSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarEvent {
    pub id: String,
    pub account_id: String,
    pub title: String,
    pub description: String,
    pub location: String,
    pub start_iso: String,
    pub end_iso: String,
    pub all_day: bool,
    pub color: String,
    pub attendees: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveCalendarEventInput {
    pub id: Option<String>,
    pub account_id: String,
    pub title: String,
    pub description: String,
    pub location: String,
    pub start_iso: String,
    pub end_iso: String,
    pub all_day: bool,
    pub color: String,
    pub attendees: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Contact {
    pub id: String,
    pub display_name: String,
    pub email: String,
    pub phone: String,
    pub company: String,
    pub job_title: String,
    pub notes: String,
    pub avatar_color: String,
    pub is_favorite: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveContactInput {
    pub id: Option<String>,
    pub display_name: String,
    pub email: String,
    pub phone: String,
    pub company: String,
    pub job_title: String,
    pub notes: String,
    pub avatar_color: Option<String>,
    pub is_favorite: bool,
}

fn default_auto_sync_minutes() -> u32 {
    5
}

fn default_notifications_enabled() -> bool {
    true
}

fn default_conversation_view() -> bool {
    true
}

fn default_swipe_left() -> String {
    "delete".to_string()
}

fn default_swipe_right() -> String {
    "toggle_read".to_string()
}

fn default_delete_behavior() -> String {
    "trash".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub theme: String,              // "light" | "dark"
    pub reading_pane: String,       // "right" | "bottom"
    pub block_remote_images: bool,
    pub signature_html: String,
    #[serde(default = "default_auto_sync_minutes")]
    pub auto_sync_minutes: u32,
    #[serde(default = "default_notifications_enabled")]
    pub notifications_enabled: bool,
    #[serde(default = "default_conversation_view")]
    pub conversation_view: bool,
    #[serde(default = "default_swipe_left")]
    pub swipe_left_action: String,  // "delete" | "archive" | "toggle_read" | "flag" | "none"
    #[serde(default = "default_swipe_right")]
    pub swipe_right_action: String, // "toggle_read" | "archive" | "delete" | "flag" | "none"
    #[serde(default)]
    pub biometric_lock_enabled: bool,
    #[serde(default = "default_delete_behavior")]
    pub delete_behavior: String, // "trash" | "server_permanent" | "local_only"
    pub microsoft_client_id: String,
    pub microsoft_tenant_id: String,
    pub google_client_id: String,
    pub google_client_secret: String,
    pub oauth_redirect_uri: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub release_url: String,
    pub release_notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageFilter {
    pub folder_id: String,
    pub tab: Option<String>,    // "focused" | "other" | "all"
    pub filter: Option<String>, // "all" | "unread" | "flagged" | "attachments"
    pub query: Option<String>,
}
