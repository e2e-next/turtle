import SwiftUI

/// The Feed tab, as the kit's Timeline (4, 4.1, 4.2, 4.4 and the full page): Greyscale/50 behind, the
/// top bar with a new post, the logo (labelled "Feed") and messages, white once the list is scrolled;
/// then the Live Memories row of the people the user follows, Following and Latest in the kit's
/// segmented control, and the posts, 16 apart, a page at a time. Pulled down, the list reads its first
/// page again. A post's comments and share open the kit's sheets; its more button a menu in the
/// Profile More sheet's style; its item, the item's page.
///
/// [vm] belongs to TabModels, so the lists, and where each is scrolled to, outlive a switch of tabs.
struct FeedScreen: View {
    let vm: FeedViewModel
    let onOpenMessages: () -> Void

    @Environment(AppContainer.self) private var container
    /// Whether each list is scrolled from its top, for the top bar's white.
    @State private var scrolled: [FeedTab: Bool] = [:]
    // Each sheet's post stays set while the sheet goes away, so that it keeps its content meanwhile.
    @State private var commentsShown = false
    @State private var commentsFor: String?
    @State private var shareShown = false
    @State private var shareFor: String?
    @State private var shareModel: ShareViewModel?
    @State private var menuShown = false
    @State private var menuFor: String?
    /// The post a memory opens, which Following scrolls to the top.
    @State private var memoryTarget: String?
    /// What the menu's choice opens once the menu has gone: one sheet at a time.
    @State private var afterMenu: (() -> Void)?

