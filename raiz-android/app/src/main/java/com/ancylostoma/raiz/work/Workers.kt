package com.ancylostoma.raiz.work

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.ancylostoma.raiz.RaizApplication
import com.ancylostoma.raiz.data.prefs.NotificationSettings
import com.ancylostoma.raiz.data.prefs.WallpaperSettings
import com.ancylostoma.raiz.domain.DailySchedule
import com.ancylostoma.raiz.widget.PhraseWidget
import kotlinx.coroutines.flow.first
import java.time.Clock
import java.time.LocalDateTime
import java.time.LocalTime
import java.util.concurrent.TimeUnit

private val Context.container get() = (applicationContext as RaizApplication).container

/** Wallpaper rotation (SPEC 7.2). */
class WallpaperWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    val c = applicationContext.container
    if (!c.screenPrefs.wallpaper.first().enabled) return Result.success()
    c.wallpaper.rotate()
    return Result.success()
  }
}

/** Widget refresh every 6 hours (SPEC 7.1); a pinned phrase stays. */
class WidgetRefreshWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    applicationContext.container.screenPhrases.widgetRotate()
    PhraseWidget.refresh(applicationContext)
    return Result.success()
  }
}

/** Phrase notification: posts if a time slot is due, then books the next slot (no drift). */
class DailyPhraseWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    val c = applicationContext.container
    // Nothing before onboarding: the phrases depend on who uses the app.
    if (c.prefs.settings.first().onboardingDone) c.notifier.maybeNotify()
    WorkScheduler(applicationContext, c.clock).scheduleDailyPhrase(c.screenPrefs.notifications.first(), replace = true)
    return Result.success()
  }
}

/** Reminders once a day at 10:00 (review due, pediatric visit); then books the next day. */
class ReminderWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    val c = applicationContext.container
    c.reminderNotifier.maybeRemind()
    WorkScheduler(applicationContext, c.clock).scheduleReminders(replace = true)
    return Result.success()
  }
}

/** All background work goes through here, with unique names, so nothing is scheduled twice. */
class WorkScheduler(context: Context, private val clock: Clock = Clock.systemDefaultZone()) {
  private val work = WorkManager.getInstance(context.applicationContext)

  fun syncWallpaper(settings: WallpaperSettings) {
    if (!settings.enabled) {
      work.cancelUniqueWork(WALLPAPER)
      return
    }
    val request = PeriodicWorkRequestBuilder<WallpaperWorker>(settings.interval.hours, TimeUnit.HOURS)
      .setInitialDelay(settings.interval.hours, TimeUnit.HOURS)
      .setConstraints(Constraints.Builder().setRequiresBatteryNotLow(true).build())
      .build()
    work.enqueueUniquePeriodicWork(WALLPAPER, ExistingPeriodicWorkPolicy.UPDATE, request)
  }

  fun startWidgetRefresh() {
    val request = PeriodicWorkRequestBuilder<WidgetRefreshWorker>(6, TimeUnit.HOURS)
      .setInitialDelay(6, TimeUnit.HOURS)
      .build()
    work.enqueueUniquePeriodicWork(WIDGET, ExistingPeriodicWorkPolicy.KEEP, request)
  }

  fun stopWidgetRefresh() {
    work.cancelUniqueWork(WIDGET)
  }

  /**
   * Books the next phrase at the nearest chosen time. WorkManager may run it a bit late
   * (SPEC 14); a run that lands in quiet hours sends nothing.
   */
  fun scheduleDailyPhrase(settings: NotificationSettings, replace: Boolean) {
    val now = LocalDateTime.now(clock)
    val next = DailySchedule.nextRun(now, settings.activeTimes)
    if (next == null) {
      work.cancelUniqueWork(DAILY)
      return
    }
    val delay = DailySchedule.delayUntil(now, next)
    val request = OneTimeWorkRequestBuilder<DailyPhraseWorker>()
      .setInitialDelay(delay.toMillis(), TimeUnit.MILLISECONDS)
      .build()
    work.enqueueUniqueWork(DAILY, if (replace) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP, request)
  }

  /** Books the next reminders check at [REMINDER_TIME]. */
  fun scheduleReminders(replace: Boolean) {
    val now = LocalDateTime.now(clock)
    val delay = DailySchedule.delayUntil(now, DailySchedule.nextRun(now, REMINDER_TIME))
    val request = OneTimeWorkRequestBuilder<ReminderWorker>()
      .setInitialDelay(delay.toMillis(), TimeUnit.MILLISECONDS)
      .build()
    work.enqueueUniqueWork(REMINDERS, if (replace) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP, request)
  }

  companion object {
    val REMINDER_TIME: LocalTime = LocalTime.of(10, 0)
    const val REMINDERS = "reminders"
    const val WALLPAPER = "wallpaper-rotation"
    const val WIDGET = "widget-refresh"
    const val DAILY = "daily-phrase"
  }
}
