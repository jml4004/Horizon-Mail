import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PenSquare } from "lucide-react";
import { mailApi } from "./api/client";
import { AddAccountModal } from "./components/AddAccountModal";
import { AppRail } from "./components/AppRail";
import { CalendarView } from "./components/CalendarView";
import { CommandRibbon } from "./components/CommandRibbon";
import { ComposeInitialState, ComposeModal } from "./components/ComposeModal";
import { ContactsView } from "./components/ContactsView";
import { FolderSidebar, UNIFIED_INBOX_ID } from "./components/FolderSidebar";
import { HeaderBar } from "./components/HeaderBar";
import { InboxTab, MessageList } from "./components/MessageList";
import { MobileBottomNav } from "./components/MobileBottomNav";
import { MobileNavDrawer } from "./components/MobileNavDrawer";
import { MobileTopBar } from "./components/MobileTopBar";
import { ReadingPane } from "./components/ReadingPane";
import { SettingsModal } from "./components/SettingsModal";
import { useIsMobile } from "./hooks/useIsMobile";
import type {
  Account,
  ActiveModule,
  AddImapAccountInput,
  AppSettings,
  AttachmentMeta,
  CalendarEvent,
  ComposeEmailInput,
  Contact,
  Folder,
  MessageDetail,
  MessageSummary,
  SaveCalendarEventInput,
  SaveContactInput,
  StartOAuthInput,
} from "./types/mail";
import { formatFullDate } from "./utils/format";
import {
  ensureNotificationPermission,
  initMailNotifications,
  notifyNewMessages,
  sendTestMailNotification,
} from "./utils/notifications";

const DEFAULT_SETTINGS: AppSettings = {
  theme: "light",
  readingPane: "right",
  blockRemoteImages: true,
  signatureHtml: "",
  autoSyncMinutes: 5,
  notificationsEnabled: true,
  microsoftClientId: "",
  microsoftTenantId: "common",
  googleClientId: "",
  googleClientSecret: "",
  oauthRedirectUri: "http://127.0.0.1:42813/oauth/callback",
};

