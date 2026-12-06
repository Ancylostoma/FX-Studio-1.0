package com.ancylostoma.raiz

import com.ancylostoma.raiz.data.db.ChoreDao
import com.ancylostoma.raiz.data.db.CustomPhrase
import com.ancylostoma.raiz.data.db.FavoritePhrase
import com.ancylostoma.raiz.data.db.HabitDao
import com.ancylostoma.raiz.data.db.HabitLog
import com.ancylostoma.raiz.data.db.PhraseDao
import com.ancylostoma.raiz.data.db.Review
import com.ancylostoma.raiz.data.db.ReviewDao
import com.ancylostoma.raiz.data.db.ShownPhrase
import com.ancylostoma.raiz.data.db.TaskDao
import com.ancylostoma.raiz.data.db.TaskState
import com.ancylostoma.raiz.data.db.WeeklyChore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import java.time.LocalDate

/** In-memory stand-ins for the Room DAOs, for JVM tests. Room itself is covered by the instrumented test. */
class FakeTaskDao : TaskDao {
  val rows = MutableStateFlow<Map<String, TaskState>>(emptyMap())
  override fun observeDoneIds(): Flow<List<String>> = rows.map { m -> m.values.filter { it.done }.map { it.taskId } }
  override suspend fun upsert(state: TaskState) = rows.update { it + (state.taskId to state) }
}

class FakeHabitDao : HabitDao {
  val rows = MutableStateFlow<Map<Pair<LocalDate, String>, HabitLog>>(emptyMap())
  override fun observeForDate(date: LocalDate): Flow<List<HabitLog>> = rows.map { m -> m.values.filter { it.date == date } }
  override fun observeRange(from: LocalDate, to: LocalDate): Flow<List<HabitLog>> =
    rows.map { m -> m.values.filter { !it.date.isBefore(from) && !it.date.isAfter(to) } }
  override fun observeFirstDoneDate(): Flow<LocalDate?> = rows.map { m -> m.values.filter { it.done }.minOfOrNull { it.date } }
  override suspend fun upsert(log: HabitLog) = rows.update { it + ((log.date to log.habitId) to log) }
}

class FakeChoreDao : ChoreDao {
  val rows = MutableStateFlow<Map<LocalDate, WeeklyChore>>(emptyMap())
  override fun observePending(): Flow<WeeklyChore?> =
    rows.map { m -> m.values.filter { !it.done }.maxByOrNull { it.weekStart } }
  override fun observeWeek(weekStart: LocalDate): Flow<WeeklyChore?> = rows.map { it[weekStart] }
  override suspend fun upsert(chore: WeeklyChore) = rows.update { it + (chore.weekStart to chore) }
  override suspend fun deletePending() = rows.update { m -> m.filterValues { it.done } }
}

class FakePhraseDao : PhraseDao {
  val favorites = MutableStateFlow<Set<String>>(emptySet())
  val custom = MutableStateFlow<List<CustomPhrase>>(emptyList())
  val shown = mutableListOf<ShownPhrase>()

  override fun observeFavoriteIds(): Flow<List<String>> = favorites.map { it.toList() }
  override suspend fun addFavorite(favorite: FavoritePhrase) = favorites.update { it + favorite.phraseId }
  override suspend fun removeFavorite(phraseId: String) = favorites.update { it - phraseId }
  override suspend fun isFavorite(phraseId: String) = phraseId in favorites.value
  override fun observeCustom(): Flow<List<CustomPhrase>> = custom
  override suspend fun getCustom(): List<CustomPhrase> = custom.value
  override suspend fun insertCustom(phrase: CustomPhrase): Long {
    val id = (custom.value.maxOfOrNull { it.id } ?: 0) + 1
    custom.update { it + phrase.copy(id = id) }
    return id
  }
  override suspend fun deleteCustom(id: Long) = custom.update { list -> list.filterNot { it.id == id } }
  override suspend fun recordShown(shown: ShownPhrase) { this.shown += shown }
  override suspend fun recentlyShown(limit: Int): List<String> =
    shown.sortedByDescending { it.shownAt }.take(limit).map { it.phraseId }
  override suspend fun trimShown(keep: Int) {
    val kept = shown.sortedByDescending { it.shownAt }.take(keep)
    shown.retainAll(kept.toSet())
  }
}

class FakeReviewDao : ReviewDao {
  val rows = MutableStateFlow<List<Review>>(emptyList())
  override fun observeAll(): Flow<List<Review>> = rows.map { list -> list.sortedWith(compareByDescending<Review> { it.date }.thenByDescending { it.id }) }
  override suspend fun insert(review: Review): Long {
    val id = (rows.value.maxOfOrNull { it.id } ?: 0) + 1
    rows.update { it + review.copy(id = id) }
    return id
  }
}

