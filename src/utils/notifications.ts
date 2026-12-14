import {
  createChannel,
  Importance,
  isPermissionGranted,
  onAction,
  registerActionTypes,
  requestPermission,
  sendNotification,
  Visibility,
} from "@tauri-apps/plugin-notification";
import { isTauriRuntime } from "../api/client";
import type { MessageSummary } from "../types/mail";

export const MAIL_CHANNEL_ID = "horizon-new-mail";
export const MAIL_ACTION_TYPE_ID = "horizon-mail-actions";
export const ACTION_MARK_READ = "mark-read";
export const ACTION_DELETE = "delete";

export interface NotificationActionHandlers {
  onMarkRead: (messageId: string) => Promise<void> | void;
  onDelete: (messageId: string) => Promise<void> | void;
  onOpen: (messageId: string, folderId?: string) => void;
}

function stableNotificationId(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  // Keep positive 31-bit integer (required by Android NotificationManager)
  return (hash & 0x7fffffff) || 1;
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    let granted = await isPermissionGranted();
    if (!granted) {
      const perm = await requestPermission();
      granted = perm === "granted";
    }
    return granted;
  } catch {
    return false;
  }
}

export async function initMailNotifications(
  handlers: NotificationActionHandlers
): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => {};
  }

  // Create Android notification channel (no-op / unsupported on desktop)
  try {
    await createChannel({
      id: MAIL_CHANNEL_ID,
      name: "New Mail",
      description: "Alerts when new emails arrive in your inbox",
      importance: Importance.High,
      visibility: Visibility.Public,
      vibration: true,
      lights: true,
      lightColor: "#0F6CBD",
    });
  } catch {
    // Desktop platforms do not use Android channels
  }

  // Register Android / mobile quick action buttons: Mark as read & Delete
  try {
    await registerActionTypes([
      {
        id: MAIL_ACTION_TYPE_ID,
        actions: [
          {
            id: ACTION_MARK_READ,
            title: "Mark as read",
            foreground: false,
          },
          {
            id: ACTION_DELETE,
            title: "Delete",
            destructive: true,
            foreground: false,
          },
        ],
      },
    ]);
  } catch {
    // Desktop platforms do not use mobile action types
  }

  let unlisten: (() => void) | null = null;
  try {
    const listener = await onAction((payload) => {
      // Android plugin emits { actionId, inputValue, notification: { id, extra, ... } }
      const raw = payload as unknown as {
        actionId?: string;
        notification?: { extra?: Record<string, unknown> };
        extra?: Record<string, unknown>;
      };
      const actionId = raw.actionId || "tap";
      const extra = raw.notification?.extra || raw.extra || {};
      const messageId =
        typeof extra.messageId === "string" ? extra.messageId : undefined;
      const folderId =
        typeof extra.folderId === "string" ? extra.folderId : undefined;

      if (!messageId) return;

      if (actionId === ACTION_MARK_READ) {
        Promise.resolve(handlers.onMarkRead(messageId)).catch(() => {});
      } else if (actionId === ACTION_DELETE) {
        Promise.resolve(handlers.onDelete(messageId)).catch(() => {});
      } else {
        handlers.onOpen(messageId, folderId);
      }
    });
    unlisten = () => {
      listener.unregister().catch(() => {});
    };
  } catch {
    // Desktop platforms may not support onAction
  }

  return () => {
    unlisten?.();
  };
}

export async function notifyNewMessages(
  messages: MessageSummary[]
): Promise<void> {
  if (!isTauriRuntime() || messages.length === 0) return;
  const granted = await ensureNotificationPermission();
  if (!granted) return;

  // Notify up to the 5 newest unread messages per sync cycle
  const newest = [...messages]
    .sort((a, b) => b.dateIso.localeCompare(a.dateIso))
    .slice(0, 5);

  for (const msg of newest) {
    const sender = msg.fromName || msg.fromEmail || "New email";
    const subject = msg.subject || "(No subject)";
    const snippet = msg.snippet ? `\n${msg.snippet}` : "";

    try {
      sendNotification({
        id: stableNotificationId(msg.id),
        channelId: MAIL_CHANNEL_ID,
        actionTypeId: MAIL_ACTION_TYPE_ID,
        title: sender,
        body: subject,
        largeBody: `${subject}${snippet}`,
        summary: "Horizon Mail",
        group: "horizon-inbox",
        autoCancel: true,
        extra: {
          messageId: msg.id,
          folderId: msg.folderId,
        },
      });
    } catch {
      // Fallback without mobile-only fields if desktop rejects them
      try {
        sendNotification({
          title: sender,
          body: `${subject}${snippet}`,
        });
      } catch {
        // Ignore notification errors
      }
    }
  }
}

export async function sendTestMailNotification(
  sample?: MessageSummary
): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  const granted = await ensureNotificationPermission();
  if (!granted) return false;

  const msgId = sample?.id || "";
  const title = sample ? sample.fromName || sample.fromEmail : "Horizon Mail";
  const subject = sample ? sample.subject : "Notifications are active!";
  const bodyText = sample
    ? `${sample.subject}${sample.snippet ? `\n${sample.snippet}` : ""}`
    : "New emails will appear here with Mark as read and Delete actions.";

  try {
    sendNotification({
      id: stableNotificationId(msgId || `test-${Date.now()}`),
      channelId: MAIL_CHANNEL_ID,
      actionTypeId: msgId ? MAIL_ACTION_TYPE_ID : undefined,
      title,
      body: subject,
      largeBody: bodyText,
      summary: "Horizon Mail",
      autoCancel: true,
      extra: msgId
        ? { messageId: msgId, folderId: sample?.folderId }
        : undefined,
    });
    return true;
  } catch {
    try {
      sendNotification({ title, body: bodyText });
      return true;
    } catch {
      return false;
    }
  }
}
