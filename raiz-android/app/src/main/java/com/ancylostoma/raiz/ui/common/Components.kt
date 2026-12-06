package com.ancylostoma.raiz.ui.common

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextDecoration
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
    shape = CircleShape,
    color = MaterialTheme.colorScheme.secondaryContainer,
    contentColor = MaterialTheme.colorScheme.onSecondaryContainer,
  ) {
    Text(label, style = MaterialTheme.typography.labelSmall, modifier = Modifier.padding(horizontal = 10.dp, vertical = 3.dp))
  }
}

/** A round check mark: an empty ring when open, a filled circle with a tick when done. */
@Composable
fun RoundCheck(checked: Boolean, modifier: Modifier = Modifier) {
  val fill by animateColorAsState(
    if (checked) MaterialTheme.colorScheme.primary else Color.Transparent,
    label = "check-fill",
  )
  val ring = if (checked) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline
  Box(
    modifier = modifier
      .size(26.dp)
      .clip(CircleShape)
      .background(fill)
      .border(2.dp, ring, CircleShape),
    contentAlignment = Alignment.Center,
  ) {
    if (checked) {
      Icon(Icons.Filled.Check, contentDescription = null, tint = MaterialTheme.colorScheme.onPrimary, modifier = Modifier.size(18.dp))
    }
  }
}

/** A whole-row check: the full row is the 56 dp touch target and reads as one item. */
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
      .clip(MaterialTheme.shapes.small)
      .toggleable(value = checked, role = Role.Checkbox, onValueChange = onCheckedChange)
      .padding(vertical = 8.dp, horizontal = 4.dp),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    RoundCheck(checked)
    Spacer(Modifier.width(14.dp))
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
      Text(
        title,
        style = MaterialTheme.typography.bodyLarge,
        color = if (checked) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
        textDecoration = if (checked) TextDecoration.LineThrough else null,
      )
      if (!detail.isNullOrBlank()) {
        Text(detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
      }
      if (confidence != null) {
        Spacer(Modifier.padding(top = 2.dp))
        ConfidenceChip(confidence)
      }
    }
  }
}

/** The base card: near-white on the warm background, with a thin warm border instead of a shadow. */
@Composable
fun SectionCard(
  modifier: Modifier = Modifier,
  contentPadding: Int = 20,
  content: @Composable ColumnScope.() -> Unit,
) {
  Card(
    modifier = modifier.fillMaxWidth(),
    shape = MaterialTheme.shapes.large,
    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
  ) {
    Column(Modifier.padding(contentPadding.dp), verticalArrangement = Arrangement.spacedBy(6.dp), content = content)
  }
}

/** Section heading, optionally with an icon in a soft tinted circle. */
@Composable
fun SectionTitle(text: String, modifier: Modifier = Modifier, icon: ImageVector? = null, subtitle: String? = null) {
  Row(modifier.semantics(mergeDescendants = true) { heading() }, verticalAlignment = Alignment.CenterVertically) {
    if (icon != null) {
      Box(
        Modifier
          .size(36.dp)
          .clip(CircleShape)
          .background(MaterialTheme.colorScheme.primaryContainer),
        contentAlignment = Alignment.Center,
      ) {
        Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.onPrimaryContainer, modifier = Modifier.size(20.dp))
      }
      Spacer(Modifier.width(12.dp))
    }
    Column {
      Text(text, style = MaterialTheme.typography.titleMedium)
      if (subtitle != null) {
        Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
      }
    }
  }
}

/** Big serif title at the top of each tab, in place of a toolbar. */
@Composable
fun ScreenTitle(title: String, modifier: Modifier = Modifier, subtitle: String? = null) {
  Column(modifier.padding(top = 8.dp, bottom = 4.dp)) {
    Text(title, style = MaterialTheme.typography.headlineLarge, modifier = Modifier.semantics { heading() })
    if (subtitle != null) {
      Spacer(Modifier.padding(top = 2.dp))
      Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
  }
}

/** A card whose body opens and closes from its title row. Collapsed by default. */
@Composable
fun ExpandableCard(
  title: String,
  modifier: Modifier = Modifier,
  initiallyExpanded: Boolean = false,
  icon: ImageVector? = null,
  badge: (@Composable () -> Unit)? = null,
  content: @Composable ColumnScope.() -> Unit,
) {
  var expanded by rememberSaveable(title) { mutableStateOf(initiallyExpanded) }
  val stateText = stringResource(if (expanded) R.string.show_less else R.string.show_more)
  SectionCard(modifier.animateContentSize()) {
    Row(
      modifier = Modifier
        .fillMaxWidth()
        .heightIn(min = 48.dp)
        .clip(MaterialTheme.shapes.small)
        .toggleable(value = expanded, role = Role.Button, onValueChange = { expanded = it })
        .semantics { stateDescription = stateText },
      verticalAlignment = Alignment.CenterVertically,
    ) {
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        SectionTitle(title, icon = icon)
        if (badge != null) badge()
      }
      Icon(
        if (expanded) Icons.Filled.KeyboardArrowUp else Icons.Filled.KeyboardArrowDown,
        contentDescription = null,
        tint = MaterialTheme.colorScheme.onSurfaceVariant,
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
    shape = MaterialTheme.shapes.small,
    modifier = modifier.fillMaxWidth().heightIn(min = 48.dp).semantics { contentDescription = cd },
  ) {
    Text(text, modifier = Modifier.fillMaxWidth(), style = MaterialTheme.typography.bodyMedium)
  }
}

/** A short pill label, e.g. "Ahora" or "Tu etapa". */
@Composable
fun Pill(text: String, modifier: Modifier = Modifier) {
  Surface(
    modifier = modifier,
    shape = CircleShape,
    color = MaterialTheme.colorScheme.primaryContainer,
    contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
  ) {
    Text(text, style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp))
  }
}
