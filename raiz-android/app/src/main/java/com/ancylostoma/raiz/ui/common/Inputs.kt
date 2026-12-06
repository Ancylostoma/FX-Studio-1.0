package com.ancylostoma.raiz.ui.common

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.data.prefs.Caregiver
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneOffset

/** Who uses the app, as three rounded options; the chosen one is tinted. */
@Composable
fun CaregiverSelector(selected: Caregiver, onSelect: (Caregiver) -> Unit, modifier: Modifier = Modifier) {
  val options = listOf(
    Caregiver.DAD to R.string.caregiver_dad,
    Caregiver.MOM to R.string.caregiver_mom,
    Caregiver.OTHER to R.string.caregiver_other,
  )
  Column(modifier.selectableGroup(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
    options.forEach { (value, label) ->
      val isSelected = value == selected
      Surface(
        shape = MaterialTheme.shapes.medium,
        color = if (isSelected) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceContainerLow,
        border = BorderStroke(
          if (isSelected) 2.dp else 1.dp,
          if (isSelected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant,
        ),
        modifier = Modifier
          .fillMaxWidth()
          .clip(MaterialTheme.shapes.medium)
          .selectable(selected = isSelected, role = Role.RadioButton, onClick = { onSelect(value) }),
      ) {
        Row(Modifier.heightIn(min = 52.dp).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
          RadioButton(selected = isSelected, onClick = null, modifier = Modifier.padding(horizontal = 8.dp))
          Spacer(Modifier.width(4.dp))
          Text(stringResource(label), style = MaterialTheme.typography.bodyLarge)
        }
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
      .clip(MaterialTheme.shapes.small)
      .toggleable(value = checked, role = Role.Switch, onValueChange = onCheckedChange),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    Column(Modifier.weight(1f)) {
      Text(title, style = MaterialTheme.typography.titleSmall)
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

/** 24-hour time picker in a dialog, for the daily phrase and quiet hours. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TimePickerDialog(
  title: String,
  initial: LocalTime,
  onPicked: (LocalTime) -> Unit,
  onDismiss: () -> Unit,
) {
  val state = rememberTimePickerState(initialHour = initial.hour, initialMinute = initial.minute, is24Hour = true)
  AlertDialog(
    onDismissRequest = onDismiss,
    title = { Text(title) },
    text = { TimePicker(state) },
    confirmButton = {
      TextButton(onClick = { onPicked(LocalTime.of(state.hour, state.minute)); onDismiss() }) {
        Text(stringResource(R.string.date_ok))
      }
    },
    dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.date_cancel)) } },
  )
}

/** A label and a time; tapping it opens [TimePickerDialog]. */
@Composable
fun TimeRow(label: String, time: LocalTime, onClick: () -> Unit, modifier: Modifier = Modifier) {
  Row(
    modifier
      .fillMaxWidth()
      .heightIn(min = 52.dp)
      .clip(MaterialTheme.shapes.small)
      .clickable(role = Role.Button, onClick = onClick),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    Text(label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
    Text(
      formatTime(time),
      style = MaterialTheme.typography.titleMedium,
      color = MaterialTheme.colorScheme.primary,
    )
  }
}

fun formatTime(time: LocalTime): String = "%02d:%02d".format(time.hour, time.minute)
