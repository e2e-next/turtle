package io.github.e2e_next.pond.ui.discover

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.VectorConverter
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.isUnspecified
import androidx.compose.ui.graphics.BlurEffect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.TileMode
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.toSize
import coil3.compose.AsyncImage
import coil3.compose.rememberAsyncImagePainter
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
import kotlin.math.max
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
    actionFailed: Boolean,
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
        if (actionFailed) Notice(stringResource(R.string.discover_failed), Modifier.align(Alignment.TopCenter).padding(top = 24.dp))
        // Called here so that the tip is placed over the deck, its pointer above the card's middle.
        FirstTimeTip()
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
}

private val SPRING_BACK = spring<Offset>(dampingRatio = 0.6f, stiffness = Spring.StiffnessMediumLow)

/** How far a card is dragged, as a share of [DECIDE_SHARE], before its like pill or Skip box shows. */
private const val SIGN_SHARE = 0.2f

/**
 * A card, composed from the kit's 4.10 Live Memories and 5. Explore: the person's cover full bleed
 * with radius 20 and, behind the caption, 4.10's Shadow, #121212 from nothing to solid at the bottom
 * edge, starting 27 above the caption as 4.10's does. The caption, 24 from the card's left and bottom
 * as 4.10's sits in its frame: their 32 avatar and name in Caption/Large white, their bio in 13/20
 * white under it, and three of their works as Explore's 80 tiles with radius 12, 8 apart. On the
 * right, 24 in, 4.10's column of 48 boxes, 12 apart, with Pond's two actions, Like and Skip. In the
 * middle More, 4.10's comment box, 255 wide with its text first and the icon at its end. Every box is
 * 4.10's: Greyscale/900 at 50 % over the cover blurred by 8, radius 12. Dragged, the card shows 5.1's
 * solid coral like pill, or a Skip box, at its top once [likeShare] or [skipShare] passes
 * [SIGN_SHARE]; [burst] is the heart of a double tap.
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
    val backdrop = remember { Backdrop() }
    val cover = rememberAsyncImagePainter(api.imageUrl(card.cover))
    backdrop.painter = cover
    Box(modifier.clip(PondTheme.shapes.card).background(colors.imagePlaceholder).onPlaced { backdrop.card = it }) {
        Image(
            painter = cover,
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxSize(),
        )
        Box(
            Modifier
                .align(Alignment.BottomStart)
                .fillMaxWidth()
                .onPlaced { backdrop.shade = it }
                .background(Brush.verticalGradient(listOf(colors.shadow.copy(alpha = 0f), colors.shadow))),
        ) {
            Column(Modifier.padding(start = 24.dp, top = 27.dp, bottom = 24.dp, end = if (controls) 24.dp + 48.dp + 24.dp else 24.dp)) {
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
        }
        if (controls) {
            Column(
                verticalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier.align(Alignment.BottomEnd).padding(end = 24.dp, bottom = 24.dp),
            ) {
                SideButton(backdrop, painterResource(R.drawable.ic_heart), stringResource(R.string.discover_like), onLike, testTag = "discover_card_like")
                SideButton(backdrop, painterResource(R.drawable.ic_close), stringResource(R.string.discover_skip), onSkip, testTag = "discover_card_skip")
            }
        }
        if (controls && !burst) {
            Box(
                Modifier
                    .align(Alignment.Center)
                    .size(width = 255.dp, height = 48.dp)
                    .clip(PondTheme.shapes.control)
                    .clickable(role = Role.Button, onClick = onMore)
                    .testTag("discover_card_more"),
            ) {
                Frost(backdrop)
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(16.dp),
                    modifier = Modifier.matchParentSize().padding(horizontal = 16.dp),
                ) {
                    Text(
                        stringResource(R.string.discover_more),
                        style = PondTheme.type.textLarge,
                        color = white,
                        maxLines = 1,
                        modifier = Modifier.weight(1f),
                    )
                    Icon(painterResource(R.drawable.ic_more_horizontal), contentDescription = null, tint = white, modifier = Modifier.size(24.dp))
                }
            }
        }
        val like by animateFloatAsState(if (likeShare > SIGN_SHARE) 1f else 0f, tween(durationMillis = 120), label = "like")
        if (like > 0f) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .padding(24.dp)
                    .graphicsLayer { alpha = like }
                    .height(36.dp)
                    .background(colors.like, PondTheme.shapes.pill)
                    .padding(horizontal = 12.dp),
            ) {
                Icon(painterResource(R.drawable.ic_heart_filled), contentDescription = null, tint = white, modifier = Modifier.size(20.dp))
                Text(stringResource(R.string.discover_like), style = PondTheme.type.captionLarge, color = white)
            }
        }
        val skip by animateFloatAsState(if (skipShare > SIGN_SHARE) 1f else 0f, tween(durationMillis = 120), label = "skip")
        if (skip > 0f) {
            Box(
                Modifier
                    .align(Alignment.TopEnd)
                    .padding(24.dp)
                    .graphicsLayer { alpha = skip }
                    .height(36.dp)
                    .clip(PondTheme.shapes.pill),
            ) {
                Frost(backdrop, PondTheme.shapes.pill)
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.fillMaxHeight().padding(horizontal = 12.dp),
                ) {
                    Icon(painterResource(R.drawable.ic_close), contentDescription = null, tint = white, modifier = Modifier.size(20.dp))
                    Text(stringResource(R.string.discover_skip), style = PondTheme.type.captionLarge, color = white)
                }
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

/** 4.10's side box: 48 square, radius 12, a white 24 icon. */
@Composable
private fun SideButton(backdrop: Backdrop, icon: Painter, label: String, onClick: () -> Unit, testTag: String) {
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .size(48.dp)
            .clip(PondTheme.shapes.control)
            .clickable(role = Role.Button, onClick = onClick)
            .testTag(testTag),
    ) {
        Frost(backdrop)
        Icon(icon, contentDescription = label, tint = PondTheme.colors.onPrimary, modifier = Modifier.size(24.dp))
    }
}

