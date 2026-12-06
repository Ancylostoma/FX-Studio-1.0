package com.ancylostoma.raiz.domain

import java.time.LocalDate
import java.time.Period

data class Age(val years: Int, val months: Int) {
  val totalMonths: Int get() = years * 12 + months
}

/**
 * Age in completed months, using java.time.Period (SPEC 4).
 *
 * Period counts a month as completed when the same day-of-month is reached; when
 * that day does not exist (born on the 31st, or on 29 February) the month completes
 * on the first day of the following month. [dateAtMonths] follows the same rule so
 * that the calendar dates shown for each block always agree with [ageMonths].
 */
object AgeCalculator {

  fun age(birth: LocalDate, today: LocalDate): Age {
    if (today.isBefore(birth)) return Age(0, 0)
    val p = Period.between(birth, today)
    return Age(p.years, p.months)
  }

  fun ageMonths(birth: LocalDate, today: LocalDate): Int = age(birth, today).totalMonths

  /** First date on which [ageMonths] returns at least [months]. */
  fun dateAtMonths(birth: LocalDate, months: Int): LocalDate {
    val candidate = birth.plusMonths(months.toLong())
    // plusMonths clamps 31 Jan + 1 month to 28/29 Feb; Period only counts the month on 1 Mar.
    return if (candidate.dayOfMonth < birth.dayOfMonth) candidate.plusDays(1) else candidate
  }
}
