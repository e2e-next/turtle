package io.github.e2e_next.pond.ui.profile

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupProperties
import coil3.compose.AsyncImage
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.data.ItemLite
import io.github.e2e_next.pond.data.User
import io.github.e2e_next.pond.data.Work
import io.github.e2e_next.pond.ui.components.PondMenuRow
import io.github.e2e_next.pond.ui.components.SmallButton
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.editprofile.ProfileAvatar
import io.github.e2e_next.pond.ui.editprofile.ProfilePhoto
import io.github.e2e_next.pond.ui.theme.PondShadows
import io.github.e2e_next.pond.ui.theme.PondTheme
import io.github.e2e_next.pond.ui.theme.pondShadow

/**
 * The kit's Profile frame: 16 under the top bar the 78 photo, 16, the name in Body/large/semibold
 * over the handle in Body/small/regular, 4 apart, 16, the counts (Body/large/semibold over
 * Body/small/regular, Greyscale/100 lines 36 high between them, 28 in from a frame 28 in from the
 * page), 16, then the buttons: Edit Profile, or Follow and Message 11 apart.
 */
@Composable
internal fun ProfileHeader(
    user: User,
    photo: ProfilePhoto,
    own: Boolean,
    onEdit: () -> Unit,
    onFollow: () -> Unit,
    onMessage: () -> Unit,
) {
    val colors = PondTheme.colors
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = Modifier.fillMaxWidth().padding(top = 16.dp),
    ) {
        ProfileAvatar(
            photo = photo,
            serverPath = user.avatar,
            size = 78.dp,
            contentDescription = stringResource(R.string.profile_photo),
            modifier = Modifier.testTag("profile_avatar"),
        )
        Spacer(Modifier.height(16.dp))
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                user.name,
                style = PondTheme.type.bodyLargeSemibold,
                color = colors.textPrimary,
                textAlign = TextAlign.Center,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(horizontal = 24.dp).testTag("profile_name"),
            )
            Text(
                stringResource(R.string.profile_handle, user.handle),
                style = PondTheme.type.bodySmall,
                color = colors.textSecondary,
                textAlign = TextAlign.Center,
                modifier = Modifier.testTag("profile_handle"),
            )
        }
        Spacer(Modifier.height(16.dp))
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 28.dp).padding(horizontal = 28.dp, vertical = 8.dp),
        ) {
            Stat(user.followers, stringResource(R.string.profile_followers), "profile_followers")
            StatLine()
            Stat(user.following, stringResource(R.string.profile_following), "profile_following")
            StatLine()
            Stat(user.likes, stringResource(R.string.profile_likes), "profile_likes")
        }
        Spacer(Modifier.height(16.dp))
        if (own) {
            SmallButton(text = stringResource(R.string.profile_edit), onClick = onEdit, testTag = "profile_edit", tonal = true)
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(11.dp), verticalAlignment = Alignment.CenterVertically) {
                if (user.followedByMe) {
                    ProfileButton(stringResource(R.string.profile_following_button), onFollow, "profile_follow", tonal = true, height = 34.dp, sidePadding = 32.dp)
                } else {
                    ProfileButton(stringResource(R.string.profile_follow), onFollow, "profile_follow", tonal = false, height = 34.dp, sidePadding = 40.dp)
                }
                ProfileButton(stringResource(R.string.profile_message), onMessage, "profile_message", tonal = true, height = 36.dp, sidePadding = 32.dp)
            }
        }
    }
}

@Composable
private fun Stat(count: Int, label: String, testTag: String) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Text(count.toString(), style = PondTheme.type.bodyLargeSemibold, color = PondTheme.colors.textPrimary, modifier = Modifier.testTag(testTag))
        Text(label, style = PondTheme.type.bodySmall, color = PondTheme.colors.textSecondary)
    }
}

@Composable
private fun StatLine() {
    Box(Modifier.width(1.dp).height(36.dp).background(PondTheme.colors.divider))
}

/**
 * 7.2's two buttons, radius 8: Follow in Primary with white Body/small/semibold, 34 high and 40 in;
 * Message (and Following, once followed) in Primary/50 with Primary Button/Small, 32 in.
 */
