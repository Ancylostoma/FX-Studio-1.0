package com.ancylostoma.raiz.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Duration
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime

class DailyScheduleTest {

  private fun t(h: Int, m: Int = 0) = LocalTime.of(h, m)
  private val day = LocalDate.parse("2026-12-06")
  private val quiet = QuietHours(t(22), t(7))

  @Test fun quietHoursCrossingMidnight() {
    assertTrue(quiet.contains(t(22)))
    assertTrue(quiet.contains(t(23, 59)))
    assertTrue(quiet.contains(t(0)))
    assertTrue(quiet.contains(t(6, 59)))
    assertFalse(quiet.contains(t(7)))
    assertFalse(quiet.contains(t(20, 30)))
    assertFalse(quiet.contains(t(21, 59)))
  }

  @Test fun quietHoursInsideOneDayAndEmpty() {
    val afternoon = QuietHours(t(13), t(15))
    assertTrue(afternoon.contains(t(14)))
    assertFalse(afternoon.contains(t(15)))
    assertFalse(afternoon.contains(t(12, 59)))
    assertFalse(QuietHours(t(9), t(9)).contains(t(9)))
  }

  private val slots = listOf(t(8), t(13, 30), t(20, 30))

  @Test fun nextRunTodayOrTomorrow() {
    assertEquals(day.atTime(20, 30), DailySchedule.nextRun(day.atTime(9, 0), t(20, 30)))
    assertEquals(day.plusDays(1).atTime(20, 30), DailySchedule.nextRun(day.atTime(20, 30), t(20, 30)))
    assertEquals(day.plusDays(1).atTime(20, 30), DailySchedule.nextRun(day.atTime(21, 0), t(20, 30)))
  }

  @Test fun nextOfThreeSlots() {
    assertEquals(day.atTime(8, 0), DailySchedule.nextRun(day.atTime(6, 0), slots))
    assertEquals(day.atTime(13, 30), DailySchedule.nextRun(day.atTime(8, 0), slots)) // never books the slot it is running
    assertEquals(day.atTime(20, 30), DailySchedule.nextRun(day.atTime(14, 0), slots))
    assertEquals(day.plusDays(1).atTime(8, 0), DailySchedule.nextRun(day.atTime(20, 30), slots))
    assertEquals(null, DailySchedule.nextRun(day.atTime(9, 0), emptyList()))
    assertEquals(Duration.ofMinutes(90), DailySchedule.delayUntil(day.atTime(19, 0), day.atTime(20, 30)))
  }

  @Test fun oneMessagePerSlotAndNeverInQuietHours() {
    val due = { h: Int, m: Int, last: LocalDateTime? -> DailySchedule.dueSlot(day.atTime(h, m), slots, last, quiet) }
    assertEquals(day.atTime(8, 0), due(8, 0, null))
    assertEquals(day.atTime(20, 30), due(20, 30, day.atTime(13, 30)))
    assertNull("already sent", due(8, 10, day.atTime(8, 0)))
    assertNull("before the first slot", due(7, 30, null))
    // A late morning run past midday sends one phrase, for the latest slot, not two.
    assertEquals(day.atTime(13, 30), due(14, 0, day.minusDays(1).atTime(20, 30)))
    assertNull(due(14, 5, day.atTime(13, 30)))
    // A late run that lands in quiet hours sends nothing.
    assertNull(due(22, 5, day.atTime(13, 30)))
    assertNull(DailySchedule.dueSlot(day.atTime(3, 0), slots, null, quiet))
    // Nothing on: nothing due.
    assertNull(DailySchedule.dueSlot(day.atTime(20, 30), emptyList(), null, quiet))
  }
}
