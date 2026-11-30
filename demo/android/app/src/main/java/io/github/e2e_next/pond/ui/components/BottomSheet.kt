package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.material3.BottomSheetDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SheetState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * Material 3's modal bottom sheet in Pond's colours, radius 24 on top, with the drag handle.
 * It is a window of its own: its root sets [screenRoot] unless [exposeTestTags] is false, which only a
 * sheet listed in demo/TRAITS.md does on purpose (the testTags are then invisible to UiAutomator).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PondBottomSheet(
    onDismissRequest: () -> Unit,
    testTag: String,
    modifier: Modifier = Modifier,
    sheetState: SheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    exposeTestTags: Boolean = true,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = PondTheme.colors
    ModalBottomSheet(
        onDismissRequest = onDismissRequest,
        sheetState = sheetState,
        shape = PondTheme.shapes.sheet,
        containerColor = colors.surface,
        contentColor = colors.textPrimary,
        scrimColor = colors.scrim,
        dragHandle = { BottomSheetDefaults.DragHandle(color = colors.border) },
        modifier = modifier.then(if (exposeTestTags) Modifier.screenRoot() else Modifier).testTag(testTag),
        content = content,
    )
}
