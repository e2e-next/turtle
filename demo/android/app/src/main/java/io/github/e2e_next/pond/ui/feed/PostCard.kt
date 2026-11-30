package io.github.e2e_next.pond.ui.feed

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.data.ItemLite
import io.github.e2e_next.pond.data.Post
import io.github.e2e_next.pond.ui.components.PondAvatar
import io.github.e2e_next.pond.ui.components.PondCard
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * A post as the kit's Timeline draws it: the white card (radius 20, 16 inside, its parts 16 apart)
 * with the author's 32 avatar and name in Caption/Large and the more button; the photos, a 295
 * square with radius 16 or the Post Grid's tiles 3 apart; 8 under them the like, comment and share
 * pills; Pond's item row when the post has an item; and the caption, two lines of Body/Medium
 * ending in "more", which opens into the whole text, the topic's tag in blue and the time.
 */
@Composable
fun PostCard(
    post: Post,
    onLike: () -> Unit,
    onComments: () -> Unit,
    onShare: () -> Unit,
    onMore: () -> Unit,
    onItem: (ItemLite) -> Unit,
    onAuthor: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = PondTheme.colors
    PondCard(testTag = "feed_post", modifier = modifier) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            // The avatar and the name open the author's page.
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.weight(1f).clip(PondTheme.shapes.small).clickable(role = Role.Button, onClick = onAuthor),
            ) {
                PondAvatar(post.author.avatar, size = 32.dp)
                Text(
                    post.author.name,
                    style = PondTheme.type.captionLarge,
                    color = colors.textPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.testTag("feed_post_author"),
                )
            }
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(24.dp)
                    .clip(PondTheme.shapes.small)
                    .clickable(role = Role.Button, onClick = onMore)
                    .testTag("feed_post_more"),
            ) {
                Icon(
                    painterResource(R.drawable.ic_more_horizontal),
                    contentDescription = stringResource(R.string.feed_post_more),
                    tint = colors.icon,
                    modifier = Modifier.size(24.dp),
                )
            }
        }
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (post.images.isNotEmpty()) PostPhotos(post.images)
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                LikePill(post.liked, post.likeCount, onLike)
                Pill(
                    icon = painterResource(R.drawable.ic_chat),
                    count = compactCount(post.commentCount),
                    label = stringResource(R.string.feed_post_comments),
                    onClick = onComments,
                    testTag = "feed_post_comments",
                )
                Pill(
                    icon = painterResource(R.drawable.ic_share),
                    count = null,
                    label = stringResource(R.string.feed_post_share),
                    onClick = onShare,
                    testTag = "feed_post_share",
                )
            }
        }
        post.item?.let { item -> ItemRow(item, onClick = { onItem(item) }) }
        Caption(post)
    }
}

/**
 * The photos in the kit's 295 square: one fills it; two, three or four are the Post Grid's tiles 3
 * apart, only the square's outer corners rounded.
 */
