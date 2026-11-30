package io.github.e2e_next.pond.ui.main

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.ui.MainRoute
import io.github.e2e_next.pond.ui.components.PondTabBar
import io.github.e2e_next.pond.ui.components.TabBarItem

/** In MainRoute's saved state: the selected tab's ordinal, and the Me tab's avatar once read. */
internal const val SELECTED_TAB = "selected_tab"
internal const val ME_AVATAR = "me_avatar"

/** The saved state of the tabs' page, shared by [MainScreen] and [TabBarAbove]; null when it is not in the back stack. */
@Composable
internal fun rememberTabsState(nav: NavController): SavedStateHandle? =
    remember(nav) { runCatching { nav.getBackStackEntry<MainRoute>().savedStateHandle }.getOrNull() }

/** The five tabs as the tab bar shows them. */
@Composable
internal fun tabBarItems(avatar: String?, cartCount: Int): List<TabBarItem> = Tab.entries.map {
    TabBarItem(
        label = stringResource(it.label),
        testTag = it.testTag,
        icon = it.icon?.let { id -> painterResource(id) },
        selectedIcon = it.selectedIcon?.let { id -> painterResource(id) },
        badge = if (it == Tab.Cart) cartCount else 0,
        avatar = it == Tab.Me,
        avatarPath = avatar,
    )
}

/**
 * The tab bar under a page above the tabs, as the kit keeps its Bottom Tabs under another person's
 * Profile (7.2): the tab the page was opened from stays selected, and a tab goes back to the tabs'
 * page and shows that tab.
 */
@Composable
fun TabBarAbove(nav: NavController) {
    val tabs = rememberTabsState(nav) ?: return
    val selected by tabs.getStateFlow(SELECTED_TAB, Tab.Discover.ordinal).collectAsStateWithLifecycle()
    val avatar by tabs.getStateFlow<String?>(ME_AVATAR, null).collectAsStateWithLifecycle()
    val cartCount by appContainer().cartCount.collectAsStateWithLifecycle()
    PondTabBar(
        items = tabBarItems(avatar, cartCount),
        selectedIndex = selected,
        onSelect = {
            tabs[SELECTED_TAB] = it
            nav.popBackStack<MainRoute>(inclusive = false)
        },
    )
}
