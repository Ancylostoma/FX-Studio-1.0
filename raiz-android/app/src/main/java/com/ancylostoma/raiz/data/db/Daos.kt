package com.ancylostoma.raiz.data.db

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.Query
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
