package com.ancylostoma.raiz.talk

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import androidx.annotation.RequiresPermission
import androidx.core.content.ContextCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext
import kotlin.math.max

/** The microphone could not be opened or stopped delivering sound (another app, a call). */
class MicrophoneUnavailable : Exception()

/** Where "Ida y vuelta" gets its sound: the microphone, or recorded samples in tests. */
fun interface SoundSource {
  /**
   * Delivers sound until cancelled or until [onSound] returns false. [onSound] gets a buffer
   * and how many samples in it are new; it must not keep the buffer.
   */
  suspend fun listen(onSound: (ShortArray, Int) -> Boolean)
}

/**
 * The phone's microphone, for "Ida y vuelta" only. Sound is read in 100 ms pieces into one
 * small buffer that is overwritten each time: nothing is ever written to storage.
 */
class Microphone(private val context: Context) : SoundSource {

  /** Phones without a microphone (some tablets) never show the feature. */
  val exists: Boolean
    get() = context.packageManager.hasSystemFeature(PackageManager.FEATURE_MICROPHONE)

  val permitted: Boolean
    get() = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

  @RequiresPermission(Manifest.permission.RECORD_AUDIO)
  override suspend fun listen(onSound: (ShortArray, Int) -> Boolean): Unit = withContext(Dispatchers.IO) {
    val minimum = AudioRecord.getMinBufferSize(TurnCounter.SAMPLE_RATE, CHANNEL, ENCODING)
    if (minimum <= 0) throw MicrophoneUnavailable()
    // VOICE_RECOGNITION: no automatic gain, so loudness keeps its meaning.
    val record = AudioRecord(
      MediaRecorder.AudioSource.VOICE_RECOGNITION,
      TurnCounter.SAMPLE_RATE,
      CHANNEL,
      ENCODING,
      max(minimum, CHUNK * 2 * 4),
    )
    try {
      if (record.state != AudioRecord.STATE_INITIALIZED) throw MicrophoneUnavailable()
      record.startRecording()
      if (record.recordingState != AudioRecord.RECORDSTATE_RECORDING) throw MicrophoneUnavailable()
      val buffer = ShortArray(CHUNK)
      while (isActive) {
        val n = record.read(buffer, 0, CHUNK)
        if (n < 0) throw MicrophoneUnavailable()
        if (n > 0 && !onSound(buffer, n)) break
      }
    } finally {
      if (record.recordingState == AudioRecord.RECORDSTATE_RECORDING) record.stop()
      record.release()
    }
  }

  companion object {
    /** 100 ms of sound. */
    const val CHUNK = TurnCounter.SAMPLE_RATE / 10
    private const val CHANNEL = AudioFormat.CHANNEL_IN_MONO
    private const val ENCODING = AudioFormat.ENCODING_PCM_16BIT
  }
}
