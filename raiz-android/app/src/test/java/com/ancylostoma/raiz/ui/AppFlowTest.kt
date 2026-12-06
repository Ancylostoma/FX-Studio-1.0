package com.ancylostoma.raiz.ui

import android.content.Intent
import android.graphics.Bitmap
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTextInput
import com.ancylostoma.raiz.MainActivity
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.time.LocalDate
import java.time.format.DateTimeFormatter

/**
 * Phase 1 acceptance, end to end on the JVM: the real activity asks for the birth date
 * and Today shows the habits and tasks for 15 months. Also checks that the 988 dialer
 * is two taps away, and saves screenshots to build/screenshots/.
 */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w393dp-h852dp-xxhdpi")
class AppFlowTest {

  @get:Rule val compose = createAndroidComposeRule<MainActivity>()

  private fun waitForText(text: String) =
    compose.waitUntil(10_000) { compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty() }

  private fun shot(name: String) {
    compose.waitForIdle()
    val bitmap = compose.onAllNodes(isRoot())[0].captureToImage().asAndroidBitmap()
    val dir = File("build/screenshots").apply { mkdirs() }
    File(dir, "$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
  }

  private fun scrollTo(text: String): SemanticsNodeInteraction {
    compose.onNode(hasScrollAction()).performScrollToNode(hasText(text, substring = true))
    return compose.onNodeWithText(text, substring = true)
  }

  @Test fun onboardingThenTodayFor15Months() {
    val birth = LocalDate.now().minusMonths(15)

    // Step 1: birth date (required), name, who uses the app.
    waitForText("¿Cuándo nació tu hija o hijo?")
    shot("01_onboarding_child")
    compose.onNodeWithText("Elegir fecha de nacimiento").performClick()
    compose.onNodeWithContentDescription("Switch to text input mode").performClick()
    compose.onNode(hasSetTextAction() and hasText("Date", substring = true)).performTextInput(
      birth.format(DateTimeFormatter.ofPattern("MMddyyyy")),
    )
    compose.onNodeWithText("Aceptar").performClick()
    waitForText("Nació el")
    compose.onNode(hasSetTextAction() and hasText("Nombre (opcional)")).performTextInput("Sofía")
    compose.onNodeWithText("Siguiente").performClick()

    // Step 2: trusted contacts (optional).
    waitForText("Contactos de confianza")
    shot("02_onboarding_contacts")
    compose.onNodeWithText("Omitir").performClick()

    // Step 3: medical notice, notifications, Sunday check.
    waitForText("Antes de empezar")
    shot("03_onboarding_final")
    compose.onNodeWithText("Empezar").performClick()

    // Today for a 15-month-old: stage 1, the 10 core habits and the first tasks of block 15–16.
    waitForText("Hábitos de hoy")
    compose.onNodeWithText("Sofía · 1 año y 3 meses").assertExists()
    compose.onNodeWithText("Etapa 1: 15 a 24 meses").assertExists()
    compose.onNodeWithText("Sueño a hora fija").assertExists()
    shot("04_today")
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
    shot("09_settings")

    // Momento difícil → 988 dialer: two taps from any screen (SPEC 12, phase 3 criterion).
    compose.onNodeWithContentDescription("Momento difícil: llamar o pedir ayuda").performClick()
    waitForText("Si tú o tu bebé están en peligro")
    shot("10_sos")
    compose.onNodeWithText("Llamar al 988").performClick()
    val dial = shadowOf(compose.activity).nextStartedActivity
    assertEquals(Intent.ACTION_DIAL, dial.action)
    assertEquals("tel:988", dial.data.toString())

    compose.onNodeWithText("Líneas de ayuda").performClick()
    waitForText("Postpartum Support International")
    shot("11_sos_lines")
  }

  @Test fun specialPlayTimer() {
    // Fast path through onboarding with today's date (born today: the plan has not started).
    waitForText("Elegir fecha de nacimiento")
    compose.onNodeWithText("Elegir fecha de nacimiento").performClick()
    compose.onNodeWithContentDescription("Switch to text input mode").performClick()
    compose.onNode(hasSetTextAction() and hasText("Date", substring = true)).performTextInput(
      LocalDate.now().format(DateTimeFormatter.ofPattern("MMddyyyy")),
    )
    compose.onNodeWithText("Aceptar").performClick()
    compose.onNodeWithText("Siguiente").performClick()
    compose.onNodeWithText("Omitir").performClick()
    compose.onNodeWithText("Empezar").performClick()

    waitForText("El plan empieza a los 15 meses.")
    compose.onNodeWithText("Menos de 1 mes").assertExists()
    shot("12_today_before_plan")

    scrollTo("10 min de juego especial").performClick()
    waitForText("Tu peque dirige. Tú imitas y describes. Teléfono abajo.")
    shot("13_special_play")
  }
}
