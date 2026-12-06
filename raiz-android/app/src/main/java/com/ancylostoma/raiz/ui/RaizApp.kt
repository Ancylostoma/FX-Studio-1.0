package com.ancylostoma.raiz.ui

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.materialIcon
import androidx.compose.material.icons.materialPath
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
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
import androidx.navigation.toRoute
import com.ancylostoma.raiz.R
import com.ancylostoma.raiz.data.prefs.UserSettings
import com.ancylostoma.raiz.ui.common.appViewModel
import com.ancylostoma.raiz.ui.onboarding.OnboardingScreen
import com.ancylostoma.raiz.ui.onboarding.OnboardingViewModel
import com.ancylostoma.raiz.ui.phrases.PhrasesScreen
import com.ancylostoma.raiz.ui.phrases.PhrasesViewModel
import com.ancylostoma.raiz.ui.plan.PlanScreen
import com.ancylostoma.raiz.ui.plan.PlanViewModel
import com.ancylostoma.raiz.ui.read.ReadScreen
import com.ancylostoma.raiz.ui.read.ReadViewModel
import com.ancylostoma.raiz.ui.review.ReviewScreen
import com.ancylostoma.raiz.ui.review.ReviewViewModel
import com.ancylostoma.raiz.ui.settings.DataViewModel
import com.ancylostoma.raiz.ui.settings.SettingsScreen
import com.ancylostoma.raiz.ui.settings.SettingsViewModel
import com.ancylostoma.raiz.ui.today.SpecialPlayScreen
import com.ancylostoma.raiz.ui.today.TodayScreen
import com.ancylostoma.raiz.ui.today.TodayViewModel
import com.ancylostoma.raiz.ui.wallpaper.WallpaperScreen
import com.ancylostoma.raiz.ui.wallpaper.WallpaperViewModel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.Serializable

// Routes must stay public: navigation reads their serializers by reflection.
@Serializable object OnboardingRoute
@Serializable object TodayRoute
@Serializable object PlanRoute
@Serializable object PhrasesRoute
@Serializable object SettingsRoute
@Serializable object SpecialPlayRoute
@Serializable object WallpaperRoute
@Serializable data class ReadRoute(val phraseId: String)
@Serializable object ReviewRoute

/** Where a tapped notification opens the app. */
sealed interface OpenTarget {
  data class Phrase(val id: String) : OpenTarget
  data object Review : OpenTarget
}

/** Quote marks, for the Frases tab. */
private val QuoteIcon: ImageVector by lazy {
  materialIcon(name = "Raiz.Quote") {
    materialPath {
      moveTo(6f, 17f); horizontalLineToRelative(3f); lineToRelative(2f, -4f); verticalLineTo(7f); horizontalLineTo(5f)
      verticalLineToRelative(6f); horizontalLineToRelative(3f); close()
      moveTo(14f, 17f); horizontalLineToRelative(3f); lineToRelative(2f, -4f); verticalLineTo(7f); horizontalLineToRelative(-6f)
      verticalLineToRelative(6f); horizontalLineToRelative(3f); close()
    }
  }
}

private data class Tab(val route: Any, val label: Int, val icon: () -> ImageVector)

private val tabs = listOf(
  Tab(TodayRoute, R.string.tab_today) { Icons.Filled.Home },
  Tab(PlanRoute, R.string.tab_plan) { Icons.Filled.DateRange },
  Tab(PhrasesRoute, R.string.tab_phrases) { QuoteIcon },
  Tab(SettingsRoute, R.string.tab_settings) { Icons.Filled.Settings },
)

/** Toolbar title for screens reached from a tab. */
private fun NavDestination?.title(): Int = when {
  this?.hasRoute(WallpaperRoute::class) == true -> R.string.wallpaper_title
  this?.hasRoute(ReviewRoute::class) == true -> R.string.review_title
  else -> R.string.play_title
}

private fun NavDestination?.isTab(): Boolean = tabs.any { tab -> this?.hierarchy?.any { it.hasRoute(tab.route::class) } == true }

