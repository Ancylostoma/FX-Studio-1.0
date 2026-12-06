package com.ancylostoma.raiz.ui.onboarding

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.ancylostoma.raiz.data.prefs.Caregiver
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.LocalDate

data class OnboardingDraft(
  val step: Int = 0,
  val birthDate: LocalDate? = null,
  val childName: String = "",
  val caregiver: Caregiver = Caregiver.DAD,
)

/** The draft lives in SavedStateHandle, so it survives rotation and process death. */
class OnboardingViewModel(
  private val prefs: UserPrefsRepository,
  private val handle: SavedStateHandle,
) : ViewModel() {

  val draft: StateFlow<OnboardingDraft> = combine(
    handle.getStateFlow(STEP, 0),
    handle.getStateFlow<Long?>(BIRTH, null),
    handle.getStateFlow(NAME, ""),
    handle.getStateFlow(CAREGIVER, Caregiver.DAD.name),
  ) { step, birth, name, caregiver ->
    OnboardingDraft(
      step = step,
      birthDate = birth?.let(LocalDate::ofEpochDay),
      childName = name,
      caregiver = Caregiver.valueOf(caregiver),
    )
  }.stateIn(viewModelScope, SharingStarted.Eagerly, OnboardingDraft())

  fun setStep(step: Int) { handle[STEP] = step.coerceIn(0, LAST_STEP) }
  fun setBirthDate(date: LocalDate) { handle[BIRTH] = date.toEpochDay() }
  fun setName(name: String) { handle[NAME] = name }
  fun setCaregiver(caregiver: Caregiver) { handle[CAREGIVER] = caregiver.name }

  fun finish() {
    val d = draft.value
    val birth = d.birthDate ?: return
    viewModelScope.launch {
      prefs.completeOnboarding(birth, d.childName, d.caregiver)
      clearDraft()
    }
  }

  /**
   * This view model outlives the first screen (it belongs to the activity): after
   * "Borrar todos mis datos" the first screen must start empty, not with the old name.
   */
  private fun clearDraft() {
    // Set back, not removed: removing a key also detaches the state flows [draft] reads.
    handle[STEP] = 0
    handle[BIRTH] = null
    handle[NAME] = ""
    handle[CAREGIVER] = Caregiver.DAD.name
  }

  companion object {
    const val LAST_STEP = 1
    private const val STEP = "step"
    private const val BIRTH = "birth"
    private const val NAME = "name"
    private const val CAREGIVER = "caregiver"
  }
}
