import Observation
import SwiftUI

struct ShareState {
    var people: [Conversation] = []
    var loading = true
    var failed = false
    var query = ""
    /// The conversations chosen.
    var chosen: Set<String> = []
    var sending = false
    var error: ShareError? = nil
    var sent = false

    var shown: [Conversation] {
        let query = query.trimmingCharacters(in: .whitespacesAndNewlines)
        if query.isEmpty { return people }
        return people.filter { $0.peer.name.range(of: query, options: .caseInsensitive) != nil }
    }
}

enum ShareError {
    case incomplete
    case failed
}

/// Sharing a post: the people the user chats with, and a message to each one chosen.
@Observable
@MainActor
final class ShareViewModel {
    private(set) var state = ShareState()
    private let api: PondApi

    init(api: PondApi) {
        self.api = api
        load()
    }

    func load() {
        state.loading = true
        state.failed = false
        Task {
            do {
                let people = try await api.conversations()
                state.people = people
                state.loading = false
            } catch {
                state.loading = false
                state.failed = true
            }
        }
    }

    func onQuery(_ value: String) {
        state.query = value
    }

    func toggle(_ conversationId: String) {
        if state.chosen.contains(conversationId) {
            state.chosen.remove(conversationId)
        } else {
            state.chosen.insert(conversationId)
        }
        state.error = nil
    }

    func send(_ message: String) {
        if state.sending { return }
        if state.chosen.isEmpty {
            state.error = .incomplete
            return
        }
        let chosen = state.chosen
        state.sending = true
        state.error = nil
        Task {
            do {
                try await withThrowingTaskGroup(of: Void.self) { group in
                    for id in chosen {
                        group.addTask { _ = try await self.api.sendMessage(conversationId: id, text: message) }
                    }
                    try await group.waitForAll()
                }
                state.sending = false
                state.sent = true
            } catch {
                state.sending = false
                state.error = .failed
            }
        }
    }
}

/// The kit's Share sheet (4.7): Share in Heading 4, the search field, the people four to a row (a 56
/// avatar and the name 12 under it in Body/Small, rows 24 apart) and the Share button. Pond's people
/// are those the user chats with; tapping one chooses them (a Primary ring and a tick), and Share
/// sends each a message with the post. [vm] is a fresh one each time the sheet opens, so nobody stays chosen.
struct ShareSheet: View {
    let post: Post
    let vm: ShareViewModel
    let onDismiss: () -> Void

    var body: some View {
        let state = vm.state
        let message = tr("feed", "share_message", post.author.name, post.text)
        PondBottomSheet(
            onDismissRequest: onDismiss,
            testTag: "share_sheet",
            title: tr("feed", "share_title"),
            titleTestTag: "share_title"
        ) {
            PondSearchField(
                value: state.query,
                onValueChange: vm.onQuery,
                placeholder: tr("feed", "share_search"),
                testTag: "share_search"
            )
            Spacer().frame(height: 24)
            if state.loading {
                LoadingState(testTag: "share_loading")
                    .frame(maxWidth: .infinity)
                    .frame(height: 192)
            } else if state.failed {
                ErrorState(onRetry: vm.load, testTag: "share_error", retryTestTag: "share_retry")
            } else if state.shown.isEmpty {
                Text(tr("feed", state.people.isEmpty ? "share_no_one" : "share_none_found"))
                    .pondText(PondType.bodySmall)
                    .foregroundStyle(PondColors.textTertiary)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 16)
                    .accessibilityIdentifier("share_empty")
            } else {
                let shown = state.shown
                VStack(alignment: .leading, spacing: 24) {
                    ForEach(Array(stride(from: 0, to: shown.count, by: perRow)), id: \.self) { first in
                        // The kit's avatars 29 apart from the content's start, however wide the sheet:
                        // each column is wider than its avatar, so the row starts that much before the content.
                        HStack(spacing: avatarGap - (cell - avatar)) {
                            ForEach(shown[first..<min(first + perRow, shown.count)], id: \.id) { person in
                                Person(person: person, chosen: state.chosen.contains(person.id)) { vm.toggle(person.id) }
                            }
                        }
                        .offset(x: -(cell - avatar) / 2)
                    }
                }
            }
            Spacer().frame(height: 24)
            PrimaryButton(
                text: tr("feed", "share_submit"),
                onClick: { vm.send(message) },
                testTag: "share_submit",
                loading: state.sending,
                height: PondSpacing.controlHeightSmall
            )
            if let error = state.error {
                Text(tr("feed", error == .incomplete ? "share_incomplete" : "share_failed"))
                    .pondText(PondType.bodySmall)
                    .foregroundStyle(PondColors.error)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 8)
                    .padding(.leading, 4)
                    .accessibilityIdentifier("share_error_text")
            }
        }
        .onChange(of: state.sent) { _, sent in
            if sent { onDismiss() }
        }
    }
}

private let perRow = 4

/// A person's column: as wide as the kit's 56 avatar and a little more, so that a name has room.
private let cell: CGFloat = 72
private let avatar: CGFloat = 56

/// The kit's gap between two avatars of a row.
private let avatarGap: CGFloat = 29

/// A person to share with: a toggle (Android's checkbox role), selected when chosen, its name keeping its own id.
private struct Person: View {
    let person: Conversation
    let chosen: Bool
    let onToggle: () -> Void

    var body: some View {
        VStack(spacing: 12) {
            ZStack(alignment: .bottomTrailing) {
                Group {
                    if chosen {
                        PondAvatar(imagePath: person.peer.avatar, size: 48)
                            .padding(4)
                            .overlay(Circle().strokeBorder(PondColors.primary, lineWidth: 2))
                    } else {
                        PondAvatar(imagePath: person.peer.avatar, size: 56)
                    }
                }
                .frame(width: 56, height: 56)
                if chosen {
                    ZStack {
                        Circle().fill(PondColors.primary)
                        Circle().strokeBorder(PondColors.surface, lineWidth: 2)
                        Image(decorative: "ic_check")
                            .renderingMode(.template)
                            .resizable()
                            .foregroundStyle(PondColors.onPrimary)
                            .frame(width: 12, height: 12)
                    }
                    .frame(width: 20, height: 20)
                    .offset(x: 2, y: 2)
                    .accessibilityHidden(true)
                }
            }
            Text(person.peer.name)
                .pondText(PondType.textSmall)
                .foregroundStyle(PondColors.textPrimary)
                .multilineTextAlignment(.center)
                .lineLimit(1)
                .truncationMode(.tail)
                .frame(maxWidth: .infinity)
                .accessibilityIdentifier("share_person_name")
        }
        .frame(width: cell)
        .contentShape(PondShapes.rounded(PondShapes.control))
        .onTapGesture(perform: onToggle)
        .accessibilityElement(children: .contain)
        .accessibilityAddTraits(.isButton)
        .accessibilityAddTraits(.isToggle)
        .accessibilityAddTraits(chosen ? .isSelected : [])
        .accessibilityAction(.default, onToggle)
        .accessibilityIdentifier("share_person")
    }
}
