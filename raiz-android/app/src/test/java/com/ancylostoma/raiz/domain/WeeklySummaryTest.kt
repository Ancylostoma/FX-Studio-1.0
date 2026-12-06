package com.ancylostoma.raiz.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

/** SPEC 6.4: a day counts with 60 % of its habits; under 3 days in a full week is a "Semana dura". */
class WeeklySummaryTest {
  private val today = LocalDate.parse("2026-12-06")
  private val ids = (1..10).map { "h$it" }
  private fun checked(n: Int) = (1..n).map { "h$it" }.toSet()

  @Test fun sixtyPercentMakesADay() {
    val days = mapOf(today to checked(6), today.minusDays(1) to checked(5), today.minusDays(2) to checked(10))
    val w = WeeklySummary.compute(today, ids, days, firstUse = today.minusDays(30))!!
    assertEquals(WeekSummary(goodDays = 2, days = 7), w)
    assertTrue("full week under 3", w.hard)
  }

  @Test fun daysBeforeFirstUseDoNotCount() {
    val w = WeeklySummary.compute(today, ids, mapOf(today.minusDays(1) to checked(7)), firstUse = today.minusDays(1))!!
    assertEquals(WeekSummary(goodDays = 1, days = 2), w)
    assertFalse("not a full week yet: no 'Semana dura'", w.hard)
  }

  @Test fun olderDaysAreOutsideTheWindow() {
    val w = WeeklySummary.compute(today, ids, mapOf(today.minusDays(7) to checked(10)), firstUse = today.minusDays(20))!!
    assertEquals(0, w.goodDays)
    assertEquals(7, w.days)
  }

  @Test fun habitsFromAnotherAgeDoNotCount() {
    val w = WeeklySummary.compute(today, ids, mapOf(today to setOf("age-1", "age-2", "h1")), firstUse = today)!!
    assertEquals(0, w.goodDays)
  }

  @Test fun nothingToSummarise() {
    assertNull(WeeklySummary.compute(today, ids, emptyMap(), firstUse = null))
    assertNull(WeeklySummary.compute(today, emptyList(), emptyMap(), firstUse = today))
  }

  @Test fun fiveOfSevenIsNotHard() {
    val days = (0L..4L).associate { today.minusDays(it) to checked(8) }
    val w = WeeklySummary.compute(today, ids, days, firstUse = today.minusDays(10))!!
    assertEquals(WeekSummary(5, 7), w)
    assertFalse(w.hard)
  }
}
