package com.ancylostoma.raiz.ui.phrases

import android.widget.Toast
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconToggleButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.data.PhraseRepository
import com.ancylostoma.raiz.data.assets.PhraseBook
import com.ancylostoma.raiz.data.assets.PhraseCategory
import com.ancylostoma.raiz.data.prefs.Caregiver
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.domain.PhraseCandidate
import com.ancylostoma.raiz.ui.common.BooksArt
import com.ancylostoma.raiz.ui.common.ScreenTitle
import com.ancylostoma.raiz.ui.common.SectionCard
import com.ancylostoma.raiz.ui.common.categoryIcon
import com.ancylostoma.raiz.ui.common.sym
import com.ancylostoma.raiz.ui.theme.Lora
import com.ancylostoma.raiz.wallpaper.ApplyResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/** What a phrase can be sent to from the Frases tab (SPEC 6.6). */
interface PhraseScreenActions {
  suspend fun useAsWallpaper(phraseId: String): ApplyResult

  /** Returns true if at least one widget is on the home screen to show it. */
  suspend fun pinToWidget(phraseId: String): Boolean
}

/** One-off messages shown as a short toast. */
enum class PhraseMessage(val text: Int) {
  WALLPAPER_SET(R.string.msg_wallpaper_set),
  WALLPAPER_LOCK_FAILED(R.string.msg_wallpaper_lock_failed),
  WALLPAPER_FAILED(R.string.msg_wallpaper_failed),
  PINNED(R.string.msg_pinned),
  PINNED_NO_WIDGET(R.string.msg_pinned_no_widget),
  SAVED(R.string.msg_phrase_saved),
  DELETED(R.string.msg_phrase_deleted),
}

fun ApplyResult.message(): PhraseMessage = when {
  !anyApplied -> PhraseMessage.WALLPAPER_FAILED
  lockFailed -> PhraseMessage.WALLPAPER_LOCK_FAILED
  else -> PhraseMessage.WALLPAPER_SET
}

data class PhrasesUiState(
  val categories: List<PhraseCategory> = emptyList(),
  val filter: String = FILTER_ALL,
  val phrases: List<PhraseCandidate> = emptyList(),
  val favoriteIds: Set<String> = emptySet(),
)

const val FILTER_ALL = "__all"
const val FILTER_FAVORITES = "__favorites"
const val FILTER_MINE = "__mine"

class PhrasesViewModel(
  prefs: UserPrefsRepository,
  private val repo: PhraseRepository,
  private val bookProvider: () -> PhraseBook,
  private val actions: PhraseScreenActions,
  private val handle: SavedStateHandle,
) : ViewModel() {

  private val messageChannel = Channel<PhraseMessage>(Channel.BUFFERED)
  val messages: Flow<PhraseMessage> = messageChannel.receiveAsFlow()

  val state: StateFlow<PhrasesUiState> = combine(
    prefs.settings,
    repo.favoriteIds,
    repo.customPhrases, // so a new own phrase shows up at once
    handle.getStateFlow(FILTER, FILTER_ALL),
  ) { settings, favs, _, filter ->
    val dad = settings.caregiver == Caregiver.DAD
    // Not "Papá": phrases written in a masculine voice are hidden (SPEC 1.1).
    // `seguridad` phrases are never shown (DECISIONS.md: the app is about growth, not crisis).
    val all = repo.allCandidates().filter { !it.safety && (dad || !it.masculine) }
    PhrasesUiState(
      categories = bookProvider().categories,
      filter = filter,
      phrases = when (filter) {
        FILTER_ALL -> all
        FILTER_FAVORITES -> all.filter { it.id in favs }
        FILTER_MINE -> all.filter { it.custom }
        else -> all.filter { it.category == filter && !it.custom }
      },
      favoriteIds = favs,
    )
  }.flowOn(Dispatchers.Default)
    .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), PhrasesUiState())

  fun setFilter(filter: String) { handle[FILTER] = filter }

  fun toggleFavorite(id: String) {
    viewModelScope.launch { repo.toggleFavorite(id) }
  }

  /** Saves an own phrase; returns false (and keeps the dialog open) if it is blank or too long. */
  fun addCustom(text: String, onDone: (Boolean) -> Unit) {
    viewModelScope.launch {
      val ok = repo.addCustom(text)
      if (ok) messageChannel.send(PhraseMessage.SAVED)
      onDone(ok)
    }
  }

  fun deleteCustom(id: String) {
    viewModelScope.launch {
      repo.deleteCustom(id)
      messageChannel.send(PhraseMessage.DELETED)
    }
  }

  fun useAsWallpaper(id: String) {
    viewModelScope.launch { messageChannel.send(actions.useAsWallpaper(id).message()) }
  }

  fun pinToWidget(id: String) {
    viewModelScope.launch {
      messageChannel.send(if (actions.pinToWidget(id)) PhraseMessage.PINNED else PhraseMessage.PINNED_NO_WIDGET)
    }
  }

  private companion object {
    const val FILTER = "filter"
  }
}

