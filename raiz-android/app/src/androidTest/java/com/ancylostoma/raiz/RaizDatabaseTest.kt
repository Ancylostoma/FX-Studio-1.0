package com.ancylostoma.raiz

import androidx.room.Room
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.ancylostoma.raiz.data.db.FavoritePhrase
import com.ancylostoma.raiz.data.db.HabitLog
import com.ancylostoma.raiz.data.db.RaizDatabase
import com.ancylostoma.raiz.data.db.ShownPhrase
import com.ancylostoma.raiz.data.db.TaskState
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.time.LocalDate

/** The one instrumented test (SPEC 2): Room on a real device or emulator. */
@RunWith(AndroidJUnit4::class)
class RaizDatabaseTest {

  private lateinit var db: RaizDatabase

  @Before fun setUp() {
    val context = InstrumentationRegistry.getInstrumentation().targetContext
    db = Room.inMemoryDatabaseBuilder(context, RaizDatabase::class.java).build()
  }

  @After fun tearDown() = db.close()

  @Test fun taskStateUpsertAndUncheck() = runTest {
    val dao = db.taskDao()
    dao.upsert(TaskState("e1-b1-t1", done = true, doneAt = 1L))
    dao.upsert(TaskState("e1-b1-t2", done = true, doneAt = 2L))
    assertEquals(setOf("e1-b1-t1", "e1-b1-t2"), dao.observeDoneIds().first().toSet())
    dao.upsert(TaskState("e1-b1-t1", done = false, doneAt = null))
    assertEquals(listOf("e1-b1-t2"), dao.observeDoneIds().first())
  }

  @Test fun habitLogUsesDateAndHabitAsKey() = runTest {
    val dao = db.habitDao()
    val today = LocalDate.parse("2026-12-06")
    dao.upsert(HabitLog(today, "h1", true))
    dao.upsert(HabitLog(today, "h1", false))
    dao.upsert(HabitLog(today, "h2", true))
    dao.upsert(HabitLog(today.minusDays(1), "h1", true))
    val logs = dao.observeForDate(today).first()
    assertEquals(2, logs.size)
    assertFalse(logs.first { it.habitId == "h1" }.done)
    assertEquals(3, dao.observeRange(today.minusDays(6), today).first().size)
  }

  @Test fun favoritesAndShownHistory() = runTest {
    val dao = db.phraseDao()
    dao.addFavorite(FavoritePhrase("f1"))
    assertTrue(dao.isFavorite("f1"))
    dao.removeFavorite("f1")
    assertFalse(dao.isFavorite("f1"))

    (1..30).forEach { dao.recordShown(ShownPhrase(phraseId = "f$it", shownAt = it.toLong())) }
    assertEquals((30 downTo 11).map { "f$it" }, dao.recentlyShown(20))
    dao.trimShown(5)
    assertEquals((30 downTo 26).map { "f$it" }, dao.recentlyShown(20))
  }
}
