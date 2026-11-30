import React from "react";
import {
  Flag,
  MailCheck,
  MailOpen,
  Paperclip,
  Pin,
  Trash2,
} from "lucide-react";
import type { Folder, MessageSummary } from "../types/mail";
import { colorForString, formatShortDate, getInitials } from "../utils/format";

interface MessageListProps {
  folder?: Folder;
  messages: MessageSummary[];
  selectedMessageId: string | null;
  activeTab: "focused" | "other";
  activeFilter: "all" | "unread" | "flagged" | "attachments";
  searchQuery: string;
  onTabChange: (tab: "focused" | "other") => void;
  onFilterChange: (filter: "all" | "unread" | "flagged" | "attachments") => void;
  onSelectMessage: (msg: MessageSummary) => void;
  onDoubleClickMessage?: (msg: MessageSummary) => void;
  onQuickToggleRead: (msg: MessageSummary) => void;
  onQuickToggleFlag: (msg: MessageSummary) => void;
  onQuickTogglePin: (msg: MessageSummary) => void;
  onQuickDelete: (msg: MessageSummary) => void;
}

export const MessageList: React.FC<MessageListProps> = ({
  folder,
  messages,
  selectedMessageId,
  activeTab,
  activeFilter,
  searchQuery,
  onTabChange,
  onFilterChange,
  onSelectMessage,
  onDoubleClickMessage,
  onQuickToggleRead,
  onQuickToggleFlag,
  onQuickTogglePin,
  onQuickDelete,
}) => {
  const showFocusedTabs = folder?.role === "inbox" && !searchQuery.trim();

  return (
    <section className="message-list-pane" aria-label="Message list">
      <div className="list-header">
        {showFocusedTabs ? (
          <div className="focused-tabs">
            <button
              className={`focused-tab ${activeTab === "focused" ? "active" : ""}`}
              onClick={() => onTabChange("focused")}
            >
              Focused
            </button>
            <button
              className={`focused-tab ${activeTab === "other" ? "active" : ""}`}
              onClick={() => onTabChange("other")}
            >
              Other
            </button>
          </div>
        ) : (
          <div className="list-folder-title">
            {searchQuery.trim()
              ? `Search: "${searchQuery.trim()}"`
              : folder?.name || "Messages"}
          </div>
        )}

        <select
          className="filter-select"
          value={activeFilter}
          onChange={(e) =>
            onFilterChange(
              e.target.value as "all" | "unread" | "flagged" | "attachments"
            )
          }
          aria-label="Filter messages"
        >
          <option value="all">Filter: All</option>
          <option value="unread">Unread</option>
          <option value="flagged">Flagged</option>
          <option value="attachments">Has attachments</option>
        </select>
      </div>

      <div className="message-list-scroll">
        {messages.length === 0 ? (
          <div className="reading-empty" style={{ paddingTop: 64 }}>
            <div style={{ fontWeight: 600, color: "var(--fg-secondary)" }}>
              No messages here
            </div>
            <div style={{ fontSize: 12.5 }}>
              {searchQuery.trim()
                ? "Try a different keyword or clear the search filter."
                : "Everything is caught up in this view."}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isSelected = msg.id === selectedMessageId;
            return (
              <div
                key={msg.id}
                className={`message-row ${!msg.isRead ? "unread" : ""} ${
                  isSelected ? "selected" : ""
                }`}
                onClick={() => onSelectMessage(msg)}
                onDoubleClick={() => onDoubleClickMessage?.(msg)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectMessage(msg);
                  }
                }}
              >
                <div
                  className="message-avatar"
                  style={{ background: colorForString(msg.fromEmail || msg.fromName) }}
                >
                  {getInitials(msg.fromName || msg.fromEmail)}
                </div>

                <div className="message-row-body">
                  <div className="message-row-top">
                    <span className="message-sender">{msg.fromName || msg.fromEmail}</span>
                    <span className="message-time">{formatShortDate(msg.dateIso)}</span>
                  </div>

                  <div className="message-subject-line">
                    <span className="message-subject">{msg.subject}</span>
                    <span className="message-meta-icons">
                      {msg.hasAttachments && <Paperclip size={12} />}
                      {msg.isPinned && <Pin size={12} color="var(--brand)" />}
                      {msg.isFlagged && <Flag size={12} color="var(--flag)" />}
                    </span>
                  </div>

                  <div className="message-snippet">
                    {msg.categories.map((c) => (
                      <span key={c} className="category-chip">
                        {c}
                      </span>
                    ))}
                    {msg.snippet}
                  </div>
                </div>

                <div
                  className="row-quick-actions"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    className="quick-icon-btn"
                    title={msg.isRead ? "Mark unread" : "Mark read"}
                    onClick={() => onQuickToggleRead(msg)}
                  >
                    {msg.isRead ? <MailOpen size={13} /> : <MailCheck size={13} />}
                  </button>
                  <button
                    className="quick-icon-btn"
                    title={msg.isFlagged ? "Clear flag" : "Flag"}
                    onClick={() => onQuickToggleFlag(msg)}
                    style={msg.isFlagged ? { color: "var(--flag)" } : undefined}
                  >
                    <Flag size={13} />
                  </button>
                  <button
                    className="quick-icon-btn"
                    title={msg.isPinned ? "Unpin" : "Pin"}
                    onClick={() => onQuickTogglePin(msg)}
                    style={msg.isPinned ? { color: "var(--brand)" } : undefined}
                  >
                    <Pin size={13} />
                  </button>
                  <button
                    className="quick-icon-btn"
                    title="Delete"
                    onClick={() => onQuickDelete(msg)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
};
