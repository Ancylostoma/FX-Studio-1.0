package com.ancylostoma.raiz.data

import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import app.cash.turbine.test
import kotlinx.coroutines.ExperimentalCoroutinesApi
import com.ancylostoma.raiz.data.prefs.Caregiver
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.data.prefs.UserSettings
import kotlinx.coroutines.flow.first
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
      cancelAndIgnoreRemainingEvents()
    }
  }

  @Test fun onboardingIsPersisted() = runTest(UnconfinedTestDispatcher()) {
    val repo = repo(this)
    repo.settings.test {
      awaitItem()
      repo.completeOnboarding(LocalDate.parse("2025-09-06"), "  Sofía ", Caregiver.MOM)
      val s = awaitItem()
      assertTrue(s.onboardingDone)
      assertEquals(LocalDate.parse("2025-09-06"), s.birthDate)
      assertEquals("Sofía", s.childName)
      assertEquals(Caregiver.MOM, s.caregiver)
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

  /** Phones that ran the first build may hold contacts and the Sunday flag: they are deleted. */
  @Test fun retiredKeysAreRemoved() = runTest(UnconfinedTestDispatcher()) {
    val store = PreferenceDataStoreFactory.create(scope = backgroundScope) {
      tmp.newFile("old.preferences_pb").also { it.delete() }
    }
    store.edit {
      it[stringPreferencesKey("trusted_contacts")] = "[{\"name\":\"Ana\",\"phone\":\"555\"}]"
      it[booleanPreferencesKey("sunday_check_enabled")] = true
      it[stringPreferencesKey("child_name")] = "Leo"
    }
    UserPrefsRepository(store).removeRetiredKeys()
    val keys = store.data.first().asMap().keys.map { it.name }.toSet()
    assertEquals(setOf("child_name"), keys)
  }
}
