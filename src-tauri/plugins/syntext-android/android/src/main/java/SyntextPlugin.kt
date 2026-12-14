package dev.syntext.android

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.provider.Settings
import android.webkit.WebView
import androidx.activity.result.ActivityResult
import androidx.core.content.FileProvider
import app.tauri.PermissionState
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

private const val STORAGE_ALIAS = "storage"
private const val APK_MIME_TYPE = "application/vnd.android.package-archive"
private const val UPDATES_FOLDER = "updates"
private const val MAX_UPDATE_BYTES = 300L * 1024 * 1024
private const val NETWORK_TIMEOUT_MS = 30_000
private const val COPY_BUFFER_BYTES = 64 * 1024

@InvokeArg
class OpenedFileArgs {
    lateinit var copyFolder: String
}

@InvokeArg
class InstallUpdateArgs {
    lateinit var url: String
    lateinit var fileName: String
}

/*
    The Android side of Syntext, called only from the app's Rust commands:
    storage access, a folder picker that returns real paths, files opened with
    "Open with" from other apps, and installing a downloaded update.
*/
@TauriPlugin(
    permissions = [
        Permission(
            strings = [Manifest.permission.READ_EXTERNAL_STORAGE, Manifest.permission.WRITE_EXTERNAL_STORAGE],
            alias = STORAGE_ALIAS,
        ),
    ],
)
class SyntextPlugin(private val activity: Activity) : Plugin(activity) {
    // A file another app asked Syntext to open, kept until the app takes it.
    @Volatile
    private var pendingFile: Uri? = null
    private var pendingUpdate: File? = null

    override fun load(webView: WebView) {
        rememberOpenedFile(activity.intent)
    }

    override fun onNewIntent(intent: Intent) {
        rememberOpenedFile(intent)
    }

    @Command
    fun storageAccess(invoke: Invoke) {
        invoke.resolve(grantedResult(hasStorageAccess()))
    }

