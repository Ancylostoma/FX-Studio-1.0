package com.ancylostoma.raiz.work

import android.Manifest
import android.app.Application
import android.app.NotificationManager
import android.content.Context
import androidx.core.app.NotificationCompat
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.test.core.app.ApplicationProvider
import com.ancylostoma.raiz.FakeHabitDao
import com.ancylostoma.raiz.FakeTaskDao
import com.ancylostoma.raiz.TestAssets
import com.ancylostoma.raiz.data.ProgressRepository
import com.ancylostoma.raiz.data.prefs.Caregiver
import com.ancylostoma.raiz.data.prefs.ReminderPrefs
import com.ancylostoma.raiz.data.prefs.ScreenPrefsRepository
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.domain.StageResolver
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import java.io.File
import java.time.Clock
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneOffset

/** SPEC 6.5 and 7.5: review and pediatric visit reminders, once each, never in quiet hours. */
@RunWith(RobolectricTestRunner::class)
class ReminderNotifierTest {

  @get:Rule val tmp = TemporaryFolder()

  private val context = ApplicationProvider.getApplicationContext<Context>()
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val today = LocalDate.parse("2026-12-06")
  private val tasks = FakeTaskDao()
  private lateinit var prefs: UserPrefsRepository
  private lateinit var reminders: ReminderPrefs
  private lateinit var screen: ScreenPrefsRepository

  private val posted get() = shadowOf(context.getSystemService(NotificationManager::class.java)).allNotifications

  @Before fun setUp() {
    shadowOf(context as Application).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
    val store = PreferenceDataStoreFactory.create(scope = scope) { File(tmp.newFolder(), "m.preferences_pb") }
    prefs = UserPrefsRepository(store)
    reminders = ReminderPrefs(store)
    screen = ScreenPrefsRepository(store)
  }

  @After fun tearDown() = scope.cancel()

  private fun notifier(time: String = "10:00") = ReminderNotifier(
    context,
    prefs,
    reminders,
    screen,
    ProgressRepository(tasks, FakeHabitDao(), Clock.systemUTC()),
    { StageResolver(TestAssets.plan) },
    Clock.fixed(LocalDateTime.parse("${today}T$time").toInstant(ZoneOffset.UTC), ZoneOffset.UTC),
  )

  /** 17 months: block 17–18 has "Consulta de 18 meses" (e1-b2-t1). */
  private suspend fun childOf(months: Long) = prefs.completeOnboarding(today.minusMonths(months), null, Caregiver.DAD)

  @Test fun reviewDueIsRemindedOnce() = runBlocking {
    childOf(15)
    reminders.setReviewDue(today.plusDays(1))
    assertEquals("not due yet", 0, notifier().maybeRemind())
    reminders.setReviewDue(today)
    assertEquals(1, notifier().maybeRemind())
    assertEquals("once per review", 0, notifier().maybeRemind())
    val n = posted.single()
    assertEquals(DailyPhraseNotifier.CHANNEL_REMINDERS, n.channelId)
    assertEquals("Toca la revisión de cada 3 meses", n.extras.getString(NotificationCompat.EXTRA_TITLE))
  }

  @Test fun pediatricVisitOfTheCurrentBlock() = runBlocking {
    childOf(17)
    assertEquals(1, notifier().maybeRemind())
    val text = posted.single().extras.getCharSequence(NotificationCompat.EXTRA_TEXT).toString()
    assertTrue(text, text.startsWith("Consulta de 18 meses"))
    assertEquals("once per visit", 0, notifier().maybeRemind())
  }

  @Test fun aVisitAlreadyCheckedIsNotReminded() = runBlocking {
    childOf(17)
    tasks.upsert(com.ancylostoma.raiz.data.db.TaskState("e1-b2-t1", done = true, doneAt = 1L))
    assertEquals(0, notifier().maybeRemind())
  }

  @Test fun nothingInQuietHours() = runBlocking {
    childOf(17)
    reminders.setReviewDue(today)
    assertEquals(0, notifier(time = "23:00").maybeRemind())
    assertTrue(posted.isEmpty())
  }
}
