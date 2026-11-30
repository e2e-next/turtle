package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * A page's top bar under Android's status bar, as the kit's Message page has it: 64 high, back on
 * the left when [onBack] is set, the title in Heading 4 in the middle, [actions] on the right. The
 * buttons are the kit's 40 squares, 16 from the edges.
 */
@Composable
fun PondTopBar(
    title: String?,
    modifier: Modifier = Modifier,
    titleTestTag: String? = null,
    onBack: (() -> Unit)? = null,
    backTestTag: String? = null,
    containerColor: Color = Color.Transparent,
    actions: @Composable RowScope.() -> Unit = {},
) {
    BarBox(modifier, containerColor) {
        if (onBack != null) {
            PondIconButton(
                icon = painterResource(R.drawable.ic_arrow_left),
                contentDescription = stringResource(R.string.common_back),
                onClick = onBack,
                testTag = requireNotNull(backTestTag) { "a back button needs its testTag" },
                modifier = Modifier.align(Alignment.CenterStart).padding(start = 16.dp),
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
                    .semantics { heading() }
                    .tagIf(titleTestTag),
            )
        }
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.align(Alignment.CenterEnd).padding(end = 16.dp),
            content = actions,
        )
    }
}

/**
 * The kit's Timeline and Profile bar: Pond's logo in the middle, [start] and [end] (a
 * [PondIconButton] each) at the sides. [logoLabel] is the logo's label, the page's name for TalkBack
 * and turtle, with [logoTestTag].
 */
@Composable
fun PondLogoTopBar(
    logoLabel: String,
    logoTestTag: String,
    modifier: Modifier = Modifier,
    containerColor: Color = Color.Transparent,
    start: @Composable () -> Unit = {},
    end: @Composable () -> Unit = {},
) {
    BarBox(modifier, containerColor) {
        Box(Modifier.align(Alignment.CenterStart).padding(start = 16.dp)) { start() }
        PondLogo(
            size = 24.dp,
            contentDescription = logoLabel,
            modifier = Modifier.align(Alignment.Center).semantics { heading() }.testTag(logoTestTag),
        )
        Box(Modifier.align(Alignment.CenterEnd).padding(end = 16.dp)) { end() }
    }
}

@Composable
private fun BarBox(modifier: Modifier, containerColor: Color, content: @Composable androidx.compose.foundation.layout.BoxScope.() -> Unit) {
    Box(
        modifier
            .fillMaxWidth()
            .background(containerColor)
            .statusBarsPadding()
            .height(PondSpacing.topBarHeight),
        content = content,
    )
}
