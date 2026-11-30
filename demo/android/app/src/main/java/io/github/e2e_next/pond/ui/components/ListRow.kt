package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * A list row: [leading] (an avatar or icon), the title over an optional subtitle, an optional value
 * on the right, then a chevron when the row opens something. At least 56 high, the gutter on both sides.
 * The row and its parts take their ids from the page: `me_row`, `me_row_title`, `me_row_value`.
 */
@Composable
fun PondListRow(
    title: String,
    testTag: String,
    modifier: Modifier = Modifier,
    titleTestTag: String? = null,
    subtitle: String? = null,
    subtitleTestTag: String? = null,
    value: String? = null,
    valueTestTag: String? = null,
    leading: (@Composable () -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
    showChevron: Boolean = false,
    onClick: (() -> Unit)? = null,
) {
    val colors = PondTheme.colors
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = modifier
            .fillMaxWidth()
            .defaultMinSize(minHeight = 56.dp)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = PondSpacing.gutter, vertical = PondSpacing.m)
            .testTag(testTag),
    ) {
        if (leading != null) {
            leading()
            Spacer(Modifier.width(PondSpacing.m))
        }
        Column(Modifier.weight(1f)) {
            Text(
                title,
                style = PondTheme.type.bodyMediumSemibold,
                color = colors.textPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.tagIf(titleTestTag),
            )
            if (subtitle != null) {
                Text(
                    subtitle,
                    style = PondTheme.type.bodySmall,
                    color = colors.textSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.tagIf(subtitleTestTag),
                )
            }
        }
        if (value != null) {
            Spacer(Modifier.width(PondSpacing.s))
            Text(
                value,
                style = PondTheme.type.bodyMedium,
                color = colors.textSecondary,
                maxLines = 1,
                modifier = Modifier.tagIf(valueTestTag),
            )
        }
        if (trailing != null) {
            Spacer(Modifier.width(PondSpacing.s))
            trailing()
        }
        if (showChevron) {
            Icon(
                painterResource(R.drawable.ic_chevron_right),
                contentDescription = null,
                tint = colors.textTertiary,
                modifier = Modifier.padding(start = PondSpacing.xs).size(20.dp),
            )
        }
    }
}

internal fun Modifier.tagIf(tag: String?): Modifier = if (tag != null) testTag(tag) else this
