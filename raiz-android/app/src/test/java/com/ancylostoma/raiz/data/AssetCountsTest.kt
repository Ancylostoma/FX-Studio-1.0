package com.ancylostoma.raiz.data

import com.ancylostoma.raiz.TestAssets
import com.ancylostoma.raiz.data.assets.Moment
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** SPEC 3.1: the three assets parse with the strict models and have the expected counts. */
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

  @Test fun helpCounts() {
    val help = TestAssets.help
    assertEquals(4, help.lines.size)
    assertEquals(6, help.cryingSteps.size)
    assertEquals(6, help.beforeExplodingSteps.size)
    assertEquals(3, help.partnerToo.signs.size)
    assertEquals("911", help.emergency.phone)
    assertTrue("ella_tambien points to an existing line", help.lines.any { it.id == help.partnerToo.lineId })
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
