package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * A round avatar from an API image path, Greyscale/100 until it loads or when there is none, as the
 * kit leaves an empty one. [ring] draws the kit's 1.5 ring outside it (Primary/400 on the selected
 * tab, Primary/Shades on a story); the avatar keeps [size] and the ring adds to it.
 */
@Composable
fun PondAvatar(
    imagePath: String?,
    modifier: Modifier = Modifier,
    size: Dp = 40.dp,
    ring: Color? = null,
    ringWidth: Dp = 1.5.dp,
    testTag: String? = null,
    contentDescription: String? = null,
) {
    val api = appContainer().api
    val shape = PondTheme.shapes.circle
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .tagIf(testTag)
            .then(if (ring != null) Modifier.border(ringWidth, ring, shape).padding(ringWidth) else Modifier),
    ) {
        Box(Modifier.size(size).clip(shape).background(PondTheme.colors.border)) {
            if (imagePath != null) {
                AsyncImage(
                    model = api.imageUrl(imagePath),
                    contentDescription = contentDescription,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.size(size),
                )
            }
        }
    }
}
