package com.ancylostoma.raiz.ui

import android.graphics.Bitmap
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.unit.dp
import com.ancylostoma.raiz.ui.common.BabyAvatar
import com.ancylostoma.raiz.ui.common.BlocksArt
import com.ancylostoma.raiz.ui.common.BooksArt
import com.ancylostoma.raiz.ui.common.TimeOfDayArt
import com.ancylostoma.raiz.ui.common.WelcomeArt
import com.ancylostoma.raiz.ui.today.Greeting
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** Draws every illustration on the light and the dark background, to build/screenshots/. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "es-w600dp-h500dp-xxhdpi")
class IllustrationsTest {
  @get:Rule val compose = createComposeRule()

  @Test fun allIllustrations() {
    compose.setContent {
      Column {
        listOf(Color(0xFFF6F2EA) to Color(0xFFF3E4CB), Color(0xFF151513) to Color(0xFF5A4626)).forEach { (bg, soft) ->
          Row(
            Modifier.background(bg).padding(12.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
          ) {
            WelcomeArt(size = 140.dp, background = soft)
            BabyAvatar(size = 64.dp, background = soft)
            Greeting.entries.forEach { TimeOfDayArt(it, size = 56.dp) }
            BooksArt(size = 80.dp)
            BlocksArt(size = 56.dp)
          }
        }
      }
    }
    val bitmap = compose.onRoot().captureToImage().asAndroidBitmap()
    val dir = File("build/screenshots").apply { mkdirs() }
    File(dir, "illustrations.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
  }
}
