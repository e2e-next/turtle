package io.github.e2e_next.pond.ui.discover

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.navigation.NavController
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.ui.components.EmptyState
import io.github.e2e_next.pond.ui.components.PondTopBar
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.theme.PondTheme

/** The Discover tab. For now its top bar and a note that the page is on its way. */
@Composable
fun DiscoverScreen(nav: NavController) {
    Column(Modifier.fillMaxSize().background(PondTheme.colors.background).screenRoot()) {
        PondTopBar(title = stringResource(R.string.discover_title), titleTestTag = "discover_title")
        EmptyState(
            icon = painterResource(R.drawable.ic_discovery),
            title = stringResource(R.string.common_coming_soon),
            message = stringResource(R.string.discover_placeholder),
            testTag = "discover_placeholder",
            modifier = Modifier.weight(1f),
        )
    }
}
