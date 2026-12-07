package com.ancylostoma.raiz.data

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.Preferences
import androidx.room.Room
import com.ancylostoma.raiz.data.backup.BackupRepository
import com.ancylostoma.raiz.data.backup.ImportCheck
import com.ancylostoma.raiz.data.db.CustomPhrase
import com.ancylostoma.raiz.data.db.FavoritePhrase
import com.ancylostoma.raiz.data.db.HabitLog
import com.ancylostoma.raiz.data.db.RaizDatabase
import com.ancylostoma.raiz.data.db.ShownPhrase
import com.ancylostoma.raiz.data.db.TaskState
import com.ancylostoma.raiz.data.prefs.Caregiver
import com.ancylostoma.raiz.data.prefs.PhraseSlot
import com.ancylostoma.raiz.data.prefs.ReminderPrefs
import com.ancylostoma.raiz.data.prefs.ScreenPrefsRepository
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.data.prefs.WallpaperInterval
import com.ancylostoma.raiz.data.prefs.WallpaperTarget
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import java.io.File
import java.time.Clock
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneOffset

/** SPEC 6.10: an exported copy can be imported into a clean install, and nothing else gets in. */
@RunWith(RobolectricTestRunner::class)
class BackupRepositoryTest {

  @get:Rule val tmp = TemporaryFolder()

  private val today = LocalDate.parse("2026-12-06")
  private val clock = Clock.fixed(LocalDateTime.parse("${today}T09:30:00").toInstant(ZoneOffset.UTC), ZoneOffset.UTC)
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val opened = mutableListOf<RaizDatabase>()

  /** One phone: its own database, settings file and wallpaper photo. */
  private inner class Phone {
    val db = Room.inMemoryDatabaseBuilder(RuntimeEnvironment.getApplication(), RaizDatabase::class.java).build().also { opened += it }
    val dir = tmp.newFolder()
    val store: DataStore<Preferences> = PreferenceDataStoreFactory.create(scope = scope) { File(dir, "settings.preferences_pb") }
    val photo = File(dir, "wallpaper_photo.jpg")
    val user = UserPrefsRepository(store)
    val screen = ScreenPrefsRepository(store)
    val reminders = ReminderPrefs(store)
    val backup = BackupRepository(db.backupDao(), store, photo, clock)
  }

  @After fun tearDown() {
    opened.forEach { it.close() }
    scope.cancel()
  }

  /** Fills a phone the way months of use would, touching every kind of setting. */
  private suspend fun Phone.useForMonths() {
    user.completeOnboarding(today.minusMonths(17), "Sofía", Caregiver.DAD)
    user.setDailyPhrase(com.ancylostoma.raiz.data.prefs.DailyPhrase("f-012", today))
    user.setThemeMode(com.ancylostoma.raiz.data.prefs.ThemeMode.DARK)
    screen.setActiveCategories(setOf("paciencia", "juego"))
    screen.setIncludeCustom(false)
    screen.setDiscreet(false)
    screen.setWallpaperEnabled(true)
    screen.setWallpaperInterval(WallpaperInterval.EVERY_12H)
    screen.setWallpaperTarget(WallpaperTarget.LOCK)
    screen.setWallpaperGradient(3)
    screen.setWallpaperUsePhoto(true)
    screen.setWallpaperPhrase("f-020")
    screen.setNotificationsEnabled(true)
    screen.setSlotTime(PhraseSlot.MORNING, LocalTime.of(7, 15))
    screen.setSlotEnabled(PhraseSlot.MIDDAY, false)
    screen.setSlotTime(PhraseSlot.NIGHT, LocalTime.of(21, 0))
    screen.setQuietHours(LocalTime.of(23, 0), LocalTime.of(6, 30))
    screen.setNotificationSent(LocalDateTime.parse("${today}T08:00"))
    screen.setWidgetPhrase("c1", pinned = true)
    reminders.setReviewDue(today.plusDays(40))
    reminders.setReviewReminded(today.minusDays(50))
    reminders.addConsultReminded("e1-b2-t1")

    val progress = ProgressRepository(db.taskDao(), db.habitDao(), clock)
    progress.setTaskDone("e1-b1-t1", true)
    progress.setTaskDone("e1-b1-t2", true)
    progress.setTaskDone("e1-b1-t3", false)
    progress.setHabitDone(today.minusDays(1), "h1", true)
    progress.setHabitDone(today.minusDays(1), "h2", true)
    progress.setHabitDone(today, "h1", true)
    progress.setHabitDone(today, "h3", false)
    ReviewRepository(db.reviewDao(), reminders, clock).save(
      listOf(AreaAnswer("Sueño", ReviewAnswer.YES, "Duerme a las 8"), AreaAnswer("Pantallas", ReviewAnswer.PARTLY)),
    )
    reminders.setReviewDue(today.plusDays(40)) // as if the review was 50 days ago
    CoupleRepository(db.choreDao()).choose("Llevar la ropa a la lavandería", today)
    db.phraseDao().insertCustom(CustomPhrase(text = "Hoy llego a cenar con el teléfono guardado.", category = "propia"))
    db.phraseDao().addFavorite(FavoritePhrase("f-003"))
    db.phraseDao().addFavorite(FavoritePhrase("c1"))
    db.phraseDao().recordShown(ShownPhrase(phraseId = "f-001", shownAt = 1L))
    val talk = TalkRepository(db.talkDao(), clock)
    talk.save(startedAt = clock.millis() - 86_400_000, elapsedMs = 420_000, turns = 38)
    talk.save(startedAt = clock.millis() - 3_600_000, elapsedMs = 180_000, turns = 12)
    photo.writeText("jpeg")
  }

