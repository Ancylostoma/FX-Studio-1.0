package com.ancylostoma.raiz.ui.wallpaper

import android.content.ActivityNotFoundException
import android.content.Context
import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.data.ScreenPhraseRepository
import com.ancylostoma.raiz.data.prefs.ScreenPrefsRepository
import com.ancylostoma.raiz.data.prefs.WallpaperInterval
import com.ancylostoma.raiz.data.prefs.WallpaperSettings
import com.ancylostoma.raiz.data.prefs.WallpaperTarget
import com.ancylostoma.raiz.ui.common.SectionCard
import com.ancylostoma.raiz.ui.common.SectionTitle
import com.ancylostoma.raiz.ui.common.sym
import com.ancylostoma.raiz.ui.phrases.message
import com.ancylostoma.raiz.wallpaper.LiveWallpapers
import com.ancylostoma.raiz.wallpaper.WallpaperController
import com.ancylostoma.raiz.wallpaper.WallpaperRenderer
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.mapLatest
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

data class WallpaperUiState(
  val settings: WallpaperSettings = WallpaperSettings(),
  val preview: ImageBitmap? = null,
  val hasPhoto: Boolean = false,
  val busy: Boolean = false,
  /** Shown after "Desactivar": Android has no "undo" for a wallpaper. */
  val restoreHint: Boolean = false,
)

enum class WallpaperMessage(val text: Int) {
  DISABLED(R.string.wallpaper_restore_hint),
  PHOTO_FAILED(R.string.wallpaper_photo_failed),
}

/** Rotating phrase wallpaper (SPEC 7.2): preview, background, where, how often. */
@OptIn(ExperimentalCoroutinesApi::class)
class WallpaperViewModel(
  private val prefs: ScreenPrefsRepository,
  private val screens: ScreenPhraseRepository,
  private val controller: WallpaperController,
  /** Books or cancels the rotation worker for these settings. */
  private val syncWork: (WallpaperSettings) -> Unit,
) : ViewModel() {

  private val busy = MutableStateFlow(false)
  private val restoreHint = MutableStateFlow(false)
  private val hasPhoto = MutableStateFlow(controller.hasPhoto())
  private val messageChannel = Channel<Int>(Channel.BUFFERED)

  /** String resources to show as a toast. */
  val messages: Flow<Int> = messageChannel.receiveAsFlow()

  /** Only what changes the picture triggers a new preview. */
  private val preview: Flow<ImageBitmap?> = prefs.wallpaper
    .map { Triple(it.gradient, it.usePhoto, it.phraseId) }
    .distinctUntilChanged()
    .mapLatest {
      val settings = prefs.wallpaper.first()
      val phrase = screens.wallpaperPhrase() ?: return@mapLatest null
      controller.preview(phrase, settings).asImageBitmap()
    }

  val state: StateFlow<WallpaperUiState> = combine(
    prefs.wallpaper,
    preview,
    hasPhoto,
    busy,
    restoreHint,
  ) { settings, image, photo, working, hint ->
    WallpaperUiState(settings, image, photo, working, hint && !settings.enabled)
  }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), WallpaperUiState(hasPhoto = controller.hasPhoto()))

  fun setGradient(index: Int) = viewModelScope.launch { prefs.setWallpaperGradient(index) }

  fun usePhoto() = viewModelScope.launch { if (controller.hasPhoto()) prefs.setWallpaperUsePhoto(true) }

  fun onPhotoPicked(uri: Uri?) {
    if (uri == null) return
    viewModelScope.launch {
      busy.value = true
      val ok = runCatching { controller.importPhoto(uri) }.getOrDefault(false)
      hasPhoto.value = controller.hasPhoto()
      if (ok) prefs.setWallpaperUsePhoto(true) else messageChannel.send(WallpaperMessage.PHOTO_FAILED.text)
      busy.value = false
    }
  }

  fun setTarget(target: WallpaperTarget) = viewModelScope.launch {
    prefs.setWallpaperTarget(target)
    resync()
  }

  fun setInterval(interval: WallpaperInterval) = viewModelScope.launch {
    prefs.setWallpaperInterval(interval)
    resync()
  }

  fun otherPhrase() = viewModelScope.launch { screens.wallpaperNext() }

  /** Sets the previewed phrase now and turns rotation on. */
  fun applyNow() {
    if (busy.value) return
    viewModelScope.launch {
      busy.value = true
      val result = controller.applyNow()
      prefs.setWallpaperEnabled(result.anyApplied)
      resync()
      restoreHint.value = false
      busy.value = false
      messageChannel.send(result.message().text)
    }
  }

  /** Stops rotation. The current wallpaper stays: Android cannot restore the previous one. */
  fun disable() = viewModelScope.launch {
    prefs.setWallpaperEnabled(false)
    resync()
    restoreHint.value = true
    messageChannel.send(WallpaperMessage.DISABLED.text)
  }

  private suspend fun resync() = syncWork(prefs.wallpaper.first())
}

