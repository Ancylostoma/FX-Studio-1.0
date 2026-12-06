package com.ancylostoma.raiz.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.ancylostoma.raiz.R

// Warm paper background, deep green as the main color and ochre as the accent.
// No dynamic color: the app should look the same calm way on every phone.
// Red never appears for progress or tasks (SPEC 8).

private val LightColors = lightColorScheme(
  primary = Color(0xFF2F5D4E),
  onPrimary = Color(0xFFFFFFFF),
  primaryContainer = Color(0xFFD5EADF),
  onPrimaryContainer = Color(0xFF0E2C22),
  secondary = Color(0xFF8A6A3F),
  onSecondary = Color(0xFFFFFFFF),
  secondaryContainer = Color(0xFFF3E4CB),
  onSecondaryContainer = Color(0xFF2C1E08),
  tertiary = Color(0xFF4A6378),
  onTertiary = Color(0xFFFFFFFF),
  tertiaryContainer = Color(0xFFD8E6F2),
  onTertiaryContainer = Color(0xFF102233),
  background = Color(0xFFF6F2EA),
  onBackground = Color(0xFF1F1D19),
  surface = Color(0xFFF6F2EA),
  onSurface = Color(0xFF1F1D19),
  surfaceVariant = Color(0xFFECE5D8),
  onSurfaceVariant = Color(0xFF5A554B),
  surfaceContainerLowest = Color(0xFFFFFFFF),
  surfaceContainerLow = Color(0xFFFFFCF7),
  surfaceContainer = Color(0xFFF1EBE0),
  surfaceContainerHigh = Color(0xFFEBE4D8),
  surfaceContainerHighest = Color(0xFFE5DDD0),
  outline = Color(0xFF8C857A),
  outlineVariant = Color(0xFFE3DCCF),
)

private val DarkColors = darkColorScheme(
  primary = Color(0xFFA8D3C0),
  onPrimary = Color(0xFF0F372A),
  primaryContainer = Color(0xFF234A3D),
  onPrimaryContainer = Color(0xFFD5EADF),
  secondary = Color(0xFFE2C595),
  onSecondary = Color(0xFF3E2D10),
  secondaryContainer = Color(0xFF5A4626),
  onSecondaryContainer = Color(0xFFF3E4CB),
  tertiary = Color(0xFFB0CBE2),
  onTertiary = Color(0xFF17324A),
  tertiaryContainer = Color(0xFF2F4A61),
  onTertiaryContainer = Color(0xFFD8E6F2),
  background = Color(0xFF151513),
  onBackground = Color(0xFFE8E3DA),
  surface = Color(0xFF151513),
  onSurface = Color(0xFFE8E3DA),
  surfaceVariant = Color(0xFF3B3830),
  onSurfaceVariant = Color(0xFFCBC4B7),
  surfaceContainerLowest = Color(0xFF0F0F0D),
  surfaceContainerLow = Color(0xFF1D1D1A),
  surfaceContainer = Color(0xFF22221F),
  surfaceContainerHigh = Color(0xFF2B2B27),
  surfaceContainerHighest = Color(0xFF363531),
  outline = Color(0xFF969084),
  outlineVariant = Color(0xFF34332E),
)

/** Lora: a calm serif for the phrases and the big titles. */
val Lora = FontFamily(
  Font(R.font.lora_regular, FontWeight.Normal),
  Font(R.font.lora_medium, FontWeight.Medium),
  Font(R.font.lora_semibold, FontWeight.SemiBold),
)

/** Nunito Sans: rounded, very readable sans for everything else. */
val NunitoSans = FontFamily(
  Font(R.font.nunito_sans_regular, FontWeight.Normal),
  Font(R.font.nunito_sans_medium, FontWeight.Medium),
  Font(R.font.nunito_sans_semibold, FontWeight.SemiBold),
  Font(R.font.nunito_sans_bold, FontWeight.Bold),
)

private fun serif(size: Int, line: Int, weight: FontWeight = FontWeight.Medium) =
  TextStyle(fontFamily = Lora, fontWeight = weight, fontSize = size.sp, lineHeight = line.sp)

private fun sans(size: Int, line: Int, weight: FontWeight = FontWeight.Normal, spacing: Double = 0.0) =
  TextStyle(fontFamily = NunitoSans, fontWeight = weight, fontSize = size.sp, lineHeight = line.sp, letterSpacing = spacing.sp)

val RaizTypography = Typography(
  displayLarge = serif(52, 60),
  displayMedium = serif(42, 50),
  displaySmall = serif(34, 42),
  headlineLarge = serif(30, 38),
  headlineMedium = serif(27, 35),
  headlineSmall = serif(23, 31),
  titleLarge = serif(21, 28),
  titleMedium = sans(17, 24, FontWeight.Bold),
  titleSmall = sans(15, 21, FontWeight.Bold),
  bodyLarge = sans(17, 25),
  bodyMedium = sans(15, 22),
  bodySmall = sans(13, 18),
  labelLarge = sans(15, 20, FontWeight.Bold, 0.1),
  labelMedium = sans(13, 18, FontWeight.SemiBold, 0.2),
  labelSmall = sans(12, 16, FontWeight.SemiBold, 0.3),
)

val RaizShapes = Shapes(
  extraSmall = RoundedCornerShape(8.dp),
  small = RoundedCornerShape(12.dp),
  medium = RoundedCornerShape(18.dp),
  large = RoundedCornerShape(24.dp),
  extraLarge = RoundedCornerShape(32.dp),
)

/** Colors outside the Material scheme: the phrase card gradient. */
@Immutable
data class RaizExtraColors(
  val heroStart: Color,
  val heroEnd: Color,
  val onHero: Color,
  val onHeroMuted: Color,
) {
  val heroBrush: Brush get() = Brush.linearGradient(listOf(heroStart, heroEnd))
}

private val LightExtra = RaizExtraColors(
  heroStart = Color(0xFF2F5D4E),
  heroEnd = Color(0xFF467C67),
  onHero = Color(0xFFFFFFFF),
  onHeroMuted = Color(0xFFD9EBE2),
)

private val DarkExtra = RaizExtraColors(
  heroStart = Color(0xFF1F4236),
  heroEnd = Color(0xFF2E5C4C),
  onHero = Color(0xFFF2F5F1),
  onHeroMuted = Color(0xFFC3D9CE),
)

val LocalRaizColors = staticCompositionLocalOf { LightExtra }

object RaizTheme {
  val extra: RaizExtraColors
    @Composable get() = LocalRaizColors.current
}

@Composable
fun RaizTheme(darkTheme: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
  androidx.compose.runtime.CompositionLocalProvider(LocalRaizColors provides if (darkTheme) DarkExtra else LightExtra) {
    MaterialTheme(
      colorScheme = if (darkTheme) DarkColors else LightColors,
      typography = RaizTypography,
      shapes = RaizShapes,
      content = content,
    )
  }
}
