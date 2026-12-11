import Foundation

/// Marks a sign-in for the tabs that come after it, as Android's SignIn in ui/prompts/GlobalPrompts.kt:
/// the first arrival at the tabs after signing in asks for the notification permission, and a cold
/// start already signed in does not.
@MainActor
enum SignIn {
    private static var pending = false

    static func happened() { pending = true }

    /// Whether a sign-in came since the last call.
    static func consume() -> Bool {
        defer { pending = false }
        return pending
    }
}
