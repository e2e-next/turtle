package io.github.e2e_next.pond.ui.splash

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.ui.components.PondSplashMark
import io.github.e2e_next.pond.ui.components.Sparkle
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * While the App finds out where to start: the logo over Pond's name, a little above the middle, with
 * the kit's five sparkles round it. Follows the kit's Splash Screen (33543:7074).
 */
@Composable
fun SplashScreen() {
    val colors = PondTheme.colors
    Box(Modifier.fillMaxSize().background(colors.background).screenRoot()) {
        // The kit's App Logo frame, 183 by 127 with its top at 311 of 812; the sparkles are placed on it.
        Box(Modifier.align(BiasAlignment(0f, -0.092f)).size(width = 183.dp, height = 127.dp)) {
            PondSplashMark(testTag = "splash_logo", modifier = Modifier.align(Alignment.Center))
            Sparkle(colors.primary, 14.dp, Modifier.offset(x = 19.dp, y = (-28).dp), rotation = -20f)
            Sparkle(colors.primary, 9.dp, Modifier.offset(x = 157.dp, y = 48.dp), rotation = 15f)
            Sparkle(colors.warning, 8.dp, Modifier.offset(x = (-16).dp, y = 53.dp))
            Sparkle(colors.ornament, 15.dp, Modifier.offset(x = 166.dp, y = 146.dp), rotation = 20f)
            Sparkle(colors.warning, 21.dp, Modifier.offset(x = 121.dp, y = (-63).dp), rotation = -25f)
        }
    }
}
