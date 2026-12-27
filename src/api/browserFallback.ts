import type {
  Account,
  AddImapAccountInput,
  AppSettings,
  AttachmentPayload,
  CalendarEvent,
  ComposeEmailInput,
  Contact,
  Folder,
  MessageDetail,
  MessageFilter,
  MessageSummary,
  SaveCalendarEventInput,
  SaveContactInput,
  StartOAuthInput,
  SyncResult,
  UpdateCheckResult,
} from "../types/mail";

const now = Date.now();
const isoAgo = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
const todayStr = new Date().toISOString().slice(0, 10);

let settingsStore: AppSettings = {
  theme: "light",
  readingPane: "right",
  blockRemoteImages: true,
  signatureHtml:
    '<p style="color:#605E5C;font-size:13px;">Best regards,<br/><strong>Alex Rivera</strong><br/>Sent from Horizon Mail</p>',
  autoSyncMinutes: 5,
  notificationsEnabled: true,
  conversationView: true,
  swipeLeftAction: "delete",
  swipeRightAction: "toggle_read",
  biometricLockEnabled: false,
  deleteBehavior: "trash",
  microsoftClientId: "",
  microsoftTenantId: "common",
  googleClientId: "",
  googleClientSecret: "",
  oauthRedirectUri: "http://127.0.0.1:42813/oauth/callback",
};

let accountsStore: Account[] = [
  {
    id: "demo-outlook-account",
    provider: "demo",
    displayName: "Alex Rivera (Demo)",
    email: "alex.rivera@horizon-demo.com",
    imapHost: "demo.local",
    imapPort: 993,
    imapSecurity: "tls",
    smtpHost: "demo.local",
    smtpPort: 587,
    smtpSecurity: "starttls",
    authType: "demo",
    color: "#0F6CBD",
    isDefault: true,
    lastSyncedAt: new Date().toISOString(),
    signatureHtml: "",
  },
];

const folderDefs = [
  { id: "f-inbox", name: "Inbox", remoteName: "INBOX", role: "inbox", sortOrder: 1 },
  { id: "f-drafts", name: "Drafts", remoteName: "Drafts", role: "drafts", sortOrder: 2 },
  { id: "f-sent", name: "Sent Items", remoteName: "Sent", role: "sent", sortOrder: 3 },
  { id: "f-archive", name: "Archive", remoteName: "Archive", role: "archive", sortOrder: 4 },
  { id: "f-junk", name: "Junk Email", remoteName: "Junk", role: "junk", sortOrder: 5 },
  { id: "f-trash", name: "Deleted Items", remoteName: "Trash", role: "trash", sortOrder: 6 },
];

interface StoredMessage {
  detail: MessageDetail;
  attachmentPayloads: Record<string, AttachmentPayload>;
}

const sampleNotesB64 = btoa(
  "Horizon Mail Preview Notes\n- Launch with `npm run tauri dev` for full SQLite + IMAP/SMTP + OAuth 2.0 backend.\n"
);

