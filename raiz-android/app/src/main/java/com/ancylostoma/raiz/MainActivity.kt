package com.ancylostoma.raiz

import android.app.UiModeManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.lifecycleScope
import com.ancylostoma.raiz.data.prefs.ThemeMode
import com.ancylostoma.raiz.ui.OpenTarget
import com.ancylostoma.raiz.ui.RaizApp
import com.ancylostoma.raiz.ui.theme.RaizTheme
import com.ancylostoma.raiz.widget.PhraseWidget
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch

/** Single activity (SPEC 2). All state lives in ViewModels so recreation is harmless. */
class MainActivity : ComponentActivity() {

  /** Where a tapped notification wants to go. Consumed by the UI once it has navigated. */
  private val openTarget = MutableStateFlow<OpenTarget?>(null)

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    enableEdgeToEdge()
    // Only on a fresh start: after recreation the screen is already in the back stack.
    if (savedInstanceState == null) take(intent)
    val container = (application as RaizApplication).container
    // After a change of language the screens' state still holds the plan and the phrases in
    // the old one: start them again, and redraw the widget in the new language.
    val language = getString(R.string.locale_tag)
    if (savedInstanceState != null && savedInstanceState.getString(STATE_LANGUAGE) != language) {
      viewModelStore.clear()
      lifecycleScope.launch { runCatching { PhraseWidget.refresh(applicationContext) } }
    }
    setContent {
      val settings by container.prefs.settings.collectAsStateWithLifecycle(initialValue = null)
      val mode = settings?.themeMode ?: ThemeMode.SYSTEM
      val dark = when (mode) {
        ThemeMode.SYSTEM -> isSystemInDarkTheme()
        ThemeMode.LIGHT -> false
        ThemeMode.DARK -> true
      }
      // Status bar icons follow the app's theme, not only the phone's.
      LaunchedEffect(dark) {
        val style = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT) { dark }
        enableEdgeToEdge(statusBarStyle = style, navigationBarStyle = style)
      }
      // Android 12+: the window behind the app and the system's own screens follow it too.
      // Only once the setting is read: applying the default first would recreate the
      // activity, which reads the setting again, in a loop.
      val stored = settings?.themeMode
      LaunchedEffect(stored) { stored?.let(::applyNightMode) }
      RaizTheme(darkTheme = dark) {
        RaizApp(container.prefs.settings, openTarget, onOpened = { openTarget.value = null })
      }
    }
  }

  private fun applyNightMode(mode: ThemeMode) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
    val night = when (mode) {
      ThemeMode.SYSTEM -> UiModeManager.MODE_NIGHT_AUTO
      ThemeMode.LIGHT -> UiModeManager.MODE_NIGHT_NO
      ThemeMode.DARK -> UiModeManager.MODE_NIGHT_YES
    }
    getSystemService(UiModeManager::class.java)?.setApplicationNightMode(night)
  }

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    outState.putString(STATE_LANGUAGE, getString(R.string.locale_tag))
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    take(intent)
  }

  private fun take(intent: Intent?) {
    intent ?: return
    val phrase = intent.getStringExtra(EXTRA_PHRASE_ID)
    openTarget.value = when {
      phrase != null -> OpenTarget.Phrase(phrase)
      intent.getBooleanExtra(EXTRA_REVIEW, false) -> OpenTarget.Review
      else -> openTarget.value
    }
  }

  companion object {
    private const val STATE_LANGUAGE = "raiz.language"
    const val EXTRA_PHRASE_ID = "com.ancylostoma.raiz.PHRASE_ID"
    const val EXTRA_REVIEW = "com.ancylostoma.raiz.OPEN_REVIEW"

    private fun base(context: Context) =
      Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)

    /** Opens the app on the full-screen reading of [phraseId]. */
    fun readPhraseIntent(context: Context, phraseId: String): Intent = base(context).putExtra(EXTRA_PHRASE_ID, phraseId)

    /** Opens the quarterly review. */
    fun openReviewIntent(context: Context): Intent = base(context).putExtra(EXTRA_REVIEW, true)

    fun openTodayIntent(context: Context): Intent = base(context)
  }
}
