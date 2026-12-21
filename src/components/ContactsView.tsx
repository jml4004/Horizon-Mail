import React, { useMemo, useState } from "react";
import {
  ArrowLeft,
  Briefcase,
  Building2,
  Mail,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import type { Contact, SaveContactInput } from "../types/mail";
import { colorForString, getInitials } from "../utils/format";

interface ContactsViewProps {
  contacts: Contact[];
  isMobile?: boolean;
  hasGoogleAccount?: boolean;
  isSyncingGoogle?: boolean;
  onSyncGoogleContacts?: () => Promise<void>;
  onSaveContact: (input: SaveContactInput) => Promise<void>;
  onDeleteContact: (id: string) => Promise<void>;
  onComposeTo: (email: string) => void;
}

export const ContactsView: React.FC<ContactsViewProps> = ({
  contacts,
  isMobile = false,
  hasGoogleAccount = false,
  isSyncingGoogle = false,
  onSyncGoogleContacts,
  onSaveContact,
  onDeleteContact,
  onComposeTo,
}) => {
  const [filterText, setFilterText] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(contacts[0]?.id || null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [editing, setEditing] = useState<SaveContactInput | null>(null);

  const filtered = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.displayName.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.company.toLowerCase().includes(q)
    );
  }, [contacts, filterText]);

  const selected = contacts.find((c) => c.id === selectedId) || filtered[0] || null;

  const openNew = () => {
    setEditing({
      id: null,
      displayName: "",
      email: "",
      phone: "",
      company: "",
      jobTitle: "",
      notes: "",
      avatarColor: "#0F6CBD",
      isFavorite: false,
    });
  };

  const openEdit = (c: Contact) => {
    setEditing({
      id: c.id,
      displayName: c.displayName,
      email: c.email,
      phone: c.phone,
      company: c.company,
      jobTitle: c.jobTitle,
      notes: c.notes,
      avatarColor: c.avatarColor,
      isFavorite: c.isFavorite,
    });
  };

  const handleSave = async () => {
    if (!editing || !editing.displayName.trim() || !editing.email.trim()) return;
    await onSaveContact({
      ...editing,
      avatarColor: colorForString(editing.email),
    });
    setEditing(null);
  };

  return (
    <div className={`contacts-shell ${isMobile ? "mobile-contacts-shell" : ""}`}>
      {(!isMobile || !mobileDetailOpen) && (
        <section className="contacts-list-pane">
          <div
            style={{
              padding: 12,
              borderBottom: "1px solid var(--border-subtle)",
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
              <span style={{ fontWeight: 600, fontSize: 15 }}>People ({filtered.length})</span>
              <div style={{ display: "flex", gap: 6 }}>
                {hasGoogleAccount && onSyncGoogleContacts && (
                  <button
                    className="btn-secondary"
                    disabled={isSyncingGoogle}
                    onClick={onSyncGoogleContacts}
                    title="Sync Google Contacts"
                  >
                    <RefreshCw size={13} className={isSyncingGoogle ? "spin" : ""} />
                    {isSyncingGoogle ? "Syncing..." : "Sync Google"}
                  </button>
                )}
                <button className="btn-primary" onClick={openNew}>
                  <Plus size={14} />
                  New contact
                </button>
              </div>
            </div>
            <div style={{ position: "relative" }}>
              <Search
                size={14}
                style={{
                  position: "absolute",
                  left: 9,
                  top: 9,
                  color: "var(--fg-muted)",
                }}
              />
              <input
                className="form-input"
                style={{ paddingLeft: 30 }}
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Search contacts..."
              />
            </div>
          </div>

          <div className="message-list-scroll">
            {filtered.map((c) => (
              <div
                key={c.id}
                className={`message-row ${!isMobile && selected?.id === c.id ? "selected" : ""}`}
                onClick={() => {
                  setSelectedId(c.id);
                  if (isMobile) setMobileDetailOpen(true);
                }}
              >
                <div
                  className="message-avatar"
                  style={{ background: c.avatarColor || colorForString(c.email) }}
                >
                  {getInitials(c.displayName)}
                </div>
                <div className="message-row-body">
                  <div className="message-row-top">
                    <span className="message-sender" style={{ fontWeight: 600 }}>
                      {c.displayName}
                    </span>
                    {c.isFavorite && <Star size={13} color="#CA5010" fill="#CA5010" />}
                  </div>
                  <div className="message-snippet">{c.email}</div>
                  {c.company && (
                    <div className="message-snippet" style={{ color: "var(--fg-muted)" }}>
                      {c.jobTitle ? `${c.jobTitle} · ` : ""}
                      {c.company}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {(!isMobile || mobileDetailOpen) && (
        <section className="contacts-detail-pane">
          {isMobile && (
            <button
              className="ribbon-btn"
              style={{ marginBottom: 14, paddingLeft: 4 }}
              onClick={() => setMobileDetailOpen(false)}
            >
              <ArrowLeft size={17} />
              Back to People
            </button>
          )}
          {!selected ? (
            <div className="reading-empty">Select a contact to view details</div>
          ) : (
            <div style={{ maxWidth: 620 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 16,
                  marginBottom: 24,
                }}
              >
                <div
                  className="message-avatar"
                  style={{
                    width: 64,
                    height: 64,
                    fontSize: 22,
                    background: selected.avatarColor || colorForString(selected.email),
                  }}
                >
                  {getInitials(selected.displayName)}
                </div>
                <div style={{ flex: 1, minWidth: 160 }}>
                  <h2 style={{ margin: 0, fontSize: 21 }}>{selected.displayName}</h2>
                  <div style={{ color: "var(--fg-secondary)", marginTop: 4 }}>
                    {selected.jobTitle}
                    {selected.jobTitle && selected.company ? " at " : ""}
                    {selected.company}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    className="btn-primary"
                    onClick={() => onComposeTo(selected.email)}
                  >
                    <Mail size={14} />
                    Send email
                  </button>
                  <button className="btn-secondary" onClick={() => openEdit(selected)}>
                    <Pencil size={14} />
                    Edit
                  </button>
                  <button
                    className="ribbon-btn"
                    title="Delete contact"
                    onClick={async () => {
                      await onDeleteContact(selected.id);
                      if (isMobile) setMobileDetailOpen(false);
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>

            <div
              style={{
                display: "grid",
                gap: 14,
                padding: 18,
                background: "var(--bg-subtle)",
                border: "1px solid var(--border-subtle)",
                borderRadius: "var(--radius-md)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Mail size={16} color="var(--brand)" />
                <span>{selected.email}</span>
              </div>
              {selected.phone && (
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <Phone size={16} color="var(--brand)" />
                  <span>{selected.phone}</span>
                </div>
              )}
              {selected.company && (
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <Building2 size={16} color="var(--brand)" />
                  <span>{selected.company}</span>
                </div>
              )}
              {selected.jobTitle && (
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <Briefcase size={16} color="var(--brand)" />
                  <span>{selected.jobTitle}</span>
                </div>
              )}
            </div>

            {selected.notes && (
              <div style={{ marginTop: 20 }}>
                <div className="form-label" style={{ marginBottom: 6 }}>
                  Notes
                </div>
                <div
                  style={{
                    padding: 14,
                    border: "1px solid var(--border-subtle)",
                    borderRadius: "var(--radius-md)",
                    lineHeight: 1.6,
                  }}
                >
                  {selected.notes}
                </div>
              </div>
            )}
            </div>
          )}
        </section>
      )}

      {editing && (
        <div className="modal-backdrop" onClick={() => setEditing(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{editing.id ? "Edit contact" : "New contact"}</h3>
              <button className="ribbon-btn" onClick={() => setEditing(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-grid-2">
                <div className="form-row">
                  <label className="form-label">Full name</label>
                  <input
                    className="form-input"
                    value={editing.displayName}
                    onChange={(e) => setEditing({ ...editing, displayName: e.target.value })}
                    autoFocus
                  />
                </div>
                <div className="form-row">
                  <label className="form-label">Email address</label>
                  <input
                    className="form-input"
                    type="email"
                    value={editing.email}
                    onChange={(e) => setEditing({ ...editing, email: e.target.value })}
                  />
                </div>
              </div>
              <div className="form-grid-2">
                <div className="form-row">
                  <label className="form-label">Phone</label>
                  <input
                    className="form-input"
                    value={editing.phone}
                    onChange={(e) => setEditing({ ...editing, phone: e.target.value })}
                  />
                </div>
                <div className="form-row">
                  <label className="form-label">Company</label>
                  <input
                    className="form-input"
                    value={editing.company}
                    onChange={(e) => setEditing({ ...editing, company: e.target.value })}
                  />
                </div>
              </div>
              <div className="form-row">
                <label className="form-label">Job title</label>
                <input
                  className="form-input"
                  value={editing.jobTitle}
                  onChange={(e) => setEditing({ ...editing, jobTitle: e.target.value })}
                />
              </div>
              <div className="form-row">
                <label className="form-label">Notes</label>
                <textarea
                  className="form-textarea"
                  rows={3}
                  value={editing.notes}
                  onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                />
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={editing.isFavorite}
                  onChange={(e) => setEditing({ ...editing, isFavorite: e.target.checked })}
                />
                Mark as favorite contact
              </label>
            </div>
            <div className="modal-footer">
              <div />
              <div style={{ display: "flex", gap: 8 }}>
                <button className="btn-secondary" onClick={() => setEditing(null)}>
                  Cancel
                </button>
                <button
                  className="btn-primary"
                  disabled={!editing.displayName.trim() || !editing.email.trim()}
                  onClick={handleSave}
                >
                  Save contact
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
