package com.ancylostoma.raiz.wallpaper

import android.app.WallpaperColors
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.service.wallpaper.WallpaperService
import android.view.Choreographer
import android.view.SurfaceHolder
import androidx.annotation.RequiresApi
import com.ancylostoma.raiz.RaizApplication
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.Duration
import java.time.LocalDateTime

/**
 * Animated phrase wallpaper (SPEC 7.3): the phrase over a gradient that follows the part of
 * the day, fading into the next phrase when the part changes.
 *
 * Nothing runs while the wallpaper is hidden. Each change draws one image; the fade lasts
 * [LiveFrames.FADE_MS] and then the wallpaper is a still picture again.
 */
class PhraseWallpaperService : WallpaperService() {

  override fun onCreateEngine(): Engine = PhraseEngine()

  private inner class PhraseEngine : Engine() {
    private val container get() = (application as RaizApplication).container
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val handler = Handler(Looper.getMainLooper())
    private val frames by lazy { LiveFrames(WallpaperRenderer(this@PhraseWallpaperService)) }
    private val paint = Paint(Paint.FILTER_BITMAP_FLAG)

    private var width = 0
    private var height = 0
    private var visible = false
    private var load: Job? = null

    /** What is on screen, and what it is fading into. */
    private var shown: Shown? = null
    private var fadeFrom: Bitmap? = null
    private var fadeStart = 0L

    private val nextPart = Runnable { refresh(animate = true) }
    private val fadeStep = Choreographer.FrameCallback { step() }

    override fun onCreate(surfaceHolder: SurfaceHolder) {
      super.onCreate(surfaceHolder)
      setTouchEventsEnabled(false)
      if (!isPreview) scope.launch { container.liveWallpaper.onSet() }
    }

    override fun onSurfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
      super.onSurfaceChanged(holder, format, width, height)
      this.width = width
      this.height = height
      refresh(animate = false)
    }

    override fun onVisibilityChanged(visible: Boolean) {
      this.visible = visible
      if (visible) {
        refresh(animate = shown != null)
      } else {
        // Hidden: no timer and no fade. The change waits until it is seen again.
        handler.removeCallbacks(nextPart)
        finishFade()
      }
    }

    override fun onSurfaceRedrawNeeded(holder: SurfaceHolder) {
      super.onSurfaceRedrawNeeded(holder)
      draw()
    }

    override fun onSurfaceDestroyed(holder: SurfaceHolder) {
      visible = false
      handler.removeCallbacks(nextPart)
      finishFade()
      super.onSurfaceDestroyed(holder)
    }

    override fun onDestroy() {
      scope.cancel()
      handler.removeCallbacks(nextPart)
      Choreographer.getInstance().removeFrameCallback(fadeStep)
      fadeFrom?.recycle()
      shown?.bitmap?.recycle()
      fadeFrom = null
      shown = null
      super.onDestroy()
    }

    /**
     * The system's colors stay those of the app: if they followed each background, Android
     * 12+ would repaint the phone's theme four times a day and restart open apps (SPEC 14).
     */
    @RequiresApi(Build.VERSION_CODES.O_MR1)
    override fun onComputeColors(): WallpaperColors =
      WallpaperColors(Color.valueOf(PRIMARY), Color.valueOf(SECONDARY), Color.valueOf(TERTIARY))

    /** Loads the frame for now; draws it at once or fades into it. */
    private fun refresh(animate: Boolean) {
      if (width <= 0 || height <= 0) return
      load?.cancel()
      load = scope.launch {
        val frame = runCatching { container.liveWallpaper.current(advance = !isPreview) }.getOrNull()
        if (frame != null) {
          val current = shown
          if (current == null || current.frame != frame || current.width != width || current.height != height) {
            val w = width
            val h = height
            val bitmap = withContext(Dispatchers.Default) { frames.render(frame, w, h) }
            show(Shown(frame, bitmap, w, h), animate && current != null && visible)
          } else {
            draw()
          }
        }
        scheduleNext()
      }
    }

    private fun show(next: Shown, fade: Boolean) {
      finishFade()
      val previous = shown
      shown = next
      if (fade && previous != null) {
        fadeFrom = previous.bitmap
        fadeStart = SystemClock.uptimeMillis()
        Choreographer.getInstance().postFrameCallback(fadeStep)
      } else {
        previous?.bitmap?.recycle()
        draw()
      }
    }

    private fun step() {
      if (fadeFrom == null) return
      val done = SystemClock.uptimeMillis() - fadeStart >= LiveFrames.FADE_MS
      if (done) finishFade() else {
        draw()
        Choreographer.getInstance().postFrameCallback(fadeStep)
      }
    }

    /** Ends a fade at once: the new frame stays, the old one is freed. */
    private fun finishFade() {
      Choreographer.getInstance().removeFrameCallback(fadeStep)
      val old = fadeFrom ?: return
      fadeFrom = null
      draw()
      old.recycle()
    }

    private fun draw() {
      val target = shown ?: return
      val holder = surfaceHolder
      val canvas: Canvas = runCatching { holder.lockHardwareCanvas() }.getOrNull()
        ?: runCatching { holder.lockCanvas() }.getOrNull()
        ?: return
      try {
        val progress = fadeFrom?.let { (SystemClock.uptimeMillis() - fadeStart).toFloat() / LiveFrames.FADE_MS } ?: 1f
        frames.blend(canvas, fadeFrom, target.bitmap, progress, paint)
      } finally {
        runCatching { holder.unlockCanvasAndPost(canvas) }
      }
    }

    /** While visible, wakes up when the next part of the day starts. */
    private fun scheduleNext() {
      handler.removeCallbacks(nextPart)
      if (!visible || isPreview) return
      val now = LocalDateTime.now(container.clock)
      val wait = Duration.between(now, container.liveWallpaper.nextChange()).toMillis().coerceAtLeast(1_000L)
      handler.postDelayed(nextPart, wait)
    }
  }

  private data class Shown(val frame: LiveFrame, val bitmap: Bitmap, val width: Int, val height: Int)

  companion object {
    // The app's palette: forest green, earth and deep green.
    private const val PRIMARY = 0xFF2F5D4E.toInt()
    private const val SECONDARY = 0xFF6B4A2F.toInt()
    private const val TERTIARY = 0xFF1C3A30.toInt()
  }
}
