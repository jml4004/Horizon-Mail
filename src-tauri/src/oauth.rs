use crate::db::{Database, OAUTH_REDIRECT_URI};
use crate::models::{Account, AccountSecrets, StartOAuthInput};
use base64::Engine;
use chrono::Utc;
use rand::RngCore;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::error::Error as StdError;
use std::net::{IpAddr, Ipv4Addr};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use url::Url;
use uuid::Uuid;

fn format_error_chain(err: &dyn StdError) -> String {
    let mut parts = vec![err.to_string()];
    let mut cur = err.source();
    while let Some(src) = cur {
        parts.push(src.to_string());
        cur = src.source();
    }
    parts.join(" -> ")
}

fn build_http_client(force_ipv4: bool) -> Result<reqwest::Client, String> {
    let mut builder = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .connect_timeout(std::time::Duration::from_secs(8))
        .pool_max_idle_per_host(0);
    if force_ipv4 {
        builder = builder.local_address(IpAddr::V4(Ipv4Addr::UNSPECIFIED));
    }
    builder
        .build()
        .map_err(|e| format!("Failed initializing HTTP client: {}", format_error_chain(&e)))
}

pub struct OAuthProviderConfig {
    pub auth_url: String,
    pub token_url: String,
    pub scopes: &'static str,
    pub imap_host: &'static str,
    pub imap_port: u16,
    pub smtp_host: &'static str,
    pub smtp_port: u16,
    pub brand_color: &'static str,
}

pub fn provider_config(provider: &str, tenant_id: Option<&str>) -> Result<OAuthProviderConfig, String> {
    match provider {
        "microsoft" => {
            let tenant = tenant_id
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .unwrap_or("common");
            Ok(OAuthProviderConfig {
                auth_url: format!(
                    "https://login.microsoftonline.com/{tenant}/oauth2/v2.0/authorize"
                ),
                token_url: format!(
                    "https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token"
                ),
                scopes: "offline_access openid profile email https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send",
                imap_host: "outlook.office365.com",
                imap_port: 993,
                smtp_host: "smtp.office365.com",
                smtp_port: 587,
                brand_color: "#0F6CBD",
            })
        }
        "google" => Ok(OAuthProviderConfig {
            auth_url: "https://accounts.google.com/o/oauth2/v2/auth".to_string(),
            token_url: "https://oauth2.googleapis.com/token".to_string(),
            scopes: "openid email profile https://mail.google.com/ https://www.googleapis.com/auth/calendar https://www.googleapis.com/auth/contacts.readonly",
            imap_host: "imap.gmail.com",
            imap_port: 993,
            smtp_host: "smtp.gmail.com",
            smtp_port: 587,
            brand_color: "#D13438",
        }),
        _ => Err(format!("Unsupported OAuth provider: {provider}")),
    }
}

#[derive(Debug, Deserialize)]
struct TokenResponse {
    access_token: String,
    refresh_token: Option<String>,
    expires_in: Option<i64>,
    id_token: Option<String>,
}

#[derive(Debug, Deserialize)]
struct JwtClaims {
    email: Option<String>,
    preferred_username: Option<String>,
    name: Option<String>,
}

fn generate_pkce() -> (String, String, String) {
    let mut verifier_bytes = [0u8; 32];
    let mut state_bytes = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut verifier_bytes);
    rand::thread_rng().fill_bytes(&mut state_bytes);

    let verifier = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(verifier_bytes);
    let challenge_hash = Sha256::digest(verifier.as_bytes());
    let challenge = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(challenge_hash);
    let state = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(state_bytes);
    (verifier, challenge, state)
}

fn decode_id_token_claims(id_token: &str) -> Option<JwtClaims> {
    let payload_part = id_token.split('.').nth(1)?;
    let decoded = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(payload_part)
        .ok()?;
    serde_json::from_slice::<JwtClaims>(&decoded).ok()
}

