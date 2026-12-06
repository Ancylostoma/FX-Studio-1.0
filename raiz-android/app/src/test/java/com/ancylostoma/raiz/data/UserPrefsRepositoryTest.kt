package com.ancylostoma.raiz.data

import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import app.cash.turbine.test
import kotlinx.coroutines.ExperimentalCoroutinesApi
import com.ancylostoma.raiz.data.prefs.Caregiver
import com.ancylostoma.raiz.data.prefs.TrustedContact
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.data.prefs.UserSettings
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.time.LocalDate

@OptIn(ExperimentalCoroutinesApi::class)
class UserPrefsRepositoryTest {

  @get:Rule val tmp = TemporaryFolder()

  private fun repo(scope: TestScope) = UserPrefsRepository(
    PreferenceDataStoreFactory.create(scope = scope.backgroundScope) { tmp.newFile("settings.preferences_pb").also { it.delete() } },
  )

  @Test fun defaultsBeforeOnboarding() = runTest(UnconfinedTestDispatcher()) {
    repo(this).settings.test {
      val s = awaitItem()
      assertEquals(UserSettings(), s)
      assertFalse(s.onboardingDone)
      assertEquals("default is Papá (SPEC 6.1)", Caregiver.DAD, s.caregiver)
      assertFalse("Sunday check is off by default (SPEC 6.8)", s.sundayCheckEnabled)
      cancelAndIgnoreRemainingEvents()
    }
  }

  @Test fun onboardingIsPersisted() = runTest(UnconfinedTestDispatcher()) {
    val repo = repo(this)
    repo.settings.test {
      awaitItem()
      val contacts = listOf(
        TrustedContact("Ana", "555 1234"),
        TrustedContact("Luis", "555 2222"),
        TrustedContact("Mamá", "555 3333"),
        TrustedContact("Cuarto", "555 4444"),
      )
      repo.completeOnboarding(LocalDate.parse("2025-09-06"), "  Sofía ", Caregiver.MOM, contacts, sundayCheckEnabled = true)
      val s = awaitItem()
      assertTrue(s.onboardingDone)
      assertEquals(LocalDate.parse("2025-09-06"), s.birthDate)
      assertEquals("Sofía", s.childName)
      assertEquals(Caregiver.MOM, s.caregiver)
      assertEquals("at most 3 contacts", contacts.take(3), s.trustedContacts)
      assertTrue(s.sundayCheckEnabled)
      cancelAndIgnoreRemainingEvents()
    }
  }

  @Test fun blankNameIsRemoved() = runTest(UnconfinedTestDispatcher()) {
    val repo = repo(this)
    repo.setChild(LocalDate.parse("2025-01-01"), "Leo")
    repo.setChild(LocalDate.parse("2025-01-01"), "   ")
    repo.settings.test {
      assertNull(awaitItem().childName)
      cancelAndIgnoreRemainingEvents()
    }
  }
}
