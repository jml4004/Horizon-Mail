import React, { useState } from "react";
import {
  Archive,
  ChevronDown,
  Clock,
  Flag,
  FolderInput,
  Forward,
  MailCheck,
  MailOpen,
  PenSquare,
  Pin,
  RefreshCw,
  Reply,
  ReplyAll,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import type { Folder, MessageSummary } from "../types/mail";

interface CommandRibbonProps {
  selectedMessage: MessageSummary | null;
  accountFolders: Folder[];
  isSyncing: boolean;
  onNewMail: () => void;
  onDelete: () => void;
  onArchive: () => void;
  onJunk: () => void;
  onMoveTo: (folderId: string) => void;
  onSnooze: (untilIso: string | null) => void;
  onReply: () => void;
  onReplyAll: () => void;
  onForward: () => void;
  onToggleRead: () => void;
  onToggleFlag: () => void;
  onTogglePin: () => void;
  onSync: () => void;
}

export const CommandRibbon: React.FC<CommandRibbonProps> = ({
  selectedMessage,
  accountFolders,
  isSyncing,
  onNewMail,
  onDelete,
  onArchive,
  onJunk,
  onMoveTo,
  onSnooze,
  onReply,
  onReplyAll,
  onForward,
  onToggleRead,
  onToggleFlag,
  onTogglePin,
  onSync,
}) => {
  const [moveOpen, setMoveOpen] = useState(false);
  const [snoozeOpen, setSnoozeOpen] = useState(false);
  const disabled = !selectedMessage;

  const snoozePreset = (preset: "later" | "tomorrow" | "next_week"): string => {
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

  return (
    <div className="command-ribbon" role="toolbar" aria-label="Mail actions">
      <button className="btn-primary" onClick={onNewMail} title="Compose new email (N)">
        <PenSquare size={15} />
        New mail
      </button>

      <div className="ribbon-sep" />

      <button className="ribbon-btn" disabled={disabled} onClick={onDelete} title="Delete">
        <Trash2 size={15} />
        Delete
      </button>
      <button className="ribbon-btn" disabled={disabled} onClick={onArchive} title="Archive">
        <Archive size={15} />
        Archive
      </button>
      <button className="ribbon-btn" disabled={disabled} onClick={onJunk} title="Move to Junk">
        <ShieldAlert size={15} />
        Report
      </button>

      <div className="ribbon-dropdown-wrap">
        <button
          className="ribbon-btn"
          disabled={disabled}
          onClick={() => setMoveOpen((v) => !v)}
          title="Move to folder"
        >
          <FolderInput size={15} />
          Move to
          <ChevronDown size={13} />
        </button>
        {moveOpen && !disabled && (
          <div className="dropdown-menu" onMouseLeave={() => setMoveOpen(false)}>
            {accountFolders.map((f) => (
              <button
                key={f.id}
                className="dropdown-item"
                onClick={() => {
                  onMoveTo(f.id);
                  setMoveOpen(false);
                }}
              >
                {f.name}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="ribbon-dropdown-wrap">
        <button
          className="ribbon-btn"
          disabled={disabled}
          onClick={() => setSnoozeOpen((v) => !v)}
          title="Snooze message"
          style={selectedMessage?.snoozedUntil ? { color: "var(--brand)" } : undefined}
        >
          <Clock size={15} />
          Snooze
          <ChevronDown size={13} />
        </button>
        {snoozeOpen && !disabled && (
          <div className="dropdown-menu" onMouseLeave={() => setSnoozeOpen(false)}>
            {selectedMessage?.snoozedUntil ? (
              <button
                className="dropdown-item"
                onClick={() => {
                  onSnooze(null);
                  setSnoozeOpen(false);
                }}
              >
                Unsnooze now
              </button>
            ) : (
              <>
                <button
                  className="dropdown-item"
                  onClick={() => {
                    onSnooze(snoozePreset("later"));
                    setSnoozeOpen(false);
                  }}
                >
                  Later today (+3h)
                </button>
                <button
                  className="dropdown-item"
                  onClick={() => {
                    onSnooze(snoozePreset("tomorrow"));
                    setSnoozeOpen(false);
                  }}
                >
                  Tomorrow, 8:00 AM
                </button>
                <button
                  className="dropdown-item"
                  onClick={() => {
                    onSnooze(snoozePreset("next_week"));
                    setSnoozeOpen(false);
                  }}
                >
                  Next week, Mon 8:00 AM
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <div className="ribbon-sep" />

      <button className="ribbon-btn" disabled={disabled} onClick={onReply} title="Reply (R)">
        <Reply size={15} />
        Reply
      </button>
      <button className="ribbon-btn" disabled={disabled} onClick={onReplyAll} title="Reply all">
        <ReplyAll size={15} />
        Reply all
      </button>
      <button className="ribbon-btn" disabled={disabled} onClick={onForward} title="Forward">
        <Forward size={15} />
        Forward
      </button>

      <div className="ribbon-sep" />

      <button
        className="ribbon-btn"
        disabled={disabled}
        onClick={onToggleRead}
        title={selectedMessage?.isRead ? "Mark as unread" : "Mark as read"}
      >
        {selectedMessage?.isRead ? <MailOpen size={15} /> : <MailCheck size={15} />}
        {selectedMessage?.isRead ? "Unread" : "Read"}
      </button>
      <button
        className="ribbon-btn"
        disabled={disabled}
        onClick={onToggleFlag}
        title="Flag / Unflag"
        style={selectedMessage?.isFlagged ? { color: "var(--flag)" } : undefined}
      >
        <Flag size={15} />
        Flag
      </button>
      <button
        className="ribbon-btn"
        disabled={disabled}
        onClick={onTogglePin}
        title="Pin to top"
        style={selectedMessage?.isPinned ? { color: "var(--brand)" } : undefined}
      >
        <Pin size={15} />
        Pin
      </button>

      <div style={{ flex: 1 }} />

      <button className="ribbon-btn" onClick={onSync} disabled={isSyncing} title="Sync mail now">
        <RefreshCw size={15} className={isSyncing ? "spin" : ""} />
        {isSyncing ? "Syncing..." : "Sync"}
      </button>
    </div>
  );
};
