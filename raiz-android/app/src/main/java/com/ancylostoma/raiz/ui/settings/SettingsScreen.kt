package com.ancylostoma.raiz.ui.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Face
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Person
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
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.data.prefs.UserSettings
import com.ancylostoma.raiz.ui.common.BirthDatePickerDialog
import com.ancylostoma.raiz.ui.common.CaregiverSelector
import com.ancylostoma.raiz.ui.common.ExpandableCard
import com.ancylostoma.raiz.ui.common.Intents
import com.ancylostoma.raiz.ui.common.LinkRow
import com.ancylostoma.raiz.ui.common.SectionCard
import com.ancylostoma.raiz.ui.common.SectionTitle
import com.ancylostoma.raiz.ui.common.ScreenTitle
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
}

/** Settings (SPEC 6.10). Phase 1: child data, who uses the app and About. */
@Composable
fun SettingsScreen(vm: SettingsViewModel, modifier: Modifier = Modifier) {
  val settings by vm.settings.collectAsStateWithLifecycle()
  val s = settings ?: return
  val context = LocalContext.current

  LazyColumn(
    modifier = modifier.fillMaxSize(),
    contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = 16.dp, bottom = 24.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp),
  ) {
    item { ScreenTitle(stringResource(R.string.tab_settings)) }
    item { ChildCard(s, onSave = vm::saveChild) }
    item {
      SectionCard {
        SectionTitle(stringResource(R.string.settings_who), icon = Icons.Filled.Person)
        CaregiverSelector(s.caregiver, { vm.setCaregiver(it) })
      }
    }
    item {
      SectionCard {
        SectionTitle(stringResource(R.string.settings_about), icon = Icons.Filled.Info)
        Text(stringResource(R.string.medical_notice), style = MaterialTheme.typography.bodyLarge)
        Text(stringResource(R.string.privacy_notice), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(
          stringResource(R.string.settings_version, BuildConfig.VERSION_NAME),
          style = MaterialTheme.typography.bodySmall,
          color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
      }
    }
    item {
      ExpandableCard(stringResource(R.string.settings_plan_sources)) {
        vm.content.plan.sources.forEach { LinkRow(it.title, { Intents.openUrl(context, it.url) }) }
      }
    }
    item {
      ExpandableCard(stringResource(R.string.settings_font_licenses)) {
        Text(stringResource(R.string.settings_font_licenses_body), style = MaterialTheme.typography.bodyMedium)
        FONT_LICENSES.forEach { file ->
          val license = remember(file) { vm.content.license(file) } // 4 KB asset, read once when opened
          Text(
            license,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
          )
        }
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
    SectionTitle(stringResource(R.string.settings_child), icon = Icons.Filled.Face)
    birth?.let { Text(stringResource(R.string.settings_birth, formatDate(it)), style = MaterialTheme.typography.bodyLarge) }
    OutlinedButton(onClick = { picking = true }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
      Text(stringResource(R.string.onb_birth_change))
    }
    OutlinedTextField(
      value = name,
      onValueChange = { name = it },
      label = { Text(stringResource(R.string.onb_name_label)) },
      singleLine = true,
      shape = MaterialTheme.shapes.medium,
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

private val FONT_LICENSES = listOf("OFL-Lora.txt", "OFL-NunitoSans.txt")
