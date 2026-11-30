package io.github.e2e_next.pond.ui.main

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.ui.components.PondTabBar
import io.github.e2e_next.pond.ui.components.screenRoot
import java.io.IOException

/**
 * After sign-in: the page of the selected tab over the tab bar. Each tab keeps its state while
 * another is shown. The Me tab shows the user's avatar, as the kit's does.
 */
@Composable
fun MainScreen(nav: NavController) {
    val container = appContainer()
    // Kept in MainRoute's saved state, so that the tab bar under a page above the tabs (TabBarAbove.kt) shows the same.
    val tabs = rememberTabsState(nav) ?: return
    val selected by tabs.getStateFlow(SELECTED_TAB, Tab.Discover.ordinal).collectAsStateWithLifecycle()
    val avatar by tabs.getStateFlow<String?>(ME_AVATAR, null).collectAsStateWithLifecycle()
    val cartCount by container.cartCount.collectAsStateWithLifecycle()
    val holder = rememberSaveableStateHolder()

    LaunchedEffect(Unit) {
        try {
            container.cartCount.value = container.api.cart().count
        } catch (_: IOException) {
            // The cart page shows what went wrong; the badge just stays as it was.
        }
    }
    LaunchedEffect(Unit) {
        try {
            tabs[ME_AVATAR] = container.api.me().avatar
        } catch (_: IOException) {
            // The tab keeps the kit's empty grey circle.
        }
    }

    Column(Modifier.fillMaxSize().screenRoot()) {
        Box(Modifier.weight(1f).fillMaxWidth()) {
            val tab = Tab.entries[selected]
            holder.SaveableStateProvider(tab.name) { TabContent(tab, nav, select = { tabs[SELECTED_TAB] = it.ordinal }) }
        }
        PondTabBar(
            items = tabBarItems(avatar, cartCount),
            selectedIndex = selected,
            onSelect = { tabs[SELECTED_TAB] = it },
        )
    }
    io.github.e2e_next.pond.ui.prompts.GlobalPrompts(nav)
}
