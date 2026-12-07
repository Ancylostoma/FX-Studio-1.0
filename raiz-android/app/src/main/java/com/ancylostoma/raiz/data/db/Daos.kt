package com.ancylostoma.raiz.data.db

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Transaction
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow
import java.time.LocalDate

@Dao
interface TaskDao {
  @Query("SELECT taskId FROM task_state WHERE done = 1")
  fun observeDoneIds(): Flow<List<String>>

  @Upsert
  suspend fun upsert(state: TaskState)
}

@Dao
interface HabitDao {
  @Query("SELECT * FROM habit_log WHERE date = :date")
  fun observeForDate(date: LocalDate): Flow<List<HabitLog>>

  @Query("SELECT * FROM habit_log WHERE date BETWEEN :from AND :to")
  fun observeRange(from: LocalDate, to: LocalDate): Flow<List<HabitLog>>

  /** The first day a habit was checked: the weekly summary does not count days before the app was used. */
  @Query("SELECT MIN(date) FROM habit_log WHERE done = 1")
  fun observeFirstDoneDate(): Flow<LocalDate?>

  @Upsert
  suspend fun upsert(log: HabitLog)
}

@Dao
interface PhraseDao {
  @Query("SELECT phraseId FROM favorite_phrase")
  fun observeFavoriteIds(): Flow<List<String>>

  @Insert
  suspend fun addFavorite(favorite: FavoritePhrase)

  @Query("DELETE FROM favorite_phrase WHERE phraseId = :phraseId")
  suspend fun removeFavorite(phraseId: String)

  @Query("SELECT EXISTS(SELECT 1 FROM favorite_phrase WHERE phraseId = :phraseId)")
  suspend fun isFavorite(phraseId: String): Boolean

  @Query("SELECT * FROM custom_phrase ORDER BY id")
  fun observeCustom(): Flow<List<CustomPhrase>>

  @Query("SELECT * FROM custom_phrase ORDER BY id")
  suspend fun getCustom(): List<CustomPhrase>

  @Insert
  suspend fun insertCustom(phrase: CustomPhrase): Long

  @Query("DELETE FROM custom_phrase WHERE id = :id")
  suspend fun deleteCustom(id: Long)

  @Insert
  suspend fun recordShown(shown: ShownPhrase)

  /** Most recent first; used to avoid repeating the last N phrases. */
  @Query("SELECT phraseId FROM shown_phrase ORDER BY shownAt DESC, id DESC LIMIT :limit")
  suspend fun recentlyShown(limit: Int): List<String>

  /** Keeps the history table small; only the latest rows matter. */
  @Query("DELETE FROM shown_phrase WHERE id NOT IN (SELECT id FROM shown_phrase ORDER BY shownAt DESC, id DESC LIMIT :keep)")
  suspend fun trimShown(keep: Int)
}

@Dao
interface ChoreDao {
  /** The chore still to do (SPEC 6.9: shown until marked done, even past its week). */
  @Query("SELECT * FROM weekly_chore WHERE done = 0 ORDER BY weekStart DESC LIMIT 1")
  fun observePending(): Flow<WeeklyChore?>

  @Query("SELECT * FROM weekly_chore WHERE weekStart = :weekStart")
  fun observeWeek(weekStart: LocalDate): Flow<WeeklyChore?>

  @Upsert
  suspend fun upsert(chore: WeeklyChore)

  /** Choosing a new chore replaces the one not done yet, so an old one never comes back. */
  @Query("DELETE FROM weekly_chore WHERE done = 0")
  suspend fun deletePending()
}

@Dao
interface ReviewDao {
  @Query("SELECT * FROM review ORDER BY date DESC, id DESC")
  fun observeAll(): Flow<List<Review>>

  @Insert
  suspend fun insert(review: Review): Long
}

/** One day of "Ida y vuelta": every session of that day added up. */
data class TalkDay(val date: LocalDate, val turns: Int, val seconds: Int)

@Dao
interface TalkDao {
  @Insert
  suspend fun insert(session: TalkSession): Long

