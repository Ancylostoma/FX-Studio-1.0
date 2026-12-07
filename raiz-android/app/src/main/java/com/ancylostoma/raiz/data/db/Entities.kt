package com.ancylostoma.raiz.data.db

import androidx.room.Entity
import androidx.room.PrimaryKey
import java.time.LocalDate

// Tables from SPEC 3.2, created up front so later phases do not need a migration
// just to add a table. `weekly_check` existed in version 1 and was dropped in 2
// when the Sunday check was removed from the app.

@Entity(tableName = "task_state")
data class TaskState(
  @PrimaryKey val taskId: String,
  val done: Boolean,
  val doneAt: Long?,
)

@Entity(tableName = "habit_log", primaryKeys = ["date", "habitId"])
data class HabitLog(
  val date: LocalDate,
  val habitId: String,
  val done: Boolean,
)

@Entity(tableName = "review")
data class Review(
  @PrimaryKey(autoGenerate = true) val id: Long = 0,
  val date: LocalDate,
  val answersJson: String,
)

@Entity(tableName = "weekly_chore")
data class WeeklyChore(
  @PrimaryKey val weekStart: LocalDate,
  val text: String,
  val done: Boolean,
)

@Entity(tableName = "favorite_phrase")
data class FavoritePhrase(
  @PrimaryKey val phraseId: String,
)

@Entity(tableName = "custom_phrase")
data class CustomPhrase(
  @PrimaryKey(autoGenerate = true) val id: Long = 0,
  val text: String,
  val category: String,
)

@Entity(tableName = "shown_phrase")
data class ShownPhrase(
  @PrimaryKey(autoGenerate = true) val id: Long = 0,
  val phraseId: String,
  val shownAt: Long,
)

/** One "Ida y vuelta" session: only the counts, never the sound (version 3). */
@Entity(tableName = "talk_session")
data class TalkSession(
  @PrimaryKey(autoGenerate = true) val id: Long = 0,
  val date: LocalDate,
  val startedAt: Long,
  val seconds: Int,
  val turns: Int,
)
