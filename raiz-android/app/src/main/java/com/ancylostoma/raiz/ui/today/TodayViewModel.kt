package com.ancylostoma.raiz.ui.today

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.ancylostoma.raiz.data.CoupleRepository
import com.ancylostoma.raiz.data.PhraseRepository
import com.ancylostoma.raiz.data.ProgressRepository
import com.ancylostoma.raiz.data.db.WeeklyChore
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.domain.Age
import com.ancylostoma.raiz.domain.AgeCalculator
import com.ancylostoma.raiz.domain.BlockTask
import com.ancylostoma.raiz.domain.DailyHabit
import com.ancylostoma.raiz.domain.PhraseCandidate
import com.ancylostoma.raiz.domain.PlanPosition
import com.ancylostoma.raiz.domain.StageResolver
import com.ancylostoma.raiz.domain.WeekSummary
import com.ancylostoma.raiz.domain.WeeklySummary
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.Clock
import java.time.LocalDate
import java.time.LocalTime

/** Header greeting: morning 5–11, afternoon 12–19, night otherwise. */
enum class Greeting {
  MORNING, AFTERNOON, NIGHT;

  companion object {
    fun fromHour(hour: Int): Greeting = when (hour) {
      in 5..11 -> MORNING
      in 12..19 -> AFTERNOON
      else -> NIGHT
    }
  }
}

/** The husband part (SPEC 6.9, reduced): Wednesday section and the weekly chore. */
data class CoupleState(
  /** Wednesday: show the folded "Para tu pareja" section. */
  val coupleDay: Boolean = false,
  /** Chore not done yet, from this week or an earlier one. */
  val pending: WeeklyChore? = null,
  /** This week's chore if it is already done. */
  val doneThisWeek: WeeklyChore? = null,
)

data class TodayUiState(
  val loading: Boolean = true,
  val date: LocalDate? = null,
  val greeting: Greeting = Greeting.MORNING,
  val phrase: PhraseCandidate? = null,
  val phraseIsFavorite: Boolean = false,
  val childName: String? = null,
  val age: Age? = null,
  val position: PlanPosition? = null,
  val firstMonth: Int = 0,
  val habits: List<DailyHabit> = emptyList(),
  val doneHabitIds: Set<String> = emptySet(),
  val nextTasks: List<BlockTask> = emptyList(),
  val todayBlocksComplete: Boolean = false,
  val earlierTasks: List<BlockTask> = emptyList(),
  val week: WeekSummary? = null,
  val couple: CoupleState = CoupleState(),
  /** "Ida y vuelta": the phone has a microphone and the child is still learning to talk. */
  val showTalk: Boolean = false,
)