/// Runs a complete OAuth 2.0 Authorization Code + PKCE sign-in flow using a local loopback server.
pub async fn run_oauth_signin<F>(
    input: StartOAuthInput,
    open_browser: F,
) -> Result<AccountSecrets, String>
where
    F: FnOnce(&str) -> Result<(), String>,
{
    let client_id = input.client_id.trim().to_string();
    if client_id.is_empty() {
        return Err(format!(
            "Please configure your {} OAuth Client ID in Settings first.",
            if input.provider == "microsoft" {
                "Microsoft (Azure Entra ID)"
            } else {
                "Google Cloud"
            }
        ));
    }

    let cfg = provider_config(&input.provider, input.tenant_id.as_deref())?;
    let (code_verifier, code_challenge, expected_state) = generate_pkce();

    // Bind local loopback server on port 42813 (matches OAUTH_REDIRECT_URI)
    let listener = TcpListener::bind("127.0.0.1:42813")
        .await
        .map_err(|e| format!("Could not bind local OAuth callback port 42813: {e}"))?;

    let mut auth_url = Url::parse(&cfg.auth_url).map_err(|e| e.to_string())?;
    {
        let mut qp = auth_url.query_pairs_mut();
        qp.append_pair("client_id", &client_id)
            .append_pair("response_type", "code")
            .append_pair("redirect_uri", OAUTH_REDIRECT_URI)
            .append_pair("scope", cfg.scopes)
            .append_pair("state", &expected_state)
            .append_pair("code_challenge", &code_challenge)
            .append_pair("code_challenge_method", "S256");

        if input.provider == "google" {
            qp.append_pair("access_type", "offline")
                .append_pair("prompt", "consent");
        } else {
            qp.append_pair("response_mode", "query")
                .append_pair("prompt", "select_account");
        }
    }

    open_browser(auth_url.as_str())?;

    // Wait up to 3 minutes for the browser redirect callback, ignoring preconnects / favicon requests
    let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(180);
    let (mut socket, query_map) = loop {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() {
            return Err("Timed out waiting for OAuth sign-in callback (3 minutes).".to_string());
        }
        let (mut sock, _) = tokio::time::timeout(remaining, listener.accept())
            .await
            .map_err(|_| "Timed out waiting for OAuth sign-in callback (3 minutes).".to_string())?
            .map_err(|e| format!("OAuth callback accept error: {e}"))?;

        let mut buf = [0u8; 8192];
        let n = match sock.read(&mut buf).await {
            Ok(0) => continue, // ignore speculative empty preconnects from mobile Chrome
            Ok(n) => n,
            Err(_) => continue,
        };
        let request_str = String::from_utf8_lossy(&buf[..n]);
        let request_line = request_str.lines().next().unwrap_or("");
        let path_and_query = request_line.split_whitespace().nth(1).unwrap_or("/");

        let Ok(parsed) = Url::parse(&format!("http://127.0.0.1:42813{path_and_query}")) else {
            continue;
        };
        if parsed.path() != "/oauth/callback" {
            let _ = sock
                .write_all(b"HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n")
                .await;
            continue;
        }
        let qmap: HashMap<String, String> = parsed.query_pairs().into_owned().collect();
        break (sock, qmap);
    };

    if let Some(err) = query_map.get("error") {
        let desc = query_map
            .get("error_description")
            .cloned()
            .unwrap_or_else(|| err.clone());
        let html = format!(
            "HTTP/1.1 400 Bad Request\r\nContent-Type: text/html; charset=utf-8\r\nConnection: close\r\n\r\n\
             <html><body style='font-family:Segoe UI,sans-serif;padding:40px;text-align:center;'>\
             <h2 style='color:#D13438;'>Sign-in failed</h2><p>{desc}</p>\
             <p>You can close this tab and return to Horizon Mail.</p></body></html>"
        );
        let _ = socket.write_all(html.as_bytes()).await;
        return Err(format!("OAuth error: {desc}"));
    }

    let returned_state = query_map.get("state").cloned().unwrap_or_default();
    if returned_state != expected_state {
        let _ = socket
            .write_all(b"HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\nState mismatch.")
            .await;
        return Err("OAuth state validation failed (possible CSRF mismatch).".to_string());
    }

    let code = query_map
        .get("code")
        .cloned()
        .ok_or_else(|| "OAuth callback did not contain an authorization code.".to_string())?;

    let success_html = "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nConnection: close\r\n\r\n\
        <html><body style='font-family:Segoe UI,system-ui,sans-serif;padding:48px 24px;text-align:center;background:#F5F5F5;'>\
        <div style='max-width:420px;margin:0 auto;background:#fff;padding:32px;border-radius:10px;box-shadow:0 4px 18px rgba(0,0,0,0.08);'>\
        <h2 style='color:#0F6CBD;margin-top:0;'>Sign-in complete</h2>\
        <p style='color:#424242;'>Switch back to <strong>Horizon Mail</strong> to finish connecting your account.</p>\
        <p style='color:#707070;font-size:13px;'>You can close this browser tab now.</p>\
        </div></body></html>";
    let _ = socket.write_all(success_html.as_bytes()).await;
    let _ = socket.shutdown().await;

    // Exchange authorization code for access + refresh tokens.
    // On Android, the app is momentarily backgrounded while Chrome shows the callback page,
    // and Android 12+ may temporarily block outbound sockets until the user switches back.
    // Retry briefly so the token exchange completes smoothly once foregrounded.
    let mut form: Vec<(&str, String)> = vec![
        ("client_id", client_id),
        ("grant_type", "authorization_code".to_string()),
        ("code", code),
        ("redirect_uri", OAUTH_REDIRECT_URI.to_string()),
        ("code_verifier", code_verifier),
    ];
    if let Some(secret) = input
        .client_secret
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
    {
        form.push(("client_secret", secret.to_string()));
    }

    let mut last_err = String::new();
    let mut resp_opt = None;
    let exchange_deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(60);
    let mut attempt = 0u32;
    while tokio::time::Instant::now() < exchange_deadline {
        let force_ipv4 = attempt % 2 == 1;
        let http = build_http_client(force_ipv4)?;
        match http.post(&cfg.token_url).form(&form).send().await {
            Ok(r) => {
                resp_opt = Some(r);
                break;
            }
            Err(e) => {
                last_err = format!("{} [debug: {:?}]", format_error_chain(&e), e);
                attempt += 1;
                tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
            }
        }
    }
    let resp = resp_opt.ok_or_else(|| format!("Token request failed: {last_err}"))?;

    if !resp.status().is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("OAuth token exchange failed: {body}"));
    }

    let tokens: TokenResponse = resp
        .json()
        .await
        .map_err(|e| format!("Invalid token JSON response: {e}"))?;

    // Extract email & display name from ID token or userinfo endpoint
    let (mut email, mut display_name) = (String::new(), String::new());
    if let Some(id_tok) = tokens.id_token.as_deref() {
        if let Some(claims) = decode_id_token_claims(id_tok) {
            email = claims
                .email
                .or(claims.preferred_username)
                .unwrap_or_default();
            display_name = claims.name.unwrap_or_default();
        }
    }

    if email.is_empty() && input.provider == "google" {
        if let Ok(http) = build_http_client(false) {
            if let Ok(ui_resp) = http
                .get("https://www.googleapis.com/oauth2/v3/userinfo")
                .bearer_auth(&tokens.access_token)
                .send()
                .await
            {
                if let Ok(json) = ui_resp.json::<serde_json::Value>().await {
                    if let Some(e) = json.get("email").and_then(|v| v.as_str()) {
                        email = e.to_string();
                    }
                    if display_name.is_empty() {
                        if let Some(n) = json.get("name").and_then(|v| v.as_str()) {
                            display_name = n.to_string();
                        }
                    }
                }
            }
        }
    }

    if email.is_empty() {
        return Err("Could not determine email address from OAuth identity token.".to_string());
    }
    if display_name.is_empty() {
        display_name = email.clone();
    }

    let expires_at = Utc::now().timestamp() + tokens.expires_in.unwrap_or(3600);

    Ok(AccountSecrets {
        account: Account {
            id: Uuid::new_v4().to_string(),
            provider: input.provider,
            display_name,
            email,
            imap_host: cfg.imap_host.to_string(),
            imap_port: cfg.imap_port,
            imap_security: "tls".to_string(),
            smtp_host: cfg.smtp_host.to_string(),
            smtp_port: cfg.smtp_port,
            smtp_security: "starttls".to_string(),
            auth_type: "oauth2".to_string(),
            color: cfg.brand_color.to_string(),
            is_default: false,
            last_synced_at: None,
            signature_html: String::new(),
        },
        password: None,
        access_token: Some(tokens.access_token),
        refresh_token: tokens.refresh_token,
        token_expires_at: Some(expires_at),
    })
}

