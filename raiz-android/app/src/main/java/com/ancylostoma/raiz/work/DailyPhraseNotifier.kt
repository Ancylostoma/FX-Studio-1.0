package com.ancylostoma.raiz.work

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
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

/** The daily phrase notification (SPEC 7.5): at most one a day, never in quiet hours. */
class DailyPhraseNotifier(
  private val context: Context,
  private val phrases: PhraseRepository,
  private val screen: ScreenPrefsRepository,
  private val clock: Clock,
) {
  /** Posts today's phrase if the rules allow it. Returns true if a notification was posted. */
  suspend fun maybeNotify(): Boolean {
    val s = screen.notifications.first()
    val now = LocalDateTime.now(clock)
    if (!DailySchedule.shouldNotify(now, s.enabled, s.lastSent, QuietHours(s.quietStart, s.quietEnd))) return false
    if (!canPost()) return false
    val phrase = phrases.pickFor(PhraseTarget.NOTIFICATION) ?: return false

    val open = PendingIntent.getActivity(
      context,
      0,
      Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
    val notification = NotificationCompat.Builder(context, CHANNEL_DAILY)
      .setSmallIcon(R.drawable.ic_stat_raiz)
      .setContentTitle(context.getString(R.string.notif_daily_title))
      .setContentText(phrase.text)
      .setStyle(NotificationCompat.BigTextStyle().bigText(phrase.text))
      .setContentIntent(open)
      .setAutoCancel(true)
      .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
      .build()
    try {
      NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, notification)
    } catch (_: SecurityException) {
      return false
    }
    screen.setNotificationSent(now.toLocalDate())
    return true
  }

  private fun canPost(): Boolean {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
      ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    ) {
      return false
    }
    return NotificationManagerCompat.from(context).areNotificationsEnabled()
  }

  companion object {
    const val CHANNEL_DAILY = "daily_phrase"
    const val NOTIFICATION_ID = 1001

    /** One channel per kind (SPEC 7.5), so each can be turned off in the phone settings. */
    fun createChannels(context: Context) {
      val manager = context.getSystemService(NotificationManager::class.java) ?: return
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL_DAILY, context.getString(R.string.notif_channel_daily), NotificationManager.IMPORTANCE_DEFAULT).apply {
          description = context.getString(R.string.notif_channel_daily_body)
        },
      )
    }
  }
}
