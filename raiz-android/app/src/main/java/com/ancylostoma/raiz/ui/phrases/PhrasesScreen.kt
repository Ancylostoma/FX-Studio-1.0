package com.ancylostoma.raiz.ui.phrases

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconToggleButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.ancylostoma.raiz.data.PhraseRepository
import com.ancylostoma.raiz.data.assets.PhraseBook
import com.ancylostoma.raiz.data.assets.PhraseCategory
import com.ancylostoma.raiz.data.prefs.Caregiver
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.domain.PhraseCandidate
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.ui.common.ScreenTitle
import com.ancylostoma.raiz.ui.common.SectionCard
import com.ancylostoma.raiz.ui.theme.Lora
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

data class PhrasesUiState(
  val categories: List<PhraseCategory> = emptyList(),
  val filter: String = FILTER_ALL,
  val phrases: List<PhraseCandidate> = emptyList(),
  val favoriteIds: Set<String> = emptySet(),
)

const val FILTER_ALL = "__all"
const val FILTER_FAVORITES = "__favorites"

class PhrasesViewModel(
  prefs: UserPrefsRepository,
  private val repo: PhraseRepository,
  private val bookProvider: () -> PhraseBook,
  private val handle: SavedStateHandle,
) : ViewModel() {

  val state: StateFlow<PhrasesUiState> = combine(
    prefs.settings,
    repo.favoriteIds,
    handle.getStateFlow(FILTER, FILTER_ALL),
  ) { settings, favs, filter ->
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
        else -> all.filter { it.category == filter }
      },
      favoriteIds = favs,
    )
  }.flowOn(Dispatchers.Default)
    .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), PhrasesUiState())

  fun setFilter(filter: String) { handle[FILTER] = filter }

  fun toggleFavorite(id: String) {
    viewModelScope.launch { repo.toggleFavorite(id) }
  }

  private companion object {
    const val FILTER = "filter"
  }
}

/** Phrases (SPEC 6.6): browse by category and keep favorites. */
@Composable
fun PhrasesScreen(vm: PhrasesViewModel, modifier: Modifier = Modifier) {
  val state by vm.state.collectAsStateWithLifecycle()
  val names = state.categories.associate { it.id to it.name }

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
        state.categories.forEach { c -> Chip(state.filter == c.id, c.name) { vm.setFilter(c.id) } }
      }
    }
    if (state.filter == FILTER_FAVORITES && state.phrases.isEmpty()) {
      item {
        Text(
          stringResource(R.string.phrases_empty_fav),
          modifier = Modifier.padding(horizontal = 20.dp, vertical = 16.dp),
          style = MaterialTheme.typography.bodyLarge,
          color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
      }
    }
    items(state.phrases, key = { it.id }) { p ->
      val fav = p.id in state.favoriteIds
      SectionCard(Modifier.padding(horizontal = 20.dp), contentPadding = 18) {
        Row(verticalAlignment = Alignment.Top) {
          Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(p.text, style = PhraseStyle)
            Text(
              (names[p.category] ?: p.category).uppercase(),
              style = MaterialTheme.typography.labelSmall,
              color = MaterialTheme.colorScheme.secondary,
            )
          }
          IconToggleButton(checked = fav, onCheckedChange = { vm.toggleFavorite(p.id) }) {
            Icon(
              if (fav) Icons.Filled.Favorite else Icons.Filled.FavoriteBorder,
              contentDescription = stringResource(if (fav) R.string.phrase_fav_remove_cd else R.string.phrase_fav_add_cd),
              tint = if (fav) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
            )
          }
        }
      }
    }
  }
}

private val PhraseStyle = TextStyle(fontFamily = Lora, fontSize = 18.sp, lineHeight = 27.sp)

@Composable
private fun Chip(selected: Boolean, label: String, onClick: () -> Unit) {
  FilterChip(
    selected = selected,
    onClick = onClick,
    label = { Text(label, style = MaterialTheme.typography.labelLarge) },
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
