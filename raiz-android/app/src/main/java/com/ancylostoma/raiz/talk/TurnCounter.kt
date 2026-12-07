package com.ancylostoma.raiz.talk

import kotlin.math.abs
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.sqrt

/** Who is speaking: the adult's voice or the child's (higher). */
enum class Voice { ADULT, CHILD }

/** One stretch of voice: from its start to its end, and its typical pitch. */
data class Segment(val startMs: Long, val endMs: Long, val pitchHz: Float)

/** Where a session stands. [speaking] is the voice heard right now, if any. */
data class TalkSnapshot(
  val turns: Int = 0,
  val elapsedMs: Long = 0,
  val speaking: Voice? = null,
  val adultSegments: Int = 0,
  val childSegments: Int = 0,
)

/**
 * Counts conversational turns from microphone samples, on the phone and in real time
 * ("Ida y vuelta"). Nothing is stored: each 32 ms piece of sound is measured and dropped.
 *
 * 1. Voice: a frame louder than the room's noise and with a clear pitch (YIN, 60–900 Hz).
 * 2. Segments: voiced frames joined across pauses of up to [JOIN_MS]; shorter than
 *    [MIN_SEGMENT_MS] is ignored.
 * 3. Who: adults speak lower than toddlers (men ~85–180 Hz, women ~165–255 Hz, toddlers
 *    ~250–600 Hz). The session's segments are split in two groups by pitch; the higher one
 *    is the child's only if it is clearly higher and in a child's range.
 * 4. A turn: one voice and then the other within [TURN_WINDOW_MS], the window used in the
 *    research on conversational turns.
 *
 * An estimate, not a measurement: a high-pitched adult voice, two children or a television
 * can be counted wrong.
 */
class TurnCounter(private val sampleRate: Int = SAMPLE_RATE) {

  private val frame = FloatArray(FRAME)
  private var filled = 0
  private var frames = 0L
  private val frameMs = FRAME * 1000.0 / sampleRate

  private var noise = INITIAL_NOISE

  // The segment being heard now.
  private var openStart = -1L
  private var openEnd = -1L
  private val openPitches = ArrayList<Float>()
  private var lastVoiced = false

  private val segments = ArrayList<Segment>()

  /** Pitch threshold between the two voices, recomputed when a segment ends. */
  private var split: Float? = null

  /** Feeds 16-bit samples; can be called with any chunk size. */
  fun feed(samples: ShortArray, count: Int = samples.size) {
    for (i in 0 until count) {
      frame[filled++] = samples[i] / 32768f
      if (filled == FRAME) {
        process()
        filled = 0
      }
    }
  }

  /** Ends the session: closes the segment still open. */
  fun finish(): TalkSnapshot {
    closeSegment()
    return snapshot()
  }

  fun snapshot(): TalkSnapshot {
    val labels = labels()
    val speaking = if (lastVoiced && openPitches.isNotEmpty()) voiceOf(median(openPitches)) else null
    return TalkSnapshot(
      turns = countTurns(labels),
      elapsedMs = (frames * frameMs).toLong(),
      speaking = speaking,
      adultSegments = labels.count { it == Voice.ADULT },
      childSegments = labels.count { it == Voice.CHILD },
    )
  }

  /** The segments heard so far (for tests and for checking the split). */
  fun segments(): List<Segment> = segments.toList()

  private fun process() {
    val t = (frames * frameMs).toLong()
    frames++
    var sum = 0f
    for (x in frame) sum += x * x
    val rms = sqrt(sum / FRAME)

    val loud = rms > max(noise * LOUDER_THAN_NOISE, MIN_RMS)
    val pitch = if (loud) Yin.pitch(frame, sampleRate) else null
    // The noise floor follows quiet frames quickly and loud ones very slowly.
    noise = if (rms < noise) noise + (rms - noise) * 0.2f else noise * 1.002f + 1e-6f

    lastVoiced = pitch != null
    if (pitch != null) {
      if (openStart < 0) openStart = t
      openEnd = t + frameMs.toLong()
      openPitches += pitch
    } else if (openStart >= 0 && t - openEnd > JOIN_MS) {
      closeSegment()
    }
  }

  private fun closeSegment() {
    if (openStart >= 0 && openPitches.size * frameMs >= MIN_SEGMENT_MS) {
      segments += Segment(openStart, openEnd, median(openPitches))
      split = Speakers.split(segments.map { it.pitchHz })
    }
    openStart = -1
    openEnd = -1
    openPitches.clear()
  }

