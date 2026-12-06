package com.ancylostoma.raiz.domain

import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.LocalDate

/** SPEC 4: born today, 29 February, end of month (31 → 30), exact limit (24 months). */
class AgeCalculatorTest {

  private fun d(text: String) = LocalDate.parse(text)

  @Test fun bornToday() {
    val today = d("2026-12-06")
    assertEquals(0, AgeCalculator.ageMonths(today, today))
    assertEquals(Age(0, 0), AgeCalculator.age(today, today))
  }

  @Test fun birthInTheFutureCountsAsZero() {
    assertEquals(0, AgeCalculator.ageMonths(d("2026-12-10"), d("2026-12-06")))
  }

  @Test fun bornOn29February() {
    val birth = d("2024-02-29")
    // 2025 has no 29 February: the 12th month completes on 1 March.
    assertEquals(11, AgeCalculator.ageMonths(birth, d("2025-02-28")))
    assertEquals(12, AgeCalculator.ageMonths(birth, d("2025-03-01")))
    assertEquals(Age(1, 0), AgeCalculator.age(birth, d("2025-03-01")))
    // In a leap year it completes on the 29th.
    assertEquals(48, AgeCalculator.ageMonths(birth, d("2028-02-29")))
    assertEquals(47, AgeCalculator.ageMonths(birth, d("2028-02-28")))
    assertEquals(d("2025-03-01"), AgeCalculator.dateAtMonths(birth, 12))
    assertEquals(d("2028-02-29"), AgeCalculator.dateAtMonths(birth, 48))
  }

  @Test fun endOfMonth31To30() {
    val birth = d("2025-03-31")
    // April has 30 days: on 30 April the first month is not complete yet.
    assertEquals(0, AgeCalculator.ageMonths(birth, d("2025-04-30")))
    assertEquals(1, AgeCalculator.ageMonths(birth, d("2025-05-01")))
    assertEquals(2, AgeCalculator.ageMonths(birth, d("2025-05-31")))
    assertEquals(d("2025-05-01"), AgeCalculator.dateAtMonths(birth, 1))
    assertEquals(d("2025-05-31"), AgeCalculator.dateAtMonths(birth, 2))
  }

  @Test fun exactly24Months() {
    val birth = d("2024-12-06")
    assertEquals(23, AgeCalculator.ageMonths(birth, d("2026-12-05")))
    assertEquals(24, AgeCalculator.ageMonths(birth, d("2026-12-06")))
    assertEquals(Age(2, 0), AgeCalculator.age(birth, d("2026-12-06")))
  }

  @Test fun yearsAndMonths() {
    assertEquals(Age(1, 3), AgeCalculator.age(d("2025-09-06"), d("2026-12-06")))
    assertEquals(15, AgeCalculator.ageMonths(d("2025-09-06"), d("2026-12-06")))
  }

  /** dateAtMonths must agree with ageMonths for every birth day, so block dates match the age. */
  @Test fun dateAtMonthsAgreesWithAgeMonths() {
    var birth = d("2023-01-01")
    val last = d("2025-12-31")
    while (!birth.isAfter(last)) {
      for (m in listOf(1, 2, 11, 12, 15, 24, 25, 36, 228)) {
        val start = AgeCalculator.dateAtMonths(birth, m)
        assertEquals("birth $birth, $m months on $start", m, AgeCalculator.ageMonths(birth, start))
        assertEquals("birth $birth, day before $m months", m - 1, AgeCalculator.ageMonths(birth, start.minusDays(1)))
      }
      birth = birth.plusDays(1)
    }
  }
}
