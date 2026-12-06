package com.ancylostoma.raiz.domain

import com.ancylostoma.raiz.TestAssets
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

class StageResolverTest {

  private val resolver = StageResolver(TestAssets.plan)

  @Test fun before15MonthsShowsBlock1WithNotice() {
    val p = resolver.position(10)
    assertTrue(p is PlanPosition.BeforePlan)
    p as PlanPosition.BeforePlan
    assertEquals("e1", p.stage.id)
    assertEquals("e1-b1", p.firstBlock.id)
    assertEquals(listOf("e1-b1"), resolver.blocksForToday(10).map { it.id })
    assertEquals(15, resolver.firstMonth)
  }

  @Test fun at15Months() {
    val p = resolver.position(15) as PlanPosition.InPlan
    assertEquals("e1", p.stage.id)
    assertEquals(listOf("e1-b1"), p.currentBlocks.map { it.id })
    val next = resolver.nextTasks(15, emptySet())
    assertEquals(listOf("e1-b1-t1", "e1-b1-t2", "e1-b1-t3"), next.map { it.task.id })
    assertEquals(10, resolver.dailyHabits(15).size)
    assertEquals("h1", resolver.dailyHabits(15).first().id)
    assertTrue(resolver.pendingEarlierTasks(15, emptySet()).isEmpty())
  }

  @Test fun nextTasksSkipDoneOnes() {
    val next = resolver.nextTasks(15, setOf("e1-b1-t1", "e1-b1-t3"))
    assertEquals(listOf("e1-b1-t2", "e1-b1-t4", "e1-b1-t5"), next.map { it.task.id })
  }

  /** 24 months is a limit (stage 1 ends at 25, stage 2 starts at 24) and an overlap (blocks 23–25 and 24–27). */
  @Test fun exactly24MonthsIsStage2AndShowsBothBlocks() {
    val p = resolver.position(24) as PlanPosition.InPlan
    assertEquals("with two stages, the higher number wins", 2, p.stage.number)
    assertEquals(listOf("e1-b5", "e2-b1"), p.currentBlocks.map { it.id })
    // The overlapping block is current, not "earlier".
    assertTrue(resolver.earlierBlocks(24).none { it.id == "e1-b5" })
  }

  @Test fun insideAnOverlapTasksComeFromBothBlocks() {
    val done = TestAssets.plan.stages.first().blocks.last().tasks.take(4).map { it.id }.toSet() // e1-b5 t1..t4
    val next = resolver.nextTasks(24, done)
    assertEquals(listOf("e1-b5-t5", "e1-b5-t6", "e2-b1-t1"), next.map { it.task.id })
  }

  @Test fun pendingEarlierTasksAreOnlyFromFinishedBlocks() {
    val pending = resolver.pendingEarlierTasks(19, setOf("e1-b1-t1"))
    assertEquals(setOf("e1-b1", "e1-b2"), pending.map { it.block.id }.toSet())
    assertTrue(pending.none { it.task.id == "e1-b1-t1" })
    assertEquals(7 - 1 + 6, pending.size)
  }

  @Test fun from36MonthsHabitsComeFromAgeRows() {
    val habits = resolver.dailyHabits(36)
    assertEquals(7, habits.size) // 7 rows, every 3–5 years value present
    assertEquals("Sueño (h en 24 h)", habits.first().title)
    assertEquals("10–13 con siesta", habits.first().detail)
    assertTrue(habits.all { it.id.startsWith("age-") })
    assertEquals("core habits until 36 months", 10, resolver.dailyHabits(35).size)
  }

  @Test fun finishedAt228() {
    assertEquals(PlanPosition.Finished, resolver.position(228))
    assertTrue(resolver.blocksForToday(228).isEmpty())
    assertTrue(resolver.dailyHabits(228).isEmpty())
    assertTrue(resolver.position(227) is PlanPosition.InPlan)
  }

  @Test fun blockDatesComeFromTheBirthDate() {
    val birth = LocalDate.parse("2025-03-31")
    val e1b1 = TestAssets.plan.stages.first().blocks.first() // 15–17 months
    val range = resolver.dateRange(birth, e1b1.fromMonths, e1b1.toMonths)
    assertEquals(LocalDate.parse("2026-07-01"), range.start) // 30 June has no 31st
    assertEquals(LocalDate.parse("2026-08-30"), range.endInclusive)
    assertEquals(15, AgeCalculator.ageMonths(birth, range.start))
    assertEquals(16, AgeCalculator.ageMonths(birth, range.endInclusive))
  }

  @Test fun everyMonthOfThePlanHasAStageAndABlock() {
    for (m in 15 until 228) {
      val p = resolver.position(m)
      assertTrue("month $m", p is PlanPosition.InPlan && p.currentBlocks.isNotEmpty())
    }
  }
}
