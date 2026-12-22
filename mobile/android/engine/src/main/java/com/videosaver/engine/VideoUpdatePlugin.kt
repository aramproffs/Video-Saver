package com.videosaver.engine

import android.content.Intent
import android.os.Build
import androidx.core.content.FileProvider
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * Updates for the sideloaded app from the project's GitHub releases (the desktop app has
 * main/updater.js). check() reads the latest release and picks the APK for this phone's CPU;
 * install() downloads that APK into the cache ("progress" events) and opens Android's installer,
 * which only accepts it over this app when it is signed with the same key.
 */
@CapacitorPlugin(name = "VideoUpdate")
class VideoUpdatePlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var apkUrl: String? = null
    @Volatile private var stopped = false
    private val apk get() = File(context.cacheDir, "update.apk")

    /** Resolves { available, version, current, notes } (notes: the release's text, Markdown). */
    @PluginMethod
    fun check(call: PluginCall) {
        scope.launch {
            try {
                apk.delete() // the last update's: the app starts again after it
                val conn = open(LATEST)
                conn.setRequestProperty("Accept", "application/vnd.github+json")
                val release = JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
                val version = release.getString("tag_name").removePrefix("v")
                val current = context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: "0"
                val assets = release.getJSONArray("assets")
                val apks = (0 until assets.length()).map { assets.getJSONObject(it) }.filter { it.getString("name").endsWith(".apk") }
                val apk = Build.SUPPORTED_ABIS.firstNotNullOfOrNull { abi -> apks.find { it.getString("name").contains("-$abi-") } }
                    ?: apks.find { it.getString("name").contains("-universal-") }
                apkUrl = apk?.getString("browser_download_url")
                call.resolve(JSObject().put("available", apk != null && newer(version, current)).put("version", version).put("current", current).put("notes", release.optString("body")))
            } catch (e: Throwable) {
                call.reject(e.message ?: "Could not check for updates.")
            }
        }
    }

    @PluginMethod
    fun install(call: PluginCall) {
        val url = apkUrl ?: return call.reject("No update found.")
        stopped = false
        scope.launch {
            try {
                val file = apk
                val conn = open(url) // GitHub redirects to its file host (https)
                val total = conn.contentLengthLong
                conn.inputStream.use { input ->
                    file.outputStream().use { out ->
                        val buf = ByteArray(64 * 1024)
                        var done = 0L
                        var last = -2
                        while (true) {
                            val n = input.read(buf)
                            if (n < 0) break
                            if (stopped) throw Exception("Canceled.")
                            out.write(buf, 0, n)
                            done += n
                            val percent = if (total > 0) (done * 100 / total).toInt() else -1
                            if (percent != last) notifyListeners("progress", JSObject().put("percent", percent)).also { last = percent }
                        }
                    }
                }
                if (stopped) throw Exception("Canceled.")
                val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
                context.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
                call.resolve()
            } catch (e: Throwable) {
                call.reject(e.message ?: "Could not download the update.")
            }
        }
    }

    /** Stops install()'s download: the installer does not open. */
    @PluginMethod
    fun cancel(call: PluginCall) {
        stopped = true
        call.resolve()
    }

    // Timeouts: a stalled connection fails instead of leaving the progress standing still for good.
    private fun open(url: String) = (URL(url).openConnection() as HttpURLConnection).apply { connectTimeout = 20000; readTimeout = 30000 }

    private companion object {
        const val LATEST = "https://api.github.com/repos/aramproffs/Video-Saver/releases/latest"

        /** "0.10.0" is newer than "0.9.1": compares the numbers part by part. */
        fun newer(a: String, b: String): Boolean {
            val x = a.split('.').map { it.toIntOrNull() ?: 0 }
            val y = b.split('.').map { it.toIntOrNull() ?: 0 }
            for (i in 0 until maxOf(x.size, y.size)) {
                val d = x.getOrElse(i) { 0 } - y.getOrElse(i) { 0 }
                if (d != 0) return d > 0
            }
            return false
        }
    }
}
