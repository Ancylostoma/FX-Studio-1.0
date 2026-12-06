package com.ancylostoma.raiz.ui.common

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.data.assets.Confidence

/** Small neutral chip for `confianza`; null shows nothing (SPEC 3.1). */
@Composable
fun ConfidenceChip(confidence: Confidence?, modifier: Modifier = Modifier) {
  if (confidence == null) return
  val label = stringResource(
    when (confidence) {
      Confidence.SURE -> R.string.conf_sure
      Confidence.LIKELY -> R.string.conf_likely
      Confidence.ASSUMPTION -> R.string.conf_assumption
    },
  )
  val cd = stringResource(R.string.conf_cd, label)
  Surface(
    modifier = modifier.semantics { contentDescription = cd },
    shape = MaterialTheme.shapes.small,
    color = MaterialTheme.colorScheme.surfaceVariant,
    contentColor = MaterialTheme.colorScheme.onSurfaceVariant,
  ) {
    Text(label, style = MaterialTheme.typography.labelSmall, modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp))
  }
}

/** A whole-row checkbox: the full row is the 48 dp+ touch target and reads as one item. */
@Composable
fun CheckRow(
  checked: Boolean,
  onCheckedChange: (Boolean) -> Unit,
  title: String,
  modifier: Modifier = Modifier,
  detail: String? = null,
  confidence: Confidence? = null,
) {
  Row(
    modifier = modifier
      .fillMaxWidth()
      .heightIn(min = 56.dp)
      .toggleable(value = checked, role = Role.Checkbox, onValueChange = onCheckedChange)
      .padding(vertical = 6.dp),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    Checkbox(checked = checked, onCheckedChange = null)
    Spacer(Modifier.width(8.dp))
    Column(Modifier.weight(1f)) {
      Text(title, style = MaterialTheme.typography.bodyLarge)
      if (!detail.isNullOrBlank()) {
        Text(detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
      }
      if (confidence != null) {
        Spacer(Modifier.padding(top = 4.dp))
        ConfidenceChip(confidence)
      }
    }
  }
}

@Composable
fun SectionCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
  Card(
    modifier = modifier.fillMaxWidth(),
    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
  ) {
    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp), content = content)
  }
}

@Composable
fun SectionTitle(text: String, modifier: Modifier = Modifier) {
  Text(
    text,
    style = MaterialTheme.typography.titleMedium,
    modifier = modifier.semantics { heading() },
  )
}

/** A card whose body opens and closes from its title row. Collapsed by default. */
@Composable
fun ExpandableCard(
  title: String,
  modifier: Modifier = Modifier,
  initiallyExpanded: Boolean = false,
  badge: (@Composable () -> Unit)? = null,
  content: @Composable ColumnScope.() -> Unit,
) {
  var expanded by rememberSaveable(title) { mutableStateOf(initiallyExpanded) }
  val stateText = stringResource(if (expanded) R.string.show_less else R.string.show_more)
  SectionCard(modifier) {
    Row(
      modifier = Modifier
        .fillMaxWidth()
        .heightIn(min = 48.dp)
        .toggleable(value = expanded, role = Role.Button, onValueChange = { expanded = it })
        .semantics { stateDescription = stateText },
      verticalAlignment = Alignment.CenterVertically,
    ) {
      Column(Modifier.weight(1f)) {
        SectionTitle(title)
        if (badge != null) badge()
      }
      Icon(
        if (expanded) Icons.Filled.KeyboardArrowUp else Icons.Filled.KeyboardArrowDown,
        contentDescription = null,
      )
    }
    if (expanded) content()
  }
}

@Composable
fun LinkRow(text: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
  val cd = stringResource(R.string.source_open_cd, text)
  TextButton(
    onClick = onClick,
    modifier = modifier.fillMaxWidth().heightIn(min = 48.dp).semantics { contentDescription = cd },
  ) {
    Text(text, modifier = Modifier.fillMaxWidth(), style = MaterialTheme.typography.bodyMedium)
  }
}