  private fun voiceOf(pitch: Float): Voice {
    val s = split ?: CHILD_MIN_HZ
    return if (pitch >= s) Voice.CHILD else Voice.ADULT
  }

  private fun labels(): List<Voice> {
    val s = split ?: return segments.map { Voice.ADULT }
    return segments.map { if (it.pitchHz >= s) Voice.CHILD else Voice.ADULT }
  }

  private fun countTurns(labels: List<Voice>): Int {
    var turns = 0
    for (i in 1 until segments.size) {
      val gap = segments[i].startMs - segments[i - 1].endMs
      if (labels[i] != labels[i - 1] && gap <= TURN_WINDOW_MS) turns++
    }
    return turns
  }

  companion object {
    const val SAMPLE_RATE = 16_000
    /** 32 ms at 16 kHz: long enough for a 60 Hz voice to repeat. */
    const val FRAME = 512
    const val JOIN_MS = 300L
    const val MIN_SEGMENT_MS = 150.0
    const val TURN_WINDOW_MS = 5_000L
    const val CHILD_MIN_HZ = 250f
    private const val INITIAL_NOISE = 0.003f
    private const val LOUDER_THAN_NOISE = 2f
    /** About -48 dBFS: quieter than this is not speech near the phone. */
    private const val MIN_RMS = 0.004f

    fun median(values: List<Float>): Float {
      val sorted = values.sorted()
      val n = sorted.size
      return if (n % 2 == 1) sorted[n / 2] else (sorted[n / 2 - 1] + sorted[n / 2]) / 2f
    }
  }
}

/** Splits voices by pitch into adult and child. */
internal object Speakers {
  /** The higher group must be this much higher than the lower one to be another voice. */
  private const val MIN_RATIO = 1.3f

  /**
   * Two groups by pitch (on a log scale, as the ear hears it). Returns the threshold between
   * them, or null when everything sounds like one voice or nothing like a child's.
   */
  fun split(pitches: List<Float>): Float? {
    if (pitches.size < 2) return null
    val logs = pitches.map { ln(it.toDouble()) }
    var lo = logs.min()
    var hi = logs.max()
    repeat(12) {
      val mid = (lo + hi) / 2
      val low = logs.filter { it < mid }
      val high = logs.filter { it >= mid }
      if (low.isEmpty() || high.isEmpty()) return@repeat
      lo = low.average()
      hi = high.average()
    }
    val loHz = kotlin.math.exp(lo).toFloat()
    val hiHz = kotlin.math.exp(hi).toFloat()
    if (hiHz / loHz < MIN_RATIO || hiHz < TurnCounter.CHILD_MIN_HZ) return null
    return sqrt(loHz * hiHz)
  }
}

/**
 * YIN pitch detection (de Cheveigné and Kawahara, 2002): the period is the first lag where
 * the signal best matches itself, after normalising by the average difference.
 */
internal object Yin {
  private const val THRESHOLD = 0.15f
  const val MIN_HZ = 60f
  const val MAX_HZ = 900f

  fun pitch(x: FloatArray, sampleRate: Int): Float? {
    val window = x.size / 2
    val maxLag = minOf((sampleRate / MIN_HZ).toInt(), x.size - window - 1)
    val minLag = (sampleRate / MAX_HZ).toInt()
    val d = FloatArray(maxLag + 1)
    for (lag in 1..maxLag) {
      var s = 0f
      for (j in 0 until window) {
        val diff = x[j] - x[j + lag]
        s += diff * diff
      }
      d[lag] = s
    }
    // Cumulative mean normalised difference.
    var running = 0f
    val cmnd = FloatArray(maxLag + 1)
    cmnd[0] = 1f
    for (lag in 1..maxLag) {
      running += d[lag]
      cmnd[lag] = if (running == 0f) 1f else d[lag] * lag / running
    }
    var lag = minLag
    while (lag <= maxLag && cmnd[lag] >= THRESHOLD) lag++
    if (lag > maxLag) return null
    while (lag + 1 <= maxLag && cmnd[lag + 1] < cmnd[lag]) lag++
    // Parabolic interpolation around the minimum for a finer period.
    val period = if (lag in 1 until maxLag) {
      val a = cmnd[lag - 1]
      val b = cmnd[lag]
      val c = cmnd[lag + 1]
      val denom = a - 2 * b + c
      if (abs(denom) > 1e-9f) lag + (a - c) / (2 * denom) else lag.toFloat()
    } else {
      lag.toFloat()
    }
    val hz = sampleRate / period
    return hz.takeIf { it in MIN_HZ..MAX_HZ }
  }
}
