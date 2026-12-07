package com.ancylostoma.raiz.data.prefs

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.MutablePreferences
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import java.time.LocalDate

/** Who uses the app (SPEC 1.1). Anything but DAD hides `voz: "masculina"` phrases. */
enum class Caregiver { DAD, MOM, OTHER }

/** Light or dark: the phone's choice by default, or fixed in the app's settings. */
enum class ThemeMode { SYSTEM, LIGHT, DARK }

data class UserSettings(
  val onboardingDone: Boolean = false,
  val birthDate: LocalDate? = null,
  val childName: String? = null,
  val caregiver: Caregiver = Caregiver.DAD,
  val themeMode: ThemeMode = ThemeMode.SYSTEM,
)

/** The phrase on the Today card, kept for the whole day until "otra" is tapped. */
data class DailyPhrase(val phraseId: String, val date: LocalDate)

class UserPrefsRepository(private val store: DataStore<Preferences>) {

  val settings: Flow<UserSettings> = store.data.map { p ->
    UserSettings(
      onboardingDone = p[ONBOARDING_DONE] ?: false,
      birthDate = p[BIRTH_DATE]?.let(LocalDate::parse),
      childName = p[CHILD_NAME]?.takeIf { it.isNotBlank() },
      caregiver = p[CAREGIVER]?.let { runCatching { Caregiver.valueOf(it) }.getOrNull() } ?: Caregiver.DAD,
      themeMode = p[THEME]?.let { runCatching { ThemeMode.valueOf(it) }.getOrNull() } ?: ThemeMode.SYSTEM,
    )
  }

  val dailyPhrase: Flow<DailyPhrase?> = store.data.map { p ->
    val id = p[DAILY_PHRASE_ID]
    val date = p[DAILY_PHRASE_DATE]?.let(LocalDate::parse)
    if (id != null && date != null) DailyPhrase(id, date) else null
  }

  suspend fun completeOnboarding(birthDate: LocalDate, childName: String?, caregiver: Caregiver) {
    store.edit { p ->
      p[BIRTH_DATE] = birthDate.toString()
      setOrRemove(p, CHILD_NAME, childName?.trim()?.takeIf { it.isNotEmpty() })
      p[CAREGIVER] = caregiver.name
      p[ONBOARDING_DONE] = true
    }
  }

  suspend fun setChild(birthDate: LocalDate, childName: String?) {
    store.edit { p ->
      p[BIRTH_DATE] = birthDate.toString()
      setOrRemove(p, CHILD_NAME, childName?.trim()?.takeIf { it.isNotEmpty() })
    }
  }

  suspend fun setCaregiver(caregiver: Caregiver) {
    store.edit { it[CAREGIVER] = caregiver.name }
  }

  suspend fun setThemeMode(mode: ThemeMode) {
    store.edit { it[THEME] = mode.name }
  }

  suspend fun setDailyPhrase(phrase: DailyPhrase) {
    store.edit {
      it[DAILY_PHRASE_ID] = phrase.phraseId
      it[DAILY_PHRASE_DATE] = phrase.date.toString()
    }
  }

  /**
   * Deletes settings of features that were removed (trusted contacts, Sunday check), so
   * phones that ran an earlier build do not keep that data around unseen.
   */
  suspend fun removeRetiredKeys() {
    store.edit { p -> RETIRED_KEYS.forEach { p.remove(it) } }
  }

  private fun <T> setOrRemove(p: MutablePreferences, key: Preferences.Key<T>, value: T?) {
    if (value == null) p.remove(key) else p[key] = value
  }

  companion object {
    private val ONBOARDING_DONE = booleanPreferencesKey("onboarding_done")
    private val BIRTH_DATE = stringPreferencesKey("birth_date")
    private val CHILD_NAME = stringPreferencesKey("child_name")
    private val CAREGIVER = stringPreferencesKey("caregiver")
    private val DAILY_PHRASE_ID = stringPreferencesKey("daily_phrase_id")
    private val DAILY_PHRASE_DATE = stringPreferencesKey("daily_phrase_date")
    private val THEME = stringPreferencesKey("theme_mode")

    internal val RETIRED_KEYS: List<Preferences.Key<*>> = listOf(
      stringPreferencesKey("trusted_contacts"),
      booleanPreferencesKey("sunday_check_enabled"),
    )
  }
}
