package com.ancylostoma.raiz.data

import com.ancylostoma.raiz.TestAssets
import com.ancylostoma.raiz.data.assets.Moment
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * SPEC 3.1: the assets parse with the strict models. Content updates only add (ContentUpdateTest
 * guards every id), so the amounts are minimums; the shape of the plan is fixed.
 */
class AssetCountsTest {

  @Test fun planCounts() {
    val plan = TestAssets.plan
    assertEquals(6, plan.stages.size)
    assertTrue(plan.stages.sumOf { it.blocks.size } >= 27)
    assertTrue(plan.stages.sumOf { s -> s.blocks.sumOf { it.tasks.size } } >= 142)
    assertEquals(10, plan.coreHabits.habits.size)
    assertEquals(8, plan.quarterlyReview.size)
    assertEquals(7, plan.pillars.size)
    assertEquals(7, plan.emphasisByStage.size)
    assertTrue(plan.emphasisByStage.all { it.levels.size == plan.stages.size && it.levels.all { l -> l in 1..3 } })
  }

  @Test fun phraseCounts() {
    // Version 2 (owner request): growth-oriented, 70 kept from v1 with their ids and text, 53 new.
    val book = TestAssets.phrases
    assertTrue(book.phrases.size >= 123)
    assertTrue(book.categories.size >= 11)
    assertTrue(book.phrases.count { it.isMasculine } >= 44)
    assertTrue("no crisis phrases", book.phrases.none { it.safety })
    assertTrue("fits the 140-character limit", book.phrases.all { it.text.length <= 140 })
    val categoryIds = book.categories.map { it.id }.toSet()
    assertTrue("every phrase has a known category", book.phrases.all { it.category in categoryIds })
    assertTrue("every category has phrases", categoryIds.all { c -> book.phrases.any { it.category == c } })
    assertTrue("every moment parsed", book.phrases.all { it.moment in Moment.entries })
    assertTrue("discreet categories exist", com.ancylostoma.raiz.domain.PhrasePicker.DISCREET_EXCLUDED.all { it in categoryIds })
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