@OptIn(ExperimentalCoroutinesApi::class)
class TodayViewModel(
  private val prefs: UserPrefsRepository,
  private val progress: ProgressRepository,
  private val phrases: PhraseRepository,
  private val couple: CoupleRepository,
  private val resolverProvider: () -> StageResolver,
  private val clock: Clock,
  private val hasMicrophone: Boolean = false,
) : ViewModel() {

  private val today = MutableStateFlow(LocalDate.now(clock))
  private val greeting = MutableStateFlow(Greeting.fromHour(LocalTime.now(clock).hour))
  private val phrase = MutableStateFlow<PhraseCandidate?>(null)

  private data class Plan(
    val name: String?,
    val age: Age?,
    val position: PlanPosition?,
    val firstMonth: Int,
    val habits: List<DailyHabit>,
    val nextTasks: List<BlockTask>,
    val complete: Boolean,
    val earlier: List<BlockTask>,
  )

  private val planPart = combine(prefs.settings, today, progress.doneTaskIds) { s, day, done ->
    val resolver = resolverProvider()
    val birth = s.birthDate
    if (birth == null) {
      Plan(s.childName, null, null, resolver.firstMonth, emptyList(), emptyList(), false, emptyList())
    } else {
      val age = AgeCalculator.age(birth, day)
      val months = age.totalMonths
      val blocks = resolver.blocksForToday(months)
      Plan(
        name = s.childName,
        age = age,
        position = resolver.position(months),
        firstMonth = resolver.firstMonth,
        habits = resolver.dailyHabits(months),
        nextTasks = resolver.nextTasks(months, done),
        complete = blocks.isNotEmpty() && blocks.all { b -> b.tasks.all { it.id in done } },
        earlier = resolver.pendingEarlierTasks(months, done),
      )
    }
  }.flowOn(Dispatchers.Default) // first access parses the plan JSON

  private val doneHabits = today.flatMapLatest { progress.doneHabitIds(it) }

  private val phrasePart = combine(phrase, phrases.favoriteIds) { p, favs -> p to (p != null && p.id in favs) }

  private val header = combine(today, greeting) { d, g -> d to g }

  private val weekPart = combine(
    today.flatMapLatest { progress.doneHabitsByDay(it.minusDays(WeeklySummary.WINDOW - 1L), it) },
    progress.firstHabitDay,
  ) { byDay, first -> byDay to first }

  private val couplePart = combine(
    today.flatMapLatest { day -> couple.week(day).map { day to it } },
    couple.pending,
  ) { (day, week), pending ->
    CoupleState(
      coupleDay = CoupleRepository.isCoupleDay(day),
      pending = pending,
      doneThisWeek = week?.takeIf { it.done },
    )
  }

  private val extras = combine(weekPart, couplePart) { w, c -> w to c }

  val state: StateFlow<TodayUiState> = combine(planPart, doneHabits, phrasePart, header, extras) { plan, habitsDone, (p, fav), (day, greet), extra ->
    val (week, coupleState) = extra
    val (byDay, firstUse) = week
    TodayUiState(
      loading = false,
      date = day,
      greeting = greet,
      phrase = p,
      phraseIsFavorite = fav,
      childName = plan.name,
      age = plan.age,
      position = plan.position,
      firstMonth = plan.firstMonth,
      habits = plan.habits,
      doneHabitIds = habitsDone,
      nextTasks = plan.nextTasks,
      todayBlocksComplete = plan.complete,
      earlierTasks = plan.earlier,
      week = WeeklySummary.compute(day, plan.habits.map { it.id }, byDay, firstUse),
      couple = coupleState,
      showTalk = hasMicrophone && plan.age != null && plan.age.totalMonths < TALK_UNTIL_MONTHS,
    )
  }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), TodayUiState())

  init {
    // New phrase each day, and again if who uses the app changes (voice filter).
    viewModelScope.launch {
      combine(today, prefs.settings.map { it.caregiver }.distinctUntilChanged()) { d, c -> d to c }
        .collect { phrase.value = phrases.phraseOfTheDay() }
    }
  }

  /** Called on resume: the app can stay open past midnight. */
  fun refreshDate() {
    today.value = LocalDate.now(clock)
    greeting.value = Greeting.fromHour(LocalTime.now(clock).hour)
  }

  fun otherPhrase() {
    viewModelScope.launch { phrases.nextPhrase(phrase.value?.id)?.let { phrase.value = it } }
  }

  fun toggleFavorite() {
    val id = phrase.value?.id ?: return
    viewModelScope.launch { phrases.toggleFavorite(id) }
  }

  fun setHabit(habitId: String, done: Boolean) {
    viewModelScope.launch { progress.setHabitDone(today.value, habitId, done) }
  }

  fun setTask(taskId: String, done: Boolean) {
    viewModelScope.launch { progress.setTaskDone(taskId, done) }
  }

  /** Picks this week's chore; [onDone] gets false if the text is blank or too long. */
  fun chooseChore(text: String, onDone: (Boolean) -> Unit = {}) {
    viewModelScope.launch { onDone(couple.choose(text, today.value)) }
  }

  fun setChoreDone(chore: WeeklyChore, done: Boolean) {
    viewModelScope.launch { couple.setDone(chore, done) }
  }

  companion object {
    /** The research on conversational turns is about the first years; after six it is school talk. */
    const val TALK_UNTIL_MONTHS = 72
  }
}