/** Phrases (SPEC 6.6): browse, favorites, own phrases, and send one to the wallpaper or the widget. */
@Composable
fun PhrasesScreen(vm: PhrasesViewModel, modifier: Modifier = Modifier) {
  val state by vm.state.collectAsStateWithLifecycle()
  val names = state.categories.associate { it.id to it.name }
  val mineLabel = stringResource(R.string.phrases_mine)
  val context = LocalContext.current
  var writing by rememberSaveable { mutableStateOf(false) }

  LaunchedEffect(vm) {
    vm.messages.collect { Toast.makeText(context, it.text, Toast.LENGTH_LONG).show() }
  }

  LazyColumn(
    modifier = modifier.fillMaxSize(),
    contentPadding = PaddingValues(bottom = 24.dp),
    verticalArrangement = Arrangement.spacedBy(10.dp),
  ) {
    item {
      ScreenTitle(
        stringResource(R.string.tab_phrases),
        subtitle = stringResource(R.string.phrases_subtitle),
        modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 16.dp),
      )
    }
    item {
      Row(
        Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
      ) {
        Chip(state.filter == FILTER_ALL, stringResource(R.string.phrases_all)) { vm.setFilter(FILTER_ALL) }
        Chip(state.filter == FILTER_FAVORITES, stringResource(R.string.phrases_favorites)) { vm.setFilter(FILTER_FAVORITES) }
        Chip(state.filter == FILTER_MINE, mineLabel) { vm.setFilter(FILTER_MINE) }
        state.categories.forEach { c -> Chip(state.filter == c.id, c.name, icon = categoryIcon(c.id)) { vm.setFilter(c.id) } }
      }
    }
    if (state.filter == FILTER_MINE) {
      item {
        FilledTonalButton(
          onClick = { writing = true },
          modifier = Modifier.padding(horizontal = 20.dp).fillMaxWidth().heightIn(min = 52.dp),
        ) {
          Icon(Icons.Filled.Add, contentDescription = null)
          Spacer(Modifier.width(8.dp))
          Text(stringResource(R.string.phrases_write))
        }
      }
    }
    val empty = when {
      state.phrases.isNotEmpty() -> null
      state.filter == FILTER_FAVORITES -> R.string.phrases_empty_fav
      state.filter == FILTER_MINE -> R.string.phrases_empty_mine
      else -> null
    }
    if (empty != null) {
      item {
        Column(
          Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 16.dp),
          horizontalAlignment = Alignment.CenterHorizontally,
        ) {
          BooksArt(size = 96.dp)
          Spacer(Modifier.padding(top = 8.dp))
          Text(
            stringResource(empty),
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
          )
        }
      }
    }
    items(state.phrases, key = { it.id }) { p ->
      PhraseCard(
        phrase = p,
        categoryLabel = if (p.custom) mineLabel else names[p.category] ?: p.category,
        categoryIcon = if (p.custom) R.drawable.sym_format_quote else categoryIcon(p.category),
        favorite = p.id in state.favoriteIds,
        onFavorite = { vm.toggleFavorite(p.id) },
        onWallpaper = { vm.useAsWallpaper(p.id) },
        onWidget = { vm.pinToWidget(p.id) },
        onDelete = if (p.custom) ({ vm.deleteCustom(p.id) }) else null,
      )
    }
  }

  if (writing) {
    WritePhraseDialog(
      onSave = { text -> vm.addCustom(text) { ok -> if (ok) writing = false } },
      onDismiss = { writing = false },
    )
  }
}

private val PhraseStyle = TextStyle(fontFamily = Lora, fontSize = 18.sp, lineHeight = 27.sp)

