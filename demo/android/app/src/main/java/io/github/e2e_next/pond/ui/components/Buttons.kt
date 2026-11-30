package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * The kit's filled button: 52 high, radius 14, the full width unless [modifier] says otherwise.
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
) {
    val colors = PondTheme.colors
    Button(
        onClick = { if (!loading) onClick() },
        enabled = enabled,
        shape = PondTheme.shapes.control,
        colors = ButtonDefaults.buttonColors(
            containerColor = colors.primary,
            contentColor = colors.onPrimary,
            disabledContainerColor = colors.disabledContainer,
            disabledContentColor = colors.disabledContent,
        ),
        elevation = null,
        contentPadding = PaddingValues(horizontal = PondSpacing.xl),
        modifier = modifier.fillMaxWidth().height(PondSpacing.controlHeight).testTag(testTag),
    ) {
        if (loading) {
            CircularProgressIndicator(color = colors.onPrimary, strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
        } else {
            Text(text, style = PondTheme.type.bodyMediumBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** The kit's second button: Greyscale/50 fill, primary text, no border. */
@Composable
fun SecondaryButton(
    text: String,
    onClick: () -> Unit,
    testTag: String,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val colors = PondTheme.colors
    Button(
        onClick = onClick,
        enabled = enabled,
        shape = PondTheme.shapes.control,
        colors = ButtonDefaults.buttonColors(
            containerColor = colors.surfaceMuted,
            contentColor = colors.primaryText,
            disabledContainerColor = colors.surfaceMuted,
            disabledContentColor = colors.textTertiary,
        ),
        elevation = null,
        contentPadding = PaddingValues(horizontal = PondSpacing.xl),
        modifier = modifier.fillMaxWidth().height(PondSpacing.controlHeight).testTag(testTag),
    ) {
        Text(text, style = PondTheme.type.bodyMediumBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** A link in a sentence, like the kit's "Sign in": primary, bold, no fill. */
@Composable
fun LinkButton(text: String, onClick: () -> Unit, testTag: String, modifier: Modifier = Modifier, enabled: Boolean = true) {
    TextButton(
        onClick = onClick,
        enabled = enabled,
        contentPadding = PaddingValues(horizontal = 4.dp, vertical = 0.dp),
        colors = ButtonDefaults.textButtonColors(
            contentColor = PondTheme.colors.primaryText,
            disabledContentColor = PondTheme.colors.textTertiary,
        ),
        modifier = modifier.testTag(testTag),
    ) {
        Text(text, style = PondTheme.type.bodyMediumBold)
    }
}

/** A 24 dp icon in a 48 dp touch target. [contentDescription] is what TalkBack and turtle read. */
@Composable
fun PondIconButton(
    icon: Painter,
    contentDescription: String?,
    onClick: () -> Unit,
    testTag: String,
    modifier: Modifier = Modifier,
    tint: Color = PondTheme.colors.textPrimary,
    enabled: Boolean = true,
) {
    IconButton(
        onClick = onClick,
        enabled = enabled,
        colors = IconButtonDefaults.iconButtonColors(contentColor = tint),
        modifier = modifier.testTag(testTag),
    ) {
        Icon(icon, contentDescription = contentDescription, modifier = Modifier.size(24.dp))
    }
}