let messagesStore: StoredMessage[] = [
  {
    detail: {
      summary: {
        id: "m-1",
        accountId: "demo-outlook-account",
        folderId: "f-inbox",
        remoteUid: 101,
        messageId: "<welcome@horizon-demo.com>",
        threadId: "welcome",
        fromName: "Horizon Mail Team",
        fromEmail: "welcome@horizon-demo.com",
        to: [{ name: "Alex Rivera", email: "alex.rivera@horizon-demo.com" }],
        subject: "Welcome to Horizon Mail (Browser Preview Mode)",
        snippet:
          "You are previewing the UI in browser mode. Run `npm run tauri dev` for the native SQLite + IMAP/SMTP + OAuth 2.0 desktop app.",
        dateIso: isoAgo(10),
        isRead: false,
        isFlagged: true,
        isPinned: true,
        isFocused: true,
        hasAttachments: true,
        categories: ["Product"],
      },
      cc: [],
      bcc: [],
      bodyHtml:
        '<div style="font-family:\'Segoe UI\',system-ui,sans-serif;line-height:1.6;"><div style="background:linear-gradient(135deg,#0F6CBD,#115EA3);color:#fff;padding:20px;border-radius:8px;margin-bottom:16px;"><h2 style="margin:0 0 6px 0;">Welcome to Horizon Mail</h2><p style="margin:0;opacity:0.92;">Cross-platform Outlook-inspired desktop email client.</p></div><p>You are currently running in <strong>Browser Preview Mode</strong>. Launch with <code>npm run tauri dev</code> to activate the full Rust backend (SQLite FTS5, OAuth 2.0 PKCE, IMAP, and SMTP).</p></div>',
      bodyText:
        "Welcome to Horizon Mail! Launch with `npm run tauri dev` for full SQLite + IMAP/SMTP + OAuth 2.0 support.",
      attachments: [
        {
          id: "att-1",
          messageId: "m-1",
          filename: "Preview-Notes.txt",
          mimeType: "text/plain",
          sizeBytes: 112,
        },
      ],
    },
    attachmentPayloads: {
      "att-1": {
        filename: "Preview-Notes.txt",
        mimeType: "text/plain",
        contentBase64: sampleNotesB64,
      },
    },
  },
  {
    detail: {
      summary: {
        id: "m-2",
        accountId: "demo-outlook-account",
        folderId: "f-inbox",
        remoteUid: 102,
        messageId: "<digest@rustweekly.example>",
        threadId: "digest",
        fromName: "Rust & Tauri Weekly",
        fromEmail: "newsletter@rustweekly.example",
        to: [{ name: "Alex Rivera", email: "alex.rivera@horizon-demo.com" }],
        subject: "Issue #412: Building Native Desktop Apps with Tauri v2",
        snippet: "Highlights from this week: Tauri v2 bundles, MIME parsing, and SQLite FTS5.",
        dateIso: isoAgo(180),
        isRead: false,
        isFlagged: false,
        isPinned: false,
        isFocused: false,
        hasAttachments: false,
        categories: ["Newsletter"],
      },
      cc: [],
      bcc: [],
      bodyHtml:
        "<p>Highlights from this week: Tauri v2 desktop bundles, MIME parsing, and local SQLite FTS5 search.</p>",
      bodyText: "Highlights from this week: Tauri v2 desktop bundles, MIME parsing, and SQLite FTS5.",
      attachments: [],
    },
    attachmentPayloads: {},
  },
  {
    detail: {
      summary: {
        id: "m-draft-1",
        accountId: "demo-outlook-account",
        folderId: "f-drafts",
        remoteUid: null,
        messageId: null,
        threadId: "draft-1",
        fromName: "Alex Rivera",
        fromEmail: "alex.rivera@horizon-demo.com",
        to: [{ name: "Elena Rostova", email: "elena.rostova@contoso.dev" }],
        subject: "Feedback on Fluent Calendar & Contacts views",
        snippet: "Hi Elena, I reviewed the dark mode tokens and have a couple of quick suggestions...",
        dateIso: isoAgo(90),
        isRead: true,
        isFlagged: false,
        isPinned: false,
        isFocused: true,
        hasAttachments: false,
        categories: ["Draft"],
      },
      cc: [],
      bcc: [],
      bodyHtml:
        "<p>Hi Elena,</p><p>I reviewed the dark mode tokens and have a couple of quick suggestions.</p>",
      bodyText: "Hi Elena, I reviewed the dark mode tokens and have a couple of quick suggestions.",
      attachments: [],
    },
    attachmentPayloads: {},
  },
];

let calendarStore: CalendarEvent[] = [
  {
    id: "ev-1",
    accountId: "demo-outlook-account",
    title: "Desktop Architecture Sync",
    description: "Review Tauri v2 OAuth2 loopback flow and IMAP sync.",
    location: "Microsoft Teams",
    startIso: `${todayStr}T10:00:00`,
    endIso: `${todayStr}T11:00:00`,
    allDay: false,
    color: "#0F6CBD",
    attendees: ["priya.nair@contoso.dev"],
  },
];

let contactsStore: Contact[] = [
  {
    id: "c-1",
    displayName: "Priya Nair",
    email: "priya.nair@contoso.dev",
    phone: "+1 (425) 555-0142",
    company: "Contoso Labs",
    jobTitle: "Engineering Manager",
    notes: "Leads the cross-platform desktop release team.",
    avatarColor: "#0F6CBD",
    isFavorite: true,
  },
  {
    id: "c-2",
    displayName: "Elena Rostova",
    email: "elena.rostova@contoso.dev",
    phone: "+1 (206) 555-0163",
    company: "Contoso Labs",
    jobTitle: "Staff Product Designer",
    notes: "Fluent UI design system lead.",
    avatarColor: "#8764B8",
    isFavorite: true,
  },
];

