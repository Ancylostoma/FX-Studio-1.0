package com.ancylostoma.raiz.data

import com.ancylostoma.raiz.data.db.ChoreDao
import com.ancylostoma.raiz.data.db.WeeklyChore
import kotlinx.coroutines.flow.Flow
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.temporal.TemporalAdjusters

/**
 * The husband part kept from SPEC 6.9: "Pregúntale hoy" on Wednesdays and the weekly chore
 * ("Esta semana, de esto me encargo yo"), shown until it is marked done. No reminders.
 */
class CoupleRepository(private val dao: ChoreDao) {

  val pending: Flow<WeeklyChore?> = dao.observePending()

  fun week(date: LocalDate): Flow<WeeklyChore?> = dao.observeWeek(weekStart(date))

  /** Saves this week's chore, replacing one not done yet. False if blank or too long. */
  suspend fun choose(text: String, today: LocalDate): Boolean {
    val clean = text.trim().replace(Regex("\\s+"), " ")
    if (clean.isEmpty() || clean.length > MAX_LENGTH) return false
    dao.deletePending()
    dao.upsert(WeeklyChore(weekStart(today), clean, done = false))
    return true
  }

  suspend fun setDone(chore: WeeklyChore, done: Boolean) = dao.upsert(chore.copy(done = done))

  companion object {
    const val MAX_LENGTH = 80

    /** Weeks start on Monday. */
    fun weekStart(date: LocalDate): LocalDate = date.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))

    /** SPEC 6.9: the section appears on Wednesdays. */
    fun isCoupleDay(date: LocalDate) = date.dayOfWeek == DayOfWeek.WEDNESDAY
  }
}
