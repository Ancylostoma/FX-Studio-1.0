package com.ancylostoma.raiz.ui.common

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.widget.Toast
import androidx.core.net.toUri
import com.ancylostoma.raiz.R

// Every outward action hands control to another app and lets the user confirm.
// Never ACTION_CALL, never CALL_PHONE (SPEC 6.7, 15). ACTION_VIEW needs no INTERNET.

object Intents {
  /** Opens the dialer with the number typed in; the user presses call. */
  fun dial(context: Context, number: String) =
    start(context, Intent(Intent.ACTION_DIAL, "tel:${number.filter { it.isDigit() || it == '+' }}".toUri()))

  /** Opens the messaging app with the recipient and, if given, the text filled in. */
  fun sms(context: Context, number: String, body: String?) {
    val intent = Intent(Intent.ACTION_SENDTO, "smsto:${number.filter { it.isDigit() || it == '+' }}".toUri())
    if (!body.isNullOrEmpty()) intent.putExtra("sms_body", body)
    start(context, intent)
  }

  fun openUrl(context: Context, url: String) = start(context, Intent(Intent.ACTION_VIEW, url.toUri()))

  private fun start(context: Context, intent: Intent) {
    try {
      context.startActivity(intent)
    } catch (_: ActivityNotFoundException) {
      Toast.makeText(context, R.string.no_app_for_action, Toast.LENGTH_SHORT).show()
    }
  }
}
