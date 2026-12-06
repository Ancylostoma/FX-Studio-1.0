package com.ancylostoma.raiz.ui.today

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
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
import com.ancylostoma.raiz.ui.theme.Lora
import com.ancylostoma.raiz.ui.theme.RaizTheme
import java.time.format.DateTimeFormatter
import java.util.Locale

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
    contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = 16.dp, bottom = 24.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp),
  ) {
    item { Header(state) }
    item { PhraseCard(state, onOther = vm::otherPhrase, onSave = vm::toggleFavorite) }
    item { AgeStageCard(state, onSeeHistory = onSeeAllTasks) }

    if (state.habits.isNotEmpty()) {
      item {
        SectionCard {
          val done = state.habits.count { it.id in state.doneHabitIds }
          Row(verticalAlignment = Alignment.CenterVertically) {
            SectionTitle(
              stringResource(R.string.today_habits_title),
              icon = Icons.Filled.CheckCircle,
              subtitle = stringResource(R.string.today_habits_hint),
              modifier = Modifier.weight(1f),
            )
            Text(
              stringResource(R.string.today_habits_count, done, state.habits.size),
              style = MaterialTheme.typography.labelMedium,
              color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
          }
          Spacer(Modifier.padding(top = 2.dp))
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

    item { SpecialPlayCard(onSpecialPlay) }

    if (state.position !is PlanPosition.Finished) {
      item {
        SectionCard {
          SectionTitle(
            stringResource(R.string.today_tasks_title),
            icon = Icons.Filled.Star,
            subtitle = stringResource(R.string.today_tasks_hint),
          )
          Spacer(Modifier.padding(top = 2.dp))
          when {
            state.todayBlocksComplete -> Text(
              stringResource(R.string.block_complete),
              style = MaterialTheme.typography.bodyLarge,
              color = MaterialTheme.colorScheme.primary,
            )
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
private fun Header(state: TodayUiState) {
  val tag = stringResource(R.string.locale_tag)
  val date = state.date?.let {
    DateTimeFormatter.ofPattern("EEEE d 'de' MMMM", Locale.forLanguageTag(tag)).format(it).replaceFirstChar { c -> c.uppercase() }
  }
  Column(Modifier.padding(top = 8.dp)) {
    if (date != null) {
      Text(date, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.secondary)
    }
    Text(
      stringResource(
        when (state.greeting) {
          Greeting.MORNING -> R.string.greeting_morning
          Greeting.AFTERNOON -> R.string.greeting_afternoon
          Greeting.NIGHT -> R.string.greeting_night
        },
      ),
      style = MaterialTheme.typography.headlineLarge,
      modifier = Modifier.semantics { heading() },
    )
  }
}

private val PhraseHeroStyle = TextStyle(fontFamily = Lora, fontSize = 23.sp, lineHeight = 32.sp)

@Composable
private fun PhraseCard(state: TodayUiState, onOther: () -> Unit, onSave: () -> Unit) {
  val phrase = state.phrase ?: return
  val extra = RaizTheme.extra
  Box(
    Modifier
      .fillMaxWidth()
      .clip(MaterialTheme.shapes.extraLarge)
      .background(extra.heroBrush),
  ) {
    // A large, faint closing quote in the bottom corner, clear of the text and the buttons.
    Text(
      "\u201D",
      style = TextStyle(fontFamily = Lora, fontSize = 150.sp, lineHeight = 150.sp),
      color = extra.onHero.copy(alpha = 0.13f),
      modifier = Modifier.align(Alignment.BottomEnd).offset(x = (-14).dp, y = 72.dp),
    )
    Column(Modifier.padding(start = 24.dp, end = 24.dp, top = 22.dp, bottom = 18.dp)) {
      Text(
        stringResource(R.string.phrase_of_the_day).uppercase(),
        style = MaterialTheme.typography.labelMedium,
        color = extra.onHeroMuted,
      )
      Spacer(Modifier.padding(top = 10.dp))
      Text(phrase.text, style = PhraseHeroStyle, color = extra.onHero)
      Spacer(Modifier.padding(top = 18.dp))
      Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        val otherCd = stringResource(R.string.phrase_other_cd)
        HeroButton(
          text = stringResource(R.string.phrase_other),
          icon = { Icon(Icons.Filled.Refresh, contentDescription = null, modifier = Modifier.size(18.dp)) },
          onClick = onOther,
          modifier = Modifier.semantics { contentDescription = otherCd },
        )
        HeroButton(
          text = stringResource(if (state.phraseIsFavorite) R.string.phrase_saved else R.string.phrase_save),
          icon = {
            Icon(
              if (state.phraseIsFavorite) Icons.Filled.Favorite else Icons.Filled.FavoriteBorder,
              contentDescription = null,
              modifier = Modifier.size(18.dp),
            )
          },
          onClick = onSave,
        )
      }
    }
  }
}

@Composable
private fun HeroButton(text: String, icon: @Composable () -> Unit, onClick: () -> Unit, modifier: Modifier = Modifier) {
  val extra = RaizTheme.extra
  Button(
    onClick = onClick,
    colors = ButtonDefaults.buttonColors(containerColor = Color.White.copy(alpha = 0.16f), contentColor = extra.onHero),
    contentPadding = PaddingValues(horizontal = 18.dp, vertical = 10.dp),
    modifier = modifier.heightIn(min = 48.dp),
  ) {
    icon()
    Spacer(Modifier.width(8.dp))
    Text(text, style = MaterialTheme.typography.labelLarge)
  }
}

@Composable
private fun AgeStageCard(state: TodayUiState, onSeeHistory: () -> Unit) {
  val age = state.age ?: return
  SectionCard {
    val ageText = formatAge(age)
    if (state.childName != null) {
      Text(state.childName, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.secondary)
    }
    Text(ageText, style = MaterialTheme.typography.headlineSmall)
    when (val p = state.position) {
      is PlanPosition.InPlan -> {
        Spacer(Modifier.padding(top = 2.dp))
        Text(stringResource(R.string.stage_header, p.stage.number, p.stage.title), style = MaterialTheme.typography.titleMedium)
        Text(
          stringResource(R.string.stage_focus, p.stage.focus.text),
          style = MaterialTheme.typography.bodyLarge,
          color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        ConfidenceChip(p.stage.focus.confidence)
      }
      is PlanPosition.BeforePlan -> {
        Text(stringResource(R.string.plan_not_started, state.firstMonth), style = MaterialTheme.typography.titleMedium)
        Text(stringResource(R.string.plan_not_started_body), style = MaterialTheme.typography.bodyMedium)
      }
      PlanPosition.Finished -> {
        Text(stringResource(R.string.plan_finished), style = MaterialTheme.typography.titleMedium)
        Text(stringResource(R.string.plan_finished_body), style = MaterialTheme.typography.bodyMedium)
        TextButton(onClick = onSeeHistory, modifier = Modifier.heightIn(min = 48.dp)) { Text(stringResource(R.string.plan_see_history)) }
      }
      null -> Unit
    }
  }
}

@Composable
private fun SpecialPlayCard(onClick: () -> Unit) {
  Row(
    Modifier
      .fillMaxWidth()
      .clip(MaterialTheme.shapes.large)
      .background(MaterialTheme.colorScheme.secondaryContainer)
      .clickable(role = Role.Button, onClick = onClick)
      .padding(horizontal = 20.dp, vertical = 18.dp),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    Column(Modifier.weight(1f)) {
      Text(
        stringResource(R.string.today_special_play),
        style = MaterialTheme.typography.titleMedium,
        color = MaterialTheme.colorScheme.onSecondaryContainer,
      )
      Text(
        stringResource(R.string.today_special_play_body),
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSecondaryContainer.copy(alpha = 0.8f),
      )
    }
    Spacer(Modifier.width(12.dp))
    Box(
      Modifier.size(48.dp).clip(CircleShape).background(MaterialTheme.colorScheme.secondary),
      contentAlignment = Alignment.Center,
    ) {
      Icon(Icons.Filled.PlayArrow, contentDescription = null, tint = MaterialTheme.colorScheme.onSecondary)
    }
  }
}
