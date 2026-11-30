package io.github.e2e_next.pond.ui.discover

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.VectorConverter
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.data.Recommendation
import io.github.e2e_next.pond.data.RecommendationAction
import io.github.e2e_next.pond.data.User
import io.github.e2e_next.pond.ui.components.PondAvatar
import io.github.e2e_next.pond.ui.components.PondBottomSheet
import io.github.e2e_next.pond.ui.components.PondMenuRow
import io.github.e2e_next.pond.ui.theme.PondTheme
import kotlin.math.abs
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** How far a card is dragged, as a share of its width, before it is decided on when let go. */
private const val DECIDE_SHARE = 0.6f

/** How far a card turns, in degrees, at a drag of its whole width. */
private const val TILT = 8f

/**
 * The cards, the top one over the next. Dragged right past [DECIDE_SHARE] of its width and let go,
 * the top card is liked (followed); left, skipped. Short of that it springs back however fast it was
 * flung: only the distance counts. A double tap likes it too; a tap opens the person's page; its
 * More, in its middle, opens the kit's sheet with the same choices.
 */
@Composable
internal fun DiscoverDeck(
    deck: List<Recommendation>,
    onDecide: (Recommendation, RecommendationAction) -> Unit,
    onOpen: (User) -> Unit,
    modifier: Modifier = Modifier,
) {
    val top = deck.first()
    val next = deck.getOrNull(1)
    val scope = rememberCoroutineScope()
    var more by remember { mutableStateOf<Recommendation?>(null) }
    // A choice made in More's sheet, which the top card then flies off with.
    var chosen by remember { mutableStateOf<RecommendationAction?>(null) }
    BoxWithConstraints(modifier.testTag("discover_deck")) {
        val width = constraints.maxWidth.toFloat()
        key(top.user.id) {
            val offset = remember { Animatable(Offset.Zero, Offset.VectorConverter) }
            var leaving by remember { mutableStateOf(false) }
            var burst by remember { mutableStateOf(false) }
            fun decide(action: RecommendationAction) {
                if (leaving) return
                leaving = true
                scope.launch {
                    val side = if (action == RecommendationAction.Like) 1f else -1f
                    offset.animateTo(Offset(side * width * 1.4f, offset.value.y), tween(durationMillis = 260))
                    onDecide(top, action)
                }
            }
            LaunchedEffect(chosen) {
                chosen?.let {
                    chosen = null
                    decide(it)
                }
            }
            val share = offset.value.x / (width * DECIDE_SHARE)
            if (next != null) {
                // The next card waits behind, a little smaller, and grows as the top one goes.
                val grow = abs(share).coerceAtMost(1f)
                CardFace(
                    next,
                    controls = false,
                    modifier = Modifier
                        .fillMaxSize()
                        .graphicsLayer {
                            scaleX = 0.94f + 0.06f * grow
                            scaleY = 0.94f + 0.06f * grow
                        }
                        .clearAndSetSemantics {},
                )
            }
            val openLabel = stringResource(R.string.discover_card_open)
            CardFace(
                top,
                controls = true,
                likeShare = share.coerceIn(0f, 1f),
                skipShare = (-share).coerceIn(0f, 1f),
                burst = burst,
                onMore = { more = top },
                onLike = { decide(RecommendationAction.Like) },
                onSkip = { decide(RecommendationAction.Skip) },
                modifier = Modifier
                    .fillMaxSize()
                    // Before the layer that moves and turns the card, so the drag is read in the deck's
                    // own coordinates.
                    .pointerInput(width) {
                        detectDragGestures(
                            onDragEnd = {
                                val x = offset.value.x
                                when {
                                    leaving -> Unit
                                    x >= width * DECIDE_SHARE -> decide(RecommendationAction.Like)
                                    x <= -width * DECIDE_SHARE -> decide(RecommendationAction.Skip)
                                    else -> scope.launch { offset.animateTo(Offset.Zero, SPRING_BACK) }
                                }
                            },
                            onDragCancel = { if (!leaving) scope.launch { offset.animateTo(Offset.Zero, SPRING_BACK) } },
                            onDrag = { change, drag ->
                                if (!leaving) {
                                    change.consume()
                                    scope.launch { offset.snapTo(offset.value + drag) }
                                }
                            },
                        )
                    }
                    .graphicsLayer {
                        translationX = offset.value.x
                        translationY = offset.value.y
                        rotationZ = offset.value.x / width * TILT
                    }
                    .pointerInput(Unit) {
                        detectTapGestures(
                            onTap = { if (!leaving) onOpen(top.user) },
                            onDoubleTap = {
                                if (!leaving) {
                                    burst = true
                                    scope.launch {
                                        delay(420)
                                        decide(RecommendationAction.Like)
                                    }
                                }
                            },
                        )
                    }
                    .semantics { onClick(label = openLabel) { onOpen(top.user); true } }
                    .testTag("discover_card"),
            )
        }
    }
    more?.let { card ->
        MoreSheet(
            onDismiss = { more = null },
            onProfile = {
                more = null
                onOpen(card.user)
            },
            onLike = {
                more = null
                chosen = RecommendationAction.Like
            },
            onSkip = {
                more = null
                chosen = RecommendationAction.Skip
            },
        )
    }
    FirstTimeTip()
}