@Composable
fun WallpaperScreen(vm: WallpaperViewModel, modifier: Modifier = Modifier) {
  val state by vm.state.collectAsStateWithLifecycle()
  val context = LocalContext.current
  val pickPhoto = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri: Uri? ->
    vm.onPhotoPicked(uri)
  }
  LaunchedEffect(vm) {
    vm.messages.collect { Toast.makeText(context, it, Toast.LENGTH_LONG).show() }
  }
  val s = state.settings

  Column(
    modifier
      .fillMaxSize()
      .verticalScroll(rememberScrollState())
      .padding(start = 20.dp, end = 20.dp, top = 8.dp, bottom = 24.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp),
  ) {
    LiveCard(active = rememberLiveWallpaperActive())

    Text(
      stringResource(R.string.live_static_title),
      style = MaterialTheme.typography.titleLarge,
      modifier = Modifier.padding(top = 8.dp).semantics { heading() },
    )
    Text(
      stringResource(R.string.wallpaper_body),
      style = MaterialTheme.typography.bodyLarge,
      color = MaterialTheme.colorScheme.onSurfaceVariant,
    )

    Preview(state.preview, Modifier.align(Alignment.CenterHorizontally))
    TextButton(onClick = { vm.otherPhrase() }, modifier = Modifier.align(Alignment.CenterHorizontally)) {
      Icon(Icons.Filled.Refresh, contentDescription = null)
      Spacer(Modifier.width(6.dp))
      Text(stringResource(R.string.wallpaper_other_phrase))
    }

    SectionCard {
      SectionTitle(stringResource(R.string.wallpaper_background))
      Row(
        Modifier.horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.CenterVertically,
      ) {
        WallpaperRenderer.GRADIENTS.forEachIndexed { i, (top, bottom) ->
          val label = stringResource(R.string.wallpaper_gradient_cd, i + 1)
          Swatch(
            selected = !s.usePhoto && s.gradient == i,
            label = label,
            onClick = { vm.setGradient(i) },
            modifier = Modifier.background(Brush.linearGradient(listOf(Color(top), Color(bottom))), CircleShape),
          )
        }
        if (state.hasPhoto) {
          Swatch(
            selected = s.usePhoto,
            label = stringResource(R.string.wallpaper_photo_mine),
            onClick = { vm.usePhoto() },
            modifier = Modifier.background(MaterialTheme.colorScheme.secondary, CircleShape),
            icon = R.drawable.ic_photo,
          )
        }
      }
      OutlinedButton(
        onClick = { pickPhoto.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
      ) { Text(stringResource(if (state.hasPhoto) R.string.wallpaper_photo_change else R.string.wallpaper_photo_pick)) }
      Text(
        stringResource(R.string.wallpaper_photo_note),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
      )
    }

    SectionCard {
      SectionTitle(stringResource(R.string.wallpaper_where))
      Segments(
        options = WallpaperTarget.entries,
        selected = s.target,
        label = {
          stringResource(
            when (it) {
              WallpaperTarget.HOME -> R.string.wallpaper_target_home
              WallpaperTarget.LOCK -> R.string.wallpaper_target_lock
              WallpaperTarget.BOTH -> R.string.wallpaper_target_both
            },
          )
        },
        onSelect = { vm.setTarget(it) },
      )
      Text(
        stringResource(R.string.wallpaper_lock_note),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
      )
    }

    SectionCard {
      SectionTitle(stringResource(R.string.wallpaper_interval))
      Segments(
        options = WallpaperInterval.entries,
        selected = s.interval,
        label = {
          stringResource(
            when (it) {
              WallpaperInterval.EVERY_6H -> R.string.wallpaper_interval_6h
              WallpaperInterval.EVERY_12H -> R.string.wallpaper_interval_12h
              WallpaperInterval.DAILY -> R.string.wallpaper_interval_daily
            },
          )
        },
        onSelect = { vm.setInterval(it) },
      )
      Text(
        stringResource(R.string.wallpaper_battery_note),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
      )
    }

    Text(
      stringResource(if (s.enabled) R.string.wallpaper_status_on else R.string.wallpaper_status_off),
      style = MaterialTheme.typography.titleSmall,
      color = if (s.enabled) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
    )
    Button(
      onClick = { vm.applyNow() },
      enabled = !state.busy && state.preview != null,
      modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
    ) {
      if (state.busy) {
        CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
      } else {
        Text(stringResource(R.string.wallpaper_apply))
      }
    }
    OutlinedButton(
      onClick = { vm.disable() },
      enabled = s.enabled && !state.busy,
      modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
    ) { Text(stringResource(R.string.wallpaper_disable)) }
    if (state.restoreHint) {
      Text(stringResource(R.string.wallpaper_restore_hint), style = MaterialTheme.typography.bodyMedium)
    }
  }
}

