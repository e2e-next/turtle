package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.ui.theme.PondTheme

/** A coral count pill, 18 high; above 99 it shows 99+. */
@Composable
fun PondBadge(count: Int, testTag: String, modifier: Modifier = Modifier) {
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .defaultMinSize(minWidth = 18.dp, minHeight = 18.dp)
            .background(PondTheme.colors.badge, PondTheme.shapes.pill)
            .padding(horizontal = 5.dp)
            .testTag(testTag),
    ) {
        Text(
            if (count > 99) "99+" else count.toString(),
            color = PondTheme.colors.onBadge,
            style = PondTheme.type.badge,
        )
    }
}

/** A small dot for "something new" where a count would be too much. */
@Composable
fun PondDot(testTag: String, modifier: Modifier = Modifier) {
    Box(
        modifier
            .defaultMinSize(minWidth = 8.dp, minHeight = 8.dp)
            .background(PondTheme.colors.badge, PondTheme.shapes.pill)
            .testTag(testTag),
    )
}
