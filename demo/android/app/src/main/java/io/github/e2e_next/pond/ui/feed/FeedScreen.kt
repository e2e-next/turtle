package io.github.e2e_next.pond.ui.feed

import androidx.compose.foundation.background
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.PullToRefreshDefaults
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavController
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.data.FeedTab
import io.github.e2e_next.pond.data.Post
import io.github.e2e_next.pond.ui.ItemRoute
import io.github.e2e_next.pond.ui.UserRoute
import io.github.e2e_next.pond.ui.components.EmptyState
import io.github.e2e_next.pond.ui.components.ErrorState
import io.github.e2e_next.pond.ui.components.LinkButton
import io.github.e2e_next.pond.ui.components.LoadingState
import io.github.e2e_next.pond.ui.components.PondBottomSheet
import io.github.e2e_next.pond.ui.components.PondIconButton
import io.github.e2e_next.pond.ui.components.PondLogoTopBar
import io.github.e2e_next.pond.ui.components.PondMenuRow
import io.github.e2e_next.pond.ui.components.PondSegmentedTabs
import io.github.e2e_next.pond.ui.components.SegmentedTab
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.theme.PondTheme
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.launch

/**
 * The Feed tab, as the kit's Timeline (4, 4.1, 4.2, 4.4 and the full page): Greyscale/50 behind, the
 * top bar with a new post, the logo (labelled "Feed") and messages, white once the list is scrolled;
 * then the Live Memories row of the people the user follows, Following and Latest in the kit's
 * segmented control, and the posts, 16 apart, a page at a time. Pulled down, the list reads its first
 * page again. A post's comments and share open the kit's sheets; its more button a menu in the
 * Profile More sheet's style; its item, the item's page.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FeedScreen(nav: NavController, onOpenMessages: () -> Unit) {
    val api = appContainer().api
    val vm: FeedViewModel = viewModel { FeedViewModel(api) }
    val state by vm.state.collectAsStateWithLifecycle()
    val followingList = rememberLazyListState()
    val latestList = rememberLazyListState()
    val listState = if (state.tab == FeedTab.Following) followingList else latestList
    val scope = rememberCoroutineScope()

    var commentsFor by rememberSaveable { mutableStateOf<String?>(null) }
    var shareFor by rememberSaveable { mutableStateOf<String?>(null) }
    var shareOpening by rememberSaveable { mutableIntStateOf(0) }
    var menuFor by rememberSaveable { mutableStateOf<String?>(null) }
    fun find(id: String?): Post? = id?.let { wanted ->
        state.following.posts.firstOrNull { it.id == wanted } ?: state.latest.posts.firstOrNull { it.id == wanted }
    }
    fun openShare(post: Post) {
        shareOpening++
        shareFor = post.id
    }

    val scrolled by remember(listState) {
        derivedStateOf { listState.firstVisibleItemIndex > 0 || listState.firstVisibleItemScrollOffset > 0 }
    }
    LoadMoreNearEnd(listState, state.tab) { vm.loadMore() }

    // While a sheet is up, nothing behind it takes the focus: a hardware key (ENTER in the comment
    // field) takes the whole display out of touch mode, and this window would otherwise focus, and
    // highlight, its first button.
    val sheetOpen = commentsFor != null || shareFor != null || menuFor != null
    Column(
        Modifier
            .fillMaxSize()
            .background(PondTheme.colors.backgroundMuted)
            .focusProperties { onEnter = { if (sheetOpen) cancelFocusChange() } }
            .focusGroup()
            .screenRoot(),
    ) {
        PondLogoTopBar(
            logoLabel = stringResource(R.string.feed_title),
            logoTestTag = "feed_title",
            containerColor = if (scrolled) PondTheme.colors.surface else Color.Transparent,
            start = {
                PondIconButton(
                    icon = painterResource(R.drawable.ic_camera),
                    contentDescription = stringResource(R.string.feed_new_post),
                    // The composer is a page still to come.
                    onClick = {},
                    testTag = "feed_new_post",
                )
            },
            end = {
                PondIconButton(
                    icon = painterResource(R.drawable.ic_chat),
                    contentDescription = stringResource(R.string.feed_messages),
                    onClick = onOpenMessages,
                    testTag = "feed_messages",
                )
            },
        )
        val current = state.current
        val pull = rememberPullToRefreshState()
        PullToRefreshBox(
            isRefreshing = current.refreshing,
            onRefresh = { vm.load(pulled = true) },
            state = pull,
            indicator = {
                PullToRefreshDefaults.Indicator(
                    state = pull,
                    isRefreshing = current.refreshing,
                    containerColor = PondTheme.colors.surface,
                    color = PondTheme.colors.primary,
                    modifier = Modifier.align(Alignment.TopCenter),
                )
            },
            modifier = Modifier.weight(1f).fillMaxWidth().testTag("feed_refresh"),
        ) {
            LazyColumn(state = listState, modifier = Modifier.fillMaxSize().testTag("feed_list")) {
                item(key = "memories") {
                    LiveMemories(
                        memories = state.memories,
                        // The composer is a page still to come.
                        onNew = {},
                        onOpen = { memory ->
                            // To the person's newest post in Following: the posts come after the row and the tabs.
                            vm.select(FeedTab.Following)
                            val index = state.following.posts.indexOfFirst { it.author.id == memory.author.id }
                            if (index >= 0) scope.launch { followingList.animateScrollToItem(index + HEADER_ITEMS) }
                        },
                        modifier = Modifier.padding(top = 16.dp),
                    )
                }
                item(key = "tabs") {
                    PondSegmentedTabs(
                        tabs = listOf(
                            SegmentedTab(stringResource(R.string.feed_tab_following), testTag = "feed_tab_following"),
                            SegmentedTab(stringResource(R.string.feed_tab_latest), testTag = "feed_tab_latest"),
                        ),
                        selectedIndex = state.tab.ordinal,
                        onSelect = { vm.select(FeedTab.entries[it]) },
                        // The kit's 24 between the row and the first post, 8 above the tabs and 16 under them.
                        modifier = Modifier.padding(start = 24.dp, end = 24.dp, top = 8.dp),
                    )
                }
                when {
                    current.loading -> item(key = "loading") {
                        Box(Modifier.fillMaxWidth().height(240.dp)) { LoadingState(testTag = "feed_loading") }
                    }
                    current.error != null -> item(key = "error") {
                        ErrorState(
                            onRetry = { vm.load() },
                            testTag = "feed_error",
                            retryTestTag = "feed_retry",
                            message = current.error.message,
                        )
                    }
                    current.loaded && current.posts.isEmpty() -> item(key = "empty") {
                        EmptyState(
                            icon = painterResource(R.drawable.ic_home),
                            title = stringResource(R.string.feed_empty_title),
                            message = stringResource(
                                if (state.tab == FeedTab.Following) R.string.feed_empty_following else R.string.feed_empty_latest,
                            ),
                            testTag = "feed_empty",
                        )
                    }
                    else -> {
                        items(current.posts, key = { it.id }) { post ->
                            PostCard(
                                post = post,
                                onLike = { vm.toggleLike(post) },
                                onComments = { commentsFor = post.id },
                                onShare = { openShare(post) },
                                onMore = { menuFor = post.id },
                                onItem = { item -> nav.navigate(ItemRoute(item.id)) },
                                onAuthor = { nav.navigate(UserRoute(post.author.id)) },
                                modifier = Modifier.padding(start = 24.dp, end = 24.dp, top = 16.dp),
                            )
                        }
                        item(key = "footer") { Footer(current, onRetry = vm::retryMore) }
                    }
                }
            }
        }
    }

    find(commentsFor)?.let { post ->
        CommentsSheet(post, onDismiss = { commentsFor = null }, onCommented = { vm.commented(post.id) })
    }
    find(shareFor)?.let { post ->
        ShareSheet(post, opening = shareOpening, onDismiss = { shareFor = null })
    }
    find(menuFor)?.let { post ->
        PostMenu(
            onDismiss = { menuFor = null },
            onComments = { menuFor = null; commentsFor = post.id },
            onShare = { menuFor = null; openShare(post) },
            onItem = post.item?.let { item -> { menuFor = null; nav.navigate(ItemRoute(item.id)) } },
        )
    }
}

/** The memories row and the tabs come before the posts in the list. */
private const val HEADER_ITEMS = 2

