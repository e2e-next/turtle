package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.WindowInsets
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
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.shadow.DropShadowPainter
import androidx.compose.ui.graphics.shadow.Shadow
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.ui.theme.PondShadows
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * The kit's bottom sheet (Comments, Share, Profile More): a white card floating 8 from the sides and
 * just above Android's navigation bar, every corner at 32, its 56 by 5 Greyscale/100 handle 16 from
 * the top, the content 24 from the sides and [contentBottom] from the bottom, over the Greyscale/900 30 % scrim.
 * [title] is the kit's Heading 4 at the top (Share). Material 3's modal sheet does the dragging.
 * It is a window of its own: its content (everything in it) sets [screenRoot] unless [exposeTestTags]
 * is false, which only a sheet listed in demo/TRAITS.md does on purpose (the testTags are then
 * invisible to UiAutomator).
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
    val shape = PondTheme.shapes.sheet
    val shadow = remember(shape) {
        PondShadows.sheet.let { DropShadowPainter(shape, Shadow(radius = it.blur, color = it.color, spread = it.spread, offset = it.offset)) }
    }
    ModalBottomSheet(
        onDismissRequest = onDismissRequest,
        sheetState = sheetState,
        shape = PondTheme.shapes.sheet,
        containerColor = colors.surface,
        contentColor = colors.textPrimary,
        scrimColor = colors.scrim,
        tonalElevation = 0.dp,
        // Material's drag-handle slot is a clickable that dismisses the sheet and has no name: the handle is drawn below instead.
        dragHandle = null,
        contentWindowInsets = { WindowInsets(0) },
        modifier = modifier
            .windowInsetsPadding(WindowInsets.navigationBars)
            .padding(start = 8.dp, end = 8.dp, bottom = 8.dp)
            // The shadow is drawn where the sheet is: Material moves the sheet by its offset inside
            // this modifier, so a shadow set here would stay at the top of the screen, under the scrim.
            .drawBehind {
                val offset = runCatching { sheetState.requireOffset() }.getOrNull() ?: return@drawBehind
                translate(top = offset) { with(shadow) { draw(size) } }
            },
    ) {
        // The ids go on the content, not on the sheet's own node: a semantics modifier there joins
        // Material's "Bottom Sheet" pane, which is then measured outside the sheet's offset and
        // reports its place at the top of the screen.
        Column(Modifier.then(if (exposeTestTags) Modifier.screenRoot() else Modifier).testTag(testTag)) {
            Box(Modifier.fillMaxWidth().padding(top = 16.dp), contentAlignment = Alignment.Center) {
                Box(Modifier.size(width = 56.dp, height = 5.dp).background(colors.border, PondTheme.shapes.circle))
            }
            Column(Modifier.padding(start = PondSpacing.xl, end = PondSpacing.xl, top = contentTop, bottom = contentBottom)) {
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
}
