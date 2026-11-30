package io.github.e2e_next.pond.ui.editprofile

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.Dp
import coil3.compose.AsyncImage
import coil3.request.CachePolicy
import coil3.request.ImageRequest
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * The profile's round photo as the kit's Profile and Edit Profile draw it, 78 across: the server's
 * avatar, or the photo kept on this phone, or, removed, the kit's Greyscale/100 circle with its
 * Iconly Profile in Greyscale/400.
 */
@Composable
fun ProfileAvatar(photo: ProfilePhoto, serverPath: String?, size: Dp, modifier: Modifier = Modifier, contentDescription: String? = null) {
    val context = LocalContext.current
    val api = appContainer().api
    val model: Any? = when (photo) {
        ProfilePhoto.Server -> serverPath?.let { api.imageUrl(it) }
        ProfilePhoto.Removed -> null
        // The same file is written again for a new photo: its stamp keeps the old one from showing.
        is ProfilePhoto.Local -> ImageRequest.Builder(context)
            .data(photo.file)
            .memoryCacheKey("${photo.file.path}@${photo.stamp}")
            .diskCachePolicy(CachePolicy.DISABLED)
            .build()
    }
    Box(modifier.size(size).clip(PondTheme.shapes.circle).background(PondTheme.colors.border), contentAlignment = Alignment.Center) {
        if (model != null) {
            AsyncImage(model = model, contentDescription = contentDescription, contentScale = ContentScale.Crop, modifier = Modifier.size(size))
        } else {
            Icon(
                painterResource(R.drawable.ic_user),
                contentDescription = contentDescription,
                tint = PondTheme.colors.textTertiary,
                modifier = Modifier.size(size * 0.4f),
            )
        }
    }
}
