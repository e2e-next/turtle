package io.github.e2e_next.pond.ui.main

import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import androidx.compose.runtime.Composable
import androidx.navigation.NavController
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.ui.cart.CartScreen
import io.github.e2e_next.pond.ui.discover.DiscoverScreen
import io.github.e2e_next.pond.ui.feed.FeedScreen
import io.github.e2e_next.pond.ui.me.MeScreen
import io.github.e2e_next.pond.ui.messages.MessagesScreen

/**
 * The five bottom tabs, in order. [label] is the tab's contentDescription; [testTag] its id in the
 * tab bar. [icon] and [selectedIcon] are the kit's Iconly icons, outlined and filled; the Me tab
 * has none, it shows the signed-in user's avatar.
 */
enum class Tab(
    @StringRes val label: Int,
    @DrawableRes val icon: Int?,
    @DrawableRes val selectedIcon: Int?,
    val testTag: String,
) {
    Discover(R.string.tab_discover, R.drawable.ic_discovery, R.drawable.ic_discovery_filled, testTag = "tab_discover"),
    Feed(R.string.tab_feed, R.drawable.ic_home, R.drawable.ic_home_filled, testTag = "tab_feed"),
    Messages(R.string.tab_messages, R.drawable.ic_chat, R.drawable.ic_chat_filled, testTag = "tab_messages"),
    Cart(R.string.tab_cart, R.drawable.ic_buy, R.drawable.ic_buy_filled, testTag = "tab_cart"),
    Me(R.string.tab_me, null, null, testTag = "tab_me"),
}

/**
 * Each tab's page: one line per tab, the page in its own package under ui/. [nav] is the App's
 * NavController, for pages that open a page above the tabs (see ui/PondNavHost.kt); [select]
 * switches to another tab.
 */
@Composable
fun TabContent(tab: Tab, nav: NavController, select: (Tab) -> Unit) = when (tab) {
    Tab.Discover -> DiscoverScreen(nav)
    Tab.Feed -> FeedScreen(nav, onOpenMessages = { select(Tab.Messages) })
    Tab.Messages -> MessagesScreen(nav)
    Tab.Cart -> CartScreen(nav)
    Tab.Me -> MeScreen(nav)
}
