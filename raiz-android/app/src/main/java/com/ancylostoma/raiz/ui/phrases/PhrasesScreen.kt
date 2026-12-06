package com.ancylostoma.raiz.ui.phrases

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconToggleButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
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
import com.ancylostoma.raiz.ui.common.SectionCard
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
    val all = repo.allCandidates().filter { dad || !it.masculine }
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

  Column(modifier.fillMaxSize()) {
    Row(
      Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp),
      horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
      FilterChip(state.filter == FILTER_ALL, onClick = { vm.setFilter(FILTER_ALL) }, label = { Text(stringResource(R.string.phrases_all)) })
      FilterChip(state.filter == FILTER_FAVORITES, onClick = { vm.setFilter(FILTER_FAVORITES) }, label = { Text(stringResource(R.string.phrases_favorites)) })
      state.categories.forEach { c ->
        FilterChip(state.filter == c.id, onClick = { vm.setFilter(c.id) }, label = { Text(c.name) })
      }
    }
    if (state.filter == FILTER_FAVORITES && state.phrases.isEmpty()) {
      Text(stringResource(R.string.phrases_empty_fav), modifier = Modifier.padding(16.dp), style = MaterialTheme.typography.bodyLarge)
    }
    LazyColumn(
      contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 16.dp),
      verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
      items(state.phrases, key = { it.id }) { p ->
        val fav = p.id in state.favoriteIds
        SectionCard {
          Row(verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f)) {
              Text(p.text, style = MaterialTheme.typography.bodyLarge)
              Text(names[p.category] ?: p.category, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            IconToggleButton(checked = fav, onCheckedChange = { vm.toggleFavorite(p.id) }) {
              Icon(
                if (fav) Icons.Filled.Favorite else Icons.Filled.FavoriteBorder,
                contentDescription = stringResource(if (fav) R.string.phrase_fav_remove_cd else R.string.phrase_fav_add_cd),
              )
            }
          }
        }
      }
    }
  }
}
