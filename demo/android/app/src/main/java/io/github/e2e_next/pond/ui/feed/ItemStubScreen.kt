package io.github.e2e_next.pond.ui.feed

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Modifier
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.data.Item
import io.github.e2e_next.pond.ui.components.PondTopBar
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.theme.PondTheme
import java.io.IOException

/**
 * Where a post's item leads until the item page itself is merged in: the kit's top bar with back
 * and the item's title. The item page replaces it under the same route.
 */
@Composable
fun ItemStubScreen(itemId: String, onBack: () -> Unit) {
    val api = appContainer().api
    val item by produceState<Item?>(initialValue = null, itemId) {
        value = try {
            api.item(itemId)
        } catch (_: IOException) {
            null
        }
    }
    Column(Modifier.fillMaxSize().background(PondTheme.colors.background).screenRoot()) {
        PondTopBar(
            title = item?.title,
            titleTestTag = "item_title",
            onBack = onBack,
            backTestTag = "item_back",
        )
    }
}
