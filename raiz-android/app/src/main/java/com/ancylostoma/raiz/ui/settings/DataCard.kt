package com.ancylostoma.raiz.ui.settings

import android.content.ActivityNotFoundException
import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.data.backup.Backup
import com.ancylostoma.raiz.data.backup.BackupRepository
import com.ancylostoma.raiz.data.backup.BackupSummary
import com.ancylostoma.raiz.data.backup.ImportCheck
import com.ancylostoma.raiz.ui.common.ExpandableCard
import com.ancylostoma.raiz.ui.common.rememberDateFormatter
import com.ancylostoma.raiz.ui.common.sym
import java.time.Clock
import java.time.LocalDate
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Export, import and delete, as the screens see them (implemented by DataActions). */
interface DataService {
  suspend fun export(uri: Uri): Boolean
  suspend fun check(uri: Uri): ImportCheck
  suspend fun restore(backup: Backup)
  suspend fun deleteAll()
}

enum class DataMessage(val text: Int) {
  EXPORTED(R.string.data_exported),
  EXPORT_FAILED(R.string.data_export_failed),
  IMPORTED(R.string.data_imported),
  IMPORT_FAILED(R.string.data_import_failed),
  DELETE_FAILED(R.string.data_delete_failed),
  NO_FILES_APP(R.string.data_no_files_app),
  NOT_A_COPY(R.string.data_problem_not_a_copy),
  NEWER_APP(R.string.data_problem_newer),
  DAMAGED(R.string.data_problem_damaged),
  TOO_BIG(R.string.data_problem_too_big),
  UNREADABLE(R.string.data_problem_unreadable),
}

private fun ImportCheck.Reason.message() = when (this) {
  ImportCheck.Reason.NOT_A_COPY -> DataMessage.NOT_A_COPY
  ImportCheck.Reason.NEWER_APP -> DataMessage.NEWER_APP
  ImportCheck.Reason.DAMAGED -> DataMessage.DAMAGED
  ImportCheck.Reason.TOO_BIG -> DataMessage.TOO_BIG
  ImportCheck.Reason.UNREADABLE -> DataMessage.UNREADABLE
}

data class DataUiState(
  val busy: Boolean = false,
  /** A checked copy waiting for "Importar" in the confirmation. */
  val pending: BackupSummary? = null,
)

class DataViewModel(private val service: DataService, private val clock: Clock) : ViewModel() {
  private val _state = MutableStateFlow(DataUiState())
  val state: StateFlow<DataUiState> = _state.asStateFlow()

  // Dropped when nobody is listening: after an import from the first screen that screen is
  // gone, and the message must not pop up later if it ever comes back.
  private val messageFlow = MutableSharedFlow<DataMessage>(extraBufferCapacity = 4)
  val messages: Flow<DataMessage> = messageFlow.asSharedFlow()

  private var pendingBackup: Backup? = null

  fun fileName(): String = BackupRepository.fileName(LocalDate.now(clock))

  fun export(uri: Uri) = work {
    messageFlow.emit(if (service.export(uri)) DataMessage.EXPORTED else DataMessage.EXPORT_FAILED)
  }

  /** Reads and checks the picked file; nothing changes until [confirmImport]. */
  fun pick(uri: Uri) = work {
    when (val check = service.check(uri)) {
      is ImportCheck.Ready -> {
        pendingBackup = check.backup
        _state.update { it.copy(pending = check.backup.summary) }
      }
      is ImportCheck.Problem -> messageFlow.emit(check.reason.message())
    }
  }

  fun cancelImport() {
    pendingBackup = null
    _state.update { it.copy(pending = null) }
  }

  fun confirmImport() {
    val backup = pendingBackup ?: return
    cancelImport()
    work {
      // The tables change in one transaction, before the settings: a failure there leaves everything as it was.
      val ok = runCatching { service.restore(backup) }.isSuccess
      messageFlow.emit(if (ok) DataMessage.IMPORTED else DataMessage.IMPORT_FAILED)
    }
  }

  fun deleteAll() = work {
    if (runCatching { service.deleteAll() }.isFailure) messageFlow.emit(DataMessage.DELETE_FAILED)
  }

  fun noFilesApp() {
    messageFlow.tryEmit(DataMessage.NO_FILES_APP)
  }

  /**
   * Import and delete change the settings, which can take the screen away (back to the first
   * screen, or out of it): the work is not cancelled with the screen.
   */
  private fun work(block: suspend () -> Unit) {
    if (_state.value.busy) return
    _state.update { it.copy(busy = true) }
    viewModelScope.launch {
      withContext(NonCancellable) {
        try {
          block()
        } finally {
          _state.update { it.copy(busy = false) }
        }
      }
    }
  }
}

/** Shows the view model's messages as toasts. */
@Composable
private fun DataMessages(vm: DataViewModel) {
  val context = LocalContext.current
  LaunchedEffect(vm) {
    vm.messages.collect { Toast.makeText(context, it.text, Toast.LENGTH_LONG).show() }
  }
}

