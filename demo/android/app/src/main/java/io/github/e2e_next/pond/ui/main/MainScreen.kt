package io.github.e2e_next.pond.ui.main

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.ui.components.PondTabBar
import io.github.e2e_next.pond.ui.components.TabBarItem
import io.github.e2e_next.pond.ui.components.screenRoot
import java.io.IOException

/**
 * After sign-in: the page of the selected tab over the tab bar. Each tab keeps its state while
 * another is shown. The Me tab shows the user's avatar, as the kit's does.
 */
@Composable
fun MainScreen(nav: NavController) {
    val container = appContainer()
    var selected by rememberSaveable { mutableIntStateOf(Tab.Discover.ordinal) }
    var avatar by rememberSaveable { mutableStateOf<String?>(null) }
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
            avatar = container.api.me().avatar
        } catch (_: IOException) {
            // The tab keeps the kit's empty grey circle.
        }
    }

    Column(Modifier.fillMaxSize().screenRoot()) {
        Box(Modifier.weight(1f).fillMaxWidth()) {
            val tab = Tab.entries[selected]
            holder.SaveableStateProvider(tab.name) { TabContent(tab, nav, select = { selected = it.ordinal }) }
        }
        PondTabBar(
            items = Tab.entries.map {
                TabBarItem(
                    label = stringResource(it.label),
                    testTag = it.testTag,
                    icon = it.icon?.let { id -> painterResource(id) },
                    selectedIcon = it.selectedIcon?.let { id -> painterResource(id) },
                    badge = if (it == Tab.Cart) cartCount else 0,
                    avatar = it == Tab.Me,
                    avatarPath = avatar,
                )
            },
            selectedIndex = selected,
            onSelect = { selected = it },
        )
    }
    io.github.e2e_next.pond.ui.prompts.GlobalPrompts(nav)
}
