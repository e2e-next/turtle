package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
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
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * A page with nothing to show: an icon in a soft circle, a title, a line of help and maybe one action.
 * The kit has no empty state; this one uses its type and colours and no picture.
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
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier.size(72.dp).background(PondTheme.colors.primaryContainer, PondTheme.shapes.pill),
        ) {
            Icon(icon, contentDescription = null, tint = PondTheme.colors.primaryText, modifier = Modifier.size(32.dp))
        }
        Spacer(Modifier.height(PondSpacing.l))
        Text(title, style = PondTheme.type.heading4, color = PondTheme.colors.textPrimary, textAlign = TextAlign.Center)
        if (message != null) {
            Spacer(Modifier.height(PondSpacing.s))
            Text(message, style = PondTheme.type.bodyMedium, color = PondTheme.colors.textSecondary, textAlign = TextAlign.Center)
        }
        if (actionText != null && onAction != null) {
            Spacer(Modifier.height(PondSpacing.xl))
            PrimaryButton(
                text = actionText,
                onClick = onAction,
                testTag = requireNotNull(actionTestTag) { "an empty state's action needs its testTag" },
                modifier = Modifier.widthIn(max = 240.dp),
            )
        }
    }
}

/** A page still loading: a spinner in the middle. */
@Composable
fun LoadingState(testTag: String, modifier: Modifier = Modifier) {
    val label = stringResource(R.string.common_loading)
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier.fillMaxSize().semantics { contentDescription = label }.testTag(testTag),
    ) {
        CircularProgressIndicator(color = PondTheme.colors.primary, strokeWidth = 3.dp, modifier = Modifier.size(36.dp))
    }
}

/** A page that failed to load: what went wrong and "Try again". [message] defaults to the network one. */
@Composable
fun ErrorState(
    onRetry: () -> Unit,
    testTag: String,
    retryTestTag: String,
    modifier: Modifier = Modifier,
    message: String? = null,
) {
    StateColumn(modifier.testTag(testTag)) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier.size(72.dp).background(PondTheme.colors.surfaceMuted, PondTheme.shapes.pill),
        ) {
            Icon(
                painterResource(R.drawable.ic_wifi_off),
                contentDescription = null,
                tint = PondTheme.colors.textSecondary,
                modifier = Modifier.size(32.dp),
            )
        }
        Spacer(Modifier.height(PondSpacing.l))
        Text(
            stringResource(R.string.common_error_title),
            style = PondTheme.type.heading4,
            color = PondTheme.colors.textPrimary,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(PondSpacing.s))
        Text(
            message ?: stringResource(R.string.common_error_network),
            style = PondTheme.type.bodyMedium,
            color = PondTheme.colors.textSecondary,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(PondSpacing.xl))
        SecondaryButton(
            text = stringResource(R.string.common_retry),
            onClick = onRetry,
            testTag = retryTestTag,
            modifier = Modifier.widthIn(max = 200.dp),
        )
    }
}

@Composable
private fun StateColumn(modifier: Modifier, content: @Composable () -> Unit) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
        modifier = modifier.fillMaxSize().padding(horizontal = 40.dp),
    ) { content() }
}
