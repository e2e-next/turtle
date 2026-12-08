import Foundation
import Observation

struct Session: Equatable, Sendable {
    let token: String
    let userId: String
}

/// The signed-in session and the App's own flags, in UserDefaults and not encrypted, with Android's
/// DataStore key names. Observable, so the root sees a sign-out (a 401, or Sign out) and goes back
/// to sign in.
@Observable
@MainActor
final class SessionStore {
    private(set) var session: Session?
    private(set) var onboardingSeen: Bool

    init() {
        session = SessionStore.stored()
        onboardingSeen = UserDefaults.standard.bool(forKey: Keys.onboardingSeen)
    }

    var current: Session? { session }

    func save(_ session: Session) {
        let defaults = UserDefaults.standard
        defaults.set(session.token, forKey: Keys.token)
        defaults.set(session.userId, forKey: Keys.userId)
        self.session = session
    }

    func clear() {
        let defaults = UserDefaults.standard
        defaults.removeObject(forKey: Keys.token)
        defaults.removeObject(forKey: Keys.userId)
        session = nil
    }

    func markOnboardingSeen() {
        UserDefaults.standard.set(true, forKey: Keys.onboardingSeen)
        onboardingSeen = true
    }

    /// The session as saved, read from any thread: the request headers' token.
    nonisolated static func stored() -> Session? {
        let defaults = UserDefaults.standard
        guard let token = defaults.string(forKey: Keys.token),
              let userId = defaults.string(forKey: Keys.userId)
        else { return nil }
        return Session(token: token, userId: userId)
    }

    private enum Keys {
        static let token = "access_token"
        static let userId = "user_id"
        static let onboardingSeen = "onboarding_seen"
    }
}
