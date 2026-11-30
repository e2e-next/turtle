package io.github.e2e_next.pond.ui.chat

import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.statusBars
import android.app.Activity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavController
import androidx.navigation.toRoute
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.ui.components.PondDialog
import io.github.e2e_next.pond.ui.messages.OnClockChange
import kotlinx.serialization.Serializable
import kotlin.math.max

/**
 * A chat above the tabs. The list passes the person it is with, so the header draws at once; [reply]
 * opens it with the keyboard up, from a row's Reply.
 */
@Serializable
data class ChatRoute(
    val id: String,
    val peerName: String,
    val peerHandle: String,
    val peerAvatar: String,
    val reply: Boolean = false,
)

private enum class ChatDialog { Search, Call, Info }

/**
 * A chat, the kit's Chat - Detail, drawn in Android Views by [ChatPage]. While it is open and in front
 * it asks for new messages every 2 s; the times follow the device's clock setting and time zone.
 */
@Composable
fun ChatScreen(nav: NavController, entry: NavBackStackEntry) {
    val route = entry.toRoute<ChatRoute>()
    val container = appContainer()
    val vm = viewModel { ChatViewModel(container.api, container.store, route.id) }
    val state by vm.state.collectAsStateWithLifecycle()
    var dialog by rememberSaveable { mutableStateOf<ChatDialog?>(null) }
    var focused by rememberSaveable { mutableStateOf(false) }
    val context = LocalContext.current
    val page = remember {
        ChatPage(
            context,
            route,
            onBack = { nav.popBackStack() },
            onSearch = { dialog = ChatDialog.Search },
            onCall = { dialog = ChatDialog.Call },
            onInfo = { dialog = ChatDialog.Info },
            onSend = vm::send,
            onUnsentShown = vm::unsentShown,
        )
    }
    // White status bar icons on the Primary header, as the kit draws them; dark again on leaving.
    val view = LocalView.current
    DisposableEffect(view) {
        val window = (view.context as Activity).window
        val controller = WindowCompat.getInsetsController(window, view)
        val before = controller.isAppearanceLightStatusBars
        controller.isAppearanceLightStatusBars = false
        onDispose { controller.isAppearanceLightStatusBars = before }
    }
    LifecycleResumeEffect(vm) {
        vm.startPolling()
        page.refreshTimes()
        onPauseOrDispose { vm.stopPolling() }
    }
    OnClockChange { page.refreshTimes() }
    LaunchedEffect(Unit) {
        if (route.reply && !focused) {
            focused = true
            page.focusInput()
        }
    }
    val density = LocalDensity.current
    val top = WindowInsets.statusBars.getTop(density)
    val bottom = max(WindowInsets.navigationBars.getBottom(density), WindowInsets.ime.getBottom(density))
    AndroidView(
        factory = { page.root },
        update = {
            page.setInsets(top, bottom)
            page.render(state)
        },
        modifier = Modifier.fillMaxSize(),
    )
    when (dialog) {
        ChatDialog.Info -> PondDialog(
            title = route.peerName,
            text = stringResource(R.string.chat_info_text, route.peerHandle),
            confirmText = stringResource(R.string.common_ok),
            onConfirm = { dialog = null },
            onDismissRequest = { dialog = null },
            testTag = "chat_dialog",
            confirmTestTag = "chat_dialog_ok",
        )
        ChatDialog.Search, ChatDialog.Call -> PondDialog(
            title = stringResource(R.string.common_coming_soon),
            text = stringResource(if (dialog == ChatDialog.Call) R.string.chat_call_text else R.string.chat_search_text),
            confirmText = stringResource(R.string.common_ok),
            onConfirm = { dialog = null },
            onDismissRequest = { dialog = null },
            testTag = "chat_dialog",
            confirmTestTag = "chat_dialog_ok",
        )
        null -> Unit
    }
}
