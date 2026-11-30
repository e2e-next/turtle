package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * A row as the kit's chat list draws one: radius 12, 12 inside, [leading] (a 40 avatar) then 12,
 * the title in Body/medium/semibold over the subtitle in Body/small/regular and Greyscale/500; on the
 * right [meta] (a badge) over [value] (a time) in Body/small/regular. At least 62 high. Rows sit 12
 * apart in a list with the page's 24 margin; the row's own 12 lines its avatar up at 36.
 * The row and its parts take their ids from the page: `chat_row`, `chat_row_title`, `chat_row_time`.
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
    meta: (@Composable () -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
    onClick: (() -> Unit)? = null,
) {
    val colors = PondTheme.colors
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = modifier
            .fillMaxWidth()
            .defaultMinSize(minHeight = 62.dp)
            .clip(PondTheme.shapes.control)
            .background(colors.surface)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(12.dp)
            .testTag(testTag),
    ) {
        if (leading != null) {
            leading()
            Spacer(Modifier.width(12.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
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
        if (meta != null || value != null) {
            Spacer(Modifier.width(8.dp))
            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                meta?.invoke()
                if (value != null) {
                    Text(
                        value,
                        style = PondTheme.type.bodySmall,
                        color = colors.textSecondary,
                        maxLines = 1,
                        modifier = Modifier.tagIf(valueTestTag),
                    )
                }
            }
        }
        if (trailing != null) {
            Spacer(Modifier.width(8.dp))
            trailing()
        }
    }
}

/**
 * A menu row as the kit's Profile More sheet has it: a 20 icon, 16, the text in Body/Large, and a
 * Greyscale/100 line 16 under it from the text's start unless [divider] is false (the last row).
 * Rows go 16 apart.
 * [destructive] draws it in coral (Log out).
 */
@Composable
fun PondMenuRow(
    icon: Painter,
    text: String,
    onClick: () -> Unit,
    testTag: String,
    modifier: Modifier = Modifier,
    destructive: Boolean = false,
    divider: Boolean = true,
) {
    val colors = PondTheme.colors
    val tint = if (destructive) colors.error else colors.icon
    Column(
        modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .testTag(testTag),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.height(24.dp)) {
            Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(16.dp))
            Text(text, style = PondTheme.type.textLarge, color = if (destructive) colors.error else colors.textPrimary)
        }
        if (divider) {
            // The kit's row is 40 high with its line on the bottom edge, so rows 16 apart are 56 apart.
            Spacer(Modifier.height(15.dp))
            Box(Modifier.padding(start = 36.dp).fillMaxWidth().height(1.dp).background(colors.divider))
        }
    }
}
