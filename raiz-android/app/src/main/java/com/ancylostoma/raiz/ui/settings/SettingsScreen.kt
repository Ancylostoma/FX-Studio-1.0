package com.ancylostoma.raiz.ui.settings

import android.Manifest
import android.app.LocaleManager
import android.appwidget.AppWidgetManager
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.LocaleList
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.RequiresApi
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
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
import com.ancylostoma.raiz.data.prefs.ThemeMode
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.data.prefs.UserSettings
import com.ancylostoma.raiz.data.prefs.WallpaperSettings
import com.ancylostoma.raiz.ui.common.BabyAvatar
import com.ancylostoma.raiz.ui.common.BirthDatePickerDialog
import com.ancylostoma.raiz.ui.common.CaregiverSelector
import com.ancylostoma.raiz.ui.common.ExpandableCard
import com.ancylostoma.raiz.ui.common.Intents
import com.ancylostoma.raiz.ui.common.LinkRow
import com.ancylostoma.raiz.ui.common.NavCard
import com.ancylostoma.raiz.ui.common.ScreenTitle
import com.ancylostoma.raiz.ui.common.SwitchRow
import com.ancylostoma.raiz.ui.common.TimePickerDialog
import com.ancylostoma.raiz.ui.common.TimeRow
import com.ancylostoma.raiz.ui.common.categoryIcon
import com.ancylostoma.raiz.ui.common.formatDate
import com.ancylostoma.raiz.ui.common.formatTime
import com.ancylostoma.raiz.ui.common.sym
import com.ancylostoma.raiz.ui.wallpaper.rememberLiveWallpaperActive
import com.ancylostoma.raiz.widget.PhraseWidgetReceiver
import java.time.LocalDate
import java.time.LocalTime
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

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
  fun setThemeMode(mode: ThemeMode) = viewModelScope.launch { prefs.setThemeMode(mode) }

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

/**
 * Settings (SPEC 6.10). Every section is a folded card with one line of state, so the
 * screen reads as a short list; a card opens in place.
 */
@Composable
fun SettingsScreen(vm: SettingsViewModel, data: DataViewModel, onOpenWallpaper: () -> Unit, modifier: Modifier = Modifier) {
  val settings by vm.settings.collectAsStateWithLifecycle()
  val rotation by vm.rotation.collectAsStateWithLifecycle()
  val notifications by vm.notifications.collectAsStateWithLifecycle()
  val wallpaper by vm.wallpaper.collectAsStateWithLifecycle()
  val liveWallpaper = rememberLiveWallpaperActive()
  val s = settings ?: return

  LazyColumn(
    modifier = modifier.fillMaxSize(),
    contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = 16.dp, bottom = 24.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp),
  ) {
    item { ScreenTitle(stringResource(R.string.tab_settings)) }
    item { ChildCard(s, onSave = vm::saveChild, onCaregiver = vm::setCaregiver) }
    item { AppearanceCard(s.themeMode, onTheme = vm::setThemeMode) }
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
      NavCard(
        title = stringResource(R.string.settings_wallpaper),
        icon = sym(R.drawable.sym_wallpaper),
        subtitle = stringResource(
          when {
            liveWallpaper -> R.string.settings_wallpaper_live
            wallpaper.enabled -> R.string.settings_wallpaper_on
            else -> R.string.settings_wallpaper_off
          },
        ),
        onClick = onOpenWallpaper,
      )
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
    item { AboutCard(vm.content) }
  }
}

@Composable
private fun AboutCard(content: ContentRepository) {
  val context = LocalContext.current
  var licenses by rememberSaveable { mutableStateOf(false) }
  ExpandableCard(
    stringResource(R.string.settings_about),
    icon = sym(R.drawable.sym_info),
    subtitle = stringResource(R.string.settings_version, BuildConfig.VERSION_NAME),
  ) {
    Text(stringResource(R.string.medical_notice), style = MaterialTheme.typography.bodyLarge)
    Text(stringResource(R.string.privacy_notice), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    // Which content this phone has: it changes only with an app update.
    Text(
      stringResource(R.string.settings_content_version, content.plan.version, content.phrases.version),
      style = MaterialTheme.typography.bodySmall,
      color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    Spacer(Modifier.heightIn(min = 6.dp))
    Text(stringResource(R.string.settings_plan_sources), style = MaterialTheme.typography.titleSmall)
    content.plan.sources.forEach { LinkRow(it.title, { Intents.openUrl(context, it.url) }) }
    Spacer(Modifier.heightIn(min = 6.dp))
    TextButton(onClick = { licenses = !licenses }, modifier = Modifier.heightIn(min = 48.dp)) {
      Text(stringResource(if (licenses) R.string.settings_licenses_hide else R.string.settings_licenses))
    }
    if (licenses) {
      Text(stringResource(R.string.settings_licenses_body), style = MaterialTheme.typography.bodyMedium)
      LICENSES.forEach { file ->
        val license = remember(file) { content.license(file) } // a few KB each, read once when opened
        Text(license, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
      }
    }
  }
}

/** Light, dark or the phone's choice. Android 12+ also tints the system's own screens. */
@Composable
private fun AppearanceCard(mode: ThemeMode, onTheme: (ThemeMode) -> Unit) {
  val options = listOf(
    Triple(ThemeMode.SYSTEM, R.string.theme_system, R.drawable.sym_brightness_auto),
    Triple(ThemeMode.LIGHT, R.string.theme_light, R.drawable.sym_light_mode),
    Triple(ThemeMode.DARK, R.string.theme_dark, R.drawable.sym_dark_mode),
  )
  val current = stringResource(options.first { it.first == mode }.second)
  ExpandableCard(
    stringResource(R.string.settings_appearance),
    icon = sym(R.drawable.sym_palette),
    subtitle = stringResource(R.string.settings_theme_now, current),
  ) {
    Text(stringResource(R.string.settings_theme), style = MaterialTheme.typography.titleSmall)
    SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
      options.forEachIndexed { i, (value, label, icon) ->
        SegmentedButton(
          selected = value == mode,
          onClick = { onTheme(value) },
          shape = SegmentedButtonDefaults.itemShape(i, options.size),
          icon = { Icon(sym(icon), contentDescription = null, modifier = Modifier.size(18.dp)) },
          modifier = Modifier.heightIn(min = 48.dp),
        ) { Text(stringResource(label), maxLines = 1) }
      }
    }
    Spacer(Modifier.heightIn(min = 8.dp))
    Text(stringResource(R.string.settings_language), style = MaterialTheme.typography.titleSmall)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      LanguageChoice()
    } else {
      // Before Android 13 an app cannot pick its own language without the AppCompat library.
      Text(
        stringResource(R.string.settings_language_phone),
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
      )
    }
  }
}

/**
 * Android 13+: the app's own language, as in the phone's settings for each app. Changing it
 * recreates the screen in the new language; the activity then refreshes the plan's texts.
 */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
@Composable
private fun LanguageChoice() {
  val context = LocalContext.current
  val manager = remember { context.getSystemService(LocaleManager::class.java) }
  val current = remember { manager?.applicationLocales?.takeIf { !it.isEmpty }?.get(0)?.language }
  val options = listOf(null to R.string.language_system, "es" to R.string.language_es, "en" to R.string.language_en)
  SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
    options.forEachIndexed { i, (tag, label) ->
      SegmentedButton(
        selected = tag == current,
        onClick = {
          manager?.applicationLocales = if (tag == null) LocaleList.getEmptyLocaleList() else LocaleList.forLanguageTags(tag)
        },
        shape = SegmentedButtonDefaults.itemShape(i, options.size),
        modifier = Modifier.heightIn(min = 48.dp),
      ) { Text(stringResource(label), maxLines = 1) }
    }
  }
}

