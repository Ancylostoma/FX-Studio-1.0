package com.ancylostoma.raiz.ui.talk

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.data.db.TalkDay
import com.ancylostoma.raiz.talk.Voice
import com.ancylostoma.raiz.ui.common.Intents
import com.ancylostoma.raiz.ui.common.SectionCard
import com.ancylostoma.raiz.ui.common.TalkArt
import com.ancylostoma.raiz.ui.common.sym
import java.time.format.TextStyle

/**
 * "Ida y vuelta": a session counts the back-and-forth between the adult and the child while
 * this screen is open. Leaving the screen ends it (except for a rotation).
 */
@Composable
fun TalkScreen(vm: TalkViewModel, modifier: Modifier = Modifier) {
  val state by vm.state.collectAsStateWithLifecycle()
  val context = LocalContext.current
  val activity = LocalActivity.current
  var denied by rememberSaveable { mutableStateOf(false) }
  val request = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
    denied = !granted
    if (granted) vm.start()
  }
  val start = {
    val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
    if (granted) {
      denied = false
      vm.start()
    } else {
      request.launch(Manifest.permission.RECORD_AUDIO)
    }
  }
  // The microphone is only used while this screen is in front.
  LifecycleEventEffect(Lifecycle.Event.ON_STOP) {
    if (activity?.isChangingConfigurations != true) vm.stop()
  }

  if (state.phase == TalkPhase.LISTENING) {
    Listening(state, onStop = vm::stop, modifier = modifier)
  } else {
    Overview(state, denied, onStart = start, onOpenSettings = { Intents.openAppSettings(context) }, modifier = modifier)
  }
}

@Composable
private fun Overview(
  state: TalkUiState,
  denied: Boolean,
  onStart: () -> Unit,
  onOpenSettings: () -> Unit,
  modifier: Modifier = Modifier,
) {
  Column(
    modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 16.dp),
    verticalArrangement = Arrangement.spacedBy(16.dp),
  ) {
    Row(verticalAlignment = Alignment.CenterVertically) {
      TalkArt(size = 72.dp)
      Spacer(Modifier.width(14.dp))
      Text(
        stringResource(R.string.talk_title),
        style = MaterialTheme.typography.headlineSmall,
        modifier = Modifier.semantics { heading() },
      )
    }
    // After a session its result takes the place of the explanation.
    if (state.phase == TalkPhase.DONE) {
      Result(state)
    } else {
      val name = state.childName
      Text(
        if (name != null) stringResource(R.string.talk_intro_named, name) else stringResource(R.string.talk_intro),
        style = MaterialTheme.typography.bodyLarge,
      )
    }

    if (denied) {
      SectionCard {
        Text(stringResource(R.string.talk_denied), style = MaterialTheme.typography.bodyMedium)
        OutlinedButton(onClick = onOpenSettings) { Text(stringResource(R.string.talk_open_settings)) }
      }
    }

    Button(onClick = onStart, modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp)) {
      Icon(sym(R.drawable.sym_mic), contentDescription = null)
      Spacer(Modifier.width(8.dp))
      Text(stringResource(if (state.phase == TalkPhase.DONE) R.string.talk_again else R.string.talk_start))
    }

    Row(verticalAlignment = Alignment.Top) {
      Icon(
        sym(R.drawable.sym_lock),
        contentDescription = null,
        tint = MaterialTheme.colorScheme.secondary,
        modifier = Modifier.size(18.dp).padding(top = 2.dp),
      )
      Spacer(Modifier.width(8.dp))
      Text(
        stringResource(R.string.talk_privacy),
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
      )
    }

    if (state.week.any { it.turns > 0 }) WeekChart(state.week)

    Text(
      stringResource(R.string.talk_estimate),
      style = MaterialTheme.typography.bodySmall,
      color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
  }
}

/** The session that just ended. */
@Composable
private fun Result(state: TalkUiState) {
  val s = state.session
  Column(
    Modifier
      .fillMaxWidth()
      .clip(MaterialTheme.shapes.large)
      .background(MaterialTheme.colorScheme.primaryContainer)
      .padding(20.dp),
    horizontalAlignment = Alignment.CenterHorizontally,
  ) {
    val color = MaterialTheme.colorScheme.onPrimaryContainer
    Text(s.turns.toString(), style = MaterialTheme.typography.displayMedium, color = color, fontWeight = FontWeight.SemiBold)
    Text(pluralStringResource(R.plurals.talk_turns, s.turns), style = MaterialTheme.typography.titleMedium, color = color)
    val minutes = (s.elapsedMs / 60_000).toInt()
    Text(
      if (minutes == 0) stringResource(R.string.talk_under_a_minute) else pluralStringResource(R.plurals.talk_minutes, minutes, minutes),
      style = MaterialTheme.typography.bodyMedium,
      color = color.copy(alpha = 0.8f),
    )
    when {
      state.microphoneFailed -> R.string.talk_microphone_failed
      !state.saved -> R.string.talk_not_saved
      else -> null
    }?.let {
      Text(
        stringResource(it),
        style = MaterialTheme.typography.bodyMedium,
        color = color,
        textAlign = TextAlign.Center,
        modifier = Modifier.padding(top = 8.dp),
      )
    }
  }
}

