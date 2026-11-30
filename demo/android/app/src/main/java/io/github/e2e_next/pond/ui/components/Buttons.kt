package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * The kit's filled button: Primary, radius 12, 52 high (48 in a sheet), Body/medium/bold in white,
 * the full width unless [modifier] says otherwise. [leading] sits in the kit's white 36 tile at the
 * start, as its "Login with Google" has the logo; the text stays centred on the whole button.
 * Disabled it fades to Primary/200; [loading] shows a spinner and ignores taps.
 * [testTag] is a string literal at the call site, `page_element`.
 */
@Composable
fun PrimaryButton(
    text: String,
    onClick: () -> Unit,
    testTag: String,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    loading: Boolean = false,
    height: Dp = PondSpacing.controlHeight,
    destructive: Boolean = false,
    leading: (@Composable () -> Unit)? = null,
) {
    val colors = PondTheme.colors
    val container = when {
        !enabled -> colors.disabledContainer
        destructive -> colors.error
        else -> colors.primary
    }
    ButtonBox(
        onClick = { if (!loading) onClick() },
        enabled = enabled,
        container = container,
        height = height,
        testTag = testTag,
        modifier = modifier,
    ) {
        if (leading != null) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .align(Alignment.CenterStart)
                    .padding(start = 8.dp)
                    .size(36.dp)
                    .background(colors.surface, PondTheme.shapes.control),
            ) { leading() }
        }
        if (loading) {
            CircularProgressIndicator(color = colors.onPrimary, strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
        } else {
            // Clear of the tile on both sides, so the text stays in the middle of the button.
            val side = if (leading != null) 52.dp else 16.dp
            ButtonText(text, PondTheme.type.bodyMediumBold, if (enabled) colors.onPrimary else colors.disabledContent, side)
        }
    }
}

/** The kit's second button: Greyscale/50 with Primary text, no border, 52 high. */
@Composable
fun SecondaryButton(
    text: String,
    onClick: () -> Unit,
    testTag: String,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    height: Dp = PondSpacing.controlHeight,
) {
    val colors = PondTheme.colors
    ButtonBox(onClick, enabled, colors.surfaceMuted, height, testTag, modifier) {
        ButtonText(text, PondTheme.type.bodyMediumBold, if (enabled) colors.primaryText else colors.textTertiary)
    }
}

/**
 * The kit's small button, 36 high with radius 8: [tonal] is Primary/50 with Primary text in
 * Button/Small (Edit Profile), otherwise Primary with white Body/small/semibold (Follow).
 */
@Composable
fun SmallButton(
    text: String,
    onClick: () -> Unit,
    testTag: String,
    modifier: Modifier = Modifier,
    tonal: Boolean = false,
    enabled: Boolean = true,
) {
    val colors = PondTheme.colors
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .height(36.dp)
            .clip(PondTheme.shapes.small)
            .background(if (tonal) colors.primaryContainer else if (enabled) colors.primary else colors.disabledContainer)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .padding(horizontal = 40.dp)
            .testTag(testTag),
    ) {
        if (tonal) {
            ButtonText(text, PondTheme.type.buttonSmall, colors.onPrimaryContainer, 0.dp)
        } else {
            ButtonText(text, PondTheme.type.bodySmallSemibold, colors.onPrimary, 0.dp)
        }
    }
}

/** A link on its own, like the kit's "Forgot password?": Primary, Body/medium/bold, no fill. */
@Composable
fun LinkButton(
    text: String,
    onClick: () -> Unit,
    testTag: String,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    style: TextStyle = PondTheme.type.bodyMediumBold,
) {
    Text(
        text,
        style = style,
        color = if (enabled) PondTheme.colors.primaryText else PondTheme.colors.textTertiary,
        modifier = modifier
            .clip(PondTheme.shapes.small)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .testTag(testTag),
    )
}

/**
 * A sentence ending in a link, as the kit's "Already have an account? Sign in": the prompt in
 * Greyscale/500, the link in Primary bold, in [style] and centred.
 */
@Composable
fun PromptLink(
    prompt: String,
    link: String,
    onClick: () -> Unit,
    testTag: String,
    modifier: Modifier = Modifier,
    style: TextStyle = PondTheme.type.bodyMedium,
    enabled: Boolean = true,
) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = modifier) {
        Text("$prompt ", style = style, color = PondTheme.colors.textSecondary)
        LinkButton(link, onClick, testTag, enabled = enabled, style = style.copy(fontWeight = PondTheme.type.bodyMediumBold.fontWeight))
    }
}

/**
 * The kit's icon button: a 24 icon in a 40 square with radius 12 and no fill, as the top bars have
 * them. [contentDescription] is what TalkBack and turtle read.
 */
@Composable
fun PondIconButton(
    icon: Painter,
    contentDescription: String?,
    onClick: () -> Unit,
    testTag: String,
    modifier: Modifier = Modifier,
    tint: Color = PondTheme.colors.icon,
    enabled: Boolean = true,
) {
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .size(40.dp)
            .clip(PondTheme.shapes.control)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .testTag(testTag),
    ) {
        Icon(icon, contentDescription = contentDescription, tint = tint, modifier = Modifier.size(24.dp))
    }
}

@Composable
private fun ButtonBox(
    onClick: () -> Unit,
    enabled: Boolean,
    container: Color,
    height: Dp,
    testTag: String,
    modifier: Modifier,
    content: @Composable BoxScope.() -> Unit,
) {
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .fillMaxWidth()
            .height(height)
            .clip(PondTheme.shapes.control)
            .background(container)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .testTag(testTag),
        content = content,
    )
}

@Composable
private fun ButtonText(text: String, style: TextStyle, color: Color, sidePadding: Dp = 16.dp) {
    Text(
        text,
        style = style,
        color = color,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        textAlign = TextAlign.Center,
        modifier = Modifier.padding(horizontal = sidePadding),
    )
}
