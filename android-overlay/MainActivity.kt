package com.horizonmail.desktop

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.File

class AndroidDownloadBridge(private val context: Context) {

  private fun sanitizeFilename(raw: String): String {
    val base = raw.replace('\\', '/').substringAfterLast('/').trim()
    val cleaned = base.replace(Regex("[^A-Za-z0-9._\\- ()]"), "_").trimStart('.')
    return if (cleaned.isEmpty()) "attachment" else cleaned.take(180)
  }

  @JavascriptInterface
  fun saveToDownloads(filename: String, mimeType: String, base64Data: String): String {
    val result = JSONObject()
    return try {
      val safeName = sanitizeFilename(filename)
      val safeMime = if (mimeType.isBlank()) "application/octet-stream" else mimeType.trim()
      val bytes = Base64.decode(base64Data, Base64.DEFAULT)

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val values = ContentValues().apply {
          put(MediaStore.Downloads.DISPLAY_NAME, safeName)
          put(MediaStore.Downloads.MIME_TYPE, safeMime)
          put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
          put(MediaStore.Downloads.IS_PENDING, 1)
        }
        val resolver = context.contentResolver
        val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
          ?: throw IllegalStateException("MediaStore failed to create Downloads entry")
        try {
          resolver.openOutputStream(uri)?.use { out ->
            out.write(bytes)
            out.flush()
          } ?: throw IllegalStateException("Unable to open output stream")
          val ready = ContentValues().apply {
            put(MediaStore.Downloads.IS_PENDING, 0)
          }
          resolver.update(uri, ready, null, null)
        } catch (e: Throwable) {
          resolver.delete(uri, null, null)
          throw e
        }

        result.put("ok", true)
        result.put("displayPath", "Downloads/$safeName")
        result.put("uri", uri.toString())
        result.toString()
      } else {
        @Suppress("DEPRECATION")
        val dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
          ?: context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
          ?: context.filesDir
        if (!dir.exists()) dir.mkdirs()

        var outFile = File(dir, safeName)
        if (outFile.exists()) {
          val dot = safeName.lastIndexOf('.')
          val stem = if (dot > 0) safeName.substring(0, dot) else safeName
          val ext = if (dot > 0) safeName.substring(dot) else ""
          var idx = 1
          while (outFile.exists() && idx < 1000) {
            outFile = File(dir, "$stem ($idx)$ext")
            idx++
          }
        }
        outFile.writeBytes(bytes)
        MediaScannerConnection.scanFile(
          context,
          arrayOf(outFile.absolutePath),
          arrayOf(safeMime),
          null
        )

        result.put("ok", true)
        result.put("displayPath", "Downloads/${outFile.name}")
        result.put("uri", "")
        result.toString()
      }
    } catch (e: Throwable) {
      result.put("ok", false)
      result.put("error", e.message ?: "Failed saving to Downloads")
      result.toString()
    }
  }

  @JavascriptInterface
  fun openDownloadedUri(uriString: String, mimeType: String): Boolean {
    if (uriString.isBlank()) return false
    return try {
      val uri = Uri.parse(uriString)
      val intent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, if (mimeType.isBlank()) "*/*" else mimeType)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      context.startActivity(intent)
      true
    } catch (_: Throwable) {
      false
    }
  }
}

class MainActivity : TauriActivity() {
  private var sessionUnlocked = false
  private var promptInProgress = false
  private var pausedAtMs = 0L

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    try {
      webView.addJavascriptInterface(AndroidDownloadBridge(applicationContext), "HorizonAndroid")
    } catch (_: Throwable) {
      // Never block WebView startup
    }
  }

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