/**
 * The animated wallpaper (SPEC 7.3). Android only lets the person set a live wallpaper from
 * its own screen, so the button opens it with this wallpaper ready to preview.
 */
@Composable
private fun LiveCard(active: Boolean, modifier: Modifier = Modifier) {
  val context = LocalContext.current
  val supported = remember { LiveWallpapers.supported(context) }
  SectionCard(modifier) {
    SectionTitle(
      stringResource(R.string.live_title),
      icon = sym(R.drawable.sym_auto_awesome),
      subtitle = stringResource(R.string.live_body),
    )
    when {
      active -> Text(
        stringResource(R.string.live_active),
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.primary,
      )
      !supported -> Text(
        stringResource(R.string.live_unsupported),
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
      )
      else -> Button(
        onClick = { openLiveWallpaper(context) },
        modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
      ) { Text(stringResource(R.string.live_set)) }
    }
  }
}

private fun openLiveWallpaper(context: Context) {
  for (intent in listOf(LiveWallpapers.setIntent(context), LiveWallpapers.chooserIntent())) {
    try {
      context.startActivity(intent)
      return
    } catch (_: ActivityNotFoundException) {
      // Some phones lack the direct preview; try the list of live wallpapers.
    }
  }
  Toast.makeText(context, R.string.live_unsupported, Toast.LENGTH_LONG).show()
}

/** Whether the animated wallpaper is set; checked again each time the screen comes back. */
@Composable
fun rememberLiveWallpaperActive(): Boolean {
  val context = LocalContext.current
  var active by remember { mutableStateOf(LiveWallpapers.isActive(context)) }
  LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { active = LiveWallpapers.isActive(context) }
  return active
}

/** The wallpaper as the phone will show it, in the screen's own proportions. */
@Composable
private fun Preview(image: ImageBitmap?, modifier: Modifier = Modifier) {
  val shape = RoundedCornerShape(22.dp)
  val cd = stringResource(R.string.wallpaper_preview_cd)
  Box(
    modifier
      .fillMaxWidth(0.62f)
      .aspectRatio(image?.let { it.width.toFloat() / it.height } ?: (9f / 19.5f))
      .shadow(6.dp, shape)
      .clip(shape)
      .background(MaterialTheme.colorScheme.surfaceVariant)
      .semantics { contentDescription = cd },
    contentAlignment = Alignment.Center,
  ) {
    if (image == null) {
      CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 2.dp)
    } else {
      Image(image, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
    }
  }
}

@Composable
private fun Swatch(
  selected: Boolean,
  label: String,
  onClick: () -> Unit,
  modifier: Modifier = Modifier,
  icon: Int? = null,
) {
  val ring = if (selected) MaterialTheme.colorScheme.primary else Color.Transparent
  Box(
    Modifier
      .size(52.dp)
      .border(3.dp, ring, CircleShape)
      .padding(5.dp)
      .then(modifier)
      .clip(CircleShape)
      .selectable(selected = selected, role = Role.RadioButton, onClick = onClick)
      .semantics { contentDescription = label },
    contentAlignment = Alignment.Center,
  ) {
    when {
      selected -> Icon(Icons.Filled.Check, contentDescription = null, tint = Color.White)
      icon != null -> Icon(painterResource(icon), contentDescription = null, tint = Color.White)
    }
  }
}

@Composable
private fun <T> Segments(options: List<T>, selected: T, label: @Composable (T) -> String, onSelect: (T) -> Unit) {
  SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
    options.forEachIndexed { i, option ->
      SegmentedButton(
        selected = option == selected,
        onClick = { onSelect(option) },
        shape = SegmentedButtonDefaults.itemShape(i, options.size),
        icon = {}, // the fill already marks the choice; the check would crowd the label
        label = { Text(label(option), maxLines = 1) },
      )
    }
  }
}
