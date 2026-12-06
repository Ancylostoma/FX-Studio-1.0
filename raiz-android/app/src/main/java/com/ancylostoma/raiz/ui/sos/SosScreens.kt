package com.ancylostoma.raiz.ui.sos

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.data.assets.HelpBook
import com.ancylostoma.raiz.data.prefs.TrustedContact
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import com.ancylostoma.raiz.ui.common.Intents
import com.ancylostoma.raiz.ui.theme.SosColors
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn

// Momento difícil (SPEC 6.7). Nothing on these screens is recorded.

class SosViewModel(prefs: UserPrefsRepository, val help: HelpBook) : ViewModel() {
  val contacts: StateFlow<List<TrustedContact>> = prefs.settings.map { it.trustedContacts }
    .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())
}

@Composable
fun SosHomeScreen(vm: SosViewModel, onTalk: () -> Unit, onLines: () -> Unit, modifier: Modifier = Modifier) {
  val context = LocalContext.current
  val help = vm.help
  // The first crisis line (988) gets its own button: the dialer is two taps from any screen.
  val crisisLine = help.lines.firstOrNull { it.isCrisis }

  SosColumn(modifier) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
      Text(stringResource(R.string.sos_emergency), color = SosColors.text, fontSize = 18.sp, modifier = Modifier.weight(1f))
      val cd = stringResource(R.string.sos_call_number, help.emergency.phone)
      Button(
        onClick = { Intents.dial(context, help.emergency.phone) },
        colors = ButtonDefaults.buttonColors(containerColor = SosColors.emergency, contentColor = SosColors.onEmergency),
        modifier = Modifier.heightIn(min = 56.dp).semantics { contentDescription = cd },
      ) { Text(help.emergency.phone, fontSize = 22.sp) }
    }

    if (crisisLine != null) {
      SosButton(
        text = stringResource(R.string.sos_call_number, crisisLine.displayNumber),
        caption = crisisLine.name,
        onClick = { Intents.dial(context, crisisLine.callNumber) },
      )
    }
    SosButton(text = stringResource(R.string.sos_talk), onClick = onTalk)
    SosButton(text = stringResource(R.string.sos_lines), onClick = onLines)
  }
}

@Composable
fun SosContactsScreen(vm: SosViewModel, modifier: Modifier = Modifier) {
  val context = LocalContext.current
  val contacts by vm.contacts.collectAsStateWithLifecycle()
  val message = stringResource(R.string.sos_contact_message)

  SosColumn(modifier) {
    SosHeading(stringResource(R.string.sos_talk))
    if (contacts.isEmpty()) {
      Text(stringResource(R.string.sos_talk_none), color = SosColors.text, fontSize = 18.sp)
    }
    contacts.forEach { c ->
      SosCard {
        Text(c.name, color = SosColors.text, fontSize = 20.sp)
        Text(c.phone, color = SosColors.textMuted, fontSize = 16.sp)
        CallAndMessage(
          callCd = stringResource(R.string.sos_call_cd, c.name),
          messageCd = stringResource(R.string.sos_message_cd, c.name),
          onCall = { Intents.dial(context, c.phone) },
          onMessage = { Intents.sms(context, c.phone, message) },
        )
      }
    }
  }
}

@Composable
fun SosLinesScreen(vm: SosViewModel, modifier: Modifier = Modifier) {
  val context = LocalContext.current
  SosColumn(modifier) {
    SosHeading(stringResource(R.string.sos_lines))
    vm.help.lines.forEach { line ->
      SosCard {
        Text(line.name, color = SosColors.text, fontSize = 20.sp, modifier = Modifier.semantics { heading() })
        Text(line.forWhat, color = SosColors.text, fontSize = 17.sp)
        Text(stringResource(R.string.sos_line_hours, line.hours), color = SosColors.textMuted, fontSize = 16.sp)
        Text(line.displayNumber, color = SosColors.text, fontSize = 18.sp)
        Text(line.callInstruction, color = SosColors.textMuted, fontSize = 16.sp)
        line.smsInstruction?.let { Text(it, color = SosColors.textMuted, fontSize = 16.sp) }
        CallAndMessage(
          callCd = stringResource(R.string.sos_call_cd, line.name),
          messageCd = stringResource(R.string.sos_message_cd, line.name),
          onCall = { Intents.dial(context, line.callNumber) },
          onMessage = { Intents.sms(context, line.sms.number, line.sms.message) },
        )
      }
    }
  }
}

@Composable
private fun SosColumn(modifier: Modifier, content: @Composable () -> Unit) {
  Column(
    modifier
      .fillMaxSize()
      .verticalScroll(rememberScrollState())
      .padding(16.dp),
    verticalArrangement = Arrangement.spacedBy(16.dp),
  ) { content() }
}

@Composable
private fun SosHeading(text: String) {
  Text(text, color = SosColors.text, fontSize = 24.sp, modifier = Modifier.semantics { heading() })
}

@Composable
private fun SosCard(content: @Composable () -> Unit) {
  Card(colors = CardDefaults.cardColors(containerColor = SosColors.card), modifier = Modifier.fillMaxWidth()) {
    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) { content() }
  }
}

@Composable
private fun SosButton(text: String, onClick: () -> Unit, caption: String? = null) {
  Button(
    onClick = onClick,
    shape = RoundedCornerShape(16.dp),
    colors = ButtonDefaults.buttonColors(containerColor = SosColors.button, contentColor = SosColors.text),
    modifier = Modifier.fillMaxWidth().heightIn(min = 72.dp),
  ) {
    Column(Modifier.fillMaxWidth()) {
      Text(text, fontSize = 22.sp)
      if (caption != null) Text(caption, fontSize = 15.sp, color = SosColors.textMuted)
    }
  }
}

@Composable
private fun CallAndMessage(callCd: String, messageCd: String, onCall: () -> Unit, onMessage: () -> Unit) {
  Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
    val colors = ButtonDefaults.buttonColors(containerColor = SosColors.button, contentColor = SosColors.text)
    Button(onClick = onCall, colors = colors, modifier = Modifier.weight(1f).heightIn(min = 56.dp).semantics { contentDescription = callCd }) {
      Text(stringResource(R.string.sos_call), fontSize = 18.sp)
    }
    Button(onClick = onMessage, colors = colors, modifier = Modifier.weight(1f).heightIn(min = 56.dp).semantics { contentDescription = messageCd }) {
      Text(stringResource(R.string.sos_message), fontSize = 18.sp)
    }
  }
}