@Composable
private fun ChildCard(s: UserSettings, onSave: (LocalDate, String) -> Unit, onCaregiver: (Caregiver) -> Unit) {
  var birth by rememberSaveable(s.birthDate) { mutableStateOf(s.birthDate) }
  var name by rememberSaveable(s.childName) { mutableStateOf(s.childName.orEmpty()) }
  var picking by rememberSaveable { mutableStateOf(false) }
  var saved by remember { mutableStateOf(false) }
  val changed = birth != s.birthDate || name.trim() != s.childName.orEmpty()
  LaunchedEffect(changed) { if (changed) saved = false }

  val summary = listOfNotNull(s.childName, s.birthDate?.let { formatDate(it) }).joinToString(" · ")
  ExpandableCard(
    stringResource(R.string.settings_child),
    subtitle = summary.ifEmpty { null },
    leading = { BabyAvatar(size = 40.dp) },
  ) {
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
    Spacer(Modifier.heightIn(min = 8.dp))
    Text(stringResource(R.string.settings_who), style = MaterialTheme.typography.titleSmall)
    CaregiverSelector(s.caregiver, onCaregiver)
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

  val perDay = n.slots.count { it.enabled }
  ExpandableCard(
    stringResource(R.string.settings_daily),
    icon = sym(R.drawable.sym_notifications),
    subtitle = if (n.enabled && perDay > 0) {
      pluralStringResource(R.plurals.settings_daily_count, perDay, perDay)
    } else {
      stringResource(R.string.settings_daily_off)
    },
  ) {
    SwitchRow(
      title = stringResource(R.string.settings_daily_switch),
      body = null,
      checked = n.enabled,
      onCheckedChange = onEnabled,
    )
    if (n.enabled) {
      n.slots.forEach { s ->
        SlotRow(stringResource(s.slot.label), s.time, s.enabled, onTime = { editing = s.slot.field }, onToggle = { onSlotEnabled(s.slot, it) })
      }
      TimeRow(stringResource(R.string.settings_quiet_start), n.quietStart, { editing = TimeField.QUIET_START })
      TimeRow(stringResource(R.string.settings_quiet_end), n.quietEnd, { editing = TimeField.QUIET_END })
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
  ExpandableCard(
    stringResource(R.string.settings_widget),
    icon = sym(R.drawable.sym_widgets),
    subtitle = stringResource(R.string.settings_widget_body),
  ) {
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
  val active = r.activeCategories?.count { id -> categories.any { it.first == id } }
  ExpandableCard(
    stringResource(R.string.settings_rotation),
    icon = sym(R.drawable.sym_format_quote),
    subtitle = if (active == null) {
      stringResource(R.string.settings_rotation_all)
    } else {
      pluralStringResource(R.plurals.settings_rotation_some, categories.size, active, categories.size)
    },
  ) {
    Text(stringResource(R.string.settings_rotation_body), style = MaterialTheme.typography.bodyMedium)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      categories.forEach { (id, name) ->
        FilterChip(
          selected = r.activeCategories == null || id in r.activeCategories,
          onClick = { onToggle(id) },
          label = { Text(name) },
          leadingIcon = { Icon(sym(categoryIcon(id)), contentDescription = null, modifier = Modifier.size(18.dp)) },
          modifier = Modifier.heightIn(min = 48.dp),
        )
      }
    }
    SwitchRow(stringResource(R.string.settings_include_mine), null, r.includeCustom, onIncludeCustom)
    SwitchRow(stringResource(R.string.settings_discreet), stringResource(R.string.settings_discreet_body), r.discreet, onDiscreet)
  }
}

private val LICENSES = listOf("OFL-Lora.txt", "OFL-NunitoSans.txt", "Apache-2.0-MaterialSymbols.txt")
