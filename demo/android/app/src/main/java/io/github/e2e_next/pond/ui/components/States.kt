package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.shape.GenericShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.LinearGradientShader
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shader
import androidx.compose.ui.graphics.ShaderBrush
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.ui.theme.PondShadows
import io.github.e2e_next.pond.ui.theme.PondTheme
import io.github.e2e_next.pond.ui.theme.pondShadow
import kotlin.math.cos
import kotlin.math.sin

/**
 * A page with nothing to show, drawn as the kit's Password Changed: its picture (a card with [icon]
 * on its screen, a speech bubble and three sparkles round a 120 Primary/50 circle) 44 below the top
 * of the page's area (the kit's 108 below the status bar, less the 64 top bar), 48 to the title in
 * Heading 3, 16 to the message in the kit's 14/19.6, both centred in its 298 wide text frame; then
 * maybe one action, 32 below.
 */
@Composable
fun EmptyState(
    icon: Painter,
    title: String,
    testTag: String,
    modifier: Modifier = Modifier,
    message: String? = null,
    actionText: String? = null,
    onAction: (() -> Unit)? = null,
    actionTestTag: String? = null,
) {
    StateColumn(modifier.testTag(testTag)) {
        Spacer(Modifier.height(44.dp))
        Illustration(icon)
        Spacer(Modifier.height(48.dp))
        Text(
            title,
            style = PondTheme.type.heading3,
            color = PondTheme.colors.textPrimary,
            textAlign = TextAlign.Center,
            modifier = Modifier.widthIn(max = TEXT_WIDTH),
        )
        if (message != null) {
            Spacer(Modifier.height(16.dp))
            Text(
                message,
                style = PondTheme.type.pictureBody,
                color = PondTheme.colors.pictureText,
                textAlign = TextAlign.Center,
                modifier = Modifier.widthIn(max = TEXT_WIDTH),
            )
        }
        if (actionText != null && onAction != null) {
            Spacer(Modifier.height(32.dp))
            PrimaryButton(
                text = actionText,
                onClick = onAction,
                testTag = requireNotNull(actionTestTag) { "an empty state's action needs its testTag" },
                modifier = Modifier.widthIn(max = 327.dp),
            )
        }
    }
}

/** The kit's text frame under its picture. */
private val TEXT_WIDTH = 298.dp

/** A page still loading: a Primary spinner on a Primary/50 track, in the middle. */
@Composable
fun LoadingState(testTag: String, modifier: Modifier = Modifier) {
    val label = stringResource(R.string.common_loading)
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier.fillMaxSize().semantics { contentDescription = label }.testTag(testTag),
    ) {
        CircularProgressIndicator(
            color = PondTheme.colors.primary,
            trackColor = PondTheme.colors.primaryContainer,
            strokeWidth = 3.dp,
            modifier = Modifier.size(32.dp),
        )
    }
}

/** A page that failed to load, as [EmptyState] with the no-connection icon, and "Try again". [message] defaults to the network one. */
@Composable
fun ErrorState(
    onRetry: () -> Unit,
    testTag: String,
    retryTestTag: String,
    modifier: Modifier = Modifier,
    message: String? = null,
) {
    EmptyState(
        icon = painterResource(R.drawable.ic_wifi_off),
        title = stringResource(R.string.common_error_title),
        message = message ?: stringResource(R.string.common_error_network),
        actionText = stringResource(R.string.common_retry),
        onAction = onRetry,
        actionTestTag = retryTestTag,
        testTag = testTag,
        modifier = modifier,
    )
}

/**
 * The kit's Password Changed picture, in its 190 by 159 frame and at its places: the Primary/50
 * circle; inside it, cut off by it, a white card (radius 10, the raised shadow) with its grabber and a
 * screen from Primary/300 to /500 holding a white tile with [icon] (where the kit has a lock) and two
 * Primary/600 lines; a white speech bubble with four green stars over the card's right edge; and the
 * Goldenrod, Greyscale/200 and green sparkles. The circle sits 6 left of the frame's middle, as drawn.
 */
