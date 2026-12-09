# Horizon Mail

A cross-platform **Outlook-modeled** desktop & Android email client built with **TypeScript, React, Vite, and Tauri v2** for **Windows, macOS, Linux, and Android**.

## Key Features

- **Outlook Fluent UI (Desktop + Outlook Mobile on Android):**
  - **Desktop:** Top search header, Command Ribbon (`New mail`, Delete, Archive, Move to, Reply, Reply all, Forward, Read/Unread, Flag, Pin, Sync), far-left App Rail (Mail, Calendar, People, Settings), and configurable Right or Bottom reading pane.
  - **Android / Mobile (Outlook Mobile Template):** Compact top app bar with account avatar drawer trigger, dual-column Account + Folder slide-over navigation drawer, Focused/Other segmented bar, touch swipe actions (swipe right to toggle Read/Unread, swipe left to Delete), full-screen Reading View with back navigation, floating **New mail** button, and bottom tab navigation (`Mail`, `Calendar`, `People`, `Search`).
- **3-Pane Mail Workspace:**
  - Multi-account folder tree with **Favorites** and unread counters.
  - **Focused / Other** inbox triage tabs (with Move to Focused/Other action) + quick filters (`All`, `Unread`, `Flagged`, `Has attachments`) and inline hover actions.
  - **Sandboxed HTML Reading Pane** using `DOMPurify` + sandboxed `<iframe />` with remote tracking-image blocking ("Load images" override), dark-mode reading pane toggle, and attachment downloads.
  - **Rich Compose Modal** with formatting toolbar, To/CC/BCC contact autocomplete, attachments, signature, `Ctrl/Cmd+Enter` send shortcut, and full **Drafts** saving & resuming (including attachments).
- **Real Email Backend (Rust + SQLite):**
  - **OAuth 2.0 (PKCE + Local Loopback Server)** with `XOAUTH2` and automatic token refresh for **Microsoft (Outlook.com / Microsoft 365)** and **Google (Gmail)**.
  - **Standard IMAP / SMTP** support (TLS & STARTTLS) for Gmail App Passwords, Fastmail, iCloud, or custom servers, with remote flag/move/delete mirroring and configurable **background auto-sync**.
  - **Bundled SQLite + FTS5** local cache (`rusqlite` bundled — compiles cleanly across Windows, macOS, and Linux without external DB libraries).
  - **Built-in Demo Account** seeded automatically on first launch so you can explore Mail, Calendar, and Contacts immediately.
- **Calendar & People Modules:** Month grid calendar with upcoming agenda + Contacts directory with one-click compose.

---

## Development & Cross-Platform Builds

### Prerequisites
- **Node.js 20+** and **npm**
- **Rust (stable 1.80+)** and **Cargo**
- **OS-specific Tauri v2 prerequisites:**
  - **Windows:** WebView2 (pre-installed on Windows 10/11) + Visual Studio Build Tools (C++ workload)
  - **macOS:** Xcode Command Line Tools (`xcode-select --install`)
  - **Linux (Debian/Ubuntu):** `build-essential pkg-config libssl-dev libgtk-3-dev libwebkit2gtk-4.1-dev librsvg2-dev libayatana-appindicator3-dev patchelf`

### Run in Development Mode
```bash
npm install
npm run tauri dev
```

### Build Native Installers (Windows / macOS / Linux / Android)
```bash
npm run tauri build
```
Output installers are written to `src-tauri/target/release/bundle/`:
- **Windows:** `.msi` and `.exe` (NSIS)
- **macOS:** `.dmg` and `.app`
- **Linux:** `.deb`, `.AppImage`, and `.rpm`
- **Android (`.apk`):** Built automatically in GitHub Actions (`horizon-mail-android-arm64`), or locally with Android SDK/NDK installed via:
  ```bash
  npx tauri android init
  npx tauri android build --apk --target aarch64
  ```

---

## Setting Up OAuth 2.0 (Microsoft & Google)

Horizon Mail uses the standard **OAuth 2.0 Authorization Code + PKCE** flow with the local desktop redirect URI:

```
http://127.0.0.1:42813/oauth/callback
```

### Microsoft (Outlook.com / Hotmail / Microsoft 365)
1. Go to the [Microsoft Entra admin center](https://entra.microsoft.com/) (or [Azure Portal App Registrations](https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade)) → **App registrations** → **New registration**.
2. Choose **Accounts in any organizational directory and personal Microsoft accounts** (allows any Outlook.com, Hotmail, Live, or Microsoft 365 account).
3. Under **Redirect URI**, choose **Public client/native (mobile & desktop)** and enter `http://127.0.0.1:42813/oauth/callback`.
4. Under **API permissions → Add a permission → Microsoft Graph → Delegated permissions**, add: `IMAP.AccessAsUser.All`, `SMTP.Send`, `offline_access`, `openid`, `profile`, `email`.
5. Copy the **Application (client) ID**, open **Settings → OAuth 2.0** in Horizon Mail, paste it in (keep Tenant ID as `common`), click **Save changes**, and click **Sign in with Microsoft** in **Add account**.

### Google (Gmail)
1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create/select a project.
2. Go to **APIs & Services → Library**, search for **Gmail API**, and click **Enable**.
3. Go to **Google Auth Platform → Overview → Get Started** (Audience: **External**).
4. Under **Google Auth Platform → Audience**, either add Gmail addresses under **Test users** (up to 100) or save **Branding** (with your own domain) and click **Publish app** to allow any Gmail address.
5. Under **Google Auth Platform → Clients → Create client**, choose **Desktop app** (loopback `http://127.0.0.1:42813/oauth/callback` is supported automatically).
6. Copy the **Client ID** and **Client Secret** into **Settings → OAuth 2.0** in Horizon Mail, click **Save changes**, then click **Sign in with Google** in **Add account**.
   *(Alternatively, you can connect Gmail immediately with a Google App Password under **Add account → Google → Google App Password**.)*

### Embedding OAuth Keys into Release Installers
Never commit OAuth secrets directly into Git. Instead, supply them at build time via environment variables:
- `HORIZON_MICROSOFT_CLIENT_ID`
- `HORIZON_MICROSOFT_TENANT_ID` *(optional, defaults to `common`)*
- `HORIZON_GOOGLE_CLIENT_ID`
- `HORIZON_GOOGLE_CLIENT_SECRET`

In GitHub Actions, add those names under **Repository → Settings → Secrets and variables → Actions → Repository secrets**. The [release workflow](.github/workflows/release.yml) embeds them automatically into every Windows, macOS, and Linux installer.

---

## Keyboard Shortcuts
- `N` — Compose new email
- `R` — Reply to selected email
- `Delete` — Delete selected email
- `Ctrl+K` / `Cmd+K` — Focus global search
- `Esc` — Close open modal