  private fun settingsOf(text: String) = Json.parseToJsonElement(text).jsonObject.getValue("ajustes").jsonObject.keys

  @Test fun aCopyComesBackWholeOnACleanPhone() = runBlocking {
    val old = Phone().apply { useForMonths() }
    val text = old.backup.export()

    val fresh = Phone()
    val check = fresh.backup.check(text)
    check as ImportCheck.Ready
    with(check.backup.summary) {
      assertEquals(LocalDateTime.parse("${today}T09:30:00"), createdAt)
      assertEquals("Sofía", childName)
      assertEquals(2, tasksDone)
      assertEquals(2, habitDays)
      assertEquals(1, reviews)
      assertEquals(1, ownPhrases)
    }
    fresh.backup.restore(check.backup)

    // The same data, field by field, through the repositories the screens use.
    assertEquals(old.user.settings.first(), fresh.user.settings.first())
    assertEquals(old.user.dailyPhrase.first(), fresh.user.dailyPhrase.first())
    assertEquals(old.screen.rotation.first(), fresh.screen.rotation.first())
    assertEquals(old.screen.notifications.first().copy(lastSent = null), fresh.screen.notifications.first())
    assertEquals(old.screen.widget.first(), fresh.screen.widget.first())
    assertEquals(old.reminders.state.first(), fresh.reminders.state.first())
    val wallpaper = fresh.screen.wallpaper.first()
    assertEquals(old.screen.wallpaper.first().copy(enabled = false, usePhoto = false), wallpaper)
    assertEquals(old.db.backupDao().read(), fresh.db.backupDao().read())
    assertEquals(listOf(38, 12), fresh.db.backupDao().talks().map { it.turns })
    assertTrue(ReviewRepository(fresh.db.reviewDao(), fresh.reminders, clock).history.first().single().answers[0].note == "Duerme a las 8")

    // And exporting again gives the very same file.
    assertEquals(text, fresh.backup.export())
  }

  /** Every setting the app writes is either in the copy or deliberately kept on the phone. */
  @Test fun noSettingIsLeftOutByAccident() = runBlocking {
    val phone = Phone().apply { useForMonths() }
    val written = phone.store.data.first().asMap().keys.map { it.name }.toSet()
    val local = setOf("wallpaper_enabled", "wallpaper_use_photo", "notif_last_slot", "widget_updated_at")
    assertEquals(written - local, settingsOf(phone.backup.export()))
  }

  @Test fun importReplacesWhatThePhoneHadButKeepsItsWallpaper() = runBlocking {
    val text = Phone().apply { useForMonths() }.backup.export()
    val other = Phone()
    other.user.completeOnboarding(today.minusMonths(30), "Mateo", Caregiver.MOM)
    other.screen.setWallpaperEnabled(true)
    other.db.taskDao().upsert(TaskState("e2-b1-t1", done = true, doneAt = 5L))
    other.db.habitDao().upsert(HabitLog(today, "h9", true))
    other.db.phraseDao().insertCustom(CustomPhrase(text = "Otra frase", category = "propia"))
    other.db.phraseDao().insertCustom(CustomPhrase(text = "Y otra", category = "propia"))

    other.backup.restore((other.backup.check(text) as ImportCheck.Ready).backup)

    assertEquals("Sofía", other.user.settings.first().childName)
    assertEquals(Caregiver.DAD, other.user.settings.first().caregiver)
    val tables = other.db.backupDao().read()
    assertEquals(listOf("e1-b1-t1", "e1-b1-t2", "e1-b1-t3"), tables.tasks.map { it.taskId })
    assertFalse(tables.habits.any { it.habitId == "h9" })
    assertEquals(listOf(1L), tables.customPhrases.map { it.id }) // ids kept: "c1" is still the favorite
    assertTrue("this phone's wallpaper keeps rotating", other.screen.wallpaper.first().enabled)
  }

