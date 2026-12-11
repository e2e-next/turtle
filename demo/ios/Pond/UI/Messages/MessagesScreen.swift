import SwiftUI
import UIKit

/// The Messages tab, the kit's Chat, drawn in UIKit by [MessagesPage]. The list is read again each
/// time the page shows and whenever Pond comes back to the front; a chat opens above the tabs.
struct MessagesScreen: View {
    let vm: MessagesViewModel

    @Environment(Navigator.self) private var navigator
    @Environment(\.scenePhase) private var scenePhase
    @State private var help = false
    @State private var shown = false
    @State private var clock = 0

    var body: some View {
        MessagesPageView(
            state: vm.state,
            clock: clock,
            vm: vm,
            onHelp: { help = true },
            onOpen: { c, reply in
                navigator.push(.chat(ChatRoute(id: c.id, peerName: c.peer.name, peerHandle: c.peer.handle, peerAvatar: c.peer.avatar, reply: reply)))
            }
        )
        .onAppear {
            shown = true
            vm.refresh()
            clock += 1
        }
        .onDisappear { shown = false }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active && shown {
                vm.refresh()
                clock += 1
            }
        }
        .onClockChange { clock += 1 }
        .pondDialog(isPresented: $help) {
            PondDialog(
                title: tr("messages", "messages_help_title"),
                confirmText: tr("messages", "messages_help_ok"),
                onConfirm: { help = false },
                onDismissRequest: { help = false },
                testTag: "messages_help_dialog",
                confirmTestTag: "messages_help_ok",
                text: tr("messages", "messages_help_text")
            )
        }
    }
}

/// [MessagesPage] in the SwiftUI App: it draws [state], and draws the times again when [clock] changes.
private struct MessagesPageView: UIViewControllerRepresentable {
    let state: MessagesState
    let clock: Int
    let vm: MessagesViewModel
    let onHelp: () -> Void
    let onOpen: (Conversation, Bool) -> Void

    func makeUIViewController(context: Context) -> MessagesPage {
        let page = MessagesPage()
        page.scrollOffset = vm.scrollOffset
        page.clock = clock
        return page
    }

    func updateUIViewController(_ page: MessagesPage, context: Context) {
        let vm = vm
        page.onHelp = onHelp
        page.onTab = { vm.select($0) }
        page.onSearch = { vm.search($0) }
        page.onOpen = onOpen
        page.onRetry = { vm.refresh() }
        page.onScroll = { vm.scrollOffset = $0 }
        page.loadViewIfNeeded()
        page.render(state)
        if page.clock != clock {
            page.clock = clock
            page.refreshTimes()
        }
    }
}
