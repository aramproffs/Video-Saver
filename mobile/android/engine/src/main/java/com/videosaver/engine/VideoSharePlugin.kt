package com.videosaver.engine

import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Links coming into the app: text shared from another app (share sheet), and — only when turned on
 * in Settings — YouTube/TikTok https links opened directly. The link filter lives on the
 * ".OpenLinks" activity alias, which is disabled until the user enables it, so links are never
 * taken over by default. Sends a "link" event (kept until the page listens).
 */
@CapacitorPlugin(name = "VideoShare")
class VideoSharePlugin : Plugin() {
    private val alias get() = ComponentName(context, "${context.packageName}.OpenLinks")

    override fun load() {
        activity?.intent?.let { handle(it) }
    }

    override fun handleOnNewIntent(intent: Intent) {
        super.handleOnNewIntent(intent)
        handle(intent)
    }

    private fun handle(intent: Intent) {
        val text = when (intent.action) {
            Intent.ACTION_SEND -> intent.getStringExtra(Intent.EXTRA_TEXT)
            Intent.ACTION_VIEW -> intent.dataString
            else -> null
        } ?: return
        notifyListeners("link", JSObject().put("text", text), true)
    }

    @PluginMethod
    fun getLinkHandling(call: PluginCall) {
        val state = context.packageManager.getComponentEnabledSetting(alias)
        call.resolve(JSObject().put("enabled", state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED))
    }

    @PluginMethod
    fun setLinkHandling(call: PluginCall) {
        val on = call.getBoolean("enabled", false) ?: false
        context.packageManager.setComponentEnabledSetting(
            alias,
            if (on) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
            PackageManager.DONT_KILL_APP,
        )
        // Android 12+ opens web links only in an app the user approved for those sites: its "Open by default"
        // page opens, where they are added (settings=true: the page says how).
        val settings = on && Build.VERSION.SDK_INT >= 31 && runCatching {
            context.startActivity(Intent(Settings.ACTION_APP_OPEN_BY_DEFAULT_SETTINGS, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }.isSuccess
        call.resolve(JSObject().put("enabled", on).put("settings", settings))
    }

    /** Text on the clipboard, for the Paste button: Android's WebView does not let the page read it. */
    @PluginMethod
    fun readClipboard(call: PluginCall) {
        val clip = (context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).primaryClip
        val text = if (clip != null && clip.itemCount > 0) clip.getItemAt(0).coerceToText(context).toString() else ""
        call.resolve(JSObject().put("text", text))
    }
}
