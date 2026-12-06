package com.ancylostoma.raiz

import android.app.Application
import androidx.work.Configuration
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import com.ancylostoma.raiz.work.DailyPhraseNotifier

/**
 * WorkManager starts on demand through [Configuration.Provider] (its startup initializer is
 * removed in the manifest), so it also works in Robolectric tests and costs nothing at launch.
 */
class RaizApplication : Application(), Configuration.Provider {
  lateinit var container: AppContainer
    private set

  override val workManagerConfiguration: Configuration
    get() = Configuration.Builder().build()

  private val appScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

  override fun onCreate() {
    super.onCreate()
    container = AppContainer(this)
    DailyPhraseNotifier.createChannels(this)
    appScope.launch {
      container.prefs.removeRetiredKeys()
      // Keeps the daily phrase booked (KEEP: an existing booking is not moved).
      // WorkManager itself survives reboots, so no boot receiver is needed.
      container.work.scheduleDailyPhrase(container.screenPrefs.notifications.first(), replace = false)
    }
  }
}
