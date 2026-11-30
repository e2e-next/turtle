package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * The kit's text field: 52 high, Greyscale/50 fill, a Greyscale/100 border that turns primary when
 * focused and coral on [error], radius 14, placeholder in Greyscale/400. [error] shows under it with
 * [errorTestTag]. [onEnter] runs on the keyboard's action key and on a hardware ENTER, when it is set.
 */
@Composable
fun PondTextField(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    testTag: String,
    modifier: Modifier = Modifier,
    error: String? = null,
    errorTestTag: String? = null,
    enabled: Boolean = true,
    singleLine: Boolean = true,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    onEnter: (() -> Unit)? = null,
    visualTransformation: VisualTransformation = VisualTransformation.None,
    leading: (@Composable () -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    val colors = PondTheme.colors
    val interaction = remember { MutableInteractionSource() }
    val focused by interaction.collectIsFocusedAsState()
    val borderColor = when {
        error != null -> colors.error
        focused -> colors.primary
        else -> colors.border
    }
    Column(modifier.fillMaxWidth()) {
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            enabled = enabled,
            singleLine = singleLine,
            textStyle = PondTheme.type.bodyMedium.copy(color = colors.textPrimary),
            cursorBrush = SolidColor(colors.primary),
            keyboardOptions = keyboardOptions,
            keyboardActions = if (onEnter != null) KeyboardActions(onAny = { onEnter() }) else KeyboardActions.Default,
            visualTransformation = visualTransformation,
            interactionSource = interaction,
            modifier = Modifier
                .fillMaxWidth()
                .onPreviewKeyEvent { event ->
                    val enter = event.key == Key.Enter || event.key == Key.NumPadEnter
                    if (enter && onEnter != null && singleLine) {
                        if (event.type == KeyEventType.KeyUp) onEnter()
                        true
                    } else {
                        false
                    }
                }
                .testTag(testTag),
            decorationBox = { inner ->
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(PondSpacing.controlHeight)
                        .background(colors.surfaceMuted, PondTheme.shapes.control)
                        .border(1.dp, borderColor, PondTheme.shapes.control)
                        .padding(horizontal = PondSpacing.l),
                ) {
                    if (leading != null) {
                        leading()
                        Spacer(Modifier.width(PondSpacing.m))
                    }
                    Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                        if (value.isEmpty()) {
                            Text(placeholder, style = PondTheme.type.bodyMedium, color = colors.textTertiary, maxLines = 1)
                        }
                        inner()
                    }
                    if (trailing != null) {
                        Spacer(Modifier.width(PondSpacing.m))
                        trailing()
                    }
                }
            },
        )
        if (error != null) {
            Text(
                error,
                style = PondTheme.type.bodySmall,
                color = colors.error,
                modifier = Modifier
                    .padding(top = 6.dp, start = 4.dp)
                    .then(if (errorTestTag != null) Modifier.testTag(errorTestTag) else Modifier),
            )
        }
    }
}
