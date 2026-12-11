import Observation
import SwiftUI

/// The top tabs: every chat, the ones with something unread, and the ones whose last message is theirs.
enum MessagesTab {
    case all
    case unread
    case toReply
}

/// The Messages tab: the conversations as the server last gave them ([conversations] is nil until the
/// first answer), which top tab is selected and what the search field holds.
struct MessagesState: Equatable {
    var conversations: [Conversation]?
    var failed = false
    var tab: MessagesTab = .all
    var query = ""

    /// How many chats [tab] holds, for its count.
    func count(_ tab: MessagesTab) -> Int {
        (conversations ?? []).filter { $0.isIn(tab) }.count
    }

    /// What the list shows: the tab's chats whose name has the search in it.
    var shown: [Conversation] {
        let search = query.trimmingCharacters(in: .whitespacesAndNewlines)
        return (conversations ?? [])
            .filter { $0.isIn(tab) }
            .filter { search.isEmpty || $0.peer.name.range(of: search, options: .caseInsensitive) != nil }
    }
}

private extension Conversation {
    func isIn(_ tab: MessagesTab) -> Bool {
        switch tab {
        case .all: true
        case .unread: unread > 0
        case .toReply: lastMessage.fromUserId == peer.id
        }
    }
}

@Observable
@MainActor
final class MessagesViewModel {
    private(set) var state = MessagesState()
    /// How far the list is scrolled, kept across a switch of bottom tabs.
    @ObservationIgnored var scrollOffset: CGFloat?

    private let api: PondApi
    @ObservationIgnored private var loading: Task<Void, Never>?

    init(api: PondApi) {
        self.api = api
    }

    /// Reads the conversations again: when the page shows, and whenever Pond comes back to the front.
    func refresh() {
        if loading != nil { return }
        state.failed = false
        loading = Task {
            do {
                state.conversations = try await api.conversations()
            } catch {
                // With a list already shown, keep it; with none, the page says what went wrong.
                state.failed = state.conversations == nil
            }
            loading = nil
        }
    }

    func select(_ tab: MessagesTab) { state.tab = tab }

    func search(_ query: String) { state.query = query }
}
