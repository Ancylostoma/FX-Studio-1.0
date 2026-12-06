package com.ancylostoma.raiz.ui.settings

import android.Manifest
import android.appwidget.AppWidgetManager
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Face
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Person
import androidx.compose.material3.Button
import androidx.compose.material3.Switch
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.ancylostoma.raiz.BuildConfig
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.data.assets.ContentRepository
import com.ancylostoma.raiz.data.prefs.Caregiver
import com.ancylostoma.raiz.data.prefs.NotificationSettings
import com.ancylostoma.raiz.data.prefs.PhraseSlot
import com.ancylostoma.raiz.data.prefs.RotationSettings
import com.ancylostoma.raiz.data.prefs.ScreenPrefsRepository
import com.ancylostoma.raiz.data.prefs.WallpaperSettings
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.data.prefs.UserSettings
import com.ancylostoma.raiz.ui.common.BirthDatePickerDialog
import com.ancylostoma.raiz.ui.common.CaregiverSelector
import com.ancylostoma.raiz.ui.common.ExpandableCard
import com.ancylostoma.raiz.ui.common.Intents
import com.ancylostoma.raiz.ui.common.LinkRow
import com.ancylostoma.raiz.ui.common.SectionCard
import com.ancylostoma.raiz.ui.common.SwitchRow
import com.ancylostoma.raiz.ui.common.TimePickerDialog
import com.ancylostoma.raiz.ui.common.TimeRow
import com.ancylostoma.raiz.ui.common.formatTime
import com.ancylostoma.raiz.ui.common.SectionTitle
import com.ancylostoma.raiz.ui.common.ScreenTitle
import com.ancylostoma.raiz.ui.common.formatDate
import com.ancylostoma.raiz.widget.PhraseWidgetReceiver
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.LocalTime

class SettingsViewModel(
  private val prefs: UserPrefsRepository,
  val content: ContentRepository,
  private val screen: ScreenPrefsRepository,
  /** Books the next daily phrase again after any change to it. */
  private val rescheduleDaily: (NotificationSettings) -> Unit,
) : ViewModel() {
  val settings: StateFlow<UserSettings?> = prefs.settings
    .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)
  val rotation: StateFlow<RotationSettings> = screen.rotation
    .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), RotationSettings())
  val notifications: StateFlow<NotificationSettings> = screen.notifications
    .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), NotificationSettings())
  val wallpaper: StateFlow<WallpaperSettings> = screen.wallpaper
    .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), WallpaperSettings())

  fun saveChild(birth: LocalDate, name: String) = viewModelScope.launch { prefs.setChild(birth, name) }
  fun setCaregiver(c: Caregiver) = viewModelScope.launch { prefs.setCaregiver(c) }

  fun setDailyEnabled(value: Boolean) = viewModelScope.launch {
    screen.setNotificationsEnabled(value)
    rescheduleDaily(screen.notifications.first())
  }

  fun setSlotTime(slot: PhraseSlot, time: LocalTime) = viewModelScope.launch {
    screen.setSlotTime(slot, time)
    rescheduleDaily(screen.notifications.first())
  }

  fun setSlotEnabled(slot: PhraseSlot, value: Boolean) = viewModelScope.launch {
    screen.setSlotEnabled(slot, value)
    rescheduleDaily(screen.notifications.first())
  }

  fun setQuietHours(start: LocalTime, end: LocalTime) = viewModelScope.launch { screen.setQuietHours(start, end) }

  /** At least one category stays on; turning all on again stores "all" so new categories join. */
  fun toggleCategory(id: String) = viewModelScope.launch {
    val all = content.phrases.categories.map { it.id }.toSet()
    val current = screen.rotation.first().activeCategories ?: all
    val next = if (id in current) current - id else current + id
    if (next.isEmpty()) return@launch
    screen.setActiveCategories(if (next.containsAll(all)) null else next)
  }

  fun setIncludeCustom(value: Boolean) = viewModelScope.launch { screen.setIncludeCustom(value) }
  fun setDiscreet(value: Boolean) = viewModelScope.launch { screen.setDiscreet(value) }
}

