package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.ui.theme.PondShadows
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme
import io.github.e2e_next.pond.ui.theme.pondShadow
import kotlinx.coroutines.launch

/**
 * The kit's bottom sheet (Comments, Share, Profile More): a white card floating 8 from the sides and
 * just above Android's navigation bar, every corner at 32, its 56 by 5 Greyscale/100 handle 16 from
 * the top, the content 24 from the sides and [contentBottom] from the bottom, over the Greyscale/900 30 % scrim.
 * [title] is the kit's Heading 4 at the top (Share). Material 3's modal sheet does the dragging.
 * It is a window of its own: its root sets [screenRoot] unless [exposeTestTags] is false, which only a
 * sheet listed in demo/TRAITS.md does on purpose (the testTags are then invisible to UiAutomator).
 *
 * Material's sheet is only the transparent frame that moves: [modifier], the id, the shadow and the
 * white card are inside it, so the node with [testTag] is where the card is drawn (Material lays its
 * own modifier out before it moves the sheet up, which would put the root at the window's top) and
 * the shadow moves with the card rather than staying at the top of the scrim.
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
    val scope = rememberCoroutineScope()
    ModalBottomSheet(
        onDismissRequest = onDismissRequest,
        sheetState = sheetState,
        shape = RectangleShape,
        containerColor = Color.Transparent,
        contentColor = colors.textPrimary,
        scrimColor = colors.scrim,
        tonalElevation = 0.dp,
        dragHandle = null,
        contentWindowInsets = { WindowInsets(0) },
        modifier = Modifier.windowInsetsPadding(WindowInsets.navigationBars),
    ) {
        // Room above the card for its upward shadow, which the sheet's frame would clip; a tap there
        // is a tap on the scrim. A gesture, not clickable(): the scrim ("Close sheet") is already the
        // control that closes the sheet, so this strip adds no unnamed clickable to the tree.
        Spacer(
            Modifier
                .fillMaxWidth()
                .height(SHADOW_ROOM)
                .pointerInput(Unit) {
                    detectTapGestures {
                        scope.launch { sheetState.hide() }.invokeOnCompletion { if (!sheetState.isVisible) onDismissRequest() }
                    }
                },
        )
        // However much it holds, the card stops 24 under the status bar, as the kit's Comments - Full does.
        val statusBar = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
        val maxHeight = LocalWindowInfo.current.containerSize.height.let { with(LocalDensity.current) { it.toDp() } } -
            statusBar - 24.dp - SHEET_HANDLE - 8.dp -
            WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
        Column(
            modifier
                .padding(start = 8.dp, end = 8.dp, bottom = 8.dp)
                .fillMaxWidth()
                .pondShadow(PondShadows.sheet, PondTheme.shapes.sheet)
                .clip(PondTheme.shapes.sheet)
                .background(colors.surface)
                .then(if (exposeTestTags) Modifier.screenRoot() else Modifier)
                .testTag(testTag),
        ) {
            Box(Modifier.fillMaxWidth().padding(top = 16.dp), contentAlignment = Alignment.Center) {
                Box(Modifier.size(width = 56.dp, height = 5.dp).background(colors.border, PondTheme.shapes.circle))
            }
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
}

/** From the sheet's top edge to the bottom of its handle: 16, and the handle's 5. */
private val SHEET_HANDLE = 21.dp

/** Above the card, for its shadow (32 blurred, 4 spread, 4 up) to fade out before the frame's edge. */
private val SHADOW_ROOM = 32.dp
