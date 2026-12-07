package com.ancylostoma.raiz.talk

import android.Manifest
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.room.Room
import com.ancylostoma.raiz.data.TalkRepository
import com.ancylostoma.raiz.data.db.RaizDatabase
import com.ancylostoma.raiz.data.prefs.Caregiver
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.talk.TurnCounterTest.Recording
import com.ancylostoma.raiz.ui.talk.TalkPhase
import com.ancylostoma.raiz.ui.talk.TalkUiState
import com.ancylostoma.raiz.ui.talk.TalkViewModel
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.shadows.ShadowAudioRecord
import java.io.File
import java.time.Clock
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneOffset
import kotlin.math.min

/** "Ida y vuelta" from the sound to the saved week, with recorded synthetic voices. */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
class TalkViewModelTest {

  @get:Rule val tmp = TemporaryFolder()

  private val today = LocalDate.parse("2026-12-07")
  private val clock = Clock.fixed(LocalDateTime.parse("${today}T18:30:00").toInstant(ZoneOffset.UTC), ZoneOffset.UTC)
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val db = Room.inMemoryDatabaseBuilder(RuntimeEnvironment.getApplication(), RaizDatabase::class.java).build()
  private val repository = TalkRepository(db.talkDao(), clock)

  @Before fun setUp() = Dispatchers.setMain(UnconfinedTestDispatcher())

  @After fun tearDown() {
    Dispatchers.resetMain()
    ShadowAudioRecord.clearSource()
    db.close()
    scope.cancel()
  }

  /** Plays [samples] in 100 ms pieces; then waits to be stopped, or keeps sending silence. */
  private class Played(private val samples: ShortArray, private val then: Then = Then.END) : SoundSource {
    enum class Then { END, WAIT, SILENCE }

    override suspend fun listen(onSound: (ShortArray, Int) -> Boolean) {
      val buffer = ShortArray(Microphone.CHUNK)
      var i = 0
      while (i < samples.size) {
        val n = min(buffer.size, samples.size - i)
        samples.copyInto(buffer, 0, i, i + n)
        if (!onSound(buffer, n)) return
        i += n
      }
      when (then) {
        Then.END -> Unit
        Then.WAIT -> awaitCancellation()
        Then.SILENCE -> {
          buffer.fill(0)
          while (onSound(buffer, buffer.size)) Unit
        }
      }
    }
  }

  private suspend fun viewModel(source: SoundSource): TalkViewModel {
    val store = PreferenceDataStoreFactory.create(scope = scope) { File(tmp.newFolder(), "s.preferences_pb") }
    UserPrefsRepository(store).completeOnboarding(today.minusMonths(20), "Sofía", Caregiver.DAD)
    return TalkViewModel(repository, source, UserPrefsRepository(store), clock)
  }

  private suspend fun TalkViewModel.awaitState(predicate: (TalkUiState) -> Boolean): TalkUiState =
    withTimeout(10_000) { state.first(predicate) }

  /** Dad and toddler: three turns in 7.3 seconds. */
  private fun conversation() = Recording()
    .pause(0.5).voice(120.0, 1.2)
    .pause(0.8).voice(380.0, 0.5)
    .pause(1.0).voice(125.0, 1.0)
    .pause(0.7).voice(400.0, 0.6)
    .pause(1.0)
    .shorts()

  @Test fun aConversationIsCountedSavedAndAddedToTheWeek() = runBlocking {
    val vm = viewModel(Played(conversation()))
    assertEquals(TalkPhase.READY, vm.awaitState { it.childName != null }.phase)

    vm.start()
    val done = vm.awaitState { it.phase == TalkPhase.DONE && it.today?.turns == 3 }
    assertEquals(3, done.session.turns)
    assertTrue(done.saved)
    assertFalse(done.microphoneFailed)
    assertEquals(7, done.week.size)
    assertEquals(today, done.week.last().date)
    assertEquals(7, done.week.last().seconds) // 7.3 s of sound
    assertEquals(listOf(0, 0, 0, 0, 0, 0, 3), done.week.map { it.turns })

    // A second session the same day adds up.
    vm.start()
    assertEquals(6, vm.awaitState { it.today?.turns == 6 }.today?.turns)
    assertEquals(2, db.backupDao().talks().size)
  }

  @Test fun stoppingEndsTheSessionAndKeepsWhatWasCounted() = runBlocking {
    val vm = viewModel(Played(conversation(), Played.Then.WAIT))
    vm.start()
    val listening = vm.awaitState { it.phase == TalkPhase.LISTENING && it.session.turns == 3 }
    assertTrue(listening.session.elapsedMs > 5_000)

    vm.stop()
    val done = vm.awaitState { it.phase == TalkPhase.DONE && it.today?.turns == 3 }
    assertTrue(done.saved)
  }

  @Test fun aSessionOpenedByMistakeIsNotSaved() = runBlocking {
    val vm = viewModel(Played(Recording().pause(2.0).shorts()))
    vm.start()
    val done = vm.awaitState { it.phase == TalkPhase.DONE }
    assertFalse(done.saved)
    assertTrue(db.backupDao().talks().isEmpty())
  }

  @Test fun aSessionStopsByItselfAfterFifteenMinutes() = runBlocking {
    val vm = viewModel(Played(conversation(), Played.Then.SILENCE))
    vm.start()
    val done = vm.awaitState { it.phase == TalkPhase.DONE && it.today?.turns == 3 }
    assertEquals(TalkViewModel.MAX_SESSION_MS / 1000, done.session.elapsedMs / 1000)
    assertEquals(15 * 60, db.backupDao().talks().single().seconds)
  }

  @Test fun aBusyMicrophoneIsReported() = runBlocking {
    val vm = viewModel { throw MicrophoneUnavailable() }
    vm.start()
    val done = vm.awaitState { it.phase == TalkPhase.DONE }
    assertTrue(done.microphoneFailed)
    assertFalse(done.saved)
  }

  /** The real microphone class, reading through Android's AudioRecord. */
  @Test fun theMicrophoneReadsFromAudioRecord() = runBlocking {
    val app = RuntimeEnvironment.getApplication()
    val microphone = Microphone(app)
    assertFalse(microphone.permitted)
    shadowOf(app).grantPermissions(Manifest.permission.RECORD_AUDIO)
    assertTrue(microphone.permitted)

    val sound = conversation()
    var position = 0
    ShadowAudioRecord.setSource(object : ShadowAudioRecord.AudioRecordSource {
      override fun readInShortArray(audioData: ShortArray, offsetInShorts: Int, sizeInShorts: Int, isBlocking: Boolean): Int {
        val n = min(sizeInShorts, sound.size - position)
        if (n <= 0) {
          audioData.fill(0, offsetInShorts, offsetInShorts + sizeInShorts)
          return sizeInShorts
        }
        sound.copyInto(audioData, offsetInShorts, position, position + n)
        position += n
        return n
      }
    })
    val counter = TurnCounter()
    microphone.listen { samples, count ->
      counter.feed(samples, count)
      counter.snapshot().elapsedMs < 8_000
    }
    assertEquals(3, counter.finish().turns)
  }
}
