package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * A card: radius 20, the surface colour, a Greyscale/100 hairline in light mode (dark mode's surface
 * stands out from the background by itself). Tappable when [onClick] is set.
 */
@Composable
fun PondCard(
    testTag: String,
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = PondTheme.colors
    val cardColors = CardDefaults.cardColors(containerColor = colors.surface, contentColor = colors.textPrimary)
    val border = if (colors.isDark) null else BorderStroke(1.dp, colors.border)
    val elevation = CardDefaults.cardElevation(defaultElevation = 0.dp)
    if (onClick != null) {
        Card(
            onClick = onClick,
            shape = PondTheme.shapes.card,
            colors = cardColors,
            border = border,
            elevation = elevation,
            modifier = modifier.testTag(testTag),
            content = content,
        )
    } else {
        Card(
            shape = PondTheme.shapes.card,
            colors = cardColors,
            border = border,
            elevation = elevation,
            modifier = modifier.testTag(testTag),
            content = content,
        )
    }
}
