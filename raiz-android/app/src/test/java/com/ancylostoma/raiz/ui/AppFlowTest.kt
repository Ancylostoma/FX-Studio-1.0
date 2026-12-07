package com.ancylostoma.raiz.ui

import android.Manifest
import android.app.Activity
import android.app.WallpaperManager
import android.content.pm.PackageManager
import android.content.Intent
import android.net.Uri
import android.graphics.Bitmap
import androidx.test.core.app.ApplicationProvider
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.isNotEnabled
import androidx.compose.ui.test.isNotSelected
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTextInput
import com.ancylostoma.raiz.MainActivity
import com.ancylostoma.raiz.talk.TurnCounter
import com.ancylostoma.raiz.talk.TurnCounterTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import androidx.compose.ui.test.performScrollToIndex
import com.ancylostoma.raiz.data.prefs.ThemeMode
import com.ancylostoma.raiz.RaizApplication
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowAudioRecord
import org.robolectric.shadows.ShadowToast
import java.io.File
import java.time.LocalDate
import java.time.format.DateTimeFormatter

/**
 * Phase 1 acceptance, end to end on the JVM: the real activity asks for the birth date
 * and Today shows the habits and tasks for 15 months. Also checks that nothing of the
 * removed crisis section is left, and saves screenshots to build/screenshots/.
 */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "es-w393dp-h852dp-xxhdpi")
class AppFlowTest {

  @get:Rule val compose = createAndroidComposeRule<MainActivity>()

  private fun waitForText(text: String) =
    compose.waitUntil(10_000) { compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty() }

  /**
   * For results of work on another thread (export, import, delete): they come back to a
   * coroutine that the test clock runs, and waitUntil alone does not move that clock.
   */
  private fun waitAfterWork(what: String, condition: () -> Boolean) {
    repeat(200) {
      compose.waitForIdle()
      if (condition()) return
      Thread.sleep(25)
      compose.mainClock.advanceTimeBy(50)
    }
    throw AssertionError("still waiting for $what; last toast: ${ShadowToast.getTextOfLatestToast()}")
  }

  private fun waitForTextAfterWork(text: String) =
    waitAfterWork(text) { compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty() }

