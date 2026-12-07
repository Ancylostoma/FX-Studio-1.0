package com.ancylostoma.raiz.data.backup

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import com.ancylostoma.raiz.data.CoupleRepository
import com.ancylostoma.raiz.data.PhraseRepository
import com.ancylostoma.raiz.data.ReviewRepository
import com.ancylostoma.raiz.data.db.BackupDao
import com.ancylostoma.raiz.data.db.BackupTables
import com.ancylostoma.raiz.data.db.CustomPhrase
import com.ancylostoma.raiz.data.db.FavoritePhrase
import com.ancylostoma.raiz.data.db.HabitLog
import com.ancylostoma.raiz.data.db.Review
import com.ancylostoma.raiz.data.db.TalkSession
import com.ancylostoma.raiz.data.db.TaskState
import com.ancylostoma.raiz.data.db.WeeklyChore
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import kotlinx.coroutines.flow.first
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.intOrNull
import java.io.File
import java.time.Clock
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.temporal.ChronoUnit

/** What the confirmation shows before a copy replaces the data on the phone. */
data class BackupSummary(
  val createdAt: LocalDateTime,
  val childName: String?,
  val tasksDone: Int,
  val habitDays: Int,
  val reviews: Int,
  val ownPhrases: Int,
)

/** A copy that was read and checked in full; only this can be restored. */
class Backup internal constructor(
  val summary: BackupSummary,
  internal val settings: Map<BackupSettings.Spec, Any>,
  internal val tables: BackupTables,
)

sealed interface ImportCheck {
  data class Ready(val backup: Backup) : ImportCheck
  data class Problem(val reason: Reason) : ImportCheck

  enum class Reason {
    /** Not JSON, or JSON that is not a Raíz copy. */
    NOT_A_COPY,
    /** Made by a newer version of the app, with a format this one does not know. */
    NEWER_APP,
    /** A Raíz copy with something missing or out of range. */
    DAMAGED,
    TOO_BIG,
    UNREADABLE,
  }
}

/**
 * Export, import and "Borrar todos mis datos" (SPEC 6.10). The copy holds every table and
 * the settings in [BackupSettings]; the wallpaper photo stays on the phone. A copy is
 * checked in full before anything is changed.
 */
