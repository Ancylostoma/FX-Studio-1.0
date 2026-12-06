package com.ancylostoma.raiz.domain

import com.ancylostoma.raiz.data.assets.Block
import com.ancylostoma.raiz.data.assets.Confidence
import com.ancylostoma.raiz.data.assets.ParentingPlan
import com.ancylostoma.raiz.data.assets.PlanTask
import com.ancylostoma.raiz.data.assets.Stage
import java.time.LocalDate

/** Where the child is in the plan. Ranges are [from, to) in months (SPEC 3.1). */
sealed interface PlanPosition {
  /** Younger than the first stage: show block 1 with "El plan empieza a los 15 meses". */
  data class BeforePlan(val stage: Stage, val firstBlock: Block) : PlanPosition

  /** Inside the plan. Overlapping ranges can give two current blocks. */
  data class InPlan(val stage: Stage, val currentBlocks: List<Block>) : PlanPosition

  /** 228 months or older: "El plan terminó"; the history stays available. */
  data object Finished : PlanPosition
}

data class BlockTask(val block: Block, val task: PlanTask)

data class DateRange(val start: LocalDate, val endInclusive: LocalDate)

/** A daily habit row for Today, from `habitos_nucleo` or `habitos_por_edad`. */
data class DailyHabit(
  val id: String,
  val title: String,
  val detail: String,
  val confidence: Confidence?,
)

class StageResolver(private val plan: ParentingPlan) {

  private val stages = plan.stages.sortedBy { it.number }
  private val allBlocks: List<Block> = stages.flatMap { it.blocks }

  val firstMonth: Int = stages.first().fromMonths
  val lastMonth: Int = stages.maxOf { it.toMonths }

  /** The stage containing [ageMonths]; with two, the higher number wins. */
  fun currentStage(ageMonths: Int): Stage? =
    stages.filter { ageMonths >= it.fromMonths && ageMonths < it.toMonths }.maxByOrNull { it.number }

  /** Every block containing [ageMonths]; one-month overlaps give two. */
  fun currentBlocks(ageMonths: Int): List<Block> =
    allBlocks.filter { ageMonths >= it.fromMonths && ageMonths < it.toMonths }

  fun position(ageMonths: Int): PlanPosition = when {
    ageMonths < firstMonth -> PlanPosition.BeforePlan(stages.first(), stages.first().blocks.first())
    ageMonths >= lastMonth -> PlanPosition.Finished
    else -> {
      val stage = currentStage(ageMonths)
        ?: error("No stage covers $ageMonths months; the plan has a gap")
      PlanPosition.InPlan(stage, currentBlocks(ageMonths))
    }
  }

  /** Blocks that ended before [ageMonths]. A block still running is current, not earlier. */
  fun earlierBlocks(ageMonths: Int): List<Block> = allBlocks.filter { it.toMonths <= ageMonths }

  /** Unchecked tasks of earlier blocks: offered under "De antes (opcional)", never demanded. */
  fun pendingEarlierTasks(ageMonths: Int, doneTaskIds: Set<String>): List<BlockTask> =
    earlierBlocks(ageMonths).flatMap { block ->
      block.tasks.filter { it.id !in doneTaskIds }.map { BlockTask(block, it) }
    }

  /** Blocks whose tasks Today shows: the current ones, or block 1 before the plan starts. */
  fun blocksForToday(ageMonths: Int): List<Block> = when (val p = position(ageMonths)) {
    is PlanPosition.BeforePlan -> listOf(p.firstBlock)
    is PlanPosition.InPlan -> p.currentBlocks
    PlanPosition.Finished -> emptyList()
  }

  /** First [limit] unchecked tasks of today's blocks, in plan order. */
  fun nextTasks(ageMonths: Int, doneTaskIds: Set<String>, limit: Int = 3): List<BlockTask> =
    blocksForToday(ageMonths)
      .flatMap { block -> block.tasks.filter { it.id !in doneTaskIds }.map { BlockTask(block, it) } }
      .take(limit)

  /** Real calendar dates of a month range, computed from the birth date, never typed by hand. */
  fun dateRange(birth: LocalDate, fromMonths: Int, toMonths: Int): DateRange = DateRange(
    start = AgeCalculator.dateAtMonths(birth, fromMonths),
    endInclusive = AgeCalculator.dateAtMonths(birth, toMonths).minusDays(1),
  )

  /**
   * Daily habits (SPEC 6.2): before the end of `habitos_nucleo` (36 months) the ten core
   * habits; after that, the `habitos_por_edad` rows for the current range. Before 15 months
   * the core habits are shown too, since the plan's first block is what Today shows.
   */
  fun dailyHabits(ageMonths: Int): List<DailyHabit> {
    if (ageMonths >= lastMonth) return emptyList()
    if (ageMonths < plan.coreHabits.toMonths) {
      return plan.coreHabits.habits.map { DailyHabit(it.id, it.title, it.detail, it.confidence) }
    }
    return plan.habitsByAge.mapIndexedNotNull { index, row ->
      val range = row.ranges.firstOrNull { ageMonths >= it.fromMonths && ageMonths < it.toMonths }
      // "—" means "nothing for this range" in the plan.
      if (range == null || range.value.trim() == NO_VALUE) null
      else DailyHabit(id = "age-$index", title = row.habit, detail = range.value, confidence = null)
    }
  }

  fun stageIndex(stage: Stage): Int = stages.indexOf(stage)

  private companion object {
    const val NO_VALUE = "—"
  }
}
