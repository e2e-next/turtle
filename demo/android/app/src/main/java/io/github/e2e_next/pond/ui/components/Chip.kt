package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * A pill that toggles, in the shape of the kit's like pill: 36 high, radius 10, 12 inside, Caption/Large.
 * Greyscale/50 with Greyscale/500 text when off, Primary with white text when on.
 */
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
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = modifier
            .height(36.dp)
            .clip(PondTheme.shapes.pill)
            .background(if (selected) colors.primary else colors.surfaceMuted)
            .toggleable(value = selected, enabled = enabled, role = Role.Checkbox, onValueChange = onSelectedChange)
            .padding(horizontal = 12.dp)
            .testTag(testTag),
    ) {
        Text(
            text,
            style = PondTheme.type.captionLarge,
            color = when {
                !enabled -> colors.textTertiary
                selected -> colors.onPrimary
                else -> colors.textSecondary
            },
            maxLines = 1,
        )
    }
}

/**
 * The kit's counter pill under a post: a 20 icon and a count in Caption/Large, 6 apart, 36 high with
 * radius 10. [active] fills it coral with white (a liked post); otherwise it has no fill and Greyscale/500.
 */
@Composable
fun PondCountPill(
    icon: Painter,
    count: String?,
    contentDescription: String,
    onClick: () -> Unit,
    testTag: String,
    modifier: Modifier = Modifier,
    active: Boolean = false,
) {
    val colors = PondTheme.colors
    val content = if (active) colors.onPrimary else colors.textSecondary
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        modifier = modifier
            .height(36.dp)
            .clip(PondTheme.shapes.pill)
            .then(if (active) Modifier.background(colors.like) else Modifier)
            .clickable(role = Role.Button, onClick = onClick, onClickLabel = contentDescription)
            .padding(horizontal = 12.dp)
            .testTag(testTag),
    ) {
        Icon(icon, contentDescription = contentDescription, tint = content, modifier = Modifier.size(20.dp))
        if (count != null) Text(count, style = PondTheme.type.captionLarge, color = content)
    }
}
