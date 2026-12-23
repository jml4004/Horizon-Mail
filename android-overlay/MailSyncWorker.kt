package com.horizonmail.desktop

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONArray
import java.util.concurrent.TimeUnit

class MailSyncWorker(
  appContext: Context,
  workerParams: WorkerParameters
) : Worker(appContext, workerParams) {

  private external fun nativeSyncNewMail(dataDir: String): String

  override fun doWork(): Result {
    return try {
      ensureNativeLoaded()
      val dataDir = applicationContext.dataDir.absolutePath
      val rawJson = nativeSyncNewMail(dataDir)
      if (rawJson.isNotBlank() && rawJson != "[]") {
        val items = JSONArray(rawJson)
        if (items.length() > 0) {
          ensureChannel(applicationContext)
          for (i in 0 until items.length()) {
            val obj = items.getJSONObject(i)
            val id = obj.optString("id", "")
            val fromName = obj.optString("fromName", "")
            val fromEmail = obj.optString("fromEmail", "")
            val subject = obj.optString("subject", "(No subject)")
            val snippet = obj.optString("snippet", "")
            if (id.isNotEmpty()) {
              val sender = if (fromName.isNotBlank()) fromName else fromEmail.ifBlank { "New email" }
              postMailNotification(id, sender, subject, snippet)
            }
          }
        }
      }
      Result.success()
    } catch (_: Throwable) {
      Result.retry()
    }
  }

  private fun postMailNotification(
    messageId: String,
    sender: String,
    subject: String,
    snippet: String
  ) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      val granted = ContextCompat.checkSelfPermission(
        applicationContext,
        Manifest.permission.POST_NOTIFICATIONS
      ) == PackageManager.PERMISSION_GRANTED
      if (!granted) return
    }

    val notifId = (messageId.hashCode() and 0x7fffffff).let { if (it == 0) 1 else it }
    val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

    // Tap notification body -> open Horizon Mail
    val openIntent = Intent(applicationContext, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val openPendingIntent = PendingIntent.getActivity(
      applicationContext,
      notifId,
      openIntent,
      piFlags
    )

    // Action 1: Mark as read silently in background
    val readIntent = Intent(applicationContext, NotificationActionReceiver::class.java).apply {
      action = NotificationActionReceiver.ACTION_MARK_READ
      putExtra(NotificationActionReceiver.EXTRA_MESSAGE_ID, messageId)
      putExtra(NotificationActionReceiver.EXTRA_NOTIFICATION_ID, notifId)
    }
    val readPendingIntent = PendingIntent.getBroadcast(
      applicationContext,
      (notifId * 31 + 1) and 0x7fffffff,
      readIntent,
      piFlags
    )

    // Action 2: Delete in background with Moved-to-Trash + Undo warning notification
    val deleteIntent = Intent(applicationContext, NotificationActionReceiver::class.java).apply {
      action = NotificationActionReceiver.ACTION_DELETE
      putExtra(NotificationActionReceiver.EXTRA_MESSAGE_ID, messageId)
      putExtra(NotificationActionReceiver.EXTRA_NOTIFICATION_ID, notifId)
      putExtra(NotificationActionReceiver.EXTRA_SUBJECT, subject)
    }
    val deletePendingIntent = PendingIntent.getBroadcast(
      applicationContext,
      (notifId * 31 + 2) and 0x7fffffff,
      deleteIntent,
      piFlags
    )

    val bigText = if (snippet.isNotBlank()) "$subject\n$snippet" else subject
    val smallIcon = applicationContext.applicationInfo.icon

    val notification = NotificationCompat.Builder(applicationContext, CHANNEL_ID)
      .setSmallIcon(smallIcon)
      .setContentTitle(sender)
      .setContentText(subject)
      .setStyle(NotificationCompat.BigTextStyle().bigText(bigText))
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setCategory(NotificationCompat.CATEGORY_EMAIL)
      .setAutoCancel(true)
      .setGroup(GROUP_KEY)
      .setContentIntent(openPendingIntent)
      .addAction(0, "Mark as read", readPendingIntent)
      .addAction(0, "Delete", deletePendingIntent)
      .build()

    NotificationManagerCompat.from(applicationContext).notify(notifId, notification)
  }

  companion object {
    const val CHANNEL_ID = "horizon-new-mail"
    private const val GROUP_KEY = "horizon-inbox"
    private const val WORK_NAME = "horizon_mail_bg_sync"

    @Volatile
    private var nativeLoaded = false

    fun ensureNativeLoaded() {
      if (!nativeLoaded) {
        synchronized(this) {
          if (!nativeLoaded) {
            System.loadLibrary("horizon_mail_lib")
            nativeLoaded = true
          }
        }
      }
    }

    fun ensureChannel(context: Context) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channel = NotificationChannel(
          CHANNEL_ID,
          "New Mail",
          NotificationManager.IMPORTANCE_HIGH
        ).apply {
          description = "Alerts when new emails arrive in your inbox"
          enableVibration(true)
          enableLights(true)
        }
        manager.createNotificationChannel(channel)
      }
    }

    fun schedule(context: Context) {
      ensureChannel(context)
      val constraints = Constraints.Builder()
        .setRequiredNetworkType(NetworkType.CONNECTED)
        .build()

      // 15 minutes is Android WorkManager's minimum periodic interval
      val request = PeriodicWorkRequestBuilder<MailSyncWorker>(15, TimeUnit.MINUTES)
        .setConstraints(constraints)
        .build()

      WorkManager.getInstance(context).enqueueUniquePeriodicWork(
        WORK_NAME,
        ExistingPeriodicWorkPolicy.KEEP,
        request
      )
    }
  }
}
