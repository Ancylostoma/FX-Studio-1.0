package com.ancylostoma.raiz.ui.today

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.domain.PlanPosition
import com.ancylostoma.raiz.ui.common.CheckRow
import com.ancylostoma.raiz.ui.common.ConfidenceChip
import com.ancylostoma.raiz.ui.common.ExpandableCard
import com.ancylostoma.raiz.ui.common.SectionCard
import com.ancylostoma.raiz.ui.common.SectionTitle
import com.ancylostoma.raiz.ui.common.formatAge

/** Today (SPEC 6.2): what matters is on the first screen, usable with one hand. */
@Composable
fun TodayScreen(
  vm: TodayViewModel,
  onSpecialPlay: () -> Unit,
  onSeeAllTasks: () -> Unit,
  modifier: Modifier = Modifier,
) {
  val state by vm.state.collectAsStateWithLifecycle()
  LifecycleResumeEffect(Unit) {
    vm.refreshDate()
    onPauseOrDispose { }
  }
  if (state.loading) return

  LazyColumn(
    modifier = modifier.fillMaxSize(),
    contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp),
  ) {
    item { PhraseCard(state, onOther = vm::otherPhrase, onSave = vm::toggleFavorite) }
    item { AgeStageCard(state, onSeeHistory = onSeeAllTasks) }

    if (state.habits.isNotEmpty()) {
      item {
        SectionCard {
          SectionTitle(stringResource(R.string.today_habits_title))
          state.habits.forEach { h ->
            CheckRow(
              checked = h.id in state.doneHabitIds,
              onCheckedChange = { vm.setHabit(h.id, it) },
              title = h.title,
              detail = h.detail,
            )
          }
        }
      }
    }

    item {
      FilledTonalButton(
        onClick = onSpecialPlay,
        modifier = Modifier.fillMaxWidth().heightIn(min = 64.dp),
      ) { Text(stringResource(R.string.today_special_play), style = MaterialTheme.typography.titleMedium) }
    }

    if (state.position !is PlanPosition.Finished) {
      item {
        SectionCard {
          SectionTitle(stringResource(R.string.today_tasks_title))
          when {
            state.todayBlocksComplete -> Text(stringResource(R.string.block_complete), style = MaterialTheme.typography.bodyLarge)
            state.nextTasks.isEmpty() -> Text(stringResource(R.string.empty_nothing_pending), style = MaterialTheme.typography.bodyLarge)
            else -> state.nextTasks.forEach { bt ->
              CheckRow(
                checked = false,
                onCheckedChange = { vm.setTask(bt.task.id, it) },
                title = bt.task.text,
                confidence = bt.task.confidence,
              )
            }
          }
          TextButton(onClick = onSeeAllTasks, modifier = Modifier.heightIn(min = 48.dp)) {
            Text(stringResource(R.string.today_tasks_see_all))
          }
        }
      }
    }

    if (state.earlierTasks.isNotEmpty() && state.position is PlanPosition.InPlan) {
      item {
        ExpandableCard(title = stringResource(R.string.earlier_title_count, state.earlierTasks.size)) {
          state.earlierTasks.forEach { bt ->
            CheckRow(
              checked = false,
              onCheckedChange = { vm.setTask(bt.task.id, it) },
              title = bt.task.text,
              detail = bt.block.label,
              confidence = bt.task.confidence,
            )
          }
        }
      }
    }
  }
}

@Composable
private fun PhraseCard(state: TodayUiState, onOther: () -> Unit, onSave: () -> Unit) {
  val phrase = state.phrase ?: return
  Card(
    modifier = Modifier.fillMaxWidth(),
    colors = CardDefaults.cardColors(
      containerColor = MaterialTheme.colorScheme.primaryContainer,
      contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
    ),
  ) {
    Column(Modifier.padding(20.dp)) {
      Text(phrase.text, style = MaterialTheme.typography.headlineSmall)
      Spacer(Modifier.padding(top = 12.dp))
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        val otherCd = stringResource(R.string.phrase_other_cd)
        OutlinedButton(onClick = onOther, modifier = Modifier.heightIn(min = 48.dp).semantics { contentDescription = otherCd }) {
          Icon(Icons.Filled.Refresh, contentDescription = null)
          Spacer(Modifier.width(6.dp))
          Text(stringResource(R.string.phrase_other))
        }
        OutlinedButton(onClick = onSave, modifier = Modifier.heightIn(min = 48.dp)) {
          Icon(if (state.phraseIsFavorite) Icons.Filled.Favorite else Icons.Filled.FavoriteBorder, contentDescription = null)
          Spacer(Modifier.width(6.dp))
          Text(stringResource(if (state.phraseIsFavorite) R.string.phrase_saved else R.string.phrase_save))
        }
      }
    }
  }
}

@Composable
private fun AgeStageCard(state: TodayUiState, onSeeHistory: () -> Unit) {
  val age = state.age ?: return
  SectionCard {
    val ageText = formatAge(age)
    Text(
      if (state.childName != null) stringResource(R.string.age_with_name, state.childName, ageText) else ageText,
      style = MaterialTheme.typography.titleLarge,
    )
    when (val p = state.position) {
      is PlanPosition.InPlan -> {
        Text(stringResource(R.string.stage_header, p.stage.number, p.stage.title), style = MaterialTheme.typography.titleMedium)
        Text(stringResource(R.string.stage_focus, p.stage.focus.text), style = MaterialTheme.typography.bodyLarge)
        ConfidenceChip(p.stage.focus.confidence)
      }
      is PlanPosition.BeforePlan -> {
        Text(stringResource(R.string.plan_not_started, state.firstMonth), style = MaterialTheme.typography.titleMedium)
        Text(stringResource(R.string.plan_not_started_body), style = MaterialTheme.typography.bodyMedium)
      }
      PlanPosition.Finished -> {
        Text(stringResource(R.string.plan_finished), style = MaterialTheme.typography.titleMedium)
        Text(stringResource(R.string.plan_finished_body), style = MaterialTheme.typography.bodyMedium)
        Row(verticalAlignment = Alignment.CenterVertically) {
          TextButton(onClick = onSeeHistory, modifier = Modifier.heightIn(min = 48.dp)) { Text(stringResource(R.string.plan_see_history)) }
        }
      }
      null -> Unit
    }
  }
}
