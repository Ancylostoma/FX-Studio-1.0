package com.ancylostoma.raiz.data

import com.ancylostoma.raiz.TestAssets
import com.ancylostoma.raiz.data.assets.Moment
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** SPEC 3.1: the assets parse with the strict models and have the expected counts. */
class AssetCountsTest {

  @Test fun planCounts() {
    val plan = TestAssets.plan
    assertEquals(6, plan.stages.size)
    assertEquals(27, plan.stages.sumOf { it.blocks.size })
    assertEquals(142, plan.stages.sumOf { s -> s.blocks.sumOf { it.tasks.size } })
    assertEquals(10, plan.coreHabits.habits.size)
    assertEquals(8, plan.quarterlyReview.size)
    assertEquals(7, plan.pillars.size)
    assertEquals(7, plan.emphasisByStage.size)
    assertTrue(plan.emphasisByStage.all { it.levels.size == plan.stages.size && it.levels.all { l -> l in 1..3 } })
  }

  @Test fun phraseCounts() {
    val book = TestAssets.phrases
    assertEquals(110, book.phrases.size)
    assertEquals(14, book.categories.size)
    assertEquals(38, book.phrases.count { it.isMasculine })
    val categoryIds = book.categories.map { it.id }.toSet()
    assertTrue("every phrase has a known category", book.phrases.all { it.category in categoryIds })
    assertTrue("every moment parsed", book.phrases.all { it.moment in Moment.entries })
  }

  @Test fun safetyPhrasesAreTheFourCrisisOnes() {
    // These are filtered out in code (DECISIONS.md); the JSON stays as delivered.
    val ids = TestAssets.phrases.phrases.filter { it.safety }.map { it.id }
    assertEquals(listOf("f42", "f45", "f51", "f100"), ids)
  }

  @Test fun helpFileIsGone() {
    assertFalse("ayuda.json was removed with Momento difícil", File("src/main/assets/ayuda.json").exists())
  }

  @Test fun fontLicensesShip() {
    val content = TestAssets.content()
    listOf("OFL-Lora.txt", "OFL-NunitoSans.txt").forEach {
      assertTrue(it, content.license(it).contains("SIL OPEN FONT LICENSE"))
    }
  }

  @Test fun idsAreUnique() {
    val taskIds = TestAssets.plan.stages.flatMap { s -> s.blocks.flatMap { b -> b.tasks.map { it.id } } }
    assertEquals(taskIds.size, taskIds.toSet().size)
    val blockIds = TestAssets.plan.stages.flatMap { s -> s.blocks.map { it.id } }
    assertEquals(blockIds.size, blockIds.toSet().size)
    val phraseIds = TestAssets.phrases.phrases.map { it.id }
    assertEquals(phraseIds.size, phraseIds.toSet().size)
  }

  @Test fun stagesCoverThePlanWithoutGaps() {
    val stages = TestAssets.plan.stages.sortedBy { it.fromMonths }
    stages.zipWithNext().forEach { (a, b) -> assertTrue("gap between ${a.id} and ${b.id}", b.fromMonths <= a.toMonths) }
    assertEquals(15, stages.first().fromMonths)
    assertEquals(228, stages.last().toMonths)
  }
}
