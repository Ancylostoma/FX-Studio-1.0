package com.ancylostoma.raiz.talk

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.min
import kotlin.math.sin
import kotlin.random.Random

/**
 * "Ida y vuelta" on synthetic voices: a voice is a pitch with its harmonics, a little
 * vibrato and soft edges, over room noise. Real voices are messier; these tests pin the
 * logic (pitch, segments, who, turns), not the accuracy in a real home.
 */
class TurnCounterTest {

  /** Builds a recording piece by piece: voices and pauses, at 16 kHz. */
  class Recording(seed: Int = 1, private val noise: Double = 0.002) {
    private val random = Random(seed)
    private val samples = ArrayList<Short>()
    private var phase = 0.0

    fun voice(hz: Double, seconds: Double, level: Double = 0.25): Recording {
      val n = (seconds * SR).toInt()
      val edge = (0.03 * SR).toInt()
      for (i in 0 until n) {
        val t = i.toDouble() / SR
        val f = hz * (1 + 0.03 * sin(2 * PI * 5 * t)) // vibrato
        phase += 2 * PI * f / SR
        var s = 0.0
        for (k in 1..10) s += sin(k * phase) / k
        val envelope = min(1.0, min(i, n - i).toDouble() / edge)
        add(s * 0.5 * level * envelope)
      }
      return this
    }

    fun pause(seconds: Double): Recording {
      repeat((seconds * SR).toInt()) { add(0.0) }
      return this
    }

    private fun add(value: Double) {
      // Room noise: the default, about -55 dBFS, is a quiet room.
      val n = (random.nextDouble() - 0.5) * 2 * noise
      samples += ((value + n).coerceIn(-1.0, 1.0) * 32767).toInt().toShort()
    }

    fun shorts(): ShortArray = samples.toShortArray()
  }

  private fun count(r: Recording, chunk: Int = 1600): TalkSnapshot {
    val counter = TurnCounter()
    val all = r.shorts()
    var i = 0
    while (i < all.size) {
      val n = min(chunk, all.size - i)
      counter.feed(all.copyOfRange(i, i + n), n)
      i += n
    }
    return counter.finish()
  }

  @Test fun yinFindsThePitch() {
    for (hz in listOf(95.0, 130.0, 210.0, 280.0, 400.0, 600.0)) {
      val samples = Recording().pause(0.05).voice(hz, 0.2).shorts()
      val frame = FloatArray(TurnCounter.FRAME) { samples[1600 + it] / 32768f }
      val found = Yin.pitch(frame, TurnCounter.SAMPLE_RATE)!!
      assertTrue("$hz Hz read as $found", abs(found - hz) / hz < 0.05)
    }
  }

  @Test fun silenceAndNoiseHaveNoVoice() {
    val frame = FloatArray(TurnCounter.FRAME) { (Random(it).nextFloat() - 0.5f) * 0.004f }
    assertNull(Yin.pitch(frame, TurnCounter.SAMPLE_RATE))
    val s = count(Recording().pause(5.0))
    assertEquals(0, s.adultSegments + s.childSegments)
    assertEquals(0, s.turns)
  }

  @Test fun dadAndToddlerTakingTurns() {
    val r = Recording()
      .pause(0.5).voice(120.0, 1.2) // "¿Qué es eso?"
      .pause(0.8).voice(380.0, 0.5) // "¡Pe-o!"
      .pause(1.0).voice(125.0, 1.0) // "¡Un perro grande!"
      .pause(0.7).voice(400.0, 0.6) // "¡Gande!"
      .pause(1.0)
    val s = count(r)
    assertEquals(2, s.adultSegments)
    assertEquals(2, s.childSegments)
    assertEquals(3, s.turns)
  }

  @Test fun momAndToddlerAreToldApart() {
    val r = Recording()
    repeat(4) { r.pause(0.6).voice(215.0, 0.9).pause(0.9).voice(420.0, 0.45) }
    val s = count(r.pause(0.5))
    assertEquals(4, s.adultSegments)
    assertEquals(4, s.childSegments)
    assertEquals(7, s.turns)
  }

  @Test fun aQuieterChildFartherFromThePhoneStillCounts() {
    // The child about 16 dB quieter than the adult, in a room with some noise (about -45 dBFS).
    val r = Recording(noise = 0.01)
    repeat(4) { r.pause(0.6).voice(120.0, 1.2).pause(0.8).voice(420.0, 0.5, level = 0.04) }
    val s = count(r.pause(0.5))
    assertEquals(4, s.childSegments)
    assertEquals(7, s.turns)
  }

  @Test fun aNoisyRoomStillWorks() {
    // About -25 dBFS of noise: a busy kitchen.
    val r = Recording(noise = 0.055)
    repeat(3) { r.pause(0.6).voice(120.0, 1.2).pause(0.8).voice(420.0, 0.5) }
    assertEquals(5, count(r.pause(0.5)).turns)
  }

  @Test fun anAnswerAfterMoreThanFiveSecondsIsNotATurn() {
    val r = Recording()
      .pause(0.3).voice(120.0, 1.0)
      .pause(6.0).voice(380.0, 0.5)
      .pause(6.0).voice(120.0, 1.0)
    assertEquals(0, count(r).turns)
  }

  @Test fun talkingAloneIsNotAConversation() {
    val r = Recording()
    repeat(5) { r.pause(0.7).voice(110.0 + it * 6, 1.1) }
    val s = count(r)
    assertEquals(5, s.adultSegments)
    assertEquals(0, s.turns)
  }

  @Test fun babblingAloneIsNotAConversation() {
    val r = Recording()
    repeat(4) { r.pause(0.6).voice(380.0 + it * 15, 0.5) }
    assertEquals(0, count(r).turns)
  }

  @Test fun shortPausesInsideASentenceDoNotSplitIt() {
    val r = Recording().pause(0.3).voice(130.0, 0.6).pause(0.2).voice(130.0, 0.6).pause(1.0)
    assertEquals(1, count(r).adultSegments)
  }

  @Test fun theChunkSizeDoesNotMatter() {
    val r = Recording(7)
      .pause(0.4).voice(120.0, 1.0).pause(0.6).voice(390.0, 0.5).pause(0.8).voice(118.0, 0.9).pause(0.5)
    val a = count(r, chunk = 1600)
    val b = count(r, chunk = 333)
    assertEquals(a, b)
    assertEquals(2, a.turns)
  }

  @Test fun timeComesFromTheSoundNotTheClock() {
    val s = count(Recording().pause(3.0))
    assertTrue(s.elapsedMs in 2_900..3_000)
  }

  @Test fun speakersNeedTwoClearlyDifferentVoices() {
    assertNull(Speakers.split(listOf(120f)))
    assertNull("one adult voice", Speakers.split(listOf(115f, 120f, 130f, 125f)))
    assertNull("two adults, no child", Speakers.split(listOf(120f, 125f, 210f, 220f)))
    val s = Speakers.split(listOf(120f, 125f, 380f, 400f))!!
    assertTrue(s in 200f..260f)
  }

  companion object {
    private const val SR = TurnCounter.SAMPLE_RATE
  }
}
