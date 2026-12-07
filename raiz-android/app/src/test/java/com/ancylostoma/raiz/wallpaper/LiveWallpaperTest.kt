package com.ancylostoma.raiz.wallpaper

import android.app.Application
import android.app.WallpaperManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import androidx.core.graphics.createBitmap
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.test.core.app.ApplicationProvider
import com.ancylostoma.raiz.FakePhraseDao
import com.ancylostoma.raiz.TestAssets
import com.ancylostoma.raiz.data.PhraseRepository
import com.ancylostoma.raiz.data.ScreenPhraseRepository
import com.ancylostoma.raiz.data.prefs.Caregiver
import com.ancylostoma.raiz.data.prefs.ScreenPrefsRepository
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.data.prefs.WallpaperSettings
import com.ancylostoma.raiz.domain.DayPart
import com.ancylostoma.raiz.domain.PhrasePicker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowWallpaperManager
import java.io.File
import java.time.Clock
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import kotlin.random.Random

/** SPEC 7.3: the phrase over a gradient that follows the day, fading into the next one. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "es-w393dp-h852dp-xxhdpi")
class LiveWallpaperTest {

  @get:Rule val tmp = TemporaryFolder()

  /** A clock the test moves by hand. */
  private class TestClock(var now: LocalDateTime) : Clock() {
    override fun getZone(): ZoneId = ZoneOffset.UTC
    override fun withZone(zone: ZoneId?): Clock = this
    override fun instant(): Instant = now.toInstant(ZoneOffset.UTC)
  }

  private val context = ApplicationProvider.getApplicationContext<Context>()
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val clock = TestClock(LocalDateTime.parse("2026-12-07T09:30:00"))
  private val synced = mutableListOf<WallpaperSettings>()
  private lateinit var screen: ScreenPrefsRepository
  private lateinit var model: LiveWallpaperModel

  @Before fun setUp() = runBlocking {
    ShadowWallpaperManager.reset()
    val store = PreferenceDataStoreFactory.create(scope = scope) { tmp.newFile("l.preferences_pb").also { it.delete() } }
    val prefs = UserPrefsRepository(store)
    prefs.completeOnboarding(java.time.LocalDate.parse("2025-09-06"), null, Caregiver.DAD)
    screen = ScreenPrefsRepository(store)
    val phrases = PhraseRepository(TestAssets.content(), FakePhraseDao(), prefs, screen, PhrasePicker(Random(5)), clock)
    model = LiveWallpaperModel(ScreenPhraseRepository(phrases, screen), screen, clock) { synced += it }
  }

  @After fun tearDown() = scope.cancel()

  private fun at(time: String) = LocalDateTime.parse("2026-12-07T$time")

  @Test fun theDayHasFourPartsAndEachHasItsOwnBackground() {
    assertEquals(DayPart.EARLY_HOURS, LiveSchedule.part(at("05:59")))
    assertEquals(DayPart.MORNING, LiveSchedule.part(at("06:00")))
    assertEquals(DayPart.AFTERNOON, LiveSchedule.part(at("17:59")))
    assertEquals(DayPart.NIGHT, LiveSchedule.part(at("23:59")))
    assertEquals(at("06:00"), LiveSchedule.nextChange(at("00:00")))
    assertEquals(at("12:00"), LiveSchedule.nextChange(at("06:00")))
    assertEquals(at("18:00"), LiveSchedule.nextChange(at("17:59")))
    assertEquals(LocalDateTime.parse("2026-12-08T00:00"), LiveSchedule.nextChange(at("18:00")))
    assertNotEquals(LiveSchedule.slotKey(at("23:59")), LiveSchedule.slotKey(LocalDateTime.parse("2026-12-08T00:01")))
    val gradients = DayPart.entries.map(LiveSchedule::gradient)
    assertEquals("one background per part", 4, gradients.toSet().size)
    assertTrue(gradients.all { it in WallpaperRenderer.GRADIENTS.indices })
  }

  @Test fun onePhrasePerPartOfTheDay() = runBlocking {
    val morning = model.current(advance = true)!!
    assertEquals(DayPart.MORNING, morning.part)
    clock.now = at("11:59")
    assertEquals("same part: same phrase", morning, model.current(advance = true))
    clock.now = at("12:00")
    val afternoon = model.current(advance = true)!!
    assertEquals(DayPart.AFTERNOON, afternoon.part)
    assertNotEquals("a new part brings a new phrase", morning.text, afternoon.text)
    assertEquals("remembered across restarts", afternoon, model.current(advance = true))
  }

  @Test fun theSystemPreviewNeverChangesThePhrase() = runBlocking {
    val shown = model.current(advance = true)!!
    clock.now = at("19:00")
    val preview = model.current(advance = false)!!
    assertEquals(shown.text, preview.text)
    assertEquals(DayPart.NIGHT, preview.part)
  }

  @Test fun settingItStopsTheStillRotation() = runBlocking {
    model.onSet()
    assertTrue("already off: nothing to stop", synced.isEmpty())
    screen.setWallpaperEnabled(true)
    model.onSet()
    assertFalse(screen.wallpaper.first().enabled)
    assertEquals(listOf(false), synced.map { it.enabled })
  }

  @Test fun fadeGoesFromOneFrameToTheNext() {
    val from = createBitmap(4, 4).apply { eraseColor(Color.RED) }
    val to = createBitmap(4, 4).apply { eraseColor(Color.BLUE) }
    val frames = LiveFrames(WallpaperRenderer(context))
    fun pixel(progress: Float, start: Bitmap? = from): Int {
      val out = createBitmap(4, 4)
      frames.blend(Canvas(out), start, to, progress, Paint())
      return out.getPixel(1, 1)
    }
    assertEquals(Color.RED, pixel(0f))
    assertEquals(Color.BLUE, pixel(1f))
    val middle = pixel(0.5f)
    assertTrue(Color.red(middle) in 100..155 && Color.blue(middle) in 100..155)
    assertTrue("eased: slow at the start", Color.blue(pixel(0.1f)) < 255 * 0.1)
    assertEquals("nothing to fade from: drawn at once", Color.BLUE, pixel(0f, start = null))
  }

  /** Screenshots: the four parts of the day and a fade halfway. */
  @Test fun framesForEachPartOfTheDay() {
    val frames = LiveFrames(WallpaperRenderer(context))
    val (w, h) = 540 to 1170
    val text = "Pedir perdón primero no es perder. Es liderar."
    val parts = DayPart.entries.map { frames.render(LiveFrame(text, it), w, h) }
    val mid = createBitmap(w, h).also { frames.blend(Canvas(it), parts[1], parts[2], 0.5f, Paint()) }
    val all = parts + mid
    val sheet = createBitmap(w * all.size + 20 * (all.size - 1), h).apply { eraseColor(Color.WHITE) }
    Canvas(sheet).apply { all.forEachIndexed { i, b -> drawBitmap(b, (i * (w + 20)).toFloat(), 0f, null) } }
    File("build/screenshots").mkdirs()
    File("build/screenshots/live_wallpaper.png").outputStream().use { sheet.compress(Bitmap.CompressFormat.PNG, 100, it) }
    assertNotEquals("each part has its own color", parts[0].getPixel(5, 5), parts[2].getPixel(5, 5))
  }

  /** Android finds the service, only the system can bind to it, and its description parses. */
  @Test fun theWallpaperIsListedAndCanBeSet() {
    val services = context.packageManager.queryIntentServices(
      Intent("android.service.wallpaper.WallpaperService").setPackage(context.packageName),
      PackageManager.GET_META_DATA,
    )
    val service = services.single().serviceInfo
    assertEquals(PhraseWallpaperService::class.java.name, service.name)
    assertEquals("android.permission.BIND_WALLPAPER", service.permission)

    assertFalse(LiveWallpapers.isActive(context))
    val manager = WallpaperManager.getInstance(context)
    // What the system's own "Set wallpaper" button does; only the system holds this permission.
    shadowOf(context as Application).grantPermissions("android.permission.SET_WALLPAPER_COMPONENT")
    WallpaperManager::class.java.getMethod("setWallpaperComponent", ComponentName::class.java)
      .invoke(manager, LiveWallpapers.component(context))
    val info = manager.wallpaperInfo
    assertNotNull(info)
    assertEquals("Una frase que cambia con la hora del día.", info.loadDescription(context.packageManager).toString())
    assertTrue(LiveWallpapers.isActive(context))

    val intent = LiveWallpapers.setIntent(context)
    assertEquals(WallpaperManager.ACTION_CHANGE_LIVE_WALLPAPER, intent.action)
    @Suppress("DEPRECATION")
    assertEquals(
      LiveWallpapers.component(context),
      intent.getParcelableExtra<ComponentName>(WallpaperManager.EXTRA_LIVE_WALLPAPER_COMPONENT),
    )
  }
}
