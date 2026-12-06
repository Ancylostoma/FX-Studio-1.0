package com.ancylostoma.raiz.ui.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.ancylostoma.raiz.BuildConfig
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.data.assets.ContentRepository
import com.ancylostoma.raiz.data.prefs.Caregiver
import com.ancylostoma.raiz.data.prefs.TrustedContact
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.data.prefs.UserSettings
import com.ancylostoma.raiz.ui.common.BirthDatePickerDialog
import com.ancylostoma.raiz.ui.common.CaregiverSelector
import com.ancylostoma.raiz.ui.common.ContactsEditor
import com.ancylostoma.raiz.ui.common.ExpandableCard
import com.ancylostoma.raiz.ui.common.Intents
import com.ancylostoma.raiz.ui.common.LinkRow
import com.ancylostoma.raiz.ui.common.SectionCard
import com.ancylostoma.raiz.ui.common.SectionTitle
import com.ancylostoma.raiz.ui.common.SwitchRow
import com.ancylostoma.raiz.ui.common.formatDate
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.LocalDate

class SettingsViewModel(
  private val prefs: UserPrefsRepository,
  val content: ContentRepository,
) : ViewModel() {
  val settings: StateFlow<UserSettings?> = prefs.settings
    .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

  fun saveChild(birth: LocalDate, name: String) = viewModelScope.launch { prefs.setChild(birth, name) }
  fun setCaregiver(c: Caregiver) = viewModelScope.launch { prefs.setCaregiver(c) }
  fun setContacts(c: List<TrustedContact>) = viewModelScope.launch { prefs.setTrustedContacts(c) }
  fun setSundayCheck(enabled: Boolean) = viewModelScope.launch { prefs.setSundayCheckEnabled(enabled) }
}

/** Settings (SPEC 6.10). Phase 1: child data, who uses the app, contacts, Sunday check and About. */
@Composable
fun SettingsScreen(vm: SettingsViewModel, modifier: Modifier = Modifier) {
  val settings by vm.settings.collectAsStateWithLifecycle()
  val s = settings ?: return
  val context = LocalContext.current

  LazyColumn(
    modifier = modifier.fillMaxSize(),
    contentPadding = PaddingValues(16.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp),
  ) {
    item { ChildCard(s, onSave = vm::saveChild) }
    item {
      SectionCard {
        SectionTitle(stringResource(R.string.settings_who))
        CaregiverSelector(s.caregiver, { vm.setCaregiver(it) })
      }
    }
    item {
      SectionCard {
        SectionTitle(stringResource(R.string.settings_contacts))
        ContactsEditor(s.trustedContacts, { vm.setContacts(it) })
      }
    }
    item {
      SectionCard {
        SwitchRow(stringResource(R.string.sunday_title), stringResource(R.string.sunday_body), s.sundayCheckEnabled, { vm.setSundayCheck(it) })
      }
    }
    item {
      SectionCard {
        SectionTitle(stringResource(R.string.settings_about))
        Text(stringResource(R.string.medical_notice), style = MaterialTheme.typography.bodyLarge)
        Text(stringResource(R.string.privacy_notice), style = MaterialTheme.typography.bodyMedium)
        Text(stringResource(R.string.settings_version, BuildConfig.VERSION_NAME), style = MaterialTheme.typography.bodySmall)
      }
    }
    item {
      ExpandableCard(stringResource(R.string.settings_plan_sources)) {
        vm.content.plan.sources.forEach { LinkRow(it.title, { Intents.openUrl(context, it.url) }) }
      }
    }
    item {
      ExpandableCard(stringResource(R.string.settings_help_sources)) {
        Text(vm.content.help.note, style = MaterialTheme.typography.bodySmall)
        vm.content.help.sources.forEach { LinkRow(it.title, { Intents.openUrl(context, it.url) }) }
      }
    }
  }
}

@Composable
private fun ChildCard(s: UserSettings, onSave: (LocalDate, String) -> Unit) {
  var birth by rememberSaveable(s.birthDate) { mutableStateOf(s.birthDate) }
  var name by rememberSaveable(s.childName) { mutableStateOf(s.childName.orEmpty()) }
  var picking by rememberSaveable { mutableStateOf(false) }
  var saved by remember { mutableStateOf(false) }
  val changed = birth != s.birthDate || name.trim() != s.childName.orEmpty()
  LaunchedEffect(changed) { if (changed) saved = false }

  SectionCard {
    SectionTitle(stringResource(R.string.settings_child))
    birth?.let { Text(stringResource(R.string.settings_birth, formatDate(it)), style = MaterialTheme.typography.bodyLarge) }
    OutlinedButton(onClick = { picking = true }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
      Text(stringResource(R.string.onb_birth_change))
    }
    OutlinedTextField(
      value = name,
      onValueChange = { name = it },
      label = { Text(stringResource(R.string.onb_name_label)) },
      singleLine = true,
      keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
      modifier = Modifier.fillMaxWidth(),
    )
    Button(
      onClick = { birth?.let { onSave(it, name); saved = true } },
      enabled = changed && birth != null,
      modifier = Modifier.heightIn(min = 48.dp),
    ) { Text(stringResource(R.string.settings_save)) }
    if (saved && !changed) Text(stringResource(R.string.settings_saved), style = MaterialTheme.typography.bodyMedium)
  }

  if (picking) {
    BirthDatePickerDialog(birth, LocalDate.now(), onPicked = { birth = it }, onDismiss = { picking = false })
  }
}
