package com.ancylostoma.raiz.domain

import java.time.Duration
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime

/**
 * Quiet hours (SPEC 7.5), start included and end excluded. They may cross midnight
 * (22:00–07:00). Equal start and end means no quiet hours.
 */
data class QuietHours(val start: LocalTime, val end: LocalTime) {
  fun contains(time: LocalTime): Boolean = when {
    start == end -> false
    start < end -> time >= start && time < end
    else -> time >= start || time < end
  }
}

object DailySchedule {
  /** The next moment the clock reads [time]: today if it is still ahead, otherwise tomorrow. */
  fun nextRun(now: LocalDateTime, time: LocalTime): LocalDateTime {
    val today = now.toLocalDate().atTime(time)
    return if (today.isAfter(now)) today else today.plusDays(1)
  }

  fun delayUntilNext(now: LocalDateTime, time: LocalTime): Duration = Duration.between(now, nextRun(now, time))

  /** At most one phrase a day, never in quiet hours (SPEC 7.5). */
  fun shouldNotify(now: LocalDateTime, enabled: Boolean, lastSent: LocalDate?, quiet: QuietHours): Boolean =
    enabled && lastSent != now.toLocalDate() && !quiet.contains(now.toLocalTime())
}
