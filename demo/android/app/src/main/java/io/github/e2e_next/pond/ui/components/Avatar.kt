package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * A round avatar from an API image path. Until the image loads, or when there is none, it shows the
 * name's first letter on the primary container colour.
 */
@Composable
fun PondAvatar(
    imagePath: String?,
    name: String,
    testTag: String,
    modifier: Modifier = Modifier,
    size: Dp = 40.dp,
) {
    val api = appContainer().api
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .size(size)
            .clip(PondTheme.shapes.pill)
            .background(PondTheme.colors.primaryContainer)
            .testTag(testTag),
    ) {
        Text(
            name.take(1).uppercase(),
            style = if (size >= 56.dp) PondTheme.type.heading3 else PondTheme.type.bodyMediumBold,
            color = PondTheme.colors.onPrimaryContainer,
        )
        if (imagePath != null) {
            AsyncImage(
                model = api.imageUrl(imagePath),
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.size(size),
            )
        }
    }
}
