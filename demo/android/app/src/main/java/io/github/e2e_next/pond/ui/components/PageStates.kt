package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * A page with nothing to show, laid out as the whole of the kit's 3.4 Password Changed, as Messages
 * has it: on white, the picture, the title in Heading 3 48 under it and the message 16 under that in
 * its 298 frame; the room shared as the kit shares its page, 108 above the picture to 246 under the
 * text; and the action, the kit's Primary button the full width between the 24 margins, at the
 * foot, 24 above Android's navigation bar. Its place is kept when there is no action. For a page
 * whose area reaches the screen's foot (no tab bar under it).
 */
@Composable
fun PageEmptyState(
    icon: Painter,
    title: String,
    testTag: String,
    modifier: Modifier = Modifier,
    message: String? = null,
    actionText: String? = null,
    onAction: (() -> Unit)? = null,
    actionTestTag: String? = null,
) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = modifier
            .fillMaxSize()
            .background(PondTheme.colors.surface)
            .windowInsetsPadding(WindowInsets.navigationBars)
            .padding(horizontal = PondSpacing.gutter)
            .testTag(testTag),
    ) {
        Spacer(Modifier.weight(108f))
        Illustration(icon)
        Spacer(Modifier.height(48.dp))
        Text(
            title,
            style = PondTheme.type.heading3,
            color = PondTheme.colors.textPrimary,
            textAlign = TextAlign.Center,
            modifier = Modifier.widthIn(max = TEXT_WIDTH),
        )
        if (message != null) {
            Spacer(Modifier.height(16.dp))
            Text(
                message,
                style = PondTheme.type.pictureBody,
                color = PondTheme.colors.pictureText,
                textAlign = TextAlign.Center,
                modifier = Modifier.widthIn(max = TEXT_WIDTH),
            )
        }
        Spacer(Modifier.weight(246f))
        Box(Modifier.fillMaxWidth().height(PondSpacing.controlHeight)) {
            if (actionText != null && onAction != null) {
                PrimaryButton(
                    text = actionText,
                    onClick = onAction,
                    testTag = requireNotNull(actionTestTag) { "an empty state's action needs its testTag" },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
        Spacer(Modifier.height(PondSpacing.xl))
    }
}

/** A page that failed to load, as [PageEmptyState] with the no-connection icon and Try again. [message] defaults to the network one. */
@Composable
fun PageErrorState(
    onRetry: () -> Unit,
    testTag: String,
    retryTestTag: String,
    modifier: Modifier = Modifier,
    message: String? = null,
) {
    PageEmptyState(
        icon = painterResource(R.drawable.ic_wifi_off),
        title = stringResource(R.string.common_error_title),
        message = message ?: stringResource(R.string.common_error_network),
        actionText = stringResource(R.string.common_retry),
        onAction = onRetry,
        actionTestTag = retryTestTag,
        testTag = testTag,
        modifier = modifier,
    )
}

/** The kit's text frame under its picture. */
private val TEXT_WIDTH = 298.dp
