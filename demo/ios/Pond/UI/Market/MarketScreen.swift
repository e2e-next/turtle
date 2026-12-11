import SwiftUI

/// The market: every stall's items, composed from the kit's Explore pages. 5.1's white top bar with
/// back and the title; under it, still on white and 16 below as 4.11 Chat's search row, 5. Explore's
/// search field beside 4.11's 48 square (here Filters, with the kit's count when the sheet has filters
/// on) and the topics as the kit's pills, running to the screen's edge; then, on Greyscale/50, the
/// items two to a row as Explore's Live Memories tiles (radius 12, 148 by 190, the dark gradient with
/// the title in one line of white Caption/Large and the price in white at 70 %), 8 apart. Ten a page,
/// the next as the list nears its end. The search keeps to the items whose title holds what is typed,
/// reading the remaining pages while there is a search. Empty and failing, the whole page is the
/// kit's 3.4 Password Changed (PageEmptyState); loading, the tiles before their photos come.
///
/// A page above the tabs (Route.market) with a view model of its own, made as the page first shows.
struct MarketScreen: View {
    @Environment(AppContainer.self) private var container
    @State private var vm: MarketViewModel?

    var body: some View {
        Group {
            if let vm {
                MarketPage(vm: vm)
            } else {
                PondColors.backgroundMuted.ignoresSafeArea()
            }
        }
        .onAppear {
            if vm == nil { vm = MarketViewModel(api: container.api) }
        }
    }
}

private struct MarketPage: View {
    let vm: MarketViewModel

    @Environment(Navigator.self) private var navigator
    @State private var sheetOpen = false

    var body: some View {
        let state = vm.state
        VStack(spacing: 0) {
            PondTopBar(
                title: tr("market", "market_title"),
                titleTestTag: "market_title",
                onBack: { navigator.pop() },
                backTestTag: "market_back",
                containerColor: PondColors.surface
            )
            // The search and the topics stay on the top bar's white, as 4.11 Chat's search row does.
            VStack(spacing: 0) {
                HStack(spacing: PondSpacing.l) {
                    PondSearchField(
                        value: state.query,
                        onValueChange: { vm.setQuery($0) },
                        placeholder: tr("market", "market_search"),
                        testTag: "market_search"
                    )
                    FilterButton(count: state.filters.sheetOnlyCount, onClick: {
                        dismissKeyboard()
                        sheetOpen = true
                    })
                }
                .padding(.horizontal, PondSpacing.gutter)
                .padding(.top, PondSpacing.l)
                TopicPills(selected: state.filters.topic, onSelect: { vm.setTopic($0) })
                    .padding(.top, PondSpacing.l)
            }
            .padding(.bottom, PondSpacing.l)
            .background(PondColors.surface)
            ZStack {
                if state.loading {
                    LoadingTiles()
                } else if state.error {
                    PageErrorState(onRetry: { vm.reload() }, testTag: "market_error", retryTestTag: "market_retry")
                } else if state.shown.isEmpty && !state.loadingMore && state.nextCursor == nil {
                    PageEmptyState(
                        icon: Image(decorative: "ic_bag"),
                        title: tr("market", "market_empty_title"),
                        testTag: "market_empty",
                        message: tr("market", state.query.trimmingCharacters(in: .whitespaces).isEmpty
                            ? "market_empty_message" : "market_search_empty_message"),
                        actionText: state.filters.isEmpty ? nil : tr("market", "market_clear_filters"),
                        onAction: { vm.setFilters(MarketFilters()) },
                        actionTestTag: "market_clear_filters"
                    )
                } else {
                    // A new grid for each new list, at its top: one kept from the last list would hold its
                    // place and could start near the end, reading the next page unasked.
                    ItemGrid(
                        state: state,
                        onMore: { vm.loadMore() },
                        onOpen: { navigator.push(.item(id: $0.id)) }
                    )
                    .id(state.reloads)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .background(PondColors.backgroundMuted.ignoresSafeArea())
        .pondBottomSheet(isPresented: $sheetOpen) {
            FilterSheet(
                initial: state.filters,
                onApply: {
                    sheetOpen = false
                    vm.setFilters($0)
                },
                onDismiss: { sheetOpen = false }
            )
        }
    }
}

/// 4.11 Chat's square beside its search field: 48, Greyscale/50, a Greyscale/100 line, radius 12.
private struct FilterButton: View {
    let count: Int
    let onClick: () -> Void

    var body: some View {
        ZStack(alignment: .topTrailing) {
            Button(action: onClick) {
                Image(decorative: "ic_filter")
                    .renderingMode(.template)
                    .resizable()
                    .foregroundStyle(PondColors.icon)
                    .frame(width: 24, height: 24)
                    .frame(width: PondSpacing.controlHeightSmall, height: PondSpacing.controlHeightSmall)
                    .background(PondShapes.rounded(PondShapes.control).fill(PondColors.surfaceMuted))
                    .overlay(PondShapes.rounded(PondShapes.control).strokeBorder(PondColors.border, lineWidth: 1))
                    .contentShape(PondShapes.rounded(PondShapes.control))
            }
            .buttonStyle(PondPressStyle())
            .accessibilityLabel(tr("market", "market_filters"))
            .accessibilityIdentifier("market_filter")
            if count > 0 {
                PondBadge(count: count, testTag: "market_filter_badge")
                    .offset(x: 6, y: -6)
            }
        }
    }
}

/// All and the six topics as the kit's pills, 8 apart, running to the screen's edge.
private struct TopicPills: View {
    let selected: String?
    let onSelect: (String?) -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: PondSpacing.s) {
                PondChip(
                    text: tr("market", "market_all"),
                    selected: selected == nil,
                    onSelectedChange: { _ in onSelect(nil) },
                    testTag: "market_topic"
                )
                ForEach(Topic.allCases, id: \.self) { topic in
                    PondChip(
                        text: topic.label,
                        selected: selected == topic.id,
                        onSelectedChange: { on in onSelect(on ? topic.id : nil) },
                        testTag: "market_topic"
                    )
                }
            }
            .padding(.horizontal, PondSpacing.gutter)
        }
        .accessibilityIdentifier("market_topics")
    }
}

