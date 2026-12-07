package com.ancylostoma.raiz.data

import android.database.sqlite.SQLiteDatabase
import androidx.room.Room
import com.ancylostoma.raiz.data.db.RaizDatabase
import com.ancylostoma.raiz.data.db.TalkDay
import com.ancylostoma.raiz.data.db.TalkSession
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import java.io.File
import java.time.LocalDate

/**
 * Every database an earlier version left on a phone opens in this one with its data. Old
 * databases are built from the exported schemas (schemas/.../N.json), as those builds left them.
 */
@RunWith(RobolectricTestRunner::class)
class RaizDatabaseMigrationTest {

  /** Builds the database exactly as [version] of the app created it, from its exported schema. */
  private fun createAt(version: Int, name: String, inserts: List<String>) {
    val context = RuntimeEnvironment.getApplication()
    context.deleteDatabase(name)
    val file = context.getDatabasePath(name).also { it.parentFile?.mkdirs() }
    val schema = Json.parseToJsonElement(File("schemas/com.ancylostoma.raiz.data.db.RaizDatabase/$version.json").readText())
      .jsonObject.getValue("database").jsonObject
    SQLiteDatabase.openOrCreateDatabase(file, null).use { db ->
      schema.getValue("entities").jsonArray.forEach { e ->
        val o = e.jsonObject
        val table = o.getValue("tableName").jsonPrimitive.content
        db.execSQL(o.getValue("createSql").jsonPrimitive.content.replace("\${TABLE_NAME}", table))
      }
      schema.getValue("setupQueries").jsonArray.forEach { db.execSQL(it.jsonPrimitive.content) }
      inserts.forEach(db::execSQL)
      db.version = version
    }
  }

  private fun open(name: String) = Room.databaseBuilder(RuntimeEnvironment.getApplication(), RaizDatabase::class.java, name).build()

  @Test fun version1DropsWeeklyCheckAndKeepsProgress() {
    val name = "migration-1.db"
    createAt(
      1,
      name,
      listOf(
        "INSERT INTO task_state (taskId, done, doneAt) VALUES ('e1-b1-t1', 1, 123)",
        "INSERT INTO favorite_phrase (phraseId) VALUES ('f1')",
        "INSERT INTO weekly_check (weekStart, answers) VALUES ('2026-11-30', '[]')",
      ),
    )
    val room = open(name)
    try {
      runBlocking {
        assertEquals(listOf("e1-b1-t1"), room.taskDao().observeDoneIds().first())
        assertEquals(listOf("f1"), room.phraseDao().observeFavoriteIds().first())
      }
      room.openHelper.readableDatabase
        .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'weekly_check'")
        .use { assertEquals("weekly_check is gone", 0, it.count) }
      assertEquals(3, room.openHelper.readableDatabase.version)
    } finally {
      room.close()
    }
  }

  /** Version 2 → 3 adds the "Ida y vuelta" table and keeps everything else. */
  @Test fun version2AddsTalkSessionsAndKeepsProgress() {
    val name = "migration-2.db"
    createAt(
      2,
      name,
      listOf(
        "INSERT INTO task_state (taskId, done, doneAt) VALUES ('e1-b1-t1', 1, 123)",
        "INSERT INTO habit_log (date, habitId, done) VALUES ('2026-12-06', 'h1', 1)",
      ),
    )
    val room = open(name)
    try {
      runBlocking {
        assertEquals(listOf("e1-b1-t1"), room.taskDao().observeDoneIds().first())
        val day = LocalDate.parse("2026-12-07")
        room.talkDao().insert(TalkSession(date = day, startedAt = 1L, seconds = 300, turns = 24))
        assertEquals(listOf(TalkDay(day, 24, 300)), room.talkDao().observeDays(day, day).first())
      }
      assertEquals(3, room.openHelper.readableDatabase.version)
    } finally {
      room.close()
    }
  }
}
