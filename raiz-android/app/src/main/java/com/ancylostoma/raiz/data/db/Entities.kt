package com.ancylostoma.raiz.data.db

import androidx.room.Entity
import androidx.room.PrimaryKey
import java.time.LocalDate

// Tables from SPEC 3.2. All of them are created in version 1 so later phases
// do not need a migration just to add a table.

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

@Entity(tableName = "weekly_check")
data class WeeklyCheck(
  @PrimaryKey val weekStart: LocalDate,
  val answers: String,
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
