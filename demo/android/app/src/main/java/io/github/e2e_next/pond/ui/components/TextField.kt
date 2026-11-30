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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * The kit's text field: 52 high, radius 12, Greyscale/50 with a Greyscale/100 border that turns
 * Primary while focused and coral on [error], 16 inside. Typed text in Tittle/Medium (Inter Medium
 * 14/20), the placeholder in Body/Large and Greyscale/400. [error] shows under it with [errorTestTag].
 * [leading] (a prefix, an icon) and [trailing] sit 16 from the text. [onEnter] runs on the
 * keyboard's action key and on a hardware ENTER, when it is set.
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
    height: Dp = PondSpacing.controlHeight,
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
            textStyle = PondTheme.type.titleMedium.copy(color = colors.textPrimary),
            cursorBrush = SolidColor(colors.primary),
            keyboardOptions = keyboardOptions,
            keyboardActions = if (onEnter != null) KeyboardActions(onAny = { onEnter() }) else KeyboardActions.Default,
            visualTransformation = visualTransformation,
            interactionSource = interaction,
            modifier = Modifier
                .fillMaxWidth()
                .onEnterKey(if (singleLine) onEnter else null)
                .testTag(testTag),
            decorationBox = { inner ->
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(height)
                        .background(colors.surfaceMuted, PondTheme.shapes.control)
                        .border(1.dp, borderColor, PondTheme.shapes.control)
                        .padding(horizontal = PondSpacing.l),
                ) {
                    if (leading != null) {
                        leading()
                        Spacer(Modifier.width(PondSpacing.l))
                    }
                    Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                        if (value.isEmpty()) {
                            Text(placeholder, style = PondTheme.type.textLarge, color = colors.textTertiary, maxLines = 1)
                        }
                        inner()
                    }
                    if (trailing != null) {
                        Spacer(Modifier.width(PondSpacing.l))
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
                modifier = Modifier.padding(top = 8.dp, start = 4.dp).tagIf(errorTestTag),
            )
        }
    }
}

/** The kit's search field: 48 high, the search icon 16 before the placeholder. */
@Composable
fun PondSearchField(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    testTag: String,
    modifier: Modifier = Modifier,
    onEnter: (() -> Unit)? = null,
) {
    PondTextField(
        value = value,
        onValueChange = onValueChange,
        placeholder = placeholder,
        testTag = testTag,
        modifier = modifier,
        height = PondSpacing.controlHeightSmall,
        onEnter = onEnter,
        leading = {
            Icon(
                painterResource(R.drawable.ic_search),
                contentDescription = null,
                tint = PondTheme.colors.icon,
                modifier = Modifier.size(24.dp),
            )
        },
    )
}

/**
 * The kit's verification code: one 52 box per digit, radius 12, Greyscale/50 with a Greyscale/100
 * border; the box being typed into has a Primary border and the kit's caret, its Poppins SemiBold 24
 * "|" in Primary (3 by 22.5). Digits in Heading 3.
 * Boxes are 52 wide and 16 apart, closer together when [length] of them do not fit.
 * One text field under them takes the typing, so [testTag] is a single field to type into.
 */
@Composable
fun PondCodeField(
    value: String,
    onValueChange: (String) -> Unit,
    length: Int,
    testTag: String,
    modifier: Modifier = Modifier,
    error: Boolean = false,
    onEnter: (() -> Unit)? = null,
) {
    val colors = PondTheme.colors
    val interaction = remember { MutableInteractionSource() }
    val focused by interaction.collectIsFocusedAsState()
    BasicTextField(
        value = value,
        onValueChange = { onValueChange(it.filter(Char::isDigit).take(length)) },
        singleLine = true,
        textStyle = PondTheme.type.heading3.copy(color = colors.textPrimary),
        cursorBrush = SolidColor(colors.primary),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
        keyboardActions = if (onEnter != null) KeyboardActions(onAny = { onEnter() }) else KeyboardActions.Default,
        interactionSource = interaction,
        modifier = modifier.fillMaxWidth().onEnterKey(onEnter).testTag(testTag),
        decorationBox = { inner ->
            Box {
                // The field itself is there for the keyboard and for reading its value, not to be seen.
                Box(Modifier.alpha(0f).size(1.dp)) { inner() }
                CodeBoxes(length) { index ->
                    val current = focused && index == value.length.coerceAtMost(length - 1) && value.length < length
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(52.dp)
                            .background(colors.surfaceMuted, PondTheme.shapes.control)
                            .border(
                                1.dp,
                                when {
                                    error -> colors.error
                                    current -> colors.primary
                                    else -> colors.border
                                },
                                PondTheme.shapes.control,
                            ),
                    ) {
                        val digit = value.getOrNull(index)
                        if (digit != null) {
                            Text(digit.toString(), style = PondTheme.type.heading3, color = colors.textPrimary, textAlign = TextAlign.Center)
                        } else if (current) {
                            Box(Modifier.size(width = 3.dp, height = 22.5.dp).background(colors.primary))
                        }
                    }
                }
            }
        },
    )
}

/** [count] boxes 52 wide and up to 16 apart, centred; narrower gaps, then boxes, when they do not fit. */
@Composable
private fun CodeBoxes(count: Int, box: @Composable (Int) -> Unit) {
    Layout(
        content = { repeat(count) { index -> Box { box(index) } } },
        modifier = Modifier.fillMaxWidth(),
    ) { measurables, constraints ->
        val width = constraints.maxWidth
        val boxMax = 52.dp.roundToPx()
        val gapMax = 16.dp.roundToPx()
        val gapMin = 8.dp.roundToPx()
        val gap = ((width - boxMax * count) / (count - 1)).coerceIn(gapMin, gapMax)
        val boxWidth = ((width - gap * (count - 1)) / count).coerceAtMost(boxMax)
        val placeables = measurables.map { it.measure(constraints.copy(minWidth = boxWidth, maxWidth = boxWidth, minHeight = 0)) }
        val total = boxWidth * count + gap * (count - 1)
        val height = placeables.maxOf { it.height }
        layout(width, height) {
            var x = (width - total) / 2
            placeables.forEach {
                it.place(x, 0)
                x += boxWidth + gap
            }
        }
    }
}

/** ENTER from a hardware keyboard runs [onEnter], as the keyboard's action key does. */
private fun Modifier.onEnterKey(onEnter: (() -> Unit)?): Modifier = onPreviewKeyEvent { event ->
    val enter = event.key == Key.Enter || event.key == Key.NumPadEnter
    if (enter && onEnter != null) {
        if (event.type == KeyEventType.KeyUp) onEnter()
        true
    } else {
        false
    }
}
