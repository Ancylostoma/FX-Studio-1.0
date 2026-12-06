package com.ancylostoma.raiz.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.LocalSize
import androidx.glance.action.ActionParameters
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.action.actionStartActivity
import androidx.glance.appwidget.provideContent
import androidx.glance.appwidget.updateAll
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.semantics.contentDescription
import androidx.glance.semantics.semantics
import androidx.glance.text.FontFamily
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import com.ancylostoma.raiz.MainActivity
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.RaizApplication
import com.ancylostoma.raiz.work.WorkScheduler
import kotlinx.coroutines.flow.map

/**
 * Home screen widget (SPEC 7.1): 4x2 shows the phrase and "Otra", 4x1 only the phrase.
 * Tapping the phrase opens the app on Today. Light and dark backgrounds come from
 * drawable / drawable-night, so it follows the system theme.
 */
class PhraseWidget : GlanceAppWidget() {

  override val sizeMode = SizeMode.Responsive(setOf(SMALL, LARGE))

  override suspend fun provideGlance(context: Context, id: GlanceId) {
    val container = (context.applicationContext as RaizApplication).container
    val first = container.screenPhrases.widgetPhrase()?.text
    val texts = container.screenPrefs.widget.map { state ->
      state.phraseId?.let { container.phrases.findById(it)?.text }
    }
    provideContent {
      // Follows DataStore, so "Otra" and the 6-hour refresh show up while the session is alive.
      val text by texts.collectAsState(initial = first)
      PhraseWidgetContent(text ?: first ?: LocalContext.current.getString(R.string.widget_empty))
    }
  }

  companion object {
    val SMALL = DpSize(250.dp, 40.dp)
    val LARGE = DpSize(250.dp, 110.dp)

    /** Redraws every placed widget, e.g. after "Fijar en el widget". */
    suspend fun refresh(context: Context) = PhraseWidget().updateAll(context)
  }
}

@Composable
fun PhraseWidgetContent(text: String) {
  val context = LocalContext.current
  val large = LocalSize.current.height >= 100.dp
  val white = ColorProvider(Color.White)

  Column(
    modifier = GlanceModifier
      .fillMaxSize()
      .background(ImageProvider(R.drawable.widget_background))
      .padding(horizontal = 18.dp, vertical = if (large) 14.dp else 8.dp),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    Text(
      text = text,
      maxLines = if (large) 4 else 2,
      style = TextStyle(color = white, fontSize = if (large) 17.sp else 15.sp, fontFamily = FontFamily.Serif),
      modifier = GlanceModifier
        .fillMaxWidth()
        .defaultWeight()
        .clickable(actionStartActivity<MainActivity>()),
    )
    if (large) {
      Spacer(GlanceModifier.height(8.dp))
      val label = context.getString(R.string.phrase_other)
      val cd = context.getString(R.string.phrase_other_cd)
      Row(
        modifier = GlanceModifier
          .background(ImageProvider(R.drawable.widget_button))
          .padding(horizontal = 14.dp, vertical = 8.dp)
          .clickable(actionRunCallback<OtherPhraseAction>())
          .semantics { contentDescription = cd },
        verticalAlignment = Alignment.CenterVertically,
      ) {
        Image(ImageProvider(R.drawable.ic_refresh), contentDescription = null, modifier = GlanceModifier.size(16.dp))
        Spacer(GlanceModifier.width(6.dp))
        Text(label, style = TextStyle(color = white, fontSize = 14.sp, fontWeight = FontWeight.Bold))
      }
    }
  }
}

/** "Otra" on the widget: a new phrase, unpinned, and the widget redraws. */
class OtherPhraseAction : ActionCallback {
  override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
    (context.applicationContext as RaizApplication).container.screenPhrases.widgetOther()
    PhraseWidget().update(context, glanceId)
  }
}

class PhraseWidgetReceiver : GlanceAppWidgetReceiver() {
  override val glanceAppWidget: GlanceAppWidget = PhraseWidget()

  /** First widget placed: start the 6-hour refresh. */
  override fun onEnabled(context: Context) {
    super.onEnabled(context)
    WorkScheduler(context).startWidgetRefresh()
  }

  /** Last widget removed: nothing left to refresh. */
  override fun onDisabled(context: Context) {
    super.onDisabled(context)
    WorkScheduler(context).stopWidgetRefresh()
  }
}
