package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * A page with nothing to show, drawn as the kit's Password Changed: a 120 Primary/50 circle with the
 * [icon] in it and three sparkles round it, 48 to the title in Heading 3, 16 to the message in
 * Body/medium and Greyscale/500, all centred; then maybe one action, 32 below.
 */
@Composable
fun EmptyState(
    icon: Painter,
    title: String,
    testTag: String,
    modifier: Modifier = Modifier,
    message: String? = null,
    actionText: String? = null,
    onAction: (() -> Unit)? = null,
    actionTestTag: String? = null,
) {
    StateColumn(modifier.testTag(testTag)) {
        Illustration(icon)
        Spacer(Modifier.height(48.dp))
        Text(title, style = PondTheme.type.heading3, color = PondTheme.colors.textPrimary, textAlign = TextAlign.Center)
        if (message != null) {
            Spacer(Modifier.height(16.dp))
            Text(message, style = PondTheme.type.bodyMedium, color = PondTheme.colors.textSecondary, textAlign = TextAlign.Center)
        }
        if (actionText != null && onAction != null) {
            Spacer(Modifier.height(32.dp))
            PrimaryButton(
                text = actionText,
                onClick = onAction,
                testTag = requireNotNull(actionTestTag) { "an empty state's action needs its testTag" },
                modifier = Modifier.widthIn(max = 327.dp),
            )
        }
    }
}

/** A page still loading: a Primary spinner on a Primary/50 track, in the middle. */
@Composable
fun LoadingState(testTag: String, modifier: Modifier = Modifier) {
    val label = stringResource(R.string.common_loading)
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier.fillMaxSize().semantics { contentDescription = label }.testTag(testTag),
    ) {
        CircularProgressIndicator(
            color = PondTheme.colors.primary,
            trackColor = PondTheme.colors.primaryContainer,
            strokeWidth = 3.dp,
            modifier = Modifier.size(32.dp),
        )
    }
}

/** A page that failed to load, as [EmptyState] with the no-connection icon, and "Try again". [message] defaults to the network one. */
@Composable
fun ErrorState(
    onRetry: () -> Unit,
    testTag: String,
    retryTestTag: String,
    modifier: Modifier = Modifier,
    message: String? = null,
) {
    EmptyState(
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

/** The kit's illustration frame: the circle, the icon in Primary, sparkles in Goldenrod, De York and Greyscale/200. */
@Composable
private fun Illustration(icon: Painter) {
    val colors = PondTheme.colors
    Box(Modifier.size(width = 190.dp, height = 159.dp)) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .align(Alignment.Center)
                .offset(y = 6.dp)
                .size(120.dp)
                .background(colors.primaryContainer, PondTheme.shapes.circle),
        ) {
            Icon(icon, contentDescription = null, tint = colors.primary, modifier = Modifier.size(48.dp))
        }
        Sparkle(colors.warning, 16.dp, Modifier.align(Alignment.TopStart))
        Sparkle(colors.success, 21.dp, Modifier.align(Alignment.BottomStart), rotation = 20f)
        Sparkle(colors.ornament, 13.dp, Modifier.align(Alignment.CenterEnd).offset(y = (-14).dp), rotation = 10f)
    }
}

@Composable
private fun StateColumn(modifier: Modifier, content: @Composable () -> Unit) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
        modifier = modifier.fillMaxSize().padding(horizontal = 24.dp),
    ) { content() }
}