/** The card's cover, where the card is and where its shadow is, for the boxes over it to blur what is under them. */
@Stable
private class Backdrop {
    var painter: Painter? by mutableStateOf(null)
    var card: LayoutCoordinates? by mutableStateOf(null)
    var shade: LayoutCoordinates? by mutableStateOf(null)
}

/**
 * The fill of 4.10's boxes: the part of the card under the box, its cover cropped as the cover is
 * and the shadow over it, blurred by the kit's 8 (Android 12 and later; before, unblurred), and over
 * that Greyscale/900 at 50 %.
 */
@Composable
private fun BoxScope.Frost(backdrop: Backdrop, shape: Shape = PondTheme.shapes.control) {
    val blur = with(LocalDensity.current) { 8.dp.toPx() }
    val tint = PondTheme.colors.textPrimary.copy(alpha = 0.50f)
    val shadow = PondTheme.colors.shadow
    var self by remember { mutableStateOf<LayoutCoordinates?>(null) }
    Box(
        Modifier
            .matchParentSize()
            .onPlaced { self = it }
            .graphicsLayer {
                renderEffect = BlurEffect(blur, blur, TileMode.Clamp)
                this.shape = shape
                clip = true
            }
            .drawBehind {
                val painter = backdrop.painter ?: return@drawBehind
                val card = backdrop.card ?: return@drawBehind
                val box = self ?: return@drawBehind
                val src = painter.intrinsicSize
                if (src.isUnspecified || src.width <= 0f || src.height <= 0f || !card.isAttached || !box.isAttached) return@drawBehind
                val cardSize = card.size.toSize()
                val scale = max(cardSize.width / src.width, cardSize.height / src.height)
                val drawn = Size(src.width * scale, src.height * scale)
                val at = card.localPositionOf(box, Offset.Zero)
                translate((cardSize.width - drawn.width) / 2 - at.x, (cardSize.height - drawn.height) / 2 - at.y) {
                    with(painter) { draw(drawn) }
                }
                val shade = backdrop.shade
                if (shade != null && shade.isAttached) {
                    val top = card.localPositionOf(shade, Offset.Zero).y - at.y
                    val brush = Brush.verticalGradient(listOf(shadow.copy(alpha = 0f), shadow), startY = top, endY = top + shade.size.height)
                    drawRect(brush, topLeft = Offset(0f, top), size = Size(size.width, shade.size.height.toFloat()))
                }
            },
    )
    Box(Modifier.matchParentSize().background(tint, shape))
}

/** A line about something that did not go through: the tip's bubble, Greyscale/900 with radius 12, 13/20 white. */
@Composable
private fun Notice(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        style = PondTheme.type.textMedium,
        color = PondTheme.colors.onPrimary,
        modifier = modifier
            .widthIn(max = 264.dp)
            .background(PondTheme.colors.textPrimary, PondTheme.shapes.control)
            .padding(horizontal = 16.dp, vertical = 12.dp)
            .testTag("discover_failed"),
    )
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
