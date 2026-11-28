# Structure

- `package.json` - scripts (start, dist, release:desktop, android:sync/debug/release), deps, electron-builder config (bundles bin/, ffmpeg-static, LICENSE and notices, installer name, GitHub Releases as update source)
- `README.md` - project page on GitHub: what the app does, download and install, fair use, building, license
- `LICENSE` - GNU GPL v3 (required by youtubedl-android and FFmpeg)
- `THIRD_PARTY_NOTICES.md` - bundled programs and libraries with their licenses and sources (shipped inside both apps)
- `RELEASING.md` - how to publish an update (desktop installer and Android APKs) to GitHub Releases
- `capacitor.config.json` - Android app id `app.videosaver.android`, name, web folder `www/`
- `ANDROID.md` - Android prerequisites, build commands, installing the APK, backing up the release keystore
- `video-saver-release.keystore`, `keystore.properties` - release signing key and its path/passwords (gitignored, back up, never commit)
- `.gitignore` - ignores node_modules, bin, dist, www, engine build output, keystores

## scripts/
- `scripts/fetch-yt-dlp.js` - downloads the yt-dlp binary for the target OS into bin/ (runs on postinstall)
- `scripts/build-www.js` - assembles `www/` (build output): `renderer/`, LICENSE and notices, plus the esbuild bundle of mobile/web/android-api.js with the shared downloader/ code (process layer and Node built-ins swapped for mobile/web/ versions)
- `scripts/android-build.js` - runs Gradle (finds JDK 21 and the SDK), sets versionName from package.json and bumps versionCode, copies APKs to `dist/android/` with the version in the name

## mobile/ (Android only)
- `mobile/web/android-api.js` - `window.api` for Android: the Android counterpart of main/ipc.js, answered by the same shared main/ and downloader/ modules (bundled into www/ by scripts/build-www.js); storage actions go to VideoFiles
- `mobile/web/host/settings.js` - Android version of main/settings.js (localStorage)
- `mobile/web/host/publish.js` - Android version of main/publish.js: moves finished files to Downloads/Video Saver (or the picked folder)
- `mobile/web/host/thumbs.js` - Android version of main/thumbs.js (thumbnails in app storage)
- `mobile/web/host/files.js` - VideoFiles plugin handle and the saved-file state (exists, size) the fs shim reads
- `mobile/web/engine.js` - the VideoEngine plugin handle and its start-up: unpack, then update yt-dlp (like desktop, max 30 s)
- `mobile/web/back-button.js` - Android back: closes the open dialog or panel, otherwise moves the app to the background (downloads keep running)
- `mobile/web/updates.js` - app updates: "Update available" prompt at start (Not now = 3 days), download progress, then Android's installer
- `mobile/web/links.js` - links shared to the app (share sheet) or opened in it go into the link field; Settings > Links switch (off by default)
- `mobile/web/background.js` - ongoing download notification (foreground service), its Pause/Cancel buttons, notification permission with a short explanation, Settings > Background: "Turn on notifications" when they are off (asks again or opens system settings) and the battery button
- `mobile/web/runner.js` - Android version of downloader/runner.js: runs yt-dlp through the plugin, same `run(args, onLine)` interface
- `mobile/web/speed.js` - Android version of downloader/speed.js: the same ffmpeg command run through the VideoEngine plugin
- `mobile/web/shims/` - stand-ins for Node built-ins so the shared code runs in the WebView: `fs` (saved-file state), `path`, `events`, `crypto` (scrypt via scrypt-js), `buffer`, `electron` (net.isOnline, Notification via the plugin), empty
- `mobile/android/engine/` - Android library module (Kotlin): `VideoEnginePlugin.kt` runs yt-dlp via youtubedl-android (Python, QuickJS, ffmpeg): init, run with streamed lines, ffmpeg (playback speed), cancel, update, notification status and settings, download status, finished notifications, notification permission, battery exemption; `VideoSharePlugin.kt` shared text and opened links ("link" event), on/off switch for the `.OpenLinks` alias; `DownloadService.kt` foreground service (dataSync) with the ongoing notification and a wake lock; manifest declares POST_NOTIFICATIONS, FOREGROUND_SERVICE(_DATA_SYNC), WAKE_LOCK, REQUEST_IGNORE_BATTERY_OPTIMIZATIONS; `VideoUpdatePlugin.kt` checks the latest GitHub release, downloads the APK for the phone's CPU and opens the installer (REQUEST_INSTALL_PACKAGES); `VideoFilesPlugin.kt` handles storage: publish to Downloads (MediaStore) or a picked folder (SAF), stat, rename, delete, open, show folder, folder picker, thumbnails, work-folder clean-up; `consumer-rules.pro` keeps it working under R8 (youtubedl-android, Commons Compress, Jackson, the plugins)

