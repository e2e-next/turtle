package io.github.e2e_next.pond.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.navigation.NavController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.toRoute
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.item.ItemScreen
import io.github.e2e_next.pond.ui.login.LoginScreen
import io.github.e2e_next.pond.ui.main.MainScreen
import io.github.e2e_next.pond.ui.market.MarketScreen
import io.github.e2e_next.pond.ui.onboarding.OnboardingScreen
import io.github.e2e_next.pond.ui.profile.ProfileScreen
import io.github.e2e_next.pond.ui.splash.SplashScreen
import io.github.e2e_next.pond.ui.theme.PondTheme
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.serialization.Serializable

// The App's pages. A page above the tabs (an item, a chat, checkout) is a route here and one
// `composable<…>` line below; it covers the tab bar. A tab's own first page is set in ui/main/Tabs.kt.
@Serializable object OnboardingRoute
@Serializable object LoginRoute
@Serializable object MainRoute
@Serializable data class ItemRoute(val id: String)
@Serializable data class UserRoute(val id: String)
@Serializable object MarketRoute
@Serializable data class CheckoutRoute(val total: Long, val count: Int)
@Serializable object SettingsRoute

/** How long the splash stays at least, once a launch: long enough to be seen, short enough not to wait on. */
private const val SPLASH_MILLIS = 800L

@Composable
fun PondNavHost() {
    val container = appContainer()
    val start by produceState<Any?>(initialValue = null) {
        value = when {
            container.store.current() != null -> MainRoute
            container.store.onboardingSeen.first() -> LoginRoute
            else -> OnboardingRoute
        }
    }
    var splashShown by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        delay(SPLASH_MILLIS)
        splashShown = true
    }
    Box(Modifier.fillMaxSize().background(PondTheme.colors.background).screenRoot()) {
        val startRoute = start
        if (startRoute == null || !splashShown) {
            SplashScreen()
            return@Box
        }
        val nav = rememberNavController()
        SignOutWatcher(nav)
        NavHost(navController = nav, startDestination = startRoute) {
            composable<OnboardingRoute> { OnboardingScreen(onDone = { nav.navigate(LoginRoute) }) }
            composable<LoginRoute> {
                LoginScreen(
                    onBack = if (nav.previousBackStackEntry != null) ({ nav.popBackStack() }) else null,
                    onSignedIn = {
                        io.github.e2e_next.pond.ui.prompts.SignIn.happened()
                        nav.navigate(MainRoute) { popUpTo(nav.graph.id) { inclusive = true } }
                    },
                )
            }
            composable<MainRoute> { MainScreen(nav) }
            composable<ItemRoute> { ItemScreen(nav, it.toRoute<ItemRoute>().id) }
            composable<UserRoute> { ProfileScreen(nav, it.toRoute<UserRoute>().id, aboveTabs = true) }
            composable<MarketRoute> { MarketScreen(nav) }
            composable<CheckoutRoute> { io.github.e2e_next.pond.ui.checkout.CheckoutScreen(nav, it.toRoute<CheckoutRoute>()) }
            composable<SettingsRoute> { io.github.e2e_next.pond.ui.settings.SettingsScreen(nav) }
            composable<io.github.e2e_next.pond.ui.chat.ChatRoute> { io.github.e2e_next.pond.ui.chat.ChatScreen(nav, it) }
        }
    }
}

/** When the session goes (a 401, or signing out), every page goes and sign-in comes back. */
@Composable
private fun SignOutWatcher(nav: NavController) {
    val store = appContainer().store
    LaunchedEffect(nav) {
        var signedIn = store.current() != null
        store.session.collect { session ->
            if (signedIn && session == null) {
                nav.navigate(LoginRoute) { popUpTo(nav.graph.id) { inclusive = true } }
            }
            signedIn = session != null
        }
    }
}