/** Asks for the next page when the list is within three items of its end. */
@Composable
private fun LoadMoreNearEnd(list: LazyListState, tab: FeedTab, loadMore: () -> Unit) {
    LaunchedEffect(list, tab) {
        snapshotFlow {
            val info = list.layoutInfo
            val last = info.visibleItemsInfo.lastOrNull()?.index ?: 0
            info.totalItemsCount > HEADER_ITEMS + 1 && last >= info.totalItemsCount - 3
        }
            .distinctUntilChanged()
            .filter { it }
            .collect { loadMore() }
    }
}

/** Under the posts: a spinner while the next page comes, or what to do when it did not. */
@Composable
private fun Footer(list: FeedList, onRetry: () -> Unit) {
    Box(Modifier.fillMaxWidth().padding(vertical = 24.dp), contentAlignment = Alignment.Center) {
        when {
            list.loadingMore -> CircularProgressIndicator(
                color = PondTheme.colors.primary,
                trackColor = PondTheme.colors.primaryContainer,
                strokeWidth = 3.dp,
                modifier = Modifier.size(24.dp).testTag("feed_loading_more"),
            )
            list.moreFailed -> Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(
                    stringResource(R.string.feed_more_failed),
                    style = PondTheme.type.bodySmall,
                    color = PondTheme.colors.textSecondary,
                    textAlign = TextAlign.Center,
                )
                LinkButton(
                    text = stringResource(R.string.common_retry),
                    onClick = onRetry,
                    testTag = "feed_more_retry",
                    modifier = Modifier.padding(top = 4.dp),
                )
            }
        }
    }
}

/** A post's more button: the kit's Profile More sheet with comments, share and, when there is one, the item. */
@Composable
private fun PostMenu(onDismiss: () -> Unit, onComments: () -> Unit, onShare: () -> Unit, onItem: (() -> Unit)?) {
    PondBottomSheet(onDismissRequest = onDismiss, testTag = "feed_post_menu", contentTop = 32.dp, contentBottom = 32.dp) {
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            PondMenuRow(
                icon = painterResource(R.drawable.ic_chat),
                text = stringResource(R.string.feed_post_comments),
                onClick = onComments,
                testTag = "feed_post_menu_comments",
            )
            PondMenuRow(
                icon = painterResource(R.drawable.ic_share),
                text = stringResource(R.string.feed_post_share),
                onClick = onShare,
                testTag = "feed_post_menu_share",
                divider = onItem != null,
            )
            if (onItem != null) {
                PondMenuRow(
                    icon = painterResource(R.drawable.ic_bag),
                    text = stringResource(R.string.feed_post_menu_item),
                    onClick = onItem,
                    testTag = "feed_post_menu_item",
                    divider = false,
                )
            }
        }
    }
}
