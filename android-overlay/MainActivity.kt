package com.horizonmail.desktop

import android.os.Bundle
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    try {
      MailSyncWorker.schedule(applicationContext)
    } catch (_: Throwable) {
      // Never block app launch if WorkManager scheduling fails
    }
  }
}
