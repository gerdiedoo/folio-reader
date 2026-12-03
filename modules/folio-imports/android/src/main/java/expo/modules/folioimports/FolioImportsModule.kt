package expo.modules.folioimports

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.Executors

/** Only files explicitly handed to Folio are copied. No Downloads permission or scan. */
class FolioImportsModule : Module() {
  private val changed: () -> Unit = { sendEvent("onIncoming", emptyMap<String, String>()) }
  private fun context(): Context = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()
  private fun capture(intent: Intent?) { IncomingFiles.capture(context(), intent) }
  override fun definition() = ModuleDefinition {
    Name("FolioImports")
    Events("onIncoming")
    OnCreate {
      IncomingFiles.listeners.add(changed)
      runCatching { IncomingFiles.recover(context()) }.onFailure {
        IncomingFiles.warning(context(), "Incoming EPUB files could not be read. Your Library is kept; use Import EPUB or retry later.")
      }
      capture(appContext.currentActivity?.intent)
    }
    OnDestroy { IncomingFiles.listeners.remove(changed) }
    OnNewIntent { intent -> capture(intent) }
    AsyncFunction("next") { owner: String ->
      capture(appContext.currentActivity?.intent)
      IncomingFiles.next(context(), owner)
    }
    AsyncFunction("prepared") { id: String, owner: String, bookId: String, coverUrl: String ->
      IncomingFiles.prepared(context(), id, owner, bookId, coverUrl)
    }
    AsyncFunction("acknowledge") { id: String, owner: String -> IncomingFiles.acknowledge(context(), id, owner) }
    AsyncFunction("notice") { IncomingFiles.notice(context()) }
  }
}

