package com.ancylostoma.raiz

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import com.ancylostoma.raiz.ui.RaizApp
import com.ancylostoma.raiz.ui.theme.RaizTheme

/** Single activity (SPEC 2). All state lives in ViewModels so recreation is harmless. */
class MainActivity : ComponentActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    enableEdgeToEdge()
    val container = (application as RaizApplication).container
    setContent {
      RaizTheme {
        RaizApp(container.prefs.settings)
      }
    }
  }
}
