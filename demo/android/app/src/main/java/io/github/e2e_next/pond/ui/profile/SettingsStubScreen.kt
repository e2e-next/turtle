package io.github.e2e_next.pond.ui.profile

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.ui.components.EmptyState
import io.github.e2e_next.pond.ui.components.PondTopBar
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * Where the Me menu's Settings leads until the settings page is merged in, under the same route
 * (SettingsRoute in ui/PondNavHost.kt): 4.11 Chat's top bar with back and the title, and the empty
 * state of a page still to come.
 */
@Composable
fun SettingsStubScreen(onBack: () -> Unit) {
    Column(Modifier.fillMaxSize().background(PondTheme.colors.background).screenRoot()) {
        PondTopBar(
            title = stringResource(R.string.profile_settings_title),
            titleTestTag = "settings_title",
            onBack = onBack,
            backTestTag = "settings_back",
        )
        EmptyState(
            icon = painterResource(R.drawable.ic_setting),
            title = stringResource(R.string.common_coming_soon),
            message = stringResource(R.string.profile_settings_placeholder),
            testTag = "settings_placeholder",
            modifier = Modifier.weight(1f),
        )
    }
}