private object IncomingFiles {
  private val lock = Any()
  private val worker = Executors.newSingleThreadExecutor()
  private val copying = mutableSetOf<String>()
  val listeners = CopyOnWriteArraySet<() -> Unit>()
  private const val MAX_FILE = 64L * 1024 * 1024
  private const val MAX_TOTAL = 128L * 1024 * 1024
  private fun prefs(context: Context) = context.getSharedPreferences("folio-incoming-v1", Context.MODE_PRIVATE)
  private fun directory(context: Context) = File(context.filesDir, "incoming-epubs").also { it.mkdirs() }
  private fun read(context: Context): JSONArray = try { JSONArray(prefs(context).getString("queue", "[]")) }
    catch (_: Exception) { throw IllegalStateException("Incoming EPUB history could not be read safely. Its files have been kept. Use Import EPUB in Library or retry later.") }
  private fun save(context: Context, rows: JSONArray) {
    check(prefs(context).edit().putString("queue", rows.toString()).commit()) { "Incoming files could not be saved. Try sharing the EPUB again." }
  }
  private fun items(rows: JSONArray) = (0 until rows.length()).map { rows.getJSONObject(it) }
  private fun change(context: Context, id: String, action: (JSONObject) -> Unit) = synchronized(lock) {
    val rows = read(context)
    items(rows).find { it.getString("id") == id }?.let(action)
    save(context, rows)
  }
  private fun signal() { listeners.forEach { runCatching { it() } } }
  fun warning(context: Context, message: String) {
    synchronized(lock) { prefs(context).edit().putString("notice", message).commit() }
    signal()
  }
  fun notice(context: Context): String? = synchronized(lock) {
    val value = prefs(context).getString("notice", null)
    if (value != null) check(prefs(context).edit().remove("notice").commit())
    value
  }
  fun recover(context: Context) = synchronized(lock) {
    val rows = read(context)
    var changed = false
    items(rows).forEach { row ->
      val id = row.getString("id")
      if (row.optString("status") == "copying" && !copying.contains(id)) {
        File(directory(context), "$id.part").delete()
        File(directory(context), "$id.epub").delete()
        row.put("status", "error").put("error", "Copying was interrupted. Share or open the EPUB with Folio again.")
        changed = true
      }
    }
    if (changed) save(context, rows)
    val retained = items(rows).map { it.getString("id") }.toSet() + copying
    directory(context).listFiles()?.filter { it.name.matches(Regex("[a-fA-F0-9-]{36}\\.(?:epub|part)")) && it.name.substringBeforeLast('.') !in retained }?.forEach { it.delete() }
  }
  @Suppress("DEPRECATION")
  fun capture(context: Context, intent: Intent?) {
    if (intent == null) return
    if (runCatching { intent.getBooleanExtra("folio.handled", false) }.getOrDefault(true)) return
    val uri: Uri = try {
      when (intent.action) {
        Intent.ACTION_VIEW -> intent.data
        Intent.ACTION_SEND -> (intent.getParcelableExtra<android.os.Parcelable>(Intent.EXTRA_STREAM) as? Uri)
          ?: intent.clipData?.let { if (it.itemCount > 0) it.getItemAt(0).uri else null }
        else -> null
      }
    } catch (_: Exception) { warning(context, "The shared file could not be opened. Share the completed EPUB again."); null } ?: return
    if (uri.scheme != "content") return
    intent.putExtra("folio.handled", true)
    val id = UUID.randomUUID().toString()
    try {
      synchronized(lock) {
        val rows = read(context)
        check(rows.length() < 8) { "The incoming file queue is full. Finish or dismiss its pending files, then share again." }
        rows.put(JSONObject().put("id", id).put("name", "Shared EPUB").put("status", "copying"))
        save(context, rows); copying.add(id)
      }
    } catch (failure: Exception) { warning(context, failure.message ?: "The incoming file could not be queued."); return }
    worker.execute {
      val partial = File(directory(context), "$id.part")
      val destination = File(directory(context), "$id.epub")
      try {
        var name = "Shared book.epub"
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
          if (cursor.moveToFirst()) {
            val column = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (column >= 0) name = (cursor.getString(column) ?: name).substringAfterLast('/').substringAfterLast('\\').take(200)
          }
        }
        val mime = context.contentResolver.getType(uri)
        check(name.endsWith(".epub", ignoreCase = true) || mime == "application/epub+zip") { "Choose an EPUB file, then share or open it with Folio." }
        if (!name.endsWith(".epub", ignoreCase = true)) name += ".epub"
        change(context, id) { it.put("name", name) }
        val used = directory(context).listFiles()?.sumOf { it.length() } ?: 0L
        val allowed = minOf(MAX_FILE, MAX_TOTAL - used)
        check(allowed > 0) { "Pending incoming files use too much storage. Finish or dismiss them before sharing again." }
        var total = 0L
        val input = context.contentResolver.openInputStream(uri) ?: error("Folio could not read this file. Share the EPUB again.")
        input.use { source -> partial.outputStream().use { target ->
          val buffer = ByteArray(64 * 1024)
          while (true) {
            val count = source.read(buffer)
            if (count < 0) break
            total += count
            check(total <= allowed) { "This EPUB exceeds the incoming file storage limit (64 MB per file, 128 MB pending)." }
            target.write(buffer, 0, count)
          }
          target.fd.sync()
        } }
        check(total > 0) { "This file is empty. Download the EPUB completely, then share it again." }
        val header = ByteArray(4)
        val count = partial.inputStream().use { it.read(header) }
        check(count == 4 && header.contentEquals(byteArrayOf(0x50, 0x4b, 0x03, 0x04))) { "This file is not an EPUB archive. Download an EPUB copy, then share it again." }
        check(partial.renameTo(destination)) { "The incoming EPUB could not be saved. Share it again." }
        change(context, id) { it.put("status", "ready").put("uri", Uri.fromFile(destination).toString()) }
      } catch (failure: Exception) {
        partial.delete(); destination.delete()
        val message = if (failure is IllegalStateException) failure.message else "Folio could not read this file. Share or open the completed EPUB again."
        runCatching { change(context, id) { it.put("status", "error").put("error", message) } }
      } finally { synchronized(lock) { copying.remove(id) }; signal() }
    }
  }
  fun next(context: Context, owner: String): Map<String, Any>? = synchronized(lock) {
    check(owner.isNotBlank() && owner.length <= 500)
    val rows = read(context)
    val row = items(rows).find { it.optString("status") != "copying" && (it.optString("owner").isEmpty() || it.optString("owner") == owner) } ?: return@synchronized null
    if (row.optString("owner").isEmpty()) { row.put("owner", owner); save(context, rows) }
    val result = mutableMapOf<String, Any>("id" to row.getString("id"), "name" to row.getString("name"), "uri" to row.optString("uri"))
    if (row.has("error")) result["error"] = row.getString("error")
    if (row.has("bookId")) result["prepared"] = mapOf("id" to row.getString("bookId"), "coverUrl" to row.optString("coverUrl"))
    result
  }
  fun prepared(context: Context, id: String, owner: String, bookId: String, coverUrl: String) = change(context, id) {
    check(it.optString("owner") == owner && bookId.matches(Regex("[a-zA-Z0-9_-]{1,200}")))
    it.put("bookId", bookId).put("coverUrl", coverUrl)
  }
  fun acknowledge(context: Context, id: String, owner: String): Unit = synchronized(lock) {
    val rows = items(read(context))
    val row = rows.find { it.getString("id") == id } ?: return@synchronized
    check(row.optString("owner") == owner)
    check(id.matches(Regex("[a-fA-F0-9-]{36}")))
    // Persist removal first; only this app-owned staged copy is deleted.
    save(context, JSONArray(rows.filter { it.getString("id") != id }))
    File(directory(context), "$id.epub").delete(); File(directory(context), "$id.part").delete()
    Unit
  }
}