    var body: some View {
        let state = vm.state
        // Read here, not only in the sheets' closures: a sheet's content sees the page's state as the
        // page's body last read it, so a post read there alone would still be nil when the sheet comes up.
        let commentsPost = find(commentsFor)
        let sharePost = find(shareFor)
        let menuPost = find(menuFor)
        let shareModel = shareModel
        VStack(spacing: 0) {
            PondLogoTopBar(
                logoLabel: tr("feed", "feed_title"),
                logoTestTag: "feed_title",
                containerColor: scrolled[state.tab] == true ? PondColors.surface : .clear,
                start: AnyView(
                    PondIconButton(
                        icon: Image(decorative: "ic_camera"),
                        contentDescription: tr("feed", "feed_new_post"),
                        // The composer is a page still to come.
                        onClick: {},
                        testTag: "feed_new_post"
                    )
                ),
                end: AnyView(
                    PondIconButton(
                        icon: Image(decorative: "ic_chat"),
                        contentDescription: tr("feed", "feed_messages"),
                        onClick: onOpenMessages,
                        testTag: "feed_messages"
                    )
                )
            )
            ZStack {
                // Each list is its own scroll view, both always there, so that each keeps its exact
                // place across a switch of Following and Latest, as Android's two LazyListStates do. The
                // one not selected is 0 high, which takes it out of the tree (opacity and
                // accessibilityHidden leave a scroll view in it) while its UIScrollView keeps its offset.
                // Across a switch of bottom tabs, the page goes and each list comes back at its top row,
                // kept in the view model.
                ForEach([FeedTab.following, .latest], id: \.self) { tab in
                    let shown = tab == state.tab
                    FeedListView(
                        vm: vm,
                        tab: tab,
                        position: scrollBinding(tab),
                        scrolled: Binding(get: { scrolled[tab] == true }, set: { scrolled[tab] = $0 }),
                        target: tab == .following ? $memoryTarget : .constant(nil),
                        actions: actions
                    )
                    .frame(maxHeight: shown ? .infinity : 0, alignment: .top)
                    .opacity(shown ? 1 : 0)
                    .allowsHitTesting(shown)
                    .zIndex(shown ? 1 : 0)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("feed_refresh")
        }
        .background(PondColors.backgroundMuted.ignoresSafeArea())
        .onAppear { vm.start() }
        .pondBottomSheet(isPresented: $commentsShown) {
            if let post = commentsPost {
                CommentsSheet(
                    post: post,
                    vm: vm.comments(for: post.id),
                    onDismiss: { commentsShown = false },
                    onCommented: { vm.commented(post.id) }
                )
            }
        }
        .pondBottomSheet(isPresented: $shareShown) {
            if let post = sharePost, let shareModel {
                ShareSheet(post: post, vm: shareModel, onDismiss: { shareShown = false })
            }
        }
        .pondBottomSheet(isPresented: $menuShown, onDismiss: {
            afterMenu?()
            afterMenu = nil
        }) {
            if let post = menuPost {
                PostMenu(
                    onDismiss: { menuShown = false },
                    onComments: { closeMenu(then: { openComments(post) }) },
                    onShare: { closeMenu(then: { openShare(post) }) },
                    // TODO(Item): the item's page comes with ui/item/ in a later stage.
                    onItem: post.item.map { _ in { closeMenu(then: {}) } }
                )
            }
        }
    }

    private var actions: PostActions {
        PostActions(
            onComments: openComments,
            onShare: openShare,
            onMore: { post in
                menuFor = post.id
                menuShown = true
            },
            onMemory: openMemory
        )
    }

    private func scrollBinding(_ tab: FeedTab) -> Binding<String?> {
        switch tab {
        case .following: Binding(get: { vm.followingScroll }, set: { vm.followingScroll = $0 })
        case .latest: Binding(get: { vm.latestScroll }, set: { vm.latestScroll = $0 })
        }
    }

    private func find(_ id: String?) -> Post? {
        guard let id else { return nil }
        return vm.state.following.posts.first { $0.id == id } ?? vm.state.latest.posts.first { $0.id == id }
    }

    private func openComments(_ post: Post) {
        commentsFor = post.id
        commentsShown = true
    }

    /// A fresh ShareViewModel each time the sheet opens, so nobody stays chosen.
    private func openShare(_ post: Post) {
        shareModel = ShareViewModel(api: container.api)
        shareFor = post.id
        shareShown = true
    }

    private func closeMenu(then next: @escaping () -> Void) {
        afterMenu = next
        menuShown = false
    }

    /// To the person's newest post in Following: the posts come after the row and the tabs.
    private func openMemory(_ memory: Memory) {
        vm.select(.following)
        guard let post = vm.state.following.posts.first(where: { $0.author.id == memory.author.id }) else { return }
        memoryTarget = post.id
    }
}

/// What a post's buttons and a memory open, the same for both lists.
private struct PostActions {
    let onComments: (Post) -> Void
    let onShare: (Post) -> Void
    let onMore: (Post) -> Void
    let onMemory: (Memory) -> Void
}

/// One of the two lists: the memories row and the tabs, then the posts, a page at a time. Pulled down
/// at its top it reads its first page again; it asks for the next page as its last posts show.
private struct FeedListView: View {
    let vm: FeedViewModel
    @Environment(Navigator.self) private var navigator
    let tab: FeedTab
    @Binding var position: String?
    @Binding var scrolled: Bool
    /// A post to bring to the top, then nil again.
    @Binding var target: String?
    let actions: PostActions

    var body: some View {
        let state = vm.state
        let list = state.list(tab)
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(spacing: 0) {
                    LiveMemories(
                        memories: state.memories,
                        // The composer is a page still to come.
                        onNew: {},
                        onOpen: actions.onMemory
                    )
                    .padding(.top, 16)
                    .id("memories")
                    PondSegmentedTabs(
                        tabs: [
                            SegmentedTab(label: tr("feed", "feed_tab_following"), testTag: "feed_tab_following"),
                            SegmentedTab(label: tr("feed", "feed_tab_latest"), testTag: "feed_tab_latest"),
                        ],
                        selectedIndex: tab == .following ? 0 : 1,
                        onSelect: { vm.select($0 == 0 ? .following : .latest) }
                    )
                    // The kit's 24 between the row and the first post, 8 above the tabs and 16 under them.
                    .padding(.horizontal, 24)
                    .padding(.top, 8)
                    .id("tabs")
                    if list.loading {
                        LoadingState(testTag: "feed_loading")
                            .frame(maxWidth: .infinity)
                            .frame(height: 240)
                            .id("loading")
                    } else if let error = list.error {
                        ErrorState(onRetry: { vm.load() }, testTag: "feed_error", retryTestTag: "feed_retry", message: error.message)
                            .id("error")
                    } else if list.loaded && list.posts.isEmpty {
                        EmptyState(
                            icon: Image(decorative: "ic_home"),
                            title: tr("feed", "feed_empty_title"),
                            testTag: "feed_empty",
                            message: tr("feed", tab == .following ? "feed_empty_following" : "feed_empty_latest")
                        )
                        .id("empty")
                    } else {
                        ForEach(Array(list.posts.enumerated()), id: \.element.id) { index, post in
                            PostCard(
                                post: post,
                                captionOpen: vm.openCaptions.contains(post.id),
                                onCaption: { vm.toggleCaption(post.id) },
                                onLike: { vm.toggleLike(post) },
                                onComments: { actions.onComments(post) },
                                onShare: { actions.onShare(post) },
                                onMore: { actions.onMore(post) },
                                // TODO(Item): the item's page comes with ui/item/ in a later stage, a Route pushed
                                // on the tabs' NavigationStack.
                                onItem: { _ in },
                                onAuthor: { navigator.push(.user(id: post.author.id)) }
                            )
                            .padding(.horizontal, 24)
                            .padding(.top, 16)
                            .onAppear {
                                // Within three rows of the list's end (this post, the next and the footer).
                                if index >= list.posts.count - 2 && vm.state.tab == tab { vm.loadMore() }
                            }
                        }
                        Footer(list: list, onRetry: vm.retryMore)
                            .id("footer")
                    }
                }
                .scrollTargetLayout()
                .onGeometryChange(for: Bool.self, of: { $0.frame(in: .scrollView).minY < 0 }) { scrolled = $0 }
            }
            .scrollPosition(id: $position)
            .refreshable { await vm.refresh() }
            .accessibilityIdentifier("feed_list")
            .onChange(of: target) { _, id in
                // scrollTo lands on the row exactly; a scrollPosition set to it stops short among rows not yet measured.
                guard let id else { return }
                target = nil
                DispatchQueue.main.async {
                    withAnimation { proxy.scrollTo(id, anchor: .top) }
                }
            }
        }
    }
}

