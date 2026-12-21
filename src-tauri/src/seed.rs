use crate::db::Database;
use crate::models::{
    Account, AccountSecrets, AttachmentPayload, EmailAddress, SaveCalendarEventInput,
    SaveContactInput,
};
use base64::Engine;
use chrono::{Duration, Utc};
use uuid::Uuid;

pub fn seed_demo_data_if_empty(db: &Database) -> Result<(), String> {
    if db.has_any_accounts()? {
        return Ok(());
    }

    let account_id = "demo-outlook-account".to_string();
    let now = Utc::now();

    let account = Account {
        id: account_id.clone(),
        provider: "demo".to_string(),
        display_name: "Alex Rivera (Demo)".to_string(),
        email: "alex.rivera@horizon-demo.com".to_string(),
        imap_host: "demo.local".to_string(),
        imap_port: 993,
        imap_security: "tls".to_string(),
        smtp_host: "demo.local".to_string(),
        smtp_port: 587,
        smtp_security: "starttls".to_string(),
        auth_type: "demo".to_string(),
        color: "#0F6CBD".to_string(),
        is_default: true,
        last_synced_at: Some(now.to_rfc3339()),
        signature_html: String::new(),
    };

    db.insert_account(&AccountSecrets {
        account,
        password: None,
        access_token: None,
        refresh_token: None,
        token_expires_at: None,
    })?;

    let folders = db.ensure_default_folders(&account_id)?;
    let folder_id = |role: &str| -> String {
        folders
            .iter()
            .find(|f| f.role == role)
            .map(|f| f.id.clone())
            .unwrap_or_default()
    };

    let inbox_id = folder_id("inbox");
    let sent_id = folder_id("sent");
    let drafts_id = folder_id("drafts");
    let archive_id = folder_id("archive");
    let junk_id = folder_id("junk");

    let me = vec![EmailAddress {
        name: "Alex Rivera".to_string(),
        email: "alex.rivera@horizon-demo.com".to_string(),
    }];

    let roadmap_csv = base64::engine::general_purpose::STANDARD.encode(
        "Milestone,Owner,Target Date,Status\nTauri v2 Cross-Platform Shell,Alex Rivera,2026-12-05,Completed\nOAuth 2.0 (Microsoft & Google),Priya Nair,2026-12-10,In Review\nIMAP/SMTP Sync Engine,Marcus Vance,2026-12-14,In Progress\nWindows/macOS/Linux Installers,Elena Rostova,2026-12-18,Planned\n",
    );
    let design_notes = base64::engine::general_purpose::STANDARD.encode(
        "Horizon Mail Design Review Notes\n=================================\n- Fluent 2 spacing tokens and crisp 3-pane layout\n- Focused / Other inbox triage tabs\n- Sandboxed HTML viewer with remote image protection\n- Full keyboard navigation and dark mode parity\n",
    );

    // 1. Welcome / Pinned Focused Email
    db.insert_message(
        &account_id,
        &inbox_id,
        Some(101),
        Some("<welcome-101@horizon-demo.com>"),
        "thread-welcome",
        "Horizon Mail Team",
        "welcome@horizon-demo.com",
        &me,
        &[],
        &[],
        "Welcome to Horizon Mail — Cross-Platform Outlook Experience",
        "Your workspace is ready! Connect Outlook.com, Microsoft 365, Gmail (OAuth 2.0), or any IMAP/SMTP server.",
        r#"<div style="font-family:'Segoe UI',system-ui,sans-serif;line-height:1.6;color:#242424;">
            <div style="background:linear-gradient(135deg,#0F6CBD,#115EA3);color:#fff;padding:24px;border-radius:8px;margin-bottom:20px;">
                <h2 style="margin:0 0 6px 0;font-weight:600;">Welcome to Horizon Mail</h2>
                <p style="margin:0;opacity:0.92;font-size:14px;">Built with TypeScript, React, and Tauri v2 for Windows, macOS, and Linux.</p>
            </div>
            <p>Hi Alex,</p>
            <p>This built-in <strong>Demo Account</strong> lets you explore the Outlook-inspired 3-pane interface right away—including Focused/Other tabs, rich compose, calendar events, contacts, and local SQLite search.</p>
            <h3 style="font-size:15px;margin-top:18px;color:#0F6CBD;">Connecting your real accounts</h3>
            <ul>
                <li><strong>Microsoft (Outlook.com / Microsoft 365):</strong> Click <em>Add account</em> in the sidebar, paste your Azure Entra ID Client ID in Settings, and sign in securely with OAuth 2.0 (PKCE).</li>
                <li><strong>Google (Gmail):</strong> Sign in with Google OAuth 2.0 or use an App Password via IMAP/SMTP.</li>
                <li><strong>Custom Mail Servers:</strong> Connect Fastmail, iCloud, Proton Bridge, or any IMAP/SMTP server.</li>
            </ul>
            <p style="margin-top:16px;">Try replying to this email, toggling <strong>Dark Mode</strong> in the header, or switching to <strong>Calendar</strong> and <strong>People</strong> on the left rail.</p>
        </div>"#,
        "Welcome to Horizon Mail! Connect Outlook.com, Microsoft 365, Gmail (OAuth 2.0), or any IMAP/SMTP server.",
        &(now - Duration::minutes(12)).to_rfc3339(),
        false,
        true,
        true,
        true,
        &["Product".to_string()],
        &[AttachmentPayload {
            filename: "Design-Review-Notes.txt".to_string(),
            mime_type: "text/plain".to_string(),
            content_base64: design_notes,
        }],
    )?;

    // 2. Urgent Focused Email with Attachment
    db.insert_message(
        &account_id,
        &inbox_id,
        Some(102),
        Some("<q4-roadmap-102@contoso.dev>"),
        "thread-roadmap",
        "Priya Nair",
        "priya.nair@contoso.dev",
        &me,
        &[EmailAddress {
            name: "Marcus Vance".to_string(),
            email: "marcus.vance@contoso.dev".to_string(),
        }],
        &[],
        "Q4 Desktop Release Roadmap & Sign-off",
        "Attached is the updated release tracker for Windows MSI, macOS DMG, and Linux AppImage installers.",
        r#"<div style="font-family:'Segoe UI',system-ui,sans-serif;line-height:1.6;">
            <p>Hi Alex,</p>
            <p>Attached is the updated Q4 release schedule for our cross-platform desktop build. The OAuth 2.0 loopback flow for Microsoft 365 and Gmail passed QA on Windows 11, macOS Sequoia, and Debian 13.</p>
            <blockquote style="border-left:3px solid #0F6CBD;margin:14px 0;padding:8px 14px;background:#F3F2F1;border-radius:0 6px 6px 0;">
                <strong>Action needed by Thursday 3:00 PM:</strong> Please confirm whether we should enable automatic background IMAP sync every 5 minutes by default.
            </blockquote>
            <p>Let's walk through the remaining items during tomorrow's Architecture Sync.</p>
            <p>Thanks,<br/><strong>Priya Nair</strong><br/><span style="color:#605E5C;">Engineering Manager, Desktop Platform</span></p>
        </div>"#,
        "Hi Alex, Attached is the updated Q4 release schedule for our cross-platform desktop build. Action needed by Thursday 3:00 PM.",
        &(now - Duration::hours(2)).to_rfc3339(),
        false,
        true,
        false,
        true,
        &["Work".to_string(), "Urgent".to_string()],
        &[AttachmentPayload {
            filename: "Q4-Release-Roadmap.csv".to_string(),
            mime_type: "text/csv".to_string(),
            content_base64: roadmap_csv,
        }],
    )?;

    // 3. Focused Email (Read)
    db.insert_message(
        &account_id,
        &inbox_id,
        Some(103),
        Some("<sync-103@contoso.dev>"),
        "thread-sync",
        "Marcus Vance",
        "marcus.vance@contoso.dev",
        &me,
        &[],
        &[],
        "Re: IMAP IDLE & Local SQLite FTS5 Benchmarks",
        "Search latency across 50,000 cached messages dropped to 6.4ms after switching to FTS5 triggers.",
        r#"<div style="font-family:'Segoe UI',system-ui,sans-serif;line-height:1.6;">
            <p>Hey Alex,</p>
            <p>Quick benchmark update from this morning's profiling run:</p>
            <table style="border-collapse:collapse;width:100%;max-width:520px;margin:12px 0;font-size:13px;">
                <tr style="background:#EFF6FC;"><th style="text-align:left;padding:8px;border:1px solid #D1D1D1;">Operation</th><th style="text-align:left;padding:8px;border:1px solid #D1D1D1;">Latency</th></tr>
                <tr><td style="padding:8px;border:1px solid #D1D1D1;">Cold app startup (Tauri v2)</td><td style="padding:8px;border:1px solid #D1D1D1;"><strong>240 ms</strong></td></tr>
                <tr><td style="padding:8px;border:1px solid #D1D1D1;">FTS5 full-text search (50k msgs)</td><td style="padding:8px;border:1px solid #D1D1D1;"><strong>6.4 ms</strong></td></tr>
                <tr><td style="padding:8px;border:1px solid #D1D1D1;">Idle RAM usage</td><td style="padding:8px;border:1px solid #D1D1D1;"><strong>~68 MB</strong></td></tr>
            </table>
            <p>Way leaner than Electron! Ready to merge once you've taken a look.</p>
            <p>— Marcus</p>
        </div>"#,
        "Hey Alex, Search latency across 50,000 cached messages dropped to 6.4ms after switching to FTS5.",
        &(now - Duration::hours(5)).to_rfc3339(),
        true,
        false,
        false,
        true,
        &["Engineering".to_string()],
        &[],
    )?;

    // 4. Focused Email (Unread)
    db.insert_message(
        &account_id,
        &inbox_id,
        Some(104),
        Some("<design-104@contoso.dev>"),
        "thread-design",
        "Elena Rostova",
        "elena.rostova@contoso.dev",
        &me,
        &[],
        &[],
        "Updated Fluent UI Dark Mode Tokens",
        "I refined the reading pane contrast ratios and hover states so dark mode matches Windows 11 Outlook.",
        r#"<div style="font-family:'Segoe UI',system-ui,sans-serif;line-height:1.6;">
            <p>Hi Alex,</p>
            <p>I just finished auditing our dark mode surfaces against WCAG AA contrast guidelines:</p>
            <ul>
                <li>Primary surface: <code>#1F1F1F</code></li>
                <li>Elevated card / reading pane: <code>#292929</code></li>
                <li>Unread accent indicator: <code>#479EF5</code></li>
            </ul>
            <p>Let me know how the new command bar feels on Linux and macOS as well.</p>
            <p>Best,<br/>Elena</p>
        </div>"#,
        "I refined the reading pane contrast ratios and hover states so dark mode matches Windows 11 Outlook.",
        &(now - Duration::days(1)).to_rfc3339(),
        false,
        false,
        false,
        true,
        &["Design".to_string()],
        &[],
    )?;

    // 5. "Other" Inbox Tab — Newsletter
    db.insert_message(
        &account_id,
        &inbox_id,
        Some(105),
        Some("<digest-105@rustweekly.example>"),
        "thread-digest",
        "Rust & Tauri Weekly",
        "newsletter@rustweekly.example",
        &me,
        &[],
        &[],
        "Issue #412: Building Native-Feeling Cross-Platform Apps with Tauri v2",
        "Highlights from this week: Tauri v2 mobile & desktop bundles, zero-copy MIME parsing, and OAuth PKCE best practices.",
        r#"<div style="font-family:'Segoe UI',system-ui,sans-serif;line-height:1.6;">
            <h3 style="color:#0F6CBD;">Rust &amp; Tauri Weekly — Issue #412</h3>
            <p>Top articles picked for desktop engineers this week:</p>
            <ol>
                <li><strong>Tauri v2 Capabilities &amp; Security:</strong> Fine-grained permissions per window.</li>
                <li><strong>Fast MIME parsing in Rust:</strong> Handling nested multiparts and RFC 2047 headers cleanly.</li>
                <li><strong>SQLite WAL + FTS5:</strong> Instant offline search in local-first desktop apps.</li>
            </ol>
            <p style="font-size:12px;color:#707070;">You are receiving this newsletter in your <strong>Other</strong> tab.</p>
        </div>"#,
        "Top articles picked for desktop engineers this week: Tauri v2, fast MIME parsing, SQLite FTS5.",
        &(now - Duration::hours(9)).to_rfc3339(),
        false,
        false,
        false,
        false,
        &["Newsletter".to_string()],
        &[],
    )?;

    // 6. "Other" Inbox Tab — Receipt/Notification
    db.insert_message(
        &account_id,
        &inbox_id,
        Some(106),
        Some("<github-106@notifications.example>"),
        "thread-gh",
        "GitHub Notifications",
        "notifications@github.example",
        &me,
        &[],
        &[],
        "[horizon-mail/desktop] PR #48 merged: Add XOAUTH2 support for SMTP",
        "priya-nair merged pull request #48 into main — All 3 platform CI checks (Windows, macOS, Linux) passed.",
        r#"<div style="font-family:'Segoe UI',system-ui,sans-serif;line-height:1.6;">
            <p><strong>priya-nair</strong> merged pull request <strong>#48</strong> into <code>main</code>.</p>
            <p>Checks passed:</p>
            <ul>
                <li>windows-latest (x64 MSI + NSIS) — Passed</li>
                <li>macos-latest (Universal DMG) — Passed</li>
                <li>ubuntu-latest (DEB + AppImage) — Passed</li>
            </ul>
        </div>"#,
        "priya-nair merged pull request #48 into main — All 3 platform CI checks passed.",
        &(now - Duration::days(2)).to_rfc3339(),
        true,
        false,
        false,
        false,
        &[],
        &[],
    )?;

    // 7. Sent Item
    db.insert_message(
        &account_id,
        &sent_id,
        Some(201),
        Some("<sent-201@horizon-demo.com>"),
        "thread-roadmap",
        "Alex Rivera",
        "alex.rivera@horizon-demo.com",
        &[EmailAddress {
            name: "Priya Nair".to_string(),
            email: "priya.nair@contoso.dev".to_string(),
        }],
        &[],
        &[],
        "Re: Architecture Sync Agenda",
        "Sounds great Priya! I'll demo the Outlook 3-pane layout and OAuth 2.0 wizard tomorrow morning.",
        r#"<div style="font-family:'Segoe UI',system-ui,sans-serif;line-height:1.6;">
            <p>Sounds great Priya! I'll demo the Outlook 3-pane layout, Focused/Other triage, and the Microsoft/Google OAuth 2.0 wizard tomorrow morning.</p>
            <p>Best,<br/>Alex</p>
        </div>"#,
        "Sounds great Priya! I'll demo the Outlook 3-pane layout and OAuth 2.0 wizard tomorrow morning.",
        &(now - Duration::hours(18)).to_rfc3339(),
        true,
        false,
        false,
        true,
        &[],
        &[],
    )?;

    // 8. Draft
    db.insert_message(
        &account_id,
        &drafts_id,
        None,
        Some("<draft-301@horizon-demo.com>"),
        "thread-draft-1",
        "Alex Rivera",
        "alex.rivera@horizon-demo.com",
        &[EmailAddress {
            name: "Elena Rostova".to_string(),
            email: "elena.rostova@contoso.dev".to_string(),
        }],
        &[],
        &[],
        "Feedback on Fluent Calendar & Contacts views",
        "Hi Elena, I reviewed the dark mode tokens and have a couple of quick suggestions for the calendar grid...",
        "<p>Hi Elena,</p><p>I reviewed the dark mode tokens and have a couple of quick suggestions for the calendar grid spacing.</p>",
        "Hi Elena, I reviewed the dark mode tokens and have a couple of quick suggestions for the calendar grid spacing.",
        &(now - Duration::hours(3)).to_rfc3339(),
        true,
        false,
        false,
        true,
        &[],
        &[],
    )?;

    // 9. Archive item
    db.insert_message(
        &account_id,
        &archive_id,
        Some(401),
        Some("<arch-401@contoso.dev>"),
        "thread-arch-1",
        "IT Security",
        "security@contoso.dev",
        &me,
        &[],
        &[],
        "OAuth 2.0 App Registration Approved",
        "Your desktop application registration for IMAP/SMTP OAuth 2.0 access has been approved.",
        "<p>Your Entra ID desktop application registration for <strong>Horizon Mail</strong> has been approved for internal testing.</p>",
        "Your desktop application registration for Horizon Mail has been approved.",
        &(now - Duration::days(6)).to_rfc3339(),
        true,
        false,
        false,
        true,
        &[],
        &[],
    )?;

    // 10. Junk item
    db.insert_message(
        &account_id,
        &junk_id,
        Some(501),
        Some("<junk-501@promo.invalid>"),
        "thread-junk-1",
        "Cloud Deals Promo",
        "offers@promo.invalid",
        &me,
        &[],
        &[],
        "Limited time: 90% off mystery enterprise widgets!",
        "Click now to claim your limited time discount before midnight.",
        "<p>Click now to claim your limited time discount before midnight!</p>",
        "Click now to claim your limited time discount before midnight!",
        &(now - Duration::days(4)).to_rfc3339(),
        true,
        false,
        false,
        false,
        &[],
        &[],
    )?;

    // Seed Calendar Events around today
    let today_date = now.format("%Y-%m-%d").to_string();
    let tomorrow_date = (now + Duration::days(1)).format("%Y-%m-%d").to_string();
    let plus3_date = (now + Duration::days(3)).format("%Y-%m-%d").to_string();

    let events = vec![
        SaveCalendarEventInput {
            id: None,
            account_id: account_id.clone(),
            title: "Desktop Architecture Sync".to_string(),
            description: "Review Tauri v2 OAuth2 loopback flow, IMAP sync queue, and installer signing."
                .to_string(),
            location: "Microsoft Teams / Room 4B".to_string(),
            start_iso: format!("{today_date}T10:00:00"),
            end_iso: format!("{today_date}T11:00:00"),
            all_day: false,
            color: "#0F6CBD".to_string(),
            attendees: vec![
                "priya.nair@contoso.dev".to_string(),
                "marcus.vance@contoso.dev".to_string(),
            ],
        },
        SaveCalendarEventInput {
            id: None,
            account_id: account_id.clone(),
            title: "Fluent UI Design Critique".to_string(),
            description: "Walkthrough of Mail, Calendar, and People views in Light and Dark mode."
                .to_string(),
            location: "Design Studio / Online".to_string(),
            start_iso: format!("{today_date}T14:30:00"),
            end_iso: format!("{today_date}T15:15:00"),
            all_day: false,
            color: "#8764B8".to_string(),
            attendees: vec!["elena.rostova@contoso.dev".to_string()],
        },
        SaveCalendarEventInput {
            id: None,
            account_id: account_id.clone(),
            title: "Q4 Release Go/No-Go Review".to_string(),
            description: "Final verification of Windows, macOS, and Linux release artifacts."
                .to_string(),
            location: "Executive Briefing Room".to_string(),
            start_iso: format!("{tomorrow_date}T11:00:00"),
            end_iso: format!("{tomorrow_date}T12:00:00"),
            all_day: false,
            color: "#107C10".to_string(),
            attendees: vec![
                "priya.nair@contoso.dev".to_string(),
                "elena.rostova@contoso.dev".to_string(),
            ],
        },
        SaveCalendarEventInput {
            id: None,
            account_id: account_id.clone(),
            title: "Beta Build Cut-off".to_string(),
            description: "Tag v0.1.0 release candidates for cross-platform distribution.".to_string(),
            location: "GitHub Releases".to_string(),
            start_iso: format!("{plus3_date}T09:00:00"),
            end_iso: format!("{plus3_date}T17:00:00"),
            all_day: true,
            color: "#CA5010".to_string(),
            attendees: vec![],
        },
    ];
    for ev in &events {
        db.save_calendar_event(ev)?;
    }

    // Seed Contacts
    let contacts = vec![
        SaveContactInput {
            id: Some(Uuid::new_v4().to_string()),
            display_name: "Priya Nair".to_string(),
            email: "priya.nair@contoso.dev".to_string(),
            phone: "+1 (425) 555-0142".to_string(),
            company: "Contoso Labs".to_string(),
            job_title: "Engineering Manager".to_string(),
            notes: "Leads the cross-platform desktop release team.".to_string(),
            avatar_color: "#0F6CBD".to_string().into(),
            is_favorite: true,
        },
        SaveContactInput {
            id: Some(Uuid::new_v4().to_string()),
            display_name: "Marcus Vance".to_string(),
            email: "marcus.vance@contoso.dev".to_string(),
            phone: "+1 (425) 555-0198".to_string(),
            company: "Contoso Labs".to_string(),
            job_title: "Principal Rust Engineer".to_string(),
            notes: "Owns IMAP/SMTP sync and SQLite FTS5 indexing.".to_string(),
            avatar_color: "#107C10".to_string().into(),
            is_favorite: true,
        },
        SaveContactInput {
            id: Some(Uuid::new_v4().to_string()),
            display_name: "Elena Rostova".to_string(),
            email: "elena.rostova@contoso.dev".to_string(),
            phone: "+1 (206) 555-0163".to_string(),
            company: "Contoso Labs".to_string(),
            job_title: "Staff Product Designer".to_string(),
            notes: "Fluent UI design system & accessibility lead.".to_string(),
            avatar_color: "#8764B8".to_string().into(),
            is_favorite: true,
        },
        SaveContactInput {
            id: Some(Uuid::new_v4().to_string()),
            display_name: "Jordan Kim".to_string(),
            email: "jordan.kim@northwind.io".to_string(),
            phone: "+1 (415) 555-0117".to_string(),
            company: "Northwind Partners".to_string(),
            job_title: "Solutions Architect".to_string(),
            notes: "Enterprise OAuth 2.0 / Entra ID pilot contact.".to_string(),
            avatar_color: "#CA5010".to_string().into(),
            is_favorite: false,
        },
    ];
    for c in &contacts {
        db.save_contact(c)?;
    }

    Ok(())
}
