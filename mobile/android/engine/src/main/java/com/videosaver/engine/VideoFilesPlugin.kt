package com.videosaver.engine

import android.app.Activity
import android.content.ClipData
import android.content.ContentUris
import android.content.ContentValues
import android.content.Intent
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.StrictMode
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
import java.nio.ByteBuffer
import java.util.concurrent.Callable
import java.util.concurrent.Executors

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
        "mp3" -> "audio/mpeg"; "m4a" -> "audio/mp4"; "jpg", "jpeg" -> "image/jpeg"; "png" -> "image/png"; "gif" -> "image/gif"; "txt" -> "text/plain"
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
     * Moves a finished download (and, with srt, the subtitles saved next to it) out of the work folder.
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
        val sidecars = if (call.getBoolean("srt", false) == true) src.parentFile?.listFiles { f -> isSubtitle(f.name, src.name) }.orEmpty() else emptyArray()
        val main = store(src, folder)
        // Named after the saved file, which may have become "name (1)": players, Rename and Delete find them by it.
        val saved = main.getString("name")!!.substringBeforeLast('.')
        // The video is there now: subtitles that cannot be saved must not make it a failed download without a row.
        sidecars.forEach { runCatching { store(it, folder, name = saved + it.name.substring(base.length)) } }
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
        // All or none: a full storage halfway leaves the images here for Retry, and no half-filled folder there.
        val saved = mutableListOf<JSObject>()
        try {
            files.forEach { saved += store(it, target, if (target == null) name else null, keep = true) }
        } catch (e: Exception) {
            saved.forEach { s -> runCatching { Uri.parse(s.getString("uri")).let { if (target != null) DocumentsContract.deleteDocument(context.contentResolver, it) else context.contentResolver.delete(it, null, null) } } }
            if (target != null) runCatching { DocumentsContract.deleteDocument(context.contentResolver, Uri.parse(target)) }
            throw e
        }
        src.deleteRecursively()
        val path = if (folder != null) "${folderLabel(folder)}/$name" else "${Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)}/$subfolder/$name"
        val uris = JSArray().apply { saved.forEach { put(it.getString("uri")) } }
        return JSObject().put("uri", saved.first().getString("uri")).put("uris", uris).put("name", name).put("file", path).put("size", size)
    }

    // Whether the save folder (a picked folder, or Downloads/Media Saver) already has this subfolder.
    private fun folderExists(name: String, folder: String?): Boolean =
        if (folder != null) DocumentFile.fromTreeUri(context, Uri.parse(folder))?.findFile(name) != null
        else if (Build.VERSION.SDK_INT < 29) false
        else context.contentResolver.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI, arrayOf(MediaStore.MediaColumns._ID), "${MediaStore.MediaColumns.RELATIVE_PATH}=?", arrayOf("${Environment.DIRECTORY_DOWNLOADS}/$subfolder/$name/"), null)?.use { it.count > 0 } ?: false

    // sub: a subfolder of Downloads/Media Saver (slideshow images). keep: src stays (a copy).
    private fun store(src: File, folder: String?, sub: String? = null, name: String = src.name, keep: Boolean = false): JSObject {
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
        if (!keep) src.delete()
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

    /** uris: saved files. Resolves { files: [{ uri, exists, size }] } so the history can mark missing files; names: each also with its name. */
    @PluginMethod
    fun stat(call: PluginCall) = background(call) {
        val uris = call.getArray("uris")?.toList<String>().orEmpty()
        // Several at once: a history holds up to 500, and each asks another app's provider.
        val pool = Executors.newFixedThreadPool(8)
        val sizes = try {
            uris.map { u -> pool.submit(Callable { sizeOf(Uri.parse(u)) }) }.map { it.get() }
        } finally {
            pool.shutdown()
        }
        val names = call.getBoolean("names", false) == true
        val out = JSArray()
        uris.forEachIndexed { i, u ->
            val file = JSObject().put("uri", u).put("exists", sizes[i] != null).put("size", sizes[i] ?: 0)
            if (names && sizes[i] != null) runCatching { displayName(Uri.parse(u)) }.getOrNull()?.let { file.put("name", it) }
            out.put(file)
        }
        JSObject().put("files", out)
    }

    /** Renames a saved file and its subtitles saved next to it (as delete finds them, but those named in keep); resolves { uri, name, file }. */
    @PluginMethod
    fun rename(call: PluginCall) = background(call) {
        val uri = Uri.parse(call.getString("uri"))
        val wanted = call.getString("name") ?: throw Exception("Enter a file name.")
        val keep = keptOf(call)
        val resolver = context.contentResolver
        if (DocumentsContract.isDocumentUri(context, uri) && uri.authority != MediaStore.AUTHORITY) {
            val old = DocumentFile.fromSingleUri(context, uri)?.name
            if (old == wanted) return@background JSObject().put("uri", uri.toString()).put("name", wanted) // Android would add " (1)"
            val between = if (old.equals(wanted, ignoreCase = true)) DocumentsContract.renameDocument(resolver, uri, nameBetween(wanted)) else null
            val renamed = runCatching { DocumentsContract.renameDocument(resolver, between ?: uri, wanted) }.getOrNull()
            if (renamed == null) {
                if (between != null && old != null) runCatching { DocumentsContract.renameDocument(resolver, between, old) }
                throw Exception("Could not rename the file.")
            }
            val name = displayName(renamed) ?: wanted
            if (old != null) runCatching {
                val folder = DocumentsContract.buildTreeDocumentUri(uri.authority, DocumentsContract.getTreeDocumentId(uri))
                DocumentFile.fromTreeUri(context, folder)?.listFiles()?.filter { isSubtitle(it.name, old) && it.name !in keep }?.forEach { it.renameTo(subtitleName(it.name!!, old, name)) }
            }
            JSObject().put("uri", renamed.toString()).put("name", name)
        } else {
            val (old, dir) = if (Build.VERSION.SDK_INT >= 29) resolver.query(uri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.RELATIVE_PATH), null, null, null)
                ?.use { if (it.moveToFirst()) it.getString(0) to it.getString(1) else null } ?: (null to null) else (null to null)
            fun give(name: String) = resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.DISPLAY_NAME, name) }, null, null)
            val between = old != wanted && old.equals(wanted, ignoreCase = true)
            if (between) give(nameBetween(wanted))
            if (runCatching { give(wanted) }.getOrDefault(0) == 0) {
                if (between && old != null) runCatching { give(old) }
                throw Exception("Could not rename the file.")
            }
            val name = displayName(uri) ?: wanted
            if (old != null && dir != null) runCatching {
                val rows = MediaStore.Downloads.EXTERNAL_CONTENT_URI
                resolver.query(rows, arrayOf(MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME), "${MediaStore.MediaColumns.RELATIVE_PATH}=?", arrayOf(dir), null)?.use { c ->
                    while (c.moveToNext()) if (isSubtitle(c.getString(1), old) && c.getString(1) !in keep) {
                        resolver.update(ContentUris.withAppendedId(rows, c.getLong(0)), ContentValues().apply { put(MediaStore.MediaColumns.DISPLAY_NAME, subtitleName(c.getString(1), old, name)) }, null, null)
                    }
                }
            }
            JSObject().put("uri", uri.toString()).put("name", name)
        }
    }

    /**
     * Renames the folder a slideshow's images are in (uris: the images, path: the folder); " (1)" is added when the name is
     * taken. Resolves { uris, file }: the images' new addresses and the folder's new path.
     */
    @PluginMethod
    fun renameFolder(call: PluginCall) = background(call) {
        val uris = call.getArray("uris").toList<String>().map { Uri.parse(it) }
        val path = call.getString("path") ?: throw Exception("path is required")
        val wanted = call.getString("name") ?: throw Exception("Enter a file name.")
        val resolver = context.contentResolver
        val first = uris.first()
        val above = path.substringBeforeLast('/')
        if (wanted == path.substringAfterLast('/')) return@background JSObject().put("uris", call.getArray("uris")).put("file", path)
        if (DocumentsContract.isDocumentUri(context, first) && first.authority != MediaStore.AUTHORITY) {
            val folder = DocumentsContract.buildDocumentUriUsingTree(first, DocumentsContract.getDocumentId(first).substringBeforeLast('/'))
            val renamed = runCatching { DocumentsContract.renameDocument(resolver, folder, wanted) }.getOrNull() ?: throw Exception("Could not rename the folder.")
            val id = DocumentsContract.getDocumentId(renamed)
            val moved = JSArray()
            uris.forEach { moved.put(DocumentsContract.buildDocumentUriUsingTree(first, "$id/${DocumentsContract.getDocumentId(it).substringAfterLast('/')}").toString()) }
            return@background JSObject().put("uris", moved).put("file", "$above/${displayName(renamed) ?: wanted}")
        }
        if (Build.VERSION.SDK_INT < 29) throw Exception("Could not rename the folder.")
        // MediaStore has no folders: each image moves to the new one, and back when one of them cannot.
        val parent = resolver.query(first, arrayOf(MediaStore.MediaColumns.RELATIVE_PATH), null, null, null)
            ?.use { if (it.moveToFirst()) it.getString(0) else null }?.trimEnd('/')?.substringBeforeLast('/') ?: throw Exception("The file was moved or deleted.")
        val home = File(path).parentFile
        var name = wanted
        var n = 1
        while (folderExists(name, null) || File(home, name).exists()) name = "$wanted (${n++})"
        fun move(uri: Uri, folder: String) = resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.RELATIVE_PATH, "$parent/$folder/") }, null, null)
        val moved = mutableListOf<Uri>()
        try {
            uris.filter { sizeOf(it) != null }.forEach {
                if (move(it, name) == 0) throw Exception("Could not rename the folder.")
                moved += it
            }
        } catch (e: Exception) {
            moved.forEach { runCatching { move(it, path.substringAfterLast('/')) } }
            throw Exception("Could not rename the folder.")
        }
        if (moved.isEmpty()) throw Exception("The file was moved or deleted.")
        File(path).delete() // only when nothing is left in it
        JSObject().put("uris", call.getArray("uris")).put("file", "$above/$name")
    }

    // Where only the capitals change, Android takes both for one name: the file goes over this one.
    private fun nameBetween(wanted: String) = "${wanted.substringBeforeLast('.')} ${System.currentTimeMillis()}.${wanted.substringAfterLast('.')}"

    // A subtitle's name after its video's rename: "<old>.en.srt" -> "<new>.en.srt".
    private fun subtitleName(srt: String, oldFile: String, newFile: String) = newFile.substringBeforeLast('.') + srt.substring(oldFile.substringBeforeLast('.').length)

    // The names of subtitles that are downloads of their own.
    private fun keptOf(call: PluginCall) = call.getArray("keep")?.toList<String>().orEmpty().toSet()

    /** Deletes a saved file and its subtitles saved next to it, but those named in keep (the app's own confirm dialog has asked first). */
    @PluginMethod
    fun delete(call: PluginCall) = background(call) {
        val uri = Uri.parse(call.getString("uri"))
        val keep = keptOf(call)
        val resolver = context.contentResolver
        if (sizeOf(uri) == null) return@background null // gone already (one image of a slideshow deleted in the gallery)
        if (DocumentsContract.isDocumentUri(context, uri) && uri.authority != MediaStore.AUTHORITY) {
            val name = DocumentFile.fromSingleUri(context, uri)?.name
            DocumentsContract.deleteDocument(resolver, uri)
            // Downloads go straight into the picked folder, so its other files are the siblings. The folder is the
            // tree's root (fromTreeUri on the file's own uri would list the file, not its folder).
            if (name != null) runCatching {
                val folder = DocumentsContract.buildTreeDocumentUri(uri.authority, DocumentsContract.getTreeDocumentId(uri))
                DocumentFile.fromTreeUri(context, folder)?.listFiles()?.filter { isSubtitle(it.name, name) && it.name !in keep }?.forEach { it.delete() }
            }
        } else if (Build.VERSION.SDK_INT >= 29) {
            val (name, dir) = resolver.query(uri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.RELATIVE_PATH), null, null, null)
                ?.use { if (it.moveToFirst()) it.getString(0) to it.getString(1) else null } ?: (null to null)
            resolver.delete(uri, null, null)
            if (name != null && dir != null) {
                val rows = MediaStore.Downloads.EXTERNAL_CONTENT_URI
                resolver.query(rows, arrayOf(MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME), "${MediaStore.MediaColumns.RELATIVE_PATH}=?", arrayOf(dir), null)?.use { c ->
                    while (c.moveToNext()) if (isSubtitle(c.getString(1), name) && c.getString(1) !in keep) resolver.delete(ContentUris.withAppendedId(rows, c.getLong(0)), null, null)
                }
            }
        } else resolver.delete(uri, null, null)
        null
    }

    /** Deletes the folder a slideshow's images were in (uri: one of them, path: the folder) when nothing is left in it. */
    @PluginMethod
    fun deleteFolder(call: PluginCall) = background(call) {
        val uri = Uri.parse(call.getString("uri"))
        if (DocumentsContract.isDocumentUri(context, uri) && uri.authority != MediaStore.AUTHORITY) {
            val root = DocumentsContract.getTreeDocumentId(uri)
            val parent = DocumentsContract.getDocumentId(uri).substringBeforeLast('/')
            // Only a folder inside the picked one, never that one.
            if (parent.length > root.length && parent.startsWith(root)) {
                val children = DocumentsContract.buildChildDocumentsUriUsingTree(uri, parent)
                val left = context.contentResolver.query(children, arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID), null, null, null)?.use { it.count } ?: 1
                if (left == 0) DocumentsContract.deleteDocument(context.contentResolver, DocumentsContract.buildDocumentUriUsingTree(uri, parent))
            }
        } else {
            val dir = File(call.getString("path") ?: "")
            val home = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), subfolder)
            if (dir.parentFile == home) dir.delete() // only an empty one
        }
        null
    }

    /**
     * The subtitles saved with a video (uri), for the player: those next to it, and those embedded in it. Resolves
     * { files: [{ code, srt }], tracks: [{ code, cues: [{ start, end, text }] }] }, times in seconds.
     */
    @PluginMethod
    fun subtitles(call: PluginCall) = background(call) {
        val uri = Uri.parse(call.getString("uri"))
        val files = JSArray()
        runCatching { besides(uri) }.getOrDefault(emptyList()).forEach { (code, srt) ->
            runCatching { context.contentResolver.openInputStream(srt)!!.use { it.readBytes().decodeToString() } }.getOrNull()?.let { files.put(JSObject().put("code", code).put("srt", it)) }
        }
        JSObject().put("files", files).put("tracks", runCatching { embedded(uri) }.getOrDefault(JSArray()))
    }

    // The subtitle files next to a saved video: their language and where they are.
    private fun besides(uri: Uri): List<Pair<String, Uri>> {
        val resolver = context.contentResolver
        fun codeOf(srt: String, name: String) = srt.substring(name.substringBeforeLast('.').length).removeSuffix(".srt").removePrefix(".")
        if (DocumentsContract.isDocumentUri(context, uri) && uri.authority != MediaStore.AUTHORITY) {
            val name = displayName(uri) ?: return emptyList()
            val folder = DocumentsContract.buildTreeDocumentUri(uri.authority, DocumentsContract.getTreeDocumentId(uri))
            return DocumentFile.fromTreeUri(context, folder)?.listFiles()?.filter { isSubtitle(it.name, name) }?.map { codeOf(it.name!!, name) to it.uri }.orEmpty()
        }
        if (Build.VERSION.SDK_INT < 29) return emptyList()
        val (name, dir) = resolver.query(uri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.RELATIVE_PATH), null, null, null)
            ?.use { if (it.moveToFirst()) it.getString(0) to it.getString(1) else null } ?: return emptyList()
        val rows = MediaStore.Downloads.EXTERNAL_CONTENT_URI
        val found = mutableListOf<Pair<String, Uri>>()
        resolver.query(rows, arrayOf(MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME), "${MediaStore.MediaColumns.RELATIVE_PATH}=?", arrayOf(dir), null)?.use { c ->
            while (c.moveToNext()) if (isSubtitle(c.getString(1), name)) found += codeOf(c.getString(1), name) to ContentUris.withAppendedId(rows, c.getLong(0))
        }
        return found
    }

    // The text tracks of an MP4: each piece is its length in two bytes and then its words; one without words ends the last.
    private fun embedded(uri: Uri): JSArray {
        val out = JSArray()
        val media = MediaExtractor()
        try {
            context.contentResolver.openFileDescriptor(uri, "r")!!.use { media.setDataSource(it.fileDescriptor) }
            for (i in 0 until media.trackCount) {
                val format = media.getTrackFormat(i)
                if (format.getString(MediaFormat.KEY_MIME) != "text/3gpp-tt") continue
                media.selectTrack(i)
                val pieces = mutableListOf<Pair<Double, String>>()
                val buffer = ByteBuffer.allocate(64 * 1024)
                while (true) {
                    val size = media.readSampleData(buffer, 0)
                    if (size < 0) break
                    val length = if (size >= 2) buffer.getShort(0).toInt() and 0xffff else 0
                    pieces += media.sampleTime / 1e6 to if (length in 1..(size - 2)) String(buffer.array(), buffer.arrayOffset() + 2, length) else ""
                    media.advance()
                }
                media.unselectTrack(i)
                media.seekTo(0, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
                val cues = JSArray()
                pieces.forEachIndexed { n, (start, text) -> if (text.isNotBlank()) cues.put(JSObject().put("start", start).put("end", pieces.getOrNull(n + 1)?.first ?: (start + 5)).put("text", text.trim())) }
                if (cues.length() > 0) out.put(JSObject().put("code", if (format.containsKey(MediaFormat.KEY_LANGUAGE)) format.getString(MediaFormat.KEY_LANGUAGE)?.takeIf { it != "und" } ?: "" else "").put("cues", cues))
            }
        } finally {
            media.release()
        }
        return out
    }

    /** "MP3 details…": writes the changed copy (path) over the saved file (uri), which keeps its address. Resolves { size }. */
    @PluginMethod
    fun replace(call: PluginCall) = background(call) {
        val file = File(call.getString("path") ?: throw Exception("path is required"))
        val out = context.contentResolver.openOutputStream(Uri.parse(call.getString("uri")), "wt") ?: throw Exception("The file could not be written.")
        out.use { o -> file.inputStream().use { it.copyTo(o) } }
        JSObject().put("size", file.length())
    }

    // "<name>.<lang>.srt" (or "<name>.srt") saved with the video "<name>.<ext>"; a saved image, MP3 or text has none
    // (the .srt of a video with the same name stays).
    private fun isSubtitle(candidate: String?, file: String): Boolean {
        if (candidate == null || listOf(".jpg", ".png", ".gif", ".mp3", ".srt", ".txt").any { file.endsWith(it, ignoreCase = true) }) return false
        val base = Regex.escape(file.substringBeforeLast('.'))
        return Regex("^$base(\\.[^.]+)?\\.srt$", RegexOption.IGNORE_CASE).matches(candidate)
    }

    /**
     * Opens a saved file with the default app for its type, or Android's own picker (with "Always") when none is set.
     * gallery: in the phone's gallery. Many (Xiaomi's) do not take a video that is to be viewed, only one to be reviewed,
     * as a camera asks; without a gallery it is opened like any file.
     */
    @PluginMethod
    fun open(call: PluginCall) {
        val uri = Uri.parse(call.getString("uri"))
        val type = context.contentResolver.getType(uri) ?: mimeOf(call.getString("name") ?: "")
        val view = Intent(Intent.ACTION_VIEW).setDataAndType(uri, type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        val attempts = mutableListOf(view)
        if (call.getBoolean("gallery", false) == true) {
            val review = "com.android.camera.action.REVIEW"
            attempts.add(0, Intent(review).setDataAndType(uri, type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
            // As the gallery itself knows it; it may read that one by itself.
            runCatching { galleryUri(uri, type) }.getOrNull()?.let { attempts.add(0, Intent(review).setDataAndType(it, type)) }
            // Xiaomi's shows the newest video instead of the one with that address: it finds the right one by its path.
            if (type.startsWith("video/")) pathOf(uri)?.let { attempts.add(0, Intent(review).setDataAndType(Uri.fromFile(File(it)), type).setPackage("com.miui.gallery")) }
        }
        val policy = StrictMode.getVmPolicy()
        StrictMode.setVmPolicy(StrictMode.VmPolicy.LAX) // else Android refuses to hand a path to another app
        try {
            for (intent in attempts) {
                try {
                    context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    return call.resolve()
                } catch (_: Exception) {
                }
            }
        } finally {
            StrictMode.setVmPolicy(policy)
        }
        call.reject("No app can open this file.")
    }

    // Where a saved file lies on the phone; null when it is not known.
    private fun pathOf(uri: Uri): String? = runCatching {
        if (uri.authority == "com.android.externalstorage.documents") {
            val (volume, path) = DocumentsContract.getDocumentId(uri).split(":", limit = 2)
            "${if (volume == "primary") Environment.getExternalStorageDirectory().path else "/storage/$volume"}/$path"
        } else context.contentResolver.query(uri, arrayOf(MediaStore.MediaColumns.DATA), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }
    }.getOrNull()

    // A saved video's or picture's address among the phone's videos or pictures; null for others.
    private fun galleryUri(uri: Uri, type: String): Uri? {
        val rows = when {
            type.startsWith("video/") -> MediaStore.Video.Media.EXTERNAL_CONTENT_URI
            type.startsWith("image/") -> MediaStore.Images.Media.EXTERNAL_CONTENT_URI
            else -> return null
        }
        val media = if (uri.authority == MediaStore.AUTHORITY) uri else if (Build.VERSION.SDK_INT >= 29) MediaStore.getMediaUri(context, uri) else null
        return media?.let { ContentUris.withAppendedId(rows, ContentUris.parseId(it)) }
    }

    /** Android's share sheet with saved files (uris; a slideshow has several). */
    @PluginMethod
    fun share(call: PluginCall) {
        val uris = ArrayList(call.getArray("uris")?.toList<String>().orEmpty().map { Uri.parse(it) })
        if (uris.isEmpty()) return call.reject("Nothing to share.")
        try {
            val types = uris.map { context.contentResolver.getType(it) ?: mimeOf(call.getString("name") ?: "") }.distinct()
            // One type, or its family ("image/*") when they differ (JPG and MP4 in one post: any).
            val type = types.singleOrNull() ?: types.map { it.substringBefore('/') }.distinct().singleOrNull()?.let { "$it/*" } ?: "*/*"
            val intent = if (uris.size == 1) Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, uris[0])
                else Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris)
            intent.setType(type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            // The chosen app may read what the clip data names.
            intent.clipData = ClipData.newRawUri(null, uris[0]).apply { uris.drop(1).forEach { addItem(ClipData.Item(it)) } }
            context.startActivity(Intent.createChooser(intent, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION))
            call.resolve()
        } catch (e: Exception) {
            call.reject("This file could not be shared.")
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
     * System file picker for the Files button: videos, pictures or sounds, copied into app storage (ffmpeg cannot read
     * a content URI), one folder per pick; only the last 3 picks and those in keep (history) are kept. Resolves
     * { path, name, size } for one, { files: [the same] } for several, or {} when canceled.
     */
    @PluginMethod
    fun pickFile(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
            .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("video/*", "image/*", "audio/*")).putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        startActivityForResult(call, intent, "filePicked")
    }

    @ActivityCallback
    private fun filePicked(call: PluginCall, result: ActivityResult) {
        val many = result.data?.clipData?.let { c -> (0 until c.itemCount).mapNotNull { c.getItemAt(it).uri } }.orEmpty()
        val uri = many.firstOrNull() ?: result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) return call.resolve(JSObject())
        background(call) {
            if (many.size < 2) copyIn(uri, call)
            else {
                val dir = newPick(call)
                // Each in a folder of its own: two may have the same name.
                JSObject().put("files", JSArray().apply { many.forEachIndexed { i, u -> put(copyTo(u, File(dir, i.toString()).apply { mkdirs() })) } })
            }
        }
    }

    // Copies a file into app storage as a pick.
    private fun copyIn(uri: Uri, call: PluginCall) = copyTo(uri, newPick(call))

    // A folder for a pick, named by time: the last 2 (with this one, 3) stay, and those a history entry still uses (keep).
    private fun newPick(call: PluginCall): File {
        val keep = call.getArray("keep")?.toList<String>().orEmpty().toSet()
        pickedDir.listFiles()?.filter { it.name !in keep }?.sortedByDescending { it.name }?.drop(2)?.forEach { it.deleteRecursively() }
        return File(pickedDir, System.currentTimeMillis().toString()).apply { mkdirs() }
    }

    private fun copyTo(uri: Uri, dir: File): JSObject {
        val name = (displayName(uri) ?: "file").replace('/', '_')
        val file = File(dir, name)
        val input = context.contentResolver.openInputStream(uri) ?: throw Exception("The file could not be opened.")
        try {
            input.use { i -> file.outputStream().use { i.copyTo(it) } }
        } catch (e: java.io.IOException) {
            file.delete() // half of it
            throw Exception(if (Regex("ENOSPC|No space left").containsMatchIn(e.message ?: "")) "There is not enough space on this phone to open this file." else "The file could not be opened.")
        }
        return JSObject().put("path", file.absolutePath).put("name", name).put("size", file.length())
    }

    /** "Trim or edit…": a saved file (uri) copied into app storage like a picked one. Resolves { path, name, size }. */
    @PluginMethod
    fun copySaved(call: PluginCall) = background(call) { copyIn(Uri.parse(call.getString("uri") ?: throw Exception("uri is required")), call) }

    /**
     * "Find the file…": the system file picker for a saved file that was moved; the app may open it from then on, also
     * after a restart. mime: its kind. Resolves { uri, name, path (readable), size }, or {} when canceled.
     */
    @PluginMethod
    fun pickSaved(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(call.getString("mime") ?: "*/*")
            .addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        startActivityForResult(call, intent, "savedPicked")
    }

    @ActivityCallback
    private fun savedPicked(call: PluginCall, result: ActivityResult) {
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) return call.resolve(JSObject())
        background(call) {
            val granted = (result.data?.flags ?: 0) and (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
            runCatching { context.contentResolver.takePersistableUriPermission(uri, granted) } // a provider that gives none: until the app restarts
            val name = displayName(uri) ?: throw Exception("The file could not be opened.")
            val id = runCatching { DocumentsContract.getDocumentId(uri).substringAfter(':') }.getOrDefault("")
            JSObject().put("uri", uri.toString()).put("name", name).put("path", if (id.endsWith(name)) id else name).put("size", sizeOf(uri) ?: 0)
        }
    }

    /**
     * "Find all in a folder…": the system's folder picker, on Downloads/Media Saver at first. The app may use that folder from
     * then on. names: files and folders looked for in it. Resolves { label, files: [{ name, uri, uris }] } (uris: a folder's
     * files), or {} when canceled.
     */
    @PluginMethod
    fun findInFolder(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
        if (Build.VERSION.SDK_INT >= 26) intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:${Environment.DIRECTORY_DOWNLOADS}/$subfolder"))
        startActivityForResult(call, intent, "folderSearched")
    }

    @ActivityCallback
    private fun folderSearched(call: PluginCall, result: ActivityResult) {
        val tree = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || tree == null) return call.resolve(JSObject())
        background(call) {
            context.contentResolver.takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
            val names = call.getArray("names")?.toList<String>().orEmpty().toSet()
            val files = JSArray()
            for ((id, name, folder) in childrenOf(tree, DocumentsContract.getTreeDocumentId(tree))) {
                if (name !in names) continue
                val file = JSObject().put("name", name)
                if (folder) {
                    val inside = childrenOf(tree, id).filter { !it.third }.sortedBy { it.second }.map { DocumentsContract.buildDocumentUriUsingTree(tree, it.first).toString() }
                    if (inside.isEmpty()) continue
                    file.put("uri", inside.first()).put("uris", JSArray(inside))
                } else file.put("uri", DocumentsContract.buildDocumentUriUsingTree(tree, id).toString())
                files.put(file)
            }
            JSObject().put("label", folderLabel(tree.toString())).put("files", files)
        }
    }

    // What is in a folder of a picked one: id, name, whether it is a folder.
    private fun childrenOf(tree: Uri, id: String): List<Triple<String, String, Boolean>> {
        val columns = arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_MIME_TYPE)
        val out = mutableListOf<Triple<String, String, Boolean>>()
        context.contentResolver.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, id), columns, null, null, null)?.use { c ->
            while (c.moveToNext()) out += Triple(c.getString(0), c.getString(1) ?: "", c.getString(2) == DocumentsContract.Document.MIME_TYPE_DIR)
        }
        return out
    }

    /** Saves text where the user chooses in the system's own window (the exported settings). Resolves { name }, or {} when canceled. */
    @PluginMethod
    fun saveText(call: PluginCall) {
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, call.getString("name"))
        startActivityForResult(call, intent, "textPlaced")
    }

    @ActivityCallback
    private fun textPlaced(call: PluginCall, result: ActivityResult) {
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) return call.resolve(JSObject())
        background(call) {
            val out = context.contentResolver.openOutputStream(uri, "wt") ?: throw Exception("The file could not be saved there.")
            out.use { it.write((call.getString("text") ?: "").toByteArray()) }
            JSObject().put("name", displayName(uri) ?: call.getString("name"))
        }
    }

    private val downloads = java.util.concurrent.ConcurrentHashMap<String, HttpURLConnection>()

    /**
     * A connection to url whose answer has come. HttpURLConnection follows no redirect from http to https (or back): done here.
     * Android lets no app load anything over plain http: the same address over https is taken.
     */
    private fun open(url: String, setUp: (HttpURLConnection) -> Unit): HttpURLConnection {
        val secure = { u: URL -> if (u.protocol == "http") URL("https" + u.toString().substring(4)) else u }
        var at = secure(URL(url))
        repeat(5) {
            val conn = (at.openConnection() as HttpURLConnection).also(setUp)
            val next = if (conn.responseCode in 300..399) conn.getHeaderField("Location")?.let { URL(at, it) } else null
            if (next == null || next.protocol == at.protocol) return conn
            conn.disconnect()
            at = secure(next)
        }
        throw Exception("Too many redirects.")
    }

    /** Stops the download with this id, which then fails. */
    @PluginMethod
    fun cancelDownload(call: PluginCall) = background(call) {
        call.getString("id")?.let { downloads.remove(it)?.disconnect() }
        null
    }

    /** Saves url to path (a slide, a sound, a channel picture) with the given request headers. Resolves { size }. */
    @PluginMethod
    fun download(call: PluginCall) = background(call) {
        val file = File(call.getString("path") ?: throw Exception("path is required"))
        val id = call.getString("id") ?: throw Exception("id is required")
        var used: HttpURLConnection? = null
        try {
            val conn = open(call.getString("url") ?: throw Exception("url is required")) { c ->
                used = c
                c.connectTimeout = 20000
                c.readTimeout = 60000
                downloads[id] = c
                call.getObject("headers")?.let { h -> h.keys().forEach { c.setRequestProperty(it, h.getString(it)) } }
            }
            if (conn.responseCode !in 200..299) throw Exception("HTTP ${conn.responseCode}")
            file.parentFile?.mkdirs()
            conn.inputStream.use { input ->
                file.outputStream().use { out ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        if (!downloads.containsKey(id)) throw Exception("Canceled.")
                        out.write(buf, 0, n)
                    }
                }
            }
        } finally {
            downloads.remove(id)
            used?.disconnect()
        }
        JSObject().put("size", file.length())
    }

    /** Copies a thumbnail into app storage for the history list (works offline). Resolves { path }. */
    @PluginMethod
    fun saveThumb(call: PluginCall) = background(call) {
        val file = File(thumbDir, "${call.getString("id")}.jpg")
        val url = call.getString("url") ?: throw Exception("url is required")
        // A file on this device (downloader/local-file.js) or an imported one (main/backup.js): its picture as a data: URL.
        if (url.startsWith("data:image/")) file.writeBytes(Base64.decode(url.substringAfter(','), Base64.DEFAULT))
        else {
            // Timeouts: a stalled server must not hold the finished download (the default waits forever).
            val conn = open(url) { it.connectTimeout = 20000; it.readTimeout = 20000 }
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
