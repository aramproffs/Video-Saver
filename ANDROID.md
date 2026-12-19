# Media Saver for Android

The Android app is the same UI (`renderer/`) and the same download logic (`downloader/`, `main/`) as the
desktop app, packaged with Capacitor. Python, QuickJS and ffmpeg come from the youtubedl-android
library, yt-dlp from its latest release at build time (`scripts/fetch-yt-dlp.js android`), so nothing else needs to be installed on the phone. It is sideloaded (not on Google Play).

## Prerequisites (build computer)

- **Node.js** (any current LTS) and `npm install` in the project folder.
- **Android Studio** with the default SDK (platform, build-tools, platform-tools).
- **JDK 21.** Capacitor's Gradle cannot run on Android Studio's bundled JDK 25 yet. On Windows:
  `winget install --id Microsoft.OpenJDK.21 -e`. `scripts/android-build.js` finds it on its own
  (or set `JAVA_HOME`).

## Build

| Command | What it does |
| --- | --- |
| `npm run android:sync` | Assembles `www/` (shared UI + Android bundle) and copies it into `android/` |
| `npm run android:debug` | Debug APK: `dist/android/media-saver-<version>-universal-debug.apk` (phones and the x86_64 emulator) |
| `npm run android:release` | Signed release APKs in `dist/android/` (needs the keystore below) |

Release output, one APK per CPU type plus one that fits all:

- `media-saver-<version>-arm64-v8a-release.apk`: almost every phone from 2017 on (smallest download)
- `media-saver-<version>-armeabi-v7a-release.apk`: older 32-bit phones
- `media-saver-<version>-universal-release.apk`: works on both, larger

The app updater picks the APK by CPU type (`-arm64-v8a-`, `-universal-`...), not by name, so
phones with the older "video-saver" builds still update.

The version name comes from `package.json`. The version code goes up by one on every build
(`android/version-code.txt`), so a newer APK always installs as an update.

The same Gradle tasks also work directly: `cd android`, then `./gradlew assembleDebug` or
`./gradlew assembleRelease` (`gradlew.bat` on Windows).

## Install on a phone

1. Copy the APK to the phone (USB, cloud drive, or a chat with yourself) and tap it.
2. Android asks to allow **Install unknown apps** for the app you opened it from (Files, Chrome...).
   Allow it once.
3. **Play Protect** may warn that the app is unknown. Choose "More details", then "Install anyway".
4. Open Media Saver. Before the first download it asks to show notifications: allow it, so
   downloads keep running in the background. If notifications were turned off, Settings >
   Notifications > Background downloads shows **Turn on notifications**.

Files are saved to **Downloads/Media Saver** (visible in the gallery and file manager), or to a folder
picked with **Change folder**; a slideshow's images go into a subfolder named after the post. Files
saved before the rename stay in Downloads/Video Saver. Android 7 to 9 phones need a picked folder
before the first download.

**Updates:** when a newer version is published on GitHub (see RELEASING.md), the app offers it at
start. "Update" downloads it in the app; Android then asks once to allow installing apps from
Media Saver, and to confirm the install. History and settings are kept.

If downloads stop while the screen is off (some phones, Xiaomi among them, are strict), open
Settings > Notifications > Background downloads > **Allow background downloads**. On Xiaomi phones also set the app's battery
saver to "No restrictions" in the system app info.

## The release keystore (back it up)

Release APKs are signed with `video-saver-release.keystore`; its path and password are in
`keystore.properties`. Both are in the project root and are **gitignored: never commit them**.

**Android only installs an update when it is signed with the same key.** If the keystore is lost,
no future version can update the installed app: everyone would have to uninstall it (losing history
and settings) and install again.

Back up both files now and after any change:

1. Copy `video-saver-release.keystore` and `keystore.properties` to two places that are not this
   computer, for example an encrypted USB drive and a password manager (most accept file attachments).
2. Keep the password with them (it is in `keystore.properties`).
3. To restore on another computer, put both files in the project root again. If the keystore lives
   somewhere else, update `storeFile` in `keystore.properties`.

Certificate fingerprint (SHA-256), to check a backup is the right key:
`FB:4D:CF:79:D1:D0:1F:65:7C:01:CD:AA:1F:8D:9C:79:47:99:F2:D1:2D:83:E4:10:03:18:2D:25:09:4C:41:9F`
(`keytool -list -keystore video-saver-release.keystore`).

## Package name

The app id is `app.videosaver.android` (in `capacitor.config.json`, `android/app/build.gradle` and the
`MainActivity` package). Never change it: a different id is a different app on the phone, so it cannot
update an install of the old id.
