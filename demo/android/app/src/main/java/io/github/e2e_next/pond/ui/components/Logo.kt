package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.ui.theme.PondTheme

/** Pond's ripple logo. [contentDescription] is what TalkBack and turtle read; null leaves it to the text beside it. */
@Composable
fun PondLogo(size: Dp, modifier: Modifier = Modifier, contentDescription: String? = null) {
    Image(
        painterResource(R.drawable.ic_pond_logo),
        contentDescription = contentDescription,
        modifier = modifier.size(size),
    )
}

/**
 * The logo and the name side by side, where the kit sets its own: 24 and Tinos 18 on onboarding
 * ([PondTheme.type].wordmarkSmall), 32 and Heading 2 on sign in. 8 between them.
 */
@Composable
fun PondWordmark(
    testTag: String,
    modifier: Modifier = Modifier,
    logoSize: Dp = 24.dp,
    style: TextStyle = PondTheme.type.wordmarkSmall,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = modifier.testTag(testTag),
    ) {
        PondLogo(logoSize)
        Text(stringResource(R.string.app_name), style = style, color = PondTheme.colors.textPrimary)
    }
}

/** The splash's mark: the logo over the name in Tinos 36, 12 between, as the kit's App Logo. */
@Composable
fun PondSplashMark(testTag: String, modifier: Modifier = Modifier) {
    val name = stringResource(R.string.app_name)
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
        modifier = modifier.testTag(testTag).semantics(mergeDescendants = true) { contentDescription = name },
    ) {
        PondLogo(74.dp)
        Text(name, style = PondTheme.type.wordmarkLarge, color = PondTheme.colors.textPrimary)
    }
}

/** One of the outlined four-pointed sparkles the kit scatters round its logo and pictures. */
@Composable
fun Sparkle(color: Color, size: Dp, modifier: Modifier = Modifier, rotation: Float = -15f) {
    Icon(
        painterResource(R.drawable.ic_sparkle),
        contentDescription = null,
        tint = color,
        modifier = modifier.size(size).rotate(rotation),
    )
}
