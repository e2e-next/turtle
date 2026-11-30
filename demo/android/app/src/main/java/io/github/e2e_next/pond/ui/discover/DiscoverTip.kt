package io.github.e2e_next.pond.ui.discover

import android.content.Context
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupPositionProvider
import androidx.compose.ui.window.PopupProperties
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.preferencesDataStore
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.theme.PondTheme
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

/** Discover's own flags, apart from the session's: only whether its tip has been tapped away. */
private val Context.discoverStore: DataStore<Preferences> by preferencesDataStore(name = "discover")
private val TIP_SEEN = booleanPreferencesKey("tip_seen")

/**
 * The tip the first time the deck shows, until a tap puts it away for good (DataStore). It is
 * placed over the deck it is called in; nothing shows while the flag is still being read.
 */
@Composable
internal fun FirstTimeTip() {
    val context = LocalContext.current
    val store = context.discoverStore
    val seen by remember(store) { store.data.map { it[TIP_SEEN] ?: false } }.collectAsStateWithLifecycle(initialValue = null)
    var closed by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    if (seen == false && !closed) {
        DiscoverTip(onDismiss = {
            closed = true
            scope.launch { store.edit { it[TIP_SEEN] = true } }
        })
    }
}

/**
 * A bubble of the kit's parts, which has none of its own: Greyscale/900 with radius 12, the text in
 * Body/Medium 13/20 white, 12 by 16 inside, its pointer under it aimed at the card's middle, 40
 * above it. A Popup that takes the focus, a window of its own, so while it is up the tree has the
 * bubble and nothing of the page behind; a tap on it or anywhere else puts it away.
 */
@Composable
private fun DiscoverTip(onDismiss: () -> Unit) {
    val density = LocalDensity.current
    val position = remember(density) {
        object : PopupPositionProvider {
            override fun calculatePosition(anchorBounds: IntRect, windowSize: IntSize, layoutDirection: LayoutDirection, popupContentSize: IntSize): IntOffset =
                IntOffset(
                    anchorBounds.center.x - popupContentSize.width / 2,
                    anchorBounds.center.y - popupContentSize.height - with(density) { 40.dp.roundToPx() },
                )
        }
    }
    val colors = PondTheme.colors
    Popup(
        popupPositionProvider = position,
        onDismissRequest = onDismiss,
        properties = PopupProperties(focusable = true),
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier
                .screenRoot()
                .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onDismiss)
                .testTag("discover_tip"),
        ) {
            Text(
                stringResource(R.string.discover_tip),
                style = PondTheme.type.textMedium,
                color = colors.onPrimary,
                modifier = Modifier
                    .widthIn(max = 264.dp)
                    .background(colors.textPrimary, PondTheme.shapes.control)
                    .padding(horizontal = 16.dp, vertical = 12.dp)
                    .testTag("discover_tip_text"),
            )
            Canvas(Modifier.size(width = 16.dp, height = 8.dp)) {
                val pointer = Path().apply {
                    moveTo(0f, 0f)
                    lineTo(size.width, 0f)
                    lineTo(size.width / 2, size.height)
                    close()
                }
                drawPath(pointer, colors.textPrimary)
            }
        }
    }
}
