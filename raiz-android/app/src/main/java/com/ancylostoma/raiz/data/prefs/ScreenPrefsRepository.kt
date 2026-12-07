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
import java.time.LocalDateTime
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

/** The three moments of the day a phrase can arrive (owner's choice: three a day). */
enum class PhraseSlot(val defaultTime: LocalTime) {
  MORNING(LocalTime.of(8, 0)),
  MIDDAY(LocalTime.of(13, 30)),
  NIGHT(LocalTime.of(20, 30)),
}

data class SlotSetting(val slot: PhraseSlot, val time: LocalTime, val enabled: Boolean = true)

data class NotificationSettings(
  val enabled: Boolean = true,
  val slots: List<SlotSetting> = PhraseSlot.entries.map { SlotSetting(it, it.defaultTime) },
  val quietStart: LocalTime = LocalTime.of(22, 0),
  val quietEnd: LocalTime = LocalTime.of(7, 0),
  /** Date and time of the last slot that went out. */
  val lastSent: LocalDateTime? = null,
) {
  /** Times that send a phrase; empty if the whole thing is off. */
  val activeTimes: List<LocalTime> get() = if (enabled) slots.filter { it.enabled }.map { it.time } else emptyList()
}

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
      slots = PhraseSlot.entries.map { slot ->
        SlotSetting(
          slot,
          time = p[slotTimeKey(slot)]?.let(::minutesToTime) ?: slot.defaultTime,
          enabled = p[slotOnKey(slot)] ?: true,
        )
      },
      quietStart = p[QUIET_START]?.let(::minutesToTime) ?: d.quietStart,
      quietEnd = p[QUIET_END]?.let(::minutesToTime) ?: d.quietEnd,
      lastSent = p[NOTIF_LAST_SLOT]?.let { runCatching { LocalDateTime.parse(it) }.getOrNull() },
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

  /** The part of the day whose phrase the animated wallpaper shows (see LiveSchedule.slotKey). */
  val liveSlot: Flow<String?> = store.data.map { it[LIVE_SLOT] }
  suspend fun setLiveSlot(key: String) = store.edit { it[LIVE_SLOT] = key }

  suspend fun setNotificationsEnabled(value: Boolean) = store.edit { it[NOTIF_ENABLED] = value }
  suspend fun setSlotTime(slot: PhraseSlot, time: LocalTime) = store.edit { it[slotTimeKey(slot)] = timeToMinutes(time) }
  suspend fun setSlotEnabled(slot: PhraseSlot, value: Boolean) = store.edit { it[slotOnKey(slot)] = value }
  suspend fun setQuietHours(start: LocalTime, end: LocalTime) = store.edit {
    it[QUIET_START] = timeToMinutes(start)
    it[QUIET_END] = timeToMinutes(end)
  }
  suspend fun setNotificationSent(slot: LocalDateTime) = store.edit {
    it[NOTIF_LAST_SLOT] = slot.toString()
    it.remove(NOTIF_LAST_SENT)
  }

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
    val LIVE_SLOT = stringPreferencesKey("live_wallpaper_slot")

    val NOTIF_ENABLED = booleanPreferencesKey("notif_enabled")
    /** The night slot keeps the phase 2 key, so a time chosen then is kept. */
    val NOTIF_TIME = intPreferencesKey("notif_time_minutes")
    val NOTIF_TIME_MORNING = intPreferencesKey("notif_time_morning_minutes")
    val NOTIF_TIME_MIDDAY = intPreferencesKey("notif_time_midday_minutes")
    val QUIET_START = intPreferencesKey("quiet_start_minutes")
    val QUIET_END = intPreferencesKey("quiet_end_minutes")
    /** Phase 2 (one a day): replaced by [NOTIF_LAST_SLOT]. */
    val NOTIF_LAST_SENT = stringPreferencesKey("notif_last_sent")
    val NOTIF_LAST_SLOT = stringPreferencesKey("notif_last_slot")

    fun slotTimeKey(slot: PhraseSlot) = when (slot) {
      PhraseSlot.MORNING -> NOTIF_TIME_MORNING
      PhraseSlot.MIDDAY -> NOTIF_TIME_MIDDAY
      PhraseSlot.NIGHT -> NOTIF_TIME
    }

    fun slotOnKey(slot: PhraseSlot) = booleanPreferencesKey("notif_slot_${slot.name.lowercase()}_on")

    val WIDGET_PHRASE = stringPreferencesKey("widget_phrase_id")
    val WIDGET_PINNED = booleanPreferencesKey("widget_pinned")
    val WIDGET_UPDATED = longPreferencesKey("widget_updated_at")

    fun timeToMinutes(t: LocalTime) = t.hour * 60 + t.minute
    fun minutesToTime(m: Int): LocalTime = LocalTime.of((m / 60) % 24, m % 60)
  }
}
