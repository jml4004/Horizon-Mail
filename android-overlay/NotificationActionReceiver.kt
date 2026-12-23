package com.horizonmail.desktop

import android.Manifest
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.widget.Toast
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

class NotificationActionReceiver : BroadcastReceiver() {

  private external fun nativeHandleMailAction(
    dataDir: String,
    action: String,
    messageId: String
  ): String

  override fun onReceive(context: Context, intent: Intent) {
    val messageId = intent.getStringExtra(EXTRA_MESSAGE_ID) ?: return
    val notificationId = intent.getIntExtra(EXTRA_NOTIFICATION_ID, -1)
    val subject = intent.getStringExtra(EXTRA_SUBJECT) ?: "Email"
    val origFolderId = intent.getStringExtra(EXTRA_ORIG_FOLDER_ID) ?: ""
    val action = intent.action ?: return

    if (notificationId >= 0) {
      NotificationManagerCompat.from(context).cancel(notificationId)
    }

    val appCtx = context.applicationContext
    val pendingResult = goAsync()
    val dataDir = appCtx.dataDir.absolutePath

    Thread {
      try {
        MailSyncWorker.ensureNativeLoaded()
        when (action) {
          ACTION_MARK_READ -> {
            val res = nativeHandleMailAction(dataDir, "mark-read", messageId)
            if (res.isNotEmpty()) {
              showToast(appCtx, "Marked as read")
            }
          }
          ACTION_DELETE -> {
            val res = nativeHandleMailAction(dataDir, "delete", messageId)
            if (res.isEmpty()) {
              showToast(appCtx, "Could not delete email")
            } else if (res == "permanent") {
              showToast(appCtx, "Message permanently deleted")
            } else {
              showToast(appCtx, "Moved to Deleted Items")
              postUndoDeleteNotification(appCtx, messageId, res, subject, notificationId)
            }
          }
          ACTION_UNDO_DELETE -> {
            if (origFolderId.isNotEmpty()) {
              val res = nativeHandleMailAction(dataDir, "restore", "$messageId|$origFolderId")
              if (res.isNotEmpty()) {
                showToast(appCtx, "Email restored")
              } else {
                showToast(appCtx, "Could not restore email")
              }
            }
          }
        }
      } catch (_: Throwable) {
        showToast(appCtx, "Mail action failed")
      } finally {
        pendingResult.finish()
      }
    }.start()
  }

  private fun showToast(context: Context, text: String) {
    Handler(Looper.getMainLooper()).post {
      try {
        Toast.makeText(context, text, Toast.LENGTH_SHORT).show()
      } catch (_: Throwable) {
        // Ignore
      }
    }
  }

  private fun postUndoDeleteNotification(
    context: Context,
    messageId: String,
    originalFolderId: String,
    subject: String,
    notifId: Int
  ) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        val granted = ContextCompat.checkSelfPermission(
          context,
          Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
        if (!granted) return
      }

      MailSyncWorker.ensureChannel(context)
      val id = if (notifId >= 0) notifId else ((messageId.hashCode() and 0x7fffffff).let { if (it == 0) 2 else it })
      val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

      val undoIntent = Intent(context, NotificationActionReceiver::class.java).apply {
        action = ACTION_UNDO_DELETE
        putExtra(EXTRA_MESSAGE_ID, messageId)
        putExtra(EXTRA_ORIG_FOLDER_ID, originalFolderId)
        putExtra(EXTRA_NOTIFICATION_ID, id)
        putExtra(EXTRA_SUBJECT, subject)
      }
      val undoPendingIntent = PendingIntent.getBroadcast(
        context,
        (id * 31 + 3) and 0x7fffffff,
        undoIntent,
        piFlags
      )

      val smallIcon = context.applicationInfo.icon
      val notification = NotificationCompat.Builder(context, MailSyncWorker.CHANNEL_ID)
        .setSmallIcon(smallIcon)
        .setContentTitle("Moved to Deleted Items")
        .setContentText("$subject — Tap Undo to restore")
        .setPriority(NotificationCompat.PRIORITY_DEFAULT)
        .setSilent(true)
        .setAutoCancel(true)
        .setTimeoutAfter(10_000L)
        .addAction(0, "Undo", undoPendingIntent)
        .build()

      NotificationManagerCompat.from(context).notify(id, notification)
    } catch (_: Throwable) {
      // Ignore notification errors
    }
  }

  companion object {
    const val ACTION_MARK_READ = "com.horizonmail.desktop.ACTION_MARK_READ"
    const val ACTION_DELETE = "com.horizonmail.desktop.ACTION_DELETE"
    const val ACTION_UNDO_DELETE = "com.horizonmail.desktop.ACTION_UNDO_DELETE"
    const val EXTRA_MESSAGE_ID = "message_id"
    const val EXTRA_NOTIFICATION_ID = "notification_id"
    const val EXTRA_ORIG_FOLDER_ID = "orig_folder_id"
    const val EXTRA_SUBJECT = "subject"
  }
}
