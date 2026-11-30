package io.github.e2e_next.pond.ui.me

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.ui.components.EmptyState
import io.github.e2e_next.pond.ui.components.PondBottomSheet
import io.github.e2e_next.pond.ui.components.PondIconButton
import io.github.e2e_next.pond.ui.components.PondMenuRow
import io.github.e2e_next.pond.ui.components.PondTopBar
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.theme.PondTheme
import kotlinx.coroutines.launch

/**
 * The Me tab. For now its top bar, a note that the profile is on its way, and the kit's menu (its
 * Profile More sheet) behind the menu button, with Sign out.
 */
@Composable
fun MeScreen(nav: NavController) {
    val store = appContainer().store
    val scope = rememberCoroutineScope()
    var menu by rememberSaveable { mutableStateOf(false) }
    Column(Modifier.fillMaxSize().background(PondTheme.colors.background).screenRoot()) {
        PondTopBar(title = stringResource(R.string.me_title), titleTestTag = "me_title") {
            PondIconButton(
                icon = painterResource(R.drawable.ic_menu),
                contentDescription = stringResource(R.string.me_menu),
                onClick = { menu = true },
                testTag = "me_menu",
            )
        }
        EmptyState(
            icon = painterResource(R.drawable.ic_user),
            title = stringResource(R.string.common_coming_soon),
            message = stringResource(R.string.me_placeholder),
            testTag = "me_placeholder",
            modifier = Modifier.weight(1f),
        )
    }
    if (menu) {
        PondBottomSheet(onDismissRequest = { menu = false }, testTag = "me_menu_sheet", contentTop = 32.dp) {
            PondMenuRow(
                icon = painterResource(R.drawable.ic_logout),
                text = stringResource(R.string.me_sign_out),
                onClick = {
                    menu = false
                    // The session going takes the App back to sign in (ui/PondNavHost.kt).
                    scope.launch { store.clear() }
                },
                testTag = "me_sign_out",
                destructive = true,
                divider = false,
            )
        }
    }
}
