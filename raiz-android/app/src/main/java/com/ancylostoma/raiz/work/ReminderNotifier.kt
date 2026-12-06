package com.ancylostoma.raiz.work

import android.app.PendingIntent
import android.content.Context
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.ancylostoma.raiz.MainActivity
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.data.ProgressRepository
import com.ancylostoma.raiz.data.prefs.ReminderPrefs
import com.ancylostoma.raiz.data.prefs.ScreenPrefsRepository
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.domain.AgeCalculator
import com.ancylostoma.raiz.domain.PlanPosition
import com.ancylostoma.raiz.domain.QuietHours
import com.ancylostoma.raiz.domain.StageResolver
import kotlinx.coroutines.flow.first
import java.time.Clock
import java.time.LocalDateTime
import kotlin.math.abs

/**
 * Reminders (SPEC 7.5): the quarterly review when it is due, and a pediatric visit when the
 * current block has a task that starts with "Consulta". Each one once, never in quiet hours,
 * no nagging.
 */
class ReminderNotifier(
  private val context: Context,
  private val prefs: UserPrefsRepository,
  private val reminders: ReminderPrefs,
  private val screen: ScreenPrefsRepository,
  private val progress: ProgressRepository,
  private val resolverProvider: () -> StageResolver,
  private val clock: Clock,
) {
  /** Returns how many reminders were posted. */
  suspend fun maybeRemind(): Int {
    val settings = prefs.settings.first()
    if (!settings.onboardingDone) return 0
    val now = LocalDateTime.now(clock)
    val n = screen.notifications.first()
    if (QuietHours(n.quietStart, n.quietEnd).contains(now.toLocalTime())) return 0
    if (!DailyPhraseNotifier.canPost(context)) return 0

    val today = now.toLocalDate()
    val state = reminders.state.first()
    var posted = 0

    val due = state.reviewDue
    if (due != null && !today.isBefore(due) && state.reviewReminded != due) {
      post(
        REVIEW_ID,
        context.getString(R.string.reminder_review_title),
        context.getString(R.string.reminder_review_body),
        MainActivity.openReviewIntent(context),
      )
      reminders.setReviewReminded(due)
      posted++
    }

    val birth = settings.birthDate
    if (birth != null) {
      val months = AgeCalculator.age(birth, today).totalMonths
      val position = resolverProvider().position(months)
      if (position is PlanPosition.InPlan) {
        val done = progress.doneTaskIds.first()
        position.currentBlocks.flatMap { it.tasks }
          .filter { it.text.startsWith(CONSULT_PREFIX) && it.id !in done && it.id !in state.consultsReminded }
          .forEach { task ->
            post(
              CONSULT_BASE_ID + abs(task.id.hashCode() % 1000),
              context.getString(R.string.reminder_consult_title),
              task.text,
              MainActivity.openTodayIntent(context),
            )
            reminders.addConsultReminded(task.id)
            posted++
          }
      }
    }
    return posted
  }

  private fun post(id: Int, title: String, text: String, intent: android.content.Intent) {
    val open = PendingIntent.getActivity(context, id, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val notification = NotificationCompat.Builder(context, DailyPhraseNotifier.CHANNEL_REMINDERS)
      .setSmallIcon(R.drawable.ic_stat_raiz)
      .setContentTitle(title)
      .setContentText(text)
      .setStyle(NotificationCompat.BigTextStyle().bigText(text))
      .setContentIntent(open)
      .setAutoCancel(true)
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .build()
    try {
      NotificationManagerCompat.from(context).notify(id, notification)
    } catch (_: SecurityException) {
      // Permission withdrawn between the check and the post: nothing to do.
    }
  }

  companion object {
    const val CONSULT_PREFIX = "Consulta"
    const val REVIEW_ID = 2001
    const val CONSULT_BASE_ID = 3000
  }
}