private val SPRING_BACK = spring<Offset>(dampingRatio = 0.6f, stiffness = Spring.StiffnessMediumLow)

/**
 * A card, composed from the kit's 4.10 Live Memories and 5. Explore: the person's cover full bleed
 * with radius 20, the kit's #121212 shadow rising from the bottom, and over it, 16 in, their 32
 * avatar and name in Caption/Large white, their bio in 13/20 white under it, and three of their
 * works as Explore's 80 tiles with radius 12, 8 apart; on the right 4.10's column of 48 boxes
 * (Greyscale/900 at 50 %, radius 12) with Like and Skip. In the middle More, the same box with
 * 4.10's comment field's 14/24 text. [likeShare] and [skipShare] show 5.1's coral like pill, or a
 * Skip box, at the top as the card is dragged; [burst] is the heart of a double tap.
 */
@Composable
private fun CardFace(
    card: Recommendation,
    controls: Boolean,
    modifier: Modifier = Modifier,
    likeShare: Float = 0f,
    skipShare: Float = 0f,
    burst: Boolean = false,
    onMore: () -> Unit = {},
    onLike: () -> Unit = {},
    onSkip: () -> Unit = {},
) {
    val colors = PondTheme.colors
    val api = appContainer().api
    val user = card.user
    val white = colors.onPrimary
    val box = colors.textPrimary.copy(alpha = 0.50f)
    Box(modifier.clip(PondTheme.shapes.card).background(colors.imagePlaceholder)) {
        AsyncImage(
            model = api.imageUrl(card.cover),
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxSize(),
        )
        Box(
            Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .height(280.dp)
                .background(Brush.verticalGradient(listOf(colors.shadow.copy(alpha = 0f), colors.shadow.copy(alpha = 0.80f)))),
        )
        Column(
            Modifier
                .align(Alignment.BottomStart)
                .padding(start = 16.dp, bottom = 16.dp, end = if (controls) 16.dp + 48.dp + 16.dp else 16.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                PondAvatar(imagePath = user.avatar, size = 32.dp)
                Spacer(Modifier.width(8.dp))
                Text(
                    user.name,
                    style = PondTheme.type.captionLarge,
                    color = white,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.testTag("discover_card_name"),
                )
            }
            if (user.bio.isNotEmpty()) {
                Text(
                    user.bio,
                    style = PondTheme.type.textMedium,
                    color = white,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 8.dp).testTag("discover_card_bio"),
                )
            }
            if (card.works.isNotEmpty()) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.padding(top = 24.dp).widthIn(max = 256.dp).fillMaxWidth(),
                ) {
                    card.works.take(3).forEach { work ->
                        AsyncImage(
                            model = api.imageUrl(work),
                            contentDescription = null,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .weight(1f)
                                .aspectRatio(1f)
                                .clip(PondTheme.shapes.control)
                                .background(colors.imagePlaceholder)
                                .testTag("discover_card_work"),
                        )
                    }
                    repeat(3 - card.works.size.coerceAtMost(3)) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
        if (controls) {
            Column(
                verticalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier.align(Alignment.BottomEnd).padding(end = 16.dp, bottom = 16.dp),
            ) {
                SideButton(painterResource(R.drawable.ic_heart), stringResource(R.string.discover_like), onLike, "discover_card_like")
                SideButton(painterResource(R.drawable.ic_close), stringResource(R.string.discover_skip), onSkip, "discover_card_skip")
            }
        }
        if (controls && !burst) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier
                    .align(Alignment.Center)
                    .clip(PondTheme.shapes.control)
                    .background(box)
                    .clickable(role = Role.Button, onClick = onMore)
                    .padding(horizontal = 16.dp, vertical = 12.dp)
                    .testTag("discover_card_more"),
            ) {
                Icon(painterResource(R.drawable.ic_more_horizontal), contentDescription = null, tint = white, modifier = Modifier.size(24.dp))
                Text(stringResource(R.string.discover_more), style = PondTheme.type.textLarge, color = white)
            }
        }
        if (likeShare > 0f) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .padding(16.dp)
                    .graphicsLayer { alpha = likeShare }
                    .height(36.dp)
                    .background(colors.like, PondTheme.shapes.pill)
                    .padding(horizontal = 12.dp),
            ) {
                Icon(painterResource(R.drawable.ic_heart_filled), contentDescription = null, tint = white, modifier = Modifier.size(20.dp))
                Text(stringResource(R.string.discover_like), style = PondTheme.type.captionLarge, color = white)
            }
        }
        if (skipShare > 0f) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(16.dp)
                    .graphicsLayer { alpha = skipShare }
                    .height(36.dp)
                    .background(box, PondTheme.shapes.pill)
                    .padding(horizontal = 12.dp),
            ) {
                Icon(painterResource(R.drawable.ic_close), contentDescription = null, tint = white, modifier = Modifier.size(20.dp))
                Text(stringResource(R.string.discover_skip), style = PondTheme.type.captionLarge, color = white)
            }
        }
        val heart by animateFloatAsState(if (burst) 1f else 0f, spring(dampingRatio = 0.5f, stiffness = Spring.StiffnessMedium), label = "burst")
        if (heart > 0f) {
            Icon(
                painterResource(R.drawable.ic_heart_filled),
                contentDescription = null,
                tint = colors.like,
                modifier = Modifier
                    .align(Alignment.Center)
                    .size(96.dp)
                    .graphicsLayer {
                        scaleX = heart
                        scaleY = heart
                        alpha = heart.coerceAtMost(1f)
                    },
            )
        }
    }
}

