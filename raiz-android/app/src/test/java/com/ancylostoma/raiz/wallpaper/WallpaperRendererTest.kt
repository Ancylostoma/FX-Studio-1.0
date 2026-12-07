package com.ancylostoma.raiz.wallpaper

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.util.TypedValue
import androidx.core.graphics.createBitmap
import androidx.test.core.app.ApplicationProvider
import com.ancylostoma.raiz.TestAssets
import com.ancylostoma.raiz.wallpaper.WallpaperRenderer.Background
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import kotlin.math.pow

/** SPEC 7.2: readable on every background, text inside the safe band, 22–34 sp, at most 5 lines. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "es-w393dp-h852dp-xxhdpi")
class WallpaperRendererTest {

  private val context = ApplicationProvider.getApplicationContext<Context>()
  private val renderer = WallpaperRenderer(context)

  // A common phone: 1080 x 2340 px at about 3x.
  private val w = 1080
  private val h = 2340

  private fun sp(v: Float) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, v, context.resources.displayMetrics)

  private fun luminance(color: Int): Double {
    fun channel(c: Int): Double {
      val s = c / 255.0
      return if (s <= 0.03928) s / 12.92 else ((s + 0.055) / 1.055).pow(2.4)
    }
    return 0.2126 * channel(Color.red(color)) + 0.7152 * channel(Color.green(color)) + 0.0722 * channel(Color.blue(color))
  }

  /** WCAG contrast of white text over [color]. */
  private fun contrastWithWhite(color: Int) = 1.05 / (luminance(color) + 0.05)

  /** The lowest contrast of white over the whole image, sampled on a grid. */
  private fun worstContrast(bitmap: Bitmap): Double {
    var worst = Double.MAX_VALUE
    for (y in 0 until bitmap.height step 30) for (x in 0 until bitmap.width step 30) {
      worst = minOf(worst, contrastWithWhite(bitmap.getPixel(x, y)))
    }
    return worst
  }

  @Test fun everyGradientKeepsWhiteTextReadable() {
    WallpaperRenderer.GRADIENTS.indices.forEach { i ->
      val bitmap = renderer.render("", w, h, Background.Gradient(i))
      val contrast = worstContrast(bitmap)
      assertTrue("gradient $i: contrast $contrast", contrast >= 4.5)
      bitmap.recycle()
    }
  }

  @Test fun veilKeepsTextReadableOverAWhitePhoto() {
    val white = createBitmap(400, 300).apply { eraseColor(Color.WHITE) }
    val bitmap = renderer.render("", w, h, Background.Photo(white))
    val contrast = worstContrast(bitmap)
    assertTrue("white photo: contrast $contrast", contrast >= 4.5)
  }

  @Test fun everyPhraseFitsTheSafeBandWithoutCutting() {
    val texts = TestAssets.phrases.phrases.map { it.text }
    texts.forEach { text ->
      val (bitmap, box) = renderer.renderWithBox(text, w, h, Background.Gradient(0))
      bitmap.recycle()
      checkBox(text, box)
      assertFalse("cut: $text", box.truncated)
    }
  }

  @Test fun longestOwnPhraseStaysInTheBand() {
    val text = "Hoy no tengo que hacerlo perfecto: tengo que estar. Llegar a casa, dejar el teléfono, mirarla a los ojos y escuchar lo que me cuenta, aunque sea poco."
      .take(140)
    val (bitmap, box) = renderer.renderWithBox(text, w, h, Background.Gradient(3))
    bitmap.recycle()
    checkBox(text, box)
    // On a small screen it may end with "…", but never goes past 5 lines.
    val small = renderer.renderWithBox(text, 720, 1600, Background.Gradient(3))
    small.first.recycle()
    assertTrue(small.second.lines <= WallpaperRenderer.MAX_LINES)
  }

  @Test fun halfSizePreviewWrapsLikeTheRealWallpaper() {
    TestAssets.phrases.phrases.filter { it.text.length > 70 }.forEach { p ->
      val (full, fullBox) = renderer.renderWithBox(p.text, w, h, Background.Gradient(1))
      val (half, halfBox) = renderer.renderWithBox(p.text, w / 2, h / 2, Background.Gradient(1), textScale = 0.5f)
      full.recycle()
      half.recycle()
      assertEquals(p.text, fullBox.lines, halfBox.lines)
      assertFalse(p.text, halfBox.truncated)
    }
  }

  /** Saves two samples next to the app screenshots, to look at them. */
  @Test fun savesSamples() {
    val dir = File("build/screenshots").apply { mkdirs() }
    val text = TestAssets.phrases.phrases.first { it.id == "f111" }.text
    listOf(0, 4).forEach { i ->
      val bitmap = renderer.render(text, w / 2, h / 2, Background.Gradient(i), textScale = 0.5f)
      File(dir, "wallpaper_$i.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
  }

  private fun checkBox(text: String, box: WallpaperRenderer.TextBox) {
    val b = box.bounds
    assertTrue("top above the band: $text", b.top >= (h * WallpaperRenderer.BAND_TOP).toInt())
    assertTrue("bottom below the band: $text", b.bottom <= (h * WallpaperRenderer.BAND_BOTTOM).toInt())
    assertTrue("left margin: $text", b.left >= (w * WallpaperRenderer.SIDE_MARGIN).toInt())
    assertTrue("right margin: $text", b.right <= w - (w * WallpaperRenderer.SIDE_MARGIN).toInt())
    assertTrue("lines ${box.lines}: $text", box.lines in 1..WallpaperRenderer.MAX_LINES)
    assertTrue("size ${box.textSizePx}: $text", box.textSizePx in sp(22f) - 0.5f..sp(34f) + 0.5f)
  }
}
