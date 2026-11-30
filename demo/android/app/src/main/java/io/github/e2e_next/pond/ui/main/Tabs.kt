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

/** The five bottom tabs, in order. [testTag] is the tab's id in the tab bar. */
enum class Tab(
    @StringRes val label: Int,
    @DrawableRes val icon: Int,
    @DrawableRes val selectedIcon: Int,
    val testTag: String,
) {
    Discover(R.string.tab_discover, R.drawable.ic_explore, R.drawable.ic_explore_filled, "tab_discover"),
    Feed(R.string.tab_feed, R.drawable.ic_home, R.drawable.ic_home_filled, "tab_feed"),
    Messages(R.string.tab_messages, R.drawable.ic_chat_bubble, R.drawable.ic_chat_bubble_filled, "tab_messages"),
    Cart(R.string.tab_cart, R.drawable.ic_shopping_cart, R.drawable.ic_shopping_cart_filled, "tab_cart"),
    Me(R.string.tab_me, R.drawable.ic_person, R.drawable.ic_person_filled, "tab_me"),
}

/**
 * Each tab's page: one line per tab, the page in its own package under ui/. [nav] is the App's
 * NavController, for pages that open a page above the tabs (see ui/PondNavHost.kt).
 */
@Composable
fun TabContent(tab: Tab, nav: NavController) = when (tab) {
    Tab.Discover -> DiscoverScreen(nav)
    Tab.Feed -> FeedScreen(nav)
    Tab.Messages -> MessagesScreen(nav)
    Tab.Cart -> CartScreen(nav)
    Tab.Me -> MeScreen(nav)
}
