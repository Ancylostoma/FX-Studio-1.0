package com.ancylostoma.raiz.data

import com.ancylostoma.raiz.data.db.TalkDao
import com.ancylostoma.raiz.data.db.TalkDay
import com.ancylostoma.raiz.data.db.TalkSession
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import java.time.Clock
import java.time.Instant
import java.time.LocalDate

/** "Ida y vuelta" sessions: only dates and counts are kept. */
class TalkRepository(private val dao: TalkDao, private val clock: Clock) {

  /** The [DAYS] days up to [today], oldest first, with zero for days without a session. */
  fun week(today: LocalDate): Flow<List<TalkDay>> {
    val from = today.minusDays(DAYS - 1L)
    return dao.observeDays(from, today).map { rows ->
      val byDate = rows.associateBy { it.date }
      (0 until DAYS).map { i ->
        val day = from.plusDays(i.toLong())
        byDate[day] ?: TalkDay(day, 0, 0)
      }
    }
  }

  /** Saves a session that lasted long enough to mean something; returns whether it did. */
  suspend fun save(startedAt: Long, elapsedMs: Long, turns: Int): Boolean {
    if (elapsedMs < MIN_SAVED_MS) return false
    val date = Instant.ofEpochMilli(startedAt).atZone(clock.zone).toLocalDate()
    dao.insert(TalkSession(date = date, startedAt = startedAt, seconds = (elapsedMs / 1000).toInt(), turns = turns))
    return true
  }

  companion object {
    const val DAYS = 7
    /** A session opened and closed by mistake is not saved. */
    const val MIN_SAVED_MS = 5_000L
  }
}
