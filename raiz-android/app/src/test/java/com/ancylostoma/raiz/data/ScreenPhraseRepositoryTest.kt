package com.ancylostoma.raiz.data

import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import com.ancylostoma.raiz.FakePhraseDao
import com.ancylostoma.raiz.TestAssets
import com.ancylostoma.raiz.data.prefs.Caregiver
import com.ancylostoma.raiz.data.prefs.ScreenPrefsRepository
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.domain.PhrasePicker
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.time.Clock
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import kotlin.random.Random

@OptIn(ExperimentalCoroutinesApi::class)
class ScreenPhraseRepositoryTest {

  @get:Rule val tmp = TemporaryFolder()

  private class Setup(val phrases: PhraseRepository, val screens: ScreenPhraseRepository, val screen: ScreenPrefsRepository, val dao: FakePhraseDao)

  private suspend fun TestScope.setup(): Setup {
    val store = PreferenceDataStoreFactory.create(scope = backgroundScope) { tmp.newFile("s.preferences_pb").also { it.delete() } }
    val prefs = UserPrefsRepository(store)
    prefs.completeOnboarding(LocalDate.parse("2025-09-06"), null, Caregiver.DAD)
    val screen = ScreenPrefsRepository(store)
    val dao = FakePhraseDao()
    val clock = Clock.fixed(Instant.parse("2026-12-06T15:00:00Z"), ZoneOffset.UTC)
    val phrases = PhraseRepository(TestAssets.content(), dao, prefs, screen, PhrasePicker(Random(7)), clock)
    return Setup(phrases, ScreenPhraseRepository(phrases, screen), screen, dao)
  }

  @Test fun otraChangesTheWidgetPhraseAndUnpins() = runTest(UnconfinedTestDispatcher()) {
    val s = setup()
    val first = s.screens.widgetPhrase()!!
    assertEquals("the same phrase until something changes it", first.id, s.screens.widgetPhrase()!!.id)
    s.screens.pinToWidget(first.id)
    val other = s.screens.widgetOther()!!
    assertNotEquals(first.id, other.id)
    assertFalse(s.screen.widget.first().pinned)
  }

  @Test fun pinnedWidgetSurvivesTheRefresh() = runTest(UnconfinedTestDispatcher()) {
    val s = setup()
    s.screens.pinToWidget("f110")
    repeat(5) { assertEquals("f110", s.screens.widgetRotate()!!.id) }
    s.screen.setWidgetPhrase("f110", pinned = false)
    assertNotEquals("f110", s.screens.widgetRotate()!!.id)
  }

  @Test fun wallpaperRespectsDiscreetMode() = runTest(UnconfinedTestDispatcher()) {
    val s = setup()
    val picked = (1..60).mapNotNull { s.screens.wallpaperNext() }
    assertTrue(picked.none { it.category in PhrasePicker.DISCREET_EXCLUDED })
    // Chosen by hand from Frases, a private phrase is allowed.
    assertEquals("f90", s.screens.useForWallpaper("f90")!!.id)
    assertEquals("f90", s.screens.wallpaperPhrase()!!.id)
  }

  @Test fun ownPhrasesAreSavedTrimmedAndLimited() = runTest(UnconfinedTestDispatcher()) {
    val s = setup()
    assertTrue(s.phrases.addCustom("  Hoy   voy a escuchar más.  "))
    assertFalse(s.phrases.addCustom("   "))
    assertFalse(s.phrases.addCustom("x".repeat(PhraseRepository.MAX_CUSTOM_LENGTH + 1)))
    val mine = s.phrases.customPhrases.first()
    assertEquals(listOf("Hoy voy a escuchar más."), mine.map { it.text })
    s.phrases.toggleFavorite(mine[0].id)
    s.phrases.deleteCustom(mine[0].id)
    assertTrue(s.phrases.customPhrases.first().isEmpty())
    assertFalse("its favorite goes too", mine[0].id in s.dao.favorites.value)
  }

  @Test fun onlyOwnPhrasesActiveWithNoneWrittenFallsBackToAll() = runTest(UnconfinedTestDispatcher()) {
    val s = setup()
    s.screen.setActiveCategories(emptySet())
    s.screen.setIncludeCustom(true)
    assertNotNull(s.screens.widgetOther())
    // Once there is one, it is the only phrase that matches the settings.
    s.phrases.addCustom("Mi frase.")
    assertEquals("Mi frase.", s.screens.widgetOther()?.text)
  }
}