/** Settings (SPEC 6.10): child, who uses the app, phrases on the phone's screens, your data, About. */
@Composable
fun SettingsScreen(vm: SettingsViewModel, data: DataViewModel, onOpenWallpaper: () -> Unit, modifier: Modifier = Modifier) {
  val settings by vm.settings.collectAsStateWithLifecycle()
  val rotation by vm.rotation.collectAsStateWithLifecycle()
  val notifications by vm.notifications.collectAsStateWithLifecycle()
  val wallpaper by vm.wallpaper.collectAsStateWithLifecycle()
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
      DailyPhraseCard(
        notifications,
        onEnabled = vm::setDailyEnabled,
        onSlotTime = vm::setSlotTime,
        onSlotEnabled = vm::setSlotEnabled,
        onQuiet = vm::setQuietHours,
      )
    }
    item { WidgetCard() }
    item {
      SectionCard {
        SectionTitle(stringResource(R.string.settings_wallpaper), icon = Icons.Filled.Home)
        Text(
          stringResource(if (wallpaper.enabled) R.string.wallpaper_status_on else R.string.wallpaper_status_off),
          style = MaterialTheme.typography.bodyLarge,
        )
        Button(onClick = onOpenWallpaper, modifier = Modifier.heightIn(min = 48.dp)) {
          Text(stringResource(R.string.settings_wallpaper_open))
        }
      }
    }
    item {
      RotationCard(
        rotation,
        categories = vm.content.phrases.categories.map { it.id to it.name },
        onToggle = vm::toggleCategory,
        onIncludeCustom = vm::setIncludeCustom,
        onDiscreet = vm::setDiscreet,
      )
    }
    item { DataCard(data) }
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

private enum class TimeField { MORNING, MIDDAY, NIGHT, QUIET_START, QUIET_END }

private val PhraseSlot.label get() = when (this) {
  PhraseSlot.MORNING -> R.string.settings_slot_morning
  PhraseSlot.MIDDAY -> R.string.settings_slot_midday
  PhraseSlot.NIGHT -> R.string.settings_slot_night
}

private val PhraseSlot.field get() = when (this) {
  PhraseSlot.MORNING -> TimeField.MORNING
  PhraseSlot.MIDDAY -> TimeField.MIDDAY
  PhraseSlot.NIGHT -> TimeField.NIGHT
}

/** Phrase notifications (SPEC 7.5, three a day by the owner's choice), never in quiet hours. */
@Composable
private fun DailyPhraseCard(
  n: NotificationSettings,
  onEnabled: (Boolean) -> Unit,
  onSlotTime: (PhraseSlot, LocalTime) -> Unit,
  onSlotEnabled: (PhraseSlot, Boolean) -> Unit,
  onQuiet: (LocalTime, LocalTime) -> Unit,
) {
  val context = LocalContext.current
  var editing by rememberSaveable { mutableStateOf<TimeField?>(null) }
  var allowed by remember { mutableStateOf(notificationsAllowed(context)) }
  // The user may change it in the phone settings and come back.
  LifecycleResumeEffect(Unit) {
    allowed = notificationsAllowed(context)
    onPauseOrDispose { }
  }
  val askPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
    allowed = notificationsAllowed(context)
  }

  SectionCard {
    SectionTitle(stringResource(R.string.settings_daily), icon = Icons.Filled.Notifications)
    SwitchRow(
      title = stringResource(R.string.settings_daily_switch),
      body = stringResource(R.string.settings_daily_switch_body),
      checked = n.enabled,
      onCheckedChange = onEnabled,
    )
    if (n.enabled) {
      n.slots.forEach { s ->
        SlotRow(stringResource(s.slot.label), s.time, s.enabled, onTime = { editing = s.slot.field }, onToggle = { onSlotEnabled(s.slot, it) })
      }
      TimeRow(stringResource(R.string.settings_quiet_start), n.quietStart, { editing = TimeField.QUIET_START })
      TimeRow(stringResource(R.string.settings_quiet_end), n.quietEnd, { editing = TimeField.QUIET_END })
      Text(
        stringResource(R.string.settings_quiet_body),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
      )
      if (!allowed) {
        Text(stringResource(R.string.settings_notif_off), style = MaterialTheme.typography.bodyMedium)
        OutlinedButton(
          onClick = {
            val canAsk = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
              ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            if (canAsk) {
              askPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
            } else {
              context.startActivity(
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName),
              )
            }
          },
          modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
        ) { Text(stringResource(R.string.settings_notif_allow)) }
      }
    }
  }

  when (editing) {
    TimeField.MORNING, TimeField.MIDDAY, TimeField.NIGHT -> {
      val s = n.slots.first { it.slot.field == editing }
      TimePickerDialog(stringResource(s.slot.label), s.time, { onSlotTime(s.slot, it) }) { editing = null }
    }
    TimeField.QUIET_START -> TimePickerDialog(stringResource(R.string.settings_quiet_start), n.quietStart, { onQuiet(it, n.quietEnd) }) { editing = null }
    TimeField.QUIET_END -> TimePickerDialog(stringResource(R.string.settings_quiet_end), n.quietEnd, { onQuiet(n.quietStart, it) }) { editing = null }
    null -> Unit
  }
}

