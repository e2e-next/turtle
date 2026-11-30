package io.github.e2e_next.pond.ui.feed

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.e2e_next.pond.data.ApiException
import io.github.e2e_next.pond.data.FeedTab
import io.github.e2e_next.pond.data.PondApi
import io.github.e2e_next.pond.data.Post
import io.github.e2e_next.pond.data.UserLite
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.io.IOException

/** One of the feed's two lists, as far as it has been read. */
data class FeedList(
    val posts: List<Post> = emptyList(),
    /** The cursor of the next page; null once the last page is in. */
    val nextCursor: String? = null,
    /** Whether the first page has come at least once. */
    val loaded: Boolean = false,
    /** The first page is on its way and nothing is shown yet. */
    val loading: Boolean = false,
    /** Pulled down: the first page again, the list staying as it is until it comes. */
    val refreshing: Boolean = false,
    /** A next page is on its way. */
    val loadingMore: Boolean = false,
    /** The first page failed: the server's text, or null for no answer at all. */
    val error: FeedError? = null,
    /** A next page failed. */
    val moreFailed: Boolean = false,
) {
    val canLoadMore: Boolean get() = loaded && nextCursor != null && !loadingMore && !refreshing && !moreFailed
}

data class FeedError(val message: String?)

/** Someone in the Live Memories row: a person the user follows, with the first photo of their newest post. */
data class Memory(val author: UserLite, val cover: String?)

data class FeedState(
    val tab: FeedTab = FeedTab.Following,
    val following: FeedList = FeedList(),
    val latest: FeedList = FeedList(),
) {
    val current: FeedList get() = list(tab)
    fun list(tab: FeedTab): FeedList = if (tab == FeedTab.Following) following else latest

    /** The authors of the Following list in the order they first come, which is newest post first. */
    val memories: List<Memory>
        get() = following.posts.distinctBy { it.author.id }.map { Memory(it.author, it.images.firstOrNull()) }
}

/**
 * The Feed tab: the Following and Latest lists, each read a page at a time (the first page without a
 * cursor, each next one with the cursor the last gave), pulled down to read the first page again, and
 * likes, which change the post at once and then take the server's count.
 */
class FeedViewModel(private val api: PondApi) : ViewModel() {
    private val _state = MutableStateFlow(FeedState())
    val state: StateFlow<FeedState> = _state.asStateFlow()
    private val firstPage = mutableMapOf<FeedTab, Job>()

    init {
        load(FeedTab.Following)
    }

    fun select(tab: FeedTab) {
        _state.update { it.copy(tab = tab) }
        if (!_state.value.list(tab).loaded && firstPage[tab]?.isActive != true) load(tab)
    }

    /** The first page of [tab], from nothing (a spinner) or pulled down (the list stays). */
    fun load(tab: FeedTab = _state.value.tab, pulled: Boolean = false) {
        firstPage[tab]?.cancel()
        edit(tab) { it.copy(loading = !pulled && !it.loaded, refreshing = pulled, error = null, moreFailed = false) }
        firstPage[tab] = viewModelScope.launch {
            try {
                val page = api.feed(tab)
                edit(tab) {
                    FeedList(posts = page.items, nextCursor = page.nextCursor, loaded = true)
                }
            } catch (e: IOException) {
                edit(tab) {
                    // A list already shown stays; only an empty one turns into the error.
                    if (it.loaded) it.copy(loading = false, refreshing = false)
                    else it.copy(loading = false, refreshing = false, error = FeedError(serverMessage(e)))
                }
            }
        }
    }

    fun loadMore() {
        val tab = _state.value.tab
        val list = _state.value.list(tab)
        val cursor = list.nextCursor ?: return
        if (!list.canLoadMore) return
        edit(tab) { it.copy(loadingMore = true) }
        viewModelScope.launch {
            try {
                val page = api.feed(tab, cursor)
                edit(tab) {
                    // A pull that came back meanwhile started the list again; this page belongs to the old one.
                    if (it.nextCursor != cursor) it.copy(loadingMore = false)
                    else it.copy(posts = it.posts + page.items, nextCursor = page.nextCursor, loadingMore = false)
                }
            } catch (_: IOException) {
                edit(tab) { it.copy(loadingMore = false, moreFailed = true) }
            }
        }
    }

    fun retryMore() {
        edit(_state.value.tab) { it.copy(moreFailed = false) }
        loadMore()
    }

    /** Likes or unlikes at once, in both lists, then takes what the server says; puts it back if it fails. */
    fun toggleLike(post: Post) {
        val liked = !post.liked
        val count = (post.likeCount + if (liked) 1 else -1).coerceAtLeast(0)
        editPost(post.id) { it.copy(liked = liked, likeCount = count) }
        viewModelScope.launch {
            try {
                val result = api.likePost(post.id, liked)
                editPost(post.id) { it.copy(liked = result.liked, likeCount = result.likeCount) }
            } catch (_: IOException) {
                editPost(post.id) { it.copy(liked = post.liked, likeCount = post.likeCount) }
            }
        }
    }

    /** A comment was added in the comments sheet: the post's count goes up by one. */
    fun commented(postId: String) {
        editPost(postId) { it.copy(commentCount = it.commentCount + 1) }
    }

    private fun edit(tab: FeedTab, change: (FeedList) -> FeedList) = _state.update {
        if (tab == FeedTab.Following) it.copy(following = change(it.following)) else it.copy(latest = change(it.latest))
    }

    private fun editPost(id: String, change: (Post) -> Post) = _state.update { state ->
        fun FeedList.patched() = copy(posts = posts.map { if (it.id == id) change(it) else it })
        state.copy(following = state.following.patched(), latest = state.latest.patched())
    }

    /** The server's own text; none when there was no answer ([io.github.e2e_next.pond.data.NetworkException]). */
    private fun serverMessage(e: IOException): String? = (e as? ApiException)?.message
}
