import React, { useEffect, useRef, useState } from "react";
import {
  Archive,
  ArrowDown,
  Check,
  Clock,
  Flag,
  History,
  MailCheck,
  MailOpen,
  Paperclip,
  Pin,
  RefreshCw,
  Trash2,
} from "lucide-react";
import type { Folder, MessageSummary, SwipeAction } from "../types/mail";
import { colorForString, formatShortDate, getInitials } from "../utils/format";

export type InboxTab = "focused" | "other" | "all";

interface MessageListProps {
  folder?: Folder;
  messages: MessageSummary[];
  selectedMessageId: string | null;
  selectedIds?: string[];
  activeTab: InboxTab;
  activeFilter: "all" | "unread" | "flagged" | "attachments";
  searchQuery: string;
  isMobile?: boolean;
  mobileFilterOpen?: boolean;
  isUnified?: boolean;
  conversationView?: boolean;
  accountColors?: Record<string, string>;
  isSyncing?: boolean;
  swipeLeftAction?: SwipeAction | string;
  swipeRightAction?: SwipeAction | string;
  canEmptyFolder?: boolean;
  canLoadOlder?: boolean;
  isLoadingOlder?: boolean;
  onEmptyFolder?: () => void;
  onLoadOlder?: () => void;
  onPullToRefresh?: () => Promise<void> | void;
  onTabChange: (tab: InboxTab) => void;
  onFilterChange: (filter: "all" | "unread" | "flagged" | "attachments") => void;
  onSelectMessage: (msg: MessageSummary) => void;
  onToggleSelectId?: (id: string) => void;
  onDoubleClickMessage?: (msg: MessageSummary) => void;
  onQuickToggleRead: (msg: MessageSummary) => void;
  onQuickToggleFlag: (msg: MessageSummary) => void;
  onQuickTogglePin: (msg: MessageSummary) => void;
  onQuickArchive?: (msg: MessageSummary) => void;
  onQuickDelete: (msg: MessageSummary) => void;
}

const SWIPE_THRESHOLD = 72;
const PULL_THRESHOLD = 58;
const LONG_PRESS_MS = 420;
const MOVE_CANCEL_PX = 10;

