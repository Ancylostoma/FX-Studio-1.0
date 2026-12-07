package com.ancylostoma.raiz.data.backup

import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.core.stringSetPreferencesKey
import com.ancylostoma.raiz.data.AreaAnswer
import com.ancylostoma.raiz.data.prefs.Caregiver
import com.ancylostoma.raiz.data.prefs.ThemeMode
import com.ancylostoma.raiz.data.prefs.WallpaperInterval
import com.ancylostoma.raiz.data.prefs.WallpaperTarget
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.longOrNull
import java.time.LocalDate

/**
 * The copy file (SPEC 6.10): one JSON the person keeps wherever they like. Field names are
 * in Spanish because the file can be opened by hand; dates are ISO-8601. Settings keep the
 * app's internal key names.
 */
@Serializable
data class BackupFile(
  @SerialName("app") val app: String,
  @SerialName("formato") val format: Int,
  @SerialName("creada") val createdAt: String,
  @SerialName("ajustes") val settings: Map<String, JsonElement> = emptyMap(),
  @SerialName("tareas") val tasks: List<TaskRow> = emptyList(),
  @SerialName("habitos") val habits: List<HabitRow> = emptyList(),
  @SerialName("revisiones") val reviews: List<ReviewRow> = emptyList(),
  @SerialName("encargos") val chores: List<ChoreRow> = emptyList(),
  @SerialName("favoritas") val favorites: List<String> = emptyList(),
  @SerialName("mis_frases") val customPhrases: List<CustomRow> = emptyList(),
  // Added after format 1 shipped; optional, so older copies still read and older apps skip it.
  @SerialName("conversaciones") val talks: List<TalkRow> = emptyList(),
)

/** An "Ida y vuelta" session: when, how long and how many turns. There is never any sound. */
@Serializable
data class TalkRow(
  @SerialName("id") val id: Long,
  @SerialName("fecha") val date: String,
  @SerialName("inicio") val startedAt: Long,
  @SerialName("segundos") val seconds: Int,
  @SerialName("turnos") val turns: Int,
)

@Serializable
data class TaskRow(
  @SerialName("id") val id: String,
  @SerialName("hecha") val done: Boolean,
  @SerialName("cuando") val doneAt: Long? = null,
)

@Serializable
data class HabitRow(
  @SerialName("fecha") val date: String,
  @SerialName("id") val id: String,
  @SerialName("hecho") val done: Boolean,
)

@Serializable
data class ReviewRow(
  @SerialName("id") val id: Long,
  @SerialName("fecha") val date: String,
  @SerialName("respuestas") val answers: List<AreaAnswer>,
)

@Serializable
data class ChoreRow(
  @SerialName("semana") val weekStart: String,
  @SerialName("texto") val text: String,
  @SerialName("hecho") val done: Boolean,
)

@Serializable
data class CustomRow(
  @SerialName("id") val id: Long,
  @SerialName("texto") val text: String,
  @SerialName("categoria") val category: String,
)

/**
 * Settings that travel in the copy, with their type and what a valid value is. A setting
 * that is not listed here is not exported and is ignored on import.
 */
internal object BackupSettings {
  enum class Kind { BOOL, INT, LONG, STRING, STRING_SET }

  class Spec(val name: String, val kind: Kind, private val check: (Any) -> Boolean = { true }) {
    val key: Preferences.Key<*> = when (kind) {
      Kind.BOOL -> booleanPreferencesKey(name)
      Kind.INT -> intPreferencesKey(name)
      Kind.LONG -> longPreferencesKey(name)
      Kind.STRING -> stringPreferencesKey(name)
      Kind.STRING_SET -> stringSetPreferencesKey(name)
    }

    fun isValid(value: Any): Boolean = check(value)
  }

