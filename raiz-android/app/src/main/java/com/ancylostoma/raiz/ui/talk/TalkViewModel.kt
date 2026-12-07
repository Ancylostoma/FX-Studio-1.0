package com.ancylostoma.raiz.ui.talk

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.ancylostoma.raiz.data.TalkRepository
import com.ancylostoma.raiz.data.db.TalkDay
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.talk.MicrophoneUnavailable
import com.ancylostoma.raiz.talk.SoundSource
import com.ancylostoma.raiz.talk.TalkSnapshot
import com.ancylostoma.raiz.talk.TurnCounter
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.Clock
import java.time.LocalDate

enum class TalkPhase {
  /** Before the first session: what it is and that nothing is recorded. */
  READY,
  LISTENING,
  /** A session just ended; its result stays on screen. */
  DONE,
}

data class TalkUiState(
  val phase: TalkPhase = TalkPhase.READY,
  /** The session running now, or the one that just ended. */
  val session: TalkSnapshot = TalkSnapshot(),
  /** The last session was long enough to be kept. */
  val saved: Boolean = false,
  /** The microphone could not be used (another app, a call). */
  val microphoneFailed: Boolean = false,
  val week: List<TalkDay> = emptyList(),
  val childName: String? = null,
) {
  val today: TalkDay? get() = week.lastOrNull()
}

/**
 * "Ida y vuelta": counts conversational turns while the screen is open. The sound goes from
 * the microphone to [TurnCounter] and is dropped; only the counts are saved, at the end.
 */
class TalkViewModel(
  private val repository: TalkRepository,
  private val source: SoundSource,
  prefs: UserPrefsRepository,
  private val clock: Clock,
) : ViewModel() {

  private val phase = MutableStateFlow(TalkPhase.READY)
  private val session = MutableStateFlow(TalkSnapshot())
  private val outcome = MutableStateFlow(Outcome())
  private var job: Job? = null

  private data class Outcome(val saved: Boolean = false, val failed: Boolean = false)

  val state: StateFlow<TalkUiState> = combine(
    phase,
    session,
    outcome,
    repository.week(LocalDate.now(clock)),
    prefs.settings.map { it.childName },
  ) { phase, session, outcome, week, name ->
    TalkUiState(phase, session, outcome.saved, outcome.failed, week, name)
  }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), TalkUiState())

  /** Call only with the microphone permission granted. */
  fun start() {
    if (job?.isActive == true) return
    val counter = TurnCounter()
    val startedAt = clock.millis()
    session.value = TalkSnapshot()
    outcome.value = Outcome()
    phase.value = TalkPhase.LISTENING
    job = viewModelScope.launch {
      var failed = false
      try {
        source.listen { samples, count ->
          counter.feed(samples, count)
          val now = counter.snapshot()
          session.value = now
          now.elapsedMs < MAX_SESSION_MS
        }
      } catch (_: MicrophoneUnavailable) {
        failed = true
      } catch (_: SecurityException) {
        failed = true
      } finally {
        // Leaving the screen cancels the session; what was counted is still saved.
        withContext(NonCancellable) {
          val end = counter.finish()
          session.value = end
          val saved = repository.save(startedAt, end.elapsedMs, end.turns)
          outcome.value = Outcome(saved = saved, failed = failed)
          phase.value = TalkPhase.DONE
        }
      }
    }
  }

  /** Ends the session; the result is saved and shown. */
  fun stop() {
    job?.cancel()
  }

  companion object {
    /** A session stops by itself after 15 minutes: a talk, not a recording of the day. */
    const val MAX_SESSION_MS = 15 * 60 * 1000L
  }
}
