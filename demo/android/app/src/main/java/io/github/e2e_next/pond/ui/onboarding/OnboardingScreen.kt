package io.github.e2e_next.pond.ui.onboarding

import androidx.annotation.StringRes
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.ui.components.LinkButton
import io.github.e2e_next.pond.ui.components.PondWordmark
import io.github.e2e_next.pond.ui.components.PrimaryButton
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlin.math.abs

private class OnboardingPage(val image: String, @StringRes val title: Int, @StringRes val body: Int)

private val pages = listOf(
    OnboardingPage("/images/onboarding-1.webp", R.string.onboarding_title_1, R.string.onboarding_body_1),
    OnboardingPage("/images/onboarding-2.webp", R.string.onboarding_title_2, R.string.onboarding_body_2),
    OnboardingPage("/images/onboarding-3.webp", R.string.onboarding_title_3, R.string.onboarding_body_3),
)

/**
 * A drag turns the page only once it has crossed this share of the width; a fast short fling does not.
 * Kept on purpose for turtle to show a swipe's distance (demo/TRAITS.md).
 */
private const val TURN_THRESHOLD = 0.6f

/** First launch: three pages swiped sideways, then sign in. Follows the kit's Onboarding (4:101). */
@Composable
fun OnboardingScreen(onDone: () -> Unit) {
    val store = appContainer().store
    val scope = rememberCoroutineScope()
    val pagerState = rememberPagerState { pages.size }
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
            .screenRoot(),
    ) {
        PondWordmark(
            testTag = "onboarding_logo",
            logoSize = 28.dp,
            style = PondTheme.type.heading4,
            modifier = Modifier.padding(top = 20.dp, bottom = 20.dp),
        )
        HorizontalPager(
            state = pagerState,
            userScrollEnabled = false,
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .distanceOnlySwipe(pagerState, scope)
                .testTag("onboarding_pager"),
        ) { index -> OnboardingPageContent(pages[index]) }

        PageDots(current = pagerState.currentPage, count = pages.size)

        Column(Modifier.padding(horizontal = PondSpacing.gutter).padding(top = PondSpacing.xl, bottom = PondSpacing.l)) {
            PrimaryButton(
                text = stringResource(R.string.onboarding_start),
                onClick = finish,
                testTag = "onboarding_start",
            )
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.Center,
                modifier = Modifier.fillMaxWidth().padding(top = PondSpacing.l),
            ) {
                Text(
                    stringResource(R.string.onboarding_have_account),
                    style = PondTheme.type.bodyMedium,
                    color = PondTheme.colors.textSecondary,
                )
                LinkButton(text = stringResource(R.string.onboarding_sign_in), onClick = finish, testTag = "onboarding_sign_in")
            }
        }
    }
}

@Composable
private fun OnboardingPageContent(page: OnboardingPage) {
    val api = appContainer().api
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = Modifier.fillMaxSize().padding(horizontal = PondSpacing.gutter),
    ) {
        Box(
            contentAlignment = Alignment.Center,
            // The kit's collage is near square on a short iPhone; on Android's taller screens the
            // picture goes up to 4:5 and gives way on short ones.
            modifier = Modifier
                .weight(1f, fill = false)
                .aspectRatio(0.8f)
                .fillMaxWidth()
                .clip(PondTheme.shapes.card)
                .background(PondTheme.colors.primaryContainer)
                .testTag("onboarding_image"),
        ) {
            // Shown until the image arrives, and when the server is not there.
            Image(
                painterResource(R.drawable.ic_pond_logo),
                contentDescription = null,
                modifier = Modifier.size(96.dp),
            )
            AsyncImage(
                model = api.imageUrl(page.image),
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        }
        Spacer(Modifier.height(PondSpacing.xxl))
        Text(
            stringResource(page.title),
            style = PondTheme.type.heading2,
            color = PondTheme.colors.textPrimary,
            textAlign = TextAlign.Center,
            modifier = Modifier.testTag("onboarding_title"),
        )
        Spacer(Modifier.height(PondSpacing.m))
        Text(
            stringResource(page.body),
            style = PondTheme.type.bodyMedium,
            color = PondTheme.colors.textSecondary,
            textAlign = TextAlign.Center,
            minLines = 2,
            modifier = Modifier.testTag("onboarding_body"),
        )
        Spacer(Modifier.height(PondSpacing.xl))
    }
}

@Composable
private fun PageDots(current: Int, count: Int) {
    val description = stringResource(R.string.onboarding_page_of, current + 1, count)
    Row(
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
        // One node for the row, "Page 1 of 3": the dots themselves are only drawing.
        modifier = Modifier.testTag("onboarding_dots").clearAndSetSemantics { contentDescription = description },
    ) {
        repeat(count) { index ->
            val active = index == current
            Box(
                Modifier
                    .size(width = if (active) 24.dp else 8.dp, height = 8.dp)
                    .clip(PondTheme.shapes.pill)
                    .background(if (active) PondTheme.colors.primary else PondTheme.colors.border),
            )
        }
    }
}

/**
 * The pager follows the finger; on release it turns one page only when the drag crossed
 * [TURN_THRESHOLD] of the width, whatever the speed, and otherwise springs back.
 */
private fun Modifier.distanceOnlySwipe(state: PagerState, scope: CoroutineScope): Modifier = pointerInput(state) {
    var startPage = 0
    fun settle() {
        val moved = state.currentPage + state.currentPageOffsetFraction - startPage
        val target = when {
            moved >= TURN_THRESHOLD -> startPage + 1
            moved <= -TURN_THRESHOLD -> startPage - 1
            else -> startPage
        }.coerceIn(0, state.pageCount - 1)
        scope.launch { state.animateScrollToPage(target) }
    }
    detectHorizontalDragGestures(
        onDragStart = { startPage = state.currentPage },
        onDragEnd = { settle() },
        onDragCancel = { settle() },
        onHorizontalDrag = { change, dragAmount ->
            // At most one page either way from where the drag began.
            val moved = state.currentPage + state.currentPageOffsetFraction - startPage
            if (abs(moved) < 1f || (moved > 0) != (dragAmount < 0)) {
                change.consume()
                state.dispatchRawDelta(-dragAmount)
            }
        },
    )
}