## android/
- Capacitor-generated Android project (Gradle); minSdk 24, target/compile SDK 36, ABIs arm64-v8a, armeabi-v7a, x86_64
- `android/settings.gradle` includes the engine module from mobile/; `android/app/.../MainActivity.java` registers its plugins
- `android/app/build.gradle` - version from the build script, ABI splits + universal APK, release signing from keystore.properties, R8 minify
- `android/app/proguard-rules.pro` - R8 keep rules for Capacitor
- `android/version-code.txt` - versionCode counter, +1 on every build
- `android/app/src/main/AndroidManifest.xml` - share-sheet filter (text/plain), `.OpenLinks` alias for YouTube/TikTok links (disabled by default), keyboard-safe resize

## main/
- `main/main.js` - app entry: creates the window (restored size/position, minimize to tray), tray, blocks navigation, starts the yt-dlp update check and the app updater
- `main/updater.js` - installed builds check GitHub Releases for a newer version (start and every 6 h), download it, install on quit
- `main/preload.js` - exposes `window.api` (IPC calls, app version) to the renderer; applies the saved theme before first paint
- `main/ipc.js` - IPC handlers: settings, theme, prefs, folder dialog, info fetch, downloads (single, batch, pause, resume), history (re-download, delete to trash, clear), show/open file
- `main/settings.js` - settings.json in userData: load and save (save folder, theme, prefs, history)
- `main/prefs.js` - Settings-panel preferences with defaults and validation (notifications, sound, minimize to tray, save history)
- `main/history-lock.js` - optional history PIN (salted scrypt hash), lock/unlock for the session, 30 s pause after 5 wrong tries
- `main/app-window.js` - shared reference to the app window, show/restore, quit flag for "Minimize to tray"
- `main/activity.js` - active download count (event), used by the tray, taskbar and dock
- `main/notifications.js` - "Download complete/failed: <name>" and playlist summary notifications; click shows the app
- `main/tray.js` - tray / menu bar icon (the app's own icon) with Show app and Quit (asks first while downloading), tooltip with active count
- `main/progress-indicator.js` - taskbar/dock progress (indeterminate while starting or merging, error state, cleared when done), macOS dock badge
- `main/window-state.js` - remembers window size, position and maximized state; re-centers if the saved spot is off-screen
- `main/history-store.js` - history entries with status (downloading, paused, interrupted, done), migration of old entries, duplicate lookup by video ID and format; empty while the history is locked
- `main/jobs.js` - runs, pauses, resumes, re-downloads and discards the active download through the retry loop; checks the save folder first; caches its thumbnail when done
- `main/rename-file.js` - renames a downloaded file (and its .jpg/.srt next to it) with name checks
- `main/publish.js` - step after a download finishes: nothing on desktop (Android swaps in mobile/web/host/publish.js)
- `main/thumbs.js` - saves history thumbnails (https links only) in the app data folder (offline), serves them as `vs-thumb://`, prunes unused ones
- `main/batch.js` - downloads selected playlist items one after another, skips failures and reports them, pause/resume/cancel for the whole batch, restores a saved queue
- `main/queue-store.js` - saves the running playlist queue after every step so it can be resumed after a crash

## downloader/
- `downloader/playlist.js` - playlist/channel detection (channels use their Videos tab), pages of 100 flat entries, Load more
- `downloader/index.js` - fetchInfo (single video, or playlist via playlist.js) and download (MP4 or MP3, custom name, progress parsing, pause keeping .part files, cancel cleanup)
- `downloader/options.js` - extra yt-dlp flags (`--continue`, `--retries`, timeouts, clip `--download-sections`, subtitles, thumbnail image)
- `downloader/subtitles.js` - lists a video's subtitle languages (auto captions marked), builds subtitle flags, cleans embed leftovers
- `downloader/retry.js` - retries transient errors 3 times with backoff, waits for the network after connection errors
- `downloader/speed.js` - changes playback speed after download with ffmpeg, with progress and cancel
- `downloader/speed-args.js` - the ffmpeg speed command (setpts/atempo, re-encode to a temp file) and its progress parsing, shared with Android
- `downloader/filename.js` - sanitizes custom file names and adds " (1)", " (2)" when the name exists
- `downloader/runner.js` - spawns yt-dlp, streams output, maps errors, kills the process tree on cancel
- `downloader/binaries.js` - yt-dlp and ffmpeg paths; copies yt-dlp to userData and runs `-U` on launch
- `downloader/platforms.js` - per-platform qualities, availability, selectors, fallback notes (YouTube, TikTok)
- `downloader/qualities.js` - YouTube options: Best available plus only the resolutions (4K to 360p) a video has
- `downloader/sizes.js` - estimated download size per quality (and MP3), mirroring yt-dlp's format choice
- `downloader/formats.js` - yt-dlp format selector strings
- `downloader/errors.js` - turns yt-dlp stderr into short user-facing messages, each tagged with the box it belongs to (link, quality, subtitles, thumbnail, clip, speed, file name, save folder)

## renderer/
- `renderer/index.html` - single window markup and CSP
- `renderer/platform.js` - desktop or Android (`data-platform` on `<html>`); on Android loads mobile/android-api.js first
- `renderer/app.js` - wires components, holds app state (link, info, busy), runs single, resumed and playlist downloads
- `renderer/lib/dom.js` - `$`, `h` element helper, `reveal` enter animation, inline icons
- `renderer/lib/field-errors.js` - shows a download error at its box (red outline, message under it, scrolled into view), cleared on edit
- `renderer/lib/bytes.js` - formats byte counts as KB / MB / GB
- `renderer/lib/sound.js` - plays the bundled done / failed sounds
- `renderer/sounds/` - `done.wav` and `failed.wav`
- `renderer/lib/time.js` - formats seconds as m:ss / h:mm:ss and parses typed times

### renderer/styles/
- `renderer/styles/tokens.css` - colors (light default, dark via `data-theme="dark"`), spacing, radius, type, motion tokens
- `renderer/styles/base.css` - reset, layout, inputs, buttons, spinner, motion and reduced-motion rules
- `renderer/styles/components.css` - styles for each component
- `renderer/styles/mobile.css` - phones/Android: one column, 48dp targets, safe areas (status/navigation bar areas covered, landscape side insets), sticky Download button, Settings as a bottom sheet, desktop-only parts hidden

### renderer/components/
- `renderer/components/recovery-banner.js` - after a crash: "A playlist download stopped before it finished." with Resume / Discard
- `renderer/components/url-input.js` - link field, paste, drag-and-drop, links shared from outside (Android), platform detection and badge, field errors
- `renderer/components/preview.js` - thumbnail, title, channel, duration (or video count for playlists), skeleton
- `renderer/components/playlist-list.js` - playlist rows (checkbox, thumbnail, title, duration/status), Select all/none, "N of M selected", Load more, marks and unselects already-downloaded items
- `renderer/components/settings.js` - settings popover (gear in header) with the Light / Dark theme switch and the About section (version, GPL notice)
- `renderer/components/prefs-toggles.js` - Settings checkboxes for notifications, sound, minimize to tray and save to history
- `renderer/components/pin-settings.js` - Settings: lock history with a PIN, Lock now, Remove PIN
- `renderer/components/history-lock.js` - PIN prompt shown in place of the history list while it is locked
- `renderer/components/shortcuts.js` - Ctrl/Cmd+V paste link (outside text fields), Ctrl/Cmd+Enter download, Ctrl/Cmd+, Settings; hints in Settings and tooltips
- `renderer/components/format-picker.js` - Video (MP4) / MP3 toggle
- `renderer/components/quality-picker.js` - quality grid, falls back to the next best below the preferred one with a hint; hidden in MP3 mode
- `renderer/components/subtitle-options.js` - "Download subtitles" toggle, language list (common languages for playlists), separate .srt or embed; off for MP3, changed speed or no subtitles
- `renderer/components/thumbnail-option.js` - "Save thumbnail as image" toggle with an optional thumbnail name field (off for playlists)
- `renderer/components/size-estimate.js` - "Estimated size: about N MB" for the chosen quality or MP3, scaled to a clip
- `renderer/components/speed-picker.js` - playback speed (0.5x to 2x) for the saved file
- `renderer/components/clip-inputs.js` - optional clip start/end fields with the video length hint and validation
- `renderer/components/file-name.js` - optional file name field with the title as placeholder and a fixed extension suffix; disabled for playlists
- `renderer/components/duplicate-dialog.js` - "You already downloaded this video." dialog with Download again / Cancel
- `renderer/components/folder-picker.js` - save folder path and Change folder
- `renderer/components/progress.js` - progress bar, speed, ETA, status (retrying, waiting for connection), pause/resume, cancel, done and error results
- `renderer/components/history.js` - history list: filtering, empty states ("No downloads yet." / "No matches."), row menu (Rename, Re-download, Copy link, Delete), Clear history, re-check on focus
- `renderer/components/history-row.js` - one row: cached thumbnail, file name, format and quality, file size, date, Missing file badge, actions (Resume/Remove when interrupted)
- `renderer/components/history-search.js` - search by file name or title, format and date filters
- `renderer/components/rename-dialog.js` - "Rename file" dialog with a fixed extension and errors under the field
- `renderer/components/delete-dialog.js` - "Remove from history only" or "Remove and delete file" (confirmed, moves to trash)
