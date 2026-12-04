package com.videosaver.engine

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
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

        /** Set by the plugin: "pause", "resume" or "cancel" from the notification buttons. */
        var onAction: ((String) -> Unit)? = null
        private var running = false

        fun channels(context: Context) {
            if (Build.VERSION.SDK_INT < 26) return
            val nm = context.getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(NotificationChannel(CHANNEL_PROGRESS, "Downloads in progress", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
            nm.createNotificationChannel(NotificationChannel(CHANNEL_DONE, "Finished downloads", NotificationManager.IMPORTANCE_DEFAULT))
        }

        /** Shows or updates the ongoing notification (starts the service the first time). percent < 0: indeterminate. */
        fun update(context: Context, title: String, text: String, percent: Int, paused: Boolean) {
            val intent = Intent(context, DownloadService::class.java)
                .putExtra(EXTRA_TITLE, title).putExtra(EXTRA_TEXT, text).putExtra(EXTRA_PERCENT, percent).putExtra(EXTRA_PAUSED, paused)
            if (!running) {
                running = true
                androidx.core.content.ContextCompat.startForegroundService(context, intent)
            } else {
                NotificationManagerCompat.from(context).apply {
                    if (areNotificationsEnabled()) notify(ID, build(context, title, text, percent, paused))
                }
                context.startService(intent.setAction("wake")) // keeps the wake lock in step with paused/active
            }
        }

        fun stop(context: Context) {
            running = false
            context.stopService(Intent(context, DownloadService::class.java))
        }

        private fun action(context: Context, name: String, label: String) = NotificationCompat.Action(
            0, label, PendingIntent.getService(context, name.hashCode(), Intent(context, DownloadService::class.java).setAction(name), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        )

        fun openApp(context: Context): PendingIntent? = context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
            PendingIntent.getActivity(context, 0, it.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }

        fun build(context: Context, title: String, text: String, percent: Int, paused: Boolean) =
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
                .addAction(if (paused) action(context, "resume", "Resume") else action(context, "pause", "Pause"))
                .addAction(action(context, "cancel", "Cancel"))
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
                    val n = build(this, intent?.getStringExtra(EXTRA_TITLE) ?: "Downloading", intent?.getStringExtra(EXTRA_TEXT) ?: "", intent?.getIntExtra(EXTRA_PERCENT, -1) ?: -1, paused)
                    val type = if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0
                    ServiceCompat.startForeground(this, ID, n, type)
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
}
