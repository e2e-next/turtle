import Foundation
import Observation

/// [deck] is the cards still to decide on, the top one first (nil until GET /recommendations
/// answers); [people] everyone GET /recommendations suggested and the user has not liked since, the
/// people skipped too, as the server still suggests them: what the search looks through. [mutual] is
/// the person a like has just made mutual, for the dialog. [actionFailed] is true for [noticeTime]
/// after a like or skip did not go through, while the deck says so.
struct DiscoverState {
    var deck: [Recommendation]? = nil
    var people: [User] = []
    var failed = false
    var mutual: User? = nil
    var actionFailed = false
}

/// How long the deck says that a like or skip did not go through.
private let noticeTime: Duration = .seconds(4)

/// Owned by TabModels, so it outlives a switch to another tab; it reads the deck when the page first
/// shows (start()), as Android's is made then.
@Observable
@MainActor
final class DiscoverViewModel {
    private(set) var state = DiscoverState()
    /// What is typed in the search, kept across a switch of tabs as Android's rememberSaveable keeps it.
    var query = ""
    /// The id of the row at the top of the people suggested, as `scrollPosition(id:)` keeps it.
    var peopleScroll: String?

    private let api: PondApi
    @ObservationIgnored private var started = false
    @ObservationIgnored private var notice: Task<Void, Never>?

    init(api: PondApi) {
        self.api = api
    }

    /// The page showed: the first time, it reads the deck.
    func start() {
        if started { return }
        started = true
        load()
    }

    /// Reads the deck again from the start: the people skipped come back, as the server still suggests them.
    func load() {
        state.deck = nil
        state.failed = false
        Task {
            do {
                let deck = try await api.recommendations()
                state.deck = deck
                state.people = deck.map(\.user)
            } catch {
                state.failed = true
            }
        }
    }

    /// The card leaves the deck at once; then POST /recommendations/{id}/action. A like the server
    /// says is mutual opens the dialog, and a liked person leaves the search too; a call that fails
    /// puts the card back on top and says so.
    func decide(_ card: Recommendation, _ action: RecommendationAction) {
        state.deck = state.deck?.filter { $0.user.id != card.user.id }
        Task {
            do {
                let result = try await api.recommendationAction(userId: card.user.id, action: action)
                if action == .like { state.people = state.people.filter { $0.id != card.user.id } }
                if result.mutual { state.mutual = card.user }
            } catch {
                state.deck = [card] + (state.deck ?? [])
                state.actionFailed = true
                notice?.cancel()
                notice = Task {
                    try? await Task.sleep(for: noticeTime)
                    if Task.isCancelled { return }
                    state.actionFailed = false
                }
            }
        }
    }

    func dismissMutual() {
        state.mutual = nil
    }
}
