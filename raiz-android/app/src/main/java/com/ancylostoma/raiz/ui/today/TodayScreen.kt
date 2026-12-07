package com.ancylostoma.raiz.ui.today

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SuggestionChip
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringArrayResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.data.CoupleRepository
import com.ancylostoma.raiz.data.db.WeeklyChore
import com.ancylostoma.raiz.domain.BlockTask
import com.ancylostoma.raiz.domain.PlanPosition
import com.ancylostoma.raiz.ui.common.BabyAvatar
import com.ancylostoma.raiz.ui.common.BlocksArt
import com.ancylostoma.raiz.ui.common.BooksArt
import com.ancylostoma.raiz.ui.common.CheckRow
import com.ancylostoma.raiz.ui.common.ConfidenceChip
import com.ancylostoma.raiz.ui.common.ExpandableCard
import com.ancylostoma.raiz.ui.common.SectionCard
import com.ancylostoma.raiz.ui.common.SectionTitle
import com.ancylostoma.raiz.ui.common.TalkArt
import com.ancylostoma.raiz.ui.common.TaskCheckRow
import com.ancylostoma.raiz.ui.common.TimeOfDayArt
import com.ancylostoma.raiz.ui.common.formatAge
import com.ancylostoma.raiz.ui.common.habitIcon
import com.ancylostoma.raiz.ui.common.sym
import com.ancylostoma.raiz.ui.theme.Lora
import com.ancylostoma.raiz.ui.theme.RaizTheme
import java.time.format.DateTimeFormatter
import java.util.Locale

/** Today (SPEC 6.2): what matters is on the first screen, usable with one hand. */
@Composable
fun TodayScreen(
  vm: TodayViewModel,
  onSpecialPlay: () -> Unit,
  onTalk: () -> Unit,
  onSeeAllTasks: () -> Unit,
  onReadPhrase: (String) -> Unit,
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
    item { PhraseCard(state, onOther = vm::otherPhrase, onSave = vm::toggleFavorite, onRead = onReadPhrase) }
    item { AgeStageCard(state, onSeeHistory = onSeeAllTasks) }

    if (state.habits.isNotEmpty()) {
      item {
        SectionCard {
          val done = state.habits.count { it.id in state.doneHabitIds }
          Row(verticalAlignment = Alignment.CenterVertically) {
            SectionTitle(
              stringResource(R.string.today_habits_title),
              icon = sym(R.drawable.sym_task_alt),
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
              detail = h.detail.replaceFirstChar { it.uppercaseChar() },
              confidence = h.confidence,
              foldDetail = true,
              icon = sym(habitIcon(h.id)),
            )
          }
          state.week?.let { w ->
            // SPEC 6.4: one line, no streaks, no chart.
            Text(
              if (w.hard) stringResource(R.string.today_week_hard) else pluralStringResource(R.plurals.today_week_summary, w.days, w.goodDays, w.days),
              style = MaterialTheme.typography.bodyMedium,
              color = MaterialTheme.colorScheme.secondary,
              modifier = Modifier.padding(top = 4.dp),
            )
          }
        }
      }
    }

    item { SpecialPlayCard(onSpecialPlay) }

    if (state.showTalk) item { TalkCard(onTalk) }

    if (state.couple.coupleDay || state.couple.pending != null) {
      item { CoupleCard(state.couple, onChoose = vm::chooseChore, onDone = vm::setChoreDone) }
    }

    if (state.position !is PlanPosition.Finished) {
      item {
        SectionCard {
          SectionTitle(stringResource(R.string.today_tasks_title), icon = sym(R.drawable.sym_fact_check))
          Spacer(Modifier.padding(top = 2.dp))
          when {
            state.todayBlocksComplete -> Text(
              stringResource(R.string.block_complete),
              style = MaterialTheme.typography.bodyLarge,
              color = MaterialTheme.colorScheme.primary,
            )
            state.nextTasks.isEmpty() -> Row(verticalAlignment = Alignment.CenterVertically) {
              BooksArt(size = 56.dp)
              Spacer(Modifier.width(14.dp))
              Text(stringResource(R.string.empty_nothing_pending), style = MaterialTheme.typography.bodyLarge)
            }
            else -> state.nextTasks.forEach { bt -> TaskRow(bt, onDone = { vm.setTask(bt.task.id, it) }) }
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
          state.earlierTasks.forEach { bt -> TaskRow(bt, onDone = { vm.setTask(bt.task.id, it) }, block = bt.block.label) }
        }
      }
    }
  }
}

