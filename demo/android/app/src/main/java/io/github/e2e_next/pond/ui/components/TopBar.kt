package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * A page's top bar under the status bar: back on the left when [onBack] is set, the title centred,
 * [actions] on the right. 56 high; the kit's back arrow sits on the 24 dp gutter.
 */
@Composable
fun PondTopBar(
    title: String?,
    modifier: Modifier = Modifier,
    titleTestTag: String? = null,
    onBack: (() -> Unit)? = null,
    backTestTag: String? = null,
    actions: @Composable RowScope.() -> Unit = {},
) {
    Box(
        modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .height(PondSpacing.topBarHeight),
    ) {
        if (onBack != null) {
            PondIconButton(
                icon = painterResource(R.drawable.ic_arrow_back),
                contentDescription = stringResource(R.string.common_back),
                onClick = onBack,
                testTag = requireNotNull(backTestTag) { "a back button needs its testTag" },
                modifier = Modifier.align(Alignment.CenterStart).padding(start = 12.dp),
            )
        }
        if (title != null) {
            Text(
                title,
                style = PondTheme.type.heading4,
                color = PondTheme.colors.textPrimary,
                textAlign = TextAlign.Center,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier
                    .align(Alignment.Center)
                    .padding(horizontal = 64.dp)
                    .then(if (titleTestTag != null) Modifier.testTag(titleTestTag) else Modifier),
            )
        }
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.align(Alignment.CenterEnd).padding(end = 12.dp),
            content = actions,
        )
    }
}

/** A tab's own header, as the kit's Timeline has it: a large title on the left, actions on the right. */
@Composable
fun PondLargeTopBar(
    title: String,
    titleTestTag: String,
    modifier: Modifier = Modifier,
    actions: @Composable RowScope.() -> Unit = {},
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .height(PondSpacing.topBarHeight)
            .padding(start = PondSpacing.gutter, end = 12.dp),
    ) {
        Text(
            title,
            style = PondTheme.type.heading2,
            color = PondTheme.colors.textPrimary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f).testTag(titleTestTag),
        )
        actions()
    }
}
