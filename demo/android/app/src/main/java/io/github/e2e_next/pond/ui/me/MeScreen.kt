package io.github.e2e_next.pond.ui.me

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.navigation.NavController
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.ui.components.PondLargeTopBar
import io.github.e2e_next.pond.ui.components.screenRoot

/** The Me tab. For now only its title; the page itself comes later. */
@Composable
fun MeScreen(nav: NavController) {
    Column(Modifier.fillMaxSize().screenRoot()) {
        PondLargeTopBar(title = stringResource(R.string.me_title), titleTestTag = "me_title")
    }
}
