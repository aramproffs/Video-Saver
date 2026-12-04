package com.videosaver.engine

import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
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
        call.resolve(JSObject().put("enabled", on))
    }

    /** Text on the clipboard, for the Paste button: Android's WebView does not let the page read it. */
    @PluginMethod
    fun readClipboard(call: PluginCall) {
        val clip = (context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).primaryClip
        val text = if (clip != null && clip.itemCount > 0) clip.getItemAt(0).coerceToText(context).toString() else ""
        call.resolve(JSObject().put("text", text))
    }
}
