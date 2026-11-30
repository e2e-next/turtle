package io.github.e2e_next.pond.ui.me

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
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
import io.github.e2e_next.pond.ui.SettingsRoute
import io.github.e2e_next.pond.ui.components.EmptyState
import io.github.e2e_next.pond.ui.components.PondBottomSheet
import io.github.e2e_next.pond.ui.components.PondIconButton
import io.github.e2e_next.pond.ui.components.PondMenuRow
import io.github.e2e_next.pond.ui.components.PondLogoTopBar
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.theme.PondTheme
import kotlinx.coroutines.launch

/**
 * The Me tab, on the kit's Profile: its top bar with a new post on the left, the logo in the middle
 * (labelled "Me") and the menu on the right. For now a note that the profile is on its way, and the
 * kit's menu (its Profile More sheet) behind the menu button, with Settings and Sign out.
 */
@Composable
fun MeScreen(nav: NavController) {
    val store = appContainer().store
    val scope = rememberCoroutineScope()
    var menu by rememberSaveable { mutableStateOf(false) }
    Column(Modifier.fillMaxSize().background(PondTheme.colors.background).screenRoot()) {
        PondLogoTopBar(
            logoLabel = stringResource(R.string.me_title),
            logoTestTag = "me_title",
            start = {
                PondIconButton(
                    icon = painterResource(R.drawable.ic_camera),
                    contentDescription = stringResource(R.string.me_new_post),
                    // The composer is a page still to come.
                    onClick = {},
                    testTag = "me_new_post",
                )
            },
            end = {
                PondIconButton(
                    icon = painterResource(R.drawable.ic_menu),
                    contentDescription = stringResource(R.string.me_menu),
                    onClick = { menu = true },
                    testTag = "me_menu",
                )
            },
        )
        EmptyState(
            icon = painterResource(R.drawable.ic_user),
            title = stringResource(R.string.common_coming_soon),
            message = stringResource(R.string.me_placeholder),
            testTag = "me_placeholder",
            modifier = Modifier.weight(1f),
        )
    }
    if (menu) {
        PondBottomSheet(onDismissRequest = { menu = false }, testTag = "me_menu_sheet", contentTop = 32.dp, contentBottom = 32.dp) {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                PondMenuRow(
                    icon = painterResource(R.drawable.ic_setting),
                    text = stringResource(R.string.settings_title),
                    onClick = {
                        menu = false
                        nav.navigate(SettingsRoute)
                    },
                    testTag = "me_settings",
                )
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
}
