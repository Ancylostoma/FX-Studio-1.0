package com.ancylostoma.raiz.work

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.ancylostoma.raiz.MainActivity
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.data.PhraseRepository
import com.ancylostoma.raiz.data.prefs.ScreenPrefsRepository
import com.ancylostoma.raiz.domain.DailySchedule
import com.ancylostoma.raiz.domain.PhraseTarget
import com.ancylostoma.raiz.domain.QuietHours
import kotlinx.coroutines.flow.first
import java.time.Clock
import java.time.LocalDateTime

/**
 * Phrase notifications (SPEC 7.5, changed by the owner): up to three a day, with large text.
 * Android does not let a normal notification cover half the screen, so the expanded view
 * uses a big custom layout and a tap opens the phrase full screen in the app.
 */
class DailyPhraseNotifier(
  private val context: Context,
  private val phrases: PhraseRepository,
  private val screen: ScreenPrefsRepository,
  private val clock: Clock,
) {
  /** Posts a phrase if a time slot is due. Returns true if a notification was posted. */
  suspend fun maybeNotify(): Boolean {
    val s = screen.notifications.first()
    val now = LocalDateTime.now(clock)
    val slot = DailySchedule.dueSlot(now, s.activeTimes, s.lastSent, QuietHours(s.quietStart, s.quietEnd)) ?: return false
    if (!canPost(context)) return false
    val phrase = phrases.pickFor(PhraseTarget.NOTIFICATION) ?: return false

    val open = PendingIntent.getActivity(
      context,
      NOTIFICATION_ID,
      MainActivity.readPhraseIntent(context, phrase.id),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
    val small = RemoteViews(context.packageName, R.layout.notification_phrase_small).apply {
      setTextViewText(R.id.phrase, phrase.text)
    }
    val big = RemoteViews(context.packageName, R.layout.notification_phrase_big).apply {
      setTextViewText(R.id.phrase, phrase.text)
    }
    val notification = NotificationCompat.Builder(context, CHANNEL_PHRASES)
      .setSmallIcon(R.drawable.ic_stat_raiz)
      .setContentTitle(context.getString(R.string.notif_daily_title))
      // Plain text too: TalkBack, watches and phones that do not show custom views read this.
      .setContentText(phrase.text)
      .setStyle(NotificationCompat.DecoratedCustomViewStyle())
      .setCustomContentView(small)
      .setCustomBigContentView(big)
      .setContentIntent(open)
      .setAutoCancel(true)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC) // discreet mode keeps private topics off
      .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .build()
    try {
      // Same id every time: a new phrase replaces the previous one instead of piling up.
      NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, notification)
    } catch (_: SecurityException) {
      return false
    }
    screen.setNotificationSent(slot)
    return true
  }

  companion object {
    /** Phrases pop up on screen (high importance); the user can lower it in the phone settings. */
    const val CHANNEL_PHRASES = "phrases"
    const val CHANNEL_REMINDERS = "reminders"
    const val NOTIFICATION_ID = 1001

    /** Phase 2 channel (one a day, no pop-up). Its importance cannot change, so it is replaced. */
    private const val OLD_CHANNEL_DAILY = "daily_phrase"

    fun canPost(context: Context): Boolean {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
      ) {
        return false
      }
      return NotificationManagerCompat.from(context).areNotificationsEnabled()
    }

    /** One channel per kind (SPEC 7.5), so each can be turned off in the phone settings. */
    fun createChannels(context: Context) {
      val manager = context.getSystemService(NotificationManager::class.java) ?: return
      manager.deleteNotificationChannel(OLD_CHANNEL_DAILY)
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL_PHRASES, context.getString(R.string.notif_channel_phrases), NotificationManager.IMPORTANCE_HIGH).apply {
          description = context.getString(R.string.notif_channel_phrases_body)
          lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
        },
      )
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL_REMINDERS, context.getString(R.string.notif_channel_reminders), NotificationManager.IMPORTANCE_DEFAULT).apply {
          description = context.getString(R.string.notif_channel_reminders_body)
        },
      )
    }
  }
}
