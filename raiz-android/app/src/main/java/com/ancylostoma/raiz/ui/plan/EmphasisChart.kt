package com.ancylostoma.raiz.ui.plan

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.data.assets.ParentingPlan

/**
 * Grid of 7 pillars × 6 stages (SPEC 6.3). Dot size shows the level in
 * `enfasis_por_etapa` (3 high, 2 medium, 1 base); the current stage's column is shaded.
 * Names are Text so they wrap and scale; the dots are drawn with Canvas.
 */
@Composable
fun EmphasisChart(plan: ParentingPlan, currentStageIndex: Int?, modifier: Modifier = Modifier) {
  val stageCount = plan.stages.size
  val shade = MaterialTheme.colorScheme.primaryContainer
  val dot = MaterialTheme.colorScheme.primary
  val levelNames = mapOf(
    3 to stringResource(R.string.emphasis_high),
    2 to stringResource(R.string.emphasis_medium),
    1 to stringResource(R.string.emphasis_base),
  )

  Column(modifier.fillMaxWidth()) {
    // Header: stage numbers above each column.
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
      Text("", modifier = Modifier.weight(1f))
      Row(Modifier.width(DOTS_WIDTH)) {
        plan.stages.forEach { stage ->
          Text(
            stage.number.toString(),
            modifier = Modifier.weight(1f),
            textAlign = TextAlign.Center,
            style = MaterialTheme.typography.labelMedium,
          )
        }
      }
    }
    plan.emphasisByStage.forEach { row ->
      val pillar = plan.pillars.firstOrNull { it.id == row.pillarId } ?: return@forEach
      val cd = pillar.name + ": " + row.levels.mapIndexed { i, level ->
        stringResource(R.string.emphasis_stage_cd, i + 1, levelNames[level].orEmpty())
      }.joinToString(", ")
      // IntrinsicSize.Min lets the canvas fill rows whose name wraps, so the shaded column has no gaps.
      Row(
        Modifier
          .fillMaxWidth()
          .height(IntrinsicSize.Min)
          .heightIn(min = 40.dp)
          .clearAndSetSemantics { contentDescription = cd },
        verticalAlignment = Alignment.CenterVertically,
      ) {
        Text(
          pillar.name,
          modifier = Modifier.weight(1f).padding(end = 8.dp, top = 4.dp, bottom = 4.dp),
          style = MaterialTheme.typography.bodyMedium,
        )
        Canvas(Modifier.width(DOTS_WIDTH).fillMaxHeight()) {
          val colWidth = size.width / stageCount
          if (currentStageIndex != null) {
            drawRect(shade, topLeft = Offset(colWidth * currentStageIndex, 0f), size = Size(colWidth, size.height))
          }
          row.levels.forEachIndexed { i, level ->
            val radius = when (level) {
              3 -> 9.dp.toPx()
              2 -> 6.dp.toPx()
              else -> 3.dp.toPx()
            }
            drawCircle(dot, radius = radius, center = Offset(colWidth * i + colWidth / 2, size.height / 2))
          }
        }
      }
    }
  }
}

private val DOTS_WIDTH = 192.dp