  private fun bool(name: String) = Spec(name, Kind.BOOL)
  private fun text(name: String, max: Int = 200, check: (String) -> Boolean = { true }) =
    Spec(name, Kind.STRING) { (it as String).let { s -> s.isNotBlank() && s.length <= max && check(s) } }
  private fun date(name: String) = text(name, 10) { runCatching { LocalDate.parse(it) }.isSuccess }
  private fun <E : Enum<E>> choice(name: String, values: List<E>) = text(name) { s -> values.any { it.name == s } }
  private fun minutes(name: String) = Spec(name, Kind.INT) { (it as Int) in 0 until 24 * 60 }
  private fun ids(name: String) = Spec(name, Kind.STRING_SET) { (it as Set<*>).all { s -> s is String && s.isNotBlank() && s.length <= 200 } }

  val specs: List<Spec> = listOf(
    // Who uses the app and the child.
    bool("onboarding_done"),
    date("birth_date"),
    text("child_name", max = 100),
    choice("caregiver", Caregiver.entries),
    choice("theme_mode", ThemeMode.entries),
    text("daily_phrase_id"),
    date("daily_phrase_date"),
    // Which phrases rotate.
    bool("rotation_all_categories"),
    ids("rotation_categories"),
    bool("rotation_include_custom"),
    bool("rotation_discreet"),
    // How the wallpaper looks. Whether it is on is not copied: see [LOCAL].
    choice("wallpaper_interval", WallpaperInterval.entries),
    choice("wallpaper_target", WallpaperTarget.entries),
    Spec("wallpaper_gradient", Kind.INT) { (it as Int) >= 0 },
    text("wallpaper_phrase_id"),
    // Phrases in notifications.
    bool("notif_enabled"),
    minutes("notif_time_morning_minutes"),
    minutes("notif_time_midday_minutes"),
    minutes("notif_time_minutes"),
    bool("notif_slot_morning_on"),
    bool("notif_slot_midday_on"),
    bool("notif_slot_night_on"),
    minutes("quiet_start_minutes"),
    minutes("quiet_end_minutes"),
    // Widget.
    text("widget_phrase_id"),
    bool("widget_pinned"),
    // Reminders, so an imported copy does not remind again what was already reminded.
    date("review_due"),
    date("review_reminded"),
    ids("consults_reminded"),
  )

  val byName: Map<String, Spec> = specs.associateBy { it.name }

  /**
   * Settings that belong to this phone and stay as they are on import: whether the
   * wallpaper rotates and with the photo (the photo is not in the copy, and turning the
   * wallpaper on changes the phone, so it is done by hand), when a phrase or a widget
   * update last happened here, and which phrase the animated wallpaper is on.
   */
  val LOCAL: Set<String> = setOf(
    "wallpaper_enabled",
    "wallpaper_use_photo",
    "notif_last_slot",
    "notif_last_sent",
    "widget_updated_at",
    "live_wallpaper_slot",
  )

  fun encode(value: Any): JsonElement? = when (value) {
    is Boolean -> JsonPrimitive(value)
    is Int -> JsonPrimitive(value)
    is Long -> JsonPrimitive(value)
    is String -> JsonPrimitive(value)
    is Set<*> -> JsonArray(value.map { JsonPrimitive(it as String) }.sortedBy { it.content })
    else -> null
  }

  /** The typed value, or null if [element] is not a valid value for [spec]. */
  fun decode(spec: Spec, element: JsonElement): Any? {
    val value: Any? = when (spec.kind) {
      Kind.STRING_SET -> (element as? JsonArray)?.let { array ->
        val items = array.map { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.content }
        if (items.any { it == null }) null else items.filterNotNull().toSet()
      }
      else -> (element as? JsonPrimitive)?.let { p ->
        when (spec.kind) {
          Kind.BOOL -> p.takeIf { !it.isString }?.booleanOrNull
          Kind.INT -> p.takeIf { !it.isString }?.intOrNull
          Kind.LONG -> p.takeIf { !it.isString }?.longOrNull
          Kind.STRING -> p.takeIf { it.isString }?.content
          Kind.STRING_SET -> null
        }
      }
    }
    return value?.takeIf(spec::isValid)
  }
}
