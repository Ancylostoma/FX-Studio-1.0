package com.ancylostoma.raiz.ui

import android.net.Uri
import app.cash.turbine.test
import com.ancylostoma.raiz.data.backup.Backup
import com.ancylostoma.raiz.data.backup.ImportCheck
import com.ancylostoma.raiz.ui.settings.DataMessage
import com.ancylostoma.raiz.ui.settings.DataService
import com.ancylostoma.raiz.ui.settings.DataViewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset

/** The confirmation step: a picked copy changes nothing until "Importar". */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
class DataViewModelTest {

  private class FakeService(var check: ImportCheck, val failRestore: Boolean = false) : DataService {
    var restored = 0
    var deleted = 0
    override suspend fun export(uri: Uri) = true
    override suspend fun check(uri: Uri) = check
    override suspend fun restore(backup: Backup) {
      if (failRestore) error("disk full")
      restored++
    }
    override suspend fun deleteAll() { deleted++ }
  }

  private val clock = Clock.fixed(Instant.parse("2026-12-06T10:00:00Z"), ZoneOffset.UTC)
  private val uri = Uri.parse("content://files/copia.json")

  @Before fun setUp() = Dispatchers.setMain(UnconfinedTestDispatcher())
  @After fun tearDown() = Dispatchers.resetMain()

  private suspend fun readyCopy(): ImportCheck.Ready {
    // A real checked copy, from the repository's own check.
    val text = """{"app":"raiz","formato":1,"creada":"2026-11-30T20:00","ajustes":{"birth_date":"2025-08-01","child_name":"Sofía"},
      "tareas":[{"id":"e1-b1-t1","hecha":true}]}"""
    val repo = com.ancylostoma.raiz.data.backup.BackupRepository(
      androidx.room.Room.inMemoryDatabaseBuilder(org.robolectric.RuntimeEnvironment.getApplication(), com.ancylostoma.raiz.data.db.RaizDatabase::class.java)
        .build().backupDao(),
      androidx.datastore.preferences.core.PreferenceDataStoreFactory.create { java.io.File.createTempFile("d", ".preferences_pb") },
      java.io.File("none"),
      clock,
    )
    return repo.check(text) as ImportCheck.Ready
  }

  @Test fun pickThenConfirm() = runTest(UnconfinedTestDispatcher()) {
    val service = FakeService(readyCopy())
    val vm = DataViewModel(service, clock)
    assertEquals("raiz-copia-2026-12-06.json", vm.fileName())
    vm.messages.test {
      vm.pick(uri)
      val pending = vm.state.value.pending!!
      assertEquals("Sofía", pending.childName)
      assertEquals(1, pending.tasksDone)
      assertEquals("nothing restored before confirming", 0, service.restored)
      vm.confirmImport()
      assertEquals(DataMessage.IMPORTED, awaitItem())
      assertEquals(1, service.restored)
      assertNull(vm.state.value.pending)
    }
  }

  @Test fun cancelLeavesEverything() = runTest(UnconfinedTestDispatcher()) {
    val service = FakeService(readyCopy())
    val vm = DataViewModel(service, clock)
    vm.pick(uri)
    vm.cancelImport()
    vm.confirmImport()
    assertEquals(0, service.restored)
  }

  @Test fun aBadFileIsExplained() = runTest(UnconfinedTestDispatcher()) {
    val vm = DataViewModel(FakeService(ImportCheck.Problem(ImportCheck.Reason.NEWER_APP)), clock)
    vm.messages.test {
      vm.pick(uri)
      assertEquals(DataMessage.NEWER_APP, awaitItem())
      assertNull(vm.state.value.pending)
    }
  }

  @Test fun aFailedImportIsSaidNotHidden() = runTest(UnconfinedTestDispatcher()) {
    val vm = DataViewModel(FakeService(readyCopy(), failRestore = true), clock)
    vm.messages.test {
      vm.pick(uri)
      vm.confirmImport()
      assertEquals(DataMessage.IMPORT_FAILED, awaitItem())
      assertEquals(false, vm.state.value.busy)
    }
  }
}