private struct ItemGrid: View {
    let state: MarketState
    let onMore: () -> Void
    let onOpen: (Item) -> Void

    /// What decides that a search reads the next page.
    private struct SearchKey: Equatable {
        let query: String
        let nextCursor: String?
        let loadingMore: Bool
    }

    var body: some View {
        let shown = state.shown
        TileGrid(testTag: "market_list") { tileHeight, viewportHeight in
            ForEach(Array(shown.enumerated()), id: \.element.id) { index, item in
                ItemTile(item: item, height: tileHeight, onClick: { onOpen(item) })
                    // The next page as one of the last four tiles comes into sight.
                    .modifier(LoadMoreWhenInSight(active: index >= shown.count - 4, viewportHeight: viewportHeight, loadMore: onMore))
            }
            if !state.moreFailed && state.loadingMore {
                // The next page's first row, as tiles whose photos have not come yet.
                ForEach(0 ..< 2, id: \.self) { _ in
                    PlaceholderTile(height: tileHeight)
                        .accessibilityElement()
                        .accessibilityIdentifier("market_loading_more")
                }
            }
        } footer: {
            if state.moreFailed {
                LinkButton(text: tr("common", "common_retry"), onClick: onMore, testTag: "market_more_retry")
                    .frame(maxWidth: .infinity)
                    .frame(height: PondSpacing.controlHeight)
            }
        }
        // Every page while a search is on.
        .onChange(of: SearchKey(query: state.query, nextCursor: state.nextCursor, loadingMore: state.loadingMore), initial: true) { _, _ in
            if !state.query.trimmingCharacters(in: .whitespaces).isEmpty && state.nextCursor != nil && !state.loadingMore && !state.moreFailed {
                onMore()
            }
        }
    }
}

/// Asks for the next page once [active] content shows within the list's height.
private struct LoadMoreWhenInSight: ViewModifier {
    let active: Bool
    let viewportHeight: CGFloat
    let loadMore: () -> Void

    func body(content: Content) -> some View {
        if active {
            content.onGeometryChange(for: Bool.self, of: { $0.frame(in: .scrollView).minY < viewportHeight }) { inSight in
                if inSight { loadMore() }
            }
        } else {
            content
        }
    }
}

