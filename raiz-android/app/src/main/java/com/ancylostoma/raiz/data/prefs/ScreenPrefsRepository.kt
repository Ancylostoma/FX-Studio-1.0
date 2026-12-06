package com.ancylostoma.raiz.data.prefs

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.core.stringSetPreferencesKey
import com.ancylostoma.raiz.domain.PickRules
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import java.time.LocalDate
import java.time.LocalTime

/** Which phrases rotate on the phone (SPEC 6.6). Null categories means all of them. */
data class RotationSettings(
  val activeCategories: Set<String>? = null,
  val includeCustom: Boolean = true,
  val discreet: Boolean = true,
)

enum class WallpaperInterval(val hours: Long) { EVERY_6H(6), EVERY_12H(12), DAILY(24) }

/** Where the wallpaper goes; maps to WallpaperManager.FLAG_SYSTEM / FLAG_LOCK. */
enum class WallpaperTarget { HOME, LOCK, BOTH }

data class WallpaperSettings(
  val enabled: Boolean = false,
  val interval: WallpaperInterval = WallpaperInterval.DAILY,
  val target: WallpaperTarget = WallpaperTarget.BOTH,
  val gradient: Int = 0,
  val usePhoto: Boolean = false,
  val phraseId: String? = null,
)

data class NotificationSettings(
  val enabled: Boolean = true,
  val time: LocalTime = LocalTime.of(20, 30),
  val quietStart: LocalTime = LocalTime.of(22, 0),
  val quietEnd: LocalTime = LocalTime.of(7, 0),
  val lastSent: LocalDate? = null,
)

/** The widget phrase. A pinned phrase stays until "otra" or another pin. */
data class WidgetState(val phraseId: String? = null, val pinned: Boolean = false)

/** Phase 2 settings: phrases on the phone's screens. Same DataStore file as [UserPrefsRepository]. */
class ScreenPrefsRepository(private val store: DataStore<Preferences>) {

  val rotation: Flow<RotationSettings> = store.data.map { p ->
    RotationSettings(
      activeCategories = if (p[ALL_CATEGORIES] != false) null else p[ACTIVE_CATEGORIES].orEmpty(),
      includeCustom = p[INCLUDE_CUSTOM] ?: true,
      discreet = p[DISCREET] ?: true,
    )
  }

  val wallpaper: Flow<WallpaperSettings> = store.data.map { p ->
    WallpaperSettings(
      enabled = p[WP_ENABLED] ?: false,
      interval = p[WP_INTERVAL]?.let { runCatching { WallpaperInterval.valueOf(it) }.getOrNull() } ?: WallpaperInterval.DAILY,
      target = p[WP_TARGET]?.let { runCatching { WallpaperTarget.valueOf(it) }.getOrNull() } ?: WallpaperTarget.BOTH,
      gradient = p[WP_GRADIENT] ?: 0,
      usePhoto = p[WP_PHOTO] ?: false,
      phraseId = p[WP_PHRASE],
    )
  }

  val notifications: Flow<NotificationSettings> = store.data.map { p ->
    val d = NotificationSettings()
    NotificationSettings(
      enabled = p[NOTIF_ENABLED] ?: d.enabled,
      time = p[NOTIF_TIME]?.let(::minutesToTime) ?: d.time,
      quietStart = p[QUIET_START]?.let(::minutesToTime) ?: d.quietStart,
      quietEnd = p[QUIET_END]?.let(::minutesToTime) ?: d.quietEnd,
      lastSent = p[NOTIF_LAST_SENT]?.let(LocalDate::parse),
    )
  }

  val widget: Flow<WidgetState> = store.data.map { p -> WidgetState(p[WIDGET_PHRASE], p[WIDGET_PINNED] ?: false) }

  /** Picker rules for the screens, given who uses the app. */
  suspend fun rules(caregiver: Caregiver): PickRules {
    val r = rotation.first()
    return PickRules(
      activeCategories = r.activeCategories,
      includeCustom = r.includeCustom,
      discreet = r.discreet,
      caregiverIsDad = caregiver == Caregiver.DAD,
    )
  }

