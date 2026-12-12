package com.zaimspend

import android.app.Activity
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.DocumentsContract
import android.util.Base64
import androidx.core.content.FileProvider
import androidx.documentfile.provider.DocumentFile
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.File

/**
 * ZaimSpend native helpers:
 *  - Backup folder "zaimspend-backup" in shared storage via Storage Access Framework (SAF).
 *    Files there are NOT deleted when the app is uninstalled.
 *  - Read / write / list / share / delete backup files.
 *  - Receive a backup .json opened from WhatsApp / Files ("Open with ZaimSpend").
 *  - Close the quick-add popup activity.
 *
 * Why SAF and not a plain file path: since Android 11 an app can't freely write to shared folders,
 * and after a reinstall it can't read files it created before. With SAF the user grants the folder once
 * (picker opens directly at Documents/zaimspend-backup) and the permission is kept across reboots.
 */
class ZaimNativeModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {

  companion object {
    const val NAME = "ZaimNative"
    private const val REQ_PICK_FOLDER = 7101
    private const val REQ_PICK_FILE = 7102
    private const val FOLDER_NAME = "zaimspend-backup"
    private const val PREFS = "zaimspend_backup"
    private const val KEY_TREE = "tree_uri"
    private const val EVENT_INCOMING = "ZaimIncomingFile"
    private const val RW = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
  }

  private var folderPromise: Promise? = null
  private var filePromise: Promise? = null
  @Volatile private var pendingIncoming: String? = null

  private val activityListener = object : BaseActivityEventListener() {
    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
      when (requestCode) {
        REQ_PICK_FOLDER -> onFolderPicked(resultCode, data)
        REQ_PICK_FILE -> onFilePicked(resultCode, data)
      }
    }

