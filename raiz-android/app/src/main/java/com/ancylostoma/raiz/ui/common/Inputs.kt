package com.ancylostoma.raiz.ui.common

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.data.prefs.Caregiver
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

@Composable
fun CaregiverSelector(selected: Caregiver, onSelect: (Caregiver) -> Unit, modifier: Modifier = Modifier) {
  val options = listOf(
    Caregiver.DAD to R.string.caregiver_dad,
    Caregiver.MOM to R.string.caregiver_mom,
    Caregiver.OTHER to R.string.caregiver_other,
  )
  Column(modifier.selectableGroup()) {
    options.forEach { (value, label) ->
      Row(
        Modifier
          .fillMaxWidth()
          .heightIn(min = 48.dp)
          .selectable(selected = value == selected, role = Role.RadioButton, onClick = { onSelect(value) }),
        verticalAlignment = Alignment.CenterVertically,
      ) {
        RadioButton(selected = value == selected, onClick = null)
        Spacer(Modifier.width(12.dp))
        Text(stringResource(label), style = MaterialTheme.typography.bodyLarge)
      }
    }
  }
}

@Composable
fun SwitchRow(title: String, body: String?, checked: Boolean, onCheckedChange: (Boolean) -> Unit, modifier: Modifier = Modifier) {
  Row(
    modifier
      .fillMaxWidth()
      .heightIn(min = 56.dp)
      .toggleable(value = checked, role = Role.Switch, onValueChange = onCheckedChange),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    Column(Modifier.weight(1f)) {
      Text(title, style = MaterialTheme.typography.bodyLarge)
      if (body != null) Text(body, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    Spacer(Modifier.width(12.dp))
    Switch(checked = checked, onCheckedChange = null)
  }
}

/** Birth date picker: no future dates. The picker works in UTC midnight millis. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BirthDatePickerDialog(
  initial: LocalDate?,
  today: LocalDate,
  onPicked: (LocalDate) -> Unit,
  onDismiss: () -> Unit,
) {
  val todayMillis = today.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
  val selectable = remember(todayMillis) {
    object : SelectableDates {
      override fun isSelectableDate(utcTimeMillis: Long) = utcTimeMillis <= todayMillis
      override fun isSelectableYear(year: Int) = year <= today.year
    }
  }
  val state = rememberDatePickerState(
    initialSelectedDateMillis = initial?.atStartOfDay(ZoneOffset.UTC)?.toInstant()?.toEpochMilli(),
    selectableDates = selectable,
  )
  DatePickerDialog(
    onDismissRequest = onDismiss,
    confirmButton = {
      TextButton(
        onClick = {
          state.selectedDateMillis?.let { onPicked(Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate()) }
          onDismiss()
        },
        enabled = state.selectedDateMillis != null,
      ) { Text(stringResource(R.string.date_ok)) }
    },
    dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.date_cancel)) } },
  ) {
    DatePicker(state = state)
  }
}
