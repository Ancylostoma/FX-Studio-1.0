package com.ancylostoma.raiz.ui.common

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.widget.Toast
import androidx.core.net.toUri
import com.ancylostoma.raiz.R

/** Sources open in the browser with ACTION_VIEW, which needs no INTERNET permission. */
object Intents {
  fun openUrl(context: Context, url: String) {
    try {
      context.startActivity(Intent(Intent.ACTION_VIEW, url.toUri()))
    } catch (_: ActivityNotFoundException) {
      Toast.makeText(context, R.string.no_app_for_action, Toast.LENGTH_SHORT).show()
    }
  }
}
