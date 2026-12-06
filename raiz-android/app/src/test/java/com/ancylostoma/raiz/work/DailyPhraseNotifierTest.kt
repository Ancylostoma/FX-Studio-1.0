package com.ancylostoma.raiz.work

import android.Manifest
import android.app.Application
import android.app.NotificationManager
import android.content.Context
import androidx.core.app.NotificationCompat
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.test.core.app.ApplicationProvider
import com.ancylostoma.raiz.FakePhraseDao
import com.ancylostoma.raiz.TestAssets
import com.ancylostoma.raiz.data.PhraseRepository
import com.ancylostoma.raiz.data.prefs.Caregiver
import com.ancylostoma.raiz.data.prefs.ScreenPrefsRepository
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.domain.PhrasePicker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import java.time.Clock
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneOffset

/** Acceptance (SPEC 7.5): one phrase a day at most, and nothing in quiet hours (default 22:00–07:00). */
@RunWith(RobolectricTestRunner::class)
class DailyPhraseNotifierTest {

  @get:Rule val tmp = TemporaryFolder()

  private val context = ApplicationProvider.getApplicationContext<Context>()
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private lateinit var screen: ScreenPrefsRepository
  private lateinit var phrases: PhraseRepository

  private val posted get() = shadowOf(context.getSystemService(NotificationManager::class.java)).allNotifications

  @Before fun setUp() = runBlocking {
    shadowOf(context as Application).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
    val store = PreferenceDataStoreFactory.create(scope = scope) { tmp.newFile("n.preferences_pb").also { it.delete() } }
    val prefs = UserPrefsRepository(store)
    prefs.completeOnboarding(LocalDate.parse("2025-09-06"), null, Caregiver.DAD)
    screen = ScreenPrefsRepository(store)
    phrases = PhraseRepository(TestAssets.content(), FakePhraseDao(), prefs, screen, PhrasePicker(), Clock.systemUTC())
  }

  @After fun tearDown() = scope.cancel()

  private fun at(time: String, date: String = "2026-12-06") = DailyPhraseNotifier(
    context,
    phrases,
    screen,
    Clock.fixed(LocalDateTime.parse("${date}T$time").toInstant(ZoneOffset.UTC), ZoneOffset.UTC),
  )

  @Test fun nothingInQuietHours() = runBlocking {
    listOf("22:00", "23:30", "00:15", "03:00", "06:59").forEach { time ->
      assertFalse("quiet at $time", at(time).maybeNotify())
    }
    assertTrue(posted.isEmpty())
  }

  @Test fun postsAtTheChosenTimeOncePerDay() = runBlocking {
    assertTrue(at("20:30").maybeNotify())
    assertFalse("only one a day", at("21:10").maybeNotify())
    assertEquals(1, posted.size)
    val n = posted.single()
    assertEquals(DailyPhraseNotifier.CHANNEL_DAILY, n.channelId)
    assertEquals("Tu frase de hoy", n.extras.getString(NotificationCompat.EXTRA_TITLE))
    assertTrue(n.extras.getCharSequence(NotificationCompat.EXTRA_TEXT).toString().isNotBlank())
    assertTrue("next day again", at("20:30", date = "2026-12-07").maybeNotify())
  }

  @Test fun quietHoursCanBeChanged() = runBlocking {
    screen.setQuietHours(LocalTime.of(20, 0), LocalTime.of(8, 0))
    assertFalse(at("20:30").maybeNotify())
    screen.setQuietHours(LocalTime.of(23, 0), LocalTime.of(6, 0))
    assertTrue(at("22:30").maybeNotify())
  }

  @Test fun offMeansOff() = runBlocking {
    screen.setNotificationsEnabled(false)
    assertFalse(at("20:30").maybeNotify())
    assertTrue(posted.isEmpty())
  }

  @Test fun withoutPermissionNothingIsPosted() = runBlocking {
    shadowOf(context as Application).denyPermissions(Manifest.permission.POST_NOTIFICATIONS)
    assertFalse(at("20:30").maybeNotify())
    assertTrue(posted.isEmpty())
  }
}
