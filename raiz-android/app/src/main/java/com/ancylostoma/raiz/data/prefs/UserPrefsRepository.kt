package com.ancylostoma.raiz.data.prefs

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.time.LocalDate

/** Who uses the app (SPEC 1.1). Anything but DAD hides `voz: "masculina"` phrases. */
enum class Caregiver { DAD, MOM, OTHER }

@Serializable
data class TrustedContact(val name: String, val phone: String)

data class UserSettings(
  val onboardingDone: Boolean = false,
  val birthDate: LocalDate? = null,
  val childName: String? = null,
  val caregiver: Caregiver = Caregiver.DAD,
  val trustedContacts: List<TrustedContact> = emptyList(),
  val sundayCheckEnabled: Boolean = false,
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
      trustedContacts = p[TRUSTED_CONTACTS]?.let(::decodeContacts) ?: emptyList(),
      sundayCheckEnabled = p[SUNDAY_CHECK] ?: false,
    )
  }

  val dailyPhrase: Flow<DailyPhrase?> = store.data.map { p ->
    val id = p[DAILY_PHRASE_ID]
    val date = p[DAILY_PHRASE_DATE]?.let(LocalDate::parse)
    if (id != null && date != null) DailyPhrase(id, date) else null
  }

  suspend fun completeOnboarding(
    birthDate: LocalDate,
    childName: String?,
    caregiver: Caregiver,
    contacts: List<TrustedContact>,
    sundayCheckEnabled: Boolean,
  ) {
    store.edit { p ->
      p[BIRTH_DATE] = birthDate.toString()
      setOrRemove(p, CHILD_NAME, childName?.trim()?.takeIf { it.isNotEmpty() })
      p[CAREGIVER] = caregiver.name
      p[TRUSTED_CONTACTS] = encodeContacts(contacts.take(MAX_CONTACTS))
      p[SUNDAY_CHECK] = sundayCheckEnabled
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

  suspend fun setTrustedContacts(contacts: List<TrustedContact>) {
    store.edit { it[TRUSTED_CONTACTS] = encodeContacts(contacts.take(MAX_CONTACTS)) }
  }

  suspend fun setSundayCheckEnabled(enabled: Boolean) {
    store.edit { it[SUNDAY_CHECK] = enabled }
  }

  suspend fun setDailyPhrase(phrase: DailyPhrase) {
    store.edit {
      it[DAILY_PHRASE_ID] = phrase.phraseId
      it[DAILY_PHRASE_DATE] = phrase.date.toString()
    }
  }

  private fun <T> setOrRemove(p: androidx.datastore.preferences.core.MutablePreferences, key: Preferences.Key<T>, value: T?) {
    if (value == null) p.remove(key) else p[key] = value
  }

  private fun encodeContacts(contacts: List<TrustedContact>): String = json.encodeToString(contacts)

  private fun decodeContacts(text: String): List<TrustedContact> =
    runCatching { json.decodeFromString<List<TrustedContact>>(text) }.getOrDefault(emptyList())

  companion object {
    const val MAX_CONTACTS = 3

    private val json = Json { ignoreUnknownKeys = true }

    private val ONBOARDING_DONE = booleanPreferencesKey("onboarding_done")
    private val BIRTH_DATE = stringPreferencesKey("birth_date")
    private val CHILD_NAME = stringPreferencesKey("child_name")
    private val CAREGIVER = stringPreferencesKey("caregiver")
    private val TRUSTED_CONTACTS = stringPreferencesKey("trusted_contacts")
    private val SUNDAY_CHECK = booleanPreferencesKey("sunday_check_enabled")
    private val DAILY_PHRASE_ID = stringPreferencesKey("daily_phrase_id")
    private val DAILY_PHRASE_DATE = stringPreferencesKey("daily_phrase_date")
  }
}