@Composable
private fun Header(state: TodayUiState) {
  val tag = stringResource(R.string.locale_tag)
  val pattern = stringResource(R.string.today_date_pattern)
  val date = state.date?.let {
    DateTimeFormatter.ofPattern(pattern, Locale.forLanguageTag(tag)).format(it).replaceFirstChar { c -> c.uppercase() }
  }
  Row(Modifier.padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
    Column(Modifier.weight(1f)) {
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
    TimeOfDayArt(state.greeting, size = 60.dp)
  }
}

@Composable
private fun TaskRow(bt: BlockTask, onDone: (Boolean) -> Unit, block: String? = null) =
  TaskCheckRow(bt.task.text, checked = false, onCheckedChange = onDone, confidence = bt.task.confidence, extra = block)

private val PhraseHeroStyle = TextStyle(fontFamily = Lora, fontSize = 23.sp, lineHeight = 32.sp)

@Composable
private fun PhraseCard(state: TodayUiState, onOther: () -> Unit, onSave: () -> Unit, onRead: (String) -> Unit) {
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
      // Tap the phrase to read it full screen.
      val readCd = stringResource(R.string.phrase_read_cd)
      Text(
        phrase.text,
        style = PhraseHeroStyle,
        color = extra.onHero,
        modifier = Modifier
          .clip(MaterialTheme.shapes.small)
          .clickable(onClickLabel = readCd) { onRead(phrase.id) },
      )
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
    Row(verticalAlignment = Alignment.CenterVertically) {
      BabyAvatar(size = 60.dp)
      Spacer(Modifier.width(14.dp))
      Column(Modifier.weight(1f)) {
        if (state.childName != null) {
          Text(state.childName, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.secondary)
        }
        Text(formatAge(age), style = MaterialTheme.typography.headlineSmall)
        val position = state.position
        if (position is PlanPosition.InPlan) {
          Text(stringResource(R.string.stage_header, position.stage.number, position.stage.title), style = MaterialTheme.typography.titleSmall)
        }
      }
    }
    when (val p = state.position) {
      is PlanPosition.InPlan -> {
        Text(
          stringResource(R.string.stage_focus, p.stage.focus.text),
          style = MaterialTheme.typography.bodyMedium,
          color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        ConfidenceChip(p.stage.focus.confidence)
      }
      is PlanPosition.BeforePlan -> {
        Text(pluralStringResource(R.plurals.plan_not_started, state.firstMonth, state.firstMonth), style = MaterialTheme.typography.titleMedium)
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
    BlocksArt(size = 52.dp)
    Spacer(Modifier.width(14.dp))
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

/** "Ida y vuelta": the conversational turn counter, for the years when talk is learnt. */
@Composable
private fun TalkCard(onClick: () -> Unit) {
  Row(
    Modifier
      .fillMaxWidth()
      .clip(MaterialTheme.shapes.large)
      .background(MaterialTheme.colorScheme.tertiaryContainer)
      .clickable(role = Role.Button, onClick = onClick)
      .padding(horizontal = 20.dp, vertical = 18.dp),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    TalkArt(size = 52.dp)
    Spacer(Modifier.width(14.dp))
    Column(Modifier.weight(1f)) {
      Text(
        stringResource(R.string.today_talk),
        style = MaterialTheme.typography.titleMedium,
        color = MaterialTheme.colorScheme.onTertiaryContainer,
      )
      Text(
        stringResource(R.string.today_talk_body),
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onTertiaryContainer.copy(alpha = 0.8f),
      )
    }
    Spacer(Modifier.width(12.dp))
    Box(
      Modifier.size(48.dp).clip(CircleShape).background(MaterialTheme.colorScheme.tertiary),
      contentAlignment = Alignment.Center,
    ) {
      Icon(sym(R.drawable.sym_mic), contentDescription = null, tint = MaterialTheme.colorScheme.onTertiary)
    }
  }
}

/**
 * SPEC 6.9, husband part only: on Wednesdays a folded section with "Pregúntale hoy" and the
 * weekly chore; other days only the chore, until it is done. No reminders.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CoupleCard(c: CoupleState, onChoose: (String, (Boolean) -> Unit) -> Unit, onDone: (WeeklyChore, Boolean) -> Unit) {
  val choreTitle = stringResource(R.string.couple_chore_title)
  if (!c.coupleDay) {
    val chore = c.pending ?: return
    SectionCard {
      SectionTitle(choreTitle, icon = sym(R.drawable.sym_cleaning_services))
      CheckRow(checked = false, onCheckedChange = { onDone(chore, it) }, title = chore.text)
    }
    return
  }
  ExpandableCard(
    title = stringResource(R.string.couple_title_partner),
    icon = sym(R.drawable.sym_favorite),
  ) {
    Text(stringResource(R.string.couple_ask), style = MaterialTheme.typography.titleMedium)
    Text(
      stringResource(R.string.couple_ask_body),
      style = MaterialTheme.typography.bodyLarge,
      color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    HorizontalDivider(Modifier.padding(vertical = 8.dp), color = MaterialTheme.colorScheme.outlineVariant)
    Text(choreTitle, style = MaterialTheme.typography.titleMedium)
    when {
      c.pending != null -> CheckRow(checked = false, onCheckedChange = { onDone(c.pending, it) }, title = c.pending.text)
      c.doneThisWeek != null -> Text(
        stringResource(R.string.couple_chore_done, c.doneThisWeek.text),
        style = MaterialTheme.typography.bodyLarge,
        color = MaterialTheme.colorScheme.primary,
      )
      else -> ChorePicker(onChoose)
    }
  }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ChorePicker(onChoose: (String, (Boolean) -> Unit) -> Unit) {
  var other by rememberSaveable { mutableStateOf("") }
  val suggestions = stringArrayResource(R.array.chore_suggestions)
  FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
    suggestions.forEach { s ->
      SuggestionChip(onClick = { onChoose(s) {} }, label = { Text(s) }, modifier = Modifier.heightIn(min = 48.dp))
    }
  }
  OutlinedTextField(
    value = other,
    onValueChange = { if (it.length <= CoupleRepository.MAX_LENGTH) other = it },
    label = { Text(stringResource(R.string.couple_chore_other)) },
    singleLine = true,
    shape = MaterialTheme.shapes.medium,
    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
    modifier = Modifier.fillMaxWidth(),
  )
  Button(
    onClick = { onChoose(other) { ok -> if (ok) other = "" } },
    enabled = other.isNotBlank(),
    modifier = Modifier.heightIn(min = 48.dp),
  ) { Text(stringResource(R.string.couple_chore_save)) }
}

