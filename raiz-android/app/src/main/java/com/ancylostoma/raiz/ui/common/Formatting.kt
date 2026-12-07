package com.ancylostoma.raiz.ui.common

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.domain.Age
import com.ancylostoma.raiz.domain.DateRange
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

/** "1 año y 3 meses", "1 año", "3 meses", or "Menos de 1 mes". */
@Composable
fun formatAge(age: Age): String {
  val years = pluralStringResource(R.plurals.age_years, age.years, age.years)
  val months = pluralStringResource(R.plurals.age_months, age.months, age.months)
  return when {
    age.years == 0 && age.months == 0 -> stringResource(R.string.age_under_one_month)
    age.years == 0 -> months
    age.months == 0 -> years
    else -> stringResource(R.string.age_join, years, months)
  }
}

@Composable
fun rememberDateFormatter(): DateTimeFormatter {
  val tag = stringResource(R.string.locale_tag)
  val pattern = stringResource(R.string.date_pattern)
  return remember(tag, pattern) { DateTimeFormatter.ofPattern(pattern, Locale.forLanguageTag(tag)) }
}

@Composable
fun formatDate(date: LocalDate): String = rememberDateFormatter().format(date)

@Composable
fun formatDateRange(range: DateRange): String {
  val f = rememberDateFormatter()
  return stringResource(R.string.date_range, f.format(range.start), f.format(range.endInclusive))
}
