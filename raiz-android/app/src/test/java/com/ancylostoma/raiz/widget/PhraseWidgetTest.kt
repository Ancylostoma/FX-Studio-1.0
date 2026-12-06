package com.ancylostoma.raiz.widget

import android.content.Context
import androidx.glance.appwidget.testing.unit.hasRunCallbackClickAction
import androidx.glance.appwidget.testing.unit.runGlanceAppWidgetUnitTest
import androidx.glance.testing.unit.hasStartActivityClickAction
import androidx.glance.testing.unit.hasText
import androidx.test.core.app.ApplicationProvider
import com.ancylostoma.raiz.MainActivity
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** SPEC 7.1: 4x2 shows the phrase and "Otra"; 4x1 only the phrase; tapping it opens the app. */
@RunWith(RobolectricTestRunner::class)
class PhraseWidgetTest {

  private val context = ApplicationProvider.getApplicationContext<Context>()
  private val text = "Hoy elijo estar presente."

  @Test fun largeShowsThePhraseAndOtra() = runGlanceAppWidgetUnitTest {
    setContext(context)
    setAppWidgetSize(PhraseWidget.LARGE)
    provideComposable { PhraseWidgetContent(text) }
    onNode(hasText(text)).assertExists()
    onNode(hasText(text) and hasStartActivityClickAction<MainActivity>()).assertExists()
    onNode(hasText("Otra")).assertExists()
    onNode(hasRunCallbackClickAction<OtherPhraseAction>()).assertExists()
  }

  @Test fun smallShowsOnlyThePhrase() = runGlanceAppWidgetUnitTest {
    setContext(context)
    setAppWidgetSize(PhraseWidget.SMALL)
    provideComposable { PhraseWidgetContent(text) }
    onNode(hasText(text)).assertExists()
    onNode(hasText("Otra")).assertDoesNotExist()
    onNode(hasRunCallbackClickAction<OtherPhraseAction>()).assertDoesNotExist()
  }
}
