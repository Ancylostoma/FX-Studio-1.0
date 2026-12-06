package com.ancylostoma.raiz.data

import android.database.sqlite.SQLiteDatabase
import androidx.room.Room
import com.ancylostoma.raiz.data.db.RaizDatabase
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

/**
 * Version 1 → 2 drops the Sunday check table and keeps everything else. The version 1
 * database is built from the exported schema (schemas/.../1.json), as the first build left it.
 */
@RunWith(RobolectricTestRunner::class)
class RaizDatabaseMigrationTest {

  @Test fun version1To2DropsWeeklyCheckAndKeepsProgress() {
    val context = RuntimeEnvironment.getApplication()
    val name = "migration-test.db"
    context.deleteDatabase(name)
    val file = context.getDatabasePath(name).also { it.parentFile?.mkdirs() }

    val schema = Json.parseToJsonElement(File("schemas/com.ancylostoma.raiz.data.db.RaizDatabase/1.json").readText())
      .jsonObject.getValue("database").jsonObject
    SQLiteDatabase.openOrCreateDatabase(file, null).use { db ->
      schema.getValue("entities").jsonArray.forEach { e ->
        val o = e.jsonObject
        val table = o.getValue("tableName").jsonPrimitive.content
        db.execSQL(o.getValue("createSql").jsonPrimitive.content.replace("\${TABLE_NAME}", table))
      }
      schema.getValue("setupQueries").jsonArray.forEach { db.execSQL(it.jsonPrimitive.content) }
      db.execSQL("INSERT INTO task_state (taskId, done, doneAt) VALUES ('e1-b1-t1', 1, 123)")
      db.execSQL("INSERT INTO favorite_phrase (phraseId) VALUES ('f1')")
      db.execSQL("INSERT INTO weekly_check (weekStart, answers) VALUES ('2026-11-30', '[]')")
      db.version = 1
    }

    val room = Room.databaseBuilder(context, RaizDatabase::class.java, name).build()
    try {
      runBlocking {
        assertEquals(listOf("e1-b1-t1"), room.taskDao().observeDoneIds().first())
        assertEquals(listOf("f1"), room.phraseDao().observeFavoriteIds().first())
      }
      room.openHelper.readableDatabase
        .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'weekly_check'")
        .use { assertEquals("weekly_check is gone", 0, it.count) }
      assertEquals(2, room.openHelper.readableDatabase.version)
    } finally {
      room.close()
    }
  }
}
