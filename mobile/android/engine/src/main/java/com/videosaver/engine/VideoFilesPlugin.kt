package com.videosaver.engine

import android.app.Activity
import android.content.ContentUris
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import androidx.activity.result.ActivityResult
import androidx.documentfile.provider.DocumentFile
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * Android storage for finished downloads (scoped storage, no legacy permissions):
 * Downloads/Media Saver through MediaStore, or a folder picked with the system picker (SAF).
 * yt-dlp works in app-specific storage; publish() moves the result out when it is done.
 */
@CapacitorPlugin(name = "VideoFiles")
class VideoFilesPlugin : Plugin() {
    private val io = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val subfolder = "Media Saver" // files saved under the old name stay in Downloads/Video Saver
    private val workDir get() = File(context.getExternalFilesDir(null), "downloads").apply { mkdirs() }
    private val thumbDir get() = File(context.filesDir, "thumbs").apply { mkdirs() }

    private fun mimeOf(name: String) = when (name.substringAfterLast('.', "").lowercase()) {
        "mp4" -> "video/mp4"; "webm" -> "video/webm"; "mkv" -> "video/x-matroska"
        "mp3" -> "audio/mpeg"; "m4a" -> "audio/mp4"; "jpg", "jpeg" -> "image/jpeg"; "png" -> "image/png"
        "srt" -> "application/x-subrip"; else -> "application/octet-stream"
    }

    private fun background(call: PluginCall, block: () -> JSObject?) = io.launch {
        try {
            val r = block()
            if (r != null) call.resolve(r) else call.resolve()
        } catch (e: Exception) {
            call.reject(e.message ?: "File operation failed.")
        }
    }

    /**
     * Moves a finished download (and its .jpg/.srt saved next to it) out of the work folder.
     * folder: a picked SAF folder, or null for Downloads/Media Saver. If the name is taken Android
     * adds " (1)". Resolves { uri, name, file, size } for the main file.
     */
    @PluginMethod
    fun publish(call: PluginCall) = background(call) {
        val src = File(call.getString("path") ?: throw Exception("path is required"))
        val folder = call.getString("folder")
        if (folder == null && Build.VERSION.SDK_INT < 29) throw Exception("Choose a save folder first.")
        if (src.isDirectory) return@background publishFolder(src, folder)
        val base = src.nameWithoutExtension
        val sidecars = src.parentFile?.listFiles { f -> f != src && f.name.startsWith("$base.") && f.extension.lowercase() in setOf("jpg", "srt") }.orEmpty()
        val main = store(src, folder)
        // Named after the saved file, which may have become "name (1)": players, Rename and Delete find them by it.
        val saved = main.getString("name")!!.substringBeforeLast('.')
        sidecars.forEach { store(it, folder, name = saved + it.name.substring(base.length)) }
        main
    }

    /**
     * A folder of slideshow images: each image into a subfolder of the same name. Resolves the first
     * image's uri, every image's uri (uris), the folder's readable path (file) and the total size.
     */
    private fun publishFolder(src: File, folder: String?): JSObject {
        val files = src.listFiles()?.filter { it.isFile }?.sortedBy { it.name }.orEmpty()
        if (files.isEmpty()) throw Exception("Nothing was downloaded.")
        // Another post with the same title gets "name (1)" instead of sharing the folder.
        var name = src.name
        var n = 1
        while (folderExists(name, folder)) name = "${src.name} (${n++})"
        // A picked folder gets a real subfolder; in Downloads, MediaStore makes it from the relative path.
        val target = folder?.let {
            val dir = DocumentFile.fromTreeUri(context, Uri.parse(it)) ?: throw Exception("The save folder is no longer available. Choose another folder.")
            dir.createDirectory(name)?.uri?.toString() ?: throw Exception("Cannot write to the save folder. Choose another folder.")
        }
        val size = files.sumOf { it.length() }
        val saved = files.map { store(it, target, if (target == null) name else null) }
        src.delete()
        val path = if (folder != null) "${folderLabel(folder)}/$name" else "${Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)}/$subfolder/$name"
        val uris = JSArray().apply { saved.forEach { put(it.getString("uri")) } }
        return JSObject().put("uri", saved.first().getString("uri")).put("uris", uris).put("name", name).put("file", path).put("size", size)
    }

