package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import io.github.e2e_next.pond.ui.theme.PondShadows
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme
import io.github.e2e_next.pond.ui.theme.pondShadow

/**
 * A dialog in the kit's sheet style, which has no dialog of its own: white, radius 32, 24 inside,
 * the title in Heading 4, the text in Body/medium and Greyscale/500, then the buttons 48 high side by
 * side (dismiss as [SecondaryButton], confirm as [PrimaryButton]), over the kit's Greyscale/900 30 %
 * scrim. A tap on the scrim or back dismisses it. It is a window of its own, so its root sets
 * [screenRoot] again. [destructive] makes the confirm button coral (delete, remove).
 */
@Composable
fun PondDialog(
    title: String,
    confirmText: String,
    onConfirm: () -> Unit,
    onDismissRequest: () -> Unit,
    testTag: String,
    confirmTestTag: String,
    modifier: Modifier = Modifier,
    text: String? = null,
    titleTestTag: String? = null,
    textTestTag: String? = null,
    dismissText: String? = null,
    dismissTestTag: String? = null,
    destructive: Boolean = false,
) {
    Dialog(
        onDismissRequest = onDismissRequest,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        // The platform's dim is black; the kit's scrim is drawn below instead.
        val window = (LocalView.current.parent as? DialogWindowProvider)?.window
        SideEffect { window?.setDimAmount(0f) }
        val colors = PondTheme.colors
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .fillMaxSize()
                .background(colors.scrim)
                .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onDismissRequest)
                .screenRoot(),
        ) {
            Column(
                verticalArrangement = Arrangement.spacedBy(PondSpacing.l),
                modifier = modifier
                    .padding(horizontal = PondSpacing.gutter)
                    .widthIn(max = 420.dp)
                    .fillMaxWidth()
                    .pondShadow(PondShadows.sheet, PondTheme.shapes.sheet)
                    .background(colors.surface, PondTheme.shapes.sheet)
                    // Taps inside stay inside.
                    .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = {})
                    .padding(PondSpacing.xl)
                    .testTag(testTag),
            ) {
                Text(title, style = PondTheme.type.heading4, color = colors.textPrimary, modifier = Modifier.tagIf(titleTestTag))
                if (text != null) {
                    Text(text, style = PondTheme.type.bodyMedium, color = colors.textSecondary, modifier = Modifier.tagIf(textTestTag))
                }
                Row(
                    horizontalArrangement = Arrangement.spacedBy(PondSpacing.m),
                    modifier = Modifier.fillMaxWidth().padding(top = PondSpacing.s),
                ) {
                    if (dismissText != null) {
                        SecondaryButton(
                            text = dismissText,
                            onClick = onDismissRequest,
                            testTag = requireNotNull(dismissTestTag) { "a dialog's dismiss button needs its testTag" },
                            height = PondSpacing.controlHeightSmall,
                            modifier = Modifier.weight(1f),
                        )
                    }
                    PrimaryButton(
                        text = confirmText,
                        onClick = onConfirm,
                        testTag = confirmTestTag,
                        height = PondSpacing.controlHeightSmall,
                        destructive = destructive,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }
    }
}
