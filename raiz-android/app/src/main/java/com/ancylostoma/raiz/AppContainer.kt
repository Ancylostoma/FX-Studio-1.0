package com.ancylostoma.raiz

import android.content.Context
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.preferencesDataStoreFile
import com.ancylostoma.raiz.data.CoupleRepository
import com.ancylostoma.raiz.data.PhraseRepository
import com.ancylostoma.raiz.data.ProgressRepository
import com.ancylostoma.raiz.data.ReviewRepository
import com.ancylostoma.raiz.data.ScreenPhraseRepository
import com.ancylostoma.raiz.data.TalkRepository
import com.ancylostoma.raiz.data.assets.ContentRepository
import com.ancylostoma.raiz.data.backup.BackupRepository
import com.ancylostoma.raiz.data.db.RaizDatabase
import com.ancylostoma.raiz.data.prefs.ReminderPrefs
import com.ancylostoma.raiz.data.prefs.ScreenPrefsRepository
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.domain.PhrasePicker
import com.ancylostoma.raiz.domain.StageResolver
import com.ancylostoma.raiz.talk.Microphone
import com.ancylostoma.raiz.wallpaper.LiveWallpaperModel
import com.ancylostoma.raiz.wallpaper.WallpaperController
import com.ancylostoma.raiz.work.DailyPhraseNotifier
import com.ancylostoma.raiz.work.ReminderNotifier
import com.ancylostoma.raiz.work.WorkScheduler
import java.io.File
import java.time.Clock

/** Manual dependency injection (SPEC 2): one instance per process, built by [RaizApplication]. */
class AppContainer(context: Context) {
  private val appContext = context.applicationContext

  val clock: Clock = Clock.systemDefaultZone()
  /** The plan and the phrases follow the language of the app's own texts (values or values-es). */
  val content = ContentRepository.fromAssets(appContext.assets) { appContext.getString(R.string.locale_tag) }
  val database: RaizDatabase by lazy { RaizDatabase.create(appContext) }
  // Created here (one container per process) rather than with the top-level delegate,
  // so each Application instance, including each Robolectric test, gets its own store.
  private val store = PreferenceDataStoreFactory.create { appContext.preferencesDataStoreFile("settings") }
  val prefs = UserPrefsRepository(store)
  val screenPrefs = ScreenPrefsRepository(store)
  val reminderPrefs = ReminderPrefs(store)

  @Volatile private var resolver: StageResolver? = null

  /** Built again only when the plan changes, which happens when the app's language changes. */
  val stageResolver: StageResolver
    get() {
      val plan = content.plan
      return resolver?.takeIf { it.plan === plan } ?: StageResolver(plan).also { resolver = it }
    }

  val progress: ProgressRepository by lazy {
    ProgressRepository(database.taskDao(), database.habitDao(), clock)
  }

  val couple: CoupleRepository by lazy { CoupleRepository(database.choreDao()) }
  val reviews: ReviewRepository by lazy { ReviewRepository(database.reviewDao(), reminderPrefs, clock) }

  val phrases: PhraseRepository by lazy {
    PhraseRepository(content, database.phraseDao(), prefs, screenPrefs, PhrasePicker(), clock)
  }

  val talk: TalkRepository by lazy { TalkRepository(database.talkDao(), clock) }
  val microphone = Microphone(appContext)

  val screenPhrases: ScreenPhraseRepository by lazy { ScreenPhraseRepository(phrases, screenPrefs) }
  val wallpaper: WallpaperController by lazy { WallpaperController(appContext, screenPhrases, screenPrefs) }
  val liveWallpaper: LiveWallpaperModel by lazy { LiveWallpaperModel(screenPhrases, screenPrefs, clock, work::syncWallpaper) }
  val notifier: DailyPhraseNotifier by lazy { DailyPhraseNotifier(appContext, phrases, screenPrefs, clock) }
  val work: WorkScheduler by lazy { WorkScheduler(appContext, clock) }
  val reminderNotifier: ReminderNotifier by lazy {
    ReminderNotifier(appContext, prefs, reminderPrefs, screenPrefs, progress, { stageResolver }, clock)
  }
  val screenActions: ScreenActions by lazy { ScreenActions(appContext, screenPhrases, wallpaper) }
  val backup: BackupRepository by lazy {
    BackupRepository(database.backupDao(), store, File(appContext.filesDir, WallpaperController.PHOTO_FILE), clock)
  }
  val dataActions: DataActions by lazy { DataActions(appContext, backup, screenPrefs, reminderPrefs, work, clock) }
}
