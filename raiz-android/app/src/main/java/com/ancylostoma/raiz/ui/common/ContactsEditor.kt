package com.ancylostoma.raiz.ui.common

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.ContactsContract
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContract
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.data.prefs.TrustedContact
import com.ancylostoma.raiz.data.prefs.UserPrefsRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * System picker for one phone number (SPEC 6.1). The returned URI comes with a temporary
 * read grant, so the app never needs READ_CONTACTS and never sees the rest of the address book.
 */
private class PickPhoneNumber : ActivityResultContract<Unit, Uri?>() {
  override fun createIntent(context: Context, input: Unit): Intent =
    Intent(Intent.ACTION_PICK).setType(ContactsContract.CommonDataKinds.Phone.CONTENT_TYPE)

  override fun parseResult(resultCode: Int, intent: Intent?): Uri? =
    if (resultCode == Activity.RESULT_OK) intent?.data else null
}

private fun readPickedContact(context: Context, uri: Uri): TrustedContact? {
  val projection = arrayOf(
    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
    ContactsContract.CommonDataKinds.Phone.NUMBER,
  )
  return runCatching {
    context.contentResolver.query(uri, projection, null, null, null)?.use { c ->
      if (!c.moveToFirst()) return@use null
      val name = c.getString(0).orEmpty()
      val number = c.getString(1).orEmpty()
      if (number.isBlank()) null else TrustedContact(name.ifBlank { number }, number)
    }
  }.getOrNull()
}

/** List of up to 3 trusted contacts with remove, add by hand and add from the phone's contacts. */
@Composable
fun ContactsEditor(
  contacts: List<TrustedContact>,
  onChange: (List<TrustedContact>) -> Unit,
  modifier: Modifier = Modifier,
) {
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  var name by rememberSaveable { mutableStateOf("") }
  var phone by rememberSaveable { mutableStateOf("") }
  val full = contacts.size >= UserPrefsRepository.MAX_CONTACTS

  val picker = rememberLauncherForActivityResult(PickPhoneNumber()) { uri ->
    if (uri != null) {
      scope.launch {
        val picked = withContext(Dispatchers.IO) { readPickedContact(context, uri) }
        if (picked != null && contacts.size < UserPrefsRepository.MAX_CONTACTS) onChange(contacts + picked)
      }
    }
  }

  Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
    contacts.forEachIndexed { index, contact ->
      Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
          Text(contact.name, style = MaterialTheme.typography.bodyLarge)
          Text(contact.phone, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        IconButton(onClick = { onChange(contacts.filterIndexed { i, _ -> i != index }) }) {
          Icon(Icons.Filled.Close, contentDescription = stringResource(R.string.contacts_remove_cd, contact.name))
        }
      }
    }

    if (full) {
      Text(stringResource(R.string.contacts_max), style = MaterialTheme.typography.bodyMedium)
    } else {
      OutlinedButton(
        onClick = {
          try {
            picker.launch(Unit)
          } catch (_: ActivityNotFoundException) {
            Toast.makeText(context, R.string.no_app_for_action, Toast.LENGTH_SHORT).show()
          }
        },
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
      ) { Text(stringResource(R.string.contacts_pick)) }

      OutlinedTextField(
        value = name,
        onValueChange = { name = it },
        label = { Text(stringResource(R.string.contacts_name)) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
        modifier = Modifier.fillMaxWidth(),
      )
      OutlinedTextField(
        value = phone,
        onValueChange = { phone = it },
        label = { Text(stringResource(R.string.contacts_phone)) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = ImeAction.Done),
        modifier = Modifier.fillMaxWidth(),
      )
      TextButton(
        onClick = {
          onChange(contacts + TrustedContact(name.trim().ifEmpty { phone.trim() }, phone.trim()))
          name = ""
          phone = ""
        },
        enabled = phone.any { it.isDigit() },
        modifier = Modifier.heightIn(min = 48.dp),
      ) { Text(stringResource(R.string.contacts_add)) }
    }
  }
}