/// Under the posts: a spinner while the next page comes, or what to do when it did not.
private struct Footer: View {
    let list: FeedList
    let onRetry: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            if list.loadingMore {
                ProgressView()
                    .progressViewStyle(.circular)
                    .tint(PondColors.primary)
                    .frame(width: 24, height: 24)
                    .accessibilityIdentifier("feed_loading_more")
            } else if list.moreFailed {
                Text(tr("feed", "feed_more_failed"))
                    .pondText(PondType.bodySmall)
                    .foregroundStyle(PondColors.textSecondary)
                    .multilineTextAlignment(.center)
                LinkButton(text: tr("common", "common_retry"), onClick: onRetry, testTag: "feed_more_retry")
                    .padding(.top, 4)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 24)
    }
}

/// A post's more button: the kit's Profile More sheet with comments, share and, when there is one, the item.
private struct PostMenu: View {
    let onDismiss: () -> Void
    let onComments: () -> Void
    let onShare: () -> Void
    let onItem: (() -> Void)?

    var body: some View {
        PondBottomSheet(onDismissRequest: onDismiss, testTag: "feed_post_menu", contentTop: 32, contentBottom: 32) {
            VStack(alignment: .leading, spacing: 16) {
                PondMenuRow(
                    icon: Image(decorative: "ic_chat"),
                    text: tr("feed", "feed_post_comments"),
                    onClick: onComments,
                    testTag: "feed_post_menu_comments"
                )
                PondMenuRow(
                    icon: Image(decorative: "ic_share"),
                    text: tr("feed", "feed_post_share"),
                    onClick: onShare,
                    testTag: "feed_post_menu_share",
                    divider: onItem != nil
                )
                if let onItem {
                    PondMenuRow(
                        icon: Image(decorative: "ic_bag"),
                        text: tr("feed", "feed_post_menu_item"),
                        onClick: onItem,
                        testTag: "feed_post_menu_item",
                        divider: false
                    )
                }
            }
        }
    }
}

