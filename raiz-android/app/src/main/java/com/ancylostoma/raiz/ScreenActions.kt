package com.ancylostoma.raiz

import android.content.Context
import androidx.glance.appwidget.GlanceAppWidgetManager
import com.ancylostoma.raiz.data.ScreenPhraseRepository
import com.ancylostoma.raiz.ui.phrases.PhraseScreenActions
import com.ancylostoma.raiz.wallpaper.ApplyResult
import com.ancylostoma.raiz.wallpaper.WallpaperController
import com.ancylostoma.raiz.widget.PhraseWidget

/** "Usar como fondo ahora" and "Fijar en el widget" from the Frases tab. */
class ScreenActions(
  private val context: Context,
  private val screens: ScreenPhraseRepository,
  private val wallpaper: WallpaperController,
) : PhraseScreenActions {

  /** Sets this phrase once; if rotation is on, the next turn picks a new one as usual. */
  override suspend fun useAsWallpaper(phraseId: String): ApplyResult {
    val phrase = screens.useForWallpaper(phraseId) ?: return ApplyResult(null, null, null)
    return wallpaper.applyNow(phrase)
  }

  override suspend fun pinToWidget(phraseId: String): Boolean {
    screens.pinToWidget(phraseId)
    PhraseWidget.refresh(context)
    return GlanceAppWidgetManager(context).getGlanceIds(PhraseWidget::class.java).isNotEmpty()
  }
}
