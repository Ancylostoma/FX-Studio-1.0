package com.ancylostoma.raiz

import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import com.ancylostoma.raiz.ui.OpenTarget
import com.ancylostoma.raiz.ui.RaizApp
import com.ancylostoma.raiz.ui.theme.RaizTheme
import kotlinx.coroutines.flow.MutableStateFlow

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
    setContent {
      RaizTheme {
        RaizApp(container.prefs.settings, openTarget, onOpened = { openTarget.value = null })
      }
    }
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
