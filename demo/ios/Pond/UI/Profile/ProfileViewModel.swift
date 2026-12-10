import Foundation
import Observation

struct ProfileState {
    /// The person shown; nil until the first answer.
    var user: User? = nil
    /// Whether it is the signed-in user's own page.
    var own = false
    var stall: [ItemLite] = []
    /// The user's own photo, kept on this phone when they chose one (an own page only).
    var photo: ProfilePhoto = .server
    /// Whether the own page shows its stall: Edit profile's switch. Another's always does.
    var showStall = true
    var works: [Work] = []
    /// The cursor of the next page of works; nil once the last is in.
    var nextCursor: String? = nil
    var loading = true
    /// The page failed: the server's text, or nil for no answer at all.
    var error: ProfileError? = nil
    var loadingMore = false
    var moreFailed = false
    /// Following just made the two follow each other: the dialog that says so is up.
    var mutual = false

    var canLoadMore: Bool { user != nil && nextCursor != nil && !loadingMore && !moreFailed }
}

struct ProfileError {
    let message: String?
}

/// A person's page: the user and their stall (GET /users/{id}) and their works fifteen a page (GET
/// /users/{id}/works, the first without a cursor, each next with the last page's), and following
/// them (POST /users/{id}/follow), which changes the button at once and then takes the server's
/// answer. [userId] nil is the signed-in user's own page.
///
/// The Me tab's is owned by TabModels and reads nothing until its page first shows (start()); another
/// person's page owns its own.
@Observable
@MainActor
final class ProfileViewModel {
    private(set) var state = ProfileState()
    /// The id of the row at the top of the page, as `scrollPosition(id:)` keeps it: the Me tab's keeps
    /// its place across a switch of tabs.
    var scroll: String?

    private let api: PondApi
    private let store: SessionStore
    private let local: LocalProfile
    private let userId: String?
    @ObservationIgnored private var id: String?
    @ObservationIgnored private var started = false

    init(api: PondApi, store: SessionStore, local: LocalProfile, userId: String?) {
        self.api = api
        self.store = store
        self.local = local
        self.userId = userId
    }

    /// The page showed: the first time, it reads the person.
    func start() {
        if started { return }
        started = true
        load()
    }

    func load() {
        state.loading = state.user == nil
        state.error = nil
        state.moreFailed = false
        Task {
            let me = store.current?.userId
            guard let target = userId ?? me else { return }
            id = target
            do {
                async let page = api.user(userId: target)
                async let works = api.works(userId: target)
                let user = try await page
                let first = try await works
                let own = target == me
                state.user = user.user
                state.own = own
                state.stall = user.stall
                state.photo = own ? local.photo(target) : .server
                state.showStall = !own || local.showStall(target)
                state.works = first.items
                state.nextCursor = first.nextCursor
                state.loading = false
            } catch {
                state.loading = false
                state.error = ProfileError(message: (error as? ApiError)?.message)
            }
        }
    }

    /// The next fifteen works, as the grid nears its end.
    func loadMore() {
        guard let target = id, state.canLoadMore, let cursor = state.nextCursor else { return }
        state.loadingMore = true
        Task {
            do {
                let page = try await api.works(userId: target, cursor: cursor)
                state.works += page.items
                state.nextCursor = page.nextCursor
                state.loadingMore = false
            } catch {
                state.loadingMore = false
                state.moreFailed = true
            }
        }
    }

    func retryMore() {
        state.moreFailed = false
        loadMore()
    }

    /// Follows or unfollows at once; the server's answer then sets the button and the count.
    func toggleFollow() {
        guard let user = state.user else { return }
        let follow = !user.followedByMe
        state.user = user.with(followedByMe: follow)
        Task {
            do {
                let result = try await api.follow(userId: user.id, follow: follow)
                state.user = state.user?.with(followers: result.followers, followedByMe: result.followedByMe, followsMe: result.followsMe)
                state.mutual = follow && result.followedByMe && result.followsMe
            } catch {
                state.user = state.user?.with(followedByMe: user.followedByMe)
            }
        }
    }

    func dismissMutual() { state.mutual = false }

    /// Edit profile saved: its answer, and what it keeps on this phone.
    func edited(_ me: Me) {
        state.user = state.user?.with(name: me.name, bio: me.bio, interests: me.interests)
        state.photo = local.photo(me.id)
        state.showStall = local.showStall(me.id)
    }
}

private extension User {
    /// The user with these fields changed, as Kotlin's copy().
    func with(
        name: String? = nil,
        bio: String? = nil,
        interests: [String]? = nil,
        followers: Int? = nil,
        followedByMe: Bool? = nil,
        followsMe: Bool? = nil
    ) -> User {
        User(
            id: id,
            name: name ?? self.name,
            handle: handle,
            avatar: avatar,
            bio: bio ?? self.bio,
            interests: interests ?? self.interests,
            followers: followers ?? self.followers,
            following: following,
            likes: likes,
            followedByMe: followedByMe ?? self.followedByMe,
            followsMe: followsMe ?? self.followsMe
        )
    }
}
