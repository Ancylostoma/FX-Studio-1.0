package com.ancylostoma.raiz.data.prefs

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.core.stringSetPreferencesKey
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import java.time.LocalDate

data class ReminderState(
  /** When the next quarterly review is due (SPEC 6.5: 90 days after the last one). */
  val reviewDue: LocalDate? = null,
  /** The due date already reminded, so each review is reminded once, never nagged. */
  val reviewReminded: LocalDate? = null,
  /** Pediatric visit tasks already reminded (SPEC 7.5), once each. */
  val consultsReminded: Set<String> = emptySet(),
)

/** Reminders state, in the same DataStore file as the other settings. */
class ReminderPrefs(private val store: DataStore<Preferences>) {

  val state: Flow<ReminderState> = store.data.map { p ->
    ReminderState(
      reviewDue = p[REVIEW_DUE]?.let(::parseDate),
      reviewReminded = p[REVIEW_REMINDED]?.let(::parseDate),
      consultsReminded = p[CONSULTS_REMINDED].orEmpty(),
    )
  }

  suspend fun setReviewDue(date: LocalDate) = store.edit { it[REVIEW_DUE] = date.toString() }

  /** The first review is due 90 days after the app is first used with this version. */
  suspend fun ensureReviewDue(date: LocalDate) {
    if (state.first().reviewDue == null) setReviewDue(date)
  }

  suspend fun setReviewReminded(date: LocalDate) = store.edit { it[REVIEW_REMINDED] = date.toString() }

  suspend fun addConsultReminded(taskId: String) = store.edit { it[CONSULTS_REMINDED] = it[CONSULTS_REMINDED].orEmpty() + taskId }

  private companion object {
    val REVIEW_DUE = stringPreferencesKey("review_due")
    val REVIEW_REMINDED = stringPreferencesKey("review_reminded")
    val CONSULTS_REMINDED = stringSetPreferencesKey("consults_reminded")

    fun parseDate(text: String): LocalDate? = runCatching { LocalDate.parse(text) }.getOrNull()
  }
}