class BackupRepository(
  private val dao: BackupDao,
  private val store: DataStore<Preferences>,
  private val wallpaperPhoto: File,
  private val clock: Clock,
) {

  suspend fun export(): String {
    val prefs = store.data.first().asMap()
    val settings = prefs.entries
      .filter { (key, _) -> key.name in BackupSettings.byName }
      .sortedBy { (key, _) -> key.name }
      .mapNotNull { (key, value) -> BackupSettings.encode(value)?.let { key.name to it } }
      .toMap()
    val t = dao.read()
    val file = BackupFile(
      app = APP,
      format = FORMAT,
      createdAt = LocalDateTime.now(clock).truncatedTo(ChronoUnit.SECONDS).toString(),
      settings = settings,
      tasks = t.tasks.map { TaskRow(it.taskId, it.done, it.doneAt) },
      habits = t.habits.map { HabitRow(it.date.toString(), it.habitId, it.done) },
      // A review that cannot be read is left out rather than copied as unreadable text.
      reviews = t.reviews.mapNotNull { r -> ReviewRepository.parse(r)?.let { ReviewRow(r.id, r.date.toString(), it.answers) } },
      chores = t.chores.map { ChoreRow(it.weekStart.toString(), it.text, it.done) },
      favorites = t.favorites.map { it.phraseId },
      customPhrases = t.customPhrases.map { CustomRow(it.id, it.text, it.category) },
      talks = t.talks.map { TalkRow(it.id, it.date.toString(), it.startedAt, it.seconds, it.turns) },
    )
    return json.encodeToString(BackupFile.serializer(), file)
  }

  fun check(text: String): ImportCheck {
    val root = runCatching { json.parseToJsonElement(text) as JsonObject }.getOrElse {
      // A copy cut short (a sync that did not finish) is still recognisable as ours.
      val ours = APP_FIELD.containsMatchIn(text.take(200))
      return ImportCheck.Problem(if (ours) ImportCheck.Reason.DAMAGED else ImportCheck.Reason.NOT_A_COPY)
    }
    if ((root["app"] as? JsonPrimitive)?.takeIf { it.isString }?.content != APP) {
      return ImportCheck.Problem(ImportCheck.Reason.NOT_A_COPY)
    }
    val format = (root["formato"] as? JsonPrimitive)?.intOrNull
      ?: return ImportCheck.Problem(ImportCheck.Reason.DAMAGED)
    if (format > FORMAT) return ImportCheck.Problem(ImportCheck.Reason.NEWER_APP)
    return runCatching { ImportCheck.Ready(validate(json.decodeFromJsonElement<BackupFile>(root))) }
      .getOrElse { ImportCheck.Problem(ImportCheck.Reason.DAMAGED) }
  }

  /** Replaces the tables and the copied settings; this phone's own settings stay. */
  suspend fun restore(backup: Backup) {
    dao.replaceAll(backup.tables)
    store.edit { p ->
      BackupSettings.specs.forEach { p.remove(it.key) }
      UserPrefsRepository.RETIRED_KEYS.forEach { p.remove(it) }
      backup.settings.forEach { (spec, value) ->
        @Suppress("UNCHECKED_CAST")
        p[spec.key as Preferences.Key<Any>] = value
      }
      p[ONBOARDING_DONE] = true
    }
  }

  /**
   * Deletes everything. The settings go last: clearing them sends the app back to the
   * first screen, and everything else is already gone by then.
   */
  suspend fun deleteAll() {
    wallpaperPhoto.delete()
    dao.clearAll()
    store.edit { it.clear() }
  }

  private fun validate(file: BackupFile): Backup {
    require(file.format >= 1)
    val createdAt = LocalDateTime.parse(file.createdAt)

    val settings = file.settings.mapNotNull { (name, element) ->
      val spec = BackupSettings.byName[name] ?: return@mapNotNull null // from a newer build: ignored
      val value = requireNotNull(BackupSettings.decode(spec, element)) { name }
      spec to value
    }.toMap()
    // A copy without the birth date would bring back an app that has nothing to show.
    require(settings.keys.any { it.name == "birth_date" })

    val tables = BackupTables(
      tasks = file.tasks.map {
        require(it.id.isNotBlank() && it.id.length <= MAX_ID)
        TaskState(it.id, it.done, it.doneAt)
      },
      habits = file.habits.map {
        require(it.id.isNotBlank() && it.id.length <= MAX_ID)
        HabitLog(LocalDate.parse(it.date), it.id, it.done)
      },
      reviews = file.reviews.map {
        require(it.id > 0 && it.answers.isNotEmpty())
        val clean = it.answers.map { a -> a.copy(note = a.note?.take(ReviewRepository.MAX_NOTE)) }
        Review(it.id, LocalDate.parse(it.date), ReviewRepository.json.encodeToString(clean))
      },
      chores = file.chores.map {
        require(it.text.isNotBlank() && it.text.length <= CoupleRepository.MAX_LENGTH)
        WeeklyChore(LocalDate.parse(it.weekStart), it.text, it.done)
      },
      favorites = file.favorites.map {
        require(it.isNotBlank() && it.length <= MAX_ID)
        FavoritePhrase(it)
      },
      customPhrases = file.customPhrases.map {
        require(it.id > 0 && it.text.isNotBlank() && it.text.length <= PhraseRepository.MAX_CUSTOM_LENGTH)
        require(it.category.isNotBlank() && it.category.length <= MAX_ID)
        CustomPhrase(it.id, it.text, it.category)
      },
      talks = file.talks.map {
        require(it.id > 0 && it.seconds in 0..MAX_TALK_SECONDS && it.turns in 0..MAX_TALK_TURNS)
        TalkSession(it.id, LocalDate.parse(it.date), it.startedAt, it.seconds, it.turns)
      },
    )

    val summary = BackupSummary(
      createdAt = createdAt,
      childName = settings.entries.firstOrNull { it.key.name == "child_name" }?.value as? String,
      tasksDone = tables.tasks.count { it.done },
      habitDays = tables.habits.filter { it.done }.map { it.date }.distinct().size,
      reviews = tables.reviews.size,
      ownPhrases = tables.customPhrases.size,
    )
    return Backup(summary, settings, tables)
  }

  companion object {
    const val APP = "raiz"
    const val FORMAT = 1
    /** A real copy is a few hundred KB at most after years of use. */
    const val MAX_BYTES = 5 * 1024 * 1024
    const val MIME = "application/json"
    private const val MAX_ID = 200
    /** A session stops by itself long before this; a larger value is a damaged copy. */
    private const val MAX_TALK_SECONDS = 24 * 60 * 60
    private const val MAX_TALK_TURNS = 100_000
    private val APP_FIELD = Regex("\"app\"\\s*:\\s*\"$APP\"")

    private val ONBOARDING_DONE = booleanPreferencesKey("onboarding_done")

    @OptIn(ExperimentalSerializationApi::class)
    val json = Json {
      prettyPrint = true
      encodeDefaults = true
      explicitNulls = false
      ignoreUnknownKeys = true
    }

    fun fileName(date: LocalDate) = "raiz-copia-$date.json"
  }
}
