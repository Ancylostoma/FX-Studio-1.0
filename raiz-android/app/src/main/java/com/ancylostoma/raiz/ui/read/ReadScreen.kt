package com.ancylostoma.raiz.ui.read

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconToggleButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.data.PhraseRepository
import com.ancylostoma.raiz.domain.PhraseCandidate
import com.ancylostoma.raiz.domain.PhraseTarget
import com.ancylostoma.raiz.ui.theme.Lora
import com.ancylostoma.raiz.ui.theme.RaizTheme
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

data class ReadUiState(
  val phrase: PhraseCandidate? = null,
  val favorite: Boolean = false,
  /** The phrase from the notification was deleted (an own phrase); another one is shown. */
  val replaced: Boolean = false,
)

/** One phrase, full screen and large (owner's request: big enough to read at a glance). */
class ReadViewModel(private val repo: PhraseRepository, phraseId: String) : ViewModel() {
  private val phrase = MutableStateFlow<PhraseCandidate?>(null)
  private val replaced = MutableStateFlow(false)

  val state: StateFlow<ReadUiState> = combine(phrase, repo.favoriteIds, replaced) { p, favs, r ->
    ReadUiState(p, p != null && p.id in favs, r)
  }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), ReadUiState())

  init {
    viewModelScope.launch {
      val found = repo.findById(phraseId)
      replaced.value = found == null
      phrase.value = found ?: repo.pickFor(PhraseTarget.NOTIFICATION)
    }
  }

  fun other() = viewModelScope.launch {
    val current = phrase.value
    repo.pickFor(PhraseTarget.NOTIFICATION, exclude = setOfNotNull(current?.id))?.let {
      phrase.value = it
      replaced.value = false
    }
  }

  fun toggleFavorite() = viewModelScope.launch { phrase.value?.let { repo.toggleFavorite(it.id) } }
}

private val ReadStyle = TextStyle(fontFamily = Lora, lineHeight = 1.25.em, textAlign = TextAlign.Center)

@Composable
fun ReadScreen(vm: ReadViewModel, onClose: () -> Unit) {
  val state by vm.state.collectAsStateWithLifecycle()
  val extra = RaizTheme.extra
  Box(
    Modifier
      .fillMaxSize()
      .background(extra.heroBrush)
      .safeDrawingPadding(),
  ) {
    IconButton(onClick = onClose, modifier = Modifier.align(Alignment.TopStart).padding(8.dp)) {
      Icon(Icons.Filled.Close, contentDescription = stringResource(R.string.read_close), tint = extra.onHero)
    }
    Column(
      Modifier
        .fillMaxSize()
        .padding(start = 28.dp, end = 28.dp, top = 72.dp, bottom = 24.dp),
      verticalArrangement = Arrangement.Center,
      horizontalAlignment = Alignment.CenterHorizontally,
    ) {
      if (state.replaced) {
        Text(
          stringResource(R.string.read_missing),
          style = MaterialTheme.typography.bodyMedium,
          color = extra.onHeroMuted,
          textAlign = TextAlign.Center,
        )
        Spacer(Modifier.size(16.dp))
      }
      val text = state.phrase?.text.orEmpty()
      // As big as fits: 40 sp for a short phrase, down to 26 sp for 140 characters.
      BasicText(
        text,
        style = ReadStyle.copy(color = extra.onHero),
        autoSize = TextAutoSize.StepBased(minFontSize = 26.sp, maxFontSize = 40.sp, stepSize = 1.sp),
        modifier = Modifier.fillMaxWidth().weight(1f, fill = false),
      )
      Spacer(Modifier.size(32.dp))
      Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        IconToggleButton(checked = state.favorite, onCheckedChange = { vm.toggleFavorite() }, modifier = Modifier.size(52.dp)) {
          Icon(
            if (state.favorite) Icons.Filled.Favorite else Icons.Filled.FavoriteBorder,
            contentDescription = stringResource(if (state.favorite) R.string.phrase_fav_remove_cd else R.string.phrase_fav_add_cd),
            tint = extra.onHero,
          )
        }
        Button(
          onClick = { vm.other() },
          colors = ButtonDefaults.buttonColors(containerColor = Color.White.copy(alpha = 0.16f), contentColor = extra.onHero),
          modifier = Modifier.heightIn(min = 48.dp),
        ) {
          Icon(Icons.Filled.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
          Spacer(Modifier.width(8.dp))
          Text(stringResource(R.string.read_other), style = MaterialTheme.typography.labelLarge)
        }
      }
    }
  }
}
