package com.horizonmail.desktop

import android.os.Bundle
import androidx.activity.enableEdgeToEdge
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import java.io.File

class MainActivity : TauriActivity() {
  private var sessionUnlocked = false
  private var promptInProgress = false
  private var pausedAtMs = 0L

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    try {
      MailSyncWorker.schedule(applicationContext)
    } catch (_: Throwable) {
      // Never block app launch if WorkManager scheduling fails
    }
  }

  override fun onPause() {
    super.onPause()
    pausedAtMs = System.currentTimeMillis()
  }

  override fun onResume() {
    super.onResume()
    // Re-lock if app was backgrounded for more than 30 seconds
    if (pausedAtMs > 0L && System.currentTimeMillis() - pausedAtMs > 30_000L) {
      sessionUnlocked = false
    }
    maybePromptBiometricLock()
  }

  private fun isBiometricLockEnabled(): Boolean {
    return try {
      File(applicationContext.dataDir, ".biometric_lock").exists()
    } catch (_: Throwable) {
      false
    }
  }

  private fun maybePromptBiometricLock() {
    if (sessionUnlocked || promptInProgress || !isBiometricLockEnabled()) {
      return
    }
    try {
      val authenticators =
        BiometricManager.Authenticators.BIOMETRIC_WEAK or
          BiometricManager.Authenticators.DEVICE_CREDENTIAL
      val bm = BiometricManager.from(this)
      if (bm.canAuthenticate(authenticators) != BiometricManager.BIOMETRIC_SUCCESS) {
        sessionUnlocked = true
        return
      }

      promptInProgress = true
      val executor = ContextCompat.getMainExecutor(this)
      val prompt = BiometricPrompt(
        this,
        executor,
        object : BiometricPrompt.AuthenticationCallback() {
          override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
            super.onAuthenticationSucceeded(result)
            promptInProgress = false
            sessionUnlocked = true
          }

          override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
            super.onAuthenticationError(errorCode, errString)
            promptInProgress = false
            if (!sessionUnlocked) {
              moveTaskToBack(true)
            }
          }

          override fun onAuthenticationFailed() {
            super.onAuthenticationFailed()
          }
        }
      )

      val promptInfo = BiometricPrompt.PromptInfo.Builder()
        .setTitle("Unlock Horizon Mail")
        .setSubtitle("Verify your identity to view your email")
        .setAllowedAuthenticators(authenticators)
        .build()

      prompt.authenticate(promptInfo)
    } catch (_: Throwable) {
      promptInProgress = false
      sessionUnlocked = true
    }
  }
}
