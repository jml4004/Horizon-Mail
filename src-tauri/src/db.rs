use crate::crypto::SecretCipher;
use crate::models::{
    Account, AccountSecrets, AppSettings, AttachmentMeta, AttachmentPayload, CalendarEvent,
    CalendarInviteInfo, Contact, EmailAddress, Folder, MessageDetail, MessageFilter,
    MessageSummary, SaveCalendarEventInput, SaveContactInput,
};
use base64::Engine;
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use uuid::Uuid;

pub const OAUTH_REDIRECT_URI: &str = "http://127.0.0.1:42813/oauth/callback";

const BUNDLED_MICROSOFT_CLIENT_ID: &str = match option_env!("HORIZON_MICROSOFT_CLIENT_ID") {
    Some(v) => v,
    None => "",
};
const BUNDLED_MICROSOFT_TENANT_ID: &str = match option_env!("HORIZON_MICROSOFT_TENANT_ID") {
    Some(v) => v,
    None => "common",
};
const BUNDLED_GOOGLE_CLIENT_ID: &str = match option_env!("HORIZON_GOOGLE_CLIENT_ID") {
    Some(v) => v,
    None => "",
};
const BUNDLED_GOOGLE_CLIENT_SECRET: &str = match option_env!("HORIZON_GOOGLE_CLIENT_SECRET") {
    Some(v) => v,
    None => "",
};

pub struct Database {
    pub conn: Mutex<Connection>,
    pub cipher: SecretCipher,
    pub data_dir: Option<PathBuf>,
}

impl Database {
    pub fn open(path: &Path) -> Result<Self, String> {
        let data_dir = path.parent().map(|p| p.to_path_buf());
        if let Some(ref parent) = data_dir {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Failed creating data dir: {e}"))?;
        }
        let cipher = match &data_dir {
            Some(dir) => SecretCipher::load_or_create(dir)?,
            None => SecretCipher::ephemeral(),
        };
        let conn = Connection::open(path).map_err(|e| format!("Failed opening SQLite db: {e}"))?;
        conn.execute_batch(
            "PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;",
        )
        .map_err(|e| format!("Failed setting PRAGMAs: {e}"))?;
        let db = Self {
            conn: Mutex::new(conn),
            cipher,
            data_dir,
        };
        db.migrate()?;
        Ok(db)
    }

