package com.ancylostoma.raiz.data.db

import android.content.Context
import androidx.room.AutoMigration
import androidx.room.Database
import androidx.room.DeleteTable
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.TypeConverter
import androidx.room.TypeConverters
import androidx.room.migration.AutoMigrationSpec
import java.time.LocalDate

class Converters {
  // ISO-8601 text ("2026-12-06"): sorts correctly and reads well in exports.
  @TypeConverter fun fromDate(date: LocalDate?): String? = date?.toString()
  @TypeConverter fun toDate(text: String?): LocalDate? = text?.let(LocalDate::parse)
}

@Database(
  entities = [
    TaskState::class,
    HabitLog::class,
    Review::class,
    WeeklyChore::class,
    FavoritePhrase::class,
    CustomPhrase::class,
    ShownPhrase::class,
    TalkSession::class,
  ],
  version = 3,
  exportSchema = true,
  autoMigrations = [
    AutoMigration(from = 1, to = 2, spec = RaizDatabase.DropWeeklyCheck::class),
    // Version 3: "Ida y vuelta" sessions, a new table.
    AutoMigration(from = 2, to = 3),
  ],
)
@TypeConverters(Converters::class)
abstract class RaizDatabase : RoomDatabase() {
  abstract fun taskDao(): TaskDao
  abstract fun habitDao(): HabitDao
  abstract fun phraseDao(): PhraseDao
  abstract fun choreDao(): ChoreDao
  abstract fun reviewDao(): ReviewDao
  abstract fun backupDao(): BackupDao
  abstract fun talkDao(): TalkDao

  /** Version 2: the Sunday check was removed, together with its answers. */
  @DeleteTable(tableName = "weekly_check")
  class DropWeeklyCheck : AutoMigrationSpec

  companion object {
    fun create(context: Context): RaizDatabase =
      Room.databaseBuilder(context, RaizDatabase::class.java, "raiz.db").build()
  }
}
