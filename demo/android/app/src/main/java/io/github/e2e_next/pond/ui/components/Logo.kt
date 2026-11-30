package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme

/** The ripple logo and the name, where the kit puts its own: on the onboarding and sign-in pages. */
@Composable
fun PondWordmark(
    testTag: String,
    modifier: Modifier = Modifier,
    logoSize: Dp = 32.dp,
    style: TextStyle = PondTheme.type.heading2,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(PondSpacing.s),
        modifier = modifier.testTag(testTag),
    ) {
        Image(painterResource(R.drawable.ic_pond_logo), contentDescription = null, modifier = Modifier.size(logoSize))
        Text(stringResource(R.string.app_name), style = style, color = PondTheme.colors.textPrimary)
    }
}
