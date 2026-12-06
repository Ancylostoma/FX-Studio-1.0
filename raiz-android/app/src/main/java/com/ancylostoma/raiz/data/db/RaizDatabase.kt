package com.ancylostoma.raiz.data.db

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.TypeConverter
import androidx.room.TypeConverters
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
    WeeklyCheck::class,
    WeeklyChore::class,
    FavoritePhrase::class,
    CustomPhrase::class,
    ShownPhrase::class,
  ],
  version = 1,
  exportSchema = true,
)
@TypeConverters(Converters::class)
abstract class RaizDatabase : RoomDatabase() {
  abstract fun taskDao(): TaskDao
  abstract fun habitDao(): HabitDao
  abstract fun phraseDao(): PhraseDao

  companion object {
    fun create(context: Context): RaizDatabase =
      Room.databaseBuilder(context, RaizDatabase::class.java, "raiz.db").build()
  }
}