  /** [dialog]: a dialog is its own window, so it is captured on its own. */
  private fun shot(name: String, dialog: Boolean = false) {
    compose.waitForIdle()
    val root = if (dialog) compose.onNode(isDialog()) else compose.onAllNodes(isRoot())[0]
    val bitmap = root.captureToImage().asAndroidBitmap()
    val dir = File("build/screenshots").apply { mkdirs() }
    File(dir, "$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
  }

  private fun scrollTo(text: String): SemanticsNodeInteraction {
    compose.onNode(hasScrollAction()).performScrollToNode(hasText(text, substring = true))
    return compose.onNodeWithText(text, substring = true)
  }

  /** Settings sections are folded cards: this opens one by its title. */
  private fun openCard(title: String) {
    compose.onNode(hasScrollAction()).performScrollToNode(hasText(title))
    compose.onNodeWithText(title).performClick()
    compose.waitForIdle()
  }

  /** The date picker's own texts (Material) and the typed format, in the test's language. */
  private class Picker(val open: String, val textMode: String, val field: String, val typed: String, val ok: String, val chosen: String)

  private val spanishPicker = Picker("Elegir fecha de nacimiento", "Cambiar al modo de introducción de texto", "Fecha", "ddMMyyyy", "Aceptar", "Nació el")

  /** Enters the birth date through the picker's text mode, as a person typing it would. */
  private fun pickBirthDate(date: LocalDate, p: Picker = spanishPicker) {
    compose.onNodeWithText(p.open).performScrollTo().performClick()
    compose.onNodeWithContentDescription(p.textMode).performClick()
    compose.onNode(hasSetTextAction() and hasText(p.field, substring = true)).performTextInput(
      date.format(DateTimeFormatter.ofPattern(p.typed)),
    )
    compose.onNodeWithText(p.ok).performClick()
    waitForText(p.chosen)
  }

  private fun assertNoCrisisContent() {
    listOf("Momento difícil", "988", "911", "Líneas de ayuda", "Contactos de confianza", "Chequeo del domingo").forEach {
      assertEquals("\"$it\" is gone", 0, compose.onAllNodesWithText(it, substring = true).fetchSemanticsNodes().size)
    }
  }

  @Test fun onboardingThenTodayFor15Months() {
    val birth = LocalDate.now().minusMonths(15)

    // Step 1: welcome, birth date (required), name, who uses the app.
    waitForText("Te damos la bienvenida a Raíz")
    compose.onNodeWithText("¿Cuándo nació tu hija o hijo?").assertExists()
    shot("01_onboarding_child")
    pickBirthDate(birth)
    compose.onNode(hasSetTextAction() and hasText("Nombre (opcional)")).performScrollTo().performTextInput("Sofía")
    compose.onNodeWithText("Siguiente").performScrollTo().performClick()

    // Step 2: medical notice, privacy and notifications. No contacts, no Sunday check.
    waitForText("Antes de empezar")
    assertNoCrisisContent()
    shot("02_onboarding_final")
    compose.onNodeWithText("Empezar").performScrollTo().performClick()

    // Today for a 15-month-old: stage 1, the 10 core habits and the first tasks of block 15–16.
    waitForText("Hábitos de hoy")
    waitForText("FRASE DEL DÍA") // the phrase is picked off the main thread
    compose.onNodeWithText("Sofía").assertExists()
    compose.onNodeWithText("1 año y 3 meses").assertExists()
    compose.onNodeWithText("Etapa 1: 15 a 24 meses").assertExists()
    assertNoCrisisContent()
    shot("03_today")
    scrollTo("Sueño a hora fija").assertExists() // habit 1
    compose.onNodeWithText("0 de 10").assertExists()
    shot("04_today_habits")
    scrollTo("Tu teléfono guardado").assertExists() // habit 10
    scrollTo("Fijar hora de dormir y la rutina de 5 pasos").assertExists() // e1-b1-t1
    scrollTo("Armar una biblioteca de 15–20 libros").assertExists() // e1-b1-t2
    scrollTo("Sacar el carné de la biblioteca").assertExists() // e1-b1-t3
    compose.onAllNodesWithText("Empezar los 10 min diarios").fetchSemanticsNodes().let { assertEquals("only 3 tasks", 0, it.size) }
    // Titles only: the how-to of a task opens from its info button.
    assertEquals(0, compose.onAllNodesWithText("Baño, dientes, cuento", substring = true).fetchSemanticsNodes().size)
    compose.onNodeWithContentDescription("Ver detalle: Fijar hora de dormir y la rutina de 5 pasos").performClick()
    waitForText("Baño, dientes, cuento, canción, luz.")
    shot("05_today_tasks")

    // Checking a task persists and brings the 4th one up.
    compose.onNodeWithText("Fijar hora de dormir", substring = true).performClick()
    waitForText("Empezar los 10 min diarios de juego especial")

    compose.onNodeWithText("Plan").performClick()
    waitForText("Qué pesa en cada etapa")
    shot("06_plan")
    scrollTo("15–16 meses")
    shot("07_plan_block")

    compose.onNodeWithText("Frases").performClick()
    waitForText("Favoritas")
    shot("08_phrases")

    compose.onNodeWithText("Ajustes").performClick()
    waitForText("Apariencia")
    assertNoCrisisContent()
    shot("09_settings")
    openCard("Tu hija o hijo")
    waitForText("Quién usa la app")
    openCard("Tu hija o hijo")
    openCard("Acerca de")
    scrollTo("Ver licencias").performClick()
    scrollTo("Material Symbols").assertExists()

    // Apariencia → Oscuro: the whole app turns dark at once and stays so.
    openCard("Apariencia")
    compose.onNodeWithText("Oscuro").performClick()
    val container = (compose.activity.application as RaizApplication).container
    compose.waitUntil(5_000) { runBlocking { container.prefs.settings.first().themeMode } == ThemeMode.DARK }
    waitForText("Tema: Oscuro")
    compose.onNode(hasScrollAction()).performScrollToIndex(0)
    shot("10_settings_dark")
  }

  @Test fun specialPlayTimer() {
    // Fast path through onboarding with today's date (born today: the plan has not started).
    waitForText("Elegir fecha de nacimiento")
    pickBirthDate(LocalDate.now())
    compose.onNodeWithText("Siguiente").performScrollTo().performClick()
    waitForText("Antes de empezar")
    compose.onNodeWithText("Empezar").performScrollTo().performClick()

    waitForText("El plan empieza a los 15 meses.")
    compose.onNodeWithText("Menos de 1 mes").assertExists()
    shot("11_today_before_plan")

    scrollTo("10 min de juego especial").performClick()
    waitForText("Tu peque dirige. Tú imitas y describes. Teléfono abajo.")
    shot("12_special_play")
  }

  /** "Ida y vuelta": the card on Today, the privacy promise, a session in real time and its week. */
  @Test fun idaYVueltaCountsAConversation() {
    val app = ApplicationProvider.getApplicationContext<RaizApplication>()
    shadowOf(app.packageManager).setSystemFeature(PackageManager.FEATURE_MICROPHONE, true)
    shadowOf(app).grantPermissions(Manifest.permission.RECORD_AUDIO)
    // Dad and toddler taking turns, then quiet; delivered at twice real time, as a microphone would.
    val sound = TurnCounterTest.Recording()
      .pause(0.3).voice(120.0, 1.0).pause(0.6).voice(400.0, 0.5)
      .pause(0.6).voice(125.0, 0.9).pause(0.5).voice(390.0, 0.5).pause(0.4)
      .shorts()
    var position = 0
    ShadowAudioRecord.setSource(object : ShadowAudioRecord.AudioRecordSource {
      override fun readInShortArray(audioData: ShortArray, offsetInShorts: Int, sizeInShorts: Int, isBlocking: Boolean): Int {
        Thread.sleep(sizeInShorts * 500L / TurnCounter.SAMPLE_RATE)
        val n = minOf(sizeInShorts, sound.size - position)
        if (n <= 0) {
          audioData.fill(0, offsetInShorts, offsetInShorts + sizeInShorts)
          return sizeInShorts
        }
        sound.copyInto(audioData, offsetInShorts, position, position + n)
        position += n
        return n
      }
    })
    try {
      waitForText("Elegir fecha de nacimiento")
      pickBirthDate(LocalDate.now().minusMonths(20))
      compose.onNode(hasSetTextAction() and hasText("Nombre (opcional)")).performScrollTo().performTextInput("Sofía")
      compose.onNodeWithText("Siguiente").performScrollTo().performClick()
      waitForText("Antes de empezar")
      compose.onNodeWithText("Empezar").performScrollTo().performClick()

      waitForText("FRASE DEL DÍA") // Today is loaded
      scrollTo("cuántas veces se responden")
      shot("39_today_talk_card")
      compose.onNodeWithText("Ida y vuelta").performClick()
      waitForText("No graba ni guarda el sonido")
      waitForText("Habla con Sofía como siempre")
      shot("40_talk_intro")

      compose.onNodeWithText("Empezar a escuchar").performClick()
      waitAfterWork("three turns") {
        compose.onAllNodes(SemanticsMatcher.expectValue(SemanticsProperties.ContentDescription, listOf("3 idas y vueltas")))
          .fetchSemanticsNodes().isNotEmpty()
      }
      compose.onNodeWithText("Pregunta algo y espera", substring = true).assertExists()
      shot("41_talk_listening")

      compose.onNodeWithText("Terminar").performClick()
      waitForTextAfterWork("Otra vez")
      waitForTextAfterWork("3 idas y vueltas en total")
      shot("42_talk_result")
    } finally {
      ShadowAudioRecord.clearSource()
    }
  }

  /** Phase 2: own phrases, actions on a phrase, the screens settings and the wallpaper. */
  @Test fun phrasesOnThePhoneScreens() {
    waitForText("Elegir fecha de nacimiento")
    pickBirthDate(LocalDate.now().minusMonths(18))
    compose.onNodeWithText("Siguiente").performScrollTo().performClick()
    waitForText("Antes de empezar")
    compose.onNodeWithText("Empezar").performScrollTo().performClick()
    waitForText("FRASE DEL DÍA")

    // Frases → Mis frases: write one, then its menu has the three actions.
    compose.onNodeWithText("Frases").performClick()
    waitForText("Favoritas")
    compose.onNodeWithText("Mis frases").performClick()
    waitForText("Todavía no escribiste ninguna")
    compose.onNodeWithText("Escribir una frase").performClick()
    compose.onNode(hasSetTextAction()).performTextInput("Hoy llego a cenar con el teléfono guardado.")
    shot("15_write_phrase")
    compose.onNodeWithText("Guardar").performClick()
    waitForText("Hoy llego a cenar con el teléfono guardado.")
    compose.onNodeWithText("MIS FRASES").assertExists()
    compose.onNodeWithContentDescription("Más opciones").performClick()
    compose.onNodeWithText("Usar como fondo ahora").assertExists()
    compose.onNodeWithText("Borrar").assertExists()
    shot("16_phrase_menu")
    compose.onNodeWithText("Fijar en el widget").performClick()

    // Ajustes: daily phrase with quiet hours, widget, wallpaper, which phrases.
    compose.onNodeWithText("Ajustes").performClick()
    waitForText("Apariencia")
    openCard("Frases en notificación")
    scrollTo("Silencio desde").assertExists()
    compose.onNodeWithText("22:00").assertExists()
    compose.onNodeWithText("20:30").assertExists()
    shot("17_settings_daily")
    openCard("Qué frases salen")
    scrollTo("Modo discreto").assertExists()
    shot("18_settings_rotation")

    // Animated wallpaper: the button opens the system's preview of it (SPEC 7.3).
    shadowOf(compose.activity.packageManager).setSystemFeature(PackageManager.FEATURE_LIVE_WALLPAPER, true)
    scrollTo("Fondo de pantalla").performClick()
    waitForText("Así se verá")
    compose.onNodeWithText("Poner fondo animado").performClick()
    val live = shadowOf(compose.activity).nextStartedActivity
    assertEquals(WallpaperManager.ACTION_CHANGE_LIVE_WALLPAPER, live.action)

    // Still wallpaper: preview, "Aplicar ahora" sets it, "Desactivar" explains how to go back.
    compose.waitUntil(15_000) { compose.onAllNodes(hasText("Aplicar ahora") and isEnabled()).fetchSemanticsNodes().isNotEmpty() }
    shot("19_wallpaper")
    compose.onNodeWithText("Aplicar ahora").performScrollTo().performClick()
    waitForText("Activado: la frase va cambiando.")
    val wallpapers = shadowOf(WallpaperManager.getInstance(ApplicationProvider.getApplicationContext()))
    assertNotNull(wallpapers.getBitmap(WallpaperManager.FLAG_SYSTEM))
    assertNotNull(wallpapers.getBitmap(WallpaperManager.FLAG_LOCK))
    compose.onNodeWithText("Desactivar").performScrollTo().performClick()
    waitForText("Para volver a tu fondo anterior, elígelo en los ajustes del teléfono.")
    shot("20_wallpaper_off")
  }

  @Config(qualifiers = "es-w393dp-h852dp-night-xxhdpi")
  @Test fun todayInDarkMode() {
    waitForText("Elegir fecha de nacimiento")
    shot("13_onboarding_dark")
    pickBirthDate(LocalDate.now().minusMonths(26))
    compose.onNodeWithText("Siguiente").performScrollTo().performClick()
    waitForText("Antes de empezar")
    compose.onNodeWithText("Empezar").performScrollTo().performClick()
    waitForText("FRASE DEL DÍA")
    shot("14_today_dark")
  }

  /**
   * Phase 4: the whole app in English, as on any phone whose language is not Spanish. With a
   * region, as on a real phone: a bare "en" makes Robolectric pick Material's pseudo-locale.
   */
  @Config(qualifiers = "en-rUS-w393dp-h852dp-xxhdpi")
  @Test fun englishForAnyOtherLanguage() {
    val picker = Picker("Choose date of birth", "Switch to text input mode", "Date", "MMddyyyy", "OK", "Born on")
    waitForText("Welcome to Raíz")
    shot("30_en_onboarding")
    pickBirthDate(LocalDate.now().minusMonths(15), picker)
    compose.onNode(hasSetTextAction() and hasText("Name (optional)")).performScrollTo().performTextInput("Sofia")
    compose.onNodeWithText("Next").performScrollTo().performClick()
    waitForText("Before you start")
    compose.onNodeWithText("Start").performScrollTo().performClick()

    // Today: the UI and the plan's content (assets/en) are both in English.
    waitForText("Today's habits")
    waitForText("PHRASE OF THE DAY")
    compose.onNodeWithText("1 year and 3 months").assertExists()
    compose.onNodeWithText("Stage 1: 15 to 24 months").assertExists()
    shot("31_en_today")
    scrollTo("Sleep at a fixed time").assertExists()
    scrollTo("Set a bedtime and the 5-step routine").assertExists()
    compose.onNodeWithContentDescription("Show details: Set a bedtime and the 5-step routine").performClick()
    waitForText("Bath, teeth, story, song, lights.")
    shot("32_en_today_tasks")

    compose.onNodeWithText("Plan").performClick()
    waitForText("What matters most at each stage")
    shot("33_en_plan")
    compose.onNodeWithText("Phrases").performClick()
    waitForText("Favorites")
    waitForText("Growing as a person")
    shot("34_en_phrases")
    compose.onNodeWithText("Settings").performClick()
    waitForText("Appearance")
    openCard("Appearance")
    waitForText("Language")
    shot("35_en_settings")
  }

  /** The system file picker, as the app sees it: it asked, and the person chose [file]. */
  private fun answerFilePicker(action: String, file: File) {
    compose.waitForIdle()
    val asked = shadowOf(compose.activity).nextStartedActivityForResult
    assertEquals(action, asked.intent.action)
    shadowOf(compose.activity).receiveResult(asked.intent, Activity.RESULT_OK, Intent().setData(Uri.fromFile(file)))
  }

  private fun waitForToast(text: String) = waitAfterWork("toast \"$text\"") { ShadowToast.getTextOfLatestToast() == text }


  /** Phase 3 acceptance (SPEC 6.10): a copy exported here comes back whole in an empty app. */
  @Test fun exportDeleteEverythingAndImportTheCopy() {
    waitForText("Elegir fecha de nacimiento")
    pickBirthDate(LocalDate.now().minusMonths(15))
    compose.onNode(hasSetTextAction() and hasText("Nombre (opcional)")).performScrollTo().performTextInput("Sofía")
    compose.onNodeWithText("Siguiente").performScrollTo().performClick()
    waitForText("Antes de empezar")
    compose.onNodeWithText("Empezar").performScrollTo().performClick()
    waitForText("Hábitos de hoy")
    scrollTo("Fijar hora de dormir").performClick()
    waitForText("Empezar los 10 min diarios de juego especial")

    // Ajustes → Tus datos → Exportar: the copy is written to the file the person chose.
    compose.onNodeWithText("Ajustes").performClick()
    waitForText("Apariencia")
    openCard("Tus datos")
    scrollTo("Borrar todos mis datos")
    shot("21_settings_data")
    val copy = File(ApplicationProvider.getApplicationContext<android.content.Context>().cacheDir, "raiz-copia.json")
    copy.writeText("")
    compose.onNodeWithText("Exportar una copia").performClick()
    answerFilePicker(Intent.ACTION_CREATE_DOCUMENT, copy)
    waitForToast("Copia guardada.")
    assertTrue(copy.readText().contains("\"child_name\": \"Sofía\""))

    // Borrar todos mis datos, after a confirmation: back to the welcome screen, empty.
    compose.onNodeWithText("Borrar todos mis datos").performClick()
    waitForText("¿Borrar todos tus datos?")
    shot("22_delete_confirm", dialog = true)
    compose.onNodeWithText("Borrar todo").performClick()
    waitForTextAfterWork("Te damos la bienvenida a Raíz")
    assertEquals(0, compose.onAllNodesWithText("Nació el", substring = true).fetchSemanticsNodes().size)

    // The welcome screen takes the copy back, after showing what is in it.
    compose.onNodeWithText("¿Ya usabas Raíz? Importar una copia").performScrollTo().performClick()
    answerFilePicker(Intent.ACTION_OPEN_DOCUMENT, copy)
    waitForTextAfterWork("¿Importar esta copia?")
    compose.onNodeWithText("Sofía", substring = true).assertExists()
    compose.onNodeWithText("Tareas hechas: 1", substring = true).assertExists()
    shot("23_import_confirm", dialog = true)
    compose.onNodeWithText("Importar").performClick()

    waitForTextAfterWork("Hábitos de hoy")
    compose.onNodeWithText("Sofía").assertExists()
    compose.onNodeWithText("1 año y 3 meses").assertExists()
    scrollTo("Empezar los 10 min diarios de juego especial").assertExists() // the checked task stayed checked
  }

  /** Phase 3: the phrase read in big letters, and the quarterly review from Plan. */
  @Test fun bigPhraseAndQuarterlyReview() {
    waitForText("Elegir fecha de nacimiento")
    pickBirthDate(LocalDate.now().minusMonths(15))
    compose.onNodeWithText("Siguiente").performScrollTo().performClick()
    waitForText("Antes de empezar")
    compose.onNodeWithText("Empezar").performScrollTo().performClick()
    waitForText("FRASE DEL DÍA")

    // Tapping the phrase opens it full screen, as a tapped notification does.
    val readable = SemanticsMatcher("opens the reading screen") {
      SemanticsActions.OnClick in it.config && it.config[SemanticsActions.OnClick].label == "Leer en pantalla completa"
    }
    compose.onNode(readable).performClick()
    waitForText("Otra frase")
    shot("24_read_phrase")
    compose.onNodeWithContentDescription("Cerrar").performClick()
    waitForText("Hábitos de hoy")
    // The weekly summary starts with the first checked habit.
    scrollTo("Sueño a hora fija").performClick()
    waitForTextAfterWork("Esta semana: 0 de 1 día con")

    // Plan → "Hacer la revisión": eight areas, saved only when all are answered.
    compose.onNodeWithText("Plan").performClick()
    waitForText("Hacer la revisión")
    compose.onNodeWithText("Hacer la revisión").performClick()
    waitForText("Ocho preguntas")
    shot("25_review")
    scrollTo("Guardar la revisión")
    compose.onNode(hasText("Guardar la revisión") and isNotEnabled()).assertExists()
    repeat(8) {
      val unanswered = hasText("Sí") and isNotSelected()
      compose.onNode(hasScrollAction()).performScrollToNode(unanswered)
      compose.onAllNodes(unanswered)[0].performClick()
    }
    // A "No" shows what to do about it.
    compose.onAllNodesWithText("No")[0].performClick()
    waitForText("Qué hacer:")
    shot("26_review_no")
    scrollTo("Guardar la revisión").performClick()
    waitAfterWork("the review saved") { ShadowToast.getTextOfLatestToast()?.startsWith("Guardada. La próxima, el ") == true }
    waitForTextAfterWork("Hacer la revisión") // back on Plan

    compose.onNodeWithText("Hacer la revisión").performClick()
    waitForText("Ocho preguntas")
    scrollTo("Revisiones anteriores (1)").assertExists()
  }
}
