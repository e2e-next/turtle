package io.github.e2e_next.pond.ui.market

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavController
import coil3.compose.AsyncImage
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.data.Item
import io.github.e2e_next.pond.ui.ItemRoute
import io.github.e2e_next.pond.ui.components.EmptyState
import io.github.e2e_next.pond.ui.components.ErrorState
import io.github.e2e_next.pond.ui.components.LinkButton
import io.github.e2e_next.pond.ui.components.LoadingState
import io.github.e2e_next.pond.ui.components.PondBadge
import io.github.e2e_next.pond.ui.components.PondChip
import io.github.e2e_next.pond.ui.components.PondSearchField
import io.github.e2e_next.pond.ui.components.PondTopBar
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * The market: every stall's items, composed from the kit's Explore pages. 5.1's white top bar with
 * back and the title; under it, still on white as 4.11 Chat's search row, 5. Explore's search field
 * beside 4.11's 48 square (here Filters, with the kit's count when the sheet has filters on) and the
 * topics as the kit's pills, running to the screen's edge; then, on Greyscale/50, the items two to a
 * row as Explore's Live Memories tiles (radius 12, 148 by 190, the dark gradient with the title in
 * white Caption/Large and the price in white at 70 %), 8 apart. Ten a page, the next as the list
 * nears its end. The search keeps to the items whose title holds what is typed, reading the
 * remaining pages while there is a search.
 */
@Composable
fun MarketScreen(nav: NavController) {
    val container = appContainer()
    val vm: MarketViewModel = viewModel { MarketViewModel(container.api) }
    val state by vm.state.collectAsStateWithLifecycle()
    var sheetOpen by rememberSaveable { mutableStateOf(false) }
    val colors = PondTheme.colors

    // While the sheet is up nothing behind it takes the focus: a hardware key (typing a price) takes
    // the display out of touch mode, and this window would otherwise focus, and highlight, its back button.
    Column(
        Modifier
            .fillMaxSize()
            .background(colors.backgroundMuted)
            .focusProperties { onEnter = { if (sheetOpen) cancelFocusChange() } }
            .focusGroup()
            .screenRoot(),
    ) {
        PondTopBar(
            title = stringResource(R.string.market_title),
            titleTestTag = "market_title",
            onBack = { nav.popBackStack() },
            backTestTag = "market_back",
            containerColor = colors.surface,
        )
        // The search and the topics stay on the top bar's white, as 4.11 Chat's search row does.
        Column(Modifier.fillMaxWidth().background(colors.surface).padding(bottom = PondSpacing.l)) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(PondSpacing.l),
                modifier = Modifier.padding(start = PondSpacing.gutter, end = PondSpacing.gutter, top = PondSpacing.s),
            ) {
                PondSearchField(
                    value = state.query,
                    onValueChange = vm::setQuery,
                    placeholder = stringResource(R.string.market_search),
                    testTag = "market_search",
                    modifier = Modifier.weight(1f),
                )
                FilterButton(count = state.filters.sheetOnlyCount, onClick = { sheetOpen = true })
            }
            TopicPills(
                selected = state.filters.topic,
                onSelect = vm::setTopic,
                modifier = Modifier.padding(top = PondSpacing.l),
            )
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when {
                state.loading -> LoadingState(testTag = "market_loading")
                state.error -> ErrorState(onRetry = vm::reload, testTag = "market_error", retryTestTag = "market_retry")
                state.shown.isEmpty() && !state.loadingMore && state.nextCursor == null -> EmptyState(
                    icon = painterResource(R.drawable.ic_bag),
                    title = stringResource(R.string.market_empty_title),
                    message = stringResource(
                        if (state.query.isNotBlank()) R.string.market_search_empty_message else R.string.market_empty_message,
                    ),
                    actionText = if (state.filters.isEmpty) null else stringResource(R.string.market_clear_filters),
                    onAction = { vm.setFilters(MarketFilters()) },
                    actionTestTag = "market_clear_filters",
                    testTag = "market_empty",
                )
                else -> ItemGrid(state, onMore = vm::loadMore, onOpen = { nav.navigate(ItemRoute(it.id)) })
            }
        }
    }

    if (sheetOpen) {
        FilterSheet(
            initial = state.filters,
            onApply = {
                sheetOpen = false
                vm.setFilters(it)
            },
            onDismiss = { sheetOpen = false },
        )
    }
}

/** 4.11 Chat's square beside its search field: 48, Greyscale/50, a Greyscale/100 line, radius 12. */
@Composable
private fun FilterButton(count: Int, onClick: () -> Unit) {
    val colors = PondTheme.colors
    Box {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .size(PondSpacing.controlHeightSmall)
                .clip(PondTheme.shapes.control)
                .background(colors.surfaceMuted)
                .border(1.dp, colors.border, PondTheme.shapes.control)
                .clickable(role = Role.Button, onClick = onClick)
                .testTag("market_filter"),
        ) {
            Icon(
                painterResource(R.drawable.ic_filter),
                contentDescription = stringResource(R.string.market_filters),
                tint = colors.icon,
                modifier = Modifier.size(24.dp),
            )
        }
        if (count > 0) {
            PondBadge(count, testTag = "market_filter_badge", modifier = Modifier.align(Alignment.TopEnd).offset(6.dp, (-6).dp))
        }
    }
}