@Composable
private fun ProfileButton(text: String, onClick: () -> Unit, testTag: String, tonal: Boolean, height: Dp, sidePadding: Dp) {
    val colors = PondTheme.colors
    val style: TextStyle = if (tonal) PondTheme.type.buttonSmall else PondTheme.type.bodySmallSemibold
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .height(height)
            .clip(PondTheme.shapes.small)
            .background(if (tonal) colors.primaryContainer else colors.primary)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = sidePadding)
            .testTag(testTag),
    ) {
        Text(text, style = style, color = if (tonal) colors.onPrimaryContainer else colors.onPrimary, maxLines = 1)
    }
}

/**
 * The kit's row of tiles under the buttons (its Live Memories on the Profile), here the person's
 * interests: 100 by 164 with radius 20, 8 apart from the page's 24, each a photo of their works under
 * Greyscale/900 at 40 % with its blur of 2, the interest's emoji and name in white 13/18 semibold in
 * the middle.
 */
@Composable
internal fun InterestTiles(interests: List<String>, covers: List<String>, modifier: Modifier = Modifier) {
    val api = appContainer().api
    LazyRow(
        contentPadding = PaddingValues(horizontal = 24.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = modifier.fillMaxWidth().testTag("profile_interests"),
    ) {
        itemsIndexed(interests, key = { _, topic -> topic }) { index, topic ->
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(width = 100.dp, height = 164.dp)
                    .clip(PondTheme.shapes.card)
                    .background(PondTheme.colors.imagePlaceholder)
                    .testTag("profile_interest"),
            ) {
                val cover = covers.getOrNull(index % covers.size.coerceAtLeast(1))
                if (cover != null) {
                    AsyncImage(
                        model = api.imageUrl(cover),
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize().blur(2.dp),
                    )
                }
                // The kit's Greyscale/900 at 40 % over the photo.
                Box(Modifier.fillMaxSize().background(PondTheme.colors.textPrimary.copy(alpha = 0.40f)))
                Text(
                    interestLabel(topic),
                    style = PondTheme.type.captionLarge,
                    color = PondTheme.colors.onPrimary,
                    textAlign = TextAlign.Center,
                    maxLines = 1,
                    modifier = Modifier.padding(horizontal = 4.dp).testTag("profile_interest_name"),
                )
            }
        }
    }
}

/** An interest's emoji and name, as the kit labels its tiles ("🎭 Friends"); a topic Pond does not know shows its id. */
@Composable
private fun interestLabel(topic: String): String = when (topic) {
    "film" -> stringResource(R.string.profile_interest_film)
    "pottery" -> stringResource(R.string.profile_interest_pottery)
    "succulents" -> stringResource(R.string.profile_interest_succulents)
    "cycling" -> stringResource(R.string.profile_interest_cycling)
    "coffee" -> stringResource(R.string.profile_interest_coffee)
    "knitting" -> stringResource(R.string.profile_interest_knitting)
    else -> topic
}

/**
 * An item of the stall, as a post's item is drawn in the Feed: the chat row's metrics on
 * Greyscale/50, radius 12, 12 inside, its 40 photo with radius 8, the title in Body/medium/semibold
 * over the price in Body/small/regular, and a chevron.
 */
@Composable
internal fun StallRow(item: ItemLite, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val colors = PondTheme.colors
    val resources = LocalContext.current.resources
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = modifier
            .fillMaxWidth()
            .clip(PondTheme.shapes.control)
            .background(colors.surfaceMuted)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(12.dp)
            .testTag("profile_stall_item"),
    ) {
        AsyncImage(
            model = appContainer().api.imageUrl(item.image),
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier.size(40.dp).clip(PondTheme.shapes.small).background(colors.imagePlaceholder),
        )
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                item.title,
                style = PondTheme.type.bodyMediumSemibold,
                color = colors.textPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.testTag("profile_stall_item_title"),
            )
            Text(
                resources.getString(R.string.profile_price, item.price / 100, (item.price % 100).toInt()),
                style = PondTheme.type.bodySmall,
                color = colors.textSecondary,
                modifier = Modifier.testTag("profile_stall_item_price"),
            )
        }
        Spacer(Modifier.width(8.dp))
        Icon(painterResource(R.drawable.ic_chevron_right), contentDescription = null, tint = colors.textSecondary, modifier = Modifier.size(20.dp))
    }
}

/** One stretch of the works grid: the kit's big square beside two small ones, or a row of three. */
private sealed interface GridPart {
    val works: List<Work>

    data class Block(override val works: List<Work>, val bigAtEnd: Boolean) : GridPart
    data class Line(override val works: List<Work>) : GridPart
}