    override fun onNewIntent(intent: Intent) {
      val uri = extractIncoming(intent) ?: return
      pendingIncoming = uri
      emit(EVENT_INCOMING, uri)
    }
  }

  init {
    ctx.addActivityEventListener(activityListener)
  }

  override fun getName(): String = NAME

  private fun prefs() = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  // ---------------------------------------------------------------- folder

  /** Returns the zaimspend-backup folder if we still hold permission for it, creating it if needed. */
  private fun resolveFolder(create: Boolean = true): DocumentFile? {
    val saved = prefs().getString(KEY_TREE, null) ?: return null
    val tree = Uri.parse(saved)
    val hasPermission = ctx.contentResolver.persistedUriPermissions.any {
      it.uri == tree && it.isReadPermission && it.isWritePermission
    }
    if (!hasPermission) return null
    val root = DocumentFile.fromTreeUri(ctx, tree) ?: return null
    if (!root.exists() || !root.isDirectory) return null
    if (root.name == FOLDER_NAME) return root
    val existing = root.findFile(FOLDER_NAME)
    if (existing != null && existing.isDirectory) return existing
    return if (create) root.createDirectory(FOLDER_NAME) else null
  }

  private fun readablePath(tree: Uri, folder: DocumentFile): String {
    return try {
      val docId = DocumentsContract.getTreeDocumentId(tree) // e.g. "primary:Documents"
      val parts = docId.split(":", limit = 2)
      val volume = if (parts[0] == "primary") "Internal storage" else parts[0]
      val rel = if (parts.size > 1) parts[1] else ""
      val base = if (rel.isEmpty()) volume else "$volume/$rel"
      if (folder.name == FOLDER_NAME && !base.endsWith(FOLDER_NAME)) "$base/$FOLDER_NAME" else base
    } catch (e: Exception) {
      folder.name ?: FOLDER_NAME
    }
  }

  private fun folderMap(folder: DocumentFile): WritableMap {
    val tree = Uri.parse(prefs().getString(KEY_TREE, "") ?: "")
    return Arguments.createMap().apply {
      putString("uri", folder.uri.toString())
      putString("name", folder.name ?: FOLDER_NAME)
      putString("path", readablePath(tree, folder))
    }
  }

  private fun fileMap(f: DocumentFile): WritableMap = Arguments.createMap().apply {
    putString("name", f.name ?: "")
    putString("uri", f.uri.toString())
    putDouble("size", f.length().toDouble())
    putDouble("lastModified", f.lastModified().toDouble())
  }

  /** Where the folder picker should open: Documents/zaimspend-backup if it exists, else Documents. */
  private fun initialPickerUri(): Uri {
    val authority = "com.android.externalstorage.documents"
    val docs = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS)
    val existing = try { File(docs, FOLDER_NAME).exists() } catch (e: Exception) { false }
    val docId = if (existing) "primary:Documents/$FOLDER_NAME" else "primary:Documents"
    return DocumentsContract.buildDocumentUri(authority, docId)
  }

  @ReactMethod
  fun getBackupFolder(promise: Promise) {
    Thread {
      try {
        val f = resolveFolder(create = true)
        promise.resolve(f?.let { folderMap(it) })
      } catch (e: Exception) {
        promise.reject("FOLDER_ERROR", e.message, e)
      }
    }.start()
  }

  @ReactMethod
  fun pickBackupFolder(promise: Promise) {
    val activity = ctx.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "App is not in the foreground")
      return
    }
    if (folderPromise != null) {
      promise.reject("BUSY", "Folder picker is already open")
      return
    }
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
      addFlags(RW or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or Intent.FLAG_GRANT_PREFIX_URI_PERMISSION)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        putExtra(DocumentsContract.EXTRA_INITIAL_URI, initialPickerUri())
      }
    }
    folderPromise = promise
    try {
      activity.startActivityForResult(intent, REQ_PICK_FOLDER)
    } catch (e: Exception) {
      folderPromise = null
      promise.reject("PICKER_FAILED", e.message, e)
    }
  }

  private fun onFolderPicked(resultCode: Int, data: Intent?) {
    val p = folderPromise ?: return
    folderPromise = null
    val tree = data?.data
    if (resultCode != Activity.RESULT_OK || tree == null) {
      p.resolve(null)
      return
    }
    Thread {
      try {
        ctx.contentResolver.takePersistableUriPermission(tree, RW)
        val old = prefs().getString(KEY_TREE, null)
        if (old != null && old != tree.toString()) {
          try { ctx.contentResolver.releasePersistableUriPermission(Uri.parse(old), RW) } catch (_: Exception) {}
        }
        prefs().edit().putString(KEY_TREE, tree.toString()).apply()
        val folder = resolveFolder(create = true)
          ?: throw IllegalStateException("Could not create the $FOLDER_NAME folder here. Please pick Documents.")
        p.resolve(folderMap(folder))
      } catch (e: Exception) {
        p.reject("FOLDER_FAILED", e.message, e)
      }
    }.start()
  }

  // ---------------------------------------------------------------- files

  @ReactMethod
  fun writeBackup(fileName: String, content: String, promise: Promise) {
    Thread {
      try {
        val folder = resolveFolder(create = true)
          ?: throw IllegalStateException("No backup folder. Choose the backup folder first.")
        folder.findFile(fileName)?.delete()
        val file = folder.createFile("application/json", fileName)
          ?: throw IllegalStateException("Could not create $fileName")
        ctx.contentResolver.openOutputStream(file.uri, "w")?.use { out ->
          out.write(content.toByteArray(Charsets.UTF_8))
          out.flush()
        } ?: throw IllegalStateException("Could not open $fileName for writing")
        promise.resolve(fileMap(file))
      } catch (e: Exception) {
        promise.reject("WRITE_FAILED", e.message, e)
      }
    }.start()
  }

  @ReactMethod
  fun listBackups(promise: Promise) {
    Thread {
      try {
        val arr = Arguments.createArray()
        val folder = resolveFolder(create = false)
        folder?.listFiles()
          ?.filter { it.isFile && (it.name ?: "").endsWith(".json", ignoreCase = true) }
          ?.sortedByDescending { it.lastModified() }
          ?.forEach { arr.pushMap(fileMap(it)) }
        promise.resolve(arr)
      } catch (e: Exception) {
        promise.reject("LIST_FAILED", e.message, e)
      }
    }.start()
  }

  @ReactMethod
  fun readTextFile(uri: String, promise: Promise) {
    Thread {
      try {
        val text = ctx.contentResolver.openInputStream(Uri.parse(uri))?.use { input ->
          input.bufferedReader(Charsets.UTF_8).readText()
        } ?: throw IllegalStateException("Could not open file")
        promise.resolve(text)
      } catch (e: Exception) {
        promise.reject("READ_FAILED", e.message, e)
      }
    }.start()
  }

  @ReactMethod
  fun deleteFile(uri: String, promise: Promise) {
    Thread {
      try {
        promise.resolve(DocumentsContract.deleteDocument(ctx.contentResolver, Uri.parse(uri)))
      } catch (e: Exception) {
        promise.reject("DELETE_FAILED", e.message, e)
      }
    }.start()
  }

  /** Pick any backup file, e.g. one saved from WhatsApp. */
  @ReactMethod
  fun pickBackupFile(promise: Promise) {
    val activity = ctx.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "App is not in the foreground")
      return
    }
    if (filePromise != null) {
      promise.reject("BUSY", "File picker is already open")
      return
    }
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
      addCategory(Intent.CATEGORY_OPENABLE)
      type = "*/*"
      putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/json", "text/plain", "application/octet-stream"))
    }
    filePromise = promise
    try {
      activity.startActivityForResult(intent, REQ_PICK_FILE)
    } catch (e: Exception) {
      filePromise = null
      promise.reject("PICKER_FAILED", e.message, e)
    }
  }

  private fun onFilePicked(resultCode: Int, data: Intent?) {
    val p = filePromise ?: return
    filePromise = null
    val uri = data?.data
    if (resultCode != Activity.RESULT_OK || uri == null) p.resolve(null) else p.resolve(uri.toString())
  }

  /** Share a backup via WhatsApp, Gmail, Drive… */
  @ReactMethod
  fun shareFile(uri: String, title: String, promise: Promise) {
    val activity = ctx.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "App is not in the foreground")
      return
    }
    try {
      val u = Uri.parse(uri)
      val send = Intent(Intent.ACTION_SEND).apply {
        type = "application/json"
        putExtra(Intent.EXTRA_STREAM, u)
        clipData = ClipData.newRawUri("", u)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      activity.startActivity(Intent.createChooser(send, title))
      promise.resolve(null)
    } catch (e: Exception) {
      promise.reject("SHARE_FAILED", e.message, e)
    }
  }

  // ---------------------------------------------------------------- exported reports (PDF / Excel)

  private fun decode(base64: String): ByteArray = Base64.decode(base64, Base64.DEFAULT)

  private fun safeName(name: String): String = name.replace(Regex("[\\\\/:*?\"<>|]"), "_")

  /** Writes a report into the app cache and returns a content:// uri that can be shared or opened. */
  @ReactMethod
  fun writeCacheFile(fileName: String, base64: String, promise: Promise) {
    Thread {
      try {
        val dir = File(ctx.cacheDir, "exports")
        dir.mkdirs()
        // Old exports are only needed while they are being shared.
        dir.listFiles()?.filter { System.currentTimeMillis() - it.lastModified() > 24L * 3600 * 1000 }?.forEach { it.delete() }
        val file = File(dir, safeName(fileName))
        file.writeBytes(decode(base64))
        val uri = FileProvider.getUriForFile(ctx, ctx.packageName + ".files", file)
        promise.resolve(uri.toString())
      } catch (e: Exception) {
        promise.reject("WRITE_FAILED", e.message, e)
      }
    }.start()
  }

  /**
   * Draws every page of a PDF (base64) as PNG pictures in the app cache (for an in-app preview), `scale` pixels per PDF
   * point. Resolves [{ uri (file://), width, height }] in page order.
   */
  @ReactMethod
  fun renderPdfPages(pdfBase64: String, prefix: String, scale: Double, promise: Promise) {
    Thread {
      try {
        val dir = File(ctx.cacheDir, "preview")
        dir.mkdirs()
        dir.listFiles()?.forEach { it.delete() }
        val pdf = File(dir, "render_tmp.pdf")
        pdf.writeBytes(decode(pdfBase64))
        val fd = android.os.ParcelFileDescriptor.open(pdf, android.os.ParcelFileDescriptor.MODE_READ_ONLY)
        val renderer = android.graphics.pdf.PdfRenderer(fd)
        val out = Arguments.createArray()
        val stamp = System.currentTimeMillis()
        for (i in 0 until renderer.pageCount) {
          val page = renderer.openPage(i)
          val w = (page.width * scale).toInt()
          val h = (page.height * scale).toInt()
          val bmp = android.graphics.Bitmap.createBitmap(w, h, android.graphics.Bitmap.Config.ARGB_8888)
          bmp.eraseColor(android.graphics.Color.WHITE)
          page.render(bmp, null, null, android.graphics.pdf.PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
          page.close()
          // A new name each time, so the preview never shows an old cached picture.
          val file = File(dir, safeName("${prefix}_${stamp}_${i + 1}.png"))
          file.outputStream().use { bmp.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
          bmp.recycle()
          out.pushMap(Arguments.createMap().apply {
            putString("uri", Uri.fromFile(file).toString())
            putInt("width", w)
            putInt("height", h)
          })
        }
        renderer.close()
        fd.close()
        pdf.delete()
        promise.resolve(out)
      } catch (e: Exception) {
        promise.reject("RENDER_FAILED", e.message, e)
      }
    }.start()
  }

  /** Saves a report into zaimspend-backup/reports (kept when the app is uninstalled). */
  @ReactMethod
  fun writeReportFile(fileName: String, base64: String, mimeType: String, promise: Promise) {
    Thread {
      try {
        val folder = resolveFolder(create = true)
          ?: throw IllegalStateException("No backup folder. Choose the backup folder first (Settings → Backup).")
        val reports = folder.findFile("reports")?.takeIf { it.isDirectory } ?: folder.createDirectory("reports")
          ?: throw IllegalStateException("Could not create the reports folder")
        val name = safeName(fileName)
        reports.findFile(name)?.delete()
        val file = reports.createFile(mimeType, name) ?: throw IllegalStateException("Could not create $name")
        ctx.contentResolver.openOutputStream(file.uri, "w")?.use { it.write(decode(base64)) }
          ?: throw IllegalStateException("Could not open $name for writing")
        promise.resolve(fileMap(file))
      } catch (e: Exception) {
        promise.reject("WRITE_FAILED", e.message, e)
      }
    }.start()
  }

  /** Share any content:// uri with the given type (application/pdf, Excel…). */
  @ReactMethod
  fun shareUri(uri: String, mimeType: String, title: String, promise: Promise) {
    val activity = ctx.currentActivity ?: return promise.reject("NO_ACTIVITY", "App is not in the foreground")
    try {
      val u = Uri.parse(uri)
      val send = Intent(Intent.ACTION_SEND).apply {
        type = mimeType
        putExtra(Intent.EXTRA_STREAM, u)
        putExtra(Intent.EXTRA_SUBJECT, title)
        clipData = ClipData.newRawUri("", u)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      activity.startActivity(Intent.createChooser(send, title))
      promise.resolve(null)
    } catch (e: Exception) {
      promise.reject("SHARE_FAILED", e.message, e)
    }
  }

  /** Open a file in a viewer app (PDF viewer, Sheets / Excel). Resolves false if no app can open it. */
  @ReactMethod
  fun openUri(uri: String, mimeType: String, promise: Promise) {
    val activity = ctx.currentActivity ?: return promise.reject("NO_ACTIVITY", "App is not in the foreground")
    try {
      val view = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(Uri.parse(uri), mimeType)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      activity.startActivity(Intent.createChooser(view, "Open with"))
      promise.resolve(true)
    } catch (e: android.content.ActivityNotFoundException) {
      promise.resolve(false)
    } catch (e: Exception) {
      promise.reject("OPEN_FAILED", e.message, e)
    }
  }

  // ---------------------------------------------------------------- incoming files

  private fun extractIncoming(intent: Intent?): String? {
    if (intent == null) return null
    return when (intent.action) {
      Intent.ACTION_VIEW -> intent.data?.takeIf { it.scheme == "content" || it.scheme == "file" }?.toString()
      Intent.ACTION_SEND -> {
        val u: Uri? = if (Build.VERSION.SDK_INT >= 33) {
          intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        } else {
          @Suppress("DEPRECATION")
          intent.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri
        }
        u?.toString()
      }
      else -> null
    }
  }

  /** Returns a backup file the app was opened with (once), or null. */
  @ReactMethod
  fun consumeIncomingFile(promise: Promise) {
    pendingIncoming?.let {
      pendingIncoming = null
      promise.resolve(it)
      return
    }
    val activity = ctx.currentActivity
    val intent = activity?.intent
    val uri = extractIncoming(intent)
    if (uri != null && activity != null && intent != null) {
      // mark as handled so we don't restore again on next resume
      activity.intent = Intent(intent).setAction(Intent.ACTION_MAIN)
    }
    promise.resolve(uri)
  }

  // ---------------------------------------------------------------- payment reminders (ReminderAlarms.kt)

  @ReactMethod
  fun setReminderAlarms(json: String, promise: Promise) {
    try {
      ReminderAlarms.ensureChannel(ctx)
      promise.resolve(ReminderAlarms.replaceAll(ctx, json))
    } catch (e: Exception) {
      promise.reject("ALARM_FAILED", e.message, e)
    }
  }

  @ReactMethod
  fun reminderPermissions(promise: Promise) {
    promise.resolve(Arguments.createMap().apply {
      putBoolean("notifications", androidx.core.app.NotificationManagerCompat.from(ctx).areNotificationsEnabled())
      putBoolean("exact", ReminderAlarms.canExact(ctx))
    })
  }

  @ReactMethod
  fun openExactAlarmSettings(promise: Promise) {
    try {
      val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        Intent(android.provider.Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + ctx.packageName))
      } else {
        Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + ctx.packageName))
      }
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      ctx.startActivity(intent)
      promise.resolve(null)
    } catch (e: Exception) {
      promise.reject("OPEN_FAILED", e.message, e)
    }
  }

  @ReactMethod
  fun openNotificationSettings(promise: Promise) {
    try {
      val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
          .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, ctx.packageName)
      } else {
        Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + ctx.packageName))
      }
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      ctx.startActivity(intent)
      promise.resolve(null)
    } catch (e: Exception) {
      promise.reject("OPEN_FAILED", e.message, e)
    }
  }

  // ---------------------------------------------------------------- misc

  @ReactMethod
  fun closeActivity() {
    val activity = ctx.currentActivity ?: return
    activity.runOnUiThread { activity.finish() }
  }

  private fun emit(event: String, value: String) {
    if (!ctx.hasActiveReactInstance()) return
    ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit(event, value)
  }

  // Required by NativeEventEmitter
  @ReactMethod
  fun addListener(eventName: String) {}

  @ReactMethod
  fun removeListeners(count: Double) {}
}
