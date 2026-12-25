export interface Account {
  id: string;
  provider: "demo" | "microsoft" | "google" | "imap" | string;
  displayName: string;
  email: string;
  imapHost: string;
  imapPort: number;
  imapSecurity: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: string;
  authType: "demo" | "oauth2" | "password" | string;
  color: string;
  isDefault: boolean;
  lastSyncedAt?: string | null;
  signatureHtml?: string;
}

export interface Folder {
  id: string;
  accountId: string;
  name: string;
  remoteName: string;
  role: "inbox" | "sent" | "drafts" | "archive" | "junk" | "trash" | "custom" | string;
  unreadCount: number;
  totalCount: number;
  sortOrder: number;
}

export interface EmailAddress {
  name: string;
  email: string;
}

export interface AttachmentMeta {
  id: string;
  messageId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
}

export interface AttachmentPayload {
  filename: string;
  mimeType: string;
  contentBase64: string;
}

export interface MessageSummary {
  id: string;
  accountId: string;
  folderId: string;
  remoteUid?: number | null;
  messageId?: string | null;
  threadId: string;
  fromName: string;
  fromEmail: string;
  to: EmailAddress[];
  subject: string;
  snippet: string;
  dateIso: string;
  isRead: boolean;
  isFlagged: boolean;
  isPinned: boolean;
  isFocused: boolean;
  hasAttachments: boolean;
  categories: string[];
  snoozedUntil?: string | null;
  threadCount?: number;
}

export interface CalendarInviteInfo {
  summary: string;
  startIso: string;
  endIso: string;
  location: string;
  description: string;
  organizer: string;
}

export interface MessageDetail {
  summary: MessageSummary;
  cc: EmailAddress[];
  bcc: EmailAddress[];
  bodyHtml: string;
  bodyText: string;
  attachments: AttachmentMeta[];
  unsubscribeUrl?: string | null;
  calendarInvite?: CalendarInviteInfo | null;
}

export interface ComposeEmailInput {
  accountId: string;
  draftId?: string | null;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  bodyHtml: string;
  bodyText: string;
  inReplyTo?: string | null;
  attachments: AttachmentPayload[];
}

export interface AddImapAccountInput {
  provider: string;
  displayName: string;
  email: string;
  password: string;
  imapHost: string;
  imapPort: number;
  imapSecurity: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: string;
  color?: string | null;
}

export interface StartOAuthInput {
  provider: "microsoft" | "google";
  clientId: string;
  clientSecret?: string | null;
  tenantId?: string | null;
}

export interface SyncResult {
  accountId: string;
  newMessages: number;
  syncedFolders: number;
  statusMessage: string;
  newInboxMessages?: MessageSummary[];
}

export interface CalendarEvent {
  id: string;
  accountId: string;
  title: string;
  description: string;
  location: string;
  startIso: string;
  endIso: string;
  allDay: boolean;
  color: string;
  attendees: string[];
}

export interface SaveCalendarEventInput {
  id?: string | null;
  accountId: string;
  title: string;
  description: string;
  location: string;
  startIso: string;
  endIso: string;
  allDay: boolean;
  color: string;
  attendees: string[];
}

export interface Contact {
  id: string;
  displayName: string;
  email: string;
  phone: string;
  company: string;
  jobTitle: string;
  notes: string;
  avatarColor: string;
  isFavorite: boolean;
}

export interface SaveContactInput {
  id?: string | null;
  displayName: string;
  email: string;
  phone: string;
  company: string;
  jobTitle: string;
  notes: string;
  avatarColor?: string | null;
  isFavorite: boolean;
}

export type SwipeAction = "delete" | "archive" | "toggle_read" | "flag" | "none";
export type DeleteBehavior = "trash" | "server_permanent" | "local_only";

export interface AppSettings {
  theme: "light" | "dark" | string;
  readingPane: "right" | "bottom" | string;
  blockRemoteImages: boolean;
  signatureHtml: string;
  autoSyncMinutes: number;
  notificationsEnabled: boolean;
  conversationView: boolean;
  swipeLeftAction: SwipeAction | string;
  swipeRightAction: SwipeAction | string;
  biometricLockEnabled: boolean;
  deleteBehavior: DeleteBehavior | string;
  microsoftClientId: string;
  microsoftTenantId: string;
  googleClientId: string;
  googleClientSecret: string;
  oauthRedirectUri: string;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  releaseNotes: string;
}

export interface MessageFilter {
  folderId: string;
  tab?: "focused" | "other" | "all";
  filter?: "all" | "unread" | "flagged" | "attachments";
  query?: string;
}

export type ActiveModule = "mail" | "calendar" | "contacts";
