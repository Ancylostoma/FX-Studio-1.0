package com.ancylostoma.raiz.ui.plan

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.data.assets.Block
import com.ancylostoma.raiz.data.assets.ParentingPlan
import com.ancylostoma.raiz.data.assets.Stage
import com.ancylostoma.raiz.domain.PlanPosition
import com.ancylostoma.raiz.domain.StageResolver
import com.ancylostoma.raiz.ui.common.ConfidenceChip
import com.ancylostoma.raiz.ui.common.ExpandableCard
import com.ancylostoma.raiz.ui.common.Intents
import com.ancylostoma.raiz.ui.common.LinkRow
import com.ancylostoma.raiz.ui.common.Pill
import com.ancylostoma.raiz.ui.common.ScreenTitle
import com.ancylostoma.raiz.ui.common.SectionCard
import com.ancylostoma.raiz.ui.common.SectionTitle
import com.ancylostoma.raiz.ui.common.SwitchRow
import com.ancylostoma.raiz.ui.common.TaskCheckRow
import com.ancylostoma.raiz.ui.common.formatDateRange
import com.ancylostoma.raiz.ui.common.sym
import java.time.LocalDate

/** Plan (SPEC 6.3): emphasis chart, stages with real dates and tasks, and the reference sections. */
@Composable
fun PlanScreen(vm: PlanViewModel, onOpenReview: () -> Unit, modifier: Modifier = Modifier) {
  val state by vm.state.collectAsStateWithLifecycle()
  val plan = state.plan ?: return
  val resolver = state.resolver ?: return
  val context = LocalContext.current

  LazyColumn(
    modifier = modifier.fillMaxSize(),
    contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = 16.dp, bottom = 24.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp),
  ) {
    item { ScreenTitle(stringResource(R.string.tab_plan), subtitle = stringResource(R.string.plan_subtitle)) }
    item {
      // SPEC 6.5: the quarterly review is reached from Plan (and from its reminder).
      SectionCard {
        SectionTitle(stringResource(R.string.review_title), icon = sym(R.drawable.sym_calendar_month))
        Text(stringResource(R.string.plan_review_body), style = MaterialTheme.typography.bodyLarge)
        Button(onClick = onOpenReview, modifier = Modifier.heightIn(min = 48.dp)) { Text(stringResource(R.string.plan_review_open)) }
      }
    }
    item {
      SectionCard {
        SectionTitle(stringResource(R.string.plan_emphasis_title), icon = sym(R.drawable.sym_trending_up))
        EmphasisChart(plan, state.currentStageIndex)
        Text(
          stringResource(R.string.plan_emphasis_legend),
          style = MaterialTheme.typography.bodySmall,
          color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
      }
    }

    when (state.position) {
      is PlanPosition.BeforePlan -> item {
        SectionCard { Text(pluralStringResource(R.plurals.plan_not_started, resolver.firstMonth, resolver.firstMonth), style = MaterialTheme.typography.titleMedium) }
      }
      PlanPosition.Finished -> item {
        SectionCard { Text(stringResource(R.string.plan_finished), style = MaterialTheme.typography.titleMedium) }
      }
      else -> Unit
    }

    item {
      SectionCard(contentPadding = 8) {
        SwitchRow(
          modifier = Modifier.padding(horizontal = 12.dp),
          title = stringResource(R.string.plan_filter_mine),
          body = null,
          checked = state.onlyMyStage,
          onCheckedChange = vm::setOnlyMyStage,
        )
      }
    }

    items(state.visibleStages, key = { it.id }) { stage ->
      val isCurrent = (state.position as? PlanPosition.InPlan)?.stage?.id == stage.id
      StageCard(
        stage = stage,
        isCurrent = isCurrent,
        initiallyExpanded = isCurrent || state.visibleStages.size == 1,
        birthDate = state.birthDate,
        resolver = resolver,
        currentBlockIds = state.currentBlockIds,
        doneTaskIds = state.doneTaskIds,
        onTask = vm::setTask,
      )
    }

    item { ReferenceSections(plan, onOpen = { Intents.openUrl(context, it) }) }
  }
}

