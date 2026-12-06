package com.ancylostoma.raiz.ui.review

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.data.AreaAnswer
import com.ancylostoma.raiz.data.ReviewAnswer
import com.ancylostoma.raiz.data.ReviewRepository
import com.ancylostoma.raiz.data.SavedReview
import com.ancylostoma.raiz.data.assets.ReviewArea
import com.ancylostoma.raiz.ui.common.ExpandableCard
import com.ancylostoma.raiz.ui.common.SectionCard
import com.ancylostoma.raiz.ui.common.formatDate
import com.ancylostoma.raiz.ui.common.rememberDateFormatter
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.LocalDate

data class ReviewUiState(
  val areas: List<ReviewArea> = emptyList(),
  /** One per area; null while not answered. */
  val answers: List<ReviewAnswer?> = emptyList(),
  val notes: List<String> = emptyList(),
  val history: List<SavedReview> = emptyList(),
  val nextDue: LocalDate? = null,
) {
  val complete get() = answers.isNotEmpty() && answers.all { it != null }
}

/** Quarterly review (SPEC 6.5): 8 areas, "Sí / A medias / No" and a note; "No" shows what to do. */
class ReviewViewModel(
  private val areas: List<ReviewArea>,
  private val repo: ReviewRepository,
  private val handle: SavedStateHandle,
) : ViewModel() {

  // Kept in SavedStateHandle so a half-filled review survives rotation or the process being killed.
  private val answers = handle.getStateFlow(ANSWERS, IntArray(areas.size) { -1 })
  private val notes = handle.getStateFlow(NOTES, ArrayList(List(areas.size) { "" }))

  val state: StateFlow<ReviewUiState> = combine(answers, notes, repo.history, repo.reminderState) { a, n, history, reminders ->
    ReviewUiState(
      areas = areas,
      answers = a.map { i -> ReviewAnswer.entries.getOrNull(i) },
      notes = n,
      history = history,
      nextDue = reminders.reviewDue,
    )
  }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), ReviewUiState(areas, List(areas.size) { null }, List(areas.size) { "" }))

  fun answer(index: Int, answer: ReviewAnswer) {
    handle[ANSWERS] = answers.value.copyOf().also { it[index] = answer.ordinal }
  }

  fun note(index: Int, text: String) {
    if (text.length > ReviewRepository.MAX_NOTE) return
    handle[NOTES] = ArrayList(notes.value).also { it[index] = text }
  }

  /** Saves and clears the form; [onSaved] gets the date of the next review. */
  fun save(onSaved: (LocalDate) -> Unit) {
    val s = state.value
    if (!s.complete) return
    viewModelScope.launch {
      val next = repo.save(areas.mapIndexed { i, area -> AreaAnswer(area.area, s.answers[i]!!, s.notes[i]) })
      handle[ANSWERS] = IntArray(areas.size) { -1 }
      handle[NOTES] = ArrayList(List(areas.size) { "" })
      onSaved(next)
    }
  }

  private companion object {
    const val ANSWERS = "answers"
    const val NOTES = "notes"
  }
}

private val ReviewAnswer.label get() = when (this) {
  ReviewAnswer.YES -> R.string.review_yes
  ReviewAnswer.PARTLY -> R.string.review_partly
  ReviewAnswer.NO -> R.string.review_no
}

@Composable
fun ReviewScreen(vm: ReviewViewModel, onDone: () -> Unit, modifier: Modifier = Modifier) {
  val state by vm.state.collectAsStateWithLifecycle()
  val context = LocalContext.current
  val resources = LocalResources.current
  val dates = rememberDateFormatter()

  LazyColumn(
    modifier = modifier.fillMaxSize(),
    contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = 8.dp, bottom = 24.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp),
  ) {
    item {
      Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(
          stringResource(R.string.review_intro),
          style = MaterialTheme.typography.bodyLarge,
          color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        state.nextDue?.let {
          Text(stringResource(R.string.review_next, formatDate(it)), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.secondary)
        }
      }
    }
    itemsIndexed(state.areas) { i, area ->
      AreaCard(
        area = area,
        answer = state.answers.getOrNull(i),
        note = state.notes.getOrNull(i).orEmpty(),
        onAnswer = { vm.answer(i, it) },
        onNote = { vm.note(i, it) },
      )
    }
    item {
      Button(
        onClick = {
          vm.save { next ->
            Toast.makeText(context, resources.getString(R.string.review_saved, dates.format(next)), Toast.LENGTH_LONG).show()
            onDone()
          }
        },
        enabled = state.complete,
        modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
      ) { Text(stringResource(R.string.review_save)) }
      if (!state.complete) {
        Text(
          stringResource(R.string.review_answer_all),
          style = MaterialTheme.typography.bodySmall,
          color = MaterialTheme.colorScheme.onSurfaceVariant,
          modifier = Modifier.padding(top = 6.dp),
        )
      }
    }
    if (state.history.isNotEmpty()) {
      item {
        ExpandableCard(stringResource(R.string.review_history, state.history.size)) {
          state.history.forEach { r -> PastReview(r) }
        }
      }
    }
  }
}

@Composable
private fun AreaCard(area: ReviewArea, answer: ReviewAnswer?, note: String, onAnswer: (ReviewAnswer) -> Unit, onNote: (String) -> Unit) {
  SectionCard {
    Text(area.area.uppercase(), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.secondary)
    Text(area.question, style = MaterialTheme.typography.titleMedium, modifier = Modifier.semantics { heading() })
    Text(
      stringResource(R.string.review_watch, area.warning),
      style = MaterialTheme.typography.bodySmall,
      color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
      ReviewAnswer.entries.forEachIndexed { i, option ->
        SegmentedButton(
          selected = option == answer,
          onClick = { onAnswer(option) },
          shape = SegmentedButtonDefaults.itemShape(i, ReviewAnswer.entries.size),
          icon = {},
          label = { Text(stringResource(option.label)) },
        )
      }
    }
    if (answer == ReviewAnswer.NO) {
      // SPEC 6.5: with "No", the plan's action shows right below.
      Text(
        stringResource(R.string.review_action, area.action),
        style = MaterialTheme.typography.bodyLarge,
        color = MaterialTheme.colorScheme.onSecondaryContainer,
        modifier = Modifier
          .fillMaxWidth()
          .background(MaterialTheme.colorScheme.secondaryContainer, MaterialTheme.shapes.medium)
          .padding(14.dp),
      )
    }
    OutlinedTextField(
      value = note,
      onValueChange = onNote,
      label = { Text(stringResource(R.string.review_note)) },
      shape = MaterialTheme.shapes.medium,
      keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
      modifier = Modifier.fillMaxWidth(),
    )
  }
}

@Composable
private fun PastReview(r: SavedReview) {
  Column(Modifier.padding(vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
    Text(formatDate(r.date), style = MaterialTheme.typography.titleSmall)
    r.answers.forEach { a ->
      Text(
        stringResource(R.string.review_past_line, a.area, stringResource(a.answer.label)) + (a.note?.let { " · $it" } ?: ""),
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
      )
    }
  }
}
