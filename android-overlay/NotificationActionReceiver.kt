package com.horizonmail.desktop

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationManagerCompat

class NotificationActionReceiver : BroadcastReceiver() {

  private external fun nativeHandleMailAction(
    dataDir: String,
    action: String,
    messageId: String
  ): Boolean

  override fun onReceive(context: Context, intent: Intent) {
    val messageId = intent.getStringExtra(EXTRA_MESSAGE_ID) ?: return
    val notificationId = intent.getIntExtra(EXTRA_NOTIFICATION_ID, -1)
    val mappedAction = when (intent.action) {
      ACTION_MARK_READ -> "mark-read"
      ACTION_DELETE -> "delete"
      else -> return
    }

    if (notificationId >= 0) {
      NotificationManagerCompat.from(context).cancel(notificationId)
    }

    val pendingResult = goAsync()
    val dataDir = context.dataDir.absolutePath
    Thread {
      try {
        nativeHandleMailAction(dataDir, mappedAction, messageId)
      } catch (_: Throwable) {
        // Ignore transient offline errors; local state syncs on next check
      } finally {
        pendingResult.finish()
      }
    }.start()
  }

  companion object {
    const val ACTION_MARK_READ = "com.horizonmail.desktop.ACTION_MARK_READ"
    const val ACTION_DELETE = "com.horizonmail.desktop.ACTION_DELETE"
    const val EXTRA_MESSAGE_ID = "message_id"
    const val EXTRA_NOTIFICATION_ID = "notification_id"

    init {
      System.loadLibrary("horizon_mail_lib")
    }
  }
}
