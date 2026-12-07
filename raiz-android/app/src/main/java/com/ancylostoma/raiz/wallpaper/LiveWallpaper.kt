package com.ancylostoma.raiz.wallpaper

import android.app.WallpaperManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import com.ancylostoma.raiz.data.ScreenPhraseRepository
import com.ancylostoma.raiz.data.prefs.ScreenPrefsRepository
import com.ancylostoma.raiz.data.prefs.WallpaperSettings
import com.ancylostoma.raiz.domain.DayPart
import kotlinx.coroutines.flow.first
import java.time.Clock
import java.time.LocalDateTime
import java.time.LocalTime

/**
 * When the animated wallpaper changes (SPEC 7.3): one phrase per part of the day, the same
 * parts the phrases are tagged with (0–5, 6–11, 12–17, 18–23), so the phrase fits the hour.
 * Each part has its own background, from the static wallpaper's gradients.
 */
object LiveSchedule {

  /** Hours at which a part of the day starts. */
  private val STARTS = listOf(0, 6, 12, 18)

  fun part(time: LocalDateTime): DayPart = DayPart.fromHour(time.hour)

  /** Names the part of the day [time] is in; a new key means a new phrase. */
  fun slotKey(time: LocalDateTime): String = "${time.toLocalDate()}_${part(time).name}"

  /** The start of the next part of the day. */
  fun nextChange(time: LocalDateTime): LocalDateTime {
    val next = STARTS.firstOrNull { it > time.hour }
    return if (next != null) time.toLocalDate().atTime(LocalTime.of(next, 0))
    else time.toLocalDate().plusDays(1).atStartOfDay()
  }

  /** Index into [WallpaperRenderer.GRADIENTS]: night blue, teal, earth, plum. */
  fun gradient(part: DayPart): Int = when (part) {
    DayPart.EARLY_HOURS -> 7
    DayPart.MORNING -> 4
    DayPart.AFTERNOON -> 2
    DayPart.NIGHT -> 3
  }
}

/** What the animated wallpaper shows: the phrase text and the part of the day it belongs to. */
data class LiveFrame(val text: String, val part: DayPart)

/** The animated wallpaper's state, apart from Android's service so it can be tested. */
class LiveWallpaperModel(
  private val screens: ScreenPhraseRepository,
  private val prefs: ScreenPrefsRepository,
  private val clock: Clock,
  /** Books or cancels the static rotation for these settings. */
  private val syncWork: (WallpaperSettings) -> Unit,
) {
  /**
   * The frame to draw now. A new part of the day brings a new phrase, once: the part is
   * remembered, so a restart of the service shows the same phrase. The system's preview
   * ([advance] false) never changes the phrase.
   */
  suspend fun current(advance: Boolean): LiveFrame? {
    val now = LocalDateTime.now(clock)
    val key = LiveSchedule.slotKey(now)
    val fresh = if (advance && prefs.liveSlot.first() != key) screens.wallpaperNext()?.also { prefs.setLiveSlot(key) } else null
    val phrase = fresh ?: screens.wallpaperPhrase()
    return phrase?.let { LiveFrame(it.text, LiveSchedule.part(now)) }
  }

  fun nextChange(): LocalDateTime = LiveSchedule.nextChange(LocalDateTime.now(clock))

  /**
   * The animated wallpaper was set: the static rotation would replace it at its next turn,
   * so it stops.
   */
  suspend fun onSet() {
    val settings = prefs.wallpaper.first()
    if (!settings.enabled) return
    prefs.setWallpaperEnabled(false)
    syncWork(settings.copy(enabled = false))
  }
}

/** Draws frames and the fade between two of them. */
class LiveFrames(private val renderer: WallpaperRenderer) {

  fun render(frame: LiveFrame, width: Int, height: Int): Bitmap =
    renderer.render(frame.text, width, height, WallpaperRenderer.Background.Gradient(LiveSchedule.gradient(frame.part)))

  /** [from] fading into [to]; [progress] goes from 0 (only [from]) to 1 (only [to]). */
  fun blend(canvas: Canvas, from: Bitmap?, to: Bitmap, progress: Float, paint: Paint) {
    val t = progress.coerceIn(0f, 1f)
    if (from != null && t < 1f) {
      paint.alpha = 255
      canvas.drawBitmap(from, 0f, 0f, paint)
    }
    // Smoothstep: starts and ends slowly, so the change is felt, not seen.
    paint.alpha = if (from == null) 255 else (255 * t * t * (3 - 2 * t)).toInt()
    canvas.drawBitmap(to, 0f, 0f, paint)
    paint.alpha = 255
  }

  companion object {
    const val FADE_MS = 1_600L
  }
}

/** How the app reaches the system's live wallpaper screens. */
object LiveWallpapers {

  fun component(context: Context) = ComponentName(context, PhraseWallpaperService::class.java)

  fun supported(context: Context): Boolean =
    context.packageManager.hasSystemFeature(PackageManager.FEATURE_LIVE_WALLPAPER)

  /** Whether the animated wallpaper is the phone's wallpaper now. */
  fun isActive(context: Context): Boolean = runCatching {
    WallpaperManager.getInstance(context).wallpaperInfo?.component == component(context)
  }.getOrDefault(false)

  /** The system's preview of this wallpaper, with its "Set wallpaper" button. */
  fun setIntent(context: Context): Intent =
    Intent(WallpaperManager.ACTION_CHANGE_LIVE_WALLPAPER)
      .putExtra(WallpaperManager.EXTRA_LIVE_WALLPAPER_COMPONENT, component(context))

  /** Fallback for phones without that screen: the list of live wallpapers. */
  fun chooserIntent(): Intent = Intent(WallpaperManager.ACTION_LIVE_WALLPAPER_CHOOSER)
}