@Composable
internal fun Illustration(icon: Painter) {
    val colors = PondTheme.colors
    Box(Modifier.size(width = 190.dp, height = 159.dp)) {
        Box(
            Modifier
                .offset(29.dp, 26.dp)
                .size(120.dp)
                .clip(PondTheme.shapes.circle)
                .background(colors.primaryContainer),
        ) {
            // The card, in the circle's own coordinates (the kit's card at 56,58 of the frame).
            Box(
                Modifier
                    .offset(27.dp, 32.dp)
                    .size(width = 67.dp, height = 91.dp)
                    .pondShadow(PondShadows.raised, CardShape)
                    .background(colors.surface, CardShape),
            ) {
                Box(Modifier.offset(24.dp, 9.dp).size(width = 18.dp, height = 2.dp).background(colors.ornament, PondTheme.shapes.circle))
                Box(
                    Modifier
                        .offset(4.dp, 15.dp)
                        .size(width = 58.dp, height = 76.dp)
                        .background(screenBrush(colors.pictureScreenTop, colors.pictureScreenBottom), ScreenShape),
                ) {
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier.offset(4.dp, 14.dp).size(21.dp).background(colors.surface, TileShape),
                    ) {
                        Icon(icon, contentDescription = null, tint = colors.primary, modifier = Modifier.size(15.dp))
                    }
                    Box(Modifier.offset(4.dp, 43.dp).size(width = 37.dp, height = 3.dp).background(colors.pictureLine, PondTheme.shapes.circle))
                    Box(Modifier.offset(4.dp, 49.dp).size(width = 28.dp, height = 3.dp).background(colors.pictureLine, PondTheme.shapes.circle))
                }
            }
        }
        val green = colors.pictureGreen
        Box(
            Modifier
                .offset(94.dp, 78.dp)
                .size(width = 62.dp, height = 32.dp)
                .pondShadow(PondShadows.callout, BubbleShape)
                .background(colors.surface, BubbleShape)
                .drawBehind {
                    // Four stars 9 across, at 7, 20, 32 and 46 from the bubble's left, 9 from its top.
                    listOf(7f, 20f, 32f, 46f).forEach { x -> drawStar(Offset((x + 4.5f).dp.toPx(), 13.5f.dp.toPx()), 4.5f.dp.toPx(), green) }
                },
        )
        // Each sparkle centred where the kit's is and as big as it shows (11, 9 and 14 across), leaning as it does.
        Sparkle(colors.warning, 13.dp, Modifier.offset((7.25f - 6.5f).dp, (7.5f - 6.5f).dp), rotation = 25f)
        Sparkle(colors.ornament, 11.dp, Modifier.offset((183.25f - 5.5f).dp, (64.25f - 5.5f).dp), rotation = 15f)
        Sparkle(green, 17.dp, Modifier.offset((10.75f - 8.5f).dp, (148f - 8.5f).dp), rotation = 20f)
    }
}

private val CardShape = RoundedCornerShape(10.dp)
private val ScreenShape = RoundedCornerShape(6.dp)
private val TileShape = RoundedCornerShape(4.dp)

/** The screen's fill: lighter at the top right, darker down to the bottom left, as the kit's runs past its edges. */
private fun screenBrush(top: Color, bottom: Color) = object : ShaderBrush() {
    override fun createShader(size: Size): Shader {
        val h = size.height
        return LinearGradientShader(Offset(size.width, -1.1f * h), Offset(0f, 1.2f * h), listOf(top, bottom))
    }
}

/** The bubble: a 62 by 26 box with radius 2 and a tail under its left part, down to 32. */
private val BubbleShape = GenericShape { size, _ ->
    val u = size.width / 62f
    addRoundRect(RoundRect(Rect(0f, 0f, size.width, 26f * u), CornerRadius(2f * u)))
    moveTo(9f * u, 25f * u)
    lineTo(12.5f * u, 32f * u)
    lineTo(20f * u, 25f * u)
    close()
}

/** An eight-pointed star of radius [r], as the kit's asterisks for a hidden password. */
private fun DrawScope.drawStar(center: Offset, r: Float, color: Color) {
    val path = Path()
    for (i in 0 until 16) {
        val radius = if (i % 2 == 0) r else r * 0.5f
        val angle = Math.PI * i / 8 - Math.PI / 2
        val p = Offset(center.x + (radius * cos(angle)).toFloat(), center.y + (radius * sin(angle)).toFloat())
        if (i == 0) path.moveTo(p.x, p.y) else path.lineTo(p.x, p.y)
    }
    path.close()
    drawPath(path, color)
}

@Composable
private fun StateColumn(modifier: Modifier, content: @Composable () -> Unit) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = modifier.fillMaxSize().padding(horizontal = 24.dp),
    ) { content() }
}
