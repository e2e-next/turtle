package io.github.e2e_next.pond.ui.feed

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.navigation.NavController
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.ui.components.PondLargeTopBar
import io.github.e2e_next.pond.ui.components.screenRoot

/** The Feed tab. For now only its title; the page itself comes later. */
@Composable
fun FeedScreen(nav: NavController) {
    Column(Modifier.fillMaxSize().screenRoot()) {
        PondLargeTopBar(title = stringResource(R.string.feed_title), titleTestTag = "feed_title")
    }
}
