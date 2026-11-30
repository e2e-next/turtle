package io.github.e2e_next.pond.ui.messages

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
import io.github.e2e_next.pond.ui.components.PondIconButton
import io.github.e2e_next.pond.ui.components.PondTopBar
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * The Messages tab, on the kit's Chat: the title in the middle and a new message on the right (no
 * back, as a tab's own page). For now a note that the page is on its way.
 */
@Composable
fun MessagesScreen(nav: NavController) {
    Column(Modifier.fillMaxSize().background(PondTheme.colors.background).screenRoot()) {
        PondTopBar(title = stringResource(R.string.messages_title), titleTestTag = "messages_title") {
            PondIconButton(
                icon = painterResource(R.drawable.ic_chat),
                contentDescription = stringResource(R.string.messages_new),
                // Starting a chat is a page still to come.
                onClick = {},
                testTag = "messages_new",
            )
        }
        EmptyState(
            icon = painterResource(R.drawable.ic_chat),
            title = stringResource(R.string.common_coming_soon),
            message = stringResource(R.string.messages_placeholder),
            testTag = "messages_placeholder",
            modifier = Modifier.weight(1f),
        )
    }
}
