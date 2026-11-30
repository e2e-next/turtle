package io.github.e2e_next.pond.ui.onboarding

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.ui.components.OrDivider
import io.github.e2e_next.pond.ui.components.PondDialog
import io.github.e2e_next.pond.ui.components.PondWordmark
import io.github.e2e_next.pond.ui.components.PrimaryButton
import io.github.e2e_next.pond.ui.components.PromptLink
import io.github.e2e_next.pond.ui.components.SecondaryButton
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme
import kotlinx.coroutines.launch

/**
 * First launch, one page as the kit's Onboarding (4:101): the logo and name, a collage of Pond's
 * photos with #OurPond, "Continue with phone" (the kit's Login with Google, its white tile holding a
 * phone), the community guidelines (the kit's second button), "Or" and "Already have an account?
 * Sign in". Both the first button and Sign in go on to sign in by phone.
 */
@Composable
fun OnboardingScreen(onDone: () -> Unit) {
    val store = appContainer().store
    val scope = rememberCoroutineScope()
    var guidelines by rememberSaveable { mutableStateOf(false) }
    val finish: () -> Unit = {
        scope.launch {
            store.markOnboardingSeen()
            onDone()
        }
    }

    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = Modifier
            .fillMaxSize()
            .background(PondTheme.colors.background)
            .statusBarsPadding()
            .navigationBarsPadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = PondSpacing.gutter)
            .screenRoot(),
    ) {
        Spacer(Modifier.height(24.dp))
        PondWordmark(testTag = "onboarding_logo")
        Spacer(Modifier.height(40.dp))
        Collage(Modifier.fillMaxWidth().testTag("onboarding_collage"))
        Spacer(Modifier.height(40.dp))
        PrimaryButton(
            text = stringResource(R.string.onboarding_start),
            onClick = finish,
            testTag = "onboarding_start",
            leading = {
                Icon(
                    painterResource(R.drawable.ic_call),
                    contentDescription = null,
                    tint = PondTheme.colors.primary,
                    // The phone's outline is 20 across, as the kit's mark in this tile.
                    modifier = Modifier.size(23.dp),
                )
            },
        )
        Spacer(Modifier.height(12.dp))
        SecondaryButton(
            text = stringResource(R.string.onboarding_guidelines),
            onClick = { guidelines = true },
            testTag = "onboarding_guidelines",
        )
        Spacer(Modifier.height(24.dp))
        OrDivider(stringResource(R.string.common_or))
        Spacer(Modifier.height(24.dp))
        PromptLink(
            prompt = stringResource(R.string.onboarding_have_account),
            link = stringResource(R.string.onboarding_sign_in),
            onClick = finish,
            testTag = "onboarding_sign_in",
            style = PondTheme.type.textMedium,
        )
        Spacer(Modifier.height(24.dp))
    }

    if (guidelines) {
        PondDialog(
            title = stringResource(R.string.onboarding_guidelines_title),
            text = stringResource(R.string.onboarding_guidelines_text),
            confirmText = stringResource(R.string.onboarding_guidelines_ok),
            onConfirm = { guidelines = false },
            onDismissRequest = { guidelines = false },
            testTag = "onboarding_guidelines_dialog",
            titleTestTag = "onboarding_guidelines_title",
            confirmTestTag = "onboarding_guidelines_ok",
        )
    }
}

/** A tile of the collage in the kit's 327 by 307 frame: where it is, and its photo (null for the tag). */
private class Tile(val x: Int, val y: Int, val w: Int, val h: Int, val image: String?, val shape: Shape = RectangleShape)

private const val FRAME_WIDTH = 327
private const val FRAME_HEIGHT = 307

private val tiles = listOf(
    Tile(0, 0, 222, 97, "/images/work-01.webp", RoundedCornerShape(topStart = 16.dp)),
    Tile(229, 0, 98, 97, "/images/work-17.webp", RoundedCornerShape(topEnd = 16.dp)),
    Tile(0, 105, 62, 97, "/images/work-20.webp"),
    Tile(70, 105, 152, 97, "/images/work-04.webp"),
    Tile(229, 105, 98, 155, "/images/avatar-05.webp"),
    Tile(0, 210, 107, 97, "/images/work-41.webp", RoundedCornerShape(bottomStart = 16.dp)),
    Tile(115, 210, 107, 97, "/images/onboarding-1.webp"),
    Tile(229, 268, 98, 39, null),
)

/** The gaps between the collage's columns (7 or 8, as the kit draws them), which keep their size. */
private val columnGaps = listOf(62 to 70, 107 to 115, 222 to 229)

/**
 * The kit's collage at the width there is: its rows keep their heights and the gaps theirs, only the
 * tiles get wider, so the frame is 307 high on any phone. Photos are cropped to their tiles.
 */
@Composable
private fun Collage(modifier: Modifier) {
    val api = appContainer().api
    Layout(
        modifier = modifier,
        content = {
            tiles.forEach { tile ->
                if (tile.image != null) {
                    AsyncImage(
                        model = api.imageUrl(tile.image),
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.clip(tile.shape).background(PondTheme.colors.imagePlaceholder),
                    )
                } else {
                    Box(contentAlignment = Alignment.Center) {
                        Text(
                            stringResource(R.string.onboarding_tag),
                            style = PondTheme.type.wordmarkTag,
                            color = PondTheme.colors.textPrimary,
                            textAlign = TextAlign.Center,
                            modifier = Modifier.testTag("onboarding_tag"),
                        )
                    }
                }
            }
        },
    ) { measurables, constraints ->
        // An x of the kit's frame to px: the stretches between gaps grow by the same factor, the gaps stay.
        val gapsWidth = columnGaps.sumOf { (a, b) -> b - a }
        val stretch = (constraints.maxWidth / density - gapsWidth) / (FRAME_WIDTH - gapsWidth)
        val x = { v: Int ->
            val inGaps = columnGaps.sumOf { (a, b) -> (v.coerceIn(a, b) - a) }
            ((v - inGaps) * stretch + inGaps).dp.roundToPx()
        }
        val y = { v: Int -> v.dp.roundToPx() }
        val placeables = measurables.mapIndexed { i, m ->
            val t = tiles[i]
            // Each tile ends where the next begins, so rounding never opens or closes a gap.
            m.measure(Constraints.fixed(x(t.x + t.w) - x(t.x), y(t.y + t.h) - y(t.y)))
        }
        layout(constraints.maxWidth, y(FRAME_HEIGHT)) {
            placeables.forEachIndexed { i, p -> p.place(x(tiles[i].x), y(tiles[i].y)) }
        }
    }
}
