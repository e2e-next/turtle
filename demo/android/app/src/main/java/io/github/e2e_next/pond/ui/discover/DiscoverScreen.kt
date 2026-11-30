package io.github.e2e_next.pond.ui.discover

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.ui.components.EmptyState
import io.github.e2e_next.pond.ui.components.PondSearchField
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * The Discover tab, on the kit's Explore: Greyscale/50 behind, no title, the search field 24 under
 * the status bar. For now a note under it that the page is on its way; the search does nothing yet.
 */
@Composable
fun DiscoverScreen(nav: NavController) {
    var query by rememberSaveable { mutableStateOf("") }
    Column(Modifier.fillMaxSize().background(PondTheme.colors.backgroundMuted).statusBarsPadding().screenRoot()) {
        PondSearchField(
            value = query,
            onValueChange = { query = it },
            placeholder = stringResource(R.string.discover_search),
            testTag = "discover_search",
            modifier = Modifier.padding(start = PondSpacing.gutter, end = PondSpacing.gutter, top = 24.dp),
        )
        EmptyState(
            icon = painterResource(R.drawable.ic_discovery),
            title = stringResource(R.string.common_coming_soon),
            message = stringResource(R.string.discover_placeholder),
            testTag = "discover_placeholder",
            modifier = Modifier.weight(1f),
        )
    }
}
