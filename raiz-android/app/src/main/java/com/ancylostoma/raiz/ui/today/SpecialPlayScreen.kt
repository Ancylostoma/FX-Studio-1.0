package com.ancylostoma.raiz.ui.today

import android.content.Context
import android.os.Build
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.ancylostoma.raiz.R
import kotlinx.coroutines.delay

private const val PLAY_MILLIS = 10 * 60 * 1000L

/**
 * Full-screen 10-minute timer (SPEC 6.2). The end time is saved, so rotation or a
 * recreated activity does not reset it. The screen stays on while it is open.
 */
@Composable
fun SpecialPlayScreen(childName: String?, modifier: Modifier = Modifier) {
  val context = LocalContext.current
  val view = LocalView.current
  DisposableEffect(Unit) {
    view.keepScreenOn = true
    onDispose { view.keepScreenOn = false }
  }

  // endAt is in elapsedRealtime (keeps counting while the screen is off); 0 = not running.
  var endAt by rememberSaveable { mutableLongStateOf(0L) }
  var pausedLeft by rememberSaveable { mutableLongStateOf(PLAY_MILLIS) }
  var finished by rememberSaveable { mutableStateOf(false) }
  var left by rememberSaveable { mutableLongStateOf(PLAY_MILLIS) }

  LaunchedEffect(endAt) {
    if (endAt == 0L) return@LaunchedEffect
    while (true) {
      val remaining = (endAt - SystemClock.elapsedRealtime()).coerceAtLeast(0L)
      left = remaining
      if (remaining == 0L) {
        endAt = 0L
        pausedLeft = PLAY_MILLIS
        finished = true
        gentleVibration(context)
        break
      }
      delay(250)
    }
  }

  val running = endAt != 0L
  val reminder = if (childName != null) stringResource(R.string.play_reminder_named, childName) else stringResource(R.string.play_reminder)
  val clock = formatClock(left)
  val clockCd = stringResource(R.string.play_time_left_cd, clock)

  Column(
    modifier.fillMaxSize().padding(24.dp),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(24.dp, Alignment.CenterVertically),
  ) {
    Text(reminder, style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)

    Box(contentAlignment = Alignment.Center) {
      CircularProgressIndicator(
        progress = { left.toFloat() / PLAY_MILLIS },
        modifier = Modifier.size(240.dp),
        strokeWidth = 10.dp,
        trackColor = MaterialTheme.colorScheme.surfaceVariant,
      )
      Text(clock, style = MaterialTheme.typography.displayLarge, fontSize = 60.sp, modifier = Modifier.semantics { contentDescription = clockCd })
    }

    if (finished) {
      Text(stringResource(R.string.play_finished), style = MaterialTheme.typography.titleLarge)
    }

    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
      when {
        running -> OutlinedButton(
          onClick = {
            pausedLeft = (endAt - SystemClock.elapsedRealtime()).coerceAtLeast(0L)
            endAt = 0L
          },
          modifier = Modifier.weight(1f).heightIn(min = 64.dp),
        ) { Text(stringResource(R.string.play_pause)) }

        else -> Button(
          onClick = {
            if (finished) {
              finished = false
              pausedLeft = PLAY_MILLIS
            }
            left = pausedLeft
            endAt = SystemClock.elapsedRealtime() + pausedLeft
          },
          modifier = Modifier.weight(1f).heightIn(min = 64.dp),
        ) {
          Text(
            stringResource(
              when {
                finished -> R.string.play_again
                pausedLeft < PLAY_MILLIS -> R.string.play_resume
                else -> R.string.play_start
              },
            ),
          )
        }
      }
    }
  }
}

private fun formatClock(millis: Long): String {
  val totalSeconds = (millis + 999) / 1000
  return "%d:%02d".format(totalSeconds / 60, totalSeconds % 60)
}

/** Two soft pulses. Never an alarm. */
internal fun gentleVibration(context: Context) {
  val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
    context.getSystemService(VibratorManager::class.java)?.defaultVibrator
  } else {
    @Suppress("DEPRECATION")
    context.getSystemService(Vibrator::class.java)
  }
  if (vibrator == null || !vibrator.hasVibrator()) return
  val effect = if (vibrator.hasAmplitudeControl()) {
    VibrationEffect.createWaveform(longArrayOf(0, 180, 160, 180), intArrayOf(0, 90, 0, 90), -1)
  } else {
    VibrationEffect.createWaveform(longArrayOf(0, 180, 160, 180), -1)
  }
  vibrator.vibrate(effect)
}
