package com.ancylostoma.raiz.domain

import java.time.LocalDate
import java.time.temporal.ChronoUnit
import kotlin.math.ceil

/** "This week: [goodDays] of [days] days with most habits" (SPEC 6.4). */
data class WeekSummary(val goodDays: Int, val days: Int) {
  /** Under 3 good days in a full week: the gentle "Semana dura" message instead of the count. */
  val hard: Boolean get() = days == WeeklySummary.WINDOW && goodDays < WeeklySummary.HARD_BELOW
}

object WeeklySummary {
  const val WINDOW = 7
  const val HARD_BELOW = 3
  private const val SHARE = 0.6

  /**
   * The last 7 days, today included. A day counts if at least 60 % of [habitIds] were checked.
   * Days before [firstUse] (the first habit ever checked) are left out, so someone who just
   * started does not read "1 of 7". Null when there is nothing to summarise.
   */
  fun compute(
    today: LocalDate,
    habitIds: Collection<String>,
    doneByDay: Map<LocalDate, Set<String>>,
    firstUse: LocalDate?,
  ): WeekSummary? {
    if (habitIds.isEmpty() || firstUse == null || firstUse.isAfter(today)) return null
    val from = maxOf(today.minusDays(WINDOW - 1L), firstUse)
    val days = ChronoUnit.DAYS.between(from, today).toInt() + 1
    val needed = ceil(habitIds.size * SHARE).toInt()
    val ids = habitIds.toSet()
    val good = (0 until days).count { i -> doneByDay[from.plusDays(i.toLong())].orEmpty().count { it in ids } >= needed }
    return WeekSummary(good, days)
  }
}
