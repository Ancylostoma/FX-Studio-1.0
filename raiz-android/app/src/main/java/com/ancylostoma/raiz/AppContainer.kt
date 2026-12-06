package com.ancylostoma.raiz

import android.content.Context
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.preferencesDataStoreFile
import com.ancylostoma.raiz.data.PhraseRepository
import com.ancylostoma.raiz.data.ProgressRepository
import com.ancylostoma.raiz.data.assets.ContentRepository
import com.ancylostoma.raiz.data.db.RaizDatabase
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.domain.PhrasePicker
import com.ancylostoma.raiz.domain.StageResolver
import java.time.Clock

/** Manual dependency injection (SPEC 2): one instance per process, built by [RaizApplication]. */
class AppContainer(context: Context) {
  private val appContext = context.applicationContext

  val clock: Clock = Clock.systemDefaultZone()
  val content = ContentRepository.fromAssets(appContext.assets)
  val database: RaizDatabase by lazy { RaizDatabase.create(appContext) }
  // Created here (one container per process) rather than with the top-level delegate,
  // so each Application instance, including each Robolectric test, gets its own store.
  val prefs = UserPrefsRepository(
    PreferenceDataStoreFactory.create { appContext.preferencesDataStoreFile("settings") },
  )

  val stageResolver: StageResolver by lazy { StageResolver(content.plan) }

  val progress: ProgressRepository by lazy {
    ProgressRepository(database.taskDao(), database.habitDao(), clock)
  }

  val phrases: PhraseRepository by lazy {
    PhraseRepository(content, database.phraseDao(), prefs, PhrasePicker(), clock)
  }
}