  suspend fun setActiveCategories(categories: Set<String>?) = store.edit {
    if (categories == null) {
      it[ALL_CATEGORIES] = true
      it.remove(ACTIVE_CATEGORIES)
    } else {
      it[ALL_CATEGORIES] = false
      it[ACTIVE_CATEGORIES] = categories
    }
  }

  suspend fun setIncludeCustom(value: Boolean) = store.edit { it[INCLUDE_CUSTOM] = value }
  suspend fun setDiscreet(value: Boolean) = store.edit { it[DISCREET] = value }

  suspend fun setWallpaperEnabled(value: Boolean) = store.edit { it[WP_ENABLED] = value }
  suspend fun setWallpaperInterval(value: WallpaperInterval) = store.edit { it[WP_INTERVAL] = value.name }
  suspend fun setWallpaperTarget(value: WallpaperTarget) = store.edit { it[WP_TARGET] = value.name }
  suspend fun setWallpaperGradient(index: Int) = store.edit {
    it[WP_GRADIENT] = index
    it[WP_PHOTO] = false
  }
  suspend fun setWallpaperUsePhoto(value: Boolean) = store.edit { it[WP_PHOTO] = value }
  suspend fun setWallpaperPhrase(id: String) = store.edit { it[WP_PHRASE] = id }

  suspend fun setNotificationsEnabled(value: Boolean) = store.edit { it[NOTIF_ENABLED] = value }
  suspend fun setNotificationTime(time: LocalTime) = store.edit { it[NOTIF_TIME] = timeToMinutes(time) }
  suspend fun setQuietHours(start: LocalTime, end: LocalTime) = store.edit {
    it[QUIET_START] = timeToMinutes(start)
    it[QUIET_END] = timeToMinutes(end)
  }
  suspend fun setNotificationSent(date: LocalDate) = store.edit { it[NOTIF_LAST_SENT] = date.toString() }

  suspend fun setWidgetPhrase(id: String, pinned: Boolean) = store.edit {
    it[WIDGET_PHRASE] = id
    it[WIDGET_PINNED] = pinned
    it[WIDGET_UPDATED] = System.currentTimeMillis()
  }

  private companion object {
    val ALL_CATEGORIES = booleanPreferencesKey("rotation_all_categories")
    val ACTIVE_CATEGORIES = stringSetPreferencesKey("rotation_categories")
    val INCLUDE_CUSTOM = booleanPreferencesKey("rotation_include_custom")
    val DISCREET = booleanPreferencesKey("rotation_discreet")

    val WP_ENABLED = booleanPreferencesKey("wallpaper_enabled")
    val WP_INTERVAL = stringPreferencesKey("wallpaper_interval")
    val WP_TARGET = stringPreferencesKey("wallpaper_target")
    val WP_GRADIENT = intPreferencesKey("wallpaper_gradient")
    val WP_PHOTO = booleanPreferencesKey("wallpaper_use_photo")
    val WP_PHRASE = stringPreferencesKey("wallpaper_phrase_id")

    val NOTIF_ENABLED = booleanPreferencesKey("notif_enabled")
    val NOTIF_TIME = intPreferencesKey("notif_time_minutes")
    val QUIET_START = intPreferencesKey("quiet_start_minutes")
    val QUIET_END = intPreferencesKey("quiet_end_minutes")
    val NOTIF_LAST_SENT = stringPreferencesKey("notif_last_sent")

    val WIDGET_PHRASE = stringPreferencesKey("widget_phrase_id")
    val WIDGET_PINNED = booleanPreferencesKey("widget_pinned")
    val WIDGET_UPDATED = longPreferencesKey("widget_updated_at")

    fun timeToMinutes(t: LocalTime) = t.hour * 60 + t.minute
    fun minutesToTime(m: Int): LocalTime = LocalTime.of((m / 60) % 24, m % 60)
  }
}
