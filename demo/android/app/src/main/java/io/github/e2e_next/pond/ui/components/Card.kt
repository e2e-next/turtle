package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * The kit's card, as its post: radius 20, 16 inside, its parts 16 apart, no border and no shadow.
 * White on a Greyscale/50 page (the Timeline); [muted] makes it Greyscale/50 on a white page.
 * Tappable when [onClick] is set.
 */
@Composable
fun PondCard(
    testTag: String,
    modifier: Modifier = Modifier,
    muted: Boolean = false,
    contentPadding: PaddingValues = PaddingValues(16.dp),
    spacing: Dp = 16.dp,
    onClick: (() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(
        verticalArrangement = Arrangement.spacedBy(spacing),
        modifier = modifier
            .clip(PondTheme.shapes.card)
            .background(if (muted) PondTheme.colors.surfaceMuted else PondTheme.colors.surface)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(contentPadding)
            .testTag(testTag),
        content = content,
    )
}
