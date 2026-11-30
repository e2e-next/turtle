package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.ui.theme.PondShadows
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme
import io.github.e2e_next.pond.ui.theme.pondShadow

/**
 * The kit's bottom sheet (Comments, Share, Profile More): a white card floating 8 from the sides and
 * just above Android's navigation bar, every corner at 32, its 56 by 5 Greyscale/100 handle 16 from
 * the top, the content 24 from the sides and [contentBottom] from the bottom, over the Greyscale/900 30 % scrim.
 * [title] is the kit's Heading 4 at the top (Share). Material 3's modal sheet does the dragging.
 * It is a window of its own: its root sets [screenRoot] unless [exposeTestTags] is false, which only a
 * sheet listed in demo/TRAITS.md does on purpose (the testTags are then invisible to UiAutomator).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PondBottomSheet(
    onDismissRequest: () -> Unit,
    testTag: String,
    modifier: Modifier = Modifier,
    title: String? = null,
    titleTestTag: String? = null,
    /** From the handle to the content: 16 in the kit's Share, 24 in Comments, 32 in Profile More. */
    contentTop: Dp = 16.dp,
    /** From the content to the sheet's bottom edge: 24, or 32 in Profile More. */
    contentBottom: Dp = PondSpacing.xl,
    exposeTestTags: Boolean = true,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = PondTheme.colors
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ModalBottomSheet(
        onDismissRequest = onDismissRequest,
        sheetState = sheetState,
        shape = PondTheme.shapes.sheet,
        containerColor = colors.surface,
        contentColor = colors.textPrimary,
        scrimColor = colors.scrim,
        tonalElevation = 0.dp,
        dragHandle = {
            Box(Modifier.fillMaxWidth().padding(top = 16.dp), contentAlignment = Alignment.Center) {
                Box(Modifier.size(width = 56.dp, height = 5.dp).background(colors.border, PondTheme.shapes.circle))
            }
        },
        contentWindowInsets = { WindowInsets(0) },
        modifier = modifier
            .windowInsetsPadding(WindowInsets.navigationBars)
            .padding(start = 8.dp, end = 8.dp, bottom = 8.dp)
            .pondShadow(PondShadows.sheet, PondTheme.shapes.sheet)
            .then(if (exposeTestTags) Modifier.screenRoot() else Modifier)
            .testTag(testTag),
    ) {
        // However much it holds, the sheet stops 24 under the status bar, as the kit's Comments - Full does.
        val statusBar = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
        val maxHeight = LocalWindowInfo.current.containerSize.height.let { with(LocalDensity.current) { it.toDp() } } -
            statusBar - 24.dp - SHEET_HANDLE - 8.dp -
            WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
        Column(
            Modifier
                .heightIn(max = maxHeight)
                .padding(start = PondSpacing.xl, end = PondSpacing.xl, top = contentTop, bottom = contentBottom),
        ) {
            if (title != null) {
                Text(
                    title,
                    style = PondTheme.type.heading4,
                    color = colors.textPrimary,
                    modifier = Modifier.padding(bottom = 16.dp).tagIf(titleTestTag),
                )
            }
            content()
        }
    }
}

/** From the sheet's top edge to the bottom of its handle: 16, and the handle's 5. */
private val SHEET_HANDLE = 21.dp
