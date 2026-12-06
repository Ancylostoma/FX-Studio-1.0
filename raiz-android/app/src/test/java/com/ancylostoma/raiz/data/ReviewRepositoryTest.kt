package com.ancylostoma.raiz.data

import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import com.ancylostoma.raiz.FakeReviewDao
import com.ancylostoma.raiz.TestAssets
import com.ancylostoma.raiz.data.prefs.ReminderPrefs
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.time.Clock
import java.time.LocalDate
import java.time.ZoneOffset

/** SPEC 6.5: the review is kept with its date and the next one is due 90 days later. */
@OptIn(ExperimentalCoroutinesApi::class)
class ReviewRepositoryTest {
  @get:Rule val tmp = TemporaryFolder()

  private val today = LocalDate.parse("2026-12-06")
  private val clock = Clock.fixed(today.atStartOfDay().plusHours(9).toInstant(ZoneOffset.UTC), ZoneOffset.UTC)

  @Test fun savesTheAnswersAndBooksTheNextOne() = runTest(UnconfinedTestDispatcher()) {
    val store = PreferenceDataStoreFactory.create(scope = backgroundScope) { File(tmp.newFolder(), "r.preferences_pb") }
    val reminders = ReminderPrefs(store)
    val repo = ReviewRepository(FakeReviewDao(), reminders, clock)
    val areas = TestAssets.plan.quarterlyReview
    assertEquals(8, areas.size)

    val answers = areas.mapIndexed { i, a ->
      AreaAnswer(a.area, if (i == 1) ReviewAnswer.NO else ReviewAnswer.YES, note = if (i == 0) "  Dice 20 palabras  " else "   ")
    }
    val next = repo.save(answers)
    assertEquals(today.plusDays(90), next)
    assertEquals(next, reminders.state.first().reviewDue)

    val saved = repo.history.first().single()
    assertEquals(today, saved.date)
    assertEquals(areas.map { it.area }, saved.answers.map { it.area })
    assertEquals(ReviewAnswer.NO, saved.answers[1].answer)
    assertEquals("Dice 20 palabras", saved.answers[0].note)
    assertNull("blank notes are not kept", saved.answers[2].note)
  }
}
