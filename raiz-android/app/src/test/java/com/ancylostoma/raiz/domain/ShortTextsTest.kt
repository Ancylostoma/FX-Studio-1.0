package com.ancylostoma.raiz.domain

import com.ancylostoma.raiz.TestAssets
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class ShortTextsTest {

  @Test fun colonSplitsTitleFromHow() {
    val s = ShortTexts.split("Decidir la política de idiomas: español en casa siempre.")
    assertEquals("Decidir la política de idiomas", s.title)
    assertEquals("Español en casa siempre.", s.detail)
  }

  @Test fun theFirstSeparatorWins() {
    val s = ShortTexts.split("Hitos de 18 meses (CDC): se aleja pero mira; señala.")
    assertEquals("Hitos de 18 meses (CDC)", s.title)
    assertEquals("Se aleja pero mira; señala.", s.detail)
  }

  @Test fun anEndingParenthesisBecomesTheDetail() {
    val s = ShortTexts.split("Fijar hora de dormir y la rutina de 5 pasos (baño, dientes, cuento, canción, luz).")
    assertEquals("Fijar hora de dormir y la rutina de 5 pasos", s.title)
    assertEquals("Baño, dientes, cuento, canción, luz.", s.detail)
  }

  @Test fun aParenthesisInTheMiddleStays() {
    val s = ShortTexts.split("Esperar turnos cortos (5–10 s) en juegos de pelota.")
    assertEquals("Esperar turnos cortos (5–10 s) en juegos de pelota", s.title)
    assertNull(s.detail)
  }

  @Test fun shortLinesStayWhole() {
    val s = ShortTexts.split("Empezar los 10 min diarios de juego especial.")
    assertEquals("Empezar los 10 min diarios de juego especial", s.title)
    assertNull(s.detail)
  }

  /** Every task of the real plan, in each language: a non-empty title, and no words lost. */
  @Test fun everyPlanTaskSplitsWithoutLosingWords() {
    val lines = StringBuilder()
    val tasks = listOf("es", "en").flatMap { TestAssets.plan(it).stages }.flatMap { it.blocks }.flatMap { it.tasks }
    tasks.forEach { task ->
      val s = ShortTexts.split(task.text)
      assertTrue(task.id, s.title.isNotBlank())
      val words = { t: String -> t.lowercase().split(Regex("[^\\p{L}\\p{N}]+")).filter { it.isNotEmpty() } }
      assertEquals(task.id, words(task.text), words(s.title + " " + s.detail.orEmpty()))
      lines.append("${task.id} | ${s.title} || ${s.detail}\n")
    }
    File("build/short_texts.txt").writeText(lines.toString())
  }
}