@Composable
private fun StageCard(
  stage: Stage,
  isCurrent: Boolean,
  initiallyExpanded: Boolean,
  birthDate: LocalDate?,
  resolver: StageResolver,
  currentBlockIds: Set<String>,
  doneTaskIds: Set<String>,
  onTask: (String, Boolean) -> Unit,
) {
  ExpandableCard(
    title = stringResource(R.string.stage_header, stage.number, stage.title),
    initiallyExpanded = initiallyExpanded,
    badge = {
      Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (birthDate != null) {
          Text(
            formatDateRange(resolver.dateRange(birthDate, stage.fromMonths, stage.toMonths)),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
          )
        }
        if (isCurrent) Pill(stringResource(R.string.your_stage))
      }
    },
  ) {
    Text(stringResource(R.string.stage_focus, stage.focus.text), style = MaterialTheme.typography.bodyLarge)
    ConfidenceChip(stage.focus.confidence)
    stage.notes.forEach { note ->
      Spacer(Modifier.padding(top = 4.dp))
      Text(note.text, style = MaterialTheme.typography.bodyMedium)
      ConfidenceChip(note.confidence)
    }
    stage.blocks.forEach { block ->
      HorizontalDivider(Modifier.padding(vertical = 10.dp), color = MaterialTheme.colorScheme.outlineVariant)
      BlockSection(block, block.id in currentBlockIds, birthDate, resolver, doneTaskIds, onTask)
    }
  }
}

@Composable
private fun BlockSection(
  block: Block,
  isCurrent: Boolean,
  birthDate: LocalDate?,
  resolver: StageResolver,
  doneTaskIds: Set<String>,
  onTask: (String, Boolean) -> Unit,
) {
  Row(verticalAlignment = Alignment.CenterVertically) {
    Text(block.label, style = MaterialTheme.typography.titleSmall, modifier = Modifier.semantics { heading() })
    if (isCurrent) {
      Spacer(Modifier.width(8.dp))
      Pill(stringResource(R.string.your_block))
    }
  }
  if (birthDate != null) {
    Text(
      formatDateRange(resolver.dateRange(birthDate, block.fromMonths, block.toMonths)),
      style = MaterialTheme.typography.bodySmall,
      color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
  }
  block.tasks.forEach { task ->
    TaskCheckRow(task.text, checked = task.id in doneTaskIds, onCheckedChange = { onTask(task.id, it) }, confidence = task.confidence)
  }
  if (block.tasks.all { it.id in doneTaskIds }) {
    Text(stringResource(R.string.block_complete), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary)
  }
}

@Composable
private fun ReferenceSections(plan: ParentingPlan, onOpen: (String) -> Unit) {
  Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
    ExpandableCard(stringResource(R.string.plan_principles), icon = sym(R.drawable.sym_auto_stories)) {
      plan.principles.forEach {
        Text(it.text, style = MaterialTheme.typography.bodyMedium)
        ConfidenceChip(it.confidence)
        Spacer(Modifier.padding(top = 6.dp))
      }
    }
    ExpandableCard(stringResource(R.string.plan_pillars), icon = sym(R.drawable.sym_landscape)) {
      plan.pillars.forEach {
        Text("${it.id}. ${it.name}", style = MaterialTheme.typography.titleSmall)
        Text(stringResource(R.string.pillar_produces, it.produces), style = MaterialTheme.typography.bodyMedium)
        Text(stringResource(R.string.pillar_how, it.howToTrain), style = MaterialTheme.typography.bodyMedium)
        ConfidenceChip(it.confidence)
        Spacer(Modifier.padding(top = 6.dp))
      }
    }
    ExpandableCard(stringResource(R.string.plan_mistakes), icon = sym(R.drawable.sym_info)) {
      plan.mistakesToAvoid.forEach {
        Text(it.error, style = MaterialTheme.typography.titleSmall)
        Text(stringResource(R.string.mistake_why, it.why), style = MaterialTheme.typography.bodyMedium)
        Text(stringResource(R.string.mistake_instead, it.instead), style = MaterialTheme.typography.bodyMedium)
        ConfidenceChip(it.confidence)
        Spacer(Modifier.padding(top = 6.dp))
      }
    }
    ExpandableCard(stringResource(R.string.plan_sources), icon = sym(R.drawable.sym_menu_book)) {
      plan.sources.forEach { source ->
        Text(source.topic, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        LinkRow(source.title, onClick = { onOpen(source.url) })
      }
    }
  }
}
