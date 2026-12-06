package com.ancylostoma.raiz.wallpaper

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import android.util.TypedValue
import androidx.core.content.res.ResourcesCompat
import androidx.core.graphics.createBitmap
import com.ancylostoma.raiz.R
import kotlin.math.max

/**
 * Draws a phrase as a full-screen image (SPEC 7.2). Android cannot put text over the
 * current wallpaper, so the whole image is generated.
 *
 * - Background: one of [GRADIENTS] or a photo with a dark veil.
 * - Text centred in the safe band, 35 %–75 % of the height (clear of the lock screen
 *   clock and the dock), with 10 % side margins.
 * - Font size from 34 sp down to 22 sp until the text fits in at most 5 lines.
 */
class WallpaperRenderer(private val context: Context) {

  sealed interface Background {
    data class Gradient(val index: Int) : Background
    data class Photo(val bitmap: Bitmap) : Background
  }

  /** Where the text ended up; tests use it to check the safe band. [truncated]: ended with "…". */
  data class TextBox(val bounds: Rect, val textSizePx: Float, val lines: Int, val truncated: Boolean)

  private val typeface: Typeface by lazy {
    ResourcesCompat.getFont(context, R.font.lora_medium) ?: Typeface.SERIF
  }

  /**
   * [textScale]: the image's size relative to the real screen. A preview drawn at half size
   * uses 0.5, so it wraps the text exactly like the real wallpaper.
   */
  fun render(text: String, width: Int, height: Int, background: Background, textScale: Float = 1f): Bitmap =
    renderWithBox(text, width, height, background, textScale).first

  fun renderWithBox(
    text: String,
    width: Int,
    height: Int,
    background: Background,
    textScale: Float = 1f,
  ): Pair<Bitmap, TextBox> {
    val bitmap = createBitmap(width, height)
    val canvas = Canvas(bitmap)
    drawBackground(canvas, width, height, background)
    val box = drawText(canvas, text, width, height, textScale)
    return bitmap to box
  }

  private fun drawBackground(canvas: Canvas, w: Int, h: Int, background: Background) {
    when (background) {
      is Background.Gradient -> {
        val (top, bottom) = GRADIENTS[Math.floorMod(background.index, GRADIENTS.size)]
        val paint = Paint().apply {
          shader = LinearGradient(0f, 0f, w * 0.35f, h.toFloat(), top, bottom, Shader.TileMode.CLAMP)
        }
        canvas.drawRect(0f, 0f, w.toFloat(), h.toFloat(), paint)
      }
      is Background.Photo -> {
        // Centre-crop the photo to the screen, then darken it so white text keeps 4.5:1.
        val photo = background.bitmap
        val scale = max(w.toFloat() / photo.width, h.toFloat() / photo.height)
        val dw = photo.width * scale
        val dh = photo.height * scale
        val dst = RectF((w - dw) / 2f, (h - dh) / 2f, (w + dw) / 2f, (h + dh) / 2f)
        canvas.drawBitmap(photo, null, dst, Paint(Paint.FILTER_BITMAP_FLAG))
        canvas.drawColor(Color.argb(PHOTO_VEIL_ALPHA, 0, 0, 0))
      }
    }
  }

  private fun drawText(canvas: Canvas, text: String, w: Int, h: Int, scale: Float): TextBox {
    val left = (w * SIDE_MARGIN).toInt()
    val textWidth = w - 2 * left
    val bandTop = (h * BAND_TOP).toInt()
    val bandBottom = (h * BAND_BOTTOM).toInt()
    val bandHeight = bandBottom - bandTop

    val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.WHITE
      typeface = this@WallpaperRenderer.typeface
      setShadowLayer(sp(2f) * scale, 0f, sp(1f) * scale, Color.argb(90, 0, 0, 0))
    }

    var layout: StaticLayout? = null
    var size = MAX_SP
    while (size >= MIN_SP) {
      paint.textSize = sp(size.toFloat()) * scale
      val candidate = layoutFor(text, paint, textWidth)
      layout = candidate
      if (candidate.lineCount <= MAX_LINES && candidate.height <= bandHeight) break
      size--
    }
    // Still too long at the smallest size: keep 5 lines and end with "…".
    val truncated = layout == null || layout.lineCount > MAX_LINES || layout.height > bandHeight
    if (truncated) {
      paint.textSize = sp(MIN_SP.toFloat()) * scale
      layout = layoutFor(text, paint, textWidth, maxLines = MAX_LINES)
    }

    val top = bandTop + (bandHeight - layout.height) / 2
    canvas.save()
    canvas.translate(left.toFloat(), top.toFloat())
    layout.draw(canvas)
    canvas.restore()
    return TextBox(Rect(left, top, left + textWidth, top + layout.height), paint.textSize, layout.lineCount, truncated)
  }

  private fun layoutFor(text: String, paint: TextPaint, width: Int, maxLines: Int = Int.MAX_VALUE): StaticLayout =
    StaticLayout.Builder.obtain(text, 0, text.length, paint, width)
      .setAlignment(Layout.Alignment.ALIGN_CENTER)
      .setLineSpacing(0f, 1.18f)
      .setIncludePad(false)
      .setMaxLines(maxLines)
      .setEllipsize(if (maxLines == Int.MAX_VALUE) null else TextUtils.TruncateAt.END)
      .build()

  private fun sp(value: Float): Float =
    TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, value, context.resources.displayMetrics)

  companion object {
    const val BAND_TOP = 0.35f
    const val BAND_BOTTOM = 0.75f
    const val SIDE_MARGIN = 0.10f
    const val MAX_SP = 34
    const val MIN_SP = 22
    const val MAX_LINES = 5

    /** Black at 56 %: even over a white photo, white text stays above 4.5:1. */
    const val PHOTO_VEIL_ALPHA = 143

    /**
     * Eight soft gradients (top, bottom). All are dark enough that white text is at least
     * 4.5:1 at every point (checked in WallpaperRendererTest).
     */
    val GRADIENTS: List<Pair<Int, Int>> = listOf(
      0xFF2F5D4E.toInt() to 0xFF1C3A30.toInt(), // forest
      0xFF35506B.toInt() to 0xFF1E3044.toInt(), // dusk blue
      0xFF6B4A2F.toInt() to 0xFF3E2A1A.toInt(), // earth
      0xFF4B3F63.toInt() to 0xFF2A2338.toInt(), // plum
      0xFF2E4F5B.toInt() to 0xFF18303A.toInt(), // deep teal
      0xFF5A4A3A.toInt() to 0xFF2E2620.toInt(), // walnut
      0xFF3B4A3F.toInt() to 0xFF1F2822.toInt(), // moss
      0xFF2B2F38.toInt() to 0xFF15171C.toInt(), // night
    )
  }
}