  @Test fun aBadFileChangesNothing() = runBlocking {
    val good = Phone().apply { useForMonths() }.backup.export()
    val phone = Phone()
    phone.user.completeOnboarding(today.minusMonths(20), "Mateo", Caregiver.DAD)

    fun reason(text: String) = (phone.backup.check(text) as? ImportCheck.Problem)?.reason
    assertEquals(ImportCheck.Reason.NOT_A_COPY, reason("hola"))
    assertEquals(ImportCheck.Reason.NOT_A_COPY, reason("[1, 2]"))
    assertEquals(ImportCheck.Reason.NOT_A_COPY, reason(good.replace("\"app\": \"raiz\"", "\"app\": \"otra\"")))
    assertEquals(ImportCheck.Reason.NEWER_APP, reason(good.replace("\"formato\": 1", "\"formato\": 2")))
    assertEquals(ImportCheck.Reason.DAMAGED, reason(good.replace("\"formato\": 1", "\"formato\": \"uno\"")))
    assertEquals("a copy cut in half", ImportCheck.Reason.DAMAGED, reason(good.substring(0, good.length / 2)))
    val birth = today.minusMonths(17).toString()
    assertEquals(ImportCheck.Reason.DAMAGED, reason(good.replace("\"birth_date\": \"$birth\"", "\"birth_date\": \"ayer\"")))
    assertEquals(ImportCheck.Reason.DAMAGED, reason(good.replace("\"birth_date\": \"$birth\",", "")))
    assertEquals(ImportCheck.Reason.DAMAGED, reason(good.replace("\"rotation_discreet\": false", "\"rotation_discreet\": \"no\"")))
    assertEquals(ImportCheck.Reason.DAMAGED, reason(good.replace("\"quiet_start_minutes\": 1380", "\"quiet_start_minutes\": 5000")))
    assertEquals(ImportCheck.Reason.DAMAGED, reason(good.replace("\"caregiver\": \"DAD\"", "\"caregiver\": \"ABUELO\"")))
    assertEquals(ImportCheck.Reason.DAMAGED, reason(good.replace("Llevar la ropa a la lavandería", "x".repeat(81))))
    assertEquals(ImportCheck.Reason.DAMAGED, reason(good.replace("\"turnos\": 38", "\"turnos\": -1")))

    // A setting from a newer build of the same format is ignored, not a reason to refuse.
    val withExtra = good.replace("\"ajustes\": {", "\"ajustes\": {\n        \"algo_nuevo\": true,")
    assertTrue(phone.backup.check(withExtra) is ImportCheck.Ready)

    assertEquals("nothing was touched", "Mateo", phone.user.settings.first().childName)
  }

  /** Copies made before "Ida y vuelta" have no "conversaciones": they still import. */
  @Test fun aCopyFromBeforeTalkSessionsStillImports() = runBlocking {
    val text = Phone().apply { useForMonths() }.backup.export()
    val root = Json.parseToJsonElement(text).jsonObject
    assertTrue("conversaciones" in root)
    val older = JsonObject(root - "conversaciones").toString()

    val phone = Phone()
    val check = phone.backup.check(older)
    check as ImportCheck.Ready
    phone.backup.restore(check.backup)
    assertTrue(phone.db.backupDao().talks().isEmpty())
    assertEquals(2, phone.db.backupDao().read().tasks.count { it.done })
  }

  @Test fun deleteAllLeavesAnEmptyApp() = runBlocking {
    val phone = Phone().apply { useForMonths() }
    phone.backup.deleteAll()

    val t = phone.db.backupDao().read()
    assertTrue(t.tasks.isEmpty() && t.habits.isEmpty() && t.reviews.isEmpty())
    assertTrue(t.chores.isEmpty() && t.favorites.isEmpty() && t.customPhrases.isEmpty())
    assertTrue(t.talks.isEmpty())
    assertTrue(phone.db.phraseDao().recentlyShown(10).isEmpty())
    assertTrue(phone.store.data.first().asMap().isEmpty())
    assertFalse(phone.user.settings.first().onboardingDone)
    assertFalse(phone.photo.exists())
  }
}
