package io.github.e2e_next.pond.ui.messages

import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.statusBars
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavController
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.ui.chat.ChatRoute
import io.github.e2e_next.pond.ui.components.PondDialog

/**
 * The Messages tab, the kit's Chat, drawn in Android Views by [MessagesPage]. The list is read again
 * each time the page shows and whenever Pond comes back to the front; a chat opens above the tabs.
 */
@Composable
fun MessagesScreen(nav: NavController) {
    val container = appContainer()
    val vm = viewModel { MessagesViewModel(container.api) }
    val state by vm.state.collectAsStateWithLifecycle()
    var help by rememberSaveable { mutableStateOf(false) }
    val context = LocalContext.current
    val page = remember {
        MessagesPage(
            context,
            onHelp = { help = true },
            onTab = vm::select,
            onSearch = vm::search,
            onOpen = { c, reply -> nav.navigate(ChatRoute(c.id, c.peer.name, c.peer.handle, c.peer.avatar, reply)) },
            onRetry = vm::refresh,
        )
    }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        vm.refresh()
        page.refreshTimes()
    }
    OnClockChange { page.refreshTimes() }
    val top = WindowInsets.statusBars.getTop(LocalDensity.current)
    AndroidView(
        factory = { page.root },
        update = {
            page.setTopInset(top)
            page.render(state)
        },
        modifier = Modifier.fillMaxSize(),
    )
    if (help) {
        PondDialog(
            title = stringResource(R.string.messages_help_title),
            text = stringResource(R.string.messages_help_text),
            confirmText = stringResource(R.string.messages_help_ok),
            onConfirm = { help = false },
            onDismissRequest = { help = false },
            testTag = "messages_help_dialog",
            confirmTestTag = "messages_help_ok",
        )
    }
}
