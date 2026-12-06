package com.ancylostoma.raiz.ui.onboarding

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.ancylostoma.raiz.data.prefs.Caregiver
import com.ancylostoma.raiz.data.prefs.TrustedContact
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import java.time.LocalDate

data class OnboardingDraft(
  val step: Int = 0,
  val birthDate: LocalDate? = null,
  val childName: String = "",
  val caregiver: Caregiver = Caregiver.DAD,
  val contacts: List<TrustedContact> = emptyList(),
  val sundayCheck: Boolean = false,
)

/** The draft lives in SavedStateHandle, so it survives rotation, wallpaper-driven recreation and process death. */
class OnboardingViewModel(
  private val prefs: UserPrefsRepository,
  private val handle: SavedStateHandle,
) : ViewModel() {

  val draft: StateFlow<OnboardingDraft> = combine(
    handle.getStateFlow(STEP, 0),
    handle.getStateFlow<Long?>(BIRTH, null),
    handle.getStateFlow(NAME, ""),
    handle.getStateFlow(CAREGIVER, Caregiver.DAD.name),
    combine(handle.getStateFlow(CONTACTS, "[]"), handle.getStateFlow(SUNDAY, false)) { c, s -> c to s },
  ) { step, birth, name, caregiver, (contacts, sunday) ->
    OnboardingDraft(
      step = step,
      birthDate = birth?.let(LocalDate::ofEpochDay),
      childName = name,
      caregiver = Caregiver.valueOf(caregiver),
      contacts = json.decodeFromString(contacts),
      sundayCheck = sunday,
    )
  }.stateIn(viewModelScope, SharingStarted.Eagerly, OnboardingDraft())

  fun setStep(step: Int) { handle[STEP] = step.coerceIn(0, LAST_STEP) }
  fun setBirthDate(date: LocalDate) { handle[BIRTH] = date.toEpochDay() }
  fun setName(name: String) { handle[NAME] = name }
  fun setCaregiver(caregiver: Caregiver) { handle[CAREGIVER] = caregiver.name }
  fun setContacts(contacts: List<TrustedContact>) { handle[CONTACTS] = json.encodeToString(contacts) }
  fun setSundayCheck(enabled: Boolean) { handle[SUNDAY] = enabled }

  fun finish() {
    val d = draft.value
    val birth = d.birthDate ?: return
    viewModelScope.launch {
      prefs.completeOnboarding(birth, d.childName, d.caregiver, d.contacts, d.sundayCheck)
    }
  }

  companion object {
    const val LAST_STEP = 2
    private val json = Json
    private const val STEP = "step"
    private const val BIRTH = "birth"
    private const val NAME = "name"
    private const val CAREGIVER = "caregiver"
    private const val CONTACTS = "contacts"
    private const val SUNDAY = "sunday"
  }
}
