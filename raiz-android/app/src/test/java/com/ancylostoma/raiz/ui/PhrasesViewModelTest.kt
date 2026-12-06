package com.ancylostoma.raiz.ui

import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.viewModelScope
import app.cash.turbine.test
import com.ancylostoma.raiz.FakePhraseDao
import com.ancylostoma.raiz.TestAssets
import com.ancylostoma.raiz.data.PhraseRepository
import com.ancylostoma.raiz.data.prefs.Caregiver
import com.ancylostoma.raiz.data.prefs.ScreenPrefsRepository
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.domain.PhrasePicker
import com.ancylostoma.raiz.ui.phrases.FILTER_MINE
import com.ancylostoma.raiz.ui.phrases.PhraseMessage
import com.ancylostoma.raiz.ui.phrases.PhraseScreenActions
import com.ancylostoma.raiz.ui.phrases.PhrasesViewModel
import com.ancylostoma.raiz.wallpaper.ApplyResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.job
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.time.Clock
import java.time.LocalDate

/** Records what the Frases tab asked for; the result is set per test. */
private class FakeActions(var apply: ApplyResult, var widgetPlaced: Boolean) : PhraseScreenActions {
  val wallpaper = mutableListOf<String>()
  val pinned = mutableListOf<String>()
  override suspend fun useAsWallpaper(phraseId: String): ApplyResult = apply.also { wallpaper += phraseId }
  override suspend fun pinToWidget(phraseId: String): Boolean = widgetPlaced.also { pinned += phraseId }
}

/** The Frases list hides `seguridad` phrases and the masculine voice unless Papá; own phrases and actions. */
@OptIn(ExperimentalCoroutinesApi::class)
class PhrasesViewModelTest {

  @get:Rule val tmp = TemporaryFolder()

  @Before fun setUp() = Dispatchers.setMain(UnconfinedTestDispatcher())
  @After fun tearDown() = Dispatchers.resetMain()

  private val actions = FakeActions(ApplyResult(null, home = true, lock = true), widgetPlaced = true)

  private suspend fun TestScope.build(caregiver: Caregiver): PhrasesViewModel {
    val store = PreferenceDataStoreFactory.create(scope = backgroundScope) { tmp.newFile("p.preferences_pb").also { it.delete() } }
    val prefs = UserPrefsRepository(store)
    prefs.completeOnboarding(LocalDate.parse("2025-09-06"), null, caregiver)
    val content = TestAssets.content()
    val repo = PhraseRepository(content, FakePhraseDao(), prefs, ScreenPrefsRepository(store), PhrasePicker(), Clock.systemUTC())
    return PhrasesViewModel(prefs, repo, { content.phrases }, actions, SavedStateHandle())
  }

  private suspend fun TestScope.visibleFor(caregiver: Caregiver): List<String> {
    val vm = build(caregiver)
    var ids = emptyList<String>()
    vm.state.test {
      while (ids.isEmpty()) ids = awaitItem().phrases.map { it.id }
      cancelAndIgnoreRemainingEvents()
    }
    vm.viewModelScope.coroutineContext.job.cancelAndJoin()
    return ids
  }

  @Test fun dadSeesEveryPhrase() = runTest(UnconfinedTestDispatcher()) {
    assertEquals(123, visibleFor(Caregiver.DAD).size)
  }

  @Test fun momSeesNoMasculineVoice() = runTest(UnconfinedTestDispatcher()) {
    assertEquals(79, visibleFor(Caregiver.MOM).size)
  }

  @Test fun ownPhrasesHaveTheirOwnFilter() = runTest(UnconfinedTestDispatcher()) {
    val vm = build(Caregiver.DAD)
    vm.messages.test {
      var saved: Boolean? = null
      vm.addCustom("  Hoy   llego temprano a cenar  ") { saved = it }
      assertEquals(true, saved)
      assertEquals(PhraseMessage.SAVED, awaitItem())
      vm.addCustom("x".repeat(141)) { saved = it }
      assertEquals(false, saved) // too long: the dialog stays open, nothing saved
      cancelAndIgnoreRemainingEvents()
    }
    vm.setFilter(FILTER_MINE)
    vm.state.test {
      var mine = awaitItem().phrases
      while (mine.size != 1 || mine.any { !it.custom }) mine = awaitItem().phrases
      assertEquals("Hoy llego temprano a cenar", mine.single().text)
      cancelAndIgnoreRemainingEvents()
    }
    vm.setFilter("disciplina")
    vm.state.test {
      var list = awaitItem().phrases
      while (list.isEmpty() || list.any { it.category != "disciplina" }) list = awaitItem().phrases
      assertTrue(list.none { it.custom })
      cancelAndIgnoreRemainingEvents()
    }
    vm.viewModelScope.coroutineContext.job.cancelAndJoin()
  }

  @Test fun phraseActionsReportWhatHappened() = runTest(UnconfinedTestDispatcher()) {
    val vm = build(Caregiver.DAD)
    vm.messages.test {
      vm.useAsWallpaper("f90")
      assertEquals(PhraseMessage.WALLPAPER_SET, awaitItem())
      actions.apply = ApplyResult(null, home = true, lock = false)
      vm.useAsWallpaper("f90")
      assertEquals(PhraseMessage.WALLPAPER_LOCK_FAILED, awaitItem())
      actions.apply = ApplyResult(null, home = false, lock = false)
      vm.useAsWallpaper("f90")
      assertEquals(PhraseMessage.WALLPAPER_FAILED, awaitItem())
      vm.pinToWidget("f110")
      assertEquals(PhraseMessage.PINNED, awaitItem())
      actions.widgetPlaced = false
      vm.pinToWidget("f110")
      assertEquals(PhraseMessage.PINNED_NO_WIDGET, awaitItem())
      cancelAndIgnoreRemainingEvents()
    }
    assertEquals(listOf("f90", "f90", "f90"), actions.wallpaper)
    assertEquals(listOf("f110", "f110"), actions.pinned)
    vm.viewModelScope.coroutineContext.job.cancelAndJoin()
  }
}