/** A time slot: tap the time to change it, the switch turns that slot on or off. */
@Composable
private fun SlotRow(label: String, time: LocalTime, enabled: Boolean, onTime: () -> Unit, onToggle: (Boolean) -> Unit) {
  val cd = stringResource(R.string.settings_slot_cd, label, formatTime(time))
  Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
    TimeRow(label, time, onTime, Modifier.weight(1f).semantics { contentDescription = cd })
    Spacer(Modifier.width(16.dp))
    Switch(checked = enabled, onCheckedChange = onToggle, modifier = Modifier.semantics { contentDescription = label })
  }
}

private fun notificationsAllowed(context: android.content.Context): Boolean {
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
    ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
  ) {
    return false
  }
  return NotificationManagerCompat.from(context).areNotificationsEnabled()
}

/** Home screen widget (SPEC 7.1): the launcher adds it; some launchers do not allow it from an app. */
@Composable
private fun WidgetCard() {
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  val canPin = remember { AppWidgetManager.getInstance(context)?.isRequestPinAppWidgetSupported == true }
  SectionCard {
    SectionTitle(stringResource(R.string.settings_widget), icon = Icons.Filled.Star)
    Text(stringResource(R.string.settings_widget_body), style = MaterialTheme.typography.bodyLarge)
    if (canPin) {
      Button(
        onClick = { scope.launch { GlanceAppWidgetManager(context).requestPinGlanceAppWidget(PhraseWidgetReceiver::class.java) } },
        modifier = Modifier.heightIn(min = 48.dp),
      ) { Text(stringResource(R.string.settings_widget_add)) }
    }
    Text(
      stringResource(R.string.settings_widget_manual),
      style = MaterialTheme.typography.bodySmall,
      color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
  }
}

/** Which phrases the widget, the wallpaper and the daily phrase use (SPEC 7.4). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun RotationCard(
  r: RotationSettings,
  categories: List<Pair<String, String>>,
  onToggle: (String) -> Unit,
  onIncludeCustom: (Boolean) -> Unit,
  onDiscreet: (Boolean) -> Unit,
) {
  SectionCard {
    SectionTitle(
      stringResource(R.string.settings_rotation),
      icon = Icons.Filled.FavoriteBorder,
      subtitle = stringResource(R.string.settings_rotation_body),
    )
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      categories.forEach { (id, name) ->
        FilterChip(
          selected = r.activeCategories == null || id in r.activeCategories,
          onClick = { onToggle(id) },
          label = { Text(name) },
        )
      }
    }
    SwitchRow(stringResource(R.string.settings_include_mine), null, r.includeCustom, onIncludeCustom)
    SwitchRow(stringResource(R.string.settings_discreet), stringResource(R.string.settings_discreet_body), r.discreet, onDiscreet)
  }
}

private val FONT_LICENSES = listOf("OFL-Lora.txt", "OFL-NunitoSans.txt")
