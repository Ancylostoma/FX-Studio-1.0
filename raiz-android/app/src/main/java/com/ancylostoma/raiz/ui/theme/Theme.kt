package com.ancylostoma.raiz.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

// Fixed, calm palette (no dynamic color): red never appears for progress or tasks;
// it is reserved for the 911 button (SPEC 8).

private val LightColors = lightColorScheme(
  primary = Color(0xFF2E5E4E),
  onPrimary = Color(0xFFFFFFFF),
  primaryContainer = Color(0xFFCFE8DC),
  onPrimaryContainer = Color(0xFF0B2A20),
  secondary = Color(0xFF6A5D48),
  onSecondary = Color(0xFFFFFFFF),
  secondaryContainer = Color(0xFFF1E3CC),
  onSecondaryContainer = Color(0xFF241A0B),
  tertiary = Color(0xFF3D5F7A),
  onTertiary = Color(0xFFFFFFFF),
  tertiaryContainer = Color(0xFFD2E4F5),
  onTertiaryContainer = Color(0xFF0C1E2E),
  background = Color(0xFFFBF9F4),
  onBackground = Color(0xFF1B1C19),
  surface = Color(0xFFFBF9F4),
  onSurface = Color(0xFF1B1C19),
  surfaceVariant = Color(0xFFE3E6DF),
  onSurfaceVariant = Color(0xFF434843),
  surfaceContainerLowest = Color(0xFFFFFFFF),
  surfaceContainerLow = Color(0xFFF5F3EE),
  surfaceContainer = Color(0xFFEFEDE8),
  surfaceContainerHigh = Color(0xFFE9E8E3),
  surfaceContainerHighest = Color(0xFFE4E2DD),
  outline = Color(0xFF737871),
  outlineVariant = Color(0xFFC3C8C1),
)

private val DarkColors = darkColorScheme(
  primary = Color(0xFFA6D1BF),
  onPrimary = Color(0xFF0F372A),
  primaryContainer = Color(0xFF1F4A3C),
  onPrimaryContainer = Color(0xFFCFE8DC),
  secondary = Color(0xFFD7C6AB),
  onSecondary = Color(0xFF3A2F1E),
  secondaryContainer = Color(0xFF4F4532),
  onSecondaryContainer = Color(0xFFF1E3CC),
  tertiary = Color(0xFFA9C9E6),
  onTertiary = Color(0xFF0F3249),
  tertiaryContainer = Color(0xFF254861),
  onTertiaryContainer = Color(0xFFD2E4F5),
  background = Color(0xFF121412),
  onBackground = Color(0xFFE3E3DE),
  surface = Color(0xFF121412),
  onSurface = Color(0xFFE3E3DE),
  surfaceVariant = Color(0xFF424842),
  onSurfaceVariant = Color(0xFFC2C8C0),
  surfaceContainerLowest = Color(0xFF0D0F0D),
  surfaceContainerLow = Color(0xFF1A1C1A),
  surfaceContainer = Color(0xFF1E201E),
  surfaceContainerHigh = Color(0xFF282A28),
  surfaceContainerHighest = Color(0xFF333532),
  outline = Color(0xFF8C928B),
  outlineVariant = Color(0xFF424842),
)

/** Colors of the Momento difícil screen: soft dark in both themes, nothing flashing. */
object SosColors {
  val background = Color(0xFF1C2326)
  val card = Color(0xFF273034)
  val button = Color(0xFF33414A)
  val text = Color(0xFFE8ECEC)
  val textMuted = Color(0xFFB8C2C4)
  /** Only for 911. White on this red is about 5.6:1. */
  val emergency = Color(0xFFC62828)
  val onEmergency = Color(0xFFFFFFFF)
}

@Composable
fun RaizTheme(darkTheme: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
  MaterialTheme(
    colorScheme = if (darkTheme) DarkColors else LightColors,
    content = content,
  )
}
