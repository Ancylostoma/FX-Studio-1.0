package com.ancylostoma.raiz.wallpaper

import android.app.WallpaperManager
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.hardware.display.DisplayManager
import android.net.Uri
import android.view.Display
import androidx.core.graphics.scale
import com.ancylostoma.raiz.data.ScreenPhraseRepository
import com.ancylostoma.raiz.data.prefs.ScreenPrefsRepository
import com.ancylostoma.raiz.data.prefs.WallpaperSettings
import com.ancylostoma.raiz.data.prefs.WallpaperTarget
import com.ancylostoma.raiz.domain.PhraseCandidate
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import kotlin.math.max
import kotlin.math.min

/** What happened when a wallpaper was applied, so the UI can say if the lock screen did not change. */
data class ApplyResult(val phrase: PhraseCandidate?, val home: Boolean?, val lock: Boolean?) {
  val anyApplied get() = home == true || lock == true
  /** Some phones (Xiaomi, some Samsung themes) ignore FLAG_LOCK (SPEC 14). */
  val lockFailed get() = lock == false
}

/** Renders and sets the phrase wallpaper (SPEC 7.2). */
class WallpaperController(
  private val context: Context,
  private val screens: ScreenPhraseRepository,
  private val prefs: ScreenPrefsRepository,
  private val renderer: WallpaperRenderer = WallpaperRenderer(context),
) {
  private val photoFile get() = File(context.filesDir, PHOTO_FILE)

  /** Full screen size in portrait, in pixels. Works from a background worker (no Activity). */
  fun screenSize(): Pair<Int, Int> {
    val display = context.getSystemService(DisplayManager::class.java)?.getDisplay(Display.DEFAULT_DISPLAY)
    val mode = display?.mode
    val w = mode?.physicalWidth ?: context.resources.displayMetrics.widthPixels
    val h = mode?.physicalHeight ?: context.resources.displayMetrics.heightPixels
    return min(w, h) to max(w, h)
  }

  /** A smaller copy of what "Aplicar ahora" would set, for the preview screen. */
  suspend fun preview(phrase: PhraseCandidate, settings: WallpaperSettings, maxWidth: Int = 540): Bitmap =
    withContext(Dispatchers.Default) {
      val (w, h) = screenSize()
      val scale = min(1f, maxWidth.toFloat() / w)
      // Smaller image, same proportions: band, margins and line breaks match the real one.
      renderer.render(phrase.text, (w * scale).toInt(), (h * scale).toInt(), background(settings), textScale = scale)
    }

  /** Sets [phrase] (or the current wallpaper phrase) as the wallpaper now. */
  suspend fun applyNow(phrase: PhraseCandidate? = null): ApplyResult = withContext(Dispatchers.Default) {
    val p = phrase ?: screens.wallpaperPhrase() ?: return@withContext ApplyResult(null, null, null)
    val settings = prefs.wallpaper.first()
    val (w, h) = screenSize()
    val bitmap = renderer.render(p.text, w, h, background(settings))
    val manager = WallpaperManager.getInstance(context)
    // One call per flag, so a phone that ignores the lock screen can be reported.
    val home = if (settings.target != WallpaperTarget.LOCK) set(manager, bitmap, WallpaperManager.FLAG_SYSTEM) else null
    val lock = if (settings.target != WallpaperTarget.HOME) set(manager, bitmap, WallpaperManager.FLAG_LOCK) else null
    bitmap.recycle()
    ApplyResult(p, home, lock)
  }

  /** Rotation step: next phrase, then apply. */
  suspend fun rotate(): ApplyResult = applyNow(screens.wallpaperNext())

  private fun set(manager: WallpaperManager, bitmap: Bitmap, which: Int): Boolean =
    try {
      manager.setBitmap(bitmap, null, true, which) != 0
    } catch (_: IOException) {
      false
    } catch (_: SecurityException) {
      false
    }

  private fun background(settings: WallpaperSettings): WallpaperRenderer.Background {
    if (settings.usePhoto) {
      BitmapFactory.decodeFile(photoFile.path)?.let { return WallpaperRenderer.Background.Photo(it) }
    }
    return WallpaperRenderer.Background.Gradient(settings.gradient)
  }

  /**
   * Copies the photo chosen with the Photo Picker into app storage (scaled down), so the
   * rotation worker can use it later without any storage permission.
   */
  suspend fun importPhoto(uri: Uri): Boolean = withContext(Dispatchers.IO) {
    val resolver = context.contentResolver
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) } ?: return@withContext false
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return@withContext false
    var sample = 1
    while (max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= MAX_PHOTO_SIDE) sample *= 2
    val decoded = resolver.openInputStream(uri)?.use {
      BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample })
    } ?: return@withContext false
    val factor = min(1f, MAX_PHOTO_SIDE.toFloat() / max(decoded.width, decoded.height))
    val scaled = if (factor < 1f) decoded.scale((decoded.width * factor).toInt(), (decoded.height * factor).toInt()) else decoded
    photoFile.outputStream().use { scaled.compress(Bitmap.CompressFormat.JPEG, 90, it) }
    true
  }

  fun hasPhoto(): Boolean = photoFile.exists()

  companion object {
    /** In app storage; "Borrar todos mis datos" deletes it too. */
    const val PHOTO_FILE = "wallpaper_photo.jpg"
    private const val MAX_PHOTO_SIDE = 2400
  }
}
