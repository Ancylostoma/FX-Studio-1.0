package com.ancylostoma.raiz.domain

import java.time.Duration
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

/**
 * When the phrase notifications go out: up to three times a day (owner's choice, instead of
 * the single one in SPEC 7.5), one phrase per time, never in quiet hours.
 */
object DailySchedule {
  /** The next moment the clock reads [time]: today if it is still ahead, otherwise tomorrow. */
  fun nextRun(now: LocalDateTime, time: LocalTime): LocalDateTime {
    val today = now.toLocalDate().atTime(time)
    return if (today.isAfter(now)) today else today.plusDays(1)
  }

  /** The next of [times], or null if there is none. Strictly after [now], so a run never books itself again. */
  fun nextRun(now: LocalDateTime, times: Collection<LocalTime>): LocalDateTime? = times.minOfOrNull { nextRun(now, it) }

  fun delayUntil(now: LocalDateTime, next: LocalDateTime): Duration = Duration.between(now, next)

  /**
   * The time slot to send now, as today's date and time, or null.
   *
   * Only the latest slot that has already arrived counts: if the phone ran the morning job
   * late, past midday, one phrase goes out, not two. A slot already sent ([lastSent] at or
   * after it) and anything inside quiet hours send nothing.
   */
  fun dueSlot(now: LocalDateTime, times: Collection<LocalTime>, lastSent: LocalDateTime?, quiet: QuietHours): LocalDateTime? {
    if (quiet.contains(now.toLocalTime())) return null
    val due = times.map { now.toLocalDate().atTime(it) }.filter { !it.isAfter(now) }.maxOrNull() ?: return null
    if (lastSent != null && !lastSent.isBefore(due)) return null
    return due
  }
}