export const App: React.FC = () => {
  const isMobile = useIsMobile();
  const [activeModule, setActiveModule] = useState<ActiveModule>("mail");
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string>("");
  const [activeTab, setActiveTab] = useState<InboxTab>("focused");
  const [activeFilter, setActiveFilter] = useState<
    "all" | "unread" | "flagged" | "attachments"
  >("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [messages, setMessages] = useState<MessageSummary[]>([]);
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<MessageDetail | null>(null);

  // Outlook Mobile navigation & bulk-selection state
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [mobileReadingOpen, setMobileReadingOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);

  const [composeState, setComposeState] = useState<ComposeInitialState | null>(null);
  const [addAccountOpen, setAddAccountOpen] = useState(false);
  const [settingsModal, setSettingsModal] = useState<{
    open: boolean;
    tab: "general" | "oauth" | "accounts";
  }>({ open: false, tab: "general" });

  const [isSyncing, setIsSyncing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3400);
    return () => clearTimeout(t);
  }, [toast]);

  // Apply light/dark theme token attribute
  useEffect(() => {
    document.documentElement.setAttribute(
      "data-theme",
      settings.theme === "dark" ? "dark" : "light"
    );
  }, [settings.theme]);

  const refreshBootstrap = useCallback(async (preserveFolderId?: string) => {
    const [loadedSettings, loadedAccounts, loadedFolders, loadedEvents, loadedContacts] =
      await Promise.all([
        mailApi.getSettings(),
        mailApi.listAccounts(),
        mailApi.listFolders(),
        mailApi.listCalendarEvents(),
        mailApi.listContacts(),
      ]);
    setSettings(loadedSettings);
    setAccounts(loadedAccounts);
    setFolders(loadedFolders);
    setCalendarEvents(loadedEvents);
    setContacts(loadedContacts);

    if (preserveFolderId === UNIFIED_INBOX_ID) {
      setSelectedFolderId(UNIFIED_INBOX_ID);
      return;
    }

    const targetFolder =
      (preserveFolderId && loadedFolders.find((f) => f.id === preserveFolderId)) ||
      (loadedAccounts.length > 1 ? null : loadedFolders.find((f) => f.role === "inbox")) ||
      loadedFolders[0];
    if (loadedAccounts.length > 1 && !preserveFolderId) {
      setSelectedFolderId(UNIFIED_INBOX_ID);
    } else if (targetFolder) {
      setSelectedFolderId(targetFolder.id);
    }
  }, []);

  useEffect(() => {
    refreshBootstrap().catch((err) => {
      showToast(`Startup error: ${String(err)}`);
    });
  }, [refreshBootstrap, showToast]);

  const isUnifiedInbox = selectedFolderId === UNIFIED_INBOX_ID;

  const inboxUnreadCount = useMemo(
    () =>
      folders
        .filter((f) => f.role === "inbox")
        .reduce((acc, f) => acc + f.unreadCount, 0),
    [folders]
  );

  const currentFolder = useMemo<Folder | undefined>(() => {
    if (isUnifiedInbox) {
      const inboxTotal = folders
        .filter((f) => f.role === "inbox")
        .reduce((acc, f) => acc + f.totalCount, 0);
      return {
        id: UNIFIED_INBOX_ID,
        accountId: "unified",
        name: "All Inboxes",
        remoteName: "INBOX",
        role: "inbox",
        unreadCount: inboxUnreadCount,
        totalCount: inboxTotal,
        sortOrder: 0,
      };
    }
    return folders.find((f) => f.id === selectedFolderId);
  }, [folders, selectedFolderId, isUnifiedInbox, inboxUnreadCount]);

  const accountColors = useMemo(() => {
    const map: Record<string, string> = {};
    for (const a of accounts) {
      map[a.id] = a.color || "#0F6CBD";
    }
    return map;
  }, [accounts]);

  const currentAccount = useMemo(
    () =>
      accounts.find((a) => a.id === currentFolder?.accountId) || accounts[0],
    [accounts, currentFolder]
  );

  const currentAccountFolders = useMemo(
    () =>
      currentAccount
        ? folders.filter((f) => f.accountId === currentAccount.id)
        : [],
    [folders, currentAccount]
  );

  const refreshMessages = useCallback(async () => {
    if (!selectedFolderId && !searchQuery.trim()) return;
    const isInbox = currentFolder?.role === "inbox" && !searchQuery.trim();
    const list = await mailApi.listMessages({
      folderId: selectedFolderId,
      tab: isInbox ? activeTab : "all",
      filter: activeFilter,
      query: searchQuery,
    });
    setMessages(list);
    setSelectedMessageId((prev) => {
      if (prev && list.some((m) => m.id === prev)) return prev;
      return list[0]?.id || null;
    });
  }, [selectedFolderId, currentFolder?.role, activeTab, activeFilter, searchQuery]);

  useEffect(() => {
    refreshMessages().catch((err) => showToast(`Load messages error: ${String(err)}`));
  }, [refreshMessages, showToast]);

  // Clear bulk selection when switching folder, tab, filter, or module
  useEffect(() => {
    setSelectedIds([]);
  }, [selectedFolderId, activeTab, activeFilter, activeModule]);

  const refreshFoldersOnly = useCallback(async () => {
    const loadedFolders = await mailApi.listFolders();
    setFolders(loadedFolders);
  }, []);

  useEffect(() => {
    if (!selectedMessageId) {
      setSelectedDetail(null);
      return;
    }
    let cancelled = false;
    mailApi
      .getMessageDetail(selectedMessageId)
      .then((detail) => {
        if (!cancelled) {
          setSelectedDetail(detail);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          showToast(`Failed loading message: ${String(err)}`);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedMessageId, showToast]);

  const handleSelectMessage = useCallback(
    async (msg: MessageSummary) => {
      setSelectedMessageId(msg.id);
      if (isMobile) {
        setMobileReadingOpen(true);
      }
      if (!msg.isRead) {
        await mailApi.updateMessageFlags(msg.id, { isRead: true });
        setMessages((prev) =>
          prev.map((m) => (m.id === msg.id ? { ...m, isRead: true } : m))
        );
        await refreshFoldersOnly();
      }
    },
    [isMobile, refreshFoldersOnly]
  );

  const selectedSummary = useMemo(
    () => messages.find((m) => m.id === selectedMessageId) || null,
    [messages, selectedMessageId]
  );

  const openComposeNew = useCallback(
    (prefill?: ComposeInitialState) => {
      setComposeState({
        accountId: currentAccount?.id || accounts[0]?.id,
        ...prefill,
      });
    },
    [currentAccount?.id, accounts]
  );

  const buildQuotedBody = (detail: MessageDetail) => {
    const s = detail.summary;
    return `<p><br/></p>${settings.signatureHtml || ""}<hr style="border:none;border-top:1px solid #d1d1d1;margin:16px 0;"/><div style="font-size:12.5px;color:#605E5C;"><strong>From:</strong> ${s.fromName} &lt;${s.fromEmail}&gt;<br/><strong>Sent:</strong> ${formatFullDate(s.dateIso)}<br/><strong>Subject:</strong> ${s.subject}</div><blockquote style="border-left:3px solid #d1d1d1;margin:10px 0;padding-left:12px;">${detail.bodyHtml || detail.bodyText}</blockquote>`;
  };

  const handleReply = useCallback(
    (detail: MessageDetail | null) => {
      if (!detail) return;
      const subj = detail.summary.subject.toLowerCase().startsWith("re:")
        ? detail.summary.subject
        : `Re: ${detail.summary.subject}`;
      openComposeNew({
        accountId: detail.summary.accountId,
        to: detail.summary.fromEmail,
        subject: subj,
        inReplyTo: detail.summary.messageId || null,
        bodyHtml: buildQuotedBody(detail),
      });
    },
    [openComposeNew, settings.signatureHtml]
  );

  const handleReplyAll = useCallback(
    (detail: MessageDetail | null) => {
      if (!detail) return;
      const myEmail = currentAccount?.email.toLowerCase();
      const allCc = [...detail.summary.to, ...detail.cc]
        .map((a) => a.email)
        .filter((e) => e.toLowerCase() !== myEmail && e.toLowerCase() !== detail.summary.fromEmail.toLowerCase());
      const subj = detail.summary.subject.toLowerCase().startsWith("re:")
        ? detail.summary.subject
        : `Re: ${detail.summary.subject}`;
      openComposeNew({
        accountId: detail.summary.accountId,
        to: detail.summary.fromEmail,
        cc: allCc.join(", "),
        subject: subj,
        inReplyTo: detail.summary.messageId || null,
        bodyHtml: buildQuotedBody(detail),
      });
    },
    [currentAccount?.email, openComposeNew, settings.signatureHtml]
  );

  const handleForward = useCallback(
    (detail: MessageDetail | null) => {
      if (!detail) return;
      const subj = detail.summary.subject.toLowerCase().startsWith("fwd:")
        ? detail.summary.subject
        : `Fwd: ${detail.summary.subject}`;
      openComposeNew({
        accountId: detail.summary.accountId,
        to: "",
        subject: subj,
        bodyHtml: buildQuotedBody(detail),
      });
    },
    [openComposeNew, settings.signatureHtml]
  );

  const handleEditDraft = useCallback(
    async (detail: MessageDetail) => {
      try {
        const attachments =
          detail.attachments.length > 0
            ? await mailApi.getMessageAttachments(detail.summary.id)
            : [];
        openComposeNew({
          accountId: detail.summary.accountId,
          draftId: detail.summary.id,
          to: detail.summary.to.map((r) => r.email).join(", "),
          cc: detail.cc.map((r) => r.email).join(", "),
          bcc: detail.bcc.map((r) => r.email).join(", "),
          subject:
            detail.summary.subject === "(No subject)" ? "" : detail.summary.subject,
          bodyHtml: detail.bodyHtml,
          attachments,
        });
      } catch (err) {
        showToast(`Could not open draft: ${String(err)}`);
      }
    },
    [openComposeNew, showToast]
  );

  const handleToggleFocused = useCallback(
    async (detail: MessageDetail) => {
      const next = !detail.summary.isFocused;
      await mailApi.updateMessageFlags(detail.summary.id, { isFocused: next });
      await refreshMessages();
      showToast(next ? "Moved to Focused." : "Moved to Other.");
    },
    [refreshMessages, showToast]
  );

  const handleDeleteMessage = useCallback(
    async (msgId: string) => {
      const permanent = await mailApi.deleteMessage(msgId);
      await Promise.all([refreshMessages(), refreshFoldersOnly()]);
      showToast(
        permanent ? "Message permanently deleted." : "Message moved to Deleted Items."
      );
    },
    [refreshMessages, refreshFoldersOnly, showToast]
  );

  const handleToggleSelectId = useCallback((id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }, []);

  const handleToggleSelectAll = useCallback(() => {
    setSelectedIds((prev) => {
      const visibleIds = messages.map((m) => m.id);
      if (visibleIds.length > 0 && visibleIds.every((id) => prev.includes(id))) {
        return [];
      }
      return visibleIds;
    });
  }, [messages]);

  const handleBulkDelete = useCallback(async () => {
    if (selectedIds.length === 0) return;
    const ids = [...selectedIds];
    setSelectedIds([]);
    let permanentCount = 0;
    for (const id of ids) {
      const perm = await mailApi.deleteMessage(id);
      if (perm) permanentCount += 1;
    }
    await Promise.all([refreshMessages(), refreshFoldersOnly()]);
    showToast(
      permanentCount === ids.length
        ? `Permanently deleted ${ids.length} ${ids.length === 1 ? "message" : "messages"}.`
        : `Moved ${ids.length} ${ids.length === 1 ? "message" : "messages"} to Deleted Items.`
    );
  }, [selectedIds, refreshMessages, refreshFoldersOnly, showToast]);

  const handleBulkArchive = useCallback(async () => {
    if (selectedIds.length === 0) return;
    const ids = [...selectedIds];
    setSelectedIds([]);
    let archived = 0;
    for (const id of ids) {
      const msg = messages.find((m) => m.id === id);
      if (!msg) continue;
      const target = folders.find(
        (f) => f.accountId === msg.accountId && f.role === "archive"
      );
      if (!target) continue;
      await mailApi.moveMessage(id, target.id);
      archived += 1;
    }
    await Promise.all([refreshMessages(), refreshFoldersOnly()]);
    if (archived > 0) {
      showToast(`Archived ${archived} ${archived === 1 ? "message" : "messages"}.`);
    }
  }, [selectedIds, messages, folders, refreshMessages, refreshFoldersOnly, showToast]);

  const handleBulkToggleRead = useCallback(async () => {
    if (selectedIds.length === 0) return;
    const selectedMsgs = messages.filter((m) => selectedIds.includes(m.id));
    const markRead = selectedMsgs.some((m) => !m.isRead);
    const ids = [...selectedIds];
    setSelectedIds([]);
    for (const id of ids) {
      await mailApi.updateMessageFlags(id, { isRead: markRead });
    }
    await Promise.all([refreshMessages(), refreshFoldersOnly()]);
    showToast(
      `Marked ${ids.length} ${ids.length === 1 ? "message" : "messages"} as ${
        markRead ? "read" : "unread"
      }.`
    );
  }, [selectedIds, messages, refreshMessages, refreshFoldersOnly, showToast]);

  const handleBulkFlag = useCallback(async () => {
    if (selectedIds.length === 0) return;
    const selectedMsgs = messages.filter((m) => selectedIds.includes(m.id));
    const nextFlag = selectedMsgs.some((m) => !m.isFlagged);
    const ids = [...selectedIds];
    setSelectedIds([]);
    for (const id of ids) {
      await mailApi.updateMessageFlags(id, { isFlagged: nextFlag });
    }
    await refreshMessages();
    showToast(
      `${nextFlag ? "Flagged" : "Unflagged"} ${ids.length} ${
        ids.length === 1 ? "message" : "messages"
      }.`
    );
  }, [selectedIds, messages, refreshMessages, showToast]);

  const handleOpenExternalLink = useCallback(
    async (url: string) => {
      try {
        await mailApi.openExternalUrl(url);
      } catch (err) {
        showToast(`Could not open link: ${String(err)}`);
      }
    },
    [showToast]
  );

  const handleMoveToRole = useCallback(
    async (msg: MessageSummary, role: string, label: string) => {
      const target = folders.find(
        (f) => f.accountId === msg.accountId && f.role === role
      );
      if (!target) return;
      await mailApi.moveMessage(msg.id, target.id);
      await Promise.all([refreshMessages(), refreshFoldersOnly()]);
      showToast(`Moved to ${label}.`);
    },
    [folders, refreshMessages, refreshFoldersOnly, showToast]
  );

  const handleToggleFlag = useCallback(
    async (msg: MessageSummary) => {
      const next = !msg.isFlagged;
      await mailApi.updateMessageFlags(msg.id, { isFlagged: next });
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, isFlagged: next } : m))
      );
      setSelectedDetail((prev) =>
        prev && prev.summary.id === msg.id
          ? { ...prev, summary: { ...prev.summary, isFlagged: next } }
          : prev
      );
    },
    []
  );

  const handleTogglePin = useCallback(
    async (msg: MessageSummary) => {
      const next = !msg.isPinned;
      await mailApi.updateMessageFlags(msg.id, { isPinned: next });
      await refreshMessages();
      setSelectedDetail((prev) =>
        prev && prev.summary.id === msg.id
          ? { ...prev, summary: { ...prev.summary, isPinned: next } }
          : prev
      );
    },
    [refreshMessages]
  );

  const handleToggleRead = useCallback(
    async (msg: MessageSummary) => {
      const next = !msg.isRead;
      await mailApi.updateMessageFlags(msg.id, { isRead: next });
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, isRead: next } : m))
      );
      await refreshFoldersOnly();
    },
    [refreshFoldersOnly]
  );

  const handleSyncAll = useCallback(async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      let summaryMsg = "Synced.";
      const arrived: MessageSummary[] = [];
      for (const acc of accounts) {
        const res = await mailApi.syncAccount(acc.id);
        summaryMsg = res.statusMessage;
        if (res.newInboxMessages && res.newInboxMessages.length > 0) {
          arrived.push(...res.newInboxMessages);
        }
      }
      await Promise.all([refreshMessages(), refreshFoldersOnly()]);
      if (settings.notificationsEnabled && arrived.length > 0) {
        await notifyNewMessages(arrived);
      }
      showToast(summaryMsg);
    } catch (err) {
      showToast(`Sync error: ${String(err)}`);
    } finally {
      setIsSyncing(false);
    }
  }, [
    accounts,
    isSyncing,
    refreshFoldersOnly,
    refreshMessages,
    settings.notificationsEnabled,
    showToast,
  ]);

  // Background periodic auto-sync for live IMAP/OAuth2 accounts
  useEffect(() => {
    const mins = settings.autoSyncMinutes;
    const liveAccounts = accounts.filter((a) => a.authType !== "demo");
    if (!mins || mins <= 0 || liveAccounts.length === 0) return;

    const intervalId = window.setInterval(async () => {
      try {
        let totalNew = 0;
        const arrived: MessageSummary[] = [];
        for (const acc of liveAccounts) {
          const res = await mailApi.syncAccount(acc.id);
          totalNew += res.newMessages;
          if (res.newInboxMessages && res.newInboxMessages.length > 0) {
            arrived.push(...res.newInboxMessages);
          }
        }
        if (totalNew > 0) {
          await Promise.all([refreshMessages(), refreshFoldersOnly()]);
          if (settings.notificationsEnabled && arrived.length > 0) {
            await notifyNewMessages(arrived);
          }
          showToast(
            `${totalNew} new ${totalNew === 1 ? "message" : "messages"} received.`
          );
        }
      } catch {
        // Silent in background; manual sync surfaces full error details
      }
    }, mins * 60_000);

    return () => window.clearInterval(intervalId);
  }, [
    accounts,
    settings.autoSyncMinutes,
    settings.notificationsEnabled,
    refreshFoldersOnly,
    refreshMessages,
    showToast,
  ]);

  // Native OS / Android notifications setup + Mark-as-read / Delete action handlers
  const refreshMessagesRef = useRef(refreshMessages);
  const refreshFoldersRef = useRef(refreshFoldersOnly);
  const isMobileRef = useRef(isMobile);
  refreshMessagesRef.current = refreshMessages;
  refreshFoldersRef.current = refreshFoldersOnly;
  isMobileRef.current = isMobile;

  useEffect(() => {
    let cleanup: (() => void) | null = null;
    initMailNotifications({
      onMarkRead: async (messageId) => {
        await mailApi.updateMessageFlags(messageId, { isRead: true });
        await Promise.all([
          refreshMessagesRef.current(),
          refreshFoldersRef.current(),
        ]);
        showToast("Marked as read.");
      },
      onDelete: async (messageId) => {
        const permanent = await mailApi.deleteMessage(messageId);
        await Promise.all([
          refreshMessagesRef.current(),
          refreshFoldersRef.current(),
        ]);
        showToast(
          permanent ? "Message permanently deleted." : "Message moved to Deleted Items."
        );
      },
      onOpen: (messageId, folderId) => {
        setActiveModule("mail");
        if (folderId) {
          setSelectedFolderId(folderId);
        }
        setSelectedMessageId(messageId);
        if (isMobileRef.current) {
          setMobileReadingOpen(true);
        }
      },
    })
      .then((unlisten) => {
        cleanup = unlisten;
      })
      .catch(() => {});

    return () => {
      cleanup?.();
    };
  }, [showToast]);

  // Request OS notification permission once notifications are enabled
  useEffect(() => {
    if (settings.notificationsEnabled) {
      ensureNotificationPermission().catch(() => {});
    }
  }, [settings.notificationsEnabled]);

  // Refresh local DB state when app returns to foreground (picks up Android background sync & notification actions)
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        Promise.all([
          refreshMessagesRef.current(),
          refreshFoldersRef.current(),
        ]).catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const handleDownloadAttachment = useCallback(
    async (att: AttachmentMeta) => {
      try {
        const [filename, mimeType, b64] = await mailApi.getAttachmentData(att.id);
        const binary = atob(b64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: mimeType || "application/octet-stream" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        showToast(`Downloaded ${filename}`);
      } catch (err) {
        showToast(`Download failed: ${String(err)}`);
      }
    },
    [showToast]
  );

  // Global Outlook-style keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if (e.key === "Escape") {
        setComposeState(null);
        setAddAccountOpen(false);
        setSettingsModal((prev) => ({ ...prev, open: false }));
        return;
      }
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (isTyping || composeState || addAccountOpen || settingsModal.open) return;

      if (e.key.toLowerCase() === "n" && activeModule === "mail") {
        e.preventDefault();
        openComposeNew();
      } else if (e.key.toLowerCase() === "r" && activeModule === "mail" && selectedDetail) {
        e.preventDefault();
        handleReply(selectedDetail);
      } else if (e.key === "Delete" && activeModule === "mail" && selectedSummary) {
        e.preventDefault();
        handleDeleteMessage(selectedSummary.id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeModule,
    addAccountOpen,
    composeState,
    handleDeleteMessage,
    handleReply,
    openComposeNew,
    selectedDetail,
    selectedSummary,
    settingsModal.open,
  ]);

  const handleToggleTheme = async () => {
    const next: AppSettings = {
      ...settings,
      theme: settings.theme === "dark" ? "light" : "dark",
    };
    setSettings(next);
    await mailApi.saveSettings(next);
  };

  const handleSendEmail = async (input: ComposeEmailInput) => {
    await mailApi.sendEmail(input);
    await Promise.all([refreshMessages(), refreshFoldersOnly()]);
    showToast("Email sent.");
  };

  const handleSaveDraft = async (input: ComposeEmailInput) => {
    await mailApi.saveDraft(input);
    await Promise.all([refreshMessages(), refreshFoldersOnly()]);
    showToast("Saved to Drafts.");
  };

  const handleStartOAuth = async (input: StartOAuthInput) => {
    const acc = await mailApi.startOAuthSignin(input);
    await refreshBootstrap();
    showToast(`Connected ${acc.email} via OAuth 2.0!`);
  };

  const handleAddImap = async (input: AddImapAccountInput) => {
    const acc = await mailApi.addImapAccount(input);
    await refreshBootstrap();
    showToast(`Connected ${acc.email} via IMAP/SMTP!`);
  };

  const handleDeleteAccount = async (accountId: string) => {
    await mailApi.deleteAccount(accountId);
    await refreshBootstrap();
    showToast("Account removed.");
  };

  const handleSaveCalendarEvent = async (input: SaveCalendarEventInput) => {
    await mailApi.saveCalendarEvent(input);
    const updated = await mailApi.listCalendarEvents();
    setCalendarEvents(updated);
    showToast("Calendar event saved.");
  };

  const handleDeleteCalendarEvent = async (id: string) => {
    await mailApi.deleteCalendarEvent(id);
    const updated = await mailApi.listCalendarEvents();
    setCalendarEvents(updated);
    showToast("Calendar event deleted.");
  };

  const handleSaveContact = async (input: SaveContactInput) => {
    await mailApi.saveContact(input);
    const updated = await mailApi.listContacts();
    setContacts(updated);
    showToast("Contact saved.");
  };

  const handleDeleteContact = async (id: string) => {
    await mailApi.deleteContact(id);
    const updated = await mailApi.listContacts();
    setContacts(updated);
    showToast("Contact deleted.");
  };

  const showMobileReading = isMobile && activeModule === "mail" && mobileReadingOpen && Boolean(selectedDetail);
  const allVisibleSelected =
    messages.length > 0 && messages.every((m) => selectedIds.includes(m.id));
  const anySelectedUnread = messages.some(
    (m) => selectedIds.includes(m.id) && !m.isRead
  );

  return (
    <div className={`app-shell ${isMobile ? "mobile-shell" : ""}`}>
      {isMobile ? (
        !showMobileReading && (
          <MobileTopBar
            activeModule={activeModule}
            activeAccount={currentAccount}
            currentFolder={currentFolder}
            isSyncing={isSyncing}
            searchOpen={mobileSearchOpen}
            searchQuery={searchQuery}
            filterOpen={mobileFilterOpen}
            hasActiveFilter={activeFilter !== "all"}
            selectedCount={selectedIds.length}
            allSelected={allVisibleSelected}
            anySelectedUnread={anySelectedUnread}
            searchInputRef={searchInputRef}
            onOpenDrawer={() => setMobileDrawerOpen(true)}
            onSync={handleSyncAll}
            onToggleFilter={() => setMobileFilterOpen((v) => !v)}
            onOpenSearch={() => {
              setActiveModule("mail");
              setSelectedIds([]);
              setMobileSearchOpen(true);
            }}
            onCloseSearch={() => {
              setMobileSearchOpen(false);
              setSearchQuery("");
            }}
            onSearchChange={setSearchQuery}
            onClearSelection={() => setSelectedIds([])}
            onToggleSelectAll={handleToggleSelectAll}
            onBulkArchive={handleBulkArchive}
            onBulkDelete={handleBulkDelete}
            onBulkToggleRead={handleBulkToggleRead}
            onBulkFlag={handleBulkFlag}
          />
        )
      ) : (
        <HeaderBar
          searchQuery={searchQuery}
          onSearchChange={(q) => {
            setSearchQuery(q);
            if (q.trim() && activeModule !== "mail") {
              setActiveModule("mail");
            }
          }}
          searchInputRef={searchInputRef}
          theme={settings.theme}
          onToggleTheme={handleToggleTheme}
          onOpenSettings={() => setSettingsModal({ open: true, tab: "general" })}
          activeAccount={currentAccount}
        />
      )}

      <div className="app-body">
        {!isMobile && (
          <AppRail
            activeModule={activeModule}
            onSelectModule={setActiveModule}
            onOpenSettings={() => setSettingsModal({ open: true, tab: "general" })}
          />
        )}

        <div className="workspace-column">
          {activeModule === "mail" && (
            <>
              {!isMobile && (
                <CommandRibbon
                  selectedMessage={selectedSummary}
                  accountFolders={currentAccountFolders}
                  isSyncing={isSyncing}
                  onNewMail={() => openComposeNew()}
                  onDelete={() =>
                    selectedSummary && handleDeleteMessage(selectedSummary.id)
                  }
                  onArchive={() =>
                    selectedSummary &&
                    handleMoveToRole(selectedSummary, "archive", "Archive")
                  }
                  onJunk={() =>
                    selectedSummary &&
                    handleMoveToRole(selectedSummary, "junk", "Junk Email")
                  }
                  onMoveTo={async (targetFolderId) => {
                    if (!selectedSummary) return;
                    await mailApi.moveMessage(selectedSummary.id, targetFolderId);
                    await Promise.all([refreshMessages(), refreshFoldersOnly()]);
                    showToast("Message moved.");
                  }}
                  onReply={() => handleReply(selectedDetail)}
                  onReplyAll={() => handleReplyAll(selectedDetail)}
                  onForward={() => handleForward(selectedDetail)}
                  onToggleRead={() =>
                    selectedSummary && handleToggleRead(selectedSummary)
                  }
                  onToggleFlag={() =>
                    selectedSummary && handleToggleFlag(selectedSummary)
                  }
                  onTogglePin={() =>
                    selectedSummary && handleTogglePin(selectedSummary)
                  }
                  onSync={handleSyncAll}
                />
              )}

              <main
                className={`mail-layout ${
                  settings.readingPane === "bottom" ? "reading-bottom" : ""
                } ${isMobile ? "mobile-mail-layout" : ""}`}
              >
                {!isMobile && (
                  <FolderSidebar
                    accounts={accounts}
                    folders={folders}
                    selectedFolderId={selectedFolderId}
                    onSelectFolder={(folder) => {
                      setSelectedFolderId(folder.id);
                      setSearchQuery("");
                    }}
                    onSelectUnifiedInbox={() => {
                      setSelectedFolderId(UNIFIED_INBOX_ID);
                      setSearchQuery("");
                    }}
                    onOpenAddAccount={() => setAddAccountOpen(true)}
                  />
                )}

                <div className="mail-content-split">
                  {(!isMobile || !showMobileReading) && (
                    <MessageList
                      folder={currentFolder}
                      messages={messages}
                      selectedMessageId={selectedMessageId}
                      selectedIds={selectedIds}
                      activeTab={activeTab}
                      activeFilter={activeFilter}
                      searchQuery={searchQuery}
                      isMobile={isMobile}
                      mobileFilterOpen={mobileFilterOpen}
                      isUnified={isUnifiedInbox}
                      accountColors={accountColors}
                      isSyncing={isSyncing}
                      onPullToRefresh={handleSyncAll}
                      onTabChange={setActiveTab}
                      onFilterChange={setActiveFilter}
                      onSelectMessage={handleSelectMessage}
                      onToggleSelectId={handleToggleSelectId}
                      onDoubleClickMessage={async (m) => {
                        const folder = folders.find((f) => f.id === m.folderId);
                        if (folder?.role === "drafts" || m.categories.includes("Draft")) {
                          const detail = await mailApi.getMessageDetail(m.id);
                          await handleEditDraft(detail);
                        }
                      }}
                      onQuickToggleRead={handleToggleRead}
                      onQuickToggleFlag={handleToggleFlag}
                      onQuickTogglePin={handleTogglePin}
                      onQuickDelete={(m) => handleDeleteMessage(m.id)}
                    />
                  )}

                  {(!isMobile || showMobileReading) && (
                    <ReadingPane
                      message={selectedDetail}
                      theme={settings.theme}
                      isMobile={isMobile}
                      isDraft={
                        Boolean(
                          selectedDetail &&
                            (folders.find((f) => f.id === selectedDetail.summary.folderId)
                              ?.role === "drafts" ||
                              selectedDetail.summary.categories.includes("Draft"))
                        )
                      }
                      isInbox={
                        Boolean(
                          selectedDetail &&
                            folders.find((f) => f.id === selectedDetail.summary.folderId)
                              ?.role === "inbox"
                        )
                      }
                      blockRemoteImages={settings.blockRemoteImages}
                      onBack={() => setMobileReadingOpen(false)}
                      onReply={handleReply}
                      onReplyAll={handleReplyAll}
                      onForward={handleForward}
                      onEditDraft={handleEditDraft}
                      onToggleFocused={handleToggleFocused}
                      onArchive={async (d) => {
                        await handleMoveToRole(d.summary, "archive", "Archive");
                        if (isMobile) setMobileReadingOpen(false);
                      }}
                      onToggleRead={async (d) => {
                        await handleToggleRead(d.summary);
                        if (isMobile) setMobileReadingOpen(false);
                      }}
                      onDelete={async (d) => {
                        await handleDeleteMessage(d.summary.id);
                        if (isMobile) setMobileReadingOpen(false);
                      }}
                      onToggleFlag={(d) => handleToggleFlag(d.summary)}
                      onTogglePin={(d) => handleTogglePin(d.summary)}
                      onDownloadAttachment={handleDownloadAttachment}
                      onOpenLink={handleOpenExternalLink}
                      onComposeTo={(email, subject) => {
                        openComposeNew({ to: email, subject });
                      }}
                    />
                  )}
                </div>
              </main>
            </>
          )}

          {activeModule === "calendar" && (
            <CalendarView
              accounts={accounts}
              events={calendarEvents}
              onSaveEvent={handleSaveCalendarEvent}
              onDeleteEvent={handleDeleteCalendarEvent}
            />
          )}

          {activeModule === "contacts" && (
            <ContactsView
              contacts={contacts}
              isMobile={isMobile}
              onSaveContact={handleSaveContact}
              onDeleteContact={handleDeleteContact}
              onComposeTo={(email) => {
                setActiveModule("mail");
                openComposeNew({ to: email });
              }}
            />
          )}
        </div>
      </div>

      {/* Outlook Mobile Floating New Mail Button */}
      {isMobile && activeModule === "mail" && !showMobileReading && selectedIds.length === 0 && (
        <button
          className="mobile-fab"
          onClick={() => openComposeNew()}
          aria-label="New mail"
        >
          <PenSquare size={20} />
          <span>New mail</span>
        </button>
      )}

      {/* Outlook Mobile Bottom Tab Navigation */}
      {isMobile && !showMobileReading && (
        <MobileBottomNav
          activeModule={activeModule}
          searchActive={mobileSearchOpen}
          inboxUnreadCount={inboxUnreadCount}
          onSelectModule={(m) => {
            setActiveModule(m);
            setMobileSearchOpen(false);
            setMobileReadingOpen(false);
          }}
          onOpenSearch={() => {
            setActiveModule("mail");
            setMobileReadingOpen(false);
            setMobileSearchOpen(true);
          }}
        />
      )}

      {/* Outlook Mobile Slide-over Account & Folder Drawer */}
      {isMobile && (
        <MobileNavDrawer
          open={mobileDrawerOpen}
          accounts={accounts}
          folders={folders}
          activeAccount={currentAccount}
          selectedFolderId={selectedFolderId}
          theme={settings.theme}
          onClose={() => setMobileDrawerOpen(false)}
          onSelectUnifiedInbox={() => {
            setSelectedFolderId(UNIFIED_INBOX_ID);
            setSearchQuery("");
            setActiveModule("mail");
            setMobileReadingOpen(false);
          }}
          onSelectAccount={(acc) => {
            const accInbox =
              folders.find((f) => f.accountId === acc.id && f.role === "inbox") ||
              folders.find((f) => f.accountId === acc.id);
            if (accInbox) {
              setSelectedFolderId(accInbox.id);
              setSearchQuery("");
              setMobileReadingOpen(false);
            }
          }}
          onSelectFolder={(folder) => {
            setSelectedFolderId(folder.id);
            setSearchQuery("");
            setActiveModule("mail");
            setMobileReadingOpen(false);
          }}
          onOpenAddAccount={() => setAddAccountOpen(true)}
          onOpenSettings={() => setSettingsModal({ open: true, tab: "general" })}
          onToggleTheme={handleToggleTheme}
        />
      )}

      {composeState && (
        <ComposeModal
          accounts={accounts}
          contacts={contacts}
          initial={composeState}
          signatureHtml={settings.signatureHtml}
          onClose={() => setComposeState(null)}
          onSend={handleSendEmail}
          onSaveDraft={handleSaveDraft}
        />
      )}

      {addAccountOpen && (
        <AddAccountModal
          settings={settings}
          onClose={() => setAddAccountOpen(false)}
          onOpenOAuthSettings={() => {
            setAddAccountOpen(false);
            setSettingsModal({ open: true, tab: "oauth" });
          }}
          onStartOAuth={handleStartOAuth}
          onAddImap={handleAddImap}
        />
      )}

      {settingsModal.open && (
        <SettingsModal
          settings={settings}
          accounts={accounts}
          initialTab={settingsModal.tab}
          onClose={() => setSettingsModal((prev) => ({ ...prev, open: false }))}
          onSaveSettings={async (next) => {
            const saved = await mailApi.saveSettings(next);
            setSettings(saved);
            if (saved.notificationsEnabled) {
              await ensureNotificationPermission();
            }
            showToast("Settings saved.");
          }}
          onDeleteAccount={handleDeleteAccount}
          onOpenAddAccount={() => setAddAccountOpen(true)}
          onSendTestNotification={async () => {
            const sample = messages.find((m) => !m.isRead) || messages[0];
            const ok = await sendTestMailNotification(sample);
            showToast(
              ok
                ? "Test notification sent!"
                : "Notifications permission denied or unavailable."
            );
          }}
        />
      )}

      {toast && <div className="toast-bar">{toast}</div>}
    </div>
  );
};

export default App;
