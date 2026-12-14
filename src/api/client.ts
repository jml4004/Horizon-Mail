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
  syncAccount: (accountId: string) =>
    invoke<SyncResult>("sync_account", { accountId }),

  listFolders: (accountId?: string) =>
    invoke<Folder[]>("list_folders", { accountId: accountId ?? null }),

  listMessages: (filter: MessageFilter) =>
    invoke<MessageSummary[]>("list_messages", { filter }),
  getMessageDetail: (messageId: string) =>
    invoke<MessageDetail>("get_message_detail", { messageId }),
  getAttachmentData: (attachmentId: string) =>
    invoke<[string, string, string]>("get_attachment_data", { attachmentId }),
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

  sendEmail: (input: ComposeEmailInput) =>
    invoke<string>("send_email", { input }),
  saveDraft: (input: ComposeEmailInput) =>
    invoke<string>("save_draft", { input }),

  listCalendarEvents: () => invoke<CalendarEvent[]>("list_calendar_events"),
  saveCalendarEvent: (input: SaveCalendarEventInput) =>
    invoke<CalendarEvent>("save_calendar_event", { input }),
  deleteCalendarEvent: (eventId: string) =>
    invoke<void>("delete_calendar_event", { eventId }),

  listContacts: () => invoke<Contact[]>("list_contacts"),
  saveContact: (input: SaveContactInput) =>
    invoke<Contact>("save_contact", { input }),
  deleteContact: (contactId: string) =>
    invoke<void>("delete_contact", { contactId }),

  openExternalUrl: (url: string) =>
    invoke<void>("open_external_url", { url }),
};

export type MailApi = typeof tauriApi;

export const mailApi: MailApi = isTauriRuntime() ? tauriApi : browserFallbackApi;
