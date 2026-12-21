import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import DOMPurify from "dompurify";
import {
  Archive,
  ArrowLeft,
  ArrowLeftRight,
  BellOff,
  Calendar as CalendarIcon,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  FileEdit,
  Flag,
  Forward,
  HelpCircle,
  Mail,
  MailOpen,
  MapPin,
  Moon,
  Paperclip,
  Pin,
  Reply,
  ReplyAll,
  Shield,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import type { AttachmentMeta, MessageDetail } from "../types/mail";
import {
  colorForString,
  formatBytes,
  formatFullDate,
  formatShortDate,
  getInitials,
} from "../utils/format";

interface ReadingPaneProps {
  message: MessageDetail | null;
  threadMessages?: MessageDetail[];
  theme: string;
  isDraft: boolean;
  isInbox: boolean;
  isMobile?: boolean;
  blockRemoteImages: boolean;
  onBack?: () => void;
  onReply: (detail: MessageDetail) => void;
  onReplyAll: (detail: MessageDetail) => void;
  onForward: (detail: MessageDetail) => void;
  onEditDraft: (detail: MessageDetail) => void;
  onToggleFocused: (detail: MessageDetail) => void;
  onArchive?: (detail: MessageDetail) => void;
  onToggleRead?: (detail: MessageDetail) => void;
  onDelete: (detail: MessageDetail) => void;
  onToggleFlag: (detail: MessageDetail) => void;
  onTogglePin: (detail: MessageDetail) => void;
  onSnooze?: (detail: MessageDetail, untilIso: string | null) => void;
  onRespondInvite?: (
    detail: MessageDetail,
    status: "accepted" | "tentative" | "declined"
  ) => void;
  onDownloadAttachment: (att: AttachmentMeta) => void;
  onOpenLink: (url: string) => void;
  onComposeTo?: (email: string, subject?: string) => void;
}

export const ReadingPane: React.FC<ReadingPaneProps> = ({
  message,
  threadMessages = [],
  theme,
  isDraft,
  isInbox,
  isMobile = false,
  blockRemoteImages,
  onBack,
  onReply,
  onReplyAll,
  onForward,
  onEditDraft,
  onToggleFocused,
  onArchive,
  onToggleRead,
  onDelete,
  onToggleFlag,
  onTogglePin,
  onSnooze,
  onRespondInvite,
  onDownloadAttachment,
  onOpenLink,
  onComposeTo,
}) => {
  const [allowImagesForThisMsg, setAllowImagesForThisMsg] = useState(false);
  const [forceLightPaper, setForceLightPaper] = useState(false);
  const [snoozeMenuOpen, setSnoozeMenuOpen] = useState(false);
  const [expandedThreadIds, setExpandedThreadIds] = useState<Record<string, boolean>>({});
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const cleanupClickRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    setAllowImagesForThisMsg(false);
    setForceLightPaper(false);
    setSnoozeMenuOpen(false);
    setExpandedThreadIds({});
  }, [message?.summary.id]);

  const computeSnoozePreset = (preset: "later" | "tomorrow" | "next_week"): string => {
    const d = new Date();
    if (preset === "later") {
      d.setHours(d.getHours() + 3);
    } else if (preset === "tomorrow") {
      d.setDate(d.getDate() + 1);
      d.setHours(8, 0, 0, 0);
    } else {
      const daysUntilMon = ((8 - d.getDay()) % 7) || 7;
      d.setDate(d.getDate() + daysUntilMon);
      d.setHours(8, 0, 0, 0);
    }
    return d.toISOString();
  };

  const earlierThreadMessages = useMemo(() => {
    if (!message || threadMessages.length <= 1) return [];
    return threadMessages.filter((m) => m.summary.id !== message.summary.id);
  }, [message, threadMessages]);

  const attachIframeLinkHandler = useCallback(() => {
    cleanupClickRef.current?.();
    cleanupClickRef.current = null;
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;

    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      const rawHref = anchor.getAttribute("href")?.trim() || "";
      if (!rawHref || rawHref.startsWith("#")) return;

      e.preventDefault();
      e.stopPropagation();

      const lower = rawHref.toLowerCase();
      if (lower.startsWith("mailto:")) {
        const withoutPrefix = rawHref.slice(7);
        const [addrPart, queryPart] = withoutPrefix.split("?");
        const params = new URLSearchParams(queryPart || "");
        const email = decodeURIComponent(addrPart || "").trim();
        const subject = params.get("subject") || undefined;
        if (email && onComposeTo) {
          onComposeTo(email, subject);
          return;
        }
        onOpenLink(rawHref);
        return;
      }

      if (
        lower.startsWith("https://") ||
        lower.startsWith("http://") ||
        lower.startsWith("tel:")
      ) {
        onOpenLink(rawHref);
      } else if (rawHref.startsWith("//")) {
        onOpenLink(`https:${rawHref}`);
      }
    };

    doc.addEventListener("click", handleClick, true);
    cleanupClickRef.current = () => {
      doc.removeEventListener("click", handleClick, true);
    };
  }, [onComposeTo, onOpenLink]);

  useEffect(() => {
    return () => {
      cleanupClickRef.current?.();
    };
  }, []);

  const useDarkPaper = theme === "dark" && !forceLightPaper;

  const { safeSrcDoc, hasBlockedImages } = useMemo(() => {
    if (!message) {
      return { safeSrcDoc: "", hasBlockedImages: false };
    }
    const rawHtml =
      message.bodyHtml && message.bodyHtml.trim().length > 0
        ? message.bodyHtml
        : `<pre style="font-family:'Segoe UI',system-ui,sans-serif;white-space:pre-wrap;margin:0;">${message.bodyText
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")}</pre>`;

    let clean = DOMPurify.sanitize(rawHtml, {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ["script", "iframe", "object", "embed", "form"],
      FORBID_ATTR: ["onerror", "onload", "onclick", "onmouseover"],
    });

    let blocked = false;
    if (blockRemoteImages && !allowImagesForThisMsg) {
      const remoteImgRegex = /(<img\b[^>]*?)\bsrc\s*=\s*(["'])(https?:\/\/[^"']+)\2/gi;
      if (remoteImgRegex.test(clean)) {
        blocked = true;
        clean = clean.replace(
          remoteImgRegex,
          '$1 data-blocked-src="$3" alt="[Remote image blocked]"'
        );
      }
    }

    const darkCss = useDarkPaper
      ? `
  body {
    color: #EAEAEA;
    background: #1F1F1F;
  }
  a { color: #62ABF5; }
  blockquote {
    border-left-color: #479EF5;
    color: #BDBDBD;
    background: #292929 !important;
  }
  table, th, td {
    border-color: #3D3D3D !important;
  }
  tr {
    background: transparent !important;
  }
  code {
    background: #2D2D2D;
    padding: 1px 4px;
    border-radius: 3px;
  }
`
      : `
  body {
    color: #242424;
    background: #ffffff;
  }
  a { color: #0F6CBD; }
  blockquote {
    border-left-color: #D1D1D1;
    color: #555;
  }
`;

    const doc = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  body {
    margin: 20px 24px;
    font-family: "Segoe UI Variable", "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, sans-serif;
    font-size: 14px;
    line-height: 1.6;
    word-break: break-word;
  }
  img { max-width: 100%; height: auto; }
  blockquote {
    border-left: 3px solid #D1D1D1;
    margin: 12px 0;
    padding-left: 12px;
  }
  pre { overflow-x: auto; }
  ${darkCss}
</style>
</head>
<body>${clean}</body>
</html>`;
    return { safeSrcDoc: doc, hasBlockedImages: blocked };
  }, [message, blockRemoteImages, allowImagesForThisMsg, useDarkPaper]);

  if (!message) {
    return (
      <section className="reading-pane" aria-label="Reading pane">
        <div className="reading-empty">
          <Mail size={44} strokeWidth={1.3} opacity={0.45} />
          <div style={{ fontSize: 15, fontWeight: 600, color: "var(--fg-secondary)" }}>
            Select an item to read
          </div>
          <div style={{ fontSize: 12.5 }}>
            Nothing is selected. Click any message in the list or press <strong>N</strong> to compose.
          </div>
        </div>
      </section>
    );
  }

  const s = message.summary;

  return (
    <section
      className={`reading-pane ${isMobile ? "mobile-reading-pane" : ""}`}
      aria-label="Reading pane"
    >
      {isMobile && (
        <div className="mobile-reading-topbar">
          <button
            className="mobile-icon-btn"
            onClick={onBack}
            aria-label="Back to message list"
          >
            <ArrowLeft size={21} />
          </button>
          <div className="mobile-reading-top-actions">
            {onArchive && (
              <button
                className="mobile-icon-btn"
                onClick={() => onArchive(message)}
                aria-label="Archive"
                title="Archive"
              >
                <Archive size={19} />
              </button>
            )}
            <button
              className="mobile-icon-btn"
              onClick={() => onDelete(message)}
              aria-label="Delete"
              title="Delete"
            >
              <Trash2 size={19} />
            </button>
            {onToggleRead && (
              <button
                className="mobile-icon-btn"
                onClick={() => onToggleRead(message)}
                aria-label="Mark unread"
                title="Mark unread"
              >
                <MailOpen size={19} />
              </button>
            )}
            {onSnooze && (
              <div style={{ position: "relative" }}>
                <button
                  className="mobile-icon-btn"
                  onClick={() => setSnoozeMenuOpen((v) => !v)}
                  aria-label="Snooze"
                  title="Snooze"
                  style={s.snoozedUntil ? { color: "var(--brand)" } : undefined}
                >
                  <Clock size={19} />
                </button>
                {snoozeMenuOpen && (
                  <div className="snooze-popover">
                    {s.snoozedUntil ? (
                      <button
                        className="snooze-option"
                        onClick={() => {
                          setSnoozeMenuOpen(false);
                          onSnooze(message, null);
                        }}
                      >
                        Unsnooze now
                      </button>
                    ) : (
                      <>
                        <button
                          className="snooze-option"
                          onClick={() => {
                            setSnoozeMenuOpen(false);
                            onSnooze(message, computeSnoozePreset("later"));
                          }}
                        >
                          Later today (+3h)
                        </button>
                        <button
                          className="snooze-option"
                          onClick={() => {
                            setSnoozeMenuOpen(false);
                            onSnooze(message, computeSnoozePreset("tomorrow"));
                          }}
                        >
                          Tomorrow, 8:00 AM
                        </button>
                        <button
                          className="snooze-option"
                          onClick={() => {
                            setSnoozeMenuOpen(false);
                            onSnooze(message, computeSnoozePreset("next_week"));
                          }}
                        >
                          Next week, Mon 8:00 AM
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
            <button
              className="mobile-icon-btn"
              onClick={() => onToggleFlag(message)}
              aria-label="Flag"
              title="Flag"
              style={s.isFlagged ? { color: "var(--flag)" } : undefined}
            >
              <Flag size={19} />
            </button>
            {theme === "dark" && (
              <button
                className="mobile-icon-btn"
                onClick={() => setForceLightPaper((v) => !v)}
                aria-label="Toggle message background"
              >
                {useDarkPaper ? <Sun size={19} /> : <Moon size={19} />}
              </button>
            )}
          </div>
        </div>
      )}

      <div className="reading-header">
        <div className="reading-subject-row">
          <div>
            <h2 className="reading-subject">{s.subject}</h2>
            {s.categories.length > 0 && (
              <div style={{ marginTop: 6 }}>
                {s.categories.map((cat) => (
                  <span key={cat} className="category-chip">
                    {cat}
                  </span>
                ))}
              </div>
            )}
          </div>
          {!isMobile && (
            <div className="reading-actions-bar">
              {isDraft && (
                <button
                  className="btn-primary"
                  style={{ height: 28, fontSize: 12, padding: "0 10px" }}
                  onClick={() => onEditDraft(message)}
                  title="Continue editing draft"
                >
                  <FileEdit size={13} />
                  Edit draft
                </button>
              )}
              {isInbox && (
                <button
                  className="ribbon-btn"
                  onClick={() => onToggleFocused(message)}
                  title={s.isFocused ? "Move to Other" : "Move to Focused"}
                  style={{ fontSize: 12 }}
                >
                  <ArrowLeftRight size={14} />
                  {s.isFocused ? "Move to Other" : "Move to Focused"}
                </button>
              )}
              {theme === "dark" && (
                <button
                  className="ribbon-btn"
                  onClick={() => setForceLightPaper((v) => !v)}
                  title={
                    useDarkPaper
                      ? "View message with light background"
                      : "View message with dark background"
                  }
                >
                  {useDarkPaper ? <Sun size={15} /> : <Moon size={15} />}
                </button>
              )}
              {onSnooze && (
                <div style={{ position: "relative" }}>
                  <button
                    className="ribbon-btn"
                    onClick={() => setSnoozeMenuOpen((v) => !v)}
                    title={s.snoozedUntil ? "Unsnooze" : "Snooze"}
                    style={s.snoozedUntil ? { color: "var(--brand)" } : undefined}
                  >
                    <Clock size={15} />
                  </button>
                  {snoozeMenuOpen && (
                    <div className="snooze-popover">
                      {s.snoozedUntil ? (
                        <button
                          className="snooze-option"
                          onClick={() => {
                            setSnoozeMenuOpen(false);
                            onSnooze(message, null);
                          }}
                        >
                          Unsnooze now
                        </button>
                      ) : (
                        <>
                          <button
                            className="snooze-option"
                            onClick={() => {
                              setSnoozeMenuOpen(false);
                              onSnooze(message, computeSnoozePreset("later"));
                            }}
                          >
                            Later today (+3h)
                          </button>
                          <button
                            className="snooze-option"
                            onClick={() => {
                              setSnoozeMenuOpen(false);
                              onSnooze(message, computeSnoozePreset("tomorrow"));
                            }}
                          >
                            Tomorrow, 8:00 AM
                          </button>
                          <button
                            className="snooze-option"
                            onClick={() => {
                              setSnoozeMenuOpen(false);
                              onSnooze(message, computeSnoozePreset("next_week"));
                            }}
                          >
                            Next week, Mon 8:00 AM
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
              <button
                className="ribbon-btn"
                onClick={() => onTogglePin(message)}
                title="Pin"
                style={s.isPinned ? { color: "var(--brand)" } : undefined}
              >
                <Pin size={15} />
              </button>
              <button
                className="ribbon-btn"
                onClick={() => onToggleFlag(message)}
                title="Flag"
                style={s.isFlagged ? { color: "var(--flag)" } : undefined}
              >
                <Flag size={15} />
              </button>
              <button
                className="ribbon-btn"
                onClick={() => onDelete(message)}
                title="Delete"
              >
                <Trash2 size={15} />
              </button>
            </div>
          )}
        </div>

        <div className="reading-sender-bar">
          <div className="reading-sender-left">
            <div
              className="message-avatar"
              style={{
                width: 38,
                height: 38,
                fontSize: 13,
                background: colorForString(s.fromEmail || s.fromName),
              }}
            >
              {getInitials(s.fromName || s.fromEmail)}
            </div>
            <div className="reading-sender-meta">
              <div>
                <span className="reading-sender-name">{s.fromName || s.fromEmail}</span>
                <span className="reading-sender-email">&lt;{s.fromEmail}&gt;</span>
              </div>
              <div className="reading-recipients">
                To:{" "}
                {s.to.length > 0
                  ? s.to.map((r) => r.name || r.email).join(", ")
                  : "Undisclosed recipients"}
                {message.cc.length > 0 && (
                  <> · Cc: {message.cc.map((r) => r.name || r.email).join(", ")}</>
                )}
              </div>
            </div>
          </div>

          <div style={{ textAlign: "right", flexShrink: 0 }}>
            <div style={{ fontSize: 12, color: "var(--fg-secondary)", marginBottom: 4 }}>
              {formatFullDate(s.dateIso)}
            </div>
            <div className="reading-actions-bar">
              <button className="ribbon-btn" onClick={() => onReply(message)} title="Reply">
                <Reply size={14} />
              </button>
              <button
                className="ribbon-btn"
                onClick={() => onReplyAll(message)}
                title="Reply all"
              >
                <ReplyAll size={14} />
              </button>
              <button className="ribbon-btn" onClick={() => onForward(message)} title="Forward">
                <Forward size={14} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {hasBlockedImages && (
        <div className="privacy-banner">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Shield size={15} color="var(--brand)" />
            <span>External images were blocked to protect your privacy.</span>
          </div>
          <button
            className="btn-secondary"
            style={{ height: 26, fontSize: 12 }}
            onClick={() => setAllowImagesForThisMsg(true)}
          >
            Load images
          </button>
        </div>
      )}

      {message.unsubscribeUrl && (
        <div className="privacy-banner">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <BellOff size={15} color="var(--fg-secondary)" />
            <span>This looks like a mailing list or newsletter.</span>
          </div>
          <button
            className="btn-secondary"
            style={{ height: 26, fontSize: 12 }}
            onClick={() => {
              const target = message.unsubscribeUrl || "";
              if (target.toLowerCase().startsWith("mailto:") && onComposeTo) {
                const email = target.slice(7).split("?")[0];
                onComposeTo(email, "Unsubscribe");
              } else if (target) {
                onOpenLink(target);
              }
            }}
          >
            Unsubscribe
          </button>
        </div>
      )}

      {message.calendarInvite && (
        <div className="invite-card">
          <div className="invite-card-top">
            <CalendarIcon size={18} color="var(--brand)" style={{ flexShrink: 0, marginTop: 2 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="invite-card-title">{message.calendarInvite.summary}</div>
              <div className="invite-card-meta">
                <span>
                  <Clock size={12} /> {formatFullDate(message.calendarInvite.startIso)}
                </span>
                {message.calendarInvite.location && (
                  <span>
                    <MapPin size={12} /> {message.calendarInvite.location}
                  </span>
                )}
              </div>
              {message.calendarInvite.organizer && (
                <div className="invite-card-org">
                  Organizer: {message.calendarInvite.organizer}
                </div>
              )}
            </div>
          </div>
          {onRespondInvite && (
            <div className="invite-card-actions">
              <button
                className="btn-primary"
                style={{ height: 28, fontSize: 12 }}
                onClick={() => onRespondInvite(message, "accepted")}
              >
                <Check size={13} />
                Accept
              </button>
              <button
                className="btn-secondary"
                style={{ height: 28, fontSize: 12 }}
                onClick={() => onRespondInvite(message, "tentative")}
              >
                <HelpCircle size={13} />
                Tentative
              </button>
              <button
                className="btn-secondary"
                style={{ height: 28, fontSize: 12 }}
                onClick={() => onRespondInvite(message, "declined")}
              >
                <X size={13} />
                Decline
              </button>
            </div>
          )}
        </div>
      )}

      {earlierThreadMessages.length > 0 && (
        <div className="thread-stack">
          {earlierThreadMessages.map((tm) => {
            const expanded = Boolean(expandedThreadIds[tm.summary.id]);
            return (
              <div key={tm.summary.id} className="thread-item">
                <button
                  className="thread-item-header"
                  onClick={() =>
                    setExpandedThreadIds((prev) => ({
                      ...prev,
                      [tm.summary.id]: !prev[tm.summary.id],
                    }))
                  }
                >
                  {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  <span className="thread-item-sender">
                    {tm.summary.fromName || tm.summary.fromEmail}
                  </span>
                  {!expanded && (
                    <span className="thread-item-snippet">{tm.summary.snippet}</span>
                  )}
                  <span className="thread-item-date">
                    {formatShortDate(tm.summary.dateIso)}
                  </span>
                </button>
                {expanded && (
                  <div className="thread-item-body">
                    {tm.bodyText || tm.summary.snippet}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {message.attachments.length > 0 && (
        <div className="attachments-bar">
          {message.attachments.map((att) => (
            <button
              key={att.id}
              className="attachment-chip"
              onClick={() => onDownloadAttachment(att)}
              title={`Download ${att.filename}`}
            >
              <Paperclip size={13} color="var(--brand)" />
              <span style={{ fontWeight: 500 }}>{att.filename}</span>
              <span style={{ color: "var(--fg-muted)" }}>({formatBytes(att.sizeBytes)})</span>
              <Download size={13} color="var(--fg-secondary)" />
            </button>
          ))}
        </div>
      )}

      <div
        className="reading-body-wrap"
        style={{ background: useDarkPaper ? "#1F1F1F" : "#FFFFFF" }}
      >
        <iframe
          ref={iframeRef}
          className="reading-iframe"
          title="Email content"
          sandbox="allow-same-origin"
          srcDoc={safeSrcDoc}
          onLoad={attachIframeLinkHandler}
        />
      </div>

      <div className="reading-quick-reply">
        {isDraft ? (
          <button className="btn-primary" onClick={() => onEditDraft(message)}>
            <FileEdit size={14} />
            Continue editing draft
          </button>
        ) : (
          <>
            <button className="btn-secondary" onClick={() => onReply(message)}>
              <Reply size={14} />
              Reply
            </button>
            <button className="btn-secondary" onClick={() => onReplyAll(message)}>
              <ReplyAll size={14} />
              Reply all
            </button>
            <button className="btn-secondary" onClick={() => onForward(message)}>
              <Forward size={14} />
              Forward
            </button>
          </>
        )}
      </div>
    </section>
  );
};