/**
 * The works in the kit's grid (7, 7.1): squares with radius 12, 8 apart, three across between the
 * page's 24 margins; every nine start with a square two tiles wide beside two small ones, its side
 * turning each time, then two rows of three. Each tile is the work's photo, labelled with its title.
 */
internal fun LazyListScope.worksGrid(works: List<Work>, top: Dp) {
    val parts = buildList {
        works.chunked(9).forEachIndexed { group, nine ->
            add(GridPart.Block(nine.take(3), bigAtEnd = group % 2 == 1))
            nine.drop(3).chunked(3).forEach { add(GridPart.Line(it)) }
        }
    }
    parts.forEachIndexed { index, part ->
        item(key = "works_${part.works.first().id}_$index") {
            BoxWithConstraints(
                Modifier.fillMaxWidth().padding(start = 24.dp, end = 24.dp, top = if (index == 0) top else 8.dp),
            ) {
                val tile = (maxWidth - 16.dp) / 3
                when (part) {
                    is GridPart.Line -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        part.works.forEach { WorkTile(it, tile) }
                    }
                    is GridPart.Block -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        val big = part.works.first()
                        val small = part.works.drop(1)
                        if (!part.bigAtEnd) WorkTile(big, tile * 2 + 8.dp)
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            small.forEach { WorkTile(it, tile) }
                        }
                        if (part.bigAtEnd) {
                            // Kept to the right even while its small ones are still to come.
                            if (small.isEmpty()) Spacer(Modifier.width(tile))
                            WorkTile(big, tile * 2 + 8.dp)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun WorkTile(work: Work, size: Dp) {
    Box(
        Modifier
            .size(size)
            .clip(PondTheme.shapes.control)
            .background(PondTheme.colors.imagePlaceholder)
            .semantics { contentDescription = work.title }
            .testTag("profile_work"),
    ) {
        AsyncImage(
            model = appContainer().api.imageUrl(work.image),
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxSize(),
        )
    }
}

/**
 * Another person's more menu: a Popup, a window of its own that takes the focus, so the page behind
 * leaves the tree while it is up. The kit has no menu of this kind; it is the Profile More sheet's
 * rows (a 20 icon, 16, Body/Large, the Greyscale/100 line) on a white card with radius 20 and the
 * kit's raised shadow, 24 inside, under the more button and level with its right edge.
 */
@Composable
internal fun ProfileMenuPopup(
    followed: Boolean,
    onDismiss: () -> Unit,
    onFollow: () -> Unit,
    onCopyLink: () -> Unit,
    onReport: () -> Unit,
) {
    // The card keeps 16 clear round it inside the popup's window, for its shadow. The button it hangs
    // from takes 48 for touch, 12 past the page's 24 margin, where the card's right edge goes.
    val margin = 16.dp
    val offset = with(LocalDensity.current) { IntOffset((margin - 12.dp).roundToPx(), (48.dp - margin).roundToPx()) }
    Popup(
        alignment = Alignment.TopEnd,
        offset = offset,
        onDismissRequest = onDismiss,
        properties = PopupProperties(focusable = true),
    ) {
        Box(Modifier.screenRoot().padding(margin)) {
            Column(
                verticalArrangement = Arrangement.spacedBy(16.dp),
                modifier = Modifier
                    .width(232.dp)
                    .pondShadow(PondShadows.raised, PondTheme.shapes.card)
                    .background(PondTheme.colors.surface, PondTheme.shapes.card)
                    .padding(24.dp)
                    .testTag("profile_menu"),
            ) {
                PondMenuRow(
                    icon = painterResource(R.drawable.ic_user),
                    text = stringResource(if (followed) R.string.profile_menu_unfollow else R.string.profile_menu_follow),
                    onClick = onFollow,
                    testTag = "profile_menu_follow",
                )
                PondMenuRow(
                    icon = painterResource(R.drawable.ic_paper),
                    text = stringResource(R.string.profile_menu_copy),
                    onClick = onCopyLink,
                    testTag = "profile_menu_copy",
                )
                PondMenuRow(
                    icon = painterResource(R.drawable.ic_danger),
                    text = stringResource(R.string.profile_menu_report),
                    onClick = onReport,
                    testTag = "profile_menu_report",
                    destructive = true,
                    divider = false,
                )
            }
        }
    }
}
