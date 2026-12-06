package com.ancylostoma.raiz.ui

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavDestination
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.NavDestination.Companion.hierarchy
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.data.prefs.UserSettings
import com.ancylostoma.raiz.ui.common.appViewModel
import com.ancylostoma.raiz.ui.onboarding.OnboardingScreen
import com.ancylostoma.raiz.ui.onboarding.OnboardingViewModel
import com.ancylostoma.raiz.ui.phrases.PhrasesScreen
import com.ancylostoma.raiz.ui.phrases.PhrasesViewModel
import com.ancylostoma.raiz.ui.plan.PlanScreen
import com.ancylostoma.raiz.ui.plan.PlanViewModel
import com.ancylostoma.raiz.ui.settings.SettingsScreen
import com.ancylostoma.raiz.ui.settings.SettingsViewModel
import com.ancylostoma.raiz.ui.sos.SosContactsScreen
import com.ancylostoma.raiz.ui.sos.SosHomeScreen
import com.ancylostoma.raiz.ui.sos.SosLinesScreen
import com.ancylostoma.raiz.ui.sos.SosViewModel
import com.ancylostoma.raiz.ui.theme.SosColors
import com.ancylostoma.raiz.ui.today.SpecialPlayScreen
import com.ancylostoma.raiz.ui.today.TodayScreen
import com.ancylostoma.raiz.ui.today.TodayViewModel
import kotlinx.coroutines.flow.Flow
import kotlinx.serialization.Serializable

@Serializable object TodayRoute
@Serializable object PlanRoute
@Serializable object PhrasesRoute
@Serializable object SettingsRoute
@Serializable object SpecialPlayRoute
@Serializable object SosRoute
@Serializable object SosContactsRoute
@Serializable object SosLinesRoute

private data class Tab(val route: Any, val label: Int, val icon: ImageVector)

private val tabs = listOf(
  Tab(TodayRoute, R.string.tab_today, Icons.Filled.Home),
  Tab(PlanRoute, R.string.tab_plan, Icons.AutoMirrored.Filled.List),
  Tab(PhrasesRoute, R.string.tab_phrases, Icons.Filled.FavoriteBorder),
  Tab(SettingsRoute, R.string.tab_settings, Icons.Filled.Settings),
)

private fun NavDestination?.isTab(): Boolean = tabs.any { tab -> this?.hierarchy?.any { it.hasRoute(tab.route::class) } == true }
private fun NavDestination?.isSos(): Boolean =
  this?.hasRoute(SosRoute::class) == true || this?.hasRoute(SosContactsRoute::class) == true || this?.hasRoute(SosLinesRoute::class) == true

@Composable
fun RaizApp(settingsFlow: Flow<UserSettings>) {
  val settings by settingsFlow.collectAsStateWithLifecycle(initialValue = null)
  val s = settings ?: run {
    Surface(Modifier.fillMaxSize()) {}
    return
  }
  if (!s.onboardingDone) {
    val nav = rememberNavController()
    AppScaffold(nav, showTabs = false, title = stringResource(R.string.app_name)) { padding ->
      NavHost(nav, startDestination = OnboardingRoute) {
        composable<OnboardingRoute> {
          OnboardingScreen(appViewModel { c, h -> OnboardingViewModel(c.prefs, h) }, Modifier.padding(padding))
        }
        sosGraph(padding, nav)
      }
    }
    return
  }

  val nav = rememberNavController()
  val entry by nav.currentBackStackEntryAsState()
  val destination = entry?.destination
  val title = when {
    destination?.hasRoute(PlanRoute::class) == true -> stringResource(R.string.tab_plan)
    destination?.hasRoute(PhrasesRoute::class) == true -> stringResource(R.string.tab_phrases)
    destination?.hasRoute(SettingsRoute::class) == true -> stringResource(R.string.tab_settings)
    destination?.hasRoute(SpecialPlayRoute::class) == true -> stringResource(R.string.play_title)
    destination.isSos() -> stringResource(R.string.sos_title)
    else -> stringResource(R.string.app_name)
  }

  AppScaffold(nav, showTabs = destination.isTab(), title = title) { padding ->
    NavHost(nav, startDestination = TodayRoute) {
      composable<TodayRoute> {
        TodayScreen(
          vm = appViewModel { c, _ ->
            TodayViewModel(c.prefs, c.progress, c.phrases, { c.stageResolver }, c.clock)
          },
          onSpecialPlay = { nav.navigate(SpecialPlayRoute) },
          onSeeAllTasks = { nav.navigateToTab(PlanRoute) },
          modifier = Modifier.padding(padding),
        )
      }
      composable<PlanRoute> {
        PlanScreen(
          appViewModel { c, h -> PlanViewModel(c.prefs, c.progress, { c.stageResolver }, { c.content.plan }, c.clock, h) },
          Modifier.padding(padding),
        )
      }
      composable<PhrasesRoute> {
        PhrasesScreen(appViewModel { c, h -> PhrasesViewModel(c.prefs, c.phrases, { c.content.phrases }, h) }, Modifier.padding(padding))
      }
      composable<SettingsRoute> {
        SettingsScreen(appViewModel { c, _ -> SettingsViewModel(c.prefs, c.content) }, Modifier.padding(padding))
      }
      composable<SpecialPlayRoute> {
        SpecialPlayScreen(childName = s.childName, modifier = Modifier.padding(padding))
      }
      sosGraph(padding, nav)
    }
  }
}

