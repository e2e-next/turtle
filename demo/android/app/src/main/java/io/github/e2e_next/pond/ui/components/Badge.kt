package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * The kit's count, as its chat list has it: a 20 circle in Primary with the number in white Inter
 * Medium 12/16; it widens into a pill past one digit, and above 99 shows 99+.
 */
@Composable
fun PondBadge(count: Int, testTag: String, modifier: Modifier = Modifier) {
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .defaultMinSize(minWidth = 20.dp, minHeight = 20.dp)
            .background(PondTheme.colors.badge, PondTheme.shapes.circle)
            .padding(horizontal = 5.dp)
            .testTag(testTag),
    ) {
        Text(
            if (count > 99) "99+" else count.toString(),
            color = PondTheme.colors.onBadge,
            style = PondTheme.type.captionSmall,
        )
    }
}

/** An 8 dot in Primary for "something new" where a count would be too much. */
@Composable
fun PondDot(testTag: String, modifier: Modifier = Modifier) {
    Box(
        modifier
            .size(8.dp)
            .background(PondTheme.colors.badge, PondTheme.shapes.circle)
            .testTag(testTag),
    )
}
