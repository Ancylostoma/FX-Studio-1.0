package com.ancylostoma.raiz.ui.common

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.provider.Settings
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

  /** The app's page in the phone's settings, where a refused permission can be given. */
  fun openAppSettings(context: Context) {
    val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, "package:${context.packageName}".toUri())
    try {
      context.startActivity(intent)
    } catch (_: ActivityNotFoundException) {
      Toast.makeText(context, R.string.no_app_for_action, Toast.LENGTH_SHORT).show()
    }
  }
}
