import React, { useState } from "react";
import {
  Bell,
  Check,
  Copy,
  Download,
  ExternalLink,
  Fingerprint,
  KeyRound,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import type { Account, AppSettings, UpdateCheckResult } from "../types/mail";

const ACCOUNT_COLOR_SWATCHES = [
  "#0F6CBD",
  "#D13438",
  "#107C10",
  "#8764B8",
  "#CA5010",
  "#038387",
  "#C239B3",
  "#C19C00",
  "#4F6BED",
  "#5C6B73",
];

interface SettingsModalProps {
  settings: AppSettings;
  accounts: Account[];
  initialTab?: "general" | "oauth" | "accounts";
  onClose: () => void;
  onSaveSettings: (s: AppSettings) => Promise<void>;
  onSaveAccountSignature: (accountId: string, signatureHtml: string) => Promise<void>;
  onUpdateAccountProfile: (
    accountId: string,
    displayName: string,
    color: string
  ) => Promise<void>;
  onDeleteAccount: (accountId: string) => Promise<void>;
  onOpenAddAccount: () => void;
  onSendTestNotification: () => Promise<void>;
  onCheckForUpdates: () => Promise<UpdateCheckResult>;
  onOpenExternalUrl: (url: string) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  accounts,
  initialTab = "general",
  onClose,
  onSaveSettings,
  onSaveAccountSignature,
  onUpdateAccountProfile,
  onDeleteAccount,
  onOpenAddAccount,
  onSendTestNotification,
  onCheckForUpdates,
  onOpenExternalUrl,
}) => {
  const [tab, setTab] = useState<"general" | "oauth" | "accounts">(initialTab);
  const [draft, setDraft] = useState<AppSettings>({ ...settings });
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [profileDrafts, setProfileDrafts] = useState<
    Record<string, { displayName: string; color: string }>
  >(() => {
    const map: Record<string, { displayName: string; color: string }> = {};
    for (const a of accounts) {
      map[a.id] = { displayName: a.displayName, color: a.color || "#0F6CBD" };
    }
    return map;
  });
  const [savingProfileId, setSavingProfileId] = useState<string | null>(null);
  const [editingSigAccountId, setEditingSigAccountId] = useState<string | null>(null);
  const [sigDrafts, setSigDrafts] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const a of accounts) {
      map[a.id] = a.signatureHtml || "";
    }
    return map;
  });
  const [savingSigId, setSavingSigId] = useState<string | null>(null);

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    setUpdateError(null);
    try {
      const res = await onCheckForUpdates();
      setUpdateResult(res);
    } catch (err) {
      setUpdateError(String(err));
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleCopyRedirect = () => {
    navigator.clipboard?.writeText(draft.oauthRedirectUri);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveSettings(draft);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 740 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>Settings</h3>
          <button className="ribbon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            display: "flex",
            gap: 4,
            padding: "8px 18px 0 18px",
            borderBottom: "1px solid var(--border-subtle)",
            background: "var(--bg-subtle)",
          }}
        >
          <button
            className={`focused-tab ${tab === "general" ? "active" : ""}`}
            style={{ padding: "8px 12px" }}
            onClick={() => setTab("general")}
          >
            General &amp; Layout
          </button>
          <button
            className={`focused-tab ${tab === "oauth" ? "active" : ""}`}
            style={{ padding: "8px 12px" }}
            onClick={() => setTab("oauth")}
          >
            OAuth 2.0 (Microsoft / Google)
          </button>
          <button
            className={`focused-tab ${tab === "accounts" ? "active" : ""}`}
            style={{ padding: "8px 12px" }}
            onClick={() => setTab("accounts")}
          >
            Accounts ({accounts.length})
          </button>
        </div>

        <div className="modal-body">
          {tab === "general" && (
            <>
              <div className="form-grid-2">
                <div className="form-row">
                  <label className="form-label">Appearance Theme</label>
                  <select
                    className="form-select"
                    value={draft.theme}
                    onChange={(e) => setDraft({ ...draft, theme: e.target.value })}
                  >
                    <option value="light">Fluent Light (Classic Outlook)</option>
                    <option value="dark">Fluent Dark</option>
                  </select>
                </div>

                <div className="form-row">
                  <label className="form-label">Reading Pane Position</label>
                  <select
                    className="form-select"
                    value={draft.readingPane}
                    onChange={(e) => setDraft({ ...draft, readingPane: e.target.value })}
                  >
                    <option value="right">Show on the right</option>
                    <option value="bottom">Show on the bottom</option>
                  </select>
                </div>
              </div>

              <div className="form-grid-2">
                <div className="form-row">
                  <label className="form-label">Background Auto-Sync Interval</label>
                  <select
                    className="form-select"
                    value={draft.autoSyncMinutes}
                    onChange={(e) =>
                      setDraft({ ...draft, autoSyncMinutes: Number(e.target.value) })
                    }
                  >
                    <option value={0}>Manual only</option>
                    <option value={2}>Every 2 minutes</option>
                    <option value={5}>Every 5 minutes (Recommended)</option>
                    <option value={15}>Every 15 minutes</option>
                    <option value={30}>Every 30 minutes</option>
                  </select>
                </div>

                <div className="form-row">
                  <label className="form-label">When Deleting an Email</label>
                  <select
                    className="form-select"
                    value={draft.deleteBehavior || "trash"}
                    onChange={(e) =>
                      setDraft({ ...draft, deleteBehavior: e.target.value })
                    }
                  >
                    <option value="trash">Move to Trash (sync with server)</option>
                    <option value="server_permanent">
                      Delete permanently from server immediately
                    </option>
                    <option value="local_only">
                      Delete locally only (keep copy on server)
                    </option>
                  </select>
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  flexWrap: "wrap",
                  padding: "10px 12px",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: "var(--radius-md)",
                  background: "var(--bg-subtle)",
                }}
              >
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={draft.notificationsEnabled}
                    onChange={(e) =>
                      setDraft({ ...draft, notificationsEnabled: e.target.checked })
                    }
                  />
                  Notify me when new emails arrive (with Read / Delete actions)
                </label>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ height: 28, fontSize: 12 }}
                  onClick={onSendTestNotification}
                >
                  <Bell size={13} />
                  Test notification
                </button>
              </div>

              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={draft.blockRemoteImages}
                  onChange={(e) =>
                    setDraft({ ...draft, blockRemoteImages: e.target.checked })
                  }
                />
                Block external images by default (prevents tracking pixels)
              </label>

              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={draft.conversationView}
                  onChange={(e) =>
                    setDraft({ ...draft, conversationView: e.target.checked })
                  }
                />
                Group messages into conversations (thread view)
              </label>

              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={draft.biometricLockEnabled}
                  onChange={(e) =>
                    setDraft({ ...draft, biometricLockEnabled: e.target.checked })
                  }
                />
                <Fingerprint size={15} color="var(--brand)" />
                Require Fingerprint / Face unlock when opening on Android
              </label>

              <div className="form-grid-2">
                <div className="form-row">
                  <label className="form-label">Mobile Swipe Left Action</label>
                  <select
                    className="form-select"
                    value={draft.swipeLeftAction}
                    onChange={(e) =>
                      setDraft({ ...draft, swipeLeftAction: e.target.value })
                    }
                  >
                    <option value="delete">Delete</option>
                    <option value="archive">Archive</option>
                    <option value="toggle_read">Mark Read / Unread</option>
                    <option value="flag">Flag / Unflag</option>
                    <option value="none">None (Disabled)</option>
                  </select>
                </div>

                <div className="form-row">
                  <label className="form-label">Mobile Swipe Right Action</label>
                  <select
                    className="form-select"
                    value={draft.swipeRightAction}
                    onChange={(e) =>
                      setDraft({ ...draft, swipeRightAction: e.target.value })
                    }
                  >
                    <option value="toggle_read">Mark Read / Unread</option>
                    <option value="archive">Archive</option>
                    <option value="delete">Delete</option>
                    <option value="flag">Flag / Unflag</option>
                    <option value="none">None (Disabled)</option>
                  </select>
                </div>
              </div>

              <div className="form-row">
                <label className="form-label">Default Email Signature (HTML)</label>
                <textarea
                  className="form-textarea"
                  rows={3}
                  value={draft.signatureHtml}
                  onChange={(e) => setDraft({ ...draft, signatureHtml: e.target.value })}
                />
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  flexWrap: "wrap",
                  padding: "10px 12px",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: "var(--radius-md)",
                  background: "var(--bg-subtle)",
                }}
              >
                <div style={{ fontSize: 12.5 }}>
                  <div style={{ fontWeight: 600 }}>App Updates (GitHub Releases)</div>
                  <div style={{ color: "var(--fg-secondary)", marginTop: 2 }}>
                    {updateError ? (
                      <span style={{ color: "var(--danger)" }}>{updateError}</span>
                    ) : updateResult ? (
                      updateResult.hasUpdate ? (
                        <span style={{ color: "var(--brand)", fontWeight: 600 }}>
                          Update available: v{updateResult.latestVersion} (installed: v
                          {updateResult.currentVersion})
                        </span>
                      ) : (
                        <span>
                          You&apos;re up to date (v{updateResult.currentVersion}).
                        </span>
                      )
                    ) : (
                      "Check GitHub for newer Desktop & Android releases."
                    )}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  {updateResult?.hasUpdate && (
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ height: 28, fontSize: 12 }}
                      onClick={() => onOpenExternalUrl(updateResult.releaseUrl)}
                    >
                      <ExternalLink size={13} />
                      Download
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ height: 28, fontSize: 12 }}
                    disabled={checkingUpdate}
                    onClick={handleCheckUpdates}
                  >
                    {checkingUpdate ? (
                      <RefreshCw size={13} className="spin" />
                    ) : (
                      <Download size={13} />
                    )}
                    {checkingUpdate ? "Checking..." : "Check for updates"}
                  </button>
                </div>
              </div>
            </>
          )}

          {tab === "oauth" && (
            <>
              <div className="callout">
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
                  <KeyRound size={15} color="var(--brand)" />
                  <strong>OAuth 2.0 Redirect URI (Desktop Loopback)</strong>
                </div>
                Register this exact redirect URI in Azure Entra ID (Mobile &amp; desktop
                applications) and/or Google Cloud Console (Desktop app):
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    marginTop: 8,
                  }}
                >
                  <code
                    style={{
                      flex: 1,
                      padding: "6px 8px",
                      background: "var(--bg-surface)",
                      border: "1px solid var(--border-subtle)",
                      borderRadius: 4,
                    }}
                  >
                    {draft.oauthRedirectUri}
                  </code>
                  <button className="btn-secondary" onClick={handleCopyRedirect}>
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>

              <div
                style={{
                  padding: 14,
                  border: "1px solid var(--border-subtle)",
                  borderRadius: "var(--radius-md)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                }}
              >
                <strong>Microsoft (Outlook.com / Microsoft 365)</strong>
                <div className="form-grid-2">
                  <div className="form-row">
                    <label className="form-label">Application (Client) ID</label>
                    <input
                      className="form-input"
                      value={draft.microsoftClientId}
                      onChange={(e) =>
                        setDraft({ ...draft, microsoftClientId: e.target.value })
                      }
                      placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                    />
                  </div>
                  <div className="form-row">
                    <label className="form-label">Tenant ID</label>
                    <input
                      className="form-input"
                      value={draft.microsoftTenantId}
                      onChange={(e) =>
                        setDraft({ ...draft, microsoftTenantId: e.target.value })
                      }
                      placeholder="common"
                    />
                  </div>
                </div>
                <div style={{ fontSize: 11.5, color: "var(--fg-secondary)" }}>
                  Required delegated API permissions: <code>IMAP.AccessAsUser.All</code>,{" "}
                  <code>SMTP.Send</code>, <code>offline_access</code>, <code>openid</code>,{" "}
                  <code>email</code>.
                </div>
              </div>

              <div
                style={{
                  padding: 14,
                  border: "1px solid var(--border-subtle)",
                  borderRadius: "var(--radius-md)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                }}
              >
                <strong>Google (Gmail OAuth 2.0)</strong>
                <div className="form-grid-2">
                  <div className="form-row">
                    <label className="form-label">Google Client ID</label>
                    <input
                      className="form-input"
                      value={draft.googleClientId}
                      onChange={(e) =>
                        setDraft({ ...draft, googleClientId: e.target.value })
                      }
                      placeholder="xxxx.apps.googleusercontent.com"
                    />
                  </div>
                  <div className="form-row">
                    <label className="form-label">Client Secret (Desktop OAuth)</label>
                    <input
                      className="form-input"
                      type="password"
                      value={draft.googleClientSecret}
                      onChange={(e) =>
                        setDraft({ ...draft, googleClientSecret: e.target.value })
                      }
                      placeholder="GOCSPX-..."
                    />
                  </div>
                </div>
                <div style={{ fontSize: 11.5, color: "var(--fg-secondary)" }}>
                  Required scope: <code>https://mail.google.com/</code> (Desktop app OAuth
                  client in Google Cloud Console).
                </div>
              </div>
            </>
          )}

          {tab === "accounts" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 13, color: "var(--fg-secondary)" }}>
                  Connected mailboxes stored locally in SQLite.
                </span>
                <button
                  className="btn-primary"
                  onClick={() => {
                    onClose();
                    onOpenAddAccount();
                  }}
                >
                  <Plus size={14} />
                  Add account
                </button>
              </div>

              {accounts.map((acc) => {
                const isEditingProfile = editingProfileId === acc.id;
                const isEditingSig = editingSigAccountId === acc.id;
                const prof = profileDrafts[acc.id] ?? {
                  displayName: acc.displayName,
                  color: acc.color || "#0F6CBD",
                };
                return (
                  <div
                    key={acc.id}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 10,
                      padding: 12,
                      border: "1px solid var(--border-subtle)",
                      borderRadius: "var(--radius-md)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                        <span
                          className="account-dot"
                          style={{
                            width: 12,
                            height: 12,
                            background: isEditingProfile ? prof.color : acc.color,
                            flexShrink: 0,
                          }}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600 }}>{acc.displayName}</div>
                          <div style={{ fontSize: 12, color: "var(--fg-secondary)" }}>
                            {acc.email} · {acc.provider.toUpperCase()} ({acc.authType})
                          </div>
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ height: 26, fontSize: 12 }}
                          onClick={() => {
                            setEditingSigAccountId(null);
                            if (isEditingProfile) {
                              setEditingProfileId(null);
                            } else {
                              setProfileDrafts((prev) => ({
                                ...prev,
                                [acc.id]: {
                                  displayName: acc.displayName,
                                  color: acc.color || "#0F6CBD",
                                },
                              }));
                              setEditingProfileId(acc.id);
                            }
                          }}
                        >
                          <Palette size={12} />
                          Rename &amp; color
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ height: 26, fontSize: 12 }}
                          onClick={() => {
                            setEditingProfileId(null);
                            setEditingSigAccountId(isEditingSig ? null : acc.id);
                          }}
                        >
                          <Pencil size={12} />
                          Signature
                        </button>
                        {accounts.length > 1 && (
                          <button
                            className="ribbon-btn"
                            onClick={() => onDeleteAccount(acc.id)}
                            title="Remove account"
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    </div>

                    {isEditingProfile && (
                      <div
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 10,
                          padding: 10,
                          background: "var(--bg-subtle)",
                          borderRadius: "var(--radius-sm)",
                        }}
                      >
                        <div className="form-row">
                          <label className="form-label">Account Name</label>
                          <input
                            className="form-input"
                            value={prof.displayName}
                            onChange={(e) =>
                              setProfileDrafts((prev) => ({
                                ...prev,
                                [acc.id]: { ...prof, displayName: e.target.value },
                              }))
                            }
                            placeholder="e.g. Work, Personal, Family"
                          />
                        </div>

                        <div className="form-row">
                          <label className="form-label">Account Color</label>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                              flexWrap: "wrap",
                              paddingTop: 2,
                            }}
                          >
                            {ACCOUNT_COLOR_SWATCHES.map((hex) => {
                              const selected =
                                prof.color.toLowerCase() === hex.toLowerCase();
                              return (
                                <button
                                  key={hex}
                                  type="button"
                                  title={hex}
                                  aria-label={`Select color ${hex}`}
                                  onClick={() =>
                                    setProfileDrafts((prev) => ({
                                      ...prev,
                                      [acc.id]: { ...prof, color: hex },
                                    }))
                                  }
                                  style={{
                                    width: 24,
                                    height: 24,
                                    borderRadius: "50%",
                                    background: hex,
                                    border: selected
                                      ? "2.5px solid var(--fg-primary)"
                                      : "2px solid transparent",
                                    boxShadow: selected
                                      ? "0 0 0 2px var(--bg-surface) inset"
                                      : "none",
                                    cursor: "pointer",
                                  }}
                                />
                              );
                            })}
                            <label
                              title="Pick any custom color"
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 5,
                                fontSize: 12,
                                color: "var(--fg-secondary)",
                                cursor: "pointer",
                                marginLeft: 4,
                              }}
                            >
                              <input
                                type="color"
                                value={prof.color}
                                onChange={(e) =>
                                  setProfileDrafts((prev) => ({
                                    ...prev,
                                    [acc.id]: { ...prof, color: e.target.value },
                                  }))
                                }
                                style={{
                                  width: 26,
                                  height: 26,
                                  padding: 0,
                                  border: "1px solid var(--border-strong)",
                                  borderRadius: 4,
                                  background: "transparent",
                                  cursor: "pointer",
                                }}
                              />
                              Custom
                            </label>
                          </div>
                        </div>

                        <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ height: 28, fontSize: 12 }}
                            onClick={() => setEditingProfileId(null)}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="btn-primary"
                            style={{ height: 28, fontSize: 12 }}
                            disabled={
                              savingProfileId === acc.id || !prof.displayName.trim()
                            }
                            onClick={async () => {
                              setSavingProfileId(acc.id);
                              try {
                                await onUpdateAccountProfile(
                                  acc.id,
                                  prof.displayName.trim(),
                                  prof.color
                                );
                                setEditingProfileId(null);
                              } finally {
                                setSavingProfileId(null);
                              }
                            }}
                          >
                            {savingProfileId === acc.id ? "Saving..." : "Save account"}
                          </button>
                        </div>
                      </div>
                    )}

                    {isEditingSig && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        <label className="form-label">
                          Per-account signature HTML (leave empty to use global default)
                        </label>
                        <textarea
                          className="form-textarea"
                          rows={3}
                          value={sigDrafts[acc.id] ?? acc.signatureHtml ?? ""}
                          onChange={(e) =>
                            setSigDrafts((prev) => ({
                              ...prev,
                              [acc.id]: e.target.value,
                            }))
                          }
                          placeholder="<p>Best regards,<br/>Your Name</p>"
                        />
                        <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ height: 28, fontSize: 12 }}
                            onClick={() => setEditingSigAccountId(null)}
                          >
                            Close
                          </button>
                          <button
                            type="button"
                            className="btn-primary"
                            style={{ height: 28, fontSize: 12 }}
                            disabled={savingSigId === acc.id}
                            onClick={async () => {
                              setSavingSigId(acc.id);
                              try {
                                await onSaveAccountSignature(
                                  acc.id,
                                  sigDrafts[acc.id] ?? ""
                                );
                                setEditingSigAccountId(null);
                              } finally {
                                setSavingSigId(null);
                              }
                            }}
                          >
                            {savingSigId === acc.id ? "Saving..." : "Save signature"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <div />
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button className="btn-primary" onClick={handleSave} disabled={saving}>
              {saving ? "Saving..." : "Save changes"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