@Composable
private fun PostPhotos(images: List<String>) {
    val r = 16.dp
    val gap = 3.dp
    val count = images.size
    Box(Modifier.fillMaxWidth().aspectRatio(1f)) {
        when (count) {
            1 -> Photo(images[0], 1, 1, RoundedCornerShape(r), Modifier.fillMaxSize())
            2 -> Row(horizontalArrangement = Arrangement.spacedBy(gap)) {
                Photo(images[0], 1, 2, RoundedCornerShape(r, 0.dp, 0.dp, r), Modifier.weight(1f).fillMaxHeight())
                Photo(images[1], 2, 2, RoundedCornerShape(0.dp, r, r, 0.dp), Modifier.weight(1f).fillMaxHeight())
            }
            3 -> Row(horizontalArrangement = Arrangement.spacedBy(gap)) {
                Photo(images[0], 1, 3, RoundedCornerShape(r, 0.dp, 0.dp, r), Modifier.weight(1f).fillMaxHeight())
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(gap)) {
                    Photo(images[1], 2, 3, RoundedCornerShape(0.dp, r, 0.dp, 0.dp), Modifier.weight(1f).fillMaxWidth())
                    Photo(images[2], 3, 3, RoundedCornerShape(0.dp, 0.dp, r, 0.dp), Modifier.weight(1f).fillMaxWidth())
                }
            }
            else -> Column(verticalArrangement = Arrangement.spacedBy(gap)) {
                listOf(0, 2).forEach { first ->
                    Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(gap)) {
                        val top = first == 0
                        Photo(
                            images[first], first + 1, 4,
                            if (top) RoundedCornerShape(r, 0.dp, 0.dp, 0.dp) else RoundedCornerShape(0.dp, 0.dp, 0.dp, r),
                            Modifier.weight(1f).fillMaxHeight(),
                        )
                        Photo(
                            images[first + 1], first + 2, 4,
                            if (top) RoundedCornerShape(0.dp, r, 0.dp, 0.dp) else RoundedCornerShape(0.dp, 0.dp, r, 0.dp),
                            Modifier.weight(1f).fillMaxHeight(),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun Photo(path: String, index: Int, of: Int, shape: Shape, modifier: Modifier) {
    val label = stringResource(R.string.feed_post_photo, index, of.coerceAtMost(4))
    AsyncImage(
        model = appContainer().api.imageUrl(path),
        contentDescription = label,
        contentScale = ContentScale.Crop,
        modifier = modifier
            .clip(shape)
            .background(PondTheme.colors.imagePlaceholder)
            .testTag("feed_post_image"),
    )
}

/**
 * The kit's like pill: coral with a white filled heart and count when liked, Greyscale/50 with a
 * Greyscale/500 outline and count when not. It is a toggle, so its state reads as checked or not.
 */
@Composable
private fun LikePill(liked: Boolean, count: Int, onToggle: () -> Unit) {
    val colors = PondTheme.colors
    val content = if (liked) colors.onPrimary else colors.textSecondary
    PillRow(
        fill = if (liked) colors.like else colors.surfaceMuted,
        modifier = Modifier
            .toggleable(value = liked, role = Role.Checkbox, onValueChange = { onToggle() })
            .testTag("feed_post_like"),
    ) {
        Icon(
            painterResource(if (liked) R.drawable.ic_heart_filled else R.drawable.ic_heart),
            contentDescription = stringResource(R.string.feed_post_like),
            tint = content,
            modifier = Modifier.size(20.dp),
        )
        Text(compactCount(count), style = PondTheme.type.captionLarge, color = content)
    }
}

/** The kit's comment and share pills: no fill, a 20 icon and maybe a count in Greyscale/500. */
@Composable
private fun Pill(icon: Painter, count: String?, label: String, onClick: () -> Unit, testTag: String) {
    val tint = PondTheme.colors.textSecondary
    PillRow(
        fill = Color.Transparent,
        modifier = Modifier.clickable(role = Role.Button, onClickLabel = label, onClick = onClick).testTag(testTag),
    ) {
        Icon(icon, contentDescription = label, tint = tint, modifier = Modifier.size(20.dp))
        if (count != null) Text(count, style = PondTheme.type.captionLarge, color = tint)
    }
}

@Composable
private fun PillRow(fill: Color, modifier: Modifier, content: @Composable () -> Unit) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        modifier = Modifier
            .height(36.dp)
            .clip(PondTheme.shapes.pill)
            .background(fill)
            .then(modifier)
            .padding(horizontal = 12.dp),
    ) { content() }
}

/**
 * Pond's own: the item a post links to, as the kit draws a chat row but on Greyscale/50 inside the
 * card: its photo 40 with radius 8, 12, the title in Body/medium/semibold over the price in
 * Body/small/regular and Greyscale/500, and a chevron.
 */
@Composable
private fun ItemRow(item: ItemLite, onClick: () -> Unit) {
    val colors = PondTheme.colors
    val resources = LocalContext.current.resources
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
            .fillMaxWidth()
            .clip(PondTheme.shapes.control)
            .background(colors.surfaceMuted)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(12.dp)
            .testTag("feed_post_item"),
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
                modifier = Modifier.testTag("feed_post_item_title"),
            )
            Text(
                price(resources, item.price),
                style = PondTheme.type.bodySmall,
                color = colors.textSecondary,
                modifier = Modifier.testTag("feed_post_item_price"),
            )
        }
        Spacer(Modifier.width(8.dp))
        Icon(painterResource(R.drawable.ic_chevron_right), contentDescription = null, tint = colors.textSecondary, modifier = Modifier.size(20.dp))
    }
}

/**
 * The caption: the author in semibold and the text in Body/Medium (13/20), shut to two lines that
 * end in "... more" (or just "more", the tag being hidden) in Greyscale/400; tapped, it opens to the
 * whole text and the topic's tag in blue. Under it, the time in Body/Small and Greyscale/400.
 */
@Composable
private fun Caption(post: Post) {
    val colors = PondTheme.colors
    val resources = LocalContext.current.resources
    var open by rememberSaveable(post.id) { mutableStateOf(false) }
    val style = PondTheme.type.textMedium.copy(color = colors.textPrimary)
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        val toggle = Modifier.clickable(onClickLabel = stringResource(R.string.feed_caption_more)) { open = !open }
        if (open) {
            Text(captionText(post.author.name, post.text), style = style, modifier = toggle.testTag("feed_post_caption"))
            Text(
                stringResource(R.string.feed_tag, post.topic),
                style = style.copy(color = colors.link),
                modifier = Modifier.testTag("feed_post_tags"),
            )
        } else {
            ShutCaption(post, style, toggle.testTag("feed_post_caption"))
        }
        Text(
            relativeTime(resources, post.createdAt),
            style = PondTheme.type.textSmall,
            color = colors.textTertiary,
            modifier = Modifier.testTag("feed_post_time"),
        )
    }
}

@Composable
private fun ShutCaption(post: Post, style: TextStyle, modifier: Modifier) {
    val more = stringResource(R.string.feed_caption_more)
    val ellipsis = stringResource(R.string.feed_caption_ellipsis)
    val moreColor = PondTheme.colors.textTertiary
    val measurer = rememberTextMeasurer()
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val width = constraints.maxWidth
        val text = remember(post.id, post.text, width) {
            fun candidate(body: String, cut: Boolean) = buildAnnotatedString {
                append(captionText(post.author.name, body))
                if (cut) append(ellipsis)
                append(" ")
                withStyle(SpanStyle(color = moreColor)) { append(more) }
            }
            fun fits(s: AnnotatedString) =
                !measurer.measure(s, style, maxLines = 2, constraints = Constraints(maxWidth = width)).hasVisualOverflow
            val whole = candidate(post.text, cut = false)
            if (fits(whole)) {
                whole
            } else {
                // The longest start of the text, cut at a character, that fits with "... more" after it.
                var low = 0
                var high = post.text.length
                while (low < high) {
                    val mid = (low + high + 1) / 2
                    if (fits(candidate(post.text.take(mid).trimEnd(), cut = true))) low = mid else high = mid - 1
                }
                candidate(post.text.take(low).trimEnd(), cut = true)
            }
        }
        Text(text, style = style, maxLines = 2, overflow = TextOverflow.Clip, modifier = modifier)
    }
}

private fun captionText(name: String, body: String): AnnotatedString = buildAnnotatedString {
    withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(name) }
    append(" ")
    append(body)
}
