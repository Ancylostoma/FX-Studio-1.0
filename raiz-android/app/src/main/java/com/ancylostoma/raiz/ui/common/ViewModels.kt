package com.ancylostoma.raiz.ui.common

import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.createSavedStateHandle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.ancylostoma.raiz.AppContainer
import com.ancylostoma.raiz.RaizApplication

/** Builds a ViewModel from the [AppContainer]; state survives activity recreation. */
@Composable
inline fun <reified VM : ViewModel> appViewModel(
  crossinline create: (AppContainer, SavedStateHandle) -> VM,
): VM {
  val container = (LocalContext.current.applicationContext as RaizApplication).container
  return viewModel(factory = viewModelFactory { initializer { create(container, createSavedStateHandle()) } })
}
