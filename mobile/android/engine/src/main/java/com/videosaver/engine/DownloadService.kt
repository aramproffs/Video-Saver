package com.videosaver.engine

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat

/**
 * Keeps downloads running while the app is in the background or the screen is off: a foreground
 * service with one ongoing notification (title, progress bar, speed, Pause/Resume and Cancel)
 * and a partial wake lock while data is moving. Pause/Cancel taps go back to the app (onAction).
 */
class DownloadService : Service() {
    companion object {
        const val CHANNEL_PROGRESS = "downloads"
        const val CHANNEL_DONE = "finished"
        private const val ID = 1001
        private const val EXTRA_TITLE = "title"
        private const val EXTRA_TEXT = "text"
        private const val EXTRA_PERCENT = "percent"
        private const val EXTRA_PAUSED = "paused"
        private const val EXTRA_PAUSABLE = "pausable"
        private const val EXTRA_CANCELABLE = "cancelable"

        /** Set by the plugin: "pause", "resume" or "cancel" from the notification buttons. */
        var onAction: ((String) -> Unit)? = null
        private var running = false
        private val main = Handler(Looper.getMainLooper())
        private var stopping: Runnable? = null

        fun channels(context: Context) {
            if (Build.VERSION.SDK_INT < 26) return
            val nm = context.getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(NotificationChannel(CHANNEL_PROGRESS, "Downloads in progress", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
            nm.createNotificationChannel(NotificationChannel(CHANNEL_DONE, "Finished downloads", NotificationManager.IMPORTANCE_DEFAULT))
        }

        /**
         * Shows or updates the ongoing notification (starts the service the first time). percent < 0: indeterminate.
         * pausable/cancelable=false leave out Pause/Cancel while the app's own buttons are off.
         * On the main thread, like stop() and the service's own callbacks, so their state never races.
         */
        fun update(context: Context, title: String, text: String, percent: Int, paused: Boolean, pausable: Boolean, cancelable: Boolean) = main.post {
            stopping?.let(main::removeCallbacks) // a download right after the last one keeps the service
            stopping = null
            val intent = Intent(context, DownloadService::class.java)
                .putExtra(EXTRA_TITLE, title).putExtra(EXTRA_TEXT, text).putExtra(EXTRA_PERCENT, percent).putExtra(EXTRA_PAUSED, paused)
                .putExtra(EXTRA_PAUSABLE, pausable).putExtra(EXTRA_CANCELABLE, cancelable)
            if (!running) {
                // Android 12+ refuses this while the app is in the background with no service running: the
                // download then goes on without the notification (a throw here would close the app).
                running = runCatching { androidx.core.content.ContextCompat.startForegroundService(context, intent) }.isSuccess
            } else {
                NotificationManagerCompat.from(context).apply {
                    if (areNotificationsEnabled()) notify(ID, build(context, title, text, percent, paused, pausable, cancelable))
                }
                runCatching { context.startService(intent.setAction("wake")) } // keeps the wake lock in step with paused/active
            }
        }

        // A few seconds later, so the next download in Up next (which may start in the background) keeps the
        // running service: Android 12+ would not let the app start it again from there.
        fun stop(context: Context) = main.post {
            val app = context.applicationContext
            stopping?.let(main::removeCallbacks)
            stopping = Runnable {
                stopping = null
                running = false
                app.stopService(Intent(app, DownloadService::class.java))
            }.also { main.postDelayed(it, 3000) }
        }

        private fun action(context: Context, name: String, label: String) = NotificationCompat.Action(
            0, label, PendingIntent.getService(context, name.hashCode(), Intent(context, DownloadService::class.java).setAction(name), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        )

        fun openApp(context: Context): PendingIntent? = context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
            PendingIntent.getActivity(context, 0, it.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }

        fun build(context: Context, title: String, text: String, percent: Int, paused: Boolean, pausable: Boolean, cancelable: Boolean) =
            NotificationCompat.Builder(context, CHANNEL_PROGRESS)
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle(title)
                .setContentText(text)
                .setOnlyAlertOnce(true)
                .setOngoing(true)
                .setSilent(true)
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
                .setProgress(100, percent.coerceIn(0, 100), percent < 0 && !paused)
                .setContentIntent(openApp(context))
                .apply {
                    if (paused) addAction(action(context, "resume", "Resume")) else if (pausable) addAction(action(context, "pause", "Pause"))
                    if (cancelable) addAction(action(context, "cancel", "Cancel"))
                }
                .build()
    }

    private var wakeLock: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (val a = intent?.action) {
            "pause", "resume", "cancel" -> onAction?.invoke(a)
            else -> {
                val paused = intent?.getBooleanExtra(EXTRA_PAUSED, false) ?: false
                if (a == null) {
                    channels(this)
                    val n = build(
                        this, intent?.getStringExtra(EXTRA_TITLE) ?: "Downloading", intent?.getStringExtra(EXTRA_TEXT) ?: "", intent?.getIntExtra(EXTRA_PERCENT, -1) ?: -1, paused,
                        intent?.getBooleanExtra(EXTRA_PAUSABLE, true) ?: true, intent?.getBooleanExtra(EXTRA_CANCELABLE, true) ?: true
                    )
                    val type = if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0
                    // Refused (say, Android 15's daily limit is used up): no notification, rather than a crash.
                    if (runCatching { ServiceCompat.startForeground(this, ID, n, type) }.isFailure) {
                        running = false
                        stopSelf()
                        return START_NOT_STICKY
                    }
                }
                holdWakeLock(!paused)
            }
        }
        return START_NOT_STICKY
    }

    // The CPU may sleep with the screen off; a partial wake lock keeps the download moving (released when paused or done).
    private fun holdWakeLock(hold: Boolean) {
        if (hold && wakeLock?.isHeld != true) {
            wakeLock = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MediaSaver:download").apply { acquire(6 * 60 * 60 * 1000L) }
        } else if (!hold) {
            wakeLock?.takeIf { it.isHeld }?.release()
        }
    }

    override fun onDestroy() {
        wakeLock?.takeIf { it.isHeld }?.release()
        running = false
        super.onDestroy()
    }

    // Android 15 ends a data sync service after 6 hours a day; it must stop at once, or the app is closed.
    override fun onTimeout(startId: Int, fgsType: Int) {
        running = false
        stopSelf()
    }

    // The app was swiped away from the recent apps: the page that ran its downloads is gone, so the
    // notification and the wake lock go too (an unfinished download shows Resume next time).
    override fun onTaskRemoved(rootIntent: Intent?) {
        running = false
        stopSelf()
        super.onTaskRemoved(rootIntent)
    }
}
