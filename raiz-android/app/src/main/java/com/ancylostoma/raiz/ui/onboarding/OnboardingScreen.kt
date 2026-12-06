package com.ancylostoma.raiz.ui.onboarding

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.ui.settings.DataViewModel
import com.ancylostoma.raiz.ui.settings.ImportFromCopyButton
import com.ancylostoma.raiz.ui.common.BirthDatePickerDialog
import com.ancylostoma.raiz.ui.common.CaregiverSelector
import com.ancylostoma.raiz.ui.common.SectionCard
import com.ancylostoma.raiz.ui.common.SectionTitle
import com.ancylostoma.raiz.ui.common.formatDate
import java.time.LocalDate

/** Two steps; only the birth date is required (SPEC 6.1). */
@Composable
fun OnboardingScreen(vm: OnboardingViewModel, data: DataViewModel, modifier: Modifier = Modifier) {
  val draft by vm.draft.collectAsStateWithLifecycle()
  val total = OnboardingViewModel.LAST_STEP + 1

  Column(
    modifier
      .fillMaxSize()
      .verticalScroll(rememberScrollState())
      .padding(horizontal = 20.dp, vertical = 16.dp),
    verticalArrangement = Arrangement.spacedBy(16.dp),
  ) {
    Row(verticalAlignment = Alignment.CenterVertically) {
      Text(
        stringResource(R.string.onb_step, draft.step + 1, total),
        style = MaterialTheme.typography.labelLarge,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
      )
      Spacer(Modifier.width(12.dp))
      LinearProgressIndicator(
        progress = { (draft.step + 1f) / total },
        modifier = Modifier.weight(1f).clip(CircleShape),
        strokeCap = StrokeCap.Round,
        drawStopIndicator = {},
      )
    }
    when (draft.step) {
      0 -> {
        StepChild(draft, vm)
        ImportFromCopyButton(data)
      }
      else -> StepFinal(vm)
    }
  }
}

@Composable
private fun Logo() {
  Box(
    Modifier
      .size(88.dp)
      .clip(CircleShape)
      .background(MaterialTheme.colorScheme.primary),
    contentAlignment = Alignment.Center,
  ) {
    Image(painterResource(R.drawable.ic_launcher_foreground), contentDescription = null, modifier = Modifier.size(132.dp))
  }
}

@Composable
private fun StepChild(draft: OnboardingDraft, vm: OnboardingViewModel) {
  var picking by rememberSaveable { mutableStateOf(false) }
  val today = remember { LocalDate.now() }

  Column(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
    Logo()
    Spacer(Modifier.padding(top = 16.dp))
    Text(
      stringResource(R.string.onb_welcome_title),
      style = MaterialTheme.typography.headlineSmall,
      textAlign = TextAlign.Center,
      modifier = Modifier.semantics { heading() },
    )
    Spacer(Modifier.padding(top = 6.dp))
    Text(
      stringResource(R.string.onb_welcome_body),
      style = MaterialTheme.typography.bodyLarge,
      color = MaterialTheme.colorScheme.onSurfaceVariant,
      textAlign = TextAlign.Center,
    )
  }

  SectionCard {
    SectionTitle(stringResource(R.string.onb_birth_title), icon = Icons.Filled.DateRange)
    if (draft.birthDate != null) {
      Text(stringResource(R.string.onb_birth_selected, formatDate(draft.birthDate)), style = MaterialTheme.typography.bodyLarge)
    }
    OutlinedButton(onClick = { picking = true }, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp)) {
      Text(stringResource(if (draft.birthDate == null) R.string.onb_birth_pick else R.string.onb_birth_change))
    }
    OutlinedTextField(
      value = draft.childName,
      onValueChange = vm::setName,
      label = { Text(stringResource(R.string.onb_name_label)) },
      singleLine = true,
      shape = MaterialTheme.shapes.medium,
      keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Done),
      modifier = Modifier.fillMaxWidth(),
    )
  }

  SectionCard {
    SectionTitle(stringResource(R.string.onb_who_title))
    CaregiverSelector(draft.caregiver, vm::setCaregiver)
  }

  Button(
    onClick = { vm.setStep(1) },
    enabled = draft.birthDate != null,
    modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp),
  ) { Text(stringResource(R.string.onb_next)) }

  if (picking) {
    BirthDatePickerDialog(
      initial = draft.birthDate,
      today = today,
      onPicked = vm::setBirthDate,
      onDismiss = { picking = false },
    )
  }
}

@Composable
private fun StepFinal(vm: OnboardingViewModel) {
  val context = LocalContext.current
  Text(
    stringResource(R.string.onb_final_title),
    style = MaterialTheme.typography.headlineMedium,
    modifier = Modifier.padding(top = 8.dp).semantics { heading() },
  )

  SectionCard {
    NoticeRow(Icons.Filled.Info, stringResource(R.string.medical_notice))
    NoticeRow(Icons.Filled.Lock, stringResource(R.string.privacy_notice))
  }

  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
    var granted by remember {
      mutableStateOf(ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)
    }
    var asked by rememberSaveable { mutableStateOf(false) }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
      granted = it
      asked = true
    }
    SectionCard {
      SectionTitle(stringResource(R.string.notif_title), icon = Icons.Filled.Notifications)
      Text(stringResource(R.string.notif_body), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
      when {
        granted -> Text(stringResource(R.string.notif_granted), style = MaterialTheme.typography.bodyMedium)
        asked -> Text(stringResource(R.string.notif_denied), style = MaterialTheme.typography.bodyMedium)
        else -> OutlinedButton(
          onClick = { launcher.launch(Manifest.permission.POST_NOTIFICATIONS) },
          modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
        ) { Text(stringResource(R.string.notif_allow)) }
      }
    }
  }

  Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
    TextButton(onClick = { vm.setStep(0) }, modifier = Modifier.heightIn(min = 56.dp)) { Text(stringResource(R.string.onb_back)) }
    Button(onClick = vm::finish, modifier = Modifier.weight(1f).heightIn(min = 56.dp)) { Text(stringResource(R.string.onb_start)) }
  }
}

@Composable
private fun NoticeRow(icon: androidx.compose.ui.graphics.vector.ImageVector, text: String) {
  Row(verticalAlignment = Alignment.Top, modifier = Modifier.padding(vertical = 4.dp)) {
    Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(top = 2.dp).size(20.dp))
    Spacer(Modifier.width(12.dp))
    Text(text, style = MaterialTheme.typography.bodyLarge)
  }
}
