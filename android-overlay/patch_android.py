#!/usr/bin/env python3
import pathlib
import shutil

OVERLAY_DIR = pathlib.Path("android-overlay")
ANDROID_APP_DIR = pathlib.Path("src-tauri/gen/android/app")
KOTLIN_PKG_DIR = ANDROID_APP_DIR / "src/main/java/com/horizonmail/desktop"

# 1. Copy Kotlin overlay files (MainActivity, MailSyncWorker, NotificationActionReceiver, BootReceiver)
KOTLIN_PKG_DIR.mkdir(parents=True, exist_ok=True)
for kt_file in OVERLAY_DIR.glob("*.kt"):
    shutil.copy2(kt_file, KOTLIN_PKG_DIR / kt_file.name)

# 2. Patch AndroidManifest.xml with permissions, cleartext loopback, and background receivers
manifest = ANDROID_APP_DIR / "src/main/AndroidManifest.xml"
txt = manifest.read_text()

for perm in [
    "android.permission.INTERNET",
    "android.permission.ACCESS_NETWORK_STATE",
    "android.permission.POST_NOTIFICATIONS",
    "android.permission.RECEIVE_BOOT_COMPLETED",
]:
    if perm not in txt:
        txt = txt.replace(
            "<application",
            f'<uses-permission android:name="{perm}" />\n    <application',
            1,
        )

if 'android:usesCleartextTraffic="${usesCleartextTraffic}"' in txt:
    txt = txt.replace(
        'android:usesCleartextTraffic="${usesCleartextTraffic}"',
        'android:usesCleartextTraffic="true"',
        1,
    )
elif "usesCleartextTraffic" not in txt:
    txt = txt.replace(
        "<application",
        '<application\n        android:usesCleartextTraffic="true"',
        1,
    )

receivers = """
        <receiver
            android:name=".NotificationActionReceiver"
            android:exported="false" />
        <receiver
            android:name=".BootReceiver"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
            </intent-filter>
        </receiver>
    </application>"""

if "NotificationActionReceiver" not in txt:
    txt = txt.replace("</application>", receivers, 1)

manifest.write_text(txt)

# 3. Add AndroidX WorkManager & Biometric dependencies to app/build.gradle.kts
gradle = ANDROID_APP_DIR / "build.gradle.kts"
gtxt = gradle.read_text()
deps_to_add = [
    ("work-runtime-ktx", '    implementation("androidx.work:work-runtime-ktx:2.9.1")'),
    ("androidx.biometric", '    implementation("androidx.biometric:biometric:1.1.0")'),
]
changed = False
for marker, dep_line in deps_to_add:
    if marker not in gtxt:
        gtxt = gtxt.replace("dependencies {", "dependencies {\n" + dep_line, 1)
        changed = True
if changed:
    gradle.write_text(gtxt)

# 4. Add ProGuard/R8 keep rules so release optimization never strips WorkManager / Biometric / JNI classes
proguard = ANDROID_APP_DIR / "horizon-mail-proguard.pro"
proguard.write_text(
    """-keep class com.horizonmail.desktop.MainActivity { *; }
-keep class com.horizonmail.desktop.AndroidDownloadBridge { *; }
-keep class com.horizonmail.desktop.MailSyncWorker { *; }
-keep class com.horizonmail.desktop.NotificationActionReceiver { *; }
-keep class com.horizonmail.desktop.BootReceiver { *; }
-keep class androidx.work.** { *; }
-keep class androidx.biometric.** { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keepclasseswithmembernames class * {
    native <methods>;
}
"""
)

print("Android project patched cleanly (Manifest + WorkManager + Biometric + ProGuard rules).")
