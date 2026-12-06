package com.ancylostoma.raiz.ui.onboarding

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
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
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.ui.common.BirthDatePickerDialog
import com.ancylostoma.raiz.ui.common.CaregiverSelector
import com.ancylostoma.raiz.ui.common.ContactsEditor
import com.ancylostoma.raiz.ui.common.SectionCard
import com.ancylostoma.raiz.ui.common.SectionTitle
import com.ancylostoma.raiz.ui.common.SwitchRow
import com.ancylostoma.raiz.ui.common.formatDate
import java.time.LocalDate

/** Three steps; only the birth date is required (SPEC 6.1). */
@Composable
fun OnboardingScreen(vm: OnboardingViewModel, modifier: Modifier = Modifier) {
  val draft by vm.draft.collectAsStateWithLifecycle()
  val total = OnboardingViewModel.LAST_STEP + 1

  Column(
    modifier
      .fillMaxSize()
      .verticalScroll(rememberScrollState())
      .padding(16.dp),
    verticalArrangement = Arrangement.spacedBy(16.dp),
  ) {
    Text(
      stringResource(R.string.onb_step, draft.step + 1, total),
      style = MaterialTheme.typography.labelLarge,
      color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    when (draft.step) {
      0 -> StepChild(draft, vm)
      1 -> StepContacts(draft, vm)
      else -> StepFinal(draft, vm)
    }
  }
}

@Composable
private fun StepChild(draft: OnboardingDraft, vm: OnboardingViewModel) {
  var picking by rememberSaveable { mutableStateOf(false) }
  val today = remember { LocalDate.now() }

  Text(stringResource(R.string.onb_birth_title), style = MaterialTheme.typography.headlineSmall, modifier = Modifier.semantics { heading() })
  if (draft.birthDate != null) {
    Text(stringResource(R.string.onb_birth_selected, formatDate(draft.birthDate)), style = MaterialTheme.typography.bodyLarge)
  }
  OutlinedButton(onClick = { picking = true }, modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp)) {
    Text(stringResource(if (draft.birthDate == null) R.string.onb_birth_pick else R.string.onb_birth_change))
  }
  OutlinedTextField(
    value = draft.childName,
    onValueChange = vm::setName,
    label = { Text(stringResource(R.string.onb_name_label)) },
    singleLine = true,
    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Done),
    modifier = Modifier.fillMaxWidth(),
  )
  SectionTitle(stringResource(R.string.onb_who_title))
  CaregiverSelector(draft.caregiver, vm::setCaregiver)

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
private fun StepContacts(draft: OnboardingDraft, vm: OnboardingViewModel) {
  Text(stringResource(R.string.onb_contacts_title), style = MaterialTheme.typography.headlineSmall, modifier = Modifier.semantics { heading() })
  Text(stringResource(R.string.onb_contacts_body), style = MaterialTheme.typography.bodyLarge)
  ContactsEditor(draft.contacts, vm::setContacts)
  NavRow(
    onBack = { vm.setStep(0) },
    primaryLabel = stringResource(if (draft.contacts.isEmpty()) R.string.onb_skip else R.string.onb_next),
    onPrimary = { vm.setStep(2) },
  )
}

@Composable
private fun StepFinal(draft: OnboardingDraft, vm: OnboardingViewModel) {
  val context = LocalContext.current
  Text(stringResource(R.string.onb_final_title), style = MaterialTheme.typography.headlineSmall, modifier = Modifier.semantics { heading() })

  SectionCard {
    Text(stringResource(R.string.medical_notice), style = MaterialTheme.typography.bodyLarge)
    Spacer(Modifier.padding(top = 4.dp))
    Text(stringResource(R.string.privacy_notice), style = MaterialTheme.typography.bodyMedium)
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
      SectionTitle(stringResource(R.string.notif_title))
      Text(stringResource(R.string.notif_body), style = MaterialTheme.typography.bodyMedium)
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

  SectionCard {
    SwitchRow(
      title = stringResource(R.string.sunday_title),
      body = stringResource(R.string.sunday_body),
      checked = draft.sundayCheck,
      onCheckedChange = vm::setSundayCheck,
    )
  }

  NavRow(onBack = { vm.setStep(1) }, primaryLabel = stringResource(R.string.onb_start), onPrimary = vm::finish)
}

@Composable
private fun NavRow(onBack: () -> Unit, primaryLabel: String, onPrimary: () -> Unit) {
  Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
    TextButton(onClick = onBack, modifier = Modifier.heightIn(min = 56.dp)) { Text(stringResource(R.string.onb_back)) }
    Button(onClick = onPrimary, modifier = Modifier.weight(1f).heightIn(min = 56.dp)) { Text(primaryLabel) }
  }
}
