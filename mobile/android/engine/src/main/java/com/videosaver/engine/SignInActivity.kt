package com.videosaver.engine

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.window.OnBackInvokedDispatcher
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject

/**
 * Signing in to a site on its own page, as main/sign-in.js does on a computer. The bar at the top names the address one
 * types into. For the sites the app knows it closes by itself once the sign-in cookie is there; for one the user added
 * (no signedIn pattern) the button says Done. The cookies of the site go back to the app; the page's own are dropped.
 */
class SignInActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var site: String
    private val main = Handler(Looper.getMainLooper())
    private var ending = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        site = intent.getStringExtra("site") ?: return finish()
        val signedIn = intent.getStringExtra("signedIn")?.let { Regex(it) }
        val jar = CookieManager.getInstance()
        val px = { dp: Int -> TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, dp.toFloat(), resources.displayMetrics).toInt() }
        val address = TextView(this).apply { textSize = 15f; setTextColor(Color.rgb(24, 32, 38)); maxLines = 1; setPadding(px(16), 0, px(8), 0) }
        val done = Button(this).apply {
            text = if (signedIn == null) "Done" else "Close"
            isAllCaps = false
            setOnClickListener { if (signedIn == null) give() else finish() }
        }
        val bar = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = px(56)
            setPadding(0, 0, px(8), 0)
            addView(address, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
            addView(done, LinearLayout.LayoutParams(WRAP_CONTENT, px(48)))
        }
        web = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.userAgentString = settings.userAgentString.replace("; wv", "").replace(Regex(" Version/[\\d.]+"), "") // a plain browser's
            jar.setAcceptCookie(true)
            jar.setAcceptThirdPartyCookies(this, true)
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = request.url.scheme != "https"
                override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) = look(url)
                override fun onPageFinished(view: WebView, url: String?) = look(url)
                private fun look(url: String?) {
                    address.text = Uri.parse(url ?: "").host ?: site
                    if (signedIn == null || ending || cookies().values.none { c -> c.split("; ").any { signedIn.containsMatchIn(it.substringBefore('=')) } }) return
                    ending = true
                    main.postDelayed({ give() }, 2500) // the site sets the others within a moment
                }
            }
        }
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.WHITE)
            addView(bar, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
            addView(web, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        }
        // Clear of the status and navigation bars, and of the keyboard.
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val i = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            v.setPadding(i.left, i.top, i.right, i.bottom)
            WindowInsetsCompat.CONSUMED
        }
        setContentView(root)
        if (Build.VERSION.SDK_INT >= 33) onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { back() }
        // A sign-in from before is gone: someone may want to use another account.
        jar.removeAllCookies { web.loadUrl(intent.getStringExtra("url") ?: "https://$site/") }
    }

    private fun cookies() = listOf(site, "www.$site", "m.$site").mapNotNull { host -> CookieManager.getInstance().getCookie("https://$host/")?.let { host to it } }.toMap()

    private fun give() {
        if (isFinishing) return
        setResult(RESULT_OK, Intent().putExtra("cookies", JSONObject(cookies()).toString()))
        finish()
    }

    private fun back() = if (web.canGoBack()) web.goBack() else finish()

    // Up to Android 15; from 16 on Back comes to the callback that onCreate registers.
    @Deprecated("Deprecated in Java")
    override fun onBackPressed() = back()

    override fun onDestroy() {
        main.removeCallbacksAndMessages(null)
        if (::web.isInitialized) {
            web.destroy()
            CookieManager.getInstance().removeAllCookies(null)
        }
        super.onDestroy()
    }
}