/// Two tiles to a row, 8 apart, between the 24 margins, every tile the same height: the kit's 148:190
/// of the column's width, worked out once, so that the two tiles of a row end on the same point. The
/// list runs on under the home indicator.
private struct TileGrid<Content: View, Footer: View>: View {
    let testTag: String?
    var scrollEnabled = true
    @ViewBuilder let content: (_ tileHeight: CGFloat, _ viewportHeight: CGFloat) -> Content
    @ViewBuilder var footer: () -> Footer

    var body: some View {
        GeometryReader { proxy in
            let tileHeight = (proxy.size.width - PondSpacing.gutter * 2 - PondSpacing.s) / 2 * (190 / 148)
            ScrollView {
                VStack(spacing: PondSpacing.s) {
                    LazyVGrid(
                        columns: [GridItem(.flexible(), spacing: PondSpacing.s), GridItem(.flexible())],
                        spacing: PondSpacing.s
                    ) {
                        content(tileHeight, proxy.size.height)
                    }
                    footer()
                }
                .padding(EdgeInsets(top: PondSpacing.xl, leading: PondSpacing.gutter, bottom: PondSpacing.xl, trailing: PondSpacing.gutter))
            }
            .scrollDisabled(!scrollEnabled)
            .tagIf(testTag)
        }
    }
}

extension TileGrid where Footer == EmptyView {
    init(testTag: String?, scrollEnabled: Bool = true, @ViewBuilder content: @escaping (_ tileHeight: CGFloat, _ viewportHeight: CGFloat) -> Content) {
        self.init(testTag: testTag, scrollEnabled: scrollEnabled, content: content, footer: { EmptyView() })
    }
}

/// The first page on its way: the grid's tiles as they are before their photos come, the kit's
/// Gray at 50 % in the tile's shape, breathing slowly. The kit has no loader; this is its tile, empty.
private struct LoadingTiles: View {
    var body: some View {
        // One element, as Android's grid with its label: the tiles inside are not in the tree.
        TileGrid(testTag: nil, scrollEnabled: false) { tileHeight, _ in
            ForEach(0 ..< 6, id: \.self) { _ in PlaceholderTile(height: tileHeight) }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(tr("common", "common_loading"))
        .accessibilityIdentifier("market_loading")
    }
}

private struct PlaceholderTile: View {
    let height: CGFloat

    @State private var dim = false

    var body: some View {
        PondShapes.rounded(PondShapes.control)
            .fill(PondColors.imagePlaceholder)
            .frame(maxWidth: .infinity)
            .frame(height: height)
            .opacity(dim ? 0.5 : 1)
            .onAppear {
                withAnimation(.easeInOut(duration: 0.8).repeatForever(autoreverses: true)) { dim = true }
            }
    }
}

/// Explore's Live Memories tile: the photo under the kit's gradient, the title and price over it, each one line.
private struct ItemTile: View {
    let item: Item
    let height: CGFloat
    let onClick: () -> Void

    var body: some View {
        let price = marketPrice(item.price)
        ZStack(alignment: .bottomLeading) {
            RemoteImage(path: item.image)
            LinearGradient(
                colors: [PondColors.shadow.opacity(0), PondColors.shadow.opacity(0.70)],
                startPoint: .top,
                endPoint: .bottom
            )
            .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 4) {
                Text(item.title)
                    .pondText(PondType.captionLarge)
                    .foregroundStyle(PondColors.onPrimary)
                    .lineLimit(1)
                    .truncationMode(.tail)
                    .accessibilityIdentifier("market_item_title")
                Text(item.stock > 0 ? price : tr("market", "market_price_sold_out", price))
                    .pondText(PondType.textSmall)
                    .foregroundStyle(PondColors.onPrimary.opacity(0.70))
                    .lineLimit(1)
                    .accessibilityIdentifier("market_item_price")
            }
            .padding(12)
        }
        .frame(maxWidth: .infinity)
        .frame(height: height)
        .background(PondColors.imagePlaceholder)
        .clipShape(PondShapes.rounded(PondShapes.control))
        .contentShape(PondShapes.rounded(PondShapes.control))
        .onTapGesture(perform: onClick)
        .accessibilityElement(children: .contain)
        .accessibilityAddTraits(.isButton)
        .accessibilityAction(.default, onClick)
        .accessibilityIdentifier("market_item")
    }
}
