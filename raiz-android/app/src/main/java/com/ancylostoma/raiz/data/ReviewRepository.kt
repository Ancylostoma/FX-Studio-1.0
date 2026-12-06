package com.ancylostoma.raiz.data

import com.ancylostoma.raiz.data.db.Review
import com.ancylostoma.raiz.data.db.ReviewDao
import com.ancylostoma.raiz.data.prefs.ReminderPrefs
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.time.Clock
import java.time.LocalDate

/** "Sí / A medias / No" (SPEC 6.5). */
@Serializable
enum class ReviewAnswer {
  @SerialName("si") YES,
  @SerialName("a_medias") PARTLY,
  @SerialName("no") NO,
}

/** One area of the quarterly review. [area] is the area name from the plan, so old answers stay readable. */
@Serializable
data class AreaAnswer(
  @SerialName("area") val area: String,
  @SerialName("respuesta") val answer: ReviewAnswer,
  @SerialName("nota") val note: String? = null,
)

data class SavedReview(val id: Long, val date: LocalDate, val answers: List<AreaAnswer>)

/** Quarterly reviews (SPEC 6.5): saved with the date, and the next one is due 90 days later. */
class ReviewRepository(
  private val dao: ReviewDao,
  private val reminders: ReminderPrefs,
  private val clock: Clock,
) {
  val history: Flow<List<SavedReview>> = dao.observeAll().map { list -> list.mapNotNull(::parse) }

  val reminderState = reminders.state

  suspend fun save(answers: List<AreaAnswer>): LocalDate {
    val today = LocalDate.now(clock)
    val clean = answers.map { a -> a.copy(note = a.note?.trim()?.takeIf { it.isNotEmpty() }?.take(MAX_NOTE)) }
    dao.insert(Review(date = today, answersJson = json.encodeToString(clean)))
    val next = today.plusDays(INTERVAL_DAYS)
    reminders.setReviewDue(next)
    return next
  }

  companion object {
    const val INTERVAL_DAYS = 90L
    const val MAX_NOTE = 280

    val json = Json { ignoreUnknownKeys = true }

    fun parse(review: Review): SavedReview? =
      runCatching { SavedReview(review.id, review.date, json.decodeFromString<List<AreaAnswer>>(review.answersJson)) }.getOrNull()
  }
}
