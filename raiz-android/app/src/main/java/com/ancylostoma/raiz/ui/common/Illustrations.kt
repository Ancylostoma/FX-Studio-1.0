package com.ancylostoma.raiz.ui.common

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathOperation
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.ancylostoma.raiz.ui.today.Greeting

// The app's own flat illustrations, drawn in code: no photos (rights, weight, and they
// look generic), the same warm palette in light and dark mode, sharp at any size.
// Everything is laid out on a 100 × 100 grid scaled to the canvas.

private object Ink {
  val skin = Color(0xFFF2C9A5)
  val skinShade = Color(0xFFE3B08A)
  val cheek = Color(0xFFEFA08A)
  val hair = Color(0xFF6B4A2E)
  val eye = Color(0xFF3B2A1C)
  val green = Color(0xFF2F5D4E)
  val greenLight = Color(0xFF467C67)
  val leaf = Color(0xFF7FB49A)
  val ochre = Color(0xFFC9A26B)
  val ochreDark = Color(0xFF8A6A3F)
  val blue = Color(0xFF6F8FA8)
  val blueDark = Color(0xFF4A6378)
  val sun = Color(0xFFF2C14E)
  val sunGlow = Color(0x33F2C14E)
  val moon = Color(0xFFF4E3B5)
  val cloud = Color(0xFFFFFBF4)
  val paper = Color(0xFFFFF7EA)
  val paperLine = Color(0xFFE6D8C0)
  val star = Color(0xFFF4E3B5)
}

/** Scales the 100-unit grid to the canvas. */
private class Grid(private val scope: DrawScope) {
  val u = scope.size.minDimension / 100f
  fun o(x: Float, y: Float) = Offset(x * u, y * u)
  fun s(w: Float, h: Float) = Size(w * u, h * u)
  fun r(v: Float) = v * u
}

@Composable
private fun Art(size: Dp, modifier: Modifier, draw: DrawScope.(Grid) -> Unit) {
  Canvas(modifier.size(size)) { draw(Grid(this)) }
}

/** A baby's face: round head, a curl of hair, closed happy eyes and pink cheeks. */
private fun DrawScope.babyFace(g: Grid, cx: Float, cy: Float, r: Float) {
  // Ears, then the head over them.
  drawCircle(Ink.skinShade, g.r(r * 0.22f), g.o(cx - r * 0.95f, cy + r * 0.05f))
  drawCircle(Ink.skinShade, g.r(r * 0.22f), g.o(cx + r * 0.95f, cy + r * 0.05f))
  drawCircle(Ink.skin, g.r(r), g.o(cx, cy))
  // The curl on top.
  val curl = Path().apply {
    moveTo(g.r(cx - r * 0.12f), g.r(cy - r * 0.92f))
    cubicTo(g.r(cx - r * 0.2f), g.r(cy - r * 1.35f), g.r(cx + r * 0.35f), g.r(cy - r * 1.35f), g.r(cx + r * 0.25f), g.r(cy - r * 1.02f))
    cubicTo(g.r(cx + r * 0.18f), g.r(cy - r * 0.86f), g.r(cx + r * 0.02f), g.r(cy - r * 0.95f), g.r(cx + r * 0.06f), g.r(cy - r * 1.06f))
  }
  drawPath(curl, Ink.hair, style = Stroke(width = g.r(r * 0.11f), cap = StrokeCap.Round))
  // Closed, smiling eyes.
  val eyeStroke = Stroke(width = g.r(r * 0.075f), cap = StrokeCap.Round)
  listOf(-1f, 1f).forEach { side ->
    drawArc(
      Ink.eye, startAngle = 200f, sweepAngle = 140f, useCenter = false,
      topLeft = g.o(cx + side * r * 0.36f - r * 0.15f, cy - r * 0.12f), size = g.s(r * 0.3f, r * 0.24f), style = eyeStroke,
    )
  }
  drawCircle(Ink.cheek.copy(alpha = 0.7f), g.r(r * 0.15f), g.o(cx - r * 0.55f, cy + r * 0.25f))
  drawCircle(Ink.cheek.copy(alpha = 0.7f), g.r(r * 0.15f), g.o(cx + r * 0.55f, cy + r * 0.25f))
  // Smile.
  drawArc(
    Ink.eye, startAngle = 20f, sweepAngle = 140f, useCenter = false,
    topLeft = g.o(cx - r * 0.2f, cy + r * 0.12f), size = g.s(r * 0.4f, r * 0.3f), style = eyeStroke,
  )
}

private fun DrawScope.book(g: Grid, x: Float, y: Float, w: Float, h: Float, cover: Color, spine: Color) {
  drawRoundRect(cover, g.o(x, y), g.s(w, h), CornerRadius(g.r(2.5f)))
  drawRoundRect(Ink.paper, g.o(x + w * 0.06f, y + h * 0.18f), g.s(w * 0.9f, h * 0.64f), CornerRadius(g.r(1.5f)))
  drawRoundRect(spine, g.o(x, y), g.s(w * 0.12f, h), CornerRadius(g.r(2.5f)))
  drawLine(Ink.paperLine, g.o(x + w * 0.2f, y + h * 0.5f), g.o(x + w * 0.9f, y + h * 0.5f), strokeWidth = g.r(0.8f))
}