@Composable
fun RaizApp(settingsFlow: Flow<UserSettings>, openTarget: StateFlow<OpenTarget?>, onOpened: () -> Unit) {
  val settings by settingsFlow.collectAsStateWithLifecycle(initialValue = null)
  val s = settings ?: run {
    Surface(Modifier.fillMaxSize()) {}
    return
  }
  if (!s.onboardingDone) {
    Scaffold(containerColor = MaterialTheme.colorScheme.background) { padding ->
      OnboardingScreen(
        appViewModel { c, h -> OnboardingViewModel(c.prefs, h) },
        appViewModel { c, _ -> DataViewModel(c.dataActions, c.clock) },
        Modifier.padding(padding),
      )
    }
    return
  }

  val nav = rememberNavController()
  // A tapped notification opens its screen over whatever was open.
  val target by openTarget.collectAsStateWithLifecycle()
  LaunchedEffect(target) {
    when (val t = target) {
      is OpenTarget.Phrase -> nav.navigate(ReadRoute(t.id)) { launchSingleTop = true }
      OpenTarget.Review -> nav.navigate(ReviewRoute) { launchSingleTop = true }
      null -> return@LaunchedEffect
    }
    onOpened()
  }
  AppScaffold(nav) { padding ->
    NavHost(nav, startDestination = TodayRoute) {
      composable<TodayRoute> {
        TodayScreen(
          vm = appViewModel { c, _ ->
            TodayViewModel(c.prefs, c.progress, c.phrases, c.couple, { c.stageResolver }, c.clock)
          },
          onSpecialPlay = { nav.navigate(SpecialPlayRoute) },
          onSeeAllTasks = { nav.navigateToTab(PlanRoute) },
          onReadPhrase = { nav.navigate(ReadRoute(it)) },
          modifier = Modifier.padding(padding),
        )
      }
      composable<PlanRoute> {
        PlanScreen(
          appViewModel { c, h -> PlanViewModel(c.prefs, c.progress, { c.stageResolver }, { c.content.plan }, c.clock, h) },
          onOpenReview = { nav.navigate(ReviewRoute) },
          modifier = Modifier.padding(padding),
        )
      }
      composable<PhrasesRoute> {
        PhrasesScreen(
          appViewModel { c, h -> PhrasesViewModel(c.prefs, c.phrases, { c.content.phrases }, c.screenActions, h) },
          Modifier.padding(padding),
        )
      }
      composable<SettingsRoute> {
        SettingsScreen(
          appViewModel { c, _ ->
            SettingsViewModel(c.prefs, c.content, c.screenPrefs) { c.work.scheduleDailyPhrase(it, replace = true) }
          },
          data = appViewModel { c, _ -> DataViewModel(c.dataActions, c.clock) },
          onOpenWallpaper = { nav.navigate(WallpaperRoute) },
          modifier = Modifier.padding(padding),
        )
      }
      composable<SpecialPlayRoute> {
        SpecialPlayScreen(childName = s.childName, modifier = Modifier.padding(padding))
      }
      composable<ReadRoute> { entry ->
        val id = entry.toRoute<ReadRoute>().phraseId
        ReadScreen(
          appViewModel { c, _ -> ReadViewModel(c.phrases, id) },
          onClose = { if (!nav.popBackStack()) nav.navigateToTab(TodayRoute) },
        )
      }
      composable<ReviewRoute> {
        ReviewScreen(
          appViewModel { c, h -> ReviewViewModel(c.content.plan.quarterlyReview, c.reviews, h) },
          onDone = { if (!nav.popBackStack()) nav.navigateToTab(TodayRoute) },
          modifier = Modifier.padding(padding),
        )
      }
      composable<WallpaperRoute> {
        WallpaperScreen(
          appViewModel { c, _ -> WallpaperViewModel(c.screenPrefs, c.screenPhrases, c.wallpaper, c.work::syncWallpaper) },
          Modifier.padding(padding),
        )
      }
    }
  }
}

private fun NavHostController.navigateToTab(route: Any) {
  navigate(route) {
    popUpTo(graph.findStartDestination().id) { saveState = true }
    launchSingleTop = true
    restoreState = true
  }
}

/**
 * Tabs have no toolbar: each screen opens with its own large title. Screens reached from a
 * tab (special play) get a toolbar with a back arrow instead of the tab bar.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AppScaffold(nav: NavHostController, content: @Composable (PaddingValues) -> Unit) {
  val entry by nav.currentBackStackEntryAsState()
  val destination = entry?.destination
  val onTab = destination.isTab() || destination == null
  // Reading a phrase is full screen: no bars at all.
  val immersive = destination?.hasRoute(ReadRoute::class) == true

  Scaffold(
    containerColor = MaterialTheme.colorScheme.background,
    topBar = {
      if (!onTab && !immersive) {
        TopAppBar(
          title = { Text(stringResource(destination.title()), style = MaterialTheme.typography.titleLarge) },
          navigationIcon = {
            IconButton(onClick = { nav.popBackStack() }) {
              Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.back))
            }
          },
          colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
        )
      }
    },
    bottomBar = {
      if (onTab) {
        NavigationBar(containerColor = MaterialTheme.colorScheme.surfaceContainerLow) {
          tabs.forEach { tab ->
            val selected = destination?.hierarchy?.any { it.hasRoute(tab.route::class) } == true
            NavigationBarItem(
              selected = selected,
              onClick = { nav.navigateToTab(tab.route) },
              icon = { Icon(tab.icon(), contentDescription = null) },
              label = { Text(stringResource(tab.label), style = MaterialTheme.typography.labelMedium) },
              colors = NavigationBarItemDefaults.colors(
                selectedIconColor = MaterialTheme.colorScheme.onPrimary,
                indicatorColor = MaterialTheme.colorScheme.primary,
                selectedTextColor = MaterialTheme.colorScheme.primary,
              ),
            )
          }
        }
      }
    },
  ) { padding -> content(padding) }
}
