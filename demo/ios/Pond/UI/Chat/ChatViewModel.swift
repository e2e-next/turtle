import Observation
import SwiftUI

/// A chat: its messages oldest first ([messages] is nil until the first answer), who "I" am, and the
/// message being sent. [unsent] is a text that did not go, given back to the input once.
struct ChatState: Equatable {
    var messages: [Message]?
    var me: String?
    var failed = false
    var sending = false
    var unsent: String?
}

/// How often an open chat asks for new messages.
private let pollSeconds: Double = 2

/// How long one read may take before the chat says it cannot reach Pond and asks again: offline, a
/// request can hang for the client's whole timeout, and the chat would show only its spinner till then.
private let readLimitSeconds: Double = 4

@Observable
@MainActor
final class ChatViewModel {
    private(set) var state = ChatState()

    private let api: PondApi
    private let conversationId: String
    @ObservationIgnored private var polling: Task<Void, Never>?

    init(api: PondApi, store: SessionStore, conversationId: String) {
        self.api = api
        self.conversationId = conversationId
        state.me = store.current?.userId
    }

    /// While the chat is open and in front: reads all of it once (which marks it read), then every 2 s
    /// only what came after the last message, `GET /conversations/{id}/messages?after=`.
    func startPolling() {
        if polling != nil { return }
        polling = Task { [weak self] in
            while !Task.isCancelled {
                guard let self else { return }
                await self.read()
                try? await Task.sleep(for: .seconds(pollSeconds))
            }
        }
    }

    func stopPolling() {
        polling?.cancel()
        polling = nil
    }

    private func read() async {
        let id = conversationId
        do {
            if let last = state.messages?.last?.id {
                let newer = try await limited { try await self.api.messages(conversationId: id, after: last) }
                if !newer.isEmpty { state.messages = merge(state.messages, newer) }
            } else {
                let all = try await limited { try await self.api.messages(conversationId: id) }
                state.messages = all
                state.failed = false
            }
        } catch {
            // Stopped (the chat left the front): not a failure.
            if Task.isCancelled { return }
            state.failed = state.messages == nil
        }
    }

    /// [read], given up after 4 s: the request is cancelled and the read throws.
    private func limited<T: Sendable>(_ read: @escaping () async throws -> T) async throws -> T {
        let task = Task { try await read() }
        let timer = Task {
            try await Task.sleep(for: .seconds(readLimitSeconds))
            task.cancel()
        }
        defer { timer.cancel() }
        return try await withTaskCancellationHandler {
            try await task.value
        } onCancel: {
            task.cancel()
        }
    }

    /// `POST /conversations/{id}/messages`; the message joins the list as the server answers it.
    func send(_ text: String) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty || state.sending { return }
        state.sending = true
        state.unsent = nil
        Task {
            do {
                let sent = try await api.sendMessage(conversationId: conversationId, text: trimmed)
                state.messages = merge(state.messages, [sent])
                state.sending = false
            } catch {
                state.sending = false
                state.unsent = text
            }
        }
    }

    func unsentShown() { state.unsent = nil }

    /// Adds [newer] after [old], once each: a poll and a send can both bring the same message.
    private func merge(_ old: [Message]?, _ newer: [Message]) -> [Message] {
        let list = old ?? []
        let known = Set(list.map(\.id))
        return list + newer.filter { !known.contains($0.id) }
    }
}
