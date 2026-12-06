package com.ancylostoma.raiz.ui

import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import app.cash.turbine.ReceiveTurbine
import app.cash.turbine.test
import com.ancylostoma.raiz.FakeHabitDao
import com.ancylostoma.raiz.FakePhraseDao
import com.ancylostoma.raiz.FakeTaskDao
import com.ancylostoma.raiz.TestAssets
import com.ancylostoma.raiz.data.PhraseRepository
import com.ancylostoma.raiz.data.ProgressRepository
import com.ancylostoma.raiz.data.prefs.Caregiver
import com.ancylostoma.raiz.data.prefs.ScreenPrefsRepository
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.domain.PhrasePicker
import com.ancylostoma.raiz.domain.PlanPosition
import com.ancylostoma.raiz.domain.StageResolver
import com.ancylostoma.raiz.ui.today.Greeting
import com.ancylostoma.raiz.ui.today.TodayUiState
import com.ancylostoma.raiz.ui.today.TodayViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.job
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.time.Clock
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneOffset
import kotlin.random.Random

/** Phase 1 acceptance at the state level: a 15-month-old gets the right habits and tasks on Today. */
@OptIn(ExperimentalCoroutinesApi::class)
class TodayViewModelTest {

  @get:Rule val tmp = TemporaryFolder()

  private val today = LocalDate.parse("2026-12-06")
  private val clock = Clock.fixed(LocalDateTime.of(today, java.time.LocalTime.of(9, 0)).toInstant(ZoneOffset.UTC), ZoneOffset.UTC)
  private val tasks = FakeTaskDao()
  private val habits = FakeHabitDao()
  private val phraseDao = FakePhraseDao()

  @Before fun setUp() = Dispatchers.setMain(UnconfinedTestDispatcher())
  @After fun tearDown() = Dispatchers.resetMain()

  /** Saves the onboarding first, as the app does: Today only exists after it. */
  private suspend fun TestScope.build(name: String?, caregiver: Caregiver): TodayViewModel {
    val store = PreferenceDataStoreFactory.create(scope = backgroundScope) { tmp.newFile("s.preferences_pb").also { it.delete() } }
    val prefs = UserPrefsRepository(store)
    prefs.completeOnboarding(today.minusMonths(15), name, caregiver)
    val content = TestAssets.content()
    val resolver = StageResolver(content.plan)
    val progress = ProgressRepository(tasks, habits, clock)
    val phrases = PhraseRepository(content, phraseDao, prefs, ScreenPrefsRepository(store), PhrasePicker(Random(1)), clock)
    return TodayViewModel(prefs, progress, phrases, { resolver }, clock)
  }

  private suspend fun ReceiveTurbine<TodayUiState>.awaitUntil(predicate: (TodayUiState) -> Boolean): TodayUiState {
    while (true) {
      val s = awaitItem()
      if (predicate(s)) return s
    }
  }

  @Test fun fifteenMonthsShowsCoreHabitsAndFirstTasks() = runTest(UnconfinedTestDispatcher()) {
    val vm = build("Sofía", Caregiver.DAD)

    vm.state.test {
      val s = awaitUntil { it.age != null && it.phrase != null }
      assertEquals(15, s.age!!.totalMonths)
      assertEquals(today, s.date)
      assertEquals("9:00 is morning", Greeting.MORNING, s.greeting)
      assertEquals("Sofía", s.childName)
      val pos = s.position as PlanPosition.InPlan
      assertEquals("e1", pos.stage.id)
      assertEquals((1..10).map { "h$it" }, s.habits.map { it.id })
      assertEquals(listOf("e1-b1-t1", "e1-b1-t2", "e1-b1-t3"), s.nextTasks.map { it.task.id })
      assertTrue(s.earlierTasks.isEmpty())
      assertFalse(s.phrase!!.safety)

      // Checking a task brings the next one up; checking a habit marks it done today.
      vm.setTask("e1-b1-t1", true)
      vm.setHabit("h2", true)
      val after = awaitUntil { it.nextTasks.first().task.id == "e1-b1-t2" && "h2" in it.doneHabitIds }
      assertEquals(listOf("e1-b1-t2", "e1-b1-t3", "e1-b1-t4"), after.nextTasks.map { it.task.id })
      cancelAndIgnoreRemainingEvents()
    }
    vm.viewModelScope.coroutineContext.job.cancelAndJoin()
  }

  @Test fun otraChangesThePhraseAndGuardarSavesIt() = runTest(UnconfinedTestDispatcher()) {
    val vm = build(null, Caregiver.MOM)

    vm.state.test {
      val first = awaitUntil { it.phrase != null }.phrase!!
      assertFalse("not Papá: no masculine voice", first.masculine)
      vm.otherPhrase()
      val second = awaitUntil { it.phrase != null && it.phrase.id != first.id }.phrase
      assertNotNull(second)
      vm.toggleFavorite()
      awaitUntil { it.phraseIsFavorite }
      cancelAndIgnoreRemainingEvents()
    }
    vm.viewModelScope.coroutineContext.job.cancelAndJoin()
  }

  @Test fun greetingByHour() {
    assertEquals(Greeting.NIGHT, Greeting.fromHour(4))
    assertEquals(Greeting.MORNING, Greeting.fromHour(5))
    assertEquals(Greeting.MORNING, Greeting.fromHour(11))
    assertEquals(Greeting.AFTERNOON, Greeting.fromHour(12))
    assertEquals(Greeting.AFTERNOON, Greeting.fromHour(19))
    assertEquals(Greeting.NIGHT, Greeting.fromHour(20))
  }
}
