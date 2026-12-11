import SwiftUI

/// The Discover tab, composed from the kit's 5. Explore and 4.10 Live Memories: Explore's Greyscale/50
/// page and its search field 24 under the status bar, no title; 24 under it the deck of cards to drag
/// (DiscoverDeck), the people the user does not follow yet from GET /recommendations, 24 from the
/// page's sides and above the tab bar. Tapped, the search is 5.2 Search's: a white page, the field
/// shorter with the coral Cancel 24 after it, and under it the people suggested, as 5.2 lists its
/// Recent people, under "Suggested for you"; typing narrows them, a row opens their page. Cancel
/// leaves the search for the deck.
///
/// [vm] belongs to TabModels, so the deck and what was typed outlive a switch of tabs.
struct DiscoverScreen: View {
    let vm: DiscoverViewModel

    @Environment(Navigator.self) private var navigator
    @FocusState private var focused: Bool
    /// What the mutual dialog's choice opens once the dialog has gone (the person's page).
    @State private var afterMutual: (() -> Void)?

    var body: some View {
        let state = vm.state
        let searching = focused || !vm.query.isEmpty
        let open = { (user: User) in navigator.push(.user(id: user.id)) }
        VStack(spacing: 0) {
            HStack(spacing: 0) {
                PondSearchField(
                    value: vm.query,
                    onValueChange: { vm.query = $0 },
                    placeholder: tr("discover", "discover_search"),
                    testTag: "discover_search",
                    focus: $focused
                )
                if searching {
                    Button(action: cancel) {
                        Text(tr("discover", "discover_search_cancel"))
                            .pondText(PondType.bodyMediumMedium)
                            .foregroundStyle(PondColors.error)
                            .frame(height: PondSpacing.controlHeightSmall)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(PondPressStyle())
                    .padding(.leading, 24)
                    .accessibilityIdentifier("discover_search_cancel")
                }
            }
            .padding(.horizontal, PondSpacing.gutter)
            .padding(.top, 24)
            Group {
                if let deck = state.deck {
                    if searching {
                        People(
                            people: state.people,
                            query: vm.query.trimmingCharacters(in: .whitespaces),
                            position: Binding(get: { vm.peopleScroll }, set: { vm.peopleScroll = $0 }),
                            onOpen: open
                        )
                    } else if deck.isEmpty {
                        EmptyState(
                            icon: Image(decorative: "ic_discovery"),
                            title: tr("discover", "discover_empty_title"),
                            testTag: "discover_empty",
                            message: tr("discover", "discover_empty_text"),
                            actionText: tr("discover", "discover_empty_again"),
                            onAction: vm.load,
                            actionTestTag: "discover_again"
                        )
                    } else {
                        DiscoverDeck(deck: deck, onDecide: vm.decide, onOpen: open, actionFailed: state.actionFailed)
                            .padding(PondSpacing.gutter)
                    }
                } else if state.failed {
                    ErrorState(onRetry: vm.load, testTag: "discover_error", retryTestTag: "discover_retry")
                } else {
                    LoadingState(testTag: "discover_loading")
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .background((searching ? PondColors.background : PondColors.backgroundMuted).ignoresSafeArea())
        .onAppear { vm.start() }
        .pondDialog(isPresented: Binding(get: { state.mutual != nil }, set: { if !$0 { vm.dismissMutual() } }), onDismiss: {
            afterMutual?()
            afterMutual = nil
        }) {
            if let user = state.mutual {
                PondDialog(
                    title: tr("discover", "discover_mutual_title"),
                    confirmText: tr("discover", "discover_more_profile"),
                    onConfirm: {
                        afterMutual = { open(user) }
                        vm.dismissMutual()
                    },
                    onDismissRequest: vm.dismissMutual,
                    testTag: "discover_mutual",
                    confirmTestTag: "discover_mutual_profile",
                    text: tr("discover", "discover_mutual_text", user.name),
                    titleTestTag: "discover_mutual_title",
                    textTestTag: "discover_mutual_text",
                    dismissText: tr("discover", "discover_mutual_later"),
                    dismissTestTag: "discover_mutual_later"
                )
            }
        }
    }

    private func cancel() {
        vm.query = ""
        focused = false
    }
}

/// The people suggested, under "Suggested for you": all of them while nothing is typed, else those
/// whose name or handle has [query]; one line when no one matches. A tap beside the rows puts the
/// keyboard away and keeps what was typed.
private struct People: View {
    let people: [User]
    let query: String
    @Binding var position: String?
    let onOpen: (User) -> Void

    var body: some View {
        let shown = people.filter {
            query.isEmpty || $0.name.localizedCaseInsensitiveContains(query) || $0.handle.localizedCaseInsensitiveContains(query)
        }
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 12) {
                    Text(tr("discover", "discover_suggested"))
                        .pondText(PondType.heading4)
                        .foregroundStyle(PondColors.textPrimary)
                        .padding(.bottom, 4)
                        .accessibilityIdentifier("discover_suggested")
                        .id("suggested")
                    if shown.isEmpty {
                        Text(tr("discover", "discover_no_one"))
                            .pondText(PondType.bodySmall)
                            .foregroundStyle(PondColors.textTertiary)
                            .accessibilityIdentifier("discover_no_one")
                            .id("no_one")
                    }
                    ForEach(shown, id: \.id) { user in
                        PersonRow(user: user, onClick: { onOpen(user) })
                    }
                }
                .scrollTargetLayout()
                .padding(.horizontal, PondSpacing.gutter)
                .padding(.vertical, 24)
            }
            .scrollPosition(id: $position)
            // On the scroll view itself, the whole of it, and not behind it, where the rows' scroll view
            // kept the taps; a row's own tap still wins.
            .contentShape(Rectangle())
            .onTapGesture { dismissKeyboard() }
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("discover_people")
            .onAppear {
                // As the Me tab's: a kept row in sight from the top is brought there by scrollTo.
                guard let id = position else { return }
                DispatchQueue.main.async { proxy.scrollTo(id, anchor: .top) }
            }
        }
    }
}

/// 5.2 Search's row: the 32 avatar, 12, the name in Body/medium/regular.
private struct PersonRow: View {
    let user: User
    let onClick: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            PondAvatar(imagePath: user.avatar, size: 32)
            Text(user.name)
                .pondText(PondType.bodyMedium)
                .foregroundStyle(PondColors.textPrimary)
                .lineLimit(1)
                .truncationMode(.tail)
                .accessibilityIdentifier("discover_person_name")
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(PondShapes.rounded(PondShapes.small))
        .onTapGesture(perform: onClick)
        .accessibilityElement(children: .contain)
        // Its name, as Android's clickable row merges its text.
        .accessibilityLabel(user.name)
        .accessibilityAddTraits(.isButton)
        .accessibilityAction(.default, onClick)
        .accessibilityIdentifier("discover_person")
    }
}
