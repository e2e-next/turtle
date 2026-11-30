package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme

/** A pill that toggles: Greyscale/50 with a hairline when off, primary with white text when on. 36 high. */
@Composable
fun PondChip(
    text: String,
    selected: Boolean,
    onSelectedChange: (Boolean) -> Unit,
    testTag: String,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val colors = PondTheme.colors
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .height(36.dp)
            .clip(PondTheme.shapes.pill)
            .background(if (selected) colors.primary else colors.surfaceMuted)
            .border(1.dp, if (selected) colors.primary else colors.border, PondTheme.shapes.pill)
            .toggleable(value = selected, enabled = enabled, role = Role.Checkbox, onValueChange = onSelectedChange)
            .padding(horizontal = PondSpacing.l)
            .testTag(testTag),
    ) {
        Text(
            text,
            style = PondTheme.type.bodyMediumSemibold,
            color = when {
                !enabled -> colors.textTertiary
                selected -> colors.onPrimary
                else -> colors.textPrimary
            },
            maxLines = 1,
        )
    }
}
