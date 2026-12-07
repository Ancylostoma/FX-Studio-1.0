package com.ancylostoma.raiz.ui

import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import app.cash.turbine.ReceiveTurbine
import app.cash.turbine.test
import com.ancylostoma.raiz.FakeHabitDao
import com.ancylostoma.raiz.FakePhraseDao
import com.ancylostoma.raiz.FakeTaskDao
import com.ancylostoma.raiz.TestAssets
import com.ancylostoma.raiz.FakeChoreDao
import com.ancylostoma.raiz.data.CoupleRepository
import com.ancylostoma.raiz.data.PhraseRepository
import com.ancylostoma.raiz.data.db.HabitLog
import com.ancylostoma.raiz.domain.WeekSummary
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
import kotlinx.coroutines.flow.first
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

  private val today = LocalDate.parse("2026-12-06") // a Sunday
  private val tasks = FakeTaskDao()
  private val habits = FakeHabitDao()
  private val phraseDao = FakePhraseDao()
  private val chores = FakeChoreDao()

  private fun clockAt(day: LocalDate) = Clock.fixed(LocalDateTime.of(day, java.time.LocalTime.of(9, 0)).toInstant(ZoneOffset.UTC), ZoneOffset.UTC)

  @Before fun setUp() = Dispatchers.setMain(UnconfinedTestDispatcher())
  @After fun tearDown() = Dispatchers.resetMain()

  /** Saves the onboarding first, as the app does: Today only exists after it. */
  private suspend fun TestScope.build(
    name: String?,
    caregiver: Caregiver,
    day: LocalDate = today,
    months: Long = 15,
    microphone: Boolean = false,
  ): TodayViewModel {
    val clock = clockAt(day)
    val store = PreferenceDataStoreFactory.create(scope = backgroundScope) { java.io.File(tmp.newFolder(), "s.preferences_pb") }
    val prefs = UserPrefsRepository(store)
    prefs.completeOnboarding(day.minusMonths(months), name, caregiver)
    val content = TestAssets.content()
    val resolver = StageResolver(content.plan)
    val progress = ProgressRepository(tasks, habits, clock)
    val phrases = PhraseRepository(content, phraseDao, prefs, ScreenPrefsRepository(store), PhrasePicker(Random(1)), clock)
    return TodayViewModel(prefs, progress, phrases, CoupleRepository(chores), { resolver }, clock, microphone)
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

  /** "Ida y vuelta" is offered while the child learns to talk, and only with a microphone. */
  @Test fun talkCardForYoungChildrenOnPhonesWithAMicrophone() = runTest(UnconfinedTestDispatcher()) {
    suspend fun showTalk(months: Long, microphone: Boolean): Boolean {
      val vm = build("Sofía", Caregiver.DAD, months = months, microphone = microphone)
      val shown = vm.state.first { it.age != null }.showTalk
      vm.viewModelScope.coroutineContext.job.cancelAndJoin()
      return shown
    }
    assertTrue(showTalk(15, microphone = true))
    assertTrue(showTalk(71, microphone = true))
    assertFalse("school age", showTalk(72, microphone = true))
    assertFalse("a tablet without a microphone", showTalk(15, microphone = false))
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

  @Test fun weeklySummaryCountsDaysWithMostHabits() = runTest(UnconfinedTestDispatcher()) {
    // 6 of 10 habits (60 %) on 5 of the last 7 days; 5 of 10 on another day does not count.
    (0L..4L).forEach { d -> (1..6).forEach { habits.upsert(HabitLog(today.minusDays(d), "h$it", true)) } }
    (1..5).forEach { habits.upsert(HabitLog(today.minusDays(5), "h$it", true)) }
    val vm = build(null, Caregiver.DAD)
    vm.state.test {
      val s = awaitUntil { it.week != null && it.habits.isNotEmpty() }
      assertEquals(WeekSummary(goodDays = 5, days = 6), s.week) // first use was 5 days ago
      cancelAndIgnoreRemainingEvents()
    }
    vm.viewModelScope.coroutineContext.job.cancelAndJoin()
  }

  @Test fun wednesdayAsksAndTheChoreStaysUntilDone() = runTest(UnconfinedTestDispatcher()) {
    val wednesday = LocalDate.parse("2026-12-09")
    val vm = build(null, Caregiver.DAD, day = wednesday)
    vm.state.test {
      val s = awaitUntil { !it.loading && it.couple.coupleDay }
      assertEquals(null, s.couple.pending)
      var saved: Boolean? = null
      vm.chooseChore("  Los baños   de la noche ") { saved = it }
      assertEquals("Los baños de la noche", awaitUntil { it.couple.pending != null }.couple.pending!!.text)
      assertEquals(true, saved)
      cancelAndIgnoreRemainingEvents()
    }
    vm.viewModelScope.coroutineContext.job.cancelAndJoin()

    // Friday: no Wednesday section, but the chore is still there until it is marked done.
    val friday = build(null, Caregiver.MOM, day = wednesday.plusDays(2))
    friday.state.test {
      val s = awaitUntil { !it.loading && it.couple.pending != null }
      assertFalse(s.couple.coupleDay)
      friday.setChoreDone(s.couple.pending!!, true)
      awaitUntil { it.couple.pending == null }
      cancelAndIgnoreRemainingEvents()
    }
    friday.viewModelScope.coroutineContext.job.cancelAndJoin()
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
