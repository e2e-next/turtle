import Foundation
import Observation

/// One of the feed's two lists, as far as it has been read.
struct FeedList {
    var posts: [Post] = []
    /// The cursor of the next page; nil once the last page is in.
    var nextCursor: String? = nil
    /// Whether the first page has come at least once.
    var loaded = false
    /// The first page is on its way and nothing is shown yet.
    var loading = false
    /// Pulled down: the first page again, the list staying as it is until it comes.
    var refreshing = false
    /// A next page is on its way.
    var loadingMore = false
    /// The first page failed: the server's text, or nil for no answer at all.
    var error: FeedError? = nil
    /// A next page failed.
    var moreFailed = false

    var canLoadMore: Bool { loaded && nextCursor != nil && !loadingMore && !refreshing && !moreFailed }
}

struct FeedError {
    let message: String?
}

/// Someone in the Live Memories row: a person the user follows, with the first photo of their newest post.
struct Memory {
    let author: UserLite
    let cover: String?
}

struct FeedState {
    var tab: FeedTab = .following
    var following = FeedList()
    var latest = FeedList()

    var current: FeedList { list(tab) }

    func list(_ tab: FeedTab) -> FeedList { tab == .following ? following : latest }

    /// The authors of the Following list in the order they first come, which is newest post first.
    var memories: [Memory] {
        var seen = Set<String>()
        return following.posts.compactMap { post in
            guard seen.insert(post.author.id).inserted else { return nil }
            return Memory(author: post.author, cover: post.images.first)
        }
    }
}

/// The Feed tab: the Following and Latest lists, each read a page at a time (the first page without a
/// cursor, each next one with the cursor the last gave), pulled down to read the first page again, and
/// likes, which change the post at once and then take the server's count.
///
/// Owned by TabModels, so it outlives a switch to another tab; it reads its first page when the page
/// first shows (start()), as Android's is made then. Each list's scroll place is kept here too.
@Observable
@MainActor
final class FeedViewModel {
    private(set) var state = FeedState()
    /// The id of the row at the top of each list, as `scrollPosition(id:)` keeps it.
    var followingScroll: String?
    var latestScroll: String?
    /// The posts whose caption is open to the whole text.
    private(set) var openCaptions: Set<String> = []

    private let api: PondApi
    @ObservationIgnored private var started = false
    @ObservationIgnored private var firstPage: [FeedTab: Task<Void, Never>] = [:]
    /// Each post's comments, kept while the tab lives, as Android keys a CommentsViewModel per post.
    @ObservationIgnored private var commentModels: [String: CommentsViewModel] = [:]

    init(api: PondApi) {
        self.api = api
    }

    /// The page showed: the first time, it reads Following's first page.
    func start() {
        if started { return }
        started = true
        load(.following)
    }

    func select(_ tab: FeedTab) {
        state.tab = tab
        let list = state.list(tab)
        if !list.loaded && !list.loading && !list.refreshing { load(tab) }
    }

    /// The first page of [tab], from nothing (a spinner) or pulled down (the list stays). The task is
    /// done when the page has come or failed.
    @discardableResult
    func load(_ tab: FeedTab? = nil, pulled: Bool = false) -> Task<Void, Never> {
        let tab = tab ?? state.tab
        firstPage[tab]?.cancel()
        edit(tab) { list in
            list.loading = !pulled && !list.loaded
            list.refreshing = pulled
            list.error = nil
            list.moreFailed = false
        }
        let task = Task {
            do {
                let page = try await api.feed(tab: tab)
                if Task.isCancelled { return }
                edit(tab) { $0 = FeedList(posts: page.items, nextCursor: page.nextCursor, loaded: true) }
            } catch {
                if Task.isCancelled { return }
                edit(tab) { list in
                    // A list already shown stays; only an empty one turns into the error.
                    list.loading = false
                    list.refreshing = false
                    if !list.loaded { list.error = FeedError(message: (error as? ApiError)?.message) }
                }
            }
        }
        firstPage[tab] = task
        return task
    }

    /// Pulled down: the current list's first page again, done when it has come.
    func refresh() async {
        await load(pulled: true).value
    }

    func loadMore() {
        let tab = state.tab
        let list = state.list(tab)
        guard let cursor = list.nextCursor, list.canLoadMore else { return }
        edit(tab) { $0.loadingMore = true }
        Task {
            do {
                let page = try await api.feed(tab: tab, cursor: cursor)
                edit(tab) { list in
                    list.loadingMore = false
                    // A pull that came back meanwhile started the list again; this page belongs to the old one.
                    if list.nextCursor == cursor {
                        list.posts += page.items
                        list.nextCursor = page.nextCursor
                    }
                }
            } catch {
                edit(tab) { list in
                    list.loadingMore = false
                    list.moreFailed = true
                }
            }
        }
    }

    func retryMore() {
        edit(state.tab) { $0.moreFailed = false }
        loadMore()
    }

    /// Likes or unlikes at once, in both lists, then takes what the server says; puts it back if it fails.
    func toggleLike(_ post: Post) {
        let liked = !post.liked
        let count = max(0, post.likeCount + (liked ? 1 : -1))
        editPost(post.id) { $0.with(liked: liked, likeCount: count) }
        Task {
            do {
                let result = try await api.likePost(postId: post.id, liked: liked)
                editPost(post.id) { $0.with(liked: result.liked, likeCount: result.likeCount) }
            } catch {
                editPost(post.id) { $0.with(liked: post.liked, likeCount: post.likeCount) }
            }
        }
    }

    /// A comment was added in the comments sheet: the post's count goes up by one.
    func commented(_ postId: String) {
        editPost(postId) { $0.with(commentCount: $0.commentCount + 1) }
    }

    /// Opens a post's caption to the whole text, or shuts it again.
    func toggleCaption(_ postId: String) {
        if openCaptions.contains(postId) { openCaptions.remove(postId) } else { openCaptions.insert(postId) }
    }

    /// The comments of [postId], the same each time its sheet opens.
    func comments(for postId: String) -> CommentsViewModel {
        if let model = commentModels[postId] { return model }
        let model = CommentsViewModel(api: api, postId: postId)
        commentModels[postId] = model
        return model
    }

    private func edit(_ tab: FeedTab, _ change: (inout FeedList) -> Void) {
        if tab == .following { change(&state.following) } else { change(&state.latest) }
    }

    private func editPost(_ id: String, _ change: (Post) -> Post) {
        func patched(_ list: inout FeedList) {
            list.posts = list.posts.map { $0.id == id ? change($0) : $0 }
        }
        patched(&state.following)
        patched(&state.latest)
    }
}

private extension Post {
    /// The post with these fields changed, as Kotlin's copy().
    func with(liked: Bool? = nil, likeCount: Int? = nil, commentCount: Int? = nil) -> Post {
        Post(
            id: id,
            author: author,
            text: text,
            images: images,
            topic: topic,
            liked: liked ?? self.liked,
            likeCount: likeCount ?? self.likeCount,
            commentCount: commentCount ?? self.commentCount,
            createdAt: createdAt,
            item: item
        )
    }
}