@Serializable object OnboardingRoute

private fun androidx.navigation.NavGraphBuilder.sosGraph(
  padding: androidx.compose.foundation.layout.PaddingValues,
  nav: NavHostController,
) {
  composable<SosRoute> {
    SosHomeScreen(
      vm = appViewModel { c, _ -> SosViewModel(c.prefs, c.content.help) },
      onTalk = { nav.navigate(SosContactsRoute) },
      onLines = { nav.navigate(SosLinesRoute) },
      modifier = Modifier.padding(padding),
    )
  }
  composable<SosContactsRoute> {
    SosContactsScreen(appViewModel { c, _ -> SosViewModel(c.prefs, c.content.help) }, Modifier.padding(padding))
  }
  composable<SosLinesRoute> {
    SosLinesScreen(appViewModel { c, _ -> SosViewModel(c.prefs, c.content.help) }, Modifier.padding(padding))
  }
}

private fun NavHostController.navigateToTab(route: Any) {
  navigate(route) {
    popUpTo(graph.findStartDestination().id) { saveState = true }
    launchSingleTop = true
    restoreState = true
  }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AppScaffold(
  nav: NavHostController,
  showTabs: Boolean,
  title: String,
  content: @Composable (androidx.compose.foundation.layout.PaddingValues) -> Unit,
) {
  val entry by nav.currentBackStackEntryAsState()
  val destination = entry?.destination
  val inSos = destination.isSos()
  val canGoBack = !showTabs && nav.previousBackStackEntry != null

  Scaffold(
    containerColor = if (inSos) SosColors.background else MaterialTheme.colorScheme.background,
    topBar = {
      TopAppBar(
        title = { Text(title) },
        navigationIcon = {
          if (canGoBack) {
            IconButton(onClick = { nav.popBackStack() }) {
              Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.back))
            }
          }
        },
        actions = {
          // Momento difícil is on every screen (SPEC 5): visible, calm, not an alarm.
          if (!inSos) {
            val cd = stringResource(R.string.sos_button_cd)
            FilledTonalButton(
              onClick = { nav.navigate(SosRoute) { launchSingleTop = true } },
              colors = ButtonDefaults.filledTonalButtonColors(
                containerColor = MaterialTheme.colorScheme.tertiaryContainer,
                contentColor = MaterialTheme.colorScheme.onTertiaryContainer,
              ),
              modifier = Modifier.padding(end = 8.dp).heightIn(min = 48.dp).semantics { contentDescription = cd },
            ) { Text(stringResource(R.string.sos_button)) }
          }
        },
        colors = if (inSos) {
          TopAppBarDefaults.topAppBarColors(
            containerColor = SosColors.background,
            titleContentColor = SosColors.text,
            navigationIconContentColor = SosColors.text,
          )
        } else {
          TopAppBarDefaults.topAppBarColors()
        },
      )
    },
    bottomBar = {
      if (showTabs) {
        NavigationBar {
          tabs.forEach { tab ->
            val selected = destination?.hierarchy?.any { it.hasRoute(tab.route::class) } == true
            NavigationBarItem(
              selected = selected,
              onClick = { nav.navigateToTab(tab.route) },
              icon = { Icon(tab.icon, contentDescription = null) },
              label = { Text(stringResource(tab.label)) },
            )
          }
        }
      }
    },
  ) { padding -> content(padding) }
}