    // Whether the save folder (a picked folder, or Downloads/Media Saver) already has this subfolder.
    private fun folderExists(name: String, folder: String?): Boolean =
        if (folder != null) DocumentFile.fromTreeUri(context, Uri.parse(folder))?.findFile(name) != null
        else if (Build.VERSION.SDK_INT < 29) false
        else context.contentResolver.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI, arrayOf(MediaStore.MediaColumns._ID), "${MediaStore.MediaColumns.RELATIVE_PATH}=?", arrayOf("${Environment.DIRECTORY_DOWNLOADS}/$subfolder/$name/"), null)?.use { it.count > 0 } ?: false

    // sub: a subfolder of Downloads/Media Saver (slideshow images).
    private fun store(src: File, folder: String?, sub: String? = null, name: String = src.name): JSObject {
        val mime = mimeOf(name)
        val resolver = context.contentResolver
        // A copy that fails (storage full) leaves no broken file behind.
        fun copyTo(uri: Uri) = try {
            resolver.openOutputStream(uri)!!.use { out -> src.inputStream().use { it.copyTo(out) } }
        } catch (e: Exception) {
            runCatching { if (folder != null) DocumentsContract.deleteDocument(resolver, uri) else resolver.delete(uri, null, null) }
            throw Exception(if (src.length() > 0 && e.message?.contains("ENOSPC") == true) "Not enough disk space in the save folder." else e.message ?: "Cannot write to the save folder. Choose another folder.")
        }
        val result = if (folder != null) {
            val dir = DocumentFile.fromTreeUri(context, Uri.parse(folder)) ?: throw Exception("The save folder is no longer available. Choose another folder.")
            val doc = dir.createFile(mime, name) ?: throw Exception("Cannot write to the save folder. Choose another folder.")
            copyTo(doc.uri)
            val saved = doc.name ?: name
            JSObject().put("uri", doc.uri.toString()).put("name", saved).put("file", "${folderLabel(folder)}/$saved")
        } else if (Build.VERSION.SDK_INT < 29) {
            throw Exception("Choose a save folder first.")
        } else {
            val dir = if (sub != null) "$subfolder/$sub" else subfolder
            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                put(MediaStore.MediaColumns.MIME_TYPE, mime)
                put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/$dir")
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: throw Exception("Cannot write to Downloads.")
            copyTo(uri)
            resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
            val saved = displayName(uri) ?: name
            val path = "${Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)}/$dir/$saved"
            JSObject().put("uri", uri.toString()).put("name", saved).put("file", path)
        }
        result.put("size", src.length())
        src.delete()
        return result
    }

    private fun displayName(uri: Uri): String? =
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }

    // Opening the file (not just asking MediaStore) also catches files deleted in a file manager.
    private fun sizeOf(uri: Uri): Long? = try {
        context.contentResolver.openFileDescriptor(uri, "r")?.use { it.statSize }
    } catch (e: Exception) {
        null
    }

    /** uris: saved files. Resolves { files: [{ uri, exists, size }] } so the history can mark missing files. */
    @PluginMethod
    fun stat(call: PluginCall) = background(call) {
        val out = JSArray()
        call.getArray("uris")?.toList<String>().orEmpty().forEach { u ->
            val size = sizeOf(Uri.parse(u))
            out.put(JSObject().put("uri", u).put("exists", size != null).put("size", size ?: 0))
        }
        JSObject().put("files", out)
    }

    /** Renames a saved file and its subtitles saved next to it (as delete finds them); resolves { uri, name, file }. */
    @PluginMethod
    fun rename(call: PluginCall) = background(call) {
        val uri = Uri.parse(call.getString("uri"))
        val wanted = call.getString("name") ?: throw Exception("Enter a file name.")
        val resolver = context.contentResolver
        if (DocumentsContract.isDocumentUri(context, uri) && uri.authority != MediaStore.AUTHORITY) {
            val old = DocumentFile.fromSingleUri(context, uri)?.name
            val renamed = DocumentsContract.renameDocument(resolver, uri, wanted) ?: throw Exception("Could not rename the file.")
            val name = displayName(renamed) ?: wanted
            if (old != null) runCatching {
                val folder = DocumentsContract.buildTreeDocumentUri(uri.authority, DocumentsContract.getTreeDocumentId(uri))
                DocumentFile.fromTreeUri(context, folder)?.listFiles()?.filter { isSubtitle(it.name, old) }?.forEach { it.renameTo(subtitleName(it.name!!, old, name)) }
            }
            JSObject().put("uri", renamed.toString()).put("name", name)
        } else {
            val (old, dir) = if (Build.VERSION.SDK_INT >= 29) resolver.query(uri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.RELATIVE_PATH), null, null, null)
                ?.use { if (it.moveToFirst()) it.getString(0) to it.getString(1) else null } ?: (null to null) else (null to null)
            val values = ContentValues().apply { put(MediaStore.MediaColumns.DISPLAY_NAME, wanted) }
            if (resolver.update(uri, values, null, null) == 0) throw Exception("Could not rename the file.")
            val name = displayName(uri) ?: wanted
            if (old != null && dir != null) runCatching {
                val rows = MediaStore.Downloads.EXTERNAL_CONTENT_URI
                resolver.query(rows, arrayOf(MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME), "${MediaStore.MediaColumns.RELATIVE_PATH}=?", arrayOf(dir), null)?.use { c ->
                    while (c.moveToNext()) if (isSubtitle(c.getString(1), old)) {
                        resolver.update(ContentUris.withAppendedId(rows, c.getLong(0)), ContentValues().apply { put(MediaStore.MediaColumns.DISPLAY_NAME, subtitleName(c.getString(1), old, name)) }, null, null)
                    }
                }
            }
            JSObject().put("uri", uri.toString()).put("name", name)
        }
    }

    // A subtitle's name after its video's rename: "<old>.en.srt" -> "<new>.en.srt".
    private fun subtitleName(srt: String, oldFile: String, newFile: String) = newFile.substringBeforeLast('.') + srt.substring(oldFile.substringBeforeLast('.').length)

    /** Deletes a saved file and its subtitles saved next to it (the app's own confirm dialog has asked first). */
    @PluginMethod
    fun delete(call: PluginCall) = background(call) {
        val uri = Uri.parse(call.getString("uri"))
        val resolver = context.contentResolver
        if (sizeOf(uri) == null) return@background null // gone already (one image of a slideshow deleted in the gallery)
        if (DocumentsContract.isDocumentUri(context, uri) && uri.authority != MediaStore.AUTHORITY) {
            val name = DocumentFile.fromSingleUri(context, uri)?.name
            DocumentsContract.deleteDocument(resolver, uri)
            // Downloads go straight into the picked folder, so its other files are the siblings. The folder is the
            // tree's root (fromTreeUri on the file's own uri would list the file, not its folder).
            if (name != null) runCatching {
                val folder = DocumentsContract.buildTreeDocumentUri(uri.authority, DocumentsContract.getTreeDocumentId(uri))
                DocumentFile.fromTreeUri(context, folder)?.listFiles()?.filter { isSubtitle(it.name, name) }?.forEach { it.delete() }
            }
        } else if (Build.VERSION.SDK_INT >= 29) {
            val (name, dir) = resolver.query(uri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.RELATIVE_PATH), null, null, null)
                ?.use { if (it.moveToFirst()) it.getString(0) to it.getString(1) else null } ?: (null to null)
            resolver.delete(uri, null, null)
            if (name != null && dir != null) {
                val rows = MediaStore.Downloads.EXTERNAL_CONTENT_URI
                resolver.query(rows, arrayOf(MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME), "${MediaStore.MediaColumns.RELATIVE_PATH}=?", arrayOf(dir), null)?.use { c ->
                    while (c.moveToNext()) if (isSubtitle(c.getString(1), name)) resolver.delete(ContentUris.withAppendedId(rows, c.getLong(0)), null, null)
                }
            }
        } else resolver.delete(uri, null, null)
        null
    }

    // "<name>.<lang>.srt" (or "<name>.srt") saved with the video "<name>.<ext>"; a saved image or MP3 has none
    // (the .srt of a video with the same name stays).
    private fun isSubtitle(candidate: String?, file: String): Boolean {
        if (candidate == null || listOf(".jpg", ".png", ".mp3").any { file.endsWith(it, ignoreCase = true) }) return false
        val base = Regex.escape(file.substringBeforeLast('.'))
        return Regex("^$base(\\.[^.]+)?\\.srt$", RegexOption.IGNORE_CASE).matches(candidate)
    }

    /** Opens a saved file with the default app for its type (player, gallery...). */
    @PluginMethod
    fun open(call: PluginCall) {
        val uri = Uri.parse(call.getString("uri"))
        val intent = Intent(Intent.ACTION_VIEW).setDataAndType(uri, context.contentResolver.getType(uri) ?: mimeOf(call.getString("name") ?: ""))
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            // The default app for the type, or Android's own picker (with "Always") when none is set.
            context.startActivity(intent)
            call.resolve()
        } catch (e: Exception) {
            call.reject("No app can open this file.")
        }
    }

    /** Opens the save folder in a file manager (Downloads/Media Saver, or the picked folder). */
    @PluginMethod
    fun showFolder(call: PluginCall) {
        val folder = call.getString("folder")
        val dir = if (folder != null) DocumentsContract.buildDocumentUriUsingTree(Uri.parse(folder), DocumentsContract.getTreeDocumentId(Uri.parse(folder)))
        else DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:${Environment.DIRECTORY_DOWNLOADS}/$subfolder")
        val attempts = listOf(
            Intent(Intent.ACTION_VIEW).setDataAndType(dir, DocumentsContract.Document.MIME_TYPE_DIR),
            Intent(android.app.DownloadManager.ACTION_VIEW_DOWNLOADS),
        )
        for (intent in attempts) {
            try {
                context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION))
                return call.resolve()
            } catch (_: Exception) {
            }
        }
        call.reject("No file manager could open the folder.")
    }

    /** System folder picker (SAF). Resolves { uri, label }; the permission is kept across restarts. */
    @PluginMethod
    fun pickFolder(call: PluginCall) {
        startActivityForResult(call, Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), "folderPicked")
    }

    @ActivityCallback
    private fun folderPicked(call: PluginCall, result: ActivityResult) {
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) return call.resolve(JSObject())
        context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        call.resolve(JSObject().put("uri", uri.toString()).put("label", folderLabel(uri.toString())))
    }

    // "primary:Movies/Clips" -> "Movies/Clips" (what people see in file managers).
    private fun folderLabel(tree: String): String =
        try { DocumentsContract.getTreeDocumentId(Uri.parse(tree)).substringAfter(':').ifEmpty { "Internal storage" } } catch (e: Exception) { tree }

    private val pickedDir get() = File(context.cacheDir, "picked").apply { mkdirs() }

    /**
     * System file picker for the Files button: a video, picture or sound, copied into app storage (ffmpeg cannot read
     * a content URI), one folder per pick; only the last 3 picks and those in keep (history) are kept. Resolves { path, name, size }, or {} when canceled.
     */
    @PluginMethod
    fun pickFile(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
            .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("video/*", "image/*", "audio/*"))
        startActivityForResult(call, intent, "filePicked")
    }

    @ActivityCallback
    private fun filePicked(call: PluginCall, result: ActivityResult) {
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) return call.resolve(JSObject())
        background(call) {
            // Folders named by time: the last 2 (with this one, 3) stay, and those a history entry still uses (keep).
            val keep = call.getArray("keep")?.toList<String>().orEmpty().toSet()
            pickedDir.listFiles()?.filter { it.name !in keep }?.sortedByDescending { it.name }?.drop(2)?.forEach { it.deleteRecursively() }
            val name = (displayName(uri) ?: "file").replace('/', '_')
            val file = File(File(pickedDir, System.currentTimeMillis().toString()).apply { mkdirs() }, name)
            val input = context.contentResolver.openInputStream(uri) ?: throw Exception("The file could not be opened.")
            input.use { i -> file.outputStream().use { i.copyTo(it) } }
            JSObject().put("path", file.absolutePath).put("name", name).put("size", file.length())
        }
    }

    /** Saves url to path (a slide, a sound, a channel picture) with the given request headers. Resolves { size }. */
    @PluginMethod
    fun download(call: PluginCall) = background(call) {
        val file = File(call.getString("path") ?: throw Exception("path is required"))
        val conn = URL(call.getString("url") ?: throw Exception("url is required")).openConnection() as HttpURLConnection
        conn.connectTimeout = 20000
        conn.readTimeout = 60000
        call.getObject("headers")?.let { h -> h.keys().forEach { conn.setRequestProperty(it, h.getString(it)) } }
        try {
            if (conn.responseCode !in 200..299) throw Exception("HTTP ${conn.responseCode}")
            file.parentFile?.mkdirs()
            conn.inputStream.use { input -> file.outputStream().use { input.copyTo(it) } }
        } finally {
            conn.disconnect()
        }
        JSObject().put("size", file.length())
    }

    /** Copies a thumbnail into app storage for the history list (works offline). Resolves { path }. */
    @PluginMethod
    fun saveThumb(call: PluginCall) = background(call) {
        val file = File(thumbDir, "${call.getString("id")}.jpg")
        val url = call.getString("url") ?: throw Exception("url is required")
        // A file on this device: its picture as a data: URL (downloader/local-file.js).
        if (url.startsWith("data:image/jpeg;base64,")) file.writeBytes(Base64.decode(url.substringAfter(','), Base64.DEFAULT))
        else {
            // Timeouts: a stalled server must not hold the finished download (the default waits forever).
            val conn = URL(url).openConnection().apply { connectTimeout = 20000; readTimeout = 20000 }
            conn.inputStream.use { input -> file.outputStream().use { input.copyTo(it) } }
        }
        JSObject().put("path", file.absolutePath)
    }

    /** Deletes thumbnails no history entry uses (keep: file names). */
    @PluginMethod
    fun pruneThumbs(call: PluginCall) = background(call) {
        val keep = call.getArray("keep")?.toList<String>().orEmpty().toSet()
        thumbDir.listFiles()?.filter { it.name !in keep }?.forEach { it.delete() }
        null
    }

    /** Empties the work folder except files of paused/interrupted downloads (keep: name markers). */
    @PluginMethod
    fun cleanWork(call: PluginCall) = background(call) {
        val keep = call.getArray("keep")?.toList<String>().orEmpty()
        workDir.listFiles()?.filter { f -> keep.none { f.name.contains(it) } }?.forEach { it.deleteRecursively() }
        null
    }
}