@Composable
private fun PhraseCard(
  phrase: PhraseCandidate,
  categoryLabel: String,
  categoryIcon: Int,
  favorite: Boolean,
  onFavorite: () -> Unit,
  onWallpaper: () -> Unit,
  onWidget: () -> Unit,
  onDelete: (() -> Unit)?,
) {
  var menu by remember { mutableStateOf(false) }
  SectionCard(Modifier.padding(horizontal = 20.dp), contentPadding = 18) {
    Row(verticalAlignment = Alignment.Top) {
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(phrase.text, style = PhraseStyle)
        Row(verticalAlignment = Alignment.CenterVertically) {
          Icon(sym(categoryIcon), contentDescription = null, tint = MaterialTheme.colorScheme.secondary, modifier = Modifier.size(16.dp))
          Spacer(Modifier.width(6.dp))
          Text(
            categoryLabel.uppercase(),
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.secondary,
          )
        }
      }
      Column(horizontalAlignment = Alignment.CenterHorizontally) {
        IconToggleButton(checked = favorite, onCheckedChange = { onFavorite() }) {
          Icon(
            if (favorite) Icons.Filled.Favorite else Icons.Filled.FavoriteBorder,
            contentDescription = stringResource(if (favorite) R.string.phrase_fav_remove_cd else R.string.phrase_fav_add_cd),
            tint = if (favorite) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
          )
        }
        Box {
          IconButton(onClick = { menu = true }) {
            Icon(
              Icons.Filled.MoreVert,
              contentDescription = stringResource(R.string.phrase_more_cd),
              tint = MaterialTheme.colorScheme.onSurfaceVariant,
            )
          }
          DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
            DropdownMenuItem(
              text = { Text(stringResource(R.string.phrase_use_wallpaper)) },
              onClick = { menu = false; onWallpaper() },
            )
            DropdownMenuItem(
              text = { Text(stringResource(R.string.phrase_pin_widget)) },
              onClick = { menu = false; onWidget() },
            )
            if (onDelete != null) {
              DropdownMenuItem(
                text = { Text(stringResource(R.string.phrase_delete)) },
                onClick = { menu = false; onDelete() },
              )
            }
          }
        }
      }
    }
  }
}

@Composable
private fun WritePhraseDialog(onSave: (String) -> Unit, onDismiss: () -> Unit) {
  var text by rememberSaveable { mutableStateOf("") }
  val max = PhraseRepository.MAX_CUSTOM_LENGTH
  val tooLong = text.trim().length > max
  AlertDialog(
    onDismissRequest = onDismiss,
    title = { Text(stringResource(R.string.phrases_write)) },
    text = {
      Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(stringResource(R.string.phrases_write_body), style = MaterialTheme.typography.bodyMedium)
        OutlinedTextField(
          value = text,
          onValueChange = { text = it },
          label = { Text(stringResource(R.string.phrases_write_label)) },
          isError = tooLong,
          supportingText = { Text(stringResource(R.string.phrases_write_count, text.trim().length, max)) },
          keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
          shape = MaterialTheme.shapes.medium,
          minLines = 2,
          modifier = Modifier.fillMaxWidth(),
        )
      }
    },
    confirmButton = {
      TextButton(onClick = { onSave(text) }, enabled = text.isNotBlank() && !tooLong) {
        Text(stringResource(R.string.settings_save))
      }
    },
    dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.date_cancel)) } },
  )
}
@Composable
private fun Chip(selected: Boolean, label: String, icon: Int? = null, onClick: () -> Unit) {
  FilterChip(
    selected = selected,
    onClick = onClick,
    label = { Text(label, style = MaterialTheme.typography.labelLarge) },
    leadingIcon = icon?.let { { Icon(sym(it), contentDescription = null, modifier = Modifier.size(18.dp)) } },
    shape = CircleShape,
    colors = FilterChipDefaults.filterChipColors(
      containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
      selectedContainerColor = MaterialTheme.colorScheme.primary,
      selectedLabelColor = MaterialTheme.colorScheme.onPrimary,
    ),
    border = FilterChipDefaults.filterChipBorder(
      enabled = true,
      selected = selected,
      borderColor = MaterialTheme.colorScheme.outlineVariant,
      selectedBorderColor = MaterialTheme.colorScheme.primary,
    ),
    modifier = Modifier.heightIn(min = 40.dp),
  )
}
