package com.ancylostoma.raiz.work

import android.Manifest
import android.app.Application
import android.app.NotificationManager
import android.content.Context
import androidx.core.app.NotificationCompat
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.test.core.app.ApplicationProvider
import com.ancylostoma.raiz.FakePhraseDao
import com.ancylostoma.raiz.MainActivity
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.TestAssets
import com.ancylostoma.raiz.data.PhraseRepository
import com.ancylostoma.raiz.data.prefs.Caregiver
import com.ancylostoma.raiz.data.prefs.PhraseSlot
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
import org.junit.Assert.assertNotNull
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

/** Acceptance (SPEC 7.5, three a day by the owner's choice): one per slot, nothing in quiet hours (22:00–07:00). */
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

  @Test fun threeSlotsOneEach() = runBlocking {
    assertFalse("before 08:00", at("07:30").maybeNotify())
    assertTrue(at("08:00").maybeNotify())
    assertFalse("morning already sent", at("09:00").maybeNotify())
    assertTrue(at("13:30").maybeNotify())
    assertTrue(at("20:30").maybeNotify())
    assertFalse("night already sent", at("21:10").maybeNotify())
    assertTrue("next day again", at("08:05", date = "2026-12-07").maybeNotify())
    // One notification id: each phrase replaces the previous one on screen.
    assertEquals(1, posted.size)
  }

  @Test fun bigPhraseThatOpensFullScreen() = runBlocking {
    assertTrue(at("20:30").maybeNotify())
    val n = posted.single()
    assertEquals(DailyPhraseNotifier.CHANNEL_PHRASES, n.channelId)
    assertEquals("Una frase para ti", n.extras.getString(NotificationCompat.EXTRA_TITLE))
    val text = n.extras.getCharSequence(NotificationCompat.EXTRA_TEXT).toString()
    assertTrue(text.isNotBlank())
    assertNotNull("large expanded layout", n.bigContentView)
    assertEquals(R.layout.notification_phrase_big, n.bigContentView.layoutId)
    val intent = shadowOf(n.contentIntent).savedIntent
    val id = intent.getStringExtra(MainActivity.EXTRA_PHRASE_ID)
    assertEquals(text, phrases.findById(id!!)!!.text)
  }

  @Test fun aSlotCanBeTurnedOffOrMoved() = runBlocking {
    screen.setSlotEnabled(PhraseSlot.MIDDAY, false)
    assertTrue(at("08:00").maybeNotify())
    assertFalse("midday is off", at("13:30").maybeNotify())
    screen.setSlotTime(PhraseSlot.NIGHT, LocalTime.of(19, 0))
    assertTrue(at("19:00").maybeNotify())
  }

  @Test fun discreetModeKeepsPrivateTopicsOffTheLockScreen() = runBlocking {
    repeat(30) { i ->
      val day = LocalDate.parse("2026-12-06").plusDays(i.toLong()).toString()
      assertTrue(at("20:30", date = day).maybeNotify())
      val text = posted.single().extras.getCharSequence(NotificationCompat.EXTRA_TEXT).toString()
      val p = TestAssets.phrases.phrases.first { it.text == text }
      assertFalse(p.category, p.category in PhrasePicker.DISCREET_EXCLUDED)
    }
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

  /** Draws the expanded notification as the system builds it, to build/screenshots/ (not a check). */
  @org.robolectric.annotation.GraphicsMode(org.robolectric.annotation.GraphicsMode.Mode.NATIVE)
  @org.robolectric.annotation.Config(qualifiers = "es-w393dp-h852dp-xxhdpi")
  @Test fun drawTheBigNotification() = runBlocking {
    at("08:05").maybeNotify()
    val n = posted.single()
    val views = android.app.Notification.Builder.recoverBuilder(context, n).createBigContentView()
    val host = android.widget.FrameLayout(context)
    val view = views.apply(context, host)
    host.addView(view)
    host.setBackgroundColor(android.graphics.Color.WHITE)
    val dm = context.resources.displayMetrics
    val width = dm.widthPixels - (24 * dm.density).toInt()
    host.measure(
      android.view.View.MeasureSpec.makeMeasureSpec(width, android.view.View.MeasureSpec.EXACTLY),
      android.view.View.MeasureSpec.makeMeasureSpec(0, android.view.View.MeasureSpec.UNSPECIFIED),
    )
    host.layout(0, 0, host.measuredWidth, host.measuredHeight)
    val bitmap = android.graphics.Bitmap.createBitmap(host.measuredWidth, host.measuredHeight, android.graphics.Bitmap.Config.ARGB_8888)
    host.draw(android.graphics.Canvas(bitmap))
    val dir = java.io.File("build/screenshots").apply { mkdirs() }
    java.io.File(dir, "27_notification_big.png").outputStream().use { bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
    assertTrue(host.measuredHeight > 0)
  }
}