function nextId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export const browserFallbackApi = {
  getSettings: async () => ({ ...settingsStore }),
  saveSettings: async (settings: AppSettings) => {
    settingsStore = { ...settings };
    return { ...settingsStore };
  },

  listAccounts: async () => [...accountsStore],
  addImapAccount: async (_input: AddImapAccountInput): Promise<Account> => {
    throw new Error("Live IMAP/SMTP connections require the desktop Tauri runtime (`npm run tauri dev`).");
  },
  startOAuthSignin: async (_input: StartOAuthInput): Promise<Account> => {
    throw new Error("OAuth 2.0 loopback sign-in requires the desktop Tauri runtime (`npm run tauri dev`).");
  },
  deleteAccount: async (accountId: string) => {
    accountsStore = accountsStore.filter((a) => a.id !== accountId);
    messagesStore = messagesStore.filter((m) => m.detail.summary.accountId !== accountId);
  },
  updateAccountSignature: async (accountId: string, signatureHtml: string) => {
    const acc = accountsStore.find((a) => a.id === accountId);
    if (acc) acc.signatureHtml = signatureHtml;
  },
  updateAccountProfile: async (
    accountId: string,
    displayName: string,
    color: string
  ): Promise<Account> => {
    const acc = accountsStore.find((a) => a.id === accountId);
    if (!acc) throw new Error("Account not found.");
    acc.displayName = displayName.trim() || acc.displayName;
    acc.color = color || acc.color;
    return { ...acc };
  },
  syncAccount: async (accountId: string): Promise<SyncResult> => ({
    accountId,
    newMessages: 0,
    syncedFolders: folderDefs.length,
    statusMessage: "Preview mode is up to date.",
    newInboxMessages: [],
  }),

  listFolders: async (accountId?: string): Promise<Folder[]> => {
    const accs = accountId
      ? accountsStore.filter((a) => a.id === accountId)
      : accountsStore;
    const out: Folder[] = [];
    for (const acc of accs) {
      for (const fd of folderDefs) {
        const msgs = messagesStore.filter(
          (m) =>
            m.detail.summary.accountId === acc.id &&
            m.detail.summary.folderId === fd.id &&
            !m.detail.summary.snoozedUntil
        );
        out.push({
          ...fd,
          accountId: acc.id,
          unreadCount: msgs.filter((m) => !m.detail.summary.isRead).length,
          totalCount: msgs.length,
        });
      }
    }
    return out;
  },
  createFolder: async (accountId: string, name: string): Promise<Folder> => {
    const id = nextId("f");
    const fd = { id, name, remoteName: name, role: "custom", sortOrder: 20 };
    folderDefs.push(fd);
    return { ...fd, accountId, unreadCount: 0, totalCount: 0 };
  },
  emptyFolder: async (folderId: string): Promise<number> => {
    const before = messagesStore.length;
    messagesStore = messagesStore.filter((m) => m.detail.summary.folderId !== folderId);
    return before - messagesStore.length;
  },
  loadOlderMessages: async (_folderId: string, _batchSize?: number): Promise<number> => 0,

  listMessages: async (filter: MessageFilter): Promise<MessageSummary[]> => {
    const q = (filter.query || "").trim().toLowerCase();
    return messagesStore
      .filter((m) => {
        const s = m.detail.summary;
        if (q) {
          const hay = `${s.subject} ${s.fromName} ${s.fromEmail} ${s.snippet} ${m.detail.bodyText}`.toLowerCase();
          if (!hay.includes(q)) return false;
        } else {
          if (filter.folderId === "snoozed") {
            if (!s.snoozedUntil) return false;
          } else if (filter.folderId === "unified-inbox") {
            if (s.folderId !== "f-inbox" || s.snoozedUntil) return false;
          } else if (s.folderId !== filter.folderId || s.snoozedUntil) {
            return false;
          }
          if (filter.tab === "focused" && !s.isFocused) return false;
          if (filter.tab === "other" && s.isFocused) return false;
        }
        if (filter.filter === "unread" && s.isRead) return false;
        if (filter.filter === "flagged" && !s.isFlagged) return false;
        if (filter.filter === "attachments" && !s.hasAttachments) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.detail.summary.isPinned !== b.detail.summary.isPinned) {
          return a.detail.summary.isPinned ? -1 : 1;
        }
        return b.detail.summary.dateIso.localeCompare(a.detail.summary.dateIso);
      })
      .map((m) => ({
        ...m.detail.summary,
        threadCount: messagesStore.filter(
          (x) =>
            x.detail.summary.accountId === m.detail.summary.accountId &&
            x.detail.summary.threadId === m.detail.summary.threadId
        ).length,
      }));
  },

  getMessageDetail: async (messageId: string): Promise<MessageDetail> => {
    const found = messagesStore.find((m) => m.detail.summary.id === messageId);
    if (!found) throw new Error("Message not found");
    return structuredClone(found.detail);
  },

  getThreadMessages: async (accountId: string, threadId: string): Promise<MessageDetail[]> => {
    return messagesStore
      .filter(
        (m) =>
          m.detail.summary.accountId === accountId &&
          m.detail.summary.threadId === threadId
      )
      .sort((a, b) => a.detail.summary.dateIso.localeCompare(b.detail.summary.dateIso))
      .map((m) => structuredClone(m.detail));
  },

  getAttachmentData: async (attachmentId: string): Promise<[string, string, string]> => {
    for (const m of messagesStore) {
      const payload = m.attachmentPayloads[attachmentId];
      if (payload) {
        return [payload.filename, payload.mimeType, payload.contentBase64];
      }
    }
    throw new Error("Attachment not found");
  },

  saveAttachmentToDownloads: async (_attachmentId: string): Promise<string> => {
    throw new Error("Native Downloads save requires Tauri runtime.");
  },

  getMessageAttachments: async (messageId: string): Promise<AttachmentPayload[]> => {
    const found = messagesStore.find((m) => m.detail.summary.id === messageId);
    return found ? Object.values(found.attachmentPayloads) : [];
  },

  updateMessageFlags: async (
    messageId: string,
    flags: { isRead?: boolean; isFlagged?: boolean; isPinned?: boolean; isFocused?: boolean }
  ) => {
    const found = messagesStore.find((m) => m.detail.summary.id === messageId);
    if (!found) return;
    if (flags.isRead !== undefined) found.detail.summary.isRead = flags.isRead;
    if (flags.isFlagged !== undefined) found.detail.summary.isFlagged = flags.isFlagged;
    if (flags.isPinned !== undefined) found.detail.summary.isPinned = flags.isPinned;
    if (flags.isFocused !== undefined) found.detail.summary.isFocused = flags.isFocused;
  },

  moveMessage: async (messageId: string, targetFolderId: string) => {
    const found = messagesStore.find((m) => m.detail.summary.id === messageId);
    if (found) found.detail.summary.folderId = targetFolderId;
  },

  deleteMessage: async (messageId: string): Promise<boolean> => {
    const found = messagesStore.find((m) => m.detail.summary.id === messageId);
    if (!found) return false;
    if (
      settingsStore.deleteBehavior === "server_permanent" ||
      found.detail.summary.folderId === "f-trash"
    ) {
      messagesStore = messagesStore.filter((m) => m.detail.summary.id !== messageId);
      return true;
    }
    found.detail.summary.folderId = "f-trash";
    return false;
  },

  snoozeMessage: async (messageId: string, untilIso: string | null) => {
    const found = messagesStore.find((m) => m.detail.summary.id === messageId);
    if (found) found.detail.summary.snoozedUntil = untilIso;
  },

  wakeDueSnoozedMessages: async (): Promise<MessageSummary[]> => {
    const nowIso = new Date().toISOString();
    const woken: MessageSummary[] = [];
    for (const m of messagesStore) {
      if (m.detail.summary.snoozedUntil && m.detail.summary.snoozedUntil <= nowIso) {
        m.detail.summary.snoozedUntil = null;
        m.detail.summary.isRead = false;
        m.detail.summary.dateIso = nowIso;
        woken.push({ ...m.detail.summary });
      }
    }
    return woken;
  },

  sendEmail: async (input: ComposeEmailInput): Promise<string> => {
    if (input.draftId) {
      messagesStore = messagesStore.filter((m) => m.detail.summary.id !== input.draftId);
    }
    const id = nextId("m");
    const acc = accountsStore.find((a) => a.id === input.accountId) || accountsStore[0];
    const payloads: Record<string, AttachmentPayload> = {};
    const metas = input.attachments.map((a) => {
      const aid = nextId("att");
      payloads[aid] = a;
      return {
        id: aid,
        messageId: id,
        filename: a.filename,
        mimeType: a.mimeType,
        sizeBytes: Math.floor((a.contentBase64.length * 3) / 4),
      };
    });
    messagesStore.unshift({
      detail: {
        summary: {
          id,
          accountId: acc.id,
          folderId: "f-sent",
          remoteUid: null,
          messageId: `<${id}@horizon-demo.com>`,
          threadId: input.subject.toLowerCase(),
          fromName: acc.displayName,
          fromEmail: acc.email,
          to: input.to.map((e) => ({ name: e, email: e })),
          subject: input.subject.trim() || "(No subject)",
          snippet: input.bodyText.replace(/\s+/g, " ").trim().slice(0, 160),
          dateIso: new Date().toISOString(),
          isRead: true,
          isFlagged: false,
          isPinned: false,
          isFocused: true,
          hasAttachments: metas.length > 0,
          categories: [],
        },
        cc: input.cc.map((e) => ({ name: e, email: e })),
        bcc: input.bcc.map((e) => ({ name: e, email: e })),
        bodyHtml: input.bodyHtml,
        bodyText: input.bodyText,
        attachments: metas,
      },
      attachmentPayloads: payloads,
    });
    return id;
  },

  saveDraft: async (input: ComposeEmailInput): Promise<string> => {
    if (input.draftId) {
      messagesStore = messagesStore.filter((m) => m.detail.summary.id !== input.draftId);
    }
    const id = nextId("draft");
    const acc = accountsStore.find((a) => a.id === input.accountId) || accountsStore[0];
    const payloads: Record<string, AttachmentPayload> = {};
    const metas = input.attachments.map((a) => {
      const aid = nextId("att");
      payloads[aid] = a;
      return {
        id: aid,
        messageId: id,
        filename: a.filename,
        mimeType: a.mimeType,
        sizeBytes: Math.floor((a.contentBase64.length * 3) / 4),
      };
    });
    messagesStore.unshift({
      detail: {
        summary: {
          id,
          accountId: acc.id,
          folderId: "f-drafts",
          remoteUid: null,
          messageId: null,
          threadId: id,
          fromName: acc.displayName,
          fromEmail: acc.email,
          to: input.to.map((e) => ({ name: e, email: e })),
          subject: input.subject.trim() || "(No subject)",
          snippet: input.bodyText.replace(/\s+/g, " ").trim().slice(0, 160),
          dateIso: new Date().toISOString(),
          isRead: true,
          isFlagged: false,
          isPinned: false,
          isFocused: true,
          hasAttachments: metas.length > 0,
          categories: ["Draft"],
        },
        cc: input.cc.map((e) => ({ name: e, email: e })),
        bcc: input.bcc.map((e) => ({ name: e, email: e })),
        bodyHtml: input.bodyHtml,
        bodyText: input.bodyText,
        attachments: metas,
      },
      attachmentPayloads: payloads,
    });
    return id;
  },

  listCalendarEvents: async () => [...calendarStore],
  saveCalendarEvent: async (input: SaveCalendarEventInput): Promise<CalendarEvent> => {
    const ev: CalendarEvent = { ...input, id: input.id || nextId("ev") };
    const idx = calendarStore.findIndex((e) => e.id === ev.id);
    if (idx >= 0) calendarStore[idx] = ev;
    else calendarStore.push(ev);
    return ev;
  },
  deleteCalendarEvent: async (eventId: string) => {
    calendarStore = calendarStore.filter((e) => e.id !== eventId);
  },
  syncGoogleCalendar: async (_accountId: string): Promise<number> => 0,

  listContacts: async () => [...contactsStore],
  saveContact: async (input: SaveContactInput): Promise<Contact> => {
    const c: Contact = {
      ...input,
      id: input.id || nextId("c"),
      avatarColor: input.avatarColor || "#0F6CBD",
    };
    const idx = contactsStore.findIndex((x) => x.id === c.id);
    if (idx >= 0) contactsStore[idx] = c;
    else contactsStore.push(c);
    return c;
  },
  deleteContact: async (contactId: string) => {
    contactsStore = contactsStore.filter((c) => c.id !== contactId);
  },
  syncGoogleContacts: async (_accountId: string): Promise<number> => 0,

  openExternalUrl: async (url: string) => {
    window.open(url, "_blank", "noopener,noreferrer");
  },
  checkForUpdates: async (): Promise<UpdateCheckResult> => ({
    currentVersion: "1.0.1",
    latestVersion: "1.0.1",
    hasUpdate: false,
    releaseUrl: "https://github.com/jml4004/Horizon-Mail/releases",
    releaseNotes: "Preview mode",
  }),
};
