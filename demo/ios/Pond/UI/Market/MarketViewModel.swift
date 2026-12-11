import Foundation
import Observation

/// The highest price the filter's slider reaches, in yuan; at it, there is no limit.
let maxPriceYuan = 2000

/// What the market lists: [topic] (a Topic id), [maxPrice] in whole yuan and [inStockOnly], sent as
/// `topic`, `max_price` (in fen) and `in_stock=true` on GET /items; nil and false leave them out.
struct MarketFilters: Equatable {
    var topic: String? = nil
    var maxPrice: Int? = nil
    var inStockOnly = false

    /// The filters only the sheet shows, for the count on its button.
    var sheetOnlyCount: Int { (maxPrice != nil ? 1 : 0) + (inStockOnly ? 1 : 0) }
    var isEmpty: Bool { self == MarketFilters() }
}

struct MarketState {
    var filters = MarketFilters()
    var query = ""
    var items: [Item] = []
    var nextCursor: String? = nil
    /// The first page is on its way.
    var loading = true
    var loadingMore = false
    /// The first page failed.
    var error = false
    /// The next page failed; scrolling or Try again asks for it again.
    var moreFailed = false
    /// How many times the first page has been asked for: each new list starts a new grid.
    var reloads = 0

    /// What is shown: the items read so far whose title holds [query].
    var shown: [Item] {
        let q = query.trimmingCharacters(in: .whitespaces)
        return q.isEmpty ? items : items.filter { $0.title.localizedCaseInsensitiveContains(q) }
    }
}

/// The market's list: GET /items ten a page with the filters that have a value, the next page with
/// the last one's cursor. A page that comes back after the list was asked for anew is dropped.
@Observable
@MainActor
final class MarketViewModel {
    private(set) var state = MarketState()

    private let api: PondApi
    @ObservationIgnored private var job: Task<Void, Never>?
    /// The list being read: an answer for an older one is dropped.
    @ObservationIgnored private var generation = 0

    init(api: PondApi) {
        self.api = api
        reload()
    }

    func setTopic(_ topic: String?) {
        var filters = state.filters
        filters.topic = topic
        setFilters(filters)
    }

    func setFilters(_ filters: MarketFilters) {
        if filters == state.filters && !state.error { return }
        state.filters = filters
        reload()
    }

    func setQuery(_ query: String) { state.query = query }

    /// The first page again, with the filters as they are now.
    func reload() {
        job?.cancel()
        generation += 1
        let mine = generation
        state.items = []
        state.nextCursor = nil
        state.loading = true
        state.loadingMore = false
        state.error = false
        state.moreFailed = false
        state.reloads += 1
        job = Task {
            do {
                let page = try await fetch(cursor: nil)
                guard mine == generation else { return }
                state.items = page.items
                state.nextCursor = page.nextCursor
                state.loading = false
            } catch {
                guard mine == generation else { return }
                state.loading = false
                state.error = true
            }
        }
    }

    /// The next page, when there is one and none is on its way.
    func loadMore() {
        guard let cursor = state.nextCursor, !state.loading, !state.loadingMore else { return }
        state.loadingMore = true
        state.moreFailed = false
        let mine = generation
        job = Task {
            do {
                let page = try await fetch(cursor: cursor)
                guard mine == generation else { return }
                state.items += page.items
                state.nextCursor = page.nextCursor
                state.loadingMore = false
            } catch {
                guard mine == generation else { return }
                state.loadingMore = false
                state.moreFailed = true
            }
        }
    }

    private func fetch(cursor: String?) async throws -> Page<Item> {
        let f = state.filters
        return try await api.items(
            cursor: cursor,
            topic: f.topic,
            maxPrice: f.maxPrice.map { Int64($0) * 100 },
            inStockOnly: f.inStockOnly
        )
    }
}