/// Ensures an OAuth2 account has a fresh access token, refreshing automatically if expiring within 90s.
pub async fn ensure_valid_access_token(
    db: &Database,
    secrets: &AccountSecrets,
) -> Result<String, String> {
    let now = Utc::now().timestamp();
    if let (Some(token), Some(exp)) = (&secrets.access_token, secrets.token_expires_at) {
        if exp - now > 90 {
            return Ok(token.clone());
        }
    }

    let refresh_token = secrets
        .refresh_token
        .clone()
        .ok_or_else(|| "OAuth session expired and no refresh token is stored. Please sign in again.".to_string())?;

    let settings = db.get_settings()?;
    let (client_id, client_secret, tenant) = match secrets.account.provider.as_str() {
        "microsoft" => (
            settings.microsoft_client_id,
            None,
            Some(settings.microsoft_tenant_id),
        ),
        "google" => (
            settings.google_client_id,
            if settings.google_client_secret.is_empty() {
                None
            } else {
                Some(settings.google_client_secret)
            },
            None,
        ),
        other => return Err(format!("Unsupported OAuth refresh provider: {other}")),
    };

    let cfg = provider_config(&secrets.account.provider, tenant.as_deref())?;
    let mut form: Vec<(&str, String)> = vec![
        ("client_id", client_id),
        ("grant_type", "refresh_token".to_string()),
        ("refresh_token", refresh_token),
    ];
    if let Some(secret) = client_secret {
        form.push(("client_secret", secret));
    }

    let http = build_http_client(false)?;
    let resp = http
        .post(&cfg.token_url)
        .form(&form)
        .send()
        .await
        .map_err(|e| format!("OAuth token refresh network error: {}", format_error_chain(&e)))?;

    if !resp.status().is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("OAuth token refresh failed: {body}"));
    }

    let tokens: TokenResponse = resp
        .json()
        .await
        .map_err(|e| format!("Invalid refresh response: {e}"))?;

    let expires_at = Utc::now().timestamp() + tokens.expires_in.unwrap_or(3600);
    db.update_account_tokens(
        &secrets.account.id,
        &tokens.access_token,
        tokens.refresh_token.as_deref(),
        expires_at,
    )?;

    Ok(tokens.access_token)
}
