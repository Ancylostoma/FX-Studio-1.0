package com.ancylostoma.raiz.ui.plan

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.ancylostoma.raiz.data.ProgressRepository
import com.ancylostoma.raiz.data.assets.ParentingPlan
import com.ancylostoma.raiz.data.assets.Stage
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.domain.AgeCalculator
import com.ancylostoma.raiz.domain.PlanPosition
import com.ancylostoma.raiz.domain.StageResolver
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.Clock
import java.time.LocalDate

data class PlanUiState(
  val loading: Boolean = true,
  val plan: ParentingPlan? = null,
  val resolver: StageResolver? = null,
  val birthDate: LocalDate? = null,
  val ageMonths: Int = 0,
  val position: PlanPosition? = null,
  /** Column to shade in the emphasis chart; null before or after the plan. */
  val currentStageIndex: Int? = null,
  val onlyMyStage: Boolean = true,
  val visibleStages: List<Stage> = emptyList(),
  val currentBlockIds: Set<String> = emptySet(),
  val doneTaskIds: Set<String> = emptySet(),
)

class PlanViewModel(
  prefs: UserPrefsRepository,
  private val progress: ProgressRepository,
  private val resolverProvider: () -> StageResolver,
  private val planProvider: () -> ParentingPlan,
  private val clock: Clock,
  private val handle: SavedStateHandle,
) : ViewModel() {

  val state: StateFlow<PlanUiState> = combine(
    prefs.settings,
    progress.doneTaskIds,
    handle.getStateFlow(ONLY_MINE, true),
  ) { settings, done, onlyMine ->
    val plan = planProvider()
    val resolver = resolverProvider()
    val birth = settings.birthDate
    val months = birth?.let { AgeCalculator.ageMonths(it, LocalDate.now(clock)) } ?: resolver.firstMonth
    val position = resolver.position(months)
    val mine: List<Stage> = when (position) {
      is PlanPosition.InPlan -> listOf(position.stage)
      is PlanPosition.BeforePlan -> listOf(position.stage)
      PlanPosition.Finished -> plan.stages // history
    }
    PlanUiState(
      loading = false,
      plan = plan,
      resolver = resolver,
      birthDate = birth,
      ageMonths = months,
      position = position,
      currentStageIndex = (position as? PlanPosition.InPlan)?.let { resolver.stageIndex(it.stage) },
      onlyMyStage = onlyMine,
      visibleStages = if (onlyMine) mine else plan.stages,
      currentBlockIds = resolver.blocksForToday(months).map { it.id }.toSet(),
      doneTaskIds = done,
    )
  }.flowOn(Dispatchers.Default)
    .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), PlanUiState())

  fun setOnlyMyStage(value: Boolean) {
    handle[ONLY_MINE] = value
  }

  fun setTask(taskId: String, done: Boolean) {
    viewModelScope.launch { progress.setTaskDone(taskId, done) }
  }

  private companion object {
    const val ONLY_MINE = "only_my_stage"
  }
}
