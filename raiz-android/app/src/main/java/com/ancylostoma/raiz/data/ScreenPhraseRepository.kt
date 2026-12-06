package com.ancylostoma.raiz.data

import com.ancylostoma.raiz.data.prefs.ScreenPrefsRepository
import com.ancylostoma.raiz.domain.PhraseCandidate
import com.ancylostoma.raiz.domain.PhraseTarget
import kotlinx.coroutines.flow.first

/** Which phrase the widget and the wallpaper show, and how it changes. */
class ScreenPhraseRepository(
  private val phrases: PhraseRepository,
  private val screen: ScreenPrefsRepository,
) {
  /** The widget phrase; picks one the first time or if the stored one no longer exists. */
  suspend fun widgetPhrase(): PhraseCandidate? {
    val state = screen.widget.first()
    state.phraseId?.let { id -> phrases.findById(id)?.let { return it } }
    return widgetOther()
  }

  /** "Otra" on the widget: a different phrase, and the widget is no longer pinned. */
  suspend fun widgetOther(): PhraseCandidate? {
    val current = screen.widget.first().phraseId
    val next = phrases.pickFor(PhraseTarget.WIDGET, exclude = setOfNotNull(current)) ?: return null
    screen.setWidgetPhrase(next.id, pinned = false)
    return next
  }

  /** The 6-hour refresh: changes the phrase unless the user pinned one. */
  suspend fun widgetRotate(): PhraseCandidate? =
    if (screen.widget.first().pinned) widgetPhrase() else widgetOther()

  /** "Fijar en el widget". */
  suspend fun pinToWidget(phraseId: String) = screen.setWidgetPhrase(phraseId, pinned = true)

  /** The phrase the wallpaper preview shows and "Aplicar ahora" uses. */
  suspend fun wallpaperPhrase(): PhraseCandidate? {
    screen.wallpaper.first().phraseId?.let { id -> phrases.findById(id)?.let { return it } }
    return wallpaperNext()
  }

  /** Picks the next wallpaper phrase (discreet mode applies) and remembers it. */
  suspend fun wallpaperNext(): PhraseCandidate? {
    val current = screen.wallpaper.first().phraseId
    val next = phrases.pickFor(PhraseTarget.WALLPAPER, exclude = setOfNotNull(current)) ?: return null
    screen.setWallpaperPhrase(next.id)
    return next
  }

  /** "Usar como fondo ahora": this exact phrase becomes the wallpaper phrase. */
  suspend fun useForWallpaper(phraseId: String): PhraseCandidate? {
    val phrase = phrases.findById(phraseId) ?: return null
    screen.setWallpaperPhrase(phrase.id)
    return phrase
  }
}
