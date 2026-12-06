package com.ancylostoma.raiz.ui

import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.viewModelScope
import app.cash.turbine.test
import com.ancylostoma.raiz.FakePhraseDao
import com.ancylostoma.raiz.TestAssets
import com.ancylostoma.raiz.data.PhraseRepository
import com.ancylostoma.raiz.data.prefs.Caregiver
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.domain.PhrasePicker
import com.ancylostoma.raiz.ui.phrases.PhrasesViewModel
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

/** The Frases list never contains `seguridad` phrases, and hides the masculine voice unless Papá. */
@OptIn(ExperimentalCoroutinesApi::class)
class PhrasesViewModelTest {

  @get:Rule val tmp = TemporaryFolder()

  @Before fun setUp() = Dispatchers.setMain(UnconfinedTestDispatcher())
  @After fun tearDown() = Dispatchers.resetMain()

  private suspend fun TestScope.build(caregiver: Caregiver): PhrasesViewModel {
    val prefs = UserPrefsRepository(
      PreferenceDataStoreFactory.create(scope = backgroundScope) { tmp.newFile("p.preferences_pb").also { it.delete() } },
    )
    prefs.completeOnboarding(LocalDate.parse("2025-09-06"), null, caregiver)
    val content = TestAssets.content()
    val repo = PhraseRepository(content, FakePhraseDao(), prefs, PhrasePicker(), Clock.systemUTC())
    return PhrasesViewModel(prefs, repo, { content.phrases }, SavedStateHandle())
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

  @Test fun dadSeesAllButTheCrisisPhrases() = runTest(UnconfinedTestDispatcher()) {
    val ids = visibleFor(Caregiver.DAD)
    assertEquals(106, ids.size)
    assertTrue(ids.none { it in setOf("f42", "f45", "f51", "f100") })
  }

  @Test fun momSeesNoMasculineVoice() = runTest(UnconfinedTestDispatcher()) {
    assertEquals(69, visibleFor(Caregiver.MOM).size)
  }
}