private fun DrawScope.sprout(g: Grid, x: Float, y: Float, scale: Float) {
  val stem = Stroke(width = g.r(2.2f * scale), cap = StrokeCap.Round)
  drawLine(Ink.green, g.o(x, y), g.o(x, y - 16f * scale), strokeWidth = stem.width, cap = StrokeCap.Round)
  val left = Path().apply {
    moveTo(g.r(x), g.r(y - 12f * scale))
    quadraticTo(g.r(x - 13f * scale), g.r(y - 22f * scale), g.r(x - 12f * scale), g.r(y - 9f * scale))
    quadraticTo(g.r(x - 4f * scale), g.r(y - 7f * scale), g.r(x), g.r(y - 12f * scale))
  }
  val right = Path().apply {
    moveTo(g.r(x), g.r(y - 15f * scale))
    quadraticTo(g.r(x + 14f * scale), g.r(y - 27f * scale), g.r(x + 13f * scale), g.r(y - 12f * scale))
    quadraticTo(g.r(x + 4f * scale), g.r(y - 9f * scale), g.r(x), g.r(y - 15f * scale))
  }
  drawPath(left, Ink.leaf)
  drawPath(right, Ink.greenLight)
}

private fun DrawScope.sun(g: Grid, cx: Float, cy: Float, r: Float, rays: Boolean = true) {
  drawCircle(Ink.sunGlow, g.r(r * 1.55f), g.o(cx, cy))
  if (rays) {
    for (i in 0 until 8) {
      rotate(i * 45f, pivot = g.o(cx, cy)) {
        drawLine(Ink.sun, g.o(cx, cy - r * 1.28f), g.o(cx, cy - r * 1.6f), strokeWidth = g.r(r * 0.16f), cap = StrokeCap.Round)
      }
    }
  }
  drawCircle(Ink.sun, g.r(r), g.o(cx, cy))
}

private fun DrawScope.cloud(g: Grid, x: Float, y: Float, w: Float) {
  val h = w * 0.42f
  drawRoundRect(Ink.cloud, g.o(x, y + h * 0.45f), g.s(w, h * 0.55f), CornerRadius(g.r(h * 0.3f)))
  drawCircle(Ink.cloud, g.r(h * 0.42f), g.o(x + w * 0.35f, y + h * 0.5f))
  drawCircle(Ink.cloud, g.r(h * 0.32f), g.o(x + w * 0.62f, y + h * 0.6f))
}

private fun DrawScope.moon(g: Grid, cx: Float, cy: Float, r: Float) {
  val full = Path().apply { addOval(Rect(g.o(cx - r, cy - r), g.s(r * 2, r * 2))) }
  val bite = Path().apply { addOval(Rect(g.o(cx - r * 0.45f, cy - r * 1.25f), g.s(r * 2, r * 2))) }
  drawPath(Path.combine(PathOperation.Difference, full, bite), Ink.moon)
}

private fun DrawScope.star(g: Grid, cx: Float, cy: Float, r: Float) {
  val p = Path().apply {
    moveTo(g.r(cx), g.r(cy - r))
    quadraticTo(g.r(cx), g.r(cy), g.r(cx + r), g.r(cy))
    quadraticTo(g.r(cx), g.r(cy), g.r(cx), g.r(cy + r))
    quadraticTo(g.r(cx), g.r(cy), g.r(cx - r), g.r(cy))
    quadraticTo(g.r(cx), g.r(cy), g.r(cx), g.r(cy - r))
  }
  drawPath(p, Ink.star)
}

/** The child's avatar on Today: a baby face in a warm circle. */
@Composable
fun BabyAvatar(modifier: Modifier = Modifier, size: Dp = 64.dp, background: Color = MaterialTheme.colorScheme.secondaryContainer) =
  Art(size, modifier) { g ->
    drawCircle(background, g.r(50f), g.o(50f, 50f))
    babyFace(g, 50f, 56f, 28f)
  }

/** Header art for the time of day: sun in the morning, sun and cloud after noon, moon at night. */
@Composable
fun TimeOfDayArt(greeting: Greeting, modifier: Modifier = Modifier, size: Dp = 56.dp) = Art(size, modifier) { g ->
  when (greeting) {
    Greeting.MORNING -> sun(g, 50f, 50f, 22f)
    Greeting.AFTERNOON -> {
      sun(g, 58f, 40f, 20f)
      cloud(g, 12f, 48f, 62f)
    }
    Greeting.NIGHT -> {
      moon(g, 52f, 52f, 26f)
      star(g, 18f, 26f, 7f)
      star(g, 84f, 20f, 5f)
      star(g, 80f, 78f, 4f)
    }
  }
}

