import { invoke } from "@tauri-apps/api/core";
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
import { browserFallbackApi } from "./browserFallback";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

const tauriApi = {
  getSettings: () => invoke<AppSettings>("get_settings"),
  saveSettings: (settings: AppSettings) =>
    invoke<AppSettings>("save_settings", { settings }),

  listAccounts: () => invoke<Account[]>("list_accounts"),
  addImapAccount: (input: AddImapAccountInput) =>
    invoke<Account>("add_imap_account", { input }),
  startOAuthSignin: (input: StartOAuthInput) =>
    invoke<Account>("start_oauth_signin", { input }),
  deleteAccount: (accountId: string) =>
    invoke<void>("delete_account", { accountId }),
  updateAccountSignature: (accountId: string, signatureHtml: string) =>
    invoke<void>("update_account_signature", { accountId, signatureHtml }),
  updateAccountProfile: (accountId: string, displayName: string, color: string) =>
    invoke<Account>("update_account_profile", { accountId, displayName, color }),
  syncAccount: (accountId: string) =>
    invoke<SyncResult>("sync_account", { accountId }),

  listFolders: (accountId?: string) =>
    invoke<Folder[]>("list_folders", { accountId: accountId ?? null }),
  createFolder: (accountId: string, name: string) =>
    invoke<Folder>("create_folder", { accountId, name }),
  emptyFolder: (folderId: string) =>
    invoke<number>("empty_folder", { folderId }),
  loadOlderMessages: (folderId: string, batchSize?: number) =>
    invoke<number>("load_older_messages", { folderId, batchSize: batchSize ?? 40 }),

  listMessages: (filter: MessageFilter) =>
    invoke<MessageSummary[]>("list_messages", { filter }),
  getMessageDetail: (messageId: string) =>
    invoke<MessageDetail>("get_message_detail", { messageId }),
  getThreadMessages: (accountId: string, threadId: string) =>
    invoke<MessageDetail[]>("get_thread_messages", { accountId, threadId }),
  getAttachmentData: (attachmentId: string) =>
    invoke<[string, string, string]>("get_attachment_data", { attachmentId }),
  saveAttachmentToDownloads: (attachmentId: string) =>
    invoke<string>("save_attachment_to_downloads", { attachmentId }),
  getMessageAttachments: (messageId: string) =>
    invoke<AttachmentPayload[]>("get_message_attachments", { messageId }),
  updateMessageFlags: (
    messageId: string,
    flags: {
      isRead?: boolean;
      isFlagged?: boolean;
      isPinned?: boolean;
      isFocused?: boolean;
    }
  ) =>
    invoke<void>("update_message_flags", {
      messageId,
      isRead: flags.isRead ?? null,
      isFlagged: flags.isFlagged ?? null,
      isPinned: flags.isPinned ?? null,
      isFocused: flags.isFocused ?? null,
    }),
  moveMessage: (messageId: string, targetFolderId: string) =>
    invoke<void>("move_message", { messageId, targetFolderId }),
  deleteMessage: (messageId: string) =>
    invoke<boolean>("delete_message", { messageId }),
  snoozeMessage: (messageId: string, untilIso: string | null) =>
    invoke<void>("snooze_message", { messageId, untilIso }),
  wakeDueSnoozedMessages: () =>
    invoke<MessageSummary[]>("wake_due_snoozed_messages"),

  sendEmail: (input: ComposeEmailInput) =>
    invoke<string>("send_email", { input }),
  saveDraft: (input: ComposeEmailInput) =>
    invoke<string>("save_draft", { input }),

  listCalendarEvents: () => invoke<CalendarEvent[]>("list_calendar_events"),
  saveCalendarEvent: (input: SaveCalendarEventInput) =>
    invoke<CalendarEvent>("save_calendar_event", { input }),
  deleteCalendarEvent: (eventId: string) =>
    invoke<void>("delete_calendar_event", { eventId }),
  syncGoogleCalendar: (accountId: string) =>
    invoke<number>("sync_google_calendar", { accountId }),

  listContacts: () => invoke<Contact[]>("list_contacts"),
  saveContact: (input: SaveContactInput) =>
    invoke<Contact>("save_contact", { input }),
  deleteContact: (contactId: string) =>
    invoke<void>("delete_contact", { contactId }),
  syncGoogleContacts: (accountId: string) =>
    invoke<number>("sync_google_contacts", { accountId }),

  openExternalUrl: (url: string) =>
    invoke<void>("open_external_url", { url }),
  checkForUpdates: () =>
    invoke<UpdateCheckResult>("check_for_updates"),
};

export type MailApi = typeof tauriApi;

export const mailApi: MailApi = isTauriRuntime() ? tauriApi : browserFallbackApi;
