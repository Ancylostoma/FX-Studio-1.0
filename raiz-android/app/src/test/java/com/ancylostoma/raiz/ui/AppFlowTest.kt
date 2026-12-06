package com.ancylostoma.raiz.ui

import android.app.Activity
import android.app.WallpaperManager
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
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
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
@Config(qualifiers = "w393dp-h852dp-xxhdpi")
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

  /** Enters the birth date through the picker's text mode, as a person typing it would. */
  private fun pickBirthDate(date: LocalDate) {
    compose.onNodeWithText("Elegir fecha de nacimiento").performScrollTo().performClick()
    compose.onNodeWithContentDescription("Switch to text input mode").performClick()
    compose.onNode(hasSetTextAction() and hasText("Date", substring = true)).performTextInput(
      date.format(DateTimeFormatter.ofPattern("MMddyyyy")),
    )
    compose.onNodeWithText("Aceptar").performClick()
    waitForText("Nació el")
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
    scrollTo("Decidir la política de idiomas").assertExists() // e1-b1-t3
    compose.onAllNodesWithText("Empezar los 10 min diarios").fetchSemanticsNodes().let { assertEquals("only 3 tasks", 0, it.size) }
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
    waitForText("Quién usa la app")
    assertNoCrisisContent()
    shot("09_settings")
    scrollTo("Licencias de las tipografías").assertExists()
    shot("10_settings_about")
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
    waitForText("Quién usa la app")
    scrollTo("Silencio desde").assertExists()
    compose.onNodeWithText("22:00").assertExists()
    compose.onNodeWithText("20:30").assertExists()
    shot("17_settings_daily")
    scrollTo("Modo discreto").assertExists()
    shot("18_settings_rotation")

    // Wallpaper: preview, "Aplicar ahora" sets it, "Desactivar" explains how to go back.
    scrollTo("Configurar el fondo").performClick()
    waitForText("Así se verá")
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

  @Config(qualifiers = "w393dp-h852dp-night-xxhdpi")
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
    waitForText("Quién usa la app")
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