    fn migrate(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS accounts (
                id TEXT PRIMARY KEY,
                provider TEXT NOT NULL,
                display_name TEXT NOT NULL,
                email TEXT NOT NULL,
                imap_host TEXT NOT NULL,
                imap_port INTEGER NOT NULL,
                imap_security TEXT NOT NULL,
                smtp_host TEXT NOT NULL,
                smtp_port INTEGER NOT NULL,
                smtp_security TEXT NOT NULL,
                auth_type TEXT NOT NULL,
                password TEXT,
                access_token TEXT,
                refresh_token TEXT,
                token_expires_at INTEGER,
                color TEXT NOT NULL,
                is_default INTEGER NOT NULL DEFAULT 0,
                last_synced_at TEXT
            );

            CREATE TABLE IF NOT EXISTS folders (
                id TEXT PRIMARY KEY,
                account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                remote_name TEXT NOT NULL,
                role TEXT NOT NULL,
                sort_order INTEGER NOT NULL DEFAULT 50
            );
            CREATE UNIQUE INDEX IF NOT EXISTS idx_folders_account_remote
                ON folders(account_id, remote_name);

            CREATE TABLE IF NOT EXISTS messages (
                id TEXT PRIMARY KEY,
                account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
                folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
                remote_uid INTEGER,
                message_id TEXT,
                thread_id TEXT NOT NULL,
                from_name TEXT NOT NULL,
                from_email TEXT NOT NULL,
                to_json TEXT NOT NULL,
                cc_json TEXT NOT NULL DEFAULT '[]',
                bcc_json TEXT NOT NULL DEFAULT '[]',
                subject TEXT NOT NULL,
                snippet TEXT NOT NULL,
                body_html TEXT NOT NULL,
                body_text TEXT NOT NULL,
                date_iso TEXT NOT NULL,
                is_read INTEGER NOT NULL DEFAULT 0,
                is_flagged INTEGER NOT NULL DEFAULT 0,
                is_pinned INTEGER NOT NULL DEFAULT 0,
                is_focused INTEGER NOT NULL DEFAULT 1,
                has_attachments INTEGER NOT NULL DEFAULT 0,
                categories_json TEXT NOT NULL DEFAULT '[]',
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_messages_folder_date
                ON messages(folder_id, is_pinned DESC, date_iso DESC);
            CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_folder_uid
                ON messages(folder_id, remote_uid) WHERE remote_uid IS NOT NULL;

            CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
                message_pk UNINDEXED,
                subject,
                from_name,
                from_email,
                snippet,
                body_text
            );

            CREATE TABLE IF NOT EXISTS attachments (
                id TEXT PRIMARY KEY,
                message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
                filename TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                size_bytes INTEGER NOT NULL,
                content_base64 TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS calendar_events (
                id TEXT PRIMARY KEY,
                account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
                title TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                location TEXT NOT NULL DEFAULT '',
                start_iso TEXT NOT NULL,
                end_iso TEXT NOT NULL,
                all_day INTEGER NOT NULL DEFAULT 0,
                color TEXT NOT NULL DEFAULT '#0F6CBD',
                attendees_json TEXT NOT NULL DEFAULT '[]'
            );

            CREATE TABLE IF NOT EXISTS contacts (
                id TEXT PRIMARY KEY,
                display_name TEXT NOT NULL,
                email TEXT NOT NULL,
                phone TEXT NOT NULL DEFAULT '',
                company TEXT NOT NULL DEFAULT '',
                job_title TEXT NOT NULL DEFAULT '',
                notes TEXT NOT NULL DEFAULT '',
                avatar_color TEXT NOT NULL DEFAULT '#0F6CBD',
                is_favorite INTEGER NOT NULL DEFAULT 0
            );
            ",
        )
        .map_err(|e| format!("Migration error: {e}"))?;

        // Idempotent incremental column migrations for existing databases
        let alters = [
            "ALTER TABLE accounts ADD COLUMN signature_html TEXT NOT NULL DEFAULT ''",
            "ALTER TABLE messages ADD COLUMN unsubscribe_url TEXT",
            "ALTER TABLE messages ADD COLUMN snoozed_until TEXT",
            "ALTER TABLE messages ADD COLUMN ics_raw TEXT",
        ];
        for sql in alters {
            let _ = conn.execute(sql, []);
        }
        let _ = conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages(account_id, thread_id)",
            [],
        );
        let _ = conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_messages_snoozed ON messages(snoozed_until) WHERE snoozed_until IS NOT NULL",
            [],
        );
        let _ = conn.execute(
            "CREATE TABLE IF NOT EXISTS suppressed_uids (
                account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
                folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
                remote_uid INTEGER NOT NULL,
                PRIMARY KEY (folder_id, remote_uid)
            )",
            [],
        );
        Ok(())
    }

    pub fn has_any_accounts(&self) -> Result<bool, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM accounts", [], |row| row.get(0))
            .map_err(|e| e.to_string())?;
        Ok(count > 0)
    }

    // ---------- Settings ----------

    pub fn get_settings(&self) -> Result<AppSettings, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let get_val = |k: &str, default: &str| -> String {
            conn.query_row("SELECT value FROM settings WHERE key = ?1", [k], |r| r.get(0))
                .unwrap_or_else(|_| default.to_string())
        };
        let get_non_empty = |k: &str, default: &str| -> String {
            let val: String = conn
                .query_row("SELECT value FROM settings WHERE key = ?1", [k], |r| r.get(0))
                .unwrap_or_default();
            if val.trim().is_empty() {
                default.trim().to_string()
            } else {
                val
            }
        };
        let default_tenant = if BUNDLED_MICROSOFT_TENANT_ID.trim().is_empty() {
            "common"
        } else {
            BUNDLED_MICROSOFT_TENANT_ID.trim()
        };
        Ok(AppSettings {
            theme: get_val("theme", "light"),
            reading_pane: get_val("reading_pane", "right"),
            block_remote_images: get_val("block_remote_images", "true") == "true",
            signature_html: get_val(
                "signature_html",
                "<p style=\"color:#605E5C;font-size:13px;\">Best regards,<br/><strong>Alex Rivera</strong><br/>Sent from Horizon Mail</p>",
            ),
            auto_sync_minutes: get_val("auto_sync_minutes", "5").parse::<u32>().unwrap_or(5),
            notifications_enabled: get_val("notifications_enabled", "true") == "true",
            conversation_view: get_val("conversation_view", "true") == "true",
            swipe_left_action: get_val("swipe_left_action", "delete"),
            swipe_right_action: get_val("swipe_right_action", "toggle_read"),
            biometric_lock_enabled: get_val("biometric_lock_enabled", "false") == "true",
            delete_behavior: get_val("delete_behavior", "trash"),
            microsoft_client_id: get_non_empty("microsoft_client_id", BUNDLED_MICROSOFT_CLIENT_ID),
            microsoft_tenant_id: get_non_empty("microsoft_tenant_id", default_tenant),
            google_client_id: get_non_empty("google_client_id", BUNDLED_GOOGLE_CLIENT_ID),
            google_client_secret: get_non_empty("google_client_secret", BUNDLED_GOOGLE_CLIENT_SECRET),
            oauth_redirect_uri: OAUTH_REDIRECT_URI.to_string(),
        })
    }

    pub fn save_settings(&self, settings: &AppSettings) -> Result<AppSettings, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let pairs = [
            ("theme", settings.theme.clone()),
            ("reading_pane", settings.reading_pane.clone()),
            (
                "block_remote_images",
                if settings.block_remote_images {
                    "true".to_string()
                } else {
                    "false".to_string()
                },
            ),
            ("signature_html", settings.signature_html.clone()),
            ("auto_sync_minutes", settings.auto_sync_minutes.to_string()),
            (
                "notifications_enabled",
                if settings.notifications_enabled {
                    "true".to_string()
                } else {
                    "false".to_string()
                },
            ),
            (
                "conversation_view",
                if settings.conversation_view {
                    "true".to_string()
                } else {
                    "false".to_string()
                },
            ),
            ("swipe_left_action", settings.swipe_left_action.clone()),
            ("swipe_right_action", settings.swipe_right_action.clone()),
            (
                "biometric_lock_enabled",
                if settings.biometric_lock_enabled {
                    "true".to_string()
                } else {
                    "false".to_string()
                },
            ),
            ("delete_behavior", settings.delete_behavior.clone()),
            ("microsoft_client_id", settings.microsoft_client_id.trim().to_string()),
            (
                "microsoft_tenant_id",
                if settings.microsoft_tenant_id.trim().is_empty() {
                    "common".to_string()
                } else {
                    settings.microsoft_tenant_id.trim().to_string()
                },
            ),
            ("google_client_id", settings.google_client_id.trim().to_string()),
            ("google_client_secret", settings.google_client_secret.trim().to_string()),
        ];
        for (k, v) in pairs {
            conn.execute(
                "INSERT INTO settings (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![k, v],
            )
            .map_err(|e| e.to_string())?;
        }
        drop(conn);

        // Mirror biometric lock flag to a tiny marker file so Android MainActivity can check it on launch
        if let Some(ref dir) = self.data_dir {
            let marker = dir.join(".biometric_lock");
            if settings.biometric_lock_enabled {
                let _ = std::fs::write(&marker, "1");
            } else {
                let _ = std::fs::remove_file(&marker);
            }
        }

        self.get_settings()
    }

    // ---------- Accounts ----------

    pub fn list_accounts(&self) -> Result<Vec<Account>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, provider, display_name, email, imap_host, imap_port, imap_security,
                        smtp_host, smtp_port, smtp_security, auth_type, color, is_default, last_synced_at,
                        signature_html
                 FROM accounts ORDER BY is_default DESC, display_name ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(Account {
                    id: r.get(0)?,
                    provider: r.get(1)?,
                    display_name: r.get(2)?,
                    email: r.get(3)?,
                    imap_host: r.get(4)?,
                    imap_port: r.get::<_, i64>(5)? as u16,
                    imap_security: r.get(6)?,
                    smtp_host: r.get(7)?,
                    smtp_port: r.get::<_, i64>(8)? as u16,
                    smtp_security: r.get(9)?,
                    auth_type: r.get(10)?,
                    color: r.get(11)?,
                    is_default: r.get::<_, i64>(12)? != 0,
                    last_synced_at: r.get(13)?,
                    signature_html: r.get::<_, Option<String>>(14)?.unwrap_or_default(),
                })
            })
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    pub fn get_account_secrets(&self, account_id: &str) -> Result<AccountSecrets, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut raw = conn
            .query_row(
                "SELECT id, provider, display_name, email, imap_host, imap_port, imap_security,
                        smtp_host, smtp_port, smtp_security, auth_type, color, is_default, last_synced_at,
                        password, access_token, refresh_token, token_expires_at, signature_html
                 FROM accounts WHERE id = ?1",
                [account_id],
                |r| {
                    Ok(AccountSecrets {
                        account: Account {
                            id: r.get(0)?,
                            provider: r.get(1)?,
                            display_name: r.get(2)?,
                            email: r.get(3)?,
                            imap_host: r.get(4)?,
                            imap_port: r.get::<_, i64>(5)? as u16,
                            imap_security: r.get(6)?,
                            smtp_host: r.get(7)?,
                            smtp_port: r.get::<_, i64>(8)? as u16,
                            smtp_security: r.get(9)?,
                            auth_type: r.get(10)?,
                            color: r.get(11)?,
                            is_default: r.get::<_, i64>(12)? != 0,
                            last_synced_at: r.get(13)?,
                            signature_html: r.get::<_, Option<String>>(18)?.unwrap_or_default(),
                        },
                        password: r.get(14)?,
                        access_token: r.get(15)?,
                        refresh_token: r.get(16)?,
                        token_expires_at: r.get(17)?,
                    })
                },
            )
            .map_err(|e| format!("Account not found: {e}"))?;

        raw.password = self.cipher.decrypt_opt(raw.password);
        raw.access_token = self.cipher.decrypt_opt(raw.access_token);
        raw.refresh_token = self.cipher.decrypt_opt(raw.refresh_token);
        Ok(raw)
    }

    pub fn insert_account(&self, secrets: &AccountSecrets) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let a = &secrets.account;
        let enc_pass = self.cipher.encrypt_opt(secrets.password.as_deref())?;
        let enc_access = self.cipher.encrypt_opt(secrets.access_token.as_deref())?;
        let enc_refresh = self.cipher.encrypt_opt(secrets.refresh_token.as_deref())?;
        conn.execute(
            "INSERT INTO accounts (
                id, provider, display_name, email, imap_host, imap_port, imap_security,
                smtp_host, smtp_port, smtp_security, auth_type, password, access_token,
                refresh_token, token_expires_at, color, is_default, last_synced_at, signature_html
             ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19)",
            params![
                a.id,
                a.provider,
                a.display_name,
                a.email,
                a.imap_host,
                a.imap_port as i64,
                a.imap_security,
                a.smtp_host,
                a.smtp_port as i64,
                a.smtp_security,
                a.auth_type,
                enc_pass,
                enc_access,
                enc_refresh,
                secrets.token_expires_at,
                a.color,
                if a.is_default { 1 } else { 0 },
                a.last_synced_at,
                a.signature_html
            ],
        )
        .map_err(|e| format!("Insert account failed: {e}"))?;
        Ok(())
    }

    pub fn update_account_signature(
        &self,
        account_id: &str,
        signature_html: &str,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "UPDATE accounts SET signature_html = ?1 WHERE id = ?2",
            params![signature_html, account_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn update_account_profile(
        &self,
        account_id: &str,
        display_name: &str,
        color: &str,
    ) -> Result<Account, String> {
        let trimmed_name = display_name.trim();
        if trimmed_name.is_empty() {
            return Err("Account name cannot be empty.".to_string());
        }
        let clean_color = if color.trim().starts_with('#') && color.trim().len() == 7 {
            color.trim().to_string()
        } else {
            "#0F6CBD".to_string()
        };
        {
            let conn = self.conn.lock().map_err(|e| e.to_string())?;
            let updated = conn
                .execute(
                    "UPDATE accounts SET display_name = ?1, color = ?2 WHERE id = ?3",
                    params![trimmed_name, clean_color, account_id],
                )
                .map_err(|e| e.to_string())?;
            if updated == 0 {
                return Err("Account not found.".to_string());
            }
        }
        Ok(self.get_account_secrets(account_id)?.account)
    }

    pub fn update_account_tokens(
        &self,
        account_id: &str,
        access_token: &str,
        refresh_token: Option<&str>,
        expires_at: i64,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let enc_access = self.cipher.encrypt(access_token)?;
        if let Some(rt) = refresh_token {
            let enc_refresh = self.cipher.encrypt(rt)?;
            conn.execute(
                "UPDATE accounts SET access_token = ?1, refresh_token = ?2, token_expires_at = ?3 WHERE id = ?4",
                params![enc_access, enc_refresh, expires_at, account_id],
            )
            .map_err(|e| e.to_string())?;
        } else {
            conn.execute(
                "UPDATE accounts SET access_token = ?1, token_expires_at = ?2 WHERE id = ?3",
                params![enc_access, expires_at, account_id],
            )
            .map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn update_account_last_synced(&self, account_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "UPDATE accounts SET last_synced_at = ?1 WHERE id = ?2",
            params![Utc::now().to_rfc3339(), account_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn delete_account(&self, account_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "DELETE FROM messages_fts WHERE message_pk IN (SELECT id FROM messages WHERE account_id = ?1)",
            [account_id],
        )
        .map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM accounts WHERE id = ?1", [account_id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    // ---------- Folders ----------

    pub fn ensure_default_folders(&self, account_id: &str) -> Result<Vec<Folder>, String> {
        let defaults = [
            ("Inbox", "INBOX", "inbox", 1),
            ("Drafts", "Drafts", "drafts", 2),
            ("Sent Items", "Sent", "sent", 3),
            ("Archive", "Archive", "archive", 4),
            ("Junk Email", "Junk", "junk", 5),
            ("Deleted Items", "Trash", "trash", 6),
        ];
        for (name, remote, role, order) in defaults {
            self.upsert_folder(account_id, name, remote, role, order)?;
        }
        self.list_folders(Some(account_id))
    }

    pub fn upsert_folder(
        &self,
        account_id: &str,
        name: &str,
        remote_name: &str,
        role: &str,
        sort_order: i64,
    ) -> Result<String, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let existing: Option<String> = conn
            .query_row(
                "SELECT id FROM folders WHERE account_id = ?1 AND remote_name = ?2",
                params![account_id, remote_name],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;

        if let Some(id) = existing {
            return Ok(id);
        }

        // If this is a standard role (e.g. Gmail's "[Gmail]/Sent Mail" replacing default "Sent"),
        // reuse an existing empty placeholder folder of the same role to avoid duplicate folders.
        if matches!(role, "inbox" | "sent" | "drafts" | "archive" | "junk" | "trash") {
            let placeholder: Option<String> = conn
                .query_row(
                    "SELECT f.id FROM folders f
                     LEFT JOIN messages m ON m.folder_id = f.id
                     WHERE f.account_id = ?1 AND f.role = ?2
                     GROUP BY f.id
                     HAVING COUNT(m.id) = 0
                     LIMIT 1",
                    params![account_id, role],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            if let Some(pid) = placeholder {
                conn.execute(
                    "UPDATE folders SET remote_name = ?1, name = ?2, sort_order = ?3 WHERE id = ?4",
                    params![remote_name, name, sort_order, pid],
                )
                .map_err(|e| e.to_string())?;
                return Ok(pid);
            }
        }

        let id = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO folders (id, account_id, name, remote_name, role, sort_order)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![id, account_id, name, remote_name, role, sort_order],
        )
        .map_err(|e| e.to_string())?;
        Ok(id)
    }

    pub fn list_folders(&self, account_id: Option<&str>) -> Result<Vec<Folder>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let sql = if account_id.is_some() {
            "SELECT f.id, f.account_id, f.name, f.remote_name, f.role, f.sort_order,
                    COALESCE(SUM(CASE WHEN m.is_read = 0 THEN 1 ELSE 0 END), 0) AS unread_count,
                    COUNT(m.id) AS total_count
             FROM folders f
             LEFT JOIN messages m ON m.folder_id = f.id
             WHERE f.account_id = ?1
             GROUP BY f.id
             ORDER BY f.sort_order ASC, f.name ASC"
        } else {
            "SELECT f.id, f.account_id, f.name, f.remote_name, f.role, f.sort_order,
                    COALESCE(SUM(CASE WHEN m.is_read = 0 THEN 1 ELSE 0 END), 0) AS unread_count,
                    COUNT(m.id) AS total_count
             FROM folders f
             LEFT JOIN messages m ON m.folder_id = f.id
             GROUP BY f.id
             ORDER BY f.account_id ASC, f.sort_order ASC, f.name ASC"
        };

        let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
        let map_row = |r: &rusqlite::Row<'_>| -> rusqlite::Result<Folder> {
            Ok(Folder {
                id: r.get(0)?,
                account_id: r.get(1)?,
                name: r.get(2)?,
                remote_name: r.get(3)?,
                role: r.get(4)?,
                sort_order: r.get(5)?,
                unread_count: r.get(6)?,
                total_count: r.get(7)?,
            })
        };

        let mut out = Vec::new();
        if let Some(aid) = account_id {
            let rows = stmt.query_map([aid], map_row).map_err(|e| e.to_string())?;
            for row in rows {
                out.push(row.map_err(|e| e.to_string())?);
            }
        } else {
            let rows = stmt.query_map([], map_row).map_err(|e| e.to_string())?;
            for row in rows {
                out.push(row.map_err(|e| e.to_string())?);
            }
        }
        Ok(out)
    }

    pub fn find_folder_by_role(
        &self,
        account_id: &str,
        role: &str,
    ) -> Result<Option<Folder>, String> {
        let mut matches: Vec<Folder> = self
            .list_folders(Some(account_id))?
            .into_iter()
            .filter(|f| f.role == role)
            .collect();
        if matches.len() <= 1 {
            return Ok(matches.into_iter().next());
        }
        // Prefer real server-discovered folders (e.g. "[Gmail]/Trash") or non-empty folders
        // over empty local default placeholders ("Trash", "Archive", "Junk", "Sent", "Drafts").
        let is_placeholder = |f: &Folder| {
            f.total_count == 0
                && matches!(
                    f.remote_name.as_str(),
                    "Trash" | "Archive" | "Junk" | "Sent" | "Drafts"
                )
        };
        matches.sort_by_key(|f| (is_placeholder(f), -f.total_count));
        Ok(matches.into_iter().next())
    }

    pub fn get_folder(&self, folder_id: &str) -> Result<Folder, String> {
        let all = self.list_folders(None)?;
        all.into_iter()
            .find(|f| f.id == folder_id)
            .ok_or_else(|| "Folder not found".to_string())
    }

    // ---------- Messages ----------

    #[allow(clippy::too_many_arguments)]
    pub fn insert_message(
        &self,
        account_id: &str,
        folder_id: &str,
        remote_uid: Option<u32>,
        message_id: Option<&str>,
        thread_id: &str,
        from_name: &str,
        from_email: &str,
        to: &[EmailAddress],
        cc: &[EmailAddress],
        bcc: &[EmailAddress],
        subject: &str,
        snippet: &str,
        body_html: &str,
        body_text: &str,
        date_iso: &str,
        is_read: bool,
        is_flagged: bool,
        is_pinned: bool,
        is_focused: bool,
        categories: &[String],
        attachments: &[AttachmentPayload],
    ) -> Result<String, String> {
        let (id, _) = self.upsert_message_with_status(
            account_id,
            folder_id,
            remote_uid,
            message_id,
            thread_id,
            from_name,
            from_email,
            to,
            cc,
            bcc,
            subject,
            snippet,
            body_html,
            body_text,
            date_iso,
            is_read,
            is_flagged,
            is_pinned,
            is_focused,
            categories,
            attachments,
        )?;
        Ok(id)
    }

    /// Inserts a message or updates its remote read/flagged flags if `(folder_id, remote_uid)` already exists.
    /// Returns `(message_id, was_inserted_new)`.
    #[allow(clippy::too_many_arguments)]
    pub fn upsert_message_with_status(
        &self,
        account_id: &str,
        folder_id: &str,
        remote_uid: Option<u32>,
        message_id: Option<&str>,
        thread_id: &str,
        from_name: &str,
        from_email: &str,
        to: &[EmailAddress],
        cc: &[EmailAddress],
        bcc: &[EmailAddress],
        subject: &str,
        snippet: &str,
        body_html: &str,
        body_text: &str,
        date_iso: &str,
        is_read: bool,
        is_flagged: bool,
        is_pinned: bool,
        is_focused: bool,
        categories: &[String],
        attachments: &[AttachmentPayload],
    ) -> Result<(String, bool), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        if let Some(uid) = remote_uid {
            let existing: Option<String> = conn
                .query_row(
                    "SELECT id FROM messages WHERE folder_id = ?1 AND remote_uid = ?2",
                    params![folder_id, uid as i64],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            if let Some(eid) = existing {
                conn.execute(
                    "UPDATE messages SET is_read = ?1, is_flagged = ?2 WHERE id = ?3",
                    params![
                        if is_read { 1 } else { 0 },
                        if is_flagged { 1 } else { 0 },
                        eid
                    ],
                )
                .map_err(|e| e.to_string())?;
                return Ok((eid, false));
            }

            // Re-bind a locally moved message (whose remote_uid was cleared on move) by Message-ID
            if let Some(mid) = message_id.filter(|s| !s.trim().is_empty()) {
                let moved_match: Option<String> = conn
                    .query_row(
                        "SELECT id FROM messages
                         WHERE folder_id = ?1 AND message_id = ?2 AND remote_uid IS NULL
                         LIMIT 1",
                        params![folder_id, mid],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(|e| e.to_string())?;
                if let Some(eid) = moved_match {
                    conn.execute(
                        "UPDATE messages
                         SET remote_uid = ?1, is_read = ?2, is_flagged = ?3
                         WHERE id = ?4",
                        params![
                            uid as i64,
                            if is_read { 1 } else { 0 },
                            if is_flagged { 1 } else { 0 },
                            eid
                        ],
                    )
                    .map_err(|e| e.to_string())?;
                    return Ok((eid, false));
                }
            }
        }

        let id = Uuid::new_v4().to_string();
        let to_json = serde_json::to_string(to).unwrap_or_else(|_| "[]".to_string());
        let cc_json = serde_json::to_string(cc).unwrap_or_else(|_| "[]".to_string());
        let bcc_json = serde_json::to_string(bcc).unwrap_or_else(|_| "[]".to_string());
        let cat_json = serde_json::to_string(categories).unwrap_or_else(|_| "[]".to_string());
        let has_att = if attachments.is_empty() { 0 } else { 1 };
        let created_at = Utc::now().to_rfc3339();

        conn.execute(
            "INSERT INTO messages (
                id, account_id, folder_id, remote_uid, message_id, thread_id,
                from_name, from_email, to_json, cc_json, bcc_json,
                subject, snippet, body_html, body_text, date_iso,
                is_read, is_flagged, is_pinned, is_focused, has_attachments,
                categories_json, created_at
             ) VALUES (
                ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23
             )",
            params![
                id,
                account_id,
                folder_id,
                remote_uid.map(|u| u as i64),
                message_id,
                thread_id,
                from_name,
                from_email,
                to_json,
                cc_json,
                bcc_json,
                subject,
                snippet,
                body_html,
                body_text,
                date_iso,
                if is_read { 1 } else { 0 },
                if is_flagged { 1 } else { 0 },
                if is_pinned { 1 } else { 0 },
                if is_focused { 1 } else { 0 },
                has_att,
                cat_json,
                created_at
            ],
        )
        .map_err(|e| format!("Insert message error: {e}"))?;

        conn.execute(
            "INSERT INTO messages_fts (message_pk, subject, from_name, from_email, snippet, body_text)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![id, subject, from_name, from_email, snippet, body_text],
        )
        .map_err(|e| format!("Insert FTS error: {e}"))?;

        for att in attachments {
            let decoded_len = base64::engine::general_purpose::STANDARD
                .decode(&att.content_base64)
                .map(|b| b.len() as i64)
                .unwrap_or((att.content_base64.len() * 3 / 4) as i64);
            conn.execute(
                "INSERT INTO attachments (id, message_id, filename, mime_type, size_bytes, content_base64)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    Uuid::new_v4().to_string(),
                    id,
                    att.filename,
                    att.mime_type,
                    decoded_len,
                    att.content_base64
                ],
            )
            .map_err(|e| format!("Insert attachment error: {e}"))?;
        }

        Ok((id, true))
    }

    fn build_fts5_query(raw: &str) -> Option<String> {
        let tokens: Vec<String> = raw
            .split(|c: char| !c.is_alphanumeric() && c != '_')
            .filter(|t| !t.is_empty())
            .map(|t| format!("\"{}\"*", t.replace('"', "")))
            .collect();
        if tokens.is_empty() {
            None
        } else {
            Some(tokens.join(" AND "))
        }
    }

    pub fn list_messages(&self, filter: &MessageFilter) -> Result<Vec<MessageSummary>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut clauses: Vec<String> = Vec::new();
        let mut values: Vec<rusqlite::types::Value> = Vec::new();

        let trimmed_query = filter.query.as_deref().unwrap_or("").trim().to_string();

        if trimmed_query.is_empty() {
            if filter.folder_id == "snoozed" {
                clauses.push("m.snoozed_until IS NOT NULL".to_string());
            } else if filter.folder_id == "unified-inbox" {
                clauses.push(
                    "m.folder_id IN (SELECT id FROM folders WHERE role = 'inbox')".to_string(),
                );
                clauses.push("m.snoozed_until IS NULL".to_string());
            } else {
                clauses.push("m.folder_id = ?".to_string());
                values.push(rusqlite::types::Value::Text(filter.folder_id.clone()));
                clauses.push("m.snoozed_until IS NULL".to_string());
            }

            if let Some(tab) = filter.tab.as_deref() {
                if tab == "focused" {
                    clauses.push("m.is_focused = 1".to_string());
                } else if tab == "other" {
                    clauses.push("m.is_focused = 0".to_string());
                }
            }
        } else {
            let like = format!("%{}%", trimmed_query);
            if let Some(fts_q) = Self::build_fts5_query(&trimmed_query) {
                clauses.push(
                    "(m.id IN (SELECT message_pk FROM messages_fts WHERE messages_fts MATCH ?) \
                      OR m.subject LIKE ? OR m.from_name LIKE ? OR m.from_email LIKE ?)"
                        .to_string(),
                );
                values.push(rusqlite::types::Value::Text(fts_q));
                for _ in 0..3 {
                    values.push(rusqlite::types::Value::Text(like.clone()));
                }
            } else {
                clauses.push(
                    "(m.subject LIKE ? OR m.from_name LIKE ? OR m.from_email LIKE ? OR m.snippet LIKE ? OR m.body_text LIKE ?)"
                        .to_string(),
                );
                for _ in 0..5 {
                    values.push(rusqlite::types::Value::Text(like.clone()));
                }
            }
        }

        if let Some(f) = filter.filter.as_deref() {
            match f {
                "unread" => clauses.push("m.is_read = 0".to_string()),
                "flagged" => clauses.push("m.is_flagged = 1".to_string()),
                "attachments" => clauses.push("m.has_attachments = 1".to_string()),
                _ => {}
            }
        }

        let where_sql = if clauses.is_empty() {
            String::new()
        } else {
            format!("WHERE {}", clauses.join(" AND "))
        };

        let sql = format!(
            "SELECT m.id, m.account_id, m.folder_id, m.remote_uid, m.message_id, m.thread_id,
                    m.from_name, m.from_email, m.to_json, m.subject, m.snippet, m.date_iso,
                    m.is_read, m.is_flagged, m.is_pinned, m.is_focused, m.has_attachments,
                    m.categories_json, m.snoozed_until,
                    (SELECT COUNT(*) FROM messages m2 WHERE m2.account_id = m.account_id AND m2.thread_id = m.thread_id) AS thread_count
             FROM messages m
             {where_sql}
             ORDER BY m.is_pinned DESC, m.date_iso DESC
             LIMIT 250"
        );

        let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
        let params_refs: Vec<&dyn rusqlite::ToSql> =
            values.iter().map(|v| v as &dyn rusqlite::ToSql).collect();

        let rows = stmt
            .query_map(params_refs.as_slice(), |r| {
                let to_str: String = r.get(8)?;
                let cat_str: String = r.get(17)?;
                Ok(MessageSummary {
                    id: r.get(0)?,
                    account_id: r.get(1)?,
                    folder_id: r.get(2)?,
                    remote_uid: r.get::<_, Option<i64>>(3)?.map(|v| v as u32),
                    message_id: r.get(4)?,
                    thread_id: r.get(5)?,
                    from_name: r.get(6)?,
                    from_email: r.get(7)?,
                    to: serde_json::from_str(&to_str).unwrap_or_default(),
                    subject: r.get(9)?,
                    snippet: r.get(10)?,
                    date_iso: r.get(11)?,
                    is_read: r.get::<_, i64>(12)? != 0,
                    is_flagged: r.get::<_, i64>(13)? != 0,
                    is_pinned: r.get::<_, i64>(14)? != 0,
                    is_focused: r.get::<_, i64>(15)? != 0,
                    has_attachments: r.get::<_, i64>(16)? != 0,
                    categories: serde_json::from_str(&cat_str).unwrap_or_default(),
                    snoozed_until: r.get(18)?,
                    thread_count: r.get::<_, i64>(19).unwrap_or(1),
                })
            })
            .map_err(|e| e.to_string())?;

        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    pub fn parse_ics_invite(raw: &str) -> Option<CalendarInviteInfo> {
        if !raw.contains("BEGIN:VEVENT") {
            return None;
        }
        // Unfold RFC 5545 folded lines (CRLF + space/tab)
        let unfolded = raw
            .replace("\r\n ", "")
            .replace("\r\n\t", "")
            .replace("\n ", "")
            .replace("\n\t", "");

        let mut in_event = false;
        let mut summary = String::new();
        let mut dtstart = String::new();
        let mut dtend = String::new();
        let mut location = String::new();
        let mut description = String::new();
        let mut organizer = String::new();

        for line in unfolded.lines() {
            let trimmed = line.trim();
            if trimmed == "BEGIN:VEVENT" {
                in_event = true;
                continue;
            }
            if trimmed == "END:VEVENT" {
                break;
            }
            if !in_event {
                continue;
            }
            let Some((key_part, val_part)) = trimmed.split_once(':') else {
                continue;
            };
            let key = key_part.split(';').next().unwrap_or("").to_uppercase();
            let val = val_part
                .replace("\\n", "\n")
                .replace("\\,", ",")
                .replace("\\;", ";")
                .trim()
                .to_string();
            match key.as_str() {
                "SUMMARY" => summary = val,
                "DTSTART" => dtstart = Self::ics_date_to_iso(&val),
                "DTEND" => dtend = Self::ics_date_to_iso(&val),
                "LOCATION" => location = val,
                "DESCRIPTION" => description = val,
                "ORGANIZER" => organizer = val.trim_start_matches("mailto:").trim_start_matches("MAILTO:").to_string(),
                _ => {}
            }
        }

        if summary.is_empty() && dtstart.is_empty() {
            return None;
        }
        if summary.is_empty() {
            summary = "Calendar Invitation".to_string();
        }
        if dtstart.is_empty() {
            dtstart = Utc::now().format("%Y-%m-%dT%H:%M:%S").to_string();
        }
        if dtend.is_empty() {
            dtend = dtstart.clone();
        }
        Some(CalendarInviteInfo {
            summary,
            start_iso: dtstart,
            end_iso: dtend,
            location,
            description,
            organizer,
        })
    }

    fn ics_date_to_iso(raw: &str) -> String {
        let digits: String = raw.chars().filter(|c| c.is_ascii_digit()).collect();
        if digits.len() >= 14 {
            format!(
                "{}-{}-{}T{}:{}:{}",
                &digits[0..4],
                &digits[4..6],
                &digits[6..8],
                &digits[8..10],
                &digits[10..12],
                &digits[12..14]
            )
        } else if digits.len() >= 8 {
            format!("{}-{}-{}T09:00:00", &digits[0..4], &digits[4..6], &digits[6..8])
        } else {
            raw.to_string()
        }
    }

    pub fn set_message_extras(
        &self,
        message_id: &str,
        unsubscribe_url: Option<&str>,
        ics_raw: Option<&str>,
    ) -> Result<(), String> {
        if unsubscribe_url.is_none() && ics_raw.is_none() {
            return Ok(());
        }
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "UPDATE messages
             SET unsubscribe_url = COALESCE(?1, unsubscribe_url),
                 ics_raw = COALESCE(?2, ics_raw)
             WHERE id = ?3",
            params![unsubscribe_url, ics_raw, message_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn get_message_detail(&self, message_id: &str) -> Result<MessageDetail, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let (mut out, ics_raw) = conn
            .query_row(
                "SELECT m.id, m.account_id, m.folder_id, m.remote_uid, m.message_id, m.thread_id,
                        m.from_name, m.from_email, m.to_json, m.cc_json, m.bcc_json, m.subject, m.snippet,
                        m.body_html, m.body_text, m.date_iso, m.is_read, m.is_flagged, m.is_pinned,
                        m.is_focused, m.has_attachments, m.categories_json,
                        m.unsubscribe_url, m.snoozed_until, m.ics_raw,
                        (SELECT COUNT(*) FROM messages m2 WHERE m2.account_id = m.account_id AND m2.thread_id = m.thread_id)
                 FROM messages m WHERE m.id = ?1",
                [message_id],
                |r| {
                    let to_str: String = r.get(8)?;
                    let cc_str: String = r.get(9)?;
                    let bcc_str: String = r.get(10)?;
                    let cat_str: String = r.get(21)?;
                    let unsub: Option<String> = r.get(22)?;
                    let snoozed: Option<String> = r.get(23)?;
                    let ics: Option<String> = r.get(24)?;
                    let tcount: i64 = r.get::<_, i64>(25).unwrap_or(1);
                    Ok((
                        MessageDetail {
                            summary: MessageSummary {
                                id: r.get(0)?,
                                account_id: r.get(1)?,
                                folder_id: r.get(2)?,
                                remote_uid: r.get::<_, Option<i64>>(3)?.map(|v| v as u32),
                                message_id: r.get(4)?,
                                thread_id: r.get(5)?,
                                from_name: r.get(6)?,
                                from_email: r.get(7)?,
                                to: serde_json::from_str(&to_str).unwrap_or_default(),
                                subject: r.get(11)?,
                                snippet: r.get(12)?,
                                date_iso: r.get(15)?,
                                is_read: r.get::<_, i64>(16)? != 0,
                                is_flagged: r.get::<_, i64>(17)? != 0,
                                is_pinned: r.get::<_, i64>(18)? != 0,
                                is_focused: r.get::<_, i64>(19)? != 0,
                                has_attachments: r.get::<_, i64>(20)? != 0,
                                categories: serde_json::from_str(&cat_str).unwrap_or_default(),
                                snoozed_until: snoozed,
                                thread_count: tcount,
                            },
                            cc: serde_json::from_str(&cc_str).unwrap_or_default(),
                            bcc: serde_json::from_str(&bcc_str).unwrap_or_default(),
                            body_html: r.get(13)?,
                            body_text: r.get(14)?,
                            attachments: Vec::new(),
                            unsubscribe_url: unsub,
                            calendar_invite: None,
                        },
                        ics,
                    ))
                },
            )
            .map_err(|e| format!("Message not found: {e}"))?;

        let mut stmt = conn
            .prepare(
                "SELECT id, message_id, filename, mime_type, size_bytes, content_base64
                 FROM attachments WHERE message_id = ?1",
            )
            .map_err(|e| e.to_string())?;
        let atts = stmt
            .query_map([message_id], |r| {
                Ok((
                    AttachmentMeta {
                        id: r.get(0)?,
                        message_id: r.get(1)?,
                        filename: r.get(2)?,
                        mime_type: r.get(3)?,
                        size_bytes: r.get(4)?,
                    },
                    r.get::<_, String>(5)?,
                ))
            })
            .map_err(|e| e.to_string())?;

        let mut list = Vec::new();
        let mut att_ics: Option<String> = None;
        for a in atts {
            let (meta, b64) = a.map_err(|e| e.to_string())?;
            if att_ics.is_none()
                && (meta.filename.to_lowercase().ends_with(".ics")
                    || meta.mime_type.to_lowercase().contains("text/calendar"))
            {
                if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(&b64) {
                    if let Ok(text) = String::from_utf8(bytes) {
                        att_ics = Some(text);
                    }
                }
            }
            list.push(meta);
        }

        out.attachments = list;
        if let Some(raw_ics) = ics_raw.or(att_ics) {
            out.calendar_invite = Self::parse_ics_invite(&raw_ics);
        }
        Ok(out)
    }

    pub fn get_thread_messages(
        &self,
        account_id: &str,
        thread_id: &str,
    ) -> Result<Vec<MessageDetail>, String> {
        let ids: Vec<String> = {
            let conn = self.conn.lock().map_err(|e| e.to_string())?;
            let mut stmt = conn
                .prepare(
                    "SELECT id FROM messages
                     WHERE account_id = ?1 AND thread_id = ?2
                     ORDER BY date_iso ASC
                     LIMIT 50",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map(params![account_id, thread_id], |r| r.get::<_, String>(0))
                .map_err(|e| e.to_string())?;
            let mut v = Vec::new();
            for row in rows {
                v.push(row.map_err(|e| e.to_string())?);
            }
            v
        };

        let mut out = Vec::with_capacity(ids.len());
        for id in ids {
            if let Ok(detail) = self.get_message_detail(&id) {
                out.push(detail);
            }
        }
        Ok(out)
    }

    pub fn snooze_message(&self, message_id: &str, until_iso: Option<&str>) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "UPDATE messages SET snoozed_until = ?1 WHERE id = ?2",
            params![until_iso, message_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn wake_due_snoozed_messages(&self) -> Result<Vec<MessageSummary>, String> {
        let now_iso = Utc::now().to_rfc3339();
        let due_ids: Vec<String> = {
            let conn = self.conn.lock().map_err(|e| e.to_string())?;
            let mut stmt = conn
                .prepare(
                    "SELECT id FROM messages
                     WHERE snoozed_until IS NOT NULL AND snoozed_until <= ?1",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([&now_iso], |r| r.get::<_, String>(0))
                .map_err(|e| e.to_string())?;
            let mut v = Vec::new();
            for row in rows {
                v.push(row.map_err(|e| e.to_string())?);
            }
            v
        };

        let mut woken = Vec::new();
        for id in due_ids {
            {
                let conn = self.conn.lock().map_err(|e| e.to_string())?;
                conn.execute(
                    "UPDATE messages SET snoozed_until = NULL, is_read = 0, date_iso = ?1 WHERE id = ?2",
                    params![now_iso, id],
                )
                .map_err(|e| e.to_string())?;
            }
            if let Ok(detail) = self.get_message_detail(&id) {
                woken.push(detail.summary);
            }
        }
        Ok(woken)
    }

    pub fn empty_folder(&self, folder_id: &str) -> Result<usize, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "DELETE FROM messages_fts WHERE message_pk IN (SELECT id FROM messages WHERE folder_id = ?1)",
            [folder_id],
        )
        .map_err(|e| e.to_string())?;
        let deleted = conn
            .execute("DELETE FROM messages WHERE folder_id = ?1", [folder_id])
            .map_err(|e| e.to_string())?;
        Ok(deleted)
    }

    pub fn get_oldest_remote_uid(&self, folder_id: &str) -> Result<Option<u32>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let uid: Option<i64> = conn
            .query_row(
                "SELECT MIN(remote_uid) FROM messages WHERE folder_id = ?1 AND remote_uid IS NOT NULL",
                [folder_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?
            .flatten();
        Ok(uid.map(|v| v as u32))
    }

    pub fn get_attachment_content(&self, attachment_id: &str) -> Result<(String, String, String), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.query_row(
            "SELECT filename, mime_type, content_base64 FROM attachments WHERE id = ?1",
            [attachment_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(|e| format!("Attachment not found: {e}"))
    }

    pub fn get_message_attachments_payloads(
        &self,
        message_id: &str,
    ) -> Result<Vec<AttachmentPayload>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT filename, mime_type, content_base64 FROM attachments WHERE message_id = ?1",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([message_id], |r| {
                Ok(AttachmentPayload {
                    filename: r.get(0)?,
                    mime_type: r.get(1)?,
                    content_base64: r.get(2)?,
                })
            })
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    pub fn update_message_flags(
        &self,
        message_id: &str,
        is_read: Option<bool>,
        is_flagged: Option<bool>,
        is_pinned: Option<bool>,
        is_focused: Option<bool>,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        if let Some(v) = is_read {
            conn.execute(
                "UPDATE messages SET is_read = ?1 WHERE id = ?2",
                params![if v { 1 } else { 0 }, message_id],
            )
            .map_err(|e| e.to_string())?;
        }
        if let Some(v) = is_flagged {
            conn.execute(
                "UPDATE messages SET is_flagged = ?1 WHERE id = ?2",
                params![if v { 1 } else { 0 }, message_id],
            )
            .map_err(|e| e.to_string())?;
        }
        if let Some(v) = is_pinned {
            conn.execute(
                "UPDATE messages SET is_pinned = ?1 WHERE id = ?2",
                params![if v { 1 } else { 0 }, message_id],
            )
            .map_err(|e| e.to_string())?;
        }
        if let Some(v) = is_focused {
            conn.execute(
                "UPDATE messages SET is_focused = ?1 WHERE id = ?2",
                params![if v { 1 } else { 0 }, message_id],
            )
            .map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn move_message(&self, message_id: &str, target_folder_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        // Clear remote_uid when moving between folders because IMAP UIDs are per-folder
        // and keeping the source UID causes UNIQUE(folder_id, remote_uid) collisions.
        conn.execute(
            "UPDATE messages SET folder_id = ?1, remote_uid = NULL, snoozed_until = NULL WHERE id = ?2",
            params![target_folder_id, message_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn suppress_remote_uid(
        &self,
        account_id: &str,
        folder_id: &str,
        remote_uid: u32,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT OR IGNORE INTO suppressed_uids (account_id, folder_id, remote_uid)
             VALUES (?1, ?2, ?3)",
            params![account_id, folder_id, remote_uid as i64],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn is_remote_uid_suppressed(
        &self,
        folder_id: &str,
        remote_uid: u32,
    ) -> Result<bool, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let found: Option<i64> = conn
            .query_row(
                "SELECT 1 FROM suppressed_uids WHERE folder_id = ?1 AND remote_uid = ?2",
                params![folder_id, remote_uid as i64],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        Ok(found.is_some())
    }

    pub fn delete_message_permanently(&self, message_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM messages_fts WHERE message_pk = ?1", [message_id])
            .map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM messages WHERE id = ?1", [message_id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    // ---------- Calendar Events ----------

    pub fn list_calendar_events(&self) -> Result<Vec<CalendarEvent>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, account_id, title, description, location, start_iso, end_iso,
                        all_day, color, attendees_json
                 FROM calendar_events ORDER BY start_iso ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                let att: String = r.get(9)?;
                Ok(CalendarEvent {
                    id: r.get(0)?,
                    account_id: r.get(1)?,
                    title: r.get(2)?,
                    description: r.get(3)?,
                    location: r.get(4)?,
                    start_iso: r.get(5)?,
                    end_iso: r.get(6)?,
                    all_day: r.get::<_, i64>(7)? != 0,
                    color: r.get(8)?,
                    attendees: serde_json::from_str(&att).unwrap_or_default(),
                })
            })
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    pub fn save_calendar_event(&self, input: &SaveCalendarEventInput) -> Result<CalendarEvent, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let id = input
            .id
            .clone()
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        let att_json = serde_json::to_string(&input.attendees).unwrap_or_else(|_| "[]".to_string());
        conn.execute(
            "INSERT INTO calendar_events (
                id, account_id, title, description, location, start_iso, end_iso, all_day, color, attendees_json
             ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)
             ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                description = excluded.description,
                location = excluded.location,
                start_iso = excluded.start_iso,
                end_iso = excluded.end_iso,
                all_day = excluded.all_day,
                color = excluded.color,
                attendees_json = excluded.attendees_json",
            params![
                id,
                input.account_id,
                input.title,
                input.description,
                input.location,
                input.start_iso,
                input.end_iso,
                if input.all_day { 1 } else { 0 },
                input.color,
                att_json
            ],
        )
        .map_err(|e| e.to_string())?;

        Ok(CalendarEvent {
            id,
            account_id: input.account_id.clone(),
            title: input.title.clone(),
            description: input.description.clone(),
            location: input.location.clone(),
            start_iso: input.start_iso.clone(),
            end_iso: input.end_iso.clone(),
            all_day: input.all_day,
            color: input.color.clone(),
            attendees: input.attendees.clone(),
        })
    }

    pub fn delete_calendar_event(&self, event_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM calendar_events WHERE id = ?1", [event_id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    // ---------- Contacts ----------

    pub fn list_contacts(&self) -> Result<Vec<Contact>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, display_name, email, phone, company, job_title, notes, avatar_color, is_favorite
                 FROM contacts ORDER BY is_favorite DESC, display_name ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(Contact {
                    id: r.get(0)?,
                    display_name: r.get(1)?,
                    email: r.get(2)?,
                    phone: r.get(3)?,
                    company: r.get(4)?,
                    job_title: r.get(5)?,
                    notes: r.get(6)?,
                    avatar_color: r.get(7)?,
                    is_favorite: r.get::<_, i64>(8)? != 0,
                })
            })
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    pub fn save_contact(&self, input: &SaveContactInput) -> Result<Contact, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let id = input
            .id
            .clone()
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        let color = input
            .avatar_color
            .clone()
            .filter(|c| !c.is_empty())
            .unwrap_or_else(|| "#0F6CBD".to_string());
        conn.execute(
            "INSERT INTO contacts (id, display_name, email, phone, company, job_title, notes, avatar_color, is_favorite)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)
             ON CONFLICT(id) DO UPDATE SET
                display_name = excluded.display_name,
                email = excluded.email,
                phone = excluded.phone,
                company = excluded.company,
                job_title = excluded.job_title,
                notes = excluded.notes,
                avatar_color = excluded.avatar_color,
                is_favorite = excluded.is_favorite",
            params![
                id,
                input.display_name,
                input.email,
                input.phone,
                input.company,
                input.job_title,
                input.notes,
                color,
                if input.is_favorite { 1 } else { 0 }
            ],
        )
        .map_err(|e| e.to_string())?;

        Ok(Contact {
            id,
            display_name: input.display_name.clone(),
            email: input.email.clone(),
            phone: input.phone.clone(),
            company: input.company.clone(),
            job_title: input.job_title.clone(),
            notes: input.notes.clone(),
            avatar_color: color,
            is_favorite: input.is_favorite,
        })
    }

    pub fn delete_contact(&self, contact_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM contacts WHERE id = ?1", [contact_id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::seed;

    fn in_memory_db() -> Database {
        let conn = Connection::open_in_memory().expect("in-memory sqlite");
        conn.execute_batch("PRAGMA foreign_keys = ON;")
            .expect("pragmas");
        let db = Database {
            conn: Mutex::new(conn),
            cipher: SecretCipher::ephemeral(),
            data_dir: None,
        };
        db.migrate().expect("migrate");
        db
    }

    #[test]
    fn seed_and_fts5_search_work() {
        let db = in_memory_db();
        seed::seed_demo_data_if_empty(&db).expect("seed");
        assert!(db.has_any_accounts().unwrap());

        let folders = db.list_folders(None).unwrap();
        let inbox = folders.iter().find(|f| f.role == "inbox").unwrap();
        assert!(inbox.unread_count >= 3);

        // Focused vs Other tab filtering
        let focused = db
            .list_messages(&MessageFilter {
                folder_id: inbox.id.clone(),
                tab: Some("focused".to_string()),
                filter: None,
                query: None,
            })
            .unwrap();
        let other = db
            .list_messages(&MessageFilter {
                folder_id: inbox.id.clone(),
                tab: Some("other".to_string()),
                filter: None,
                query: None,
            })
            .unwrap();
        assert!(!focused.is_empty());
        assert!(!other.is_empty());

        // FTS5 full-text search (matches both subject and body across seeded messages)
        let results = db
            .list_messages(&MessageFilter {
                folder_id: inbox.id.clone(),
                tab: None,
                filter: None,
                query: Some("FTS5".to_string()),
            })
            .unwrap();
        assert_eq!(results.len(), 2);
        assert!(results.iter().any(|m| m.subject.contains("FTS5")));

        // Substring / email search fallback
        let email_hits = db
            .list_messages(&MessageFilter {
                folder_id: inbox.id.clone(),
                tab: None,
                filter: None,
                query: Some("priya.nair@contoso.dev".to_string()),
            })
            .unwrap();
        assert!(!email_hits.is_empty());
    }

    #[test]
    fn upsert_folder_reuses_empty_placeholder() {
        let db = in_memory_db();
        seed::seed_demo_data_if_empty(&db).unwrap();
        let acc_id = "demo-outlook-account";
        // Trash folder starts empty in demo seed
        let initial_trash = db.find_folder_by_role(acc_id, "trash").unwrap().unwrap();
        let updated_id = db
            .upsert_folder(acc_id, "Deleted Items", "[Gmail]/Trash", "trash", 6)
            .unwrap();
        assert_eq!(initial_trash.id, updated_id);
        let after = db.get_folder(&updated_id).unwrap();
        assert_eq!(after.remote_name, "[Gmail]/Trash");
    }

    #[test]
    fn settings_roundtrip_persists_auto_sync() {
        let db = in_memory_db();
        let mut s = db.get_settings().unwrap();
        assert_eq!(s.auto_sync_minutes, 5);
        s.theme = "dark".to_string();
        s.auto_sync_minutes = 15;
        s.microsoft_client_id = "  test-client-id  ".to_string();
        let saved = db.save_settings(&s).unwrap();
        assert_eq!(saved.theme, "dark");
        assert_eq!(saved.auto_sync_minutes, 15);
        assert_eq!(saved.microsoft_client_id, "test-client-id");
    }

    #[test]
    fn attachments_and_flags_sync_roundtrip() {
        let db = in_memory_db();
        seed::seed_demo_data_if_empty(&db).unwrap();
        let folders = db.list_folders(None).unwrap();
        let inbox = folders.iter().find(|f| f.role == "inbox").unwrap();

        let (id1, inserted1) = db
            .upsert_message_with_status(
                "demo-outlook-account",
                &inbox.id,
                Some(999),
                Some("<uid-999@test>"),
                "t-999",
                "Tester",
                "tester@example.com",
                &[],
                &[],
                &[],
                "Attachment Test",
                "hello",
                "<p>hello</p>",
                "hello",
                &Utc::now().to_rfc3339(),
                false,
                false,
                false,
                true,
                &[],
                &[AttachmentPayload {
                    filename: "hello.txt".to_string(),
                    mime_type: "text/plain".to_string(),
                    content_base64: base64::engine::general_purpose::STANDARD.encode("hi"),
                }],
            )
            .unwrap();
        assert!(inserted1);

        // Re-syncing same UID updates remote flags without duplicating message
        let (id2, inserted2) = db
            .upsert_message_with_status(
                "demo-outlook-account",
                &inbox.id,
                Some(999),
                Some("<uid-999@test>"),
                "t-999",
                "Tester",
                "tester@example.com",
                &[],
                &[],
                &[],
                "Attachment Test",
                "hello",
                "<p>hello</p>",
                "hello",
                &Utc::now().to_rfc3339(),
                true,
                true,
                false,
                true,
                &[],
                &[],
            )
            .unwrap();
        assert!(!inserted2);
        assert_eq!(id1, id2);

        let detail = db.get_message_detail(&id1).unwrap();
        assert!(detail.summary.is_read);
        assert!(detail.summary.is_flagged);
        let payloads = db.get_message_attachments_payloads(&id1).unwrap();
        assert_eq!(payloads.len(), 1);
        assert_eq!(payloads[0].filename, "hello.txt");
    }

    #[test]
    fn calendar_and_contacts_crud() {
        let db = in_memory_db();
        seed::seed_demo_data_if_empty(&db).unwrap();

        let ev = db
            .save_calendar_event(&SaveCalendarEventInput {
                id: None,
                account_id: "demo-outlook-account".to_string(),
                title: "Sprint Demo".to_string(),
                description: "Demo".to_string(),
                location: "Room A".to_string(),
                start_iso: "2026-12-01T10:00:00".to_string(),
                end_iso: "2026-12-01T11:00:00".to_string(),
                all_day: false,
                color: "#0F6CBD".to_string(),
                attendees: vec!["a@b.com".to_string()],
            })
            .unwrap();
        assert!(db.list_calendar_events().unwrap().iter().any(|e| e.id == ev.id));
        db.delete_calendar_event(&ev.id).unwrap();
        assert!(!db.list_calendar_events().unwrap().iter().any(|e| e.id == ev.id));

        let c = db
            .save_contact(&SaveContactInput {
                id: None,
                display_name: "Sam Lee".to_string(),
                email: "sam@example.com".to_string(),
                phone: "555-1234".to_string(),
                company: "Acme".to_string(),
                job_title: "CTO".to_string(),
                notes: "".to_string(),
                avatar_color: None,
                is_favorite: true,
            })
            .unwrap();
        assert!(db.list_contacts().unwrap().iter().any(|x| x.id == c.id));
        db.delete_contact(&c.id).unwrap();
        assert!(!db.list_contacts().unwrap().iter().any(|x| x.id == c.id));
    }

    #[test]
    fn unified_inbox_combines_accounts_and_supports_all_tab() {
        let db = in_memory_db();
        seed::seed_demo_data_if_empty(&db).unwrap();

        // Add a second account with an inbox message
        let acc2_id = "second-test-account".to_string();
        db.insert_account(&AccountSecrets {
            account: Account {
                id: acc2_id.clone(),
                provider: "google".to_string(),
                display_name: "Second Gmail".to_string(),
                email: "second@gmail.com".to_string(),
                imap_host: "imap.gmail.com".to_string(),
                imap_port: 993,
                imap_security: "tls".to_string(),
                smtp_host: "smtp.gmail.com".to_string(),
                smtp_port: 587,
                smtp_security: "starttls".to_string(),
                auth_type: "oauth2".to_string(),
                color: "#D13438".to_string(),
                is_default: false,
                last_synced_at: None,
                signature_html: String::new(),
            },
            password: None,
            access_token: None,
            refresh_token: None,
            token_expires_at: None,
        })
        .unwrap();
        let acc2_folders = db.ensure_default_folders(&acc2_id).unwrap();
        let acc2_inbox = acc2_folders.iter().find(|f| f.role == "inbox").unwrap();
        db.insert_message(
            &acc2_id,
            &acc2_inbox.id,
            Some(1),
            Some("<acc2-1@gmail.com>"),
            "t-acc2",
            "Second Sender",
            "friend@example.com",
            &[],
            &[],
            &[],
            "Hello from Account 2",
            "Testing unified inbox",
            "<p>Hi</p>",
            "Hi",
            &Utc::now().to_rfc3339(),
            false,
            false,
            false,
            true,
            &[],
            &[],
        )
        .unwrap();

        let all_unified = db
            .list_messages(&MessageFilter {
                folder_id: "unified-inbox".to_string(),
                tab: Some("all".to_string()),
                filter: None,
                query: None,
            })
            .unwrap();
        let focused_unified = db
            .list_messages(&MessageFilter {
                folder_id: "unified-inbox".to_string(),
                tab: Some("focused".to_string()),
                filter: None,
                query: None,
            })
            .unwrap();
        let other_unified = db
            .list_messages(&MessageFilter {
                folder_id: "unified-inbox".to_string(),
                tab: Some("other".to_string()),
                filter: None,
                query: None,
            })
            .unwrap();

        assert!(all_unified.iter().any(|m| m.account_id == "demo-outlook-account"));
        assert!(all_unified.iter().any(|m| m.account_id == acc2_id));
        assert_eq!(all_unified.len(), focused_unified.len() + other_unified.len());
    }

    #[test]
    fn encrypted_account_secrets_roundtrip_and_signature_update() {
        let db = in_memory_db();
        let acc_id = "enc-test-account".to_string();
        db.insert_account(&AccountSecrets {
            account: Account {
                id: acc_id.clone(),
                provider: "google".to_string(),
                display_name: "Encrypted User".to_string(),
                email: "enc@gmail.com".to_string(),
                imap_host: "imap.gmail.com".to_string(),
                imap_port: 993,
                imap_security: "tls".to_string(),
                smtp_host: "smtp.gmail.com".to_string(),
                smtp_port: 587,
                smtp_security: "starttls".to_string(),
                auth_type: "oauth2".to_string(),
                color: "#D13438".to_string(),
                is_default: false,
                last_synced_at: None,
                signature_html: "<p>Initial Sig</p>".to_string(),
            },
            password: Some("super-secret-pass".to_string()),
            access_token: Some("ya29.access-token".to_string()),
            refresh_token: Some("1//refresh-token".to_string()),
            token_expires_at: Some(9999999999),
        })
        .unwrap();

        // Raw database value must be encrypted with enc:v1: prefix
        {
            let conn = db.conn.lock().unwrap();
            let raw_pw: String = conn
                .query_row(
                    "SELECT password FROM accounts WHERE id = ?1",
                    [&acc_id],
                    |r| r.get(0),
                )
                .unwrap();
            assert!(raw_pw.starts_with("enc:v1:"));
            assert_ne!(raw_pw, "super-secret-pass");
        }

        let loaded = db.get_account_secrets(&acc_id).unwrap();
        assert_eq!(loaded.password.as_deref(), Some("super-secret-pass"));
        assert_eq!(loaded.access_token.as_deref(), Some("ya29.access-token"));
        assert_eq!(loaded.refresh_token.as_deref(), Some("1//refresh-token"));
        assert_eq!(loaded.account.signature_html, "<p>Initial Sig</p>");

        db.update_account_signature(&acc_id, "<p>Updated Sig</p>")
            .unwrap();
        let updated = db
            .update_account_profile(&acc_id, "Work Mail", "#8764B8")
            .unwrap();
        assert_eq!(updated.display_name, "Work Mail");
        assert_eq!(updated.color, "#8764B8");
        assert!(db.update_account_profile(&acc_id, "   ", "#107C10").is_err());

        let reloaded = db.get_account_secrets(&acc_id).unwrap();
        assert_eq!(reloaded.account.signature_html, "<p>Updated Sig</p>");
        assert_eq!(reloaded.account.display_name, "Work Mail");
        assert_eq!(reloaded.account.color, "#8764B8");
    }

    #[test]
    fn snooze_and_wake_lifecycle() {
        let db = in_memory_db();
        seed::seed_demo_data_if_empty(&db).unwrap();
        let inbox = db
            .find_folder_by_role("demo-outlook-account", "inbox")
            .unwrap()
            .unwrap();
        let msgs = db
            .list_messages(&MessageFilter {
                folder_id: inbox.id.clone(),
                tab: Some("all".to_string()),
                filter: None,
                query: None,
            })
            .unwrap();
        let target_id = msgs[0].id.clone();

        // Snooze into the past so wake_due_snoozed_messages wakes it immediately
        db.snooze_message(&target_id, Some("2020-01-01T00:00:00Z"))
            .unwrap();
        let after_snooze = db
            .list_messages(&MessageFilter {
                folder_id: inbox.id.clone(),
                tab: Some("all".to_string()),
                filter: None,
                query: None,
            })
            .unwrap();
        assert!(!after_snooze.iter().any(|m| m.id == target_id));

        let snoozed_list = db
            .list_messages(&MessageFilter {
                folder_id: "snoozed".to_string(),
                tab: None,
                filter: None,
                query: None,
            })
            .unwrap();
        assert!(snoozed_list.iter().any(|m| m.id == target_id));

        let woken = db.wake_due_snoozed_messages().unwrap();
        assert!(woken.iter().any(|m| m.id == target_id && !m.is_read));
    }

    #[test]
    fn ics_invite_parsing_and_threads_and_empty_folder() {
        let db = in_memory_db();
        seed::seed_demo_data_if_empty(&db).unwrap();
        let trash = db
            .find_folder_by_role("demo-outlook-account", "trash")
            .unwrap()
            .unwrap();

        let id1 = db
            .insert_message(
                "demo-outlook-account",
                &trash.id,
                Some(10),
                Some("<t1@example.com>"),
                "project-sync",
                "Alice",
                "alice@example.com",
                &[],
                &[],
                &[],
                "Project Sync",
                "First msg",
                "<p>First</p>",
                "First",
                "2026-12-01T10:00:00Z",
                true,
                false,
                false,
                true,
                &[],
                &[],
            )
            .unwrap();

        let id2 = db
            .insert_message(
                "demo-outlook-account",
                &trash.id,
                Some(11),
                Some("<t2@example.com>"),
                "project-sync",
                "Bob",
                "bob@example.com",
                &[],
                &[],
                &[],
                "Re: Project Sync",
                "Second msg",
                "<p>Second</p>",
                "Second",
                "2026-12-01T11:00:00Z",
                false,
                false,
                false,
                true,
                &[],
                &[],
            )
            .unwrap();

        let ics = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Quarterly Review\r\nDTSTART:20261215T140000Z\r\nDTEND:20261215T150000Z\r\nLOCATION:Boardroom 3\r\nORGANIZER:mailto:boss@example.com\r\nEND:VEVENT\r\nEND:VCALENDAR";
        db.set_message_extras(&id2, Some("https://example.com/unsub"), Some(ics))
            .unwrap();

        let detail = db.get_message_detail(&id2).unwrap();
        assert_eq!(detail.summary.thread_count, 2);
        assert_eq!(
            detail.unsubscribe_url.as_deref(),
            Some("https://example.com/unsub")
        );
        let inv = detail.calendar_invite.expect("parsed calendar invite");
        assert_eq!(inv.summary, "Quarterly Review");
        assert_eq!(inv.location, "Boardroom 3");
        assert_eq!(inv.organizer, "boss@example.com");

        let thread = db
            .get_thread_messages("demo-outlook-account", "project-sync")
            .unwrap();
        assert_eq!(thread.len(), 2);
        assert_eq!(thread[0].summary.id, id1);
        assert_eq!(thread[1].summary.id, id2);

        let deleted = db.empty_folder(&trash.id).unwrap();
        assert!(deleted >= 2);
        let remaining = db
            .list_messages(&MessageFilter {
                folder_id: trash.id,
                tab: None,
                filter: None,
                query: None,
            })
            .unwrap();
        assert!(remaining.is_empty());
    }

    #[test]
    fn move_to_trash_succeeds_even_when_remote_uid_collides() {
        let db = in_memory_db();
        seed::seed_demo_data_if_empty(&db).unwrap();
        let inbox = db
            .find_folder_by_role("demo-outlook-account", "inbox")
            .unwrap()
            .unwrap();
        let trash = db
            .find_folder_by_role("demo-outlook-account", "trash")
            .unwrap()
            .unwrap();

        // Both Inbox and Trash contain a message with remote_uid = 42 (common in IMAP/Gmail)
        let inbox_msg_id = db
            .insert_message(
                "demo-outlook-account",
                &inbox.id,
                Some(42),
                Some("<uid42-inbox@example.com>"),
                "t-42",
                "Sender A",
                "a@example.com",
                &[],
                &[],
                &[],
                "Inbox UID 42",
                "Hello",
                "<p>Hello</p>",
                "Hello",
                "2026-12-20T10:00:00Z",
                false,
                false,
                false,
                true,
                &[],
                &[],
            )
            .unwrap();

        let _trash_msg_id = db
            .insert_message(
                "demo-outlook-account",
                &trash.id,
                Some(42),
                Some("<uid42-trash@example.com>"),
                "t-42-old",
                "Sender B",
                "b@example.com",
                &[],
                &[],
                &[],
                "Trash UID 42",
                "Old",
                "<p>Old</p>",
                "Old",
                "2026-12-19T10:00:00Z",
                true,
                false,
                false,
                true,
                &[],
                &[],
            )
            .unwrap();

        // Previously this threw UNIQUE constraint failed: messages.folder_id, messages.remote_uid
        db.move_message(&inbox_msg_id, &trash.id).unwrap();
        let detail = db.get_message_detail(&inbox_msg_id).unwrap();
        assert_eq!(detail.summary.folder_id, trash.id);
        assert_eq!(detail.summary.remote_uid, None);

        // Next sync of Trash with its new server UID (99) re-binds the existing row instead of duplicating
        let (rebound_id, is_new) = db
            .upsert_message_with_status(
                "demo-outlook-account",
                &trash.id,
                Some(99),
                Some("<uid42-inbox@example.com>"),
                "t-42",
                "Sender A",
                "a@example.com",
                &[],
                &[],
                &[],
                "Inbox UID 42",
                "Hello",
                "<p>Hello</p>",
                "Hello",
                "2026-12-20T10:00:00Z",
                false,
                false,
                false,
                true,
                &[],
                &[],
            )
            .unwrap();
        assert_eq!(rebound_id, inbox_msg_id);
        assert!(!is_new);
        assert_eq!(db.get_message_detail(&inbox_msg_id).unwrap().summary.remote_uid, Some(99));

        // Verify delete_behavior persistence and local-only UID suppression
        let mut s = db.get_settings().unwrap();
        assert_eq!(s.delete_behavior, "trash");
        s.delete_behavior = "server_permanent".to_string();
        let saved = db.save_settings(&s).unwrap();
        assert_eq!(saved.delete_behavior, "server_permanent");

        assert!(!db.is_remote_uid_suppressed(&inbox.id, 777).unwrap());
        db.suppress_remote_uid("demo-outlook-account", &inbox.id, 777)
            .unwrap();
        assert!(db.is_remote_uid_suppressed(&inbox.id, 777).unwrap());
    }
}
