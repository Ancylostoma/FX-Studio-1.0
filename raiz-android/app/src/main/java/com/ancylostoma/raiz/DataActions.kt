package com.ancylostoma.raiz

import android.content.Context
import android.net.Uri
import androidx.core.app.NotificationManagerCompat
import com.ancylostoma.raiz.data.ReviewRepository
import com.ancylostoma.raiz.data.backup.Backup
import com.ancylostoma.raiz.data.backup.BackupRepository
import com.ancylostoma.raiz.data.backup.ImportCheck
import com.ancylostoma.raiz.data.prefs.NotificationSettings
import com.ancylostoma.raiz.data.prefs.ReminderPrefs
import com.ancylostoma.raiz.data.prefs.ScreenPrefsRepository
import com.ancylostoma.raiz.data.prefs.WallpaperSettings
import com.ancylostoma.raiz.ui.settings.DataService
import com.ancylostoma.raiz.widget.PhraseWidget
import com.ancylostoma.raiz.work.WorkScheduler
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.time.Clock
import java.time.LocalDate

/** The file side of export and import (Storage Access Framework), and what follows each change. */
class DataActions(
  private val context: Context,
  private val backup: BackupRepository,
  private val screenPrefs: ScreenPrefsRepository,
  private val reminderPrefs: ReminderPrefs,
  private val work: WorkScheduler,
  private val clock: Clock,
) : DataService {

  override suspend fun export(uri: Uri): Boolean = withContext(Dispatchers.IO) {
    runCatching {
      val text = backup.export()
      val out = checkNotNull(context.contentResolver.openOutputStream(uri))
      out.use { it.write(text.toByteArray(Charsets.UTF_8)) }
    }.isSuccess
  }

  override suspend fun check(uri: Uri): ImportCheck = withContext(Dispatchers.IO) {
    val bytes = runCatching { context.contentResolver.openInputStream(uri)?.use { it.readAtMost(BackupRepository.MAX_BYTES + 1) } }
      .getOrNull() ?: return@withContext ImportCheck.Problem(ImportCheck.Reason.UNREADABLE)
    if (bytes.size > BackupRepository.MAX_BYTES) return@withContext ImportCheck.Problem(ImportCheck.Reason.TOO_BIG)
    backup.check(bytes.toString(Charsets.UTF_8))
  }

  override suspend fun restore(backup: Backup) = withContext(Dispatchers.IO) {
    this@DataActions.backup.restore(backup)
    afterChange(screenPrefs.notifications.first())
  }

  override suspend fun deleteAll() = withContext(Dispatchers.IO) {
    NotificationManagerCompat.from(context).cancelAll()
    work.syncWallpaper(WallpaperSettings(enabled = false))
    backup.deleteAll()
    afterChange(NotificationSettings())
  }

  /** Books the phrases and reminders for the new settings, as a first launch does. */
  private suspend fun afterChange(notifications: NotificationSettings) {
    work.scheduleDailyPhrase(notifications, replace = true)
    work.scheduleReminders(replace = true)
    reminderPrefs.ensureReviewDue(LocalDate.now(clock).plusDays(ReviewRepository.INTERVAL_DAYS))
    runCatching { PhraseWidget.refresh(context) }
  }

  private fun InputStream.readAtMost(limit: Int): ByteArray {
    val out = ByteArrayOutputStream()
    val buffer = ByteArray(16 * 1024)
    while (out.size() < limit) {
      val n = read(buffer, 0, minOf(buffer.size, limit - out.size()))
      if (n < 0) break
      out.write(buffer, 0, n)
    }
    return out.toByteArray()
  }
}