  @Query("SELECT date, SUM(turns) AS turns, SUM(seconds) AS seconds FROM talk_session WHERE date BETWEEN :from AND :to GROUP BY date ORDER BY date")
  fun observeDays(from: LocalDate, to: LocalDate): Flow<List<TalkDay>>
}

/** Every table the person's data lives in, for the copy file (SPEC 6.10). */
data class BackupTables(
  val tasks: List<TaskState>,
  val habits: List<HabitLog>,
  val reviews: List<Review>,
  val chores: List<WeeklyChore>,
  val favorites: List<FavoritePhrase>,
  val customPhrases: List<CustomPhrase>,
  val talks: List<TalkSession> = emptyList(),
)

/** Export, import and "Borrar todos mis datos": all tables at once, in one transaction. */
@Dao
abstract class BackupDao {
  @Query("SELECT * FROM task_state ORDER BY taskId") abstract suspend fun tasks(): List<TaskState>
  @Query("SELECT * FROM habit_log ORDER BY date, habitId") abstract suspend fun habits(): List<HabitLog>
  @Query("SELECT * FROM review ORDER BY date, id") abstract suspend fun reviews(): List<Review>
  @Query("SELECT * FROM weekly_chore ORDER BY weekStart") abstract suspend fun chores(): List<WeeklyChore>
  @Query("SELECT * FROM favorite_phrase ORDER BY phraseId") abstract suspend fun favorites(): List<FavoritePhrase>
  @Query("SELECT * FROM custom_phrase ORDER BY id") abstract suspend fun customPhrases(): List<CustomPhrase>
  @Query("SELECT * FROM talk_session ORDER BY id") abstract suspend fun talks(): List<TalkSession>

  @Insert(onConflict = OnConflictStrategy.REPLACE) abstract suspend fun insertTasks(rows: List<TaskState>)
  @Insert(onConflict = OnConflictStrategy.REPLACE) abstract suspend fun insertHabits(rows: List<HabitLog>)
  @Insert(onConflict = OnConflictStrategy.REPLACE) abstract suspend fun insertReviews(rows: List<Review>)
  @Insert(onConflict = OnConflictStrategy.REPLACE) abstract suspend fun insertChores(rows: List<WeeklyChore>)
  @Insert(onConflict = OnConflictStrategy.REPLACE) abstract suspend fun insertFavorites(rows: List<FavoritePhrase>)
  @Insert(onConflict = OnConflictStrategy.REPLACE) abstract suspend fun insertCustomPhrases(rows: List<CustomPhrase>)
  @Insert(onConflict = OnConflictStrategy.REPLACE) abstract suspend fun insertTalks(rows: List<TalkSession>)

  @Query("DELETE FROM task_state") abstract suspend fun clearTasks()
  @Query("DELETE FROM habit_log") abstract suspend fun clearHabits()
  @Query("DELETE FROM review") abstract suspend fun clearReviews()
  @Query("DELETE FROM weekly_chore") abstract suspend fun clearChores()
  @Query("DELETE FROM favorite_phrase") abstract suspend fun clearFavorites()
  @Query("DELETE FROM custom_phrase") abstract suspend fun clearCustomPhrases()
  @Query("DELETE FROM shown_phrase") abstract suspend fun clearShown()
  @Query("DELETE FROM talk_session") abstract suspend fun clearTalks()

  @Transaction
  open suspend fun read(): BackupTables =
    BackupTables(tasks(), habits(), reviews(), chores(), favorites(), customPhrases(), talks())

  @Transaction
  open suspend fun clearAll() {
    clearTasks()
    clearHabits()
    clearReviews()
    clearChores()
    clearFavorites()
    clearCustomPhrases()
    clearShown()
    clearTalks()
  }

  /** All or nothing: if any insert fails, the data that was there stays. */
  @Transaction
  open suspend fun replaceAll(tables: BackupTables) {
    clearAll()
    insertTasks(tables.tasks)
    insertHabits(tables.habits)
    insertReviews(tables.reviews)
    insertChores(tables.chores)
    insertFavorites(tables.favorites)
    insertCustomPhrases(tables.customPhrases)
    insertTalks(tables.talks)
  }
}