export const MessageList: React.FC<MessageListProps> = ({
  folder,
  messages,
  selectedMessageId,
  selectedIds = [],
  activeTab,
  activeFilter,
  searchQuery,
  isMobile = false,
  mobileFilterOpen = false,
  isUnified = false,
  conversationView = true,
  accountColors = {},
  isSyncing = false,
  swipeLeftAction = "delete",
  swipeRightAction = "toggle_read",
  canEmptyFolder = false,
  canLoadOlder = false,
  isLoadingOlder = false,
  onEmptyFolder,
  onLoadOlder,
  onPullToRefresh,
  onTabChange,
  onFilterChange,
  onSelectMessage,
  onToggleSelectId,
  onDoubleClickMessage,
  onQuickToggleRead,
  onQuickToggleFlag,
  onQuickTogglePin,
  onQuickArchive,
  onQuickDelete,
}) => {
  const showFocusedTabs = folder?.role === "inbox" && !searchQuery.trim();
  const isSelectionMode = selectedIds.length > 0;
  const [swipingId, setSwipingId] = useState<string | null>(null);
  const [swipeDx, setSwipeDx] = useState(0);
  const [pullDistance, setPullDistance] = useState(0);

  const scrollRef = useRef<HTMLDivElement>(null);
  const pullStartRef = useRef<{ x: number; y: number; active: boolean } | null>(null);
  const swipeDxRef = useRef(0);

  const touchStartRef = useRef<{
    x: number;
    y: number;
    id: string;
    locked: "h" | "v" | null;
  } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearLongPress();
  }, []);

  // Container-level Pull-to-Refresh gesture (slide finger top-down at top of list)
  const handleListTouchStart = (e: React.TouchEvent) => {
    if (!isMobile || isSelectionMode || isSyncing || !onPullToRefresh) return;
    if (e.touches.length !== 1) return;
    const scroller = scrollRef.current;
    if (!scroller || scroller.scrollTop > 0) {
      pullStartRef.current = null;
      return;
    }
    const t = e.touches[0];
    pullStartRef.current = { x: t.clientX, y: t.clientY, active: false };
  };

  const handleListTouchMove = (e: React.TouchEvent) => {
    const start = pullStartRef.current;
    if (!start || !isMobile || isSelectionMode || isSyncing || e.touches.length !== 1) return;
    const scroller = scrollRef.current;
    if (!scroller || scroller.scrollTop > 0) {
      if (pullDistance > 0) setPullDistance(0);
      pullStartRef.current = null;
      return;
    }
    const t = e.touches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;

    if (!start.active) {
      if (dy > 12 && dy > Math.abs(dx) * 1.25) {
        start.active = true;
        clearLongPress();
      } else if (Math.abs(dx) > 12 || dy < -6) {
        pullStartRef.current = null;
        return;
      } else {
        return;
      }
    }

    if (start.active && dy > 0) {
      const damped = Math.min(92, Math.round(dy * 0.52));
      setPullDistance(damped);
    }
  };

  const handleListTouchEnd = () => {
    const start = pullStartRef.current;
    pullStartRef.current = null;
    if (start?.active && pullDistance >= PULL_THRESHOLD && onPullToRefresh && !isSyncing) {
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        try {
          navigator.vibrate(15);
        } catch {
          // Ignore
        }
      }
      Promise.resolve(onPullToRefresh()).catch(() => {});
    }
    setPullDistance(0);
  };

  const handleTouchStart = (e: React.TouchEvent, msgId: string) => {
    if (!isMobile || e.touches.length !== 1) return;
    clearLongPress();
    longPressTriggeredRef.current = false;
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY, id: msgId, locked: null };

    if (!isSelectionMode && onToggleSelectId) {
      longPressTimerRef.current = window.setTimeout(() => {
        longPressTimerRef.current = null;
        longPressTriggeredRef.current = true;
        pullStartRef.current = null;
        setPullDistance(0);
        if (typeof navigator !== "undefined" && "vibrate" in navigator) {
          try {
            navigator.vibrate(25);
          } catch {
            // Ignore vibration failures
          }
        }
        onToggleSelectId(msgId);
      }, LONG_PRESS_MS);
    }
  };

  const handleTouchMove = (e: React.TouchEvent, msgId: string) => {
    const start = touchStartRef.current;
    if (!isMobile || !start || start.id !== msgId || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;

    if (Math.abs(dx) > MOVE_CANCEL_PX || Math.abs(dy) > MOVE_CANCEL_PX) {
      clearLongPress();
    }

    // Disable horizontal swipe while in bulk-selection mode or pulling to refresh
    if (isSelectionMode || longPressTriggeredRef.current || pullStartRef.current?.active) return;

    if (!start.locked) {
      if (Math.abs(dx) > MOVE_CANCEL_PX && Math.abs(dx) > Math.abs(dy) * 1.2) {
        start.locked = "h";
        setSwipingId(msgId);
      } else if (Math.abs(dy) > MOVE_CANCEL_PX) {
        start.locked = "v";
        return;
      } else {
        return;
      }
    }
    if (start.locked === "h") {
      const clamped = Math.max(-130, Math.min(130, dx));
      swipeDxRef.current = clamped;
      setSwipeDx(clamped);
    }
  };

  const handleTouchEnd = (msg: MessageSummary) => {
    clearLongPress();
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const finalDx = swipeDxRef.current;
    swipeDxRef.current = 0;
    if (!isMobile || !start || start.id !== msg.id) {
      setSwipingId(null);
      setSwipeDx(0);
      return;
    }

    if (!isSelectionMode && !longPressTriggeredRef.current && start.locked === "h") {
      const dispatchSwipe = (action: string) => {
        if (action === "delete") onQuickDelete(msg);
        else if (action === "archive") onQuickArchive?.(msg);
        else if (action === "toggle_read") onQuickToggleRead(msg);
        else if (action === "flag") onQuickToggleFlag(msg);
      };
      if (finalDx <= -SWIPE_THRESHOLD && swipeLeftAction !== "none") {
        dispatchSwipe(swipeLeftAction);
      } else if (finalDx >= SWIPE_THRESHOLD && swipeRightAction !== "none") {
        dispatchSwipe(swipeRightAction);
      }
    }
    setSwipingId(null);
    setSwipeDx(0);
  };

  const renderSwipeVisual = (action: string, msg: MessageSummary) => {
    switch (action) {
      case "archive":
        return {
          bg: "#107C10",
          label: "Archive",
          icon: <Archive size={18} />,
        };
      case "flag":
        return {
          bg: "#CA5010",
          label: msg.isFlagged ? "Unflag" : "Flag",
          icon: <Flag size={18} />,
        };
      case "toggle_read":
        return {
          bg: "var(--brand)",
          label: msg.isRead ? "Unread" : "Read",
          icon: msg.isRead ? <MailOpen size={18} /> : <MailCheck size={18} />,
        };
      case "delete":
      default:
        return {
          bg: "var(--danger)",
          label: "Delete",
          icon: <Trash2 size={18} />,
        };
    }
  };

  const handleTouchCancel = () => {
    clearLongPress();
    touchStartRef.current = null;
    pullStartRef.current = null;
    swipeDxRef.current = 0;
    setPullDistance(0);
    setSwipingId(null);
    setSwipeDx(0);
  };

  const handleRowClick = (msg: MessageSummary) => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    if (isSelectionMode && onToggleSelectId) {
      onToggleSelectId(msg.id);
      return;
    }
    onSelectMessage(msg);
  };

  const showPullBanner = isMobile && (pullDistance > 6 || isSyncing);
  const pullReady = pullDistance >= PULL_THRESHOLD;

  return (
    <section
      className={`message-list-pane ${isMobile ? "mobile-message-list" : ""}`}
      aria-label="Message list"
    >
      {(!isMobile || showFocusedTabs || searchQuery.trim()) && (
        <div className={`list-header ${isMobile ? "mobile-list-header" : ""}`}>
          {showFocusedTabs ? (
            <div className={`focused-tabs ${isMobile ? "mobile-focused-tabs" : ""}`}>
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
              <button
                className={`focused-tab ${activeTab === "all" ? "active" : ""}`}
                onClick={() => onTabChange("all")}
              >
                All
              </button>
            </div>
          ) : (
            <div className="list-folder-title">
              {searchQuery.trim()
                ? `Search: "${searchQuery.trim()}"`
                : folder?.name || "Messages"}
            </div>
          )}

          {!isMobile && (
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
          )}
        </div>
      )}

      {isMobile && (mobileFilterOpen || activeFilter !== "all") && (
        <div className="mobile-filter-strip" role="group" aria-label="Message filters">
          {(
            [
              ["all", "All"],
              ["unread", "Unread"],
              ["flagged", "Flagged"],
              ["attachments", "Attachments"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              className={`mobile-filter-chip ${activeFilter === key ? "active" : ""}`}
              onClick={() => onFilterChange(key)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {showPullBanner && (
        <div
          className={`pull-refresh-bar ${pullReady || isSyncing ? "ready" : ""}`}
          style={{ height: isSyncing ? 42 : Math.max(30, pullDistance) }}
        >
          {isSyncing ? (
            <>
              <RefreshCw size={15} className="spin" />
              <span>Syncing mail...</span>
            </>
          ) : pullReady ? (
            <>
              <RefreshCw size={15} />
              <span>Release to refresh</span>
            </>
          ) : (
            <>
              <ArrowDown size={15} />
              <span>Pull down to refresh</span>
            </>
          )}
        </div>
      )}

      {canEmptyFolder && messages.length > 0 && onEmptyFolder && (
        <div className="empty-folder-banner">
          <span>
            {folder?.role === "junk"
              ? "Messages in Junk Email can be cleared at once."
              : "Items in Deleted Items can be permanently removed."}
          </span>
          <button
            className="btn-secondary"
            style={{ height: 26, fontSize: 12, color: "var(--danger)" }}
            onClick={onEmptyFolder}
          >
            <Trash2 size={12} />
            Empty {folder?.name || "folder"}
          </button>
        </div>
      )}

      <div
        ref={scrollRef}
        className="message-list-scroll"
        onTouchStart={handleListTouchStart}
        onTouchMove={handleListTouchMove}
        onTouchEnd={handleListTouchEnd}
        onTouchCancel={handleListTouchEnd}
      >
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
            const isSelected = !isMobile && msg.id === selectedMessageId;
            const isBulkSelected = selectedIds.includes(msg.id);
            const isSwiping = swipingId === msg.id;
            const dx = isSwiping ? swipeDx : 0;
            const swipeDir =
              dx > 12 && swipeRightAction !== "none"
                ? "right"
                : dx < -12 && swipeLeftAction !== "none"
                ? "left"
                : null;
            const swipeVisual = swipeDir
              ? renderSwipeVisual(
                  swipeDir === "right" ? swipeRightAction : swipeLeftAction,
                  msg
                )
              : null;
            const accColor = accountColors[msg.accountId];

            return (
              <div key={msg.id} className="message-row-swipe-shell">
                {isMobile && swipeDir && swipeVisual && (
                  <div
                    className={`swipe-bg swipe-bg-${swipeDir}`}
                    style={{ background: swipeVisual.bg }}
                  >
                    {swipeDir === "right" ? (
                      <>
                        {swipeVisual.icon}
                        <span>{swipeVisual.label}</span>
                      </>
                    ) : (
                      <>
                        <span>{swipeVisual.label}</span>
                        {swipeVisual.icon}
                      </>
                    )}
                  </div>
                )}

                <div
                  className={`message-row ${!msg.isRead ? "unread" : ""} ${
                    isSelected ? "selected" : ""
                  } ${isBulkSelected ? "bulk-selected" : ""}`}
                  style={
                    isMobile
                      ? {
                          transform: dx ? `translateX(${dx}px)` : undefined,
                          transition: isSwiping ? "none" : "transform 0.18s ease",
                        }
                      : undefined
                  }
                  onTouchStart={(e) => handleTouchStart(e, msg.id)}
                  onTouchMove={(e) => handleTouchMove(e, msg.id)}
                  onTouchEnd={() => handleTouchEnd(msg)}
                  onTouchCancel={handleTouchCancel}
                  onContextMenu={(e) => {
                    if (isMobile) {
                      e.preventDefault();
                    }
                  }}
                  onClick={() => handleRowClick(msg)}
                  onDoubleClick={() => {
                    if (!isSelectionMode) onDoubleClickMessage?.(msg);
                  }}
                  role="button"
                  tabIndex={0}
                  aria-selected={isBulkSelected || isSelected}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      handleRowClick(msg);
                    }
                  }}
                >
                  <div
                    className={`message-avatar ${isBulkSelected ? "avatar-checked" : ""}`}
                    style={
                      isBulkSelected
                        ? undefined
                        : { background: colorForString(msg.fromEmail || msg.fromName) }
                    }
                    onClick={(e) => {
                      if (isMobile && onToggleSelectId) {
                        e.stopPropagation();
                        clearLongPress();
                        longPressTriggeredRef.current = false;
                        onToggleSelectId(msg.id);
                      }
                    }}
                  >
                    {isBulkSelected ? (
                      <Check size={18} strokeWidth={2.8} />
                    ) : (
                      getInitials(msg.fromName || msg.fromEmail)
                    )}
                  </div>

                  <div className="message-row-body">
                    <div className="message-row-top">
                      <span className="message-sender">
                        {isUnified && accColor && (
                          <span
                            className="unified-account-dot"
                            style={{ background: accColor }}
                          />
                        )}
                        {msg.fromName || msg.fromEmail}
                      </span>
                      <span className="message-time">{formatShortDate(msg.dateIso)}</span>
                    </div>

                    <div className="message-subject-line">
                      <span className="message-subject">{msg.subject}</span>
                      <span className="message-meta-icons">
                        {conversationView && (msg.threadCount ?? 1) > 1 && (
                          <span className="thread-count-pill" title={`${msg.threadCount} messages in thread`}>
                            {msg.threadCount}
                          </span>
                        )}
                        {msg.snoozedUntil && (
                          <span className="snooze-pill" title={`Snoozed until ${formatShortDate(msg.snoozedUntil)}`}>
                            <Clock size={10} />
                            {formatShortDate(msg.snoozedUntil)}
                          </span>
                        )}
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

                  {!isMobile && (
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
                      {onQuickArchive && (
                        <button
                          className="quick-icon-btn"
                          title="Archive"
                          onClick={() => onQuickArchive(msg)}
                        >
                          <Archive size={13} />
                        </button>
                      )}
                      <button
                        className="quick-icon-btn"
                        title="Delete"
                        onClick={() => onQuickDelete(msg)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {canLoadOlder && onLoadOlder && !searchQuery.trim() && (
          <div className="load-older-wrap">
            <button
              className="btn-secondary"
              disabled={isLoadingOlder}
              onClick={onLoadOlder}
            >
              <History size={14} className={isLoadingOlder ? "spin" : ""} />
              {isLoadingOlder ? "Loading older emails..." : "Load older emails"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
};
