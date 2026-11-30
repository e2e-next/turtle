package io.github.e2e_next.pond.ui.me

import androidx.compose.runtime.Composable
import androidx.navigation.NavController
import io.github.e2e_next.pond.ui.profile.ProfileScreen

/** The Me tab: the signed-in user's own page, the kit's Profile - Account Owner (ui/profile/). */
@Composable
fun MeScreen(nav: NavController) = ProfileScreen(nav, userId = null)
