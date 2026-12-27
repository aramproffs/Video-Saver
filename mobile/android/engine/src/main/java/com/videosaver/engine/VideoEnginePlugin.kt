package com.videosaver.engine

import android.Manifest
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.util.Base64
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.activity.result.ActivityResult
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.getcapacitor.JSObject
import com.getcapacitor.annotation.Permission
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.locks.ReentrantReadWriteLock

/**
 * Runs yt-dlp (bundled by youtubedl-android with Python, QuickJS and ffmpeg) for the shared JS
 * downloader. It is only the process layer: the JS side builds the arguments (downloader/) and
 * parses the output, exactly as the desktop runner does with a child process.
 */
@CapacitorPlugin(
    name = "VideoEngine",
    permissions = [Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications")],
)
class VideoEnginePlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var ready: Deferred<Unit>? = null

    override fun load() {
        context.cacheDir.listFiles { f -> f.name.startsWith(RUN_COOKIES) }?.forEach { it.delete() } // of runs the app was closed in
        DownloadService.channels(context)
        watchNetwork()
        // Pause/Resume/Cancel from the ongoing notification reach the app as "action" events.
        DownloadService.onAction = { action -> notifyListeners("action", JSObject().put("action", action)) }
    }

    /**
     * The ongoing download notification. active=false removes it and stops the foreground service.
     * percent: 0-100, or -1 while starting or merging. pausable/cancelable=false leave out a button the app has
     * turned off (Pause while ffmpeg runs after the download, both while finishing).
     */
    @PluginMethod
    fun status(call: PluginCall) {
        if (call.getBoolean("active", false) == true) {
            DownloadService.update(
                context, call.getString("title") ?: "Downloading", call.getString("text") ?: "", call.getInt("percent") ?: -1,
                call.getBoolean("paused", false) ?: false, call.getBoolean("pausable", true) ?: true, call.getBoolean("cancelable", true) ?: true
            )
        } else {
            DownloadService.stop(context)
        }
        call.resolve()
    }

    /** A "Download complete" / "Download failed" notification; tapping it opens the file (uri) or the app. */
    @PluginMethod
    fun notify(call: PluginCall) {
        val uri = call.getString("uri")
        val tap = if (uri != null) {
            val view = Intent(Intent.ACTION_VIEW).setDataAndType(Uri.parse(uri), context.contentResolver.getType(Uri.parse(uri)))
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            PendingIntent.getActivity(context, uri.hashCode(), view, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        } else DownloadService.openApp(context)
        val n = NotificationCompat.Builder(context, DownloadService.CHANNEL_DONE)
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setContentTitle(call.getString("title") ?: "")
            .setContentText(call.getString("body") ?: "")
            .setStyle(NotificationCompat.BigTextStyle().bigText(call.getString("body") ?: ""))
            .setContentIntent(tap)
            .setAutoCancel(true)
            .setSilent(call.getBoolean("silent", true) ?: true) // the app plays its own sound unless the channel's sound is chosen
            .build()
        val nm = NotificationManagerCompat.from(context)
        if (nm.areNotificationsEnabled()) nm.notify((System.currentTimeMillis() % Int.MAX_VALUE).toInt(), n)
        call.resolve()
    }

    /** Is the app exempt from battery optimization (downloads are less likely to be stopped)? */
    @PluginMethod
    fun batteryStatus(call: PluginCall) {
        val pm = context.getSystemService(PowerManager::class.java)
        call.resolve(JSObject().put("exempt", pm.isIgnoringBatteryOptimizations(context.packageName)))
    }

    /** Opens the system prompt that exempts the app from battery optimization (from a Settings button). */
    @PluginMethod
    fun requestBatteryExemption(call: PluginCall) {
        try {
            context.startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (e: Throwable) {
            context.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
        call.resolve()
    }

    /** Are notifications on? False when the permission is denied or the user turned them off in system settings. */
    @PluginMethod
    fun notificationStatus(call: PluginCall) {
        call.resolve(JSObject().put("enabled", NotificationManagerCompat.from(context).areNotificationsEnabled()))
    }

    /** Opens the app's notification settings (for when Android no longer shows the permission prompt). */
    @PluginMethod
    fun openNotificationSettings(call: PluginCall) {
        val intent = if (Build.VERSION.SDK_INT >= 26) Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            else Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        call.resolve()
    }

    private var player: MediaPlayer? = null

    /**
     * Plays a completion/error sound on the notification stream, so it follows the notification
     * volume, silent mode and Do Not Disturb. asset: path in the web assets (assets/sounds/x.mp3);
     * custom: a file saved by saveSound; channel=true: the "Finished downloads" channel's sound.
     */
    @PluginMethod
    fun playSound(call: PluginCall) {
        val volume = (call.getFloat("volume") ?: 0.7f).coerceIn(0f, 1f)
        try {
            player?.release()
            player = MediaPlayer().apply {
                setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                val asset = call.getString("asset")
                val custom = call.getString("custom")
                when {
                    asset != null -> context.assets.openFd("public/$asset").use { setDataSource(it.fileDescriptor, it.startOffset, it.length) }
                    custom != null -> setDataSource(File(soundDir(), File(custom).name).path)
                    else -> setDataSource(context, channelSound())
                }
                setVolume(volume, volume)
                setOnCompletionListener { it.release(); if (player === it) player = null }
                prepare()
                start()
            }
            call.resolve()
        } catch (e: Throwable) {
            call.reject("Could not play the sound.")
        }
    }

    private fun soundDir() = File(context.filesDir, "sounds").apply { mkdirs() }

    private fun channelSound(): Uri =
        (if (Build.VERSION.SDK_INT >= 26) context.getSystemService(NotificationManager::class.java).getNotificationChannel(DownloadService.CHANNEL_DONE)?.sound else null)
            ?: Settings.System.DEFAULT_NOTIFICATION_URI

    /** Stores a picked custom sound (base64 data) as sounds/<name>, replacing the previous one of that kind ("done-" / "error-"). */
    @PluginMethod
    fun saveSound(call: PluginCall) {
        val name = File(call.getString("name") ?: "").name
        val kind = name.substringBefore('-')
        if (kind !in listOf("done", "error")) return call.reject("Invalid sound name.")
        scope.launch {
            try {
                soundDir().listFiles { f -> f.name.startsWith("$kind-") }?.forEach { it.delete() }
                File(soundDir(), name).writeBytes(Base64.decode(call.getString("data") ?: "", Base64.DEFAULT))
                call.resolve()
            } catch (e: Throwable) {
                call.reject("Could not save the sound.")
            }
        }
    }

    /** Deletes the stored custom sound of a kind ("done" / "error"). */
    @PluginMethod
    fun removeSound(call: PluginCall) {
        val kind = call.getString("kind")
        if (kind !in listOf("done", "error")) return call.reject("Invalid sound kind.")
        soundDir().listFiles { f -> f.name.startsWith("$kind-") }?.forEach { it.delete() }
        call.resolve()
    }

    /** Opens Android's settings for the "Finished downloads" channel, where its sound can be changed (Android 8+). */
    @PluginMethod
    fun openSoundSettings(call: PluginCall) {
        if (Build.VERSION.SDK_INT < 26) return call.reject("Not supported before Android 8.")
        context.startActivity(Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            .putExtra(Settings.EXTRA_CHANNEL_ID, DownloadService.CHANNEL_DONE)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        call.resolve()
    }

    /**
     * Replaces an older yt-dlp with the one in this APK (init unpacks it only when there is none) and notes its
     * version where youtubedl-android keeps it. Without a file a noted version came from a backup of another phone.
     */
    private fun refreshYtDlp() {
        val prefs = context.getSharedPreferences("youtubedl-android", Context.MODE_PRIVATE)
        val dir = File(context.noBackupFilesDir, "youtubedl-android/yt-dlp")
        val shipped = context.getString(R.string.ytdlp_version)
        if (File(dir, "yt-dlp").exists() && (prefs.getString("dlpVersion", null) ?: "") >= shipped) return
        dir.deleteRecursively()
        prefs.edit().putString("dlpVersion", shipped).putString("dlpVersionName", "yt-dlp $shipped").apply()
    }

    // Unpacking Python and ffmpeg takes a few seconds on first launch, so it happens once, in the background.
    private fun ensureInit(): Deferred<Unit> = synchronized(this) {
        ready ?: scope.async {
            refreshYtDlp()
            YoutubeDL.getInstance().init(context)
            FFmpeg.getInstance().init(context)
        }.also { ready = it }
    }

    @PluginMethod
    fun init(call: PluginCall) {
        scope.launch {
            try {
                ensureInit().await()
                call.resolve(JSObject().put("version", YoutubeDL.getInstance().versionName(context)).put("workDir", workDir().absolutePath)
                    .put("needsFolder", Build.VERSION.SDK_INT < 29)) // VideoFilesPlugin.publish
            } catch (e: Throwable) {
                call.reject(e.message ?: "The download engine could not start.")
            }
        }
    }

    // Held for reading by every yt-dlp run, and for writing while an update takes its file's place: yt-dlp reads its own
    // file while it runs.
    private val engineUse = ReentrantReadWriteLock()
    private val runs = java.util.concurrent.ConcurrentHashMap.newKeySet<String>() // ids of the yt-dlps that run

    /**
     * args: yt-dlp arguments, with "--" before the URL(s). With stream=true every output line
     * (stdout and stderr merged) is sent as a "line" event, like the desktop runner's onLine.
     * Resolves { code, out, err, cancelled }.
     */
    @PluginMethod
    fun run(call: PluginCall) {
        val id = call.getString("id") ?: return call.reject("id is required")
        val args = call.getArray("args")?.toList<String>()?.toMutableList() ?: return call.reject("args are required")
        val stream = call.getBoolean("stream", false) ?: false
        scope.launch {
            var cookies: File? = null
            try {
                ensureInit().await()
                // yt-dlp rewrites its --cookies file on exit: each run gets a copy of its own.
                val jar = args.indexOf("--cookies")
                if (jar >= 0) {
                    val saved = File(args[jar + 1])
                    if (saved.exists()) {
                        cookies = saved.copyTo(File(context.cacheDir, "$RUN_COOKIES$id.txt"), overwrite = true)
                        args[jar + 1] = cookies!!.absolutePath
                    } else repeat(2) { args.removeAt(jar) } // cleared meanwhile
                }
                val sep = args.indexOf("--")
                val request = YoutubeDLRequest(if (sep >= 0) args.subList(sep + 1, args.size) else emptyList())
                request.addCommands(if (sep >= 0) args.subList(0, sep) else args)
                engineUse.readLock().lock()
                runs += id
                val response = try {
                    YoutubeDL.getInstance().execute(request, id, stream) { _, _, line ->
                        if (stream) notifyListeners("line", JSObject().put("id", id).put("line", line))
                    }
                } finally {
                    runs -= id
                    engineUse.readLock().unlock()
                }
                answer(call, JSObject().put("code", response.exitCode).put("out", response.out).put("err", response.err))
            } catch (e: YoutubeDL.CanceledException) {
                answer(call, JSObject().put("code", -1).put("cancelled", true))
            } catch (e: Throwable) {
                // A non-zero exit lands here; the message holds yt-dlp's error output.
                answer(call, JSObject().put("code", 1).put("err", e.message ?: ""))
            } finally {
                cookies?.delete()
            }
        }
    }

    @PluginMethod
    fun cancel(call: PluginCall) {
        call.getString("id")?.let {
            YoutubeDL.getInstance().destroyProcessById(it)
            ffmpegs.remove(it)?.destroy()
            musics[it]?.cancel()
        }
        call.resolve()
    }

    private val ffmpegs = java.util.concurrent.ConcurrentHashMap<String, Process>()
    private val musics = java.util.concurrent.ConcurrentHashMap<String, MusicRemover>()

    /**
     * Remove music's model step (MusicRemover): raw 44.1 kHz stereo float32 input, the voices written to output;
     * "P|<0..1>" goes out as "line" events. Resolves { code, err, cancelled }; a failed run deletes output.
     */
    @PluginMethod
    fun removeMusic(call: PluginCall) {
        val id = call.getString("id") ?: return call.reject("id is required")
        val input = File(call.getString("input") ?: return call.reject("input is required"))
        val output = File(call.getString("output") ?: return call.reject("output is required"))
        val reset = call.getBoolean("reset", true) ?: true
        val job = MusicRemover(context).also { musics[id] = it }
        scope.launch {
            try {
                job.run(input, output, reset) { p -> notifyListeners("line", JSObject().put("id", id).put("line", "P|$p")) }
                answer(call, JSObject().put("code", if (job.cancelled) 1 else 0).put("cancelled", job.cancelled))
            } catch (e: Throwable) {
                output.delete()
                answer(call, JSObject().put("code", 1).put("err", e.message ?: e.toString()).put("cancelled", job.cancelled))
            } finally {
                musics.remove(id)
            }
        }
    }

    /** Asks a running ffmpeg to end its file properly, as the key "q" does (a live stream's recording). */
    @PluginMethod
    fun stop(call: PluginCall) {
        ffmpegs[call.getString("id")]?.let { p -> runCatching { p.outputStream.write('q'.code); p.outputStream.flush() } }
        call.resolve()
    }

    // Small text files of the work folder (subtitles).
    private fun workFile(call: PluginCall) = File(call.getString("path") ?: "").takeIf { it.canonicalPath.startsWith(workDir().canonicalPath + File.separator) }

    @PluginMethod
    fun readText(call: PluginCall) {
        val file = workFile(call) ?: return call.reject("path is required")
        scope.launch { runCatching { file.readText() }.fold({ call.resolve(JSObject().put("text", it)) }, { call.reject("The file could not be read.") }) }
    }

    @PluginMethod
    fun writeText(call: PluginCall) {
        val file = workFile(call) ?: return call.reject("path is required")
        scope.launch { runCatching { file.writeText(call.getString("text") ?: "") }.fold({ call.resolve() }, { call.reject("The file could not be written.") }) }
    }

    @PluginMethod
    fun removeFile(call: PluginCall) {
        workFile(call)?.delete()
        call.resolve()
    }

    /**
     * Settings > Sign-in cookies > Sign in: the site's own page (url) in SignInActivity. signedIn: a pattern for the name of
     * the cookie that says so, or none for a site where the user says it with Done. Resolves { cookies: { host: "a=b; c=d" } },
     * or {} when it was closed before that.
     */
    @PluginMethod
    fun signIn(call: PluginCall) {
        val intent = Intent(context, SignInActivity::class.java)
        for (key in listOf("url", "site", "signedIn")) intent.putExtra(key, call.getString(key))
        startActivityForResult(call, intent, "signedIn")
    }

    @ActivityCallback
    private fun signedIn(call: PluginCall, result: ActivityResult) {
        val cookies = result.data?.getStringExtra("cookies") ?: return call.resolve(JSObject())
        call.resolve(JSObject().put("cookies", JSObject(cookies)))
    }

    /**
     * Runs the engine's ffmpeg (the one yt-dlp uses) with args; stdout lines go out as "line" events.
     * On success tmp (the output) replaces file, otherwise tmp is deleted. Resolves { code, err, cancelled }.
     * live: a recording into file itself, which stays as it is however it ends; resolves { bytes } too.
     */
    @PluginMethod
    fun ffmpeg(call: PluginCall) {
        val id = call.getString("id") ?: return call.reject("id is required")
        val args = call.getArray("args")?.toList<String>() ?: return call.reject("args are required")
        val tmp = File(call.getString("tmp") ?: return call.reject("tmp is required"))
        val file = File(call.getString("file") ?: return call.reject("file is required"))
        val live = call.getBoolean("live", false) ?: false
        scope.launch {
            try {
                ensureInit().await()
                val packages = File(context.noBackupFilesDir, "youtubedl-android/packages")
                // Same binary and library path youtubedl-android gives yt-dlp; stderr is merged into the lines.
                val pb = ProcessBuilder(listOf(File(context.applicationInfo.nativeLibraryDir, "libffmpeg.so").absolutePath) + args).redirectErrorStream(true)
                pb.environment()["LD_LIBRARY_PATH"] = "${packages}/python/usr/lib:${packages}/ffmpeg/usr/lib"
                pb.environment()["TMPDIR"] = context.cacheDir.absolutePath
                fontsFile()?.let { pb.environment()["FONTCONFIG_FILE"] = it.absolutePath }
                val p = pb.start().also { ffmpegs[id] = it }
                val last = ArrayDeque<String>()
                p.inputStream.bufferedReader().forEachLine {
                    last.addLast(it); if (last.size > 20) last.removeFirst()
                    notifyListeners("line", JSObject().put("id", id).put("line", it))
                }
                val code = p.waitFor()
                val cancelled = ffmpegs.remove(id) == null
                if (live) return@launch answer(call, JSObject().put("code", 0).put("cancelled", cancelled).put("bytes", file.length()))
                if (code == 0 && !cancelled) file.parentFile?.mkdirs() // e.g. a slideshow's image folder
                val ok = code == 0 && !cancelled && tmp.renameTo(file)
                if (!ok) tmp.delete()
                answer(call, JSObject().put("code", if (ok) 0 else maxOf(code, 1)).put("err", last.joinToString("\n")).put("cancelled", cancelled))
            } catch (e: Throwable) {
                ffmpegs.remove(id)
                if (!live) tmp.delete()
                answer(call, JSObject().put("code", 1).put("err", e.message ?: ""))
            }
        }
    }

    // Where ffmpeg finds this phone's fonts, for subtitles in the picture (downloader/burn.js). Written once.
    private fun fontsFile(): File? = runCatching {
        File(context.cacheDir, "fonts.conf").also { f ->
            if (!f.exists()) f.writeText("<?xml version=\"1.0\"?><!DOCTYPE fontconfig SYSTEM \"fonts.dtd\"><fontconfig><dir>/system/fonts</dir><cachedir>${context.cacheDir.absolutePath}/fontconfig</cachedir></fontconfig>")
        }
    }.getOrNull()

    // Whether the phone is on Wi-Fi (or a cable), for "Only on Wi-Fi"; a VPN counts as what it runs over.
    private var wifi = true
    private fun isWifi(caps: NetworkCapabilities?) = caps != null && (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) ||
        (caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN) && !caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)))
    private fun tellWifi(on: Boolean) {
        if (on == wifi) return
        wifi = on
        notifyListeners("network", JSObject().put("wifi", on))
    }
    private var watcher: ConnectivityManager.NetworkCallback? = null
    private fun watchNetwork() = runCatching {
        val cm = context.getSystemService(ConnectivityManager::class.java)
        wifi = isWifi(cm.getNetworkCapabilities(cm.activeNetwork))
        watcher = object : ConnectivityManager.NetworkCallback() {
            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) = tellWifi(isWifi(caps))
            override fun onLost(network: Network) = tellWifi(false)
        }.also { cm.registerDefaultNetworkCallback(it) }
    }

    @Volatile private var gone = false

    // What a step ended with, for the page; not once that is gone: it would take the end for a cancel and drop the download.
    private fun answer(call: PluginCall, result: JSObject) { if (!gone) call.resolve(result) }

    // The page is gone (the app was swiped away, or Android starts it anew) though the app itself may run on: what it had started ends,
    // or Resume would run a second one on the same files.
    override fun handleOnDestroy() {
        gone = true
        runs.forEach { YoutubeDL.getInstance().destroyProcessById(it) }
        ffmpegs.keys.forEach { ffmpegs.remove(it)?.destroy() }
        musics.values.forEach { it.cancel() }
        DownloadService.stop(context)
        watcher?.let { runCatching { context.getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(it) } }
        super.handleOnDestroy()
    }

    /** Resolves { wifi }; each change comes as a "network" event with the same. */
    @PluginMethod
    fun network(call: PluginCall) = call.resolve(JSObject().put("wifi", wifi))

    private fun open(url: String) = (URL(url).openConnection() as HttpURLConnection).apply { connectTimeout = 20000; readTimeout = 30000 }

    /**
     * The latest yt-dlp of a channel, downloaded next to the one in use and swapped in at a moment when none runs
     * (youtubedl-android's own update replaces it at once, under a running one). Its version is noted where
     * youtubedl-android keeps it. False when it is the one in use.
     */
    @Synchronized
    private fun renewYtDlp(nightly: Boolean): Boolean {
        val release = JSONObject(open("https://api.github.com/repos/yt-dlp/${if (nightly) "yt-dlp-nightly-builds" else "yt-dlp"}/releases/latest").inputStream.bufferedReader().use { it.readText() })
        val version = release.getString("tag_name")
        val prefs = context.getSharedPreferences("youtubedl-android", Context.MODE_PRIVATE)
        if (prefs.getString("dlpVersion", null) == version) return false
        val assets = release.getJSONArray("assets")
        val asset = (0 until assets.length()).map { assets.getJSONObject(it) }.first { it.getString("name") == "yt-dlp" }
        val dir = File(context.noBackupFilesDir, "youtubedl-android/yt-dlp")
        val part = File(dir, "yt-dlp.new")
        try {
            open(asset.getString("browser_download_url")).inputStream.use { input -> part.outputStream().use { input.copyTo(it) } }
            if (part.length() != asset.getLong("size")) throw Exception("The download was cut short.")
            while (!engineUse.writeLock().tryLock()) Thread.sleep(300) // not lock(): runs started meanwhile would wait behind it
            try {
                if (!part.renameTo(File(dir, "yt-dlp"))) throw Exception("The new version could not be stored.")
                prefs.edit().putString("dlpVersion", version).putString("dlpVersionName", release.optString("name", "yt-dlp $version")).apply()
            } finally {
                engineUse.writeLock().unlock()
            }
        } finally {
            part.delete()
        }
        return true
    }

    /** Updates yt-dlp to the latest release of channel ("stable" or "nightly"); resolves { status, version }. */
    @PluginMethod
    fun update(call: PluginCall) {
        val nightly = call.getString("channel") == "nightly"
        scope.launch {
            try {
                ensureInit().await()
                val renewed = renewYtDlp(nightly)
                call.resolve(JSObject().put("status", if (renewed) "DONE" else "ALREADY_UP_TO_DATE").put("version", YoutubeDL.getInstance().versionName(context)))
            } catch (e: Throwable) {
                call.reject(e.message ?: "Update failed.")
            }
        }
    }

    /** The sign-in cookies (cookies.txt text) as a file for yt-dlp's --cookies; empty text deletes it. Resolves { path }. */
    @PluginMethod
    fun setCookies(call: PluginCall) {
        val file = File(context.filesDir, "cookies.txt")
        val text = call.getString("text") ?: ""
        if (text.isEmpty()) {
            file.delete()
            return call.resolve(JSObject().put("path", ""))
        }
        file.writeText(text)
        call.resolve(JSObject().put("path", file.absolutePath))
    }

    private companion object {
        const val RUN_COOKIES = "cookies-run-"
    }

    // Where yt-dlp writes while downloading (app-specific storage, no permission needed).
    private fun workDir(): File = File(context.getExternalFilesDir(null), "downloads").apply { mkdirs() }
}
