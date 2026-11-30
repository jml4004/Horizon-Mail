import React, { useState } from "react";
import { ExternalLink, Globe, KeyRound, Mail, Server, X } from "lucide-react";
import type {
  AddImapAccountInput,
  AppSettings,
  StartOAuthInput,
} from "../types/mail";

interface AddAccountModalProps {
  settings: AppSettings;
  onClose: () => void;
  onOpenOAuthSettings: () => void;
  onStartOAuth: (input: StartOAuthInput) => Promise<void>;
  onAddImap: (input: AddImapAccountInput) => Promise<void>;
}

type ProviderTab = "microsoft" | "google" | "imap";

export const AddAccountModal: React.FC<AddAccountModalProps> = ({
  settings,
  onClose,
  onOpenOAuthSettings,
  onStartOAuth,
  onAddImap,
}) => {
  const [provider, setProvider] = useState<ProviderTab>("microsoft");
  const [googleMode, setGoogleMode] = useState<"oauth2" | "app_password">("oauth2");

  // Manual IMAP/SMTP form state
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [imapHost, setImapHost] = useState("imap.gmail.com");
  const [imapPort, setImapPort] = useState(993);
  const [imapSecurity, setImapSecurity] = useState("tls");
  const [smtpHost, setSmtpHost] = useState("smtp.gmail.com");
  const [smtpPort, setSmtpPort] = useState(587);
  const [smtpSecurity, setSmtpSecurity] = useState("starttls");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOAuth = async (target: "microsoft" | "google") => {
    setError(null);
    const clientId =
      target === "microsoft"
        ? settings.microsoftClientId.trim()
        : settings.googleClientId.trim();
    if (!clientId) {
      setError(
        `No ${target === "microsoft" ? "Microsoft Azure" : "Google Cloud"} OAuth Client ID is configured yet. Click "Configure OAuth Client IDs" below to add it.`
      );
      return;
    }
    setBusy(true);
    try {
      await onStartOAuth({
        provider: target,
        clientId,
        clientSecret:
          target === "google" ? settings.googleClientSecret.trim() || null : null,
        tenantId:
          target === "microsoft"
            ? settings.microsoftTenantId.trim() || "common"
            : null,
      });
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleImapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await onAddImap({
        provider: provider === "google" ? "google" : "imap",
        displayName: displayName.trim() || email.trim(),
        email: email.trim(),
        password,
        imapHost: provider === "google" ? "imap.gmail.com" : imapHost.trim(),
        imapPort: provider === "google" ? 993 : Number(imapPort),
        imapSecurity: provider === "google" ? "tls" : imapSecurity,
        smtpHost: provider === "google" ? "smtp.gmail.com" : smtpHost.trim(),
        smtpPort: provider === "google" ? 587 : Number(smtpPort),
        smtpSecurity: provider === "google" ? "starttls" : smtpSecurity,
        color: provider === "google" ? "#D13438" : "#107C10",
      });
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Add an email account</h3>
          <button className="ribbon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div className="provider-grid">
            <button
              type="button"
              className={`provider-card ${provider === "microsoft" ? "active" : ""}`}
              onClick={() => {
                setProvider("microsoft");
                setError(null);
              }}
            >
              <Mail size={20} color="#0F6CBD" />
              <strong>Microsoft</strong>
              <span style={{ fontSize: 11.5, color: "var(--fg-secondary)" }}>
                Outlook.com &amp; M365 (OAuth 2.0)
              </span>
            </button>

            <button
              type="button"
              className={`provider-card ${provider === "google" ? "active" : ""}`}
              onClick={() => {
                setProvider("google");
                setError(null);
              }}
            >
              <Globe size={20} color="#D13438" />
              <strong>Google</strong>
              <span style={{ fontSize: 11.5, color: "var(--fg-secondary)" }}>
                Gmail (OAuth 2.0 or App Password)
              </span>
            </button>

            <button
              type="button"
              className={`provider-card ${provider === "imap" ? "active" : ""}`}
              onClick={() => {
                setProvider("imap");
                setImapHost("");
                setSmtpHost("");
                setError(null);
              }}
            >
              <Server size={20} color="#107C10" />
              <strong>IMAP / SMTP</strong>
              <span style={{ fontSize: 11.5, color: "var(--fg-secondary)" }}>
                Fastmail, iCloud, Custom server
              </span>
            </button>
          </div>

          {error && <div className="callout error">{error}</div>}

          {provider === "microsoft" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="callout">
                <strong>OAuth 2.0 (PKCE) Browser Sign-In:</strong> Horizon Mail opens your
                system browser to authenticate with Microsoft Entra ID and receives the
                callback locally at <code>{settings.oauthRedirectUri}</code>.
              </div>
              <div style={{ fontSize: 12.5, color: "var(--fg-secondary)" }}>
                Configured Microsoft Client ID:{" "}
                <code>{settings.microsoftClientId || "(not set yet)"}</code>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  className="btn-primary"
                  disabled={busy}
                  onClick={() => handleOAuth("microsoft")}
                >
                  <ExternalLink size={14} />
                  {busy ? "Waiting for browser sign-in..." : "Sign in with Microsoft"}
                </button>
                <button className="btn-secondary" onClick={onOpenOAuthSettings}>
                  <KeyRound size={14} />
                  Configure OAuth Client IDs
                </button>
              </div>
            </div>
          )}

          {provider === "google" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className={googleMode === "oauth2" ? "btn-primary" : "btn-secondary"}
                  onClick={() => setGoogleMode("oauth2")}
                >
                  OAuth 2.0 Sign-In
                </button>
                <button
                  type="button"
                  className={googleMode === "app_password" ? "btn-primary" : "btn-secondary"}
                  onClick={() => setGoogleMode("app_password")}
                >
                  Google App Password
                </button>
              </div>

              {googleMode === "oauth2" ? (
                <>
                  <div className="callout">
                    Uses OAuth 2.0 (PKCE + <code>XOAUTH2</code>) with automatic refresh tokens.
                    Redirect URI: <code>{settings.oauthRedirectUri}</code>
                  </div>
                  <div style={{ fontSize: 12.5, color: "var(--fg-secondary)" }}>
                    Configured Google Client ID:{" "}
                    <code>{settings.googleClientId || "(not set yet)"}</code>
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      className="btn-primary"
                      disabled={busy}
                      onClick={() => handleOAuth("google")}
                    >
                      <ExternalLink size={14} />
                      {busy ? "Waiting for browser sign-in..." : "Sign in with Google"}
                    </button>
                    <button className="btn-secondary" onClick={onOpenOAuthSettings}>
                      <KeyRound size={14} />
                      Configure OAuth Client IDs
                    </button>
                  </div>
                </>
              ) : (
                <form
                  onSubmit={handleImapSubmit}
                  style={{ display: "flex", flexDirection: "column", gap: 10 }}
                >
                  <div className="form-grid-2">
                    <div className="form-row">
                      <label className="form-label">Display Name</label>
                      <input
                        className="form-input"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Alex Rivera"
                        required
                      />
                    </div>
                    <div className="form-row">
                      <label className="form-label">Gmail Address</label>
                      <input
                        className="form-input"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@gmail.com"
                        required
                      />
                    </div>
                  </div>
                  <div className="form-row">
                    <label className="form-label">16-Character App Password</label>
                    <input
                      className="form-input"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="xxxx xxxx xxxx xxxx"
                      required
                    />
                  </div>
                  <div>
                    <button className="btn-primary" type="submit" disabled={busy}>
                      {busy ? "Verifying IMAP connection..." : "Connect Gmail"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {provider === "imap" && (
            <form
              onSubmit={handleImapSubmit}
              style={{ display: "flex", flexDirection: "column", gap: 10 }}
            >
              <div className="form-grid-2">
                <div className="form-row">
                  <label className="form-label">Your Name</label>
                  <input
                    className="form-input"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Alex Rivera"
                    required
                  />
                </div>
                <div className="form-row">
                  <label className="form-label">Email Address</label>
                  <input
                    className="form-input"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@domain.com"
                    required
                  />
                </div>
              </div>

              <div className="form-row">
                <label className="form-label">Password / App Password</label>
                <input
                  className="form-input"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>

              <div className="form-grid-2">
                <div className="form-row">
                  <label className="form-label">IMAP Server</label>
                  <input
                    className="form-input"
                    value={imapHost}
                    onChange={(e) => setImapHost(e.target.value)}
                    placeholder="imap.fastmail.com"
                    required
                  />
                </div>
                <div className="form-grid-2">
                  <div className="form-row">
                    <label className="form-label">IMAP Port</label>
                    <input
                      className="form-input"
                      type="number"
                      value={imapPort}
                      onChange={(e) => setImapPort(Number(e.target.value))}
                    />
                  </div>
                  <div className="form-row">
                    <label className="form-label">Security</label>
                    <select
                      className="form-select"
                      value={imapSecurity}
                      onChange={(e) => setImapSecurity(e.target.value)}
                    >
                      <option value="tls">SSL/TLS</option>
                      <option value="starttls">STARTTLS</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="form-grid-2">
                <div className="form-row">
                  <label className="form-label">SMTP Server</label>
                  <input
                    className="form-input"
                    value={smtpHost}
                    onChange={(e) => setSmtpHost(e.target.value)}
                    placeholder="smtp.fastmail.com"
                    required
                  />
                </div>
                <div className="form-grid-2">
                  <div className="form-row">
                    <label className="form-label">SMTP Port</label>
                    <input
                      className="form-input"
                      type="number"
                      value={smtpPort}
                      onChange={(e) => setSmtpPort(Number(e.target.value))}
                    />
                  </div>
                  <div className="form-row">
                    <label className="form-label">Security</label>
                    <select
                      className="form-select"
                      value={smtpSecurity}
                      onChange={(e) => setSmtpSecurity(e.target.value)}
                    >
                      <option value="starttls">STARTTLS</option>
                      <option value="tls">SSL/TLS</option>
                    </select>
                  </div>
                </div>
              </div>

              <div style={{ marginTop: 4 }}>
                <button className="btn-primary" type="submit" disabled={busy}>
                  {busy ? "Verifying & syncing..." : "Connect Account"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
