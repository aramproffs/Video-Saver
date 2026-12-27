package com.videosaver.engine

import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Links coming into the app: text shared from another app (share sheet) as a "link" event, and "Paste link" on the app
 * icon's menu (res/xml/shortcuts.xml) as a "paste" event; both are kept until the page listens.
 */
@CapacitorPlugin(name = "VideoShare")
class VideoSharePlugin : Plugin() {
    override fun load() {
        // Opened again from the recent apps, Android hands over the old share a second time: that link was handled.
        activity?.intent?.takeIf { it.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0 }?.let { handle(it) }
    }

    override fun handleOnNewIntent(intent: Intent) {
        super.handleOnNewIntent(intent)
        handle(intent)
    }

    private fun handle(intent: Intent) {
        if (intent.action == "app.videosaver.android.PASTE") return notifyListeners("paste", JSObject(), true)
        val text = when (intent.action) {
            Intent.ACTION_SEND -> intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString() // styled text is no String
            else -> null
        } ?: return
        notifyListeners("link", JSObject().put("text", text), true)
    }

    /** Text on the clipboard, for the Paste button: Android's WebView does not let the page read it. */
    @PluginMethod
    fun readClipboard(call: PluginCall) {
        val clip = (context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).primaryClip
        val text = if (clip != null && clip.itemCount > 0) clip.getItemAt(0).coerceToText(context).toString() else ""
        call.resolve(JSObject().put("text", text))
    }
}
