package com.videosaver.engine

import android.app.Activity
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.provider.OpenableColumns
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
import java.net.URL

/**
 * Android storage for finished downloads (scoped storage, no legacy permissions):
 * Downloads/Video Saver through MediaStore, or a folder picked with the system picker (SAF).
 * yt-dlp works in app-specific storage; publish() moves the result out when it is done.
 */
@CapacitorPlugin(name = "VideoFiles")
class VideoFilesPlugin : Plugin() {
    private val io = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val subfolder = "Video Saver"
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
     * folder: a picked SAF folder, or null for Downloads/Video Saver. If the name is taken Android
     * adds " (1)". Resolves { uri, name, file, size } for the main file.
     */
    @PluginMethod
    fun publish(call: PluginCall) = background(call) {
        val src = File(call.getString("path") ?: throw Exception("path is required"))
        val folder = call.getString("folder")
        if (folder == null && Build.VERSION.SDK_INT < 29) throw Exception("Choose a save folder first.")
        val base = src.nameWithoutExtension
        val sidecars = src.parentFile?.listFiles { f -> f != src && f.name.startsWith("$base.") && f.extension.lowercase() in setOf("jpg", "srt") }.orEmpty()
        val main = store(src, folder)
        sidecars.forEach { store(it, folder) }
        main
    }

    private fun store(src: File, folder: String?): JSObject {
        val mime = mimeOf(src.name)
        val resolver = context.contentResolver
        val result = if (folder != null) {
            val dir = DocumentFile.fromTreeUri(context, Uri.parse(folder)) ?: throw Exception("The save folder is no longer available. Choose another folder.")
            val doc = dir.createFile(mime, src.name) ?: throw Exception("Cannot write to the save folder. Choose another folder.")
            resolver.openOutputStream(doc.uri)!!.use { out -> src.inputStream().use { it.copyTo(out) } }
            val name = doc.name ?: src.name
            JSObject().put("uri", doc.uri.toString()).put("name", name).put("file", "${folderLabel(folder)}/$name")
        } else if (Build.VERSION.SDK_INT < 29) {
            throw Exception("Choose a save folder first.")
        } else {
            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, src.name)
                put(MediaStore.MediaColumns.MIME_TYPE, mime)
                put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/$subfolder")
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: throw Exception("Cannot write to Downloads.")
            resolver.openOutputStream(uri)!!.use { out -> src.inputStream().use { it.copyTo(out) } }
            resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
            val name = displayName(uri) ?: src.name
            val path = "${Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)}/$subfolder/$name"
            JSObject().put("uri", uri.toString()).put("name", name).put("file", path)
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

    /** Renames a saved file; resolves { uri, name, file }. */
    @PluginMethod
    fun rename(call: PluginCall) = background(call) {
        val uri = Uri.parse(call.getString("uri"))
        val wanted = call.getString("name") ?: throw Exception("Enter a file name.")
        if (DocumentsContract.isDocumentUri(context, uri) && uri.authority != MediaStore.AUTHORITY) {
            val renamed = DocumentsContract.renameDocument(context.contentResolver, uri, wanted) ?: throw Exception("Could not rename the file.")
            JSObject().put("uri", renamed.toString()).put("name", displayName(renamed) ?: wanted)
        } else {
            val values = ContentValues().apply { put(MediaStore.MediaColumns.DISPLAY_NAME, wanted) }
            if (context.contentResolver.update(uri, values, null, null) == 0) throw Exception("Could not rename the file.")
            JSObject().put("uri", uri.toString()).put("name", displayName(uri) ?: wanted)
        }
    }

    /** Deletes a saved file (the app's own confirm dialog has asked first). */
    @PluginMethod
    fun delete(call: PluginCall) = background(call) {
        val uri = Uri.parse(call.getString("uri"))
        if (DocumentsContract.isDocumentUri(context, uri) && uri.authority != MediaStore.AUTHORITY) DocumentsContract.deleteDocument(context.contentResolver, uri)
        else context.contentResolver.delete(uri, null, null)
        null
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

    /** Opens the save folder in a file manager (Downloads/Video Saver, or the picked folder). */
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

    /** Copies a thumbnail into app storage for the history list (works offline). Resolves { path }. */
    @PluginMethod
    fun saveThumb(call: PluginCall) = background(call) {
        val file = File(thumbDir, "${call.getString("id")}.jpg")
        URL(call.getString("url")).openStream().use { input -> file.outputStream().use { input.copyTo(it) } }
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