/** Opens the system file picker for a copy; the confirmation comes from [ImportConfirmation]. */
@Composable
private fun rememberImportPicker(vm: DataViewModel): () -> Unit {
  val launcher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> uri?.let(vm::pick) }
  return {
    // Some file managers label .json files as plain text or as unknown binary.
    try {
      launcher.launch(arrayOf(BackupRepository.MIME, "text/plain", "application/octet-stream"))
    } catch (_: ActivityNotFoundException) {
      vm.noFilesApp()
    }
  }
}

@Composable
private fun ImportConfirmation(vm: DataViewModel) {
  val state by vm.state.collectAsStateWithLifecycle()
  val summary = state.pending ?: return
  val dates = rememberDateFormatter()
  AlertDialog(
    onDismissRequest = vm::cancelImport,
    title = { Text(stringResource(R.string.data_import_title)) },
    text = {
      Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        val date = dates.format(summary.createdAt.toLocalDate())
        Text(
          summary.childName?.let { stringResource(R.string.data_import_from_named, date, it) }
            ?: stringResource(R.string.data_import_from, date),
          style = MaterialTheme.typography.bodyLarge,
        )
        Text(
          stringResource(R.string.data_import_counts, summary.tasksDone, summary.habitDays, summary.reviews, summary.ownPhrases),
          style = MaterialTheme.typography.bodyMedium,
          color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(stringResource(R.string.data_import_replaces), style = MaterialTheme.typography.bodyMedium)
      }
    },
    confirmButton = { Button(onClick = vm::confirmImport) { Text(stringResource(R.string.data_import_confirm)) } },
    dismissButton = { TextButton(onClick = vm::cancelImport) { Text(stringResource(R.string.cancel)) } },
  )
}

/** Settings → "Tus datos" (SPEC 6.10): export, import and delete everything. */
@Composable
fun DataCard(vm: DataViewModel) {
  val state by vm.state.collectAsStateWithLifecycle()
  var confirmDelete by rememberSaveable { mutableStateOf(false) }
  val exporter = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument(BackupRepository.MIME)) { uri ->
    uri?.let(vm::export)
  }
  val pickCopy = rememberImportPicker(vm)
  DataMessages(vm)

  ExpandableCard(
    stringResource(R.string.data_title),
    icon = sym(R.drawable.sym_lock),
    subtitle = stringResource(R.string.data_subtitle),
  ) {
    Text(stringResource(R.string.data_body), style = MaterialTheme.typography.bodyMedium)
    Spacer(Modifier.heightIn(min = 4.dp))
    Button(
      onClick = {
        try {
          exporter.launch(vm.fileName())
        } catch (_: ActivityNotFoundException) {
          vm.noFilesApp()
        }
      },
      enabled = !state.busy,
      modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
    ) { Text(stringResource(R.string.data_export)) }
    OutlinedButton(
      onClick = pickCopy,
      enabled = !state.busy,
      modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
    ) { Text(stringResource(R.string.data_import)) }
    Text(
      stringResource(R.string.data_photo_note),
      style = MaterialTheme.typography.bodySmall,
      color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    TextButton(
      onClick = { confirmDelete = true },
      enabled = !state.busy,
      colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error),
      modifier = Modifier.heightIn(min = 48.dp),
    ) {
      Icon(Icons.Filled.Delete, contentDescription = null, modifier = Modifier.size(18.dp))
      Spacer(Modifier.width(8.dp))
      Text(stringResource(R.string.data_delete))
    }
  }

  ImportConfirmation(vm)
  if (confirmDelete) {
    AlertDialog(
      onDismissRequest = { confirmDelete = false },
      icon = { Icon(Icons.Filled.Delete, contentDescription = null) },
      title = { Text(stringResource(R.string.data_delete_title)) },
      text = { Text(stringResource(R.string.data_delete_body), style = MaterialTheme.typography.bodyMedium) },
      confirmButton = {
        Button(
          onClick = {
            confirmDelete = false
            vm.deleteAll()
          },
          colors = ButtonDefaults.buttonColors(
            containerColor = MaterialTheme.colorScheme.error,
            contentColor = MaterialTheme.colorScheme.onError,
          ),
        ) { Text(stringResource(R.string.data_delete_confirm)) }
      },
      dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text(stringResource(R.string.cancel)) } },
    )
  }
}

/** On the first screen: someone who had the app before brings everything back in one step. */
@Composable
fun ImportFromCopyButton(vm: DataViewModel, modifier: Modifier = Modifier) {
  val state by vm.state.collectAsStateWithLifecycle()
  val pickCopy = rememberImportPicker(vm)
  DataMessages(vm)
  TextButton(onClick = pickCopy, enabled = !state.busy, modifier = modifier.fillMaxWidth().heightIn(min = 48.dp)) {
    Text(stringResource(R.string.data_import_onboarding))
  }
  ImportConfirmation(vm)
}
