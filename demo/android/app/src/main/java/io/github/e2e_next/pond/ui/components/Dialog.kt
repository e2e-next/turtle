package io.github.e2e_next.pond.ui.components

import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * Material 3's alert dialog in Pond's colours and radius. It is a window of its own, so its root sets
 * [screenRoot] again. [destructive] colours the confirm button coral (delete, remove).
 */
@Composable
fun PondDialog(
    title: String,
    confirmText: String,
    onConfirm: () -> Unit,
    onDismissRequest: () -> Unit,
    testTag: String,
    confirmTestTag: String,
    modifier: Modifier = Modifier,
    text: String? = null,
    titleTestTag: String? = null,
    textTestTag: String? = null,
    dismissText: String? = null,
    dismissTestTag: String? = null,
    destructive: Boolean = false,
) {
    val colors = PondTheme.colors
    AlertDialog(
        onDismissRequest = onDismissRequest,
        shape = PondTheme.shapes.dialog,
        containerColor = colors.surface,
        titleContentColor = colors.textPrimary,
        textContentColor = colors.textSecondary,
        title = { Text(title, style = PondTheme.type.heading4, modifier = Modifier.tagIf(titleTestTag)) },
        text = text?.let { { Text(it, style = PondTheme.type.bodyMedium, modifier = Modifier.tagIf(textTestTag)) } },
        confirmButton = {
            TextButton(
                onClick = onConfirm,
                colors = ButtonDefaults.textButtonColors(contentColor = if (destructive) colors.error else colors.primaryText),
                modifier = Modifier.testTag(confirmTestTag),
            ) { Text(confirmText, style = PondTheme.type.bodyMediumBold) }
        },
        dismissButton = dismissText?.let {
            {
                TextButton(
                    onClick = onDismissRequest,
                    colors = ButtonDefaults.textButtonColors(contentColor = colors.textSecondary),
                    modifier = Modifier.tagIf(dismissTestTag),
                ) { Text(it, style = PondTheme.type.bodyMediumBold) }
            }
        },
        modifier = modifier.screenRoot().testTag(testTag),
    )
}
