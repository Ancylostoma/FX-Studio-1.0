package com.ancylostoma.raiz.data

import com.ancylostoma.raiz.data.db.HabitDao
import com.ancylostoma.raiz.data.db.HabitLog
import com.ancylostoma.raiz.data.db.TaskDao
import com.ancylostoma.raiz.data.db.TaskState
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import java.time.Clock
import java.time.LocalDate

/** Checked tasks and daily habits. Everything stays on the phone. */
class ProgressRepository(
  private val tasks: TaskDao,
  private val habits: HabitDao,
  private val clock: Clock,
) {
  val doneTaskIds: Flow<Set<String>> = tasks.observeDoneIds().map { it.toSet() }.distinctUntilChanged()

  suspend fun setTaskDone(taskId: String, done: Boolean) {
    tasks.upsert(TaskState(taskId, done, if (done) clock.millis() else null))
  }

  fun doneHabitIds(date: LocalDate): Flow<Set<String>> =
    habits.observeForDate(date).map { logs -> logs.filter { it.done }.map { it.habitId }.toSet() }.distinctUntilChanged()

  suspend fun setHabitDone(date: LocalDate, habitId: String, done: Boolean) {
    habits.upsert(HabitLog(date, habitId, done))
  }

  /** Checked habit ids per day, from [from] to [to] (weekly summary). */
  fun doneHabitsByDay(from: LocalDate, to: LocalDate): Flow<Map<LocalDate, Set<String>>> =
    habits.observeRange(from, to)
      .map { logs -> logs.filter { it.done }.groupBy({ it.date }, { it.habitId }).mapValues { it.value.toSet() } }
      .distinctUntilChanged()

  val firstHabitDay: Flow<LocalDate?> = habits.observeFirstDoneDate().distinctUntilChanged()
}
