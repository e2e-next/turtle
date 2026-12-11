import Observation
import SwiftUI

/// The four notification switches, as `settings.notifications` names them (Android's Notification,
/// renamed so as not to hide Foundation's).
enum NotificationSwitch {
    case likes, comments, messages, orders
}

struct SettingsState: Equatable {
    var me: Me?
    var loading = true
    var error = false
    /// The failed read was answered with an error, not left without an answer.
    var serverError = false
    /// The switches as shown: a change shows at once and goes back if the server refuses it.
    var notifications: NotificationSettings?
    /// The last change that failed: the server's text, or nil for no answer at all.
    var notificationError: String?
    var notificationFailed = false
}

/// The signed-in user (GET /me) for the info rows and the switches. A switch sends PUT /me/settings
/// with only its own key, `{notifications: {likes: false}}`, which the server merges.
@Observable
@MainActor
final class SettingsViewModel {
    private(set) var state = SettingsState()

    private let api: PondApi

    init(api: PondApi) {
        self.api = api
        load()
    }

    func load() {
        state.loading = true
        state.error = false
        state.serverError = false
        Task {
            do {
                let me = try await api.me()
                state.me = me
                state.notifications = me.settings.notifications
                state.loading = false
            } catch {
                state.loading = false
                state.error = true
                state.serverError = error is ApiError
            }
        }
    }

    func set(_ which: NotificationSwitch, _ on: Bool) {
        guard let before = state.notifications else { return }
        state.notifications = before.with(which, on)
        state.notificationError = nil
        state.notificationFailed = false
        Task {
            var change = NotificationChange()
            switch which {
            case .likes: change.likes = on
            case .comments: change.comments = on
            case .messages: change.messages = on
            case .orders: change.orders = on
            }
            do {
                let me = try await api.updateNotifications(change)
                state.me = me
                state.notifications = me.settings.notifications
            } catch {
                // Only this switch goes back: another changed meanwhile keeps its new place.
                state.notifications = state.notifications?.with(which, before.of(which))
                state.notificationError = (error as? ApiError)?.message
                state.notificationFailed = true
            }
        }
    }
}

extension NotificationSettings {
    func of(_ which: NotificationSwitch) -> Bool {
        switch which {
        case .likes: likes
        case .comments: comments
        case .messages: messages
        case .orders: orders
        }
    }

    fileprivate func with(_ which: NotificationSwitch, _ on: Bool) -> NotificationSettings {
        NotificationSettings(
            likes: which == .likes ? on : likes,
            comments: which == .comments ? on : comments,
            messages: which == .messages ? on : messages,
            orders: which == .orders ? on : orders
        )
    }
}