/** All and the six topics as the kit's pills, 8 apart, running to the screen's edge. */
@Composable
private fun TopicPills(selected: String?, onSelect: (String?) -> Unit, modifier: Modifier = Modifier) {
    LazyRow(
        horizontalArrangement = Arrangement.spacedBy(PondSpacing.s),
        contentPadding = PaddingValues(horizontal = PondSpacing.gutter),
        modifier = modifier.fillMaxWidth().testTag("market_topics"),
    ) {
        item {
            PondChip(
                text = stringResource(R.string.market_all),
                selected = selected == null,
                onSelectedChange = { onSelect(null) },
                testTag = "market_topic",
            )
        }
        items(Topic.entries) { topic ->
            PondChip(
                text = stringResource(topic.label),
                selected = selected == topic.id,
                onSelectedChange = { on -> onSelect(if (on) topic.id else null) },
                testTag = "market_topic",
            )
        }
    }
}

@Composable
private fun ItemGrid(state: MarketState, onMore: () -> Unit, onOpen: (Item) -> Unit) {
    val grid = rememberLazyGridState()
    val shown = state.shown
    // The next page as the last row nears, and every page while a search is on.
    LaunchedEffect(grid) {
        snapshotFlow { grid.layoutInfo.visibleItemsInfo.lastOrNull()?.index to grid.layoutInfo.totalItemsCount }
            .collect { (last, total) -> if (last != null && last >= total - 4) onMore() }
    }
    LaunchedEffect(state.query, state.nextCursor, state.loadingMore) {
        if (state.query.isNotBlank() && state.nextCursor != null && !state.loadingMore && !state.moreFailed) onMore()
    }
    val bottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    LazyVerticalGrid(
        columns = GridCells.Fixed(2),
        state = grid,
        horizontalArrangement = Arrangement.spacedBy(PondSpacing.s),
        verticalArrangement = Arrangement.spacedBy(PondSpacing.s),
        contentPadding = PaddingValues(start = PondSpacing.gutter, end = PondSpacing.gutter, top = PondSpacing.xl, bottom = PondSpacing.xl + bottom),
        modifier = Modifier.fillMaxSize().testTag("market_list"),
    ) {
        items(shown, key = { it.id }) { item -> ItemTile(item, onClick = { onOpen(item) }) }
        if (state.loadingMore || state.moreFailed) {
            item(span = { GridItemSpan(maxLineSpan) }) {
                Box(Modifier.fillMaxWidth().height(PondSpacing.controlHeight), contentAlignment = Alignment.Center) {
                    if (state.moreFailed) {
                        LinkButton(stringResource(R.string.common_retry), onClick = onMore, testTag = "market_more_retry")
                    } else {
                        CircularProgressIndicator(
                            color = PondTheme.colors.primary,
                            trackColor = PondTheme.colors.primaryContainer,
                            strokeWidth = 3.dp,
                            modifier = Modifier.size(24.dp).testTag("market_loading_more"),
                        )
                    }
                }
            }
        }
    }
}

/** Explore's Live Memories tile: the photo under the kit's gradient, the title and price over it. */
@Composable
private fun ItemTile(item: Item, onClick: () -> Unit) {
    val colors = PondTheme.colors
    val resources = LocalResources.current
    val price = price(resources, item.price)
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .aspectRatio(148f / 190f)
            .clip(PondTheme.shapes.control)
            .background(colors.imagePlaceholder)
            .clickable(onClick = onClick)
            .testTag("market_item"),
    ) {
        AsyncImage(
            model = appContainer().api.imageUrl(item.image),
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier.matchParentSize(),
        )
        Box(
            Modifier
                .matchParentSize()
                .background(Brush.verticalGradient(listOf(colors.shadow.copy(alpha = 0f), colors.shadow.copy(alpha = 0.70f)))),
        )
        Column(
            verticalArrangement = Arrangement.spacedBy(4.dp),
            modifier = Modifier.align(Alignment.BottomStart).padding(12.dp),
        ) {
            Text(
                item.title,
                style = PondTheme.type.captionLarge,
                color = colors.onPrimary,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.testTag("market_item_title"),
            )
            Text(
                if (item.stock > 0) price else stringResource(R.string.market_price_sold_out, price),
                style = PondTheme.type.textSmall,
                color = colors.onPrimary.copy(alpha = 0.70f),
                maxLines = 1,
                modifier = Modifier.testTag("market_item_price"),
            )
        }
    }
}