/** First screen: a baby reading a big open book, with a sprout and the sun behind. */
@Composable
fun WelcomeArt(
  modifier: Modifier = Modifier,
  size: Dp = 180.dp,
  background: Color = MaterialTheme.colorScheme.secondaryContainer,
) = Art(size, modifier) { g ->
  drawCircle(background, g.r(48f), g.o(50f, 50f))
  sun(g, 76f, 22f, 8f, rays = false)
  sprout(g, 16f, 86f, 1.1f)
  babyFace(g, 50f, 44f, 20f)
  // Hands holding the book's top corners.
  drawCircle(Ink.skin, g.r(5f), g.o(30f, 63f))
  drawCircle(Ink.skin, g.r(5f), g.o(70f, 63f))
  // The open book: two pages and a spine.
  val leftPage = Path().apply {
    moveTo(g.r(50f), g.r(66f)); lineTo(g.r(24f), g.r(62f)); lineTo(g.r(22f), g.r(86f)); lineTo(g.r(50f), g.r(90f)); close()
  }
  val rightPage = Path().apply {
    moveTo(g.r(50f), g.r(66f)); lineTo(g.r(76f), g.r(62f)); lineTo(g.r(78f), g.r(86f)); lineTo(g.r(50f), g.r(90f)); close()
  }
  drawPath(leftPage, Ink.paper)
  drawPath(rightPage, Ink.paper)
  drawLine(Ink.green, g.o(50f, 66f), g.o(50f, 90f), strokeWidth = g.r(2.4f), cap = StrokeCap.Round)
  listOf(71f, 76f, 81f).forEach { y ->
    drawLine(Ink.paperLine, g.o(28f, y - 2f), g.o(45f, y), strokeWidth = g.r(1.2f), cap = StrokeCap.Round)
    drawLine(Ink.paperLine, g.o(55f, y), g.o(72f, y - 2f), strokeWidth = g.r(1.2f), cap = StrokeCap.Round)
  }
  // Cover edge under the pages.
  drawLine(Ink.ochre, g.o(22f, 87f), g.o(50f, 91f), strokeWidth = g.r(2.2f), cap = StrokeCap.Round)
  drawLine(Ink.ochre, g.o(50f, 91f), g.o(78f, 87f), strokeWidth = g.r(2.2f), cap = StrokeCap.Round)
}

/** For empty lists: a small stack of books with a sprout growing on top. */
@Composable
fun BooksArt(modifier: Modifier = Modifier, size: Dp = 96.dp) = Art(size, modifier) { g ->
  book(g, 18f, 70f, 64f, 16f, Ink.green, Ink.greenLight)
  book(g, 24f, 54f, 54f, 16f, Ink.ochre, Ink.ochreDark)
  book(g, 14f, 38f, 60f, 16f, Ink.blue, Ink.blueDark)
  sprout(g, 58f, 38f, 0.9f)
}

/** The special play card: three toy blocks. */
@Composable
fun BlocksArt(modifier: Modifier = Modifier, size: Dp = 56.dp) = Art(size, modifier) { g ->
  fun block(x: Float, y: Float, s: Float, color: Color, dot: Color) {
    drawRoundRect(color, g.o(x, y), g.s(s, s), CornerRadius(g.r(5f)))
    drawCircle(dot, g.r(s * 0.17f), g.o(x + s / 2, y + s / 2))
  }
  block(12f, 56f, 36f, Ink.green, Ink.leaf)
  block(52f, 56f, 36f, Ink.ochre, Ink.paper)
  rotate(-8f, pivot = g.o(50f, 36f)) { block(32f, 18f, 36f, Ink.blue, Ink.paper) }
}

/** "Ida y vuelta": a big speech bubble and a small one answering it. */
@Composable
fun TalkArt(modifier: Modifier = Modifier, size: Dp = 56.dp) = Art(size, modifier) { g ->
  fun bubble(x: Float, y: Float, w: Float, h: Float, color: Color, tailLeft: Boolean) {
    drawRoundRect(color, g.o(x, y), g.s(w, h), CornerRadius(g.r(h * 0.42f)))
    val tail = Path().apply {
      val base = y + h - 1f
      if (tailLeft) {
        moveTo(g.r(x + w * 0.16f), g.r(base)); lineTo(g.r(x + w * 0.06f), g.r(base + 11f)); lineTo(g.r(x + w * 0.40f), g.r(base))
      } else {
        moveTo(g.r(x + w * 0.84f), g.r(base)); lineTo(g.r(x + w * 0.94f), g.r(base + 11f)); lineTo(g.r(x + w * 0.60f), g.r(base))
      }
      close()
    }
    drawPath(tail, color)
    for (i in -1..1) drawCircle(Ink.paper, g.r(h * 0.09f), g.o(x + w / 2 + i * w * 0.2f, y + h / 2))
  }
  bubble(6f, 10f, 60f, 36f, Ink.green, tailLeft = true)
  bubble(44f, 52f, 48f, 28f, Ink.ochre, tailLeft = false)
}