@Composable
private fun Listening(state: TalkUiState, onStop: () -> Unit, modifier: Modifier = Modifier) {
  val view = LocalView.current
  DisposableEffect(Unit) {
    view.keepScreenOn = true
    onDispose { view.keepScreenOn = false }
  }
  val s = state.session
  val label = pluralStringResource(R.plurals.talk_turns, s.turns)
  Column(
    modifier.fillMaxSize().padding(24.dp),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
  ) {
    Column(
      horizontalAlignment = Alignment.CenterHorizontally,
      modifier = Modifier.clearAndSetSemantics { contentDescription = "${s.turns} $label" },
    ) {
      Text(s.turns.toString(), style = MaterialTheme.typography.displayLarge, fontSize = 96.sp, color = MaterialTheme.colorScheme.primary)
      Text(label, style = MaterialTheme.typography.titleLarge)
    }
    val elapsed = formatElapsed(s.elapsedMs)
    val elapsedCd = stringResource(R.string.talk_elapsed_cd, elapsed)
    Text(
      elapsed,
      style = MaterialTheme.typography.titleMedium,
      color = MaterialTheme.colorScheme.onSurfaceVariant,
      modifier = Modifier.semantics { contentDescription = elapsedCd },
    )

    Row(horizontalArrangement = Arrangement.spacedBy(40.dp), modifier = Modifier.padding(vertical = 8.dp)) {
      VoiceLight(stringResource(R.string.talk_you), active = s.speaking == Voice.ADULT)
      VoiceLight(state.childName ?: stringResource(R.string.talk_child), active = s.speaking == Voice.CHILD)
    }

    Text(stringResource(R.string.talk_hint), style = MaterialTheme.typography.bodyLarge, textAlign = TextAlign.Center)
    Text(
      stringResource(R.string.talk_limit),
      style = MaterialTheme.typography.bodySmall,
      color = MaterialTheme.colorScheme.onSurfaceVariant,
      textAlign = TextAlign.Center,
    )

    Button(onClick = onStop, modifier = Modifier.fillMaxWidth().heightIn(min = 64.dp)) {
      Icon(sym(R.drawable.sym_stop), contentDescription = null)
      Spacer(Modifier.width(8.dp))
      Text(stringResource(R.string.talk_stop))
    }
  }
}

/** Lights up while that voice is heard; decoration only, the count is what matters. */
@Composable
private fun VoiceLight(name: String, active: Boolean) {
  val color by animateColorAsState(
    if (active) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceVariant,
    label = "voice",
  )
  val scale by animateFloatAsState(if (active) 1.15f else 1f, label = "voiceScale")
  Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.clearAndSetSemantics { }) {
    Box(Modifier.size(56.dp).scale(scale).clip(CircleShape).background(color))
    Spacer(Modifier.height(8.dp))
    Text(name, style = MaterialTheme.typography.labelLarge, maxLines = 1)
  }
}

/**
 * Turns per day for the last seven days: one series, so one color and no legend. Only
 * today's bar carries its number; TalkBack reads every day from the description.
 */
@Composable
private fun WeekChart(week: List<TalkDay>) {
  val locale = LocalConfiguration.current.locales[0]
  val resources = LocalResources.current
  val max = week.maxOf { it.turns }.coerceAtLeast(1)
  val total = week.sumOf { it.turns }
  val description = week.joinToString(". ") { d ->
    val day = d.date.dayOfWeek.getDisplayName(TextStyle.FULL, locale)
    resources.getQuantityString(R.plurals.talk_day_cd, d.turns, day, d.turns)
  }
  val bar = MaterialTheme.colorScheme.primary
  val empty = MaterialTheme.colorScheme.outlineVariant
  SectionCard {
    Text(stringResource(R.string.talk_week), style = MaterialTheme.typography.titleMedium)
    Text(
      pluralStringResource(R.plurals.talk_week_total, total, total),
      style = MaterialTheme.typography.bodyMedium,
      color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    Column(Modifier.padding(top = 8.dp).clearAndSetSemantics { contentDescription = description }) {
      Row(
        Modifier.fillMaxWidth().height(BAR_AREA + 20.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.Bottom,
      ) {
        week.forEachIndexed { i, d ->
          Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
            if (i == week.lastIndex && d.turns > 0) {
              Text(d.turns.toString(), style = MaterialTheme.typography.labelMedium)
              Spacer(Modifier.height(2.dp))
            }
            val height = if (d.turns == 0) 2.dp else BAR_AREA * (d.turns.toFloat() / max)
            Box(
              Modifier
                .fillMaxWidth(0.62f)
                .height(height.coerceAtLeast(2.dp))
                .clip(RoundedCornerShape(topStart = 4.dp, topEnd = 4.dp))
                .background(if (d.turns == 0) empty else bar),
            )
          }
        }
      }
      Box(Modifier.fillMaxWidth().height(1.dp).background(MaterialTheme.colorScheme.outlineVariant))
      Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        week.forEachIndexed { i, d ->
          Text(
            d.date.dayOfWeek.getDisplayName(TextStyle.NARROW, locale).uppercase(locale),
            style = MaterialTheme.typography.labelSmall,
            fontWeight = if (i == week.lastIndex) FontWeight.Bold else FontWeight.Normal,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            modifier = Modifier.weight(1f),
          )
        }
      }
    }
  }
}

private val BAR_AREA = 96.dp

private fun formatElapsed(millis: Long): String {
  val seconds = millis / 1000
  return "%d:%02d".format(seconds / 60, seconds % 60)
}