    @Command
    fun requestStorageAccess(invoke: Invoke) {
        if (hasStorageAccess()) {
            invoke.resolve(grantedResult(true))
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val appSettings = Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, packageUri())
            try {
                startActivityForResult(invoke, appSettings, "storageSettingsResult")
            } catch (error: ActivityNotFoundException) {
                // Some devices only have the list of all apps, not the page for one app.
                startActivityForResult(invoke, Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION), "storageSettingsResult")
            }
        } else {
            requestPermissionForAlias(STORAGE_ALIAS, invoke, "storagePermissionResult")
        }
    }

    @ActivityCallback
    fun storageSettingsResult(invoke: Invoke, result: ActivityResult) {
        // The settings page reports no result, so check what the user chose there.
        invoke.resolve(grantedResult(hasStorageAccess()))
    }

    @PermissionCallback
    fun storagePermissionResult(invoke: Invoke) {
        invoke.resolve(grantedResult(hasStorageAccess()))
    }

    @Command
    fun pickFolder(invoke: Invoke) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
        startActivityForResult(invoke, intent, "pickFolderResult")
    }

    @ActivityCallback
    fun pickFolderResult(invoke: Invoke, result: ActivityResult) {
        val tree = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || tree == null) {
            invoke.resolve(JSObject().put("path", null))
            return
        }
        val folder = folderForTree(tree)
        if (folder == null) {
            invoke.reject("Choose a folder in this device's storage or on its SD card.")
            return
        }
        invoke.resolve(JSObject().put("path", folder.absolutePath))
    }

    /*
        Returns the file another app opened with Syntext, once. Syntext edits the file in place
        when it can reach it on the device's storage. Otherwise it opens a copy in copyFolder,
        because the other app only lent Syntext the file's contents.
    */
    @Command
    fun takeOpenedFile(invoke: Invoke) {
        val uri = pendingFile
        pendingFile = null
        if (uri == null) {
            invoke.resolve(JSObject().put("path", null))
            return
        }
        val args = invoke.parseArgs(OpenedFileArgs::class.java)
        Thread {
            try {
                val direct = fileForUri(uri)
                val result = JSObject()
                if (direct != null && hasStorageAccess() && direct.canRead()) {
                    result.put("path", direct.absolutePath).put("copied", false).put("needsAccess", false)
                } else {
                    val copy = copyToFolder(uri, File(args.copyFolder))
                    result.put("path", copy.absolutePath).put("copied", true).put("needsAccess", direct != null)
                }
                invoke.resolve(result)
            } catch (error: Exception) {
                invoke.reject("Syntext could not read the file it was asked to open: ${error.message}")
            }
        }.start()
    }

    // Downloads the update in the background, then hands it to the system installer.
    @Command
    fun installUpdate(invoke: Invoke) {
        val args = invoke.parseArgs(InstallUpdateArgs::class.java)
        Thread {
            try {
                val apk = download(args.url, args.fileName)
                pendingUpdate = apk
                activity.runOnUiThread { continueInstall(invoke, apk) }
            } catch (error: Exception) {
                invoke.reject("The update could not be downloaded: ${error.message}")
            }
        }.start()
    }

    @ActivityCallback
    fun installPermissionResult(invoke: Invoke, result: ActivityResult) {
        val apk = pendingUpdate
        if (apk == null || !canInstallPackages()) {
            invoke.reject("Syntext needs permission to install apps before it can install the update.")
            return
        }
        launchInstaller(invoke, apk)
    }

    private fun continueInstall(invoke: Invoke, apk: File) {
        if (canInstallPackages()) {
            launchInstaller(invoke, apk)
            return
        }
        val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, packageUri())
        startActivityForResult(invoke, intent, "installPermissionResult")
    }

    private fun launchInstaller(invoke: Invoke, apk: File) {
        val authority = "${activity.packageName}.syntext.updates"
        val contentUri = FileProvider.getUriForFile(activity, authority, apk)
        val intent = Intent(Intent.ACTION_VIEW)
            .setDataAndType(contentUri, APK_MIME_TYPE)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            activity.startActivity(intent)
            invoke.resolve()
        } catch (error: ActivityNotFoundException) {
            invoke.reject("This device has no app that installs APK files.")
        }
    }

    private fun canInstallPackages(): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.O || activity.packageManager.canRequestPackageInstalls()

    private fun download(url: String, fileName: String): File {
        val folder = File(activity.cacheDir, UPDATES_FOLDER)
        if (!folder.isDirectory && !folder.mkdirs()) {
            throw IOException("could not create ${folder.absolutePath}")
        }
        // Only the name is kept, so a name with separators cannot write outside the folder.
        val target = File(folder, File(fileName).name)
        val connection = URL(url).openConnection() as HttpURLConnection
        connection.connectTimeout = NETWORK_TIMEOUT_MS
        connection.readTimeout = NETWORK_TIMEOUT_MS
        connection.instanceFollowRedirects = true
        try {
            val status = connection.responseCode
            if (status != HttpURLConnection.HTTP_OK) {
                throw IOException("the server answered $status")
            }
            if (connection.contentLengthLong > MAX_UPDATE_BYTES) {
                throw IOException("the file is larger than expected")
            }
            connection.inputStream.use { input ->
                target.outputStream().use { output -> copyLimited(input, output, MAX_UPDATE_BYTES) }
            }
        } finally {
            connection.disconnect()
        }
        return target
    }

    private fun rememberOpenedFile(intent: Intent?) {
        if (intent == null) {
            return
        }
        val action = intent.action
        val launchedFromRecents = intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
        if ((action == Intent.ACTION_VIEW || action == Intent.ACTION_EDIT) && !launchedFromRecents) {
            pendingFile = intent.data
        }
    }

    private fun hasStorageAccess(): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Environment.isExternalStorageManager()
        } else {
            getPermissionState(STORAGE_ALIAS) == PermissionState.GRANTED
        }

    private fun grantedResult(granted: Boolean): JSObject = JSObject().put("granted", granted)

    private fun packageUri(): Uri = Uri.parse("package:${activity.packageName}")

    // A folder picked in the system picker, as a path on the device's storage.
    private fun folderForTree(tree: Uri): File? {
        if (tree.authority != EXTERNAL_STORAGE_AUTHORITY) {
            return null
        }
        return fileForDocumentId(DocumentsContract.getTreeDocumentId(tree))
    }

    private fun fileForUri(uri: Uri): File? {
        if (uri.scheme == "file") {
            return uri.path?.let { File(it) }
        }
        if (uri.scheme != "content") {
            return null
        }
        if (uri.authority == EXTERNAL_STORAGE_AUTHORITY && DocumentsContract.isDocumentUri(activity, uri)) {
            return fileForDocumentId(DocumentsContract.getDocumentId(uri))
        }
        if (uri.authority == DOWNLOADS_AUTHORITY && DocumentsContract.isDocumentUri(activity, uri)) {
            val id = DocumentsContract.getDocumentId(uri)
            if (id.startsWith(RAW_PREFIX)) {
                return File(id.removePrefix(RAW_PREFIX))
            }
        }
        return fileFromDataColumn(uri) ?: fileFromProviderPath(uri)
    }

    // "primary:Documents/notes" is Documents/notes on the main storage; other volumes are SD cards.
    private fun fileForDocumentId(id: String): File? {
        val separator = id.indexOf(':')
        if (separator < 0) {
            return null
        }
        val volume = id.substring(0, separator)
        val relative = id.substring(separator + 1)
        val root = if (volume.equals("primary", ignoreCase = true)) {
            Environment.getExternalStorageDirectory()
        } else {
            File("/storage", volume)
        }
        return if (relative.isEmpty()) root else File(root, relative)
    }

    // Media and some file managers still report the file's path in the _data column.
    private fun fileFromDataColumn(uri: Uri): File? =
        try {
            activity.contentResolver.query(uri, arrayOf(DATA_COLUMN), null, null, null)?.use { cursor ->
                val column = cursor.getColumnIndex(DATA_COLUMN)
                if (column >= 0 && cursor.moveToFirst()) cursor.getString(column)?.let { File(it) } else null
            }
        } catch (error: Exception) {
            // Many providers do not have the column and throw instead of returning null.
            null
        }

    /*
        File managers often share files through a provider whose URI ends with the file's path,
        such as /root/storage/emulated/0/notes.txt or /external_files/notes.txt. The path is
        only used when that file exists, so a guess never points at the wrong file.
    */
    private fun fileFromProviderPath(uri: Uri): File? {
        val path = uri.path ?: return null
        val storageIndex = path.indexOf("/storage/")
        if (storageIndex >= 0) {
            File(path.substring(storageIndex)).takeIf { it.isFile }?.let { return it }
        }
        val segments = uri.pathSegments
        if (segments.size < 2) {
            return null
        }
        val relative = segments.drop(1).joinToString(File.separator)
        return File(Environment.getExternalStorageDirectory(), relative).takeIf { it.isFile }
    }

    private fun copyToFolder(uri: Uri, folder: File): File {
        if (!folder.isDirectory && !folder.mkdirs()) {
            throw IOException("could not create ${folder.absolutePath}")
        }
        val target = uniqueFile(folder, displayName(uri))
        val input = activity.contentResolver.openInputStream(uri) ?: throw IOException("the other app shared no contents")
        input.use { source -> target.outputStream().use { output -> source.copyTo(output, COPY_BUFFER_BYTES) } }
        return target
    }

    private fun displayName(uri: Uri): String {
        val fromProvider = try {
            activity.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) cursor.getString(0) else null
            }
        } catch (error: Exception) {
            null
        }
        val name = File(fromProvider ?: uri.lastPathSegment ?: DEFAULT_FILE_NAME).name
        return name.ifBlank { DEFAULT_FILE_NAME }
    }

    // notes.txt, then notes (2).txt and so on, so an earlier copy is never overwritten.
    private fun uniqueFile(folder: File, name: String): File {
        val candidate = File(folder, name)
        if (!candidate.exists()) {
            return candidate
        }
        val dot = name.lastIndexOf('.')
        val stem = if (dot > 0) name.substring(0, dot) else name
        val extension = if (dot > 0) name.substring(dot) else ""
        var number = 2
        while (true) {
            val next = File(folder, "$stem ($number)$extension")
            if (!next.exists()) {
                return next
            }
            number++
        }
    }

    private fun copyLimited(input: java.io.InputStream, output: java.io.OutputStream, limit: Long) {
        val buffer = ByteArray(COPY_BUFFER_BYTES)
        var total = 0L
        while (true) {
            val read = input.read(buffer)
            if (read < 0) {
                return
            }
            total += read
            if (total > limit) {
                throw IOException("the file is larger than expected")
            }
            output.write(buffer, 0, read)
        }
    }

    private companion object {
        const val EXTERNAL_STORAGE_AUTHORITY = "com.android.externalstorage.documents"
        const val DOWNLOADS_AUTHORITY = "com.android.providers.downloads.documents"
        const val RAW_PREFIX = "raw:"
        const val DATA_COLUMN = "_data"
        const val DEFAULT_FILE_NAME = "Opened file.txt"
    }
}
