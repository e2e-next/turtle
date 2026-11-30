package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.ui.theme.PondTheme

/** The kit's "Or" between two Greyscale/100 lines, 8 apart: Caption/Large on onboarding, Body/medium on sign in. */
@Composable
fun OrDivider(text: String, modifier: Modifier = Modifier, style: TextStyle = PondTheme.type.captionLarge) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = modifier.fillMaxWidth(),
    ) {
        Box(Modifier.weight(1f).height(1.dp).background(PondTheme.colors.divider))
        Text(text, style = style, color = PondTheme.colors.textTertiary)
        Box(Modifier.weight(1f).height(1.dp).background(PondTheme.colors.divider))
    }
}
