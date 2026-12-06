package com.ancylostoma.raiz.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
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

  @Test fun nextRunTodayOrTomorrow() {
    assertEquals(day.atTime(20, 30), DailySchedule.nextRun(day.atTime(9, 0), t(20, 30)))
    assertEquals(day.plusDays(1).atTime(20, 30), DailySchedule.nextRun(day.atTime(20, 30), t(20, 30)))
    assertEquals(day.plusDays(1).atTime(20, 30), DailySchedule.nextRun(day.atTime(21, 0), t(20, 30)))
    assertEquals(Duration.ofMinutes(90), DailySchedule.delayUntilNext(day.atTime(19, 0), t(20, 30)))
  }

  @Test fun atMostOncePerDayAndNeverInQuietHours() {
    val at2030 = LocalDateTime.of(day, t(20, 30))
    assertTrue(DailySchedule.shouldNotify(at2030, enabled = true, lastSent = day.minusDays(1), quiet = quiet))
    assertFalse("already sent today", DailySchedule.shouldNotify(at2030, true, day, quiet))
    assertFalse("disabled", DailySchedule.shouldNotify(at2030, false, null, quiet))
    // A late run (WorkManager can be delayed) that lands in quiet hours sends nothing.
    assertFalse(DailySchedule.shouldNotify(LocalDateTime.of(day, t(22, 5)), true, null, quiet))
    assertFalse(DailySchedule.shouldNotify(LocalDateTime.of(day, t(3, 0)), true, null, quiet))
  }
}
