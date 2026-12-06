package com.ancylostoma.raiz.wallpaper

import android.app.WallpaperManager
import android.content.Context
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.test.core.app.ApplicationProvider
import com.ancylostoma.raiz.FakePhraseDao
import com.ancylostoma.raiz.TestAssets
import com.ancylostoma.raiz.data.PhraseRepository
import com.ancylostoma.raiz.data.ScreenPhraseRepository
import com.ancylostoma.raiz.data.prefs.Caregiver
import com.ancylostoma.raiz.data.prefs.ScreenPrefsRepository
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.data.prefs.WallpaperTarget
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
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowWallpaperManager
import java.time.Clock
import kotlin.random.Random

/** Acceptance (SPEC 7.2): "Aplicar ahora" changes the wallpaper, on the screens chosen. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class WallpaperControllerTest {

  @get:Rule val tmp = TemporaryFolder()

  private val context = ApplicationProvider.getApplicationContext<Context>()
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private lateinit var screen: ScreenPrefsRepository
  private lateinit var screens: ScreenPhraseRepository
  private lateinit var controller: WallpaperController

  @Before fun setUp() = runBlocking {
    ShadowWallpaperManager.reset()
    val store = PreferenceDataStoreFactory.create(scope = scope) { tmp.newFile("w.preferences_pb").also { it.delete() } }
    val prefs = UserPrefsRepository(store)
    prefs.completeOnboarding(java.time.LocalDate.parse("2025-09-06"), null, Caregiver.DAD)
    screen = ScreenPrefsRepository(store)
    val phrases = PhraseRepository(TestAssets.content(), FakePhraseDao(), prefs, screen, PhrasePicker(Random(3)), Clock.systemUTC())
    screens = ScreenPhraseRepository(phrases, screen)
    controller = WallpaperController(context, screens, screen)
  }

  @After fun tearDown() = scope.cancel()

  private val wallpapers get() = shadowOf(WallpaperManager.getInstance(context))

  @Test fun applyNowSetsHomeAndLock() = runBlocking {
    val result = controller.applyNow()
    assertTrue(result.anyApplied)
    assertFalse(result.lockFailed)
    val home = wallpapers.getBitmap(WallpaperManager.FLAG_SYSTEM)
    assertNotNull(home)
    assertNotNull(wallpapers.getBitmap(WallpaperManager.FLAG_LOCK))
    val (w, h) = controller.screenSize()
    assertEquals(w, home!!.width)
    assertEquals(h, home.height)
    assertEquals("the preview phrase is the one applied", screen.wallpaper.first().phraseId, result.phrase!!.id)
  }

  @Test fun homeOnlyLeavesTheLockScreenAlone() = runBlocking {
    screen.setWallpaperTarget(WallpaperTarget.HOME)
    val result = controller.applyNow()
    assertEquals(true, result.home)
    assertNull(result.lock)
    assertNull(wallpapers.getBitmap(WallpaperManager.FLAG_LOCK))
  }

  @Test fun rotationMovesToAnotherPhrase() = runBlocking {
    val first = controller.applyNow().phrase!!
    val next = controller.rotate().phrase!!
    assertNotEquals(first.id, next.id)
    assertEquals(next.id, screen.wallpaper.first().phraseId)
  }

  @Test fun previewKeepsTheScreenShape() = runBlocking {
    val phrase = screens.wallpaperPhrase()!!
    val preview = controller.preview(phrase, screen.wallpaper.first(), maxWidth = 270)
    val (w, h) = controller.screenSize()
    assertTrue(preview.width <= 270)
    assertEquals(h.toFloat() / w, preview.height.toFloat() / preview.width, 0.02f)
  }
}