/** 4.10's side box: 48 square, Greyscale/900 at 50 %, radius 12, a white 24 icon. */
@Composable
private fun SideButton(icon: Painter, label: String, onClick: () -> Unit, testTag: String) {
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .size(48.dp)
            .clip(PondTheme.shapes.control)
            .background(PondTheme.colors.textPrimary.copy(alpha = 0.50f))
            .clickable(role = Role.Button, onClick = onClick)
            .testTag(testTag),
    ) {
        Icon(icon, contentDescription = label, tint = PondTheme.colors.onPrimary, modifier = Modifier.size(24.dp))
    }
}

/** More's sheet: the kit's Profile More rows, 56 apart (as the Feed's post menu). */
@Composable
private fun MoreSheet(onDismiss: () -> Unit, onProfile: () -> Unit, onLike: () -> Unit, onSkip: () -> Unit) {
    PondBottomSheet(onDismissRequest = onDismiss, testTag = "discover_more", contentTop = 32.dp, contentBottom = 32.dp) {
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            PondMenuRow(
                icon = painterResource(R.drawable.ic_user),
                text = stringResource(R.string.discover_more_profile),
                onClick = onProfile,
                testTag = "discover_more_profile",
            )
            PondMenuRow(
                icon = painterResource(R.drawable.ic_heart),
                text = stringResource(R.string.discover_more_like),
                onClick = onLike,
                testTag = "discover_more_like",
            )
            PondMenuRow(
                icon = painterResource(R.drawable.ic_close),
                text = stringResource(R.string.discover_skip),
                onClick = onSkip,
                testTag = "discover_more_skip",
                divider = false,
            )
        }
    }
}
