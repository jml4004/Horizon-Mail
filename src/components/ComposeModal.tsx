import React, { useEffect, useRef, useState } from "react";
import {
  Bold,
  Italic,
  Link2,
  List,
  ListOrdered,
  Paperclip,
  Quote,
  RemoveFormatting,
  Save,
  Send,
  Trash2,
  Underline,
  X,
} from "lucide-react";
import type {
  Account,
  AttachmentPayload,
  ComposeEmailInput,
  Contact,
} from "../types/mail";

export interface ComposeInitialState {
  accountId?: string;
  draftId?: string | null;
  to?: string;
  cc?: string;
  bcc?: string;
  subject?: string;
  bodyHtml?: string;
  inReplyTo?: string | null;
  attachments?: AttachmentPayload[];
}

interface ComposeModalProps {
  accounts: Account[];
  contacts: Contact[];
  initial: ComposeInitialState;
  signatureHtml: string;
  onClose: () => void;
  onSend: (input: ComposeEmailInput) => Promise<void>;
  onSaveDraft: (input: ComposeEmailInput) => Promise<void>;
}

function splitRecipients(raw: string): string[] {
  return raw
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export const ComposeModal: React.FC<ComposeModalProps> = ({
  accounts,
  contacts,
  initial,
  signatureHtml,
  onClose,
  onSend,
  onSaveDraft,
}) => {
  const [accountId, setAccountId] = useState(
    initial.accountId || accounts[0]?.id || ""
  );
  const [to, setTo] = useState(initial.to || "");
  const [cc, setCc] = useState(initial.cc || "");
  const [bcc, setBcc] = useState(initial.bcc || "");
  const [showCcBcc, setShowCcBcc] = useState(Boolean(initial.cc || initial.bcc));
  const [subject, setSubject] = useState(initial.subject || "");
  const [attachments, setAttachments] = useState<AttachmentPayload[]>(
    initial.attachments || []
  );
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const initializedRef = useRef(false);

  const resolveSignature = (accId: string) => {
    const acc = accounts.find((a) => a.id === accId);
    const custom = acc?.signatureHtml?.trim();
    return custom || signatureHtml || "";
  };

  useEffect(() => {
    if (editorRef.current && !initializedRef.current) {
      initializedRef.current = true;
      if (initial.bodyHtml) {
        editorRef.current.innerHTML = initial.bodyHtml;
      } else {
        const sig = resolveSignature(accountId);
        editorRef.current.innerHTML = sig
          ? `<p><br/></p><div data-horizon-sig="1">${sig}</div>`
          : `<p><br/></p>`;
      }
    }
  }, [initial.bodyHtml, signatureHtml, accountId, accounts]);

  const handleAccountChange = (nextAccountId: string) => {
    setAccountId(nextAccountId);
    if (editorRef.current) {
      const nextSig = resolveSignature(nextAccountId);
      const existingSig = editorRef.current.querySelector('[data-horizon-sig="1"]');
      if (existingSig) {
        existingSig.innerHTML = nextSig;
      } else if (nextSig) {
        const div = document.createElement("div");
        div.setAttribute("data-horizon-sig", "1");
        div.innerHTML = nextSig;
        editorRef.current.appendChild(div);
      }
    }
  };

  const execFmt = (cmd: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, value);
  };

  const handleInsertLink = () => {
    const url = window.prompt("Enter link URL (https://...):");
    if (url && url.trim()) {
      execFmt("createLink", url.trim());
    }
  };

  const handlePickFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    Array.from(files).forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || "");
        const base64 = result.includes(",") ? result.split(",")[1] : result;
        setAttachments((prev) => [
          ...prev,
          {
            filename: file.name,
            mimeType: file.type || "application/octet-stream",
            contentBase64: base64,
          },
        ]);
      };
      reader.readAsDataURL(file);
    });
    e.target.value = "";
  };

  const buildPayload = (): ComposeEmailInput => ({
    accountId,
    draftId: initial.draftId || null,
    to: splitRecipients(to),
    cc: splitRecipients(cc),
    bcc: splitRecipients(bcc),
    subject,
    bodyHtml: editorRef.current?.innerHTML || "",
    bodyText: editorRef.current?.innerText || "",
    inReplyTo: initial.inReplyTo || null,
    attachments,
  });

  const handleSend = async () => {
    setError(null);
    const payload = buildPayload();
    if (payload.to.length === 0 && payload.cc.length === 0 && payload.bcc.length === 0) {
      setError("Please add at least one recipient in the To field.");
      return;
    }
    setSending(true);
    try {
      await onSend(payload);
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setSending(false);
    }
  };

  const handleSaveDraft = async () => {
    setError(null);
    setSending(true);
    try {
      await onSaveDraft(buildPayload());
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card compose-card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="New message"
      >
        <div className="modal-header">
          <h3>{subject.trim() ? subject : "New message"}</h3>
          <button className="ribbon-btn" onClick={onClose} title="Close">
            <X size={16} />
          </button>
        </div>

        <div className="compose-field-row">
          <span className="compose-field-label">From</span>
          <select
            className="compose-field-input"
            value={accountId}
            onChange={(e) => handleAccountChange(e.target.value)}
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.displayName} &lt;{a.email}&gt;
              </option>
            ))}
          </select>
          {!showCcBcc && (
            <button
              className="ribbon-btn"
              style={{ height: 26, fontSize: 12 }}
              onClick={() => setShowCcBcc(true)}
            >
              Cc / Bcc
            </button>
          )}
        </div>

        <div className="compose-field-row">
          <span className="compose-field-label">To</span>
          <input
            className="compose-field-input"
            type="text"
            list="contact-email-suggestions"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="name@example.com (separate multiple with commas)"
            autoFocus
          />
          <datalist id="contact-email-suggestions">
            {contacts.map((c) => (
              <option key={c.id} value={c.email}>
                {c.displayName}
              </option>
            ))}
          </datalist>
        </div>

        {showCcBcc && (
          <>
            <div className="compose-field-row">
              <span className="compose-field-label">Cc</span>
              <input
                className="compose-field-input"
                type="text"
                value={cc}
                onChange={(e) => setCc(e.target.value)}
                placeholder="cc@example.com"
              />
            </div>
            <div className="compose-field-row">
              <span className="compose-field-label">Bcc</span>
              <input
                className="compose-field-input"
                type="text"
                value={bcc}
                onChange={(e) => setBcc(e.target.value)}
                placeholder="bcc@example.com"
              />
            </div>
          </>
        )}

        <div className="compose-field-row">
          <span className="compose-field-label">Subject</span>
          <input
            className="compose-field-input"
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Add a subject"
          />
        </div>

        <div className="compose-toolbar">
          <button className="ribbon-btn" onClick={() => execFmt("bold")} title="Bold">
            <Bold size={14} />
          </button>
          <button className="ribbon-btn" onClick={() => execFmt("italic")} title="Italic">
            <Italic size={14} />
          </button>
          <button className="ribbon-btn" onClick={() => execFmt("underline")} title="Underline">
            <Underline size={14} />
          </button>
          <div className="ribbon-sep" />
          <button
            className="ribbon-btn"
            onClick={() => execFmt("insertUnorderedList")}
            title="Bulleted list"
          >
            <List size={14} />
          </button>
          <button
            className="ribbon-btn"
            onClick={() => execFmt("insertOrderedList")}
            title="Numbered list"
          >
            <ListOrdered size={14} />
          </button>
          <button
            className="ribbon-btn"
            onClick={() => execFmt("formatBlock", "BLOCKQUOTE")}
            title="Quote"
          >
            <Quote size={14} />
          </button>
          <button className="ribbon-btn" onClick={handleInsertLink} title="Insert link">
            <Link2 size={14} />
          </button>
          <button
            className="ribbon-btn"
            onClick={() => execFmt("removeFormat")}
            title="Clear formatting"
          >
            <RemoveFormatting size={14} />
          </button>
          <div className="ribbon-sep" />
          <button
            className="ribbon-btn"
            onClick={() => fileInputRef.current?.click()}
            title="Attach files"
          >
            <Paperclip size={14} />
            Attach
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            style={{ display: "none" }}
            onChange={handlePickFiles}
          />
        </div>

        {attachments.length > 0 && (
          <div className="attachments-bar">
            {attachments.map((att, idx) => (
              <span key={`${att.filename}-${idx}`} className="attachment-chip">
                <Paperclip size={12} color="var(--brand)" />
                <span>{att.filename}</span>
                <button
                  style={{
                    border: "none",
                    background: "none",
                    cursor: "pointer",
                    display: "flex",
                    padding: 0,
                  }}
                  onClick={() =>
                    setAttachments((prev) => prev.filter((_, i) => i !== idx))
                  }
                  title="Remove attachment"
                >
                  <X size={13} />
                </button>
              </span>
            ))}
          </div>
        )}

        {error && (
          <div style={{ padding: "8px 16px 0 16px" }}>
            <div className="callout error">{error}</div>
          </div>
        )}

        <div
          ref={editorRef}
          className="compose-editor"
          contentEditable
          suppressContentEditableWarning
          aria-label="Message body"
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !sending) {
              e.preventDefault();
              handleSend();
            }
          }}
        />

        <div className="modal-footer">
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn-primary" onClick={handleSend} disabled={sending}>
              <Send size={14} />
              {sending ? "Sending..." : "Send"}
            </button>
            <button className="btn-secondary" onClick={handleSaveDraft} disabled={sending}>
              <Save size={14} />
              Save draft
            </button>
          </div>

          <button className="ribbon-btn" onClick={onClose} title="Discard draft">
            <Trash2 size={15} />
            Discard
          </button>
        </div>
      </div>
    </div>
  );
};
