package io.github.e2e_next.pond.ui.feed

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
import io.github.e2e_next.pond.ui.components.PondLogoTopBar
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * The Feed tab, on the kit's Timeline: Greyscale/50 behind, the logo in the middle of the top bar
 * (labelled "Feed"), a new post on the left and messages on the right. For now the feed itself is a
 * note that it is on its way; [onOpenMessages] switches to the Messages tab.
 */
@Composable
fun FeedScreen(nav: NavController, onOpenMessages: () -> Unit) {
    Column(Modifier.fillMaxSize().background(PondTheme.colors.backgroundMuted).screenRoot()) {
        PondLogoTopBar(
            logoLabel = stringResource(R.string.feed_title),
            logoTestTag = "feed_title",
            start = {
                PondIconButton(
                    icon = painterResource(R.drawable.ic_camera),
                    contentDescription = stringResource(R.string.feed_new_post),
                    // The composer is a page still to come.
                    onClick = {},
                    testTag = "feed_new_post",
                )
            },
            end = {
                PondIconButton(
                    icon = painterResource(R.drawable.ic_chat),
                    contentDescription = stringResource(R.string.feed_messages),
                    onClick = onOpenMessages,
                    testTag = "feed_messages",
                )
            },
        )
        EmptyState(
            icon = painterResource(R.drawable.ic_home),
            title = stringResource(R.string.common_coming_soon),
            message = stringResource(R.string.feed_placeholder),
            testTag = "feed_placeholder",
            modifier = Modifier.weight(1f),
        )
    }
}
