import SwiftUI
import UIKit

/// A chat above the tabs. The list passes the person it is with, so the header draws at once; [reply]
/// opens it with the keyboard up, from a row's Reply.
struct ChatRoute: Hashable {
    let id: String
    let peerName: String
    let peerHandle: String
    let peerAvatar: String
    var reply = false
}

private enum ChatDialog {
    case search
    case call
    case info
}

/// A chat, the kit's Chat - Detail, drawn in UIKit by [ChatPage]. While it is open and in front it
/// asks for new messages every 2 s; the times follow the device's clock setting and time zone.
struct ChatScreen: View {
    let route: ChatRoute

    @Environment(AppContainer.self) private var container
    @Environment(Navigator.self) private var navigator
    @Environment(\.scenePhase) private var scenePhase
    @State private var vm: ChatViewModel?
    @State private var dialog: ChatDialog?
    @State private var dialogShown = false
    @State private var shown = false
    @State private var clock = 0

    var body: some View {
        // Read here, so that the dialog's content is made again when it changes: read only inside the
        // cover's closure, the first dialog opened showed the one before (none: Search's text).
        let which = dialog
        Group {
            if let vm {
                ChatPageView(
                    route: route,
                    state: vm.state,
                    clock: clock,
                    vm: vm,
                    onBack: { navigator.pop() },
                    onDialog: { open($0) }
                )
            } else {
                PondColors.primary
            }
        }
        .ignoresSafeArea()
        // White status bar text on the Primary header, as the kit draws it; dark again on leaving.
        .preferredColorScheme(.dark)
        .onAppear {
            if vm == nil {
                vm = ChatViewModel(api: container.api, store: container.store, conversationId: route.id)
            }
            shown = true
            vm?.startPolling()
            clock += 1
        }
        .onDisappear {
            shown = false
            vm?.stopPolling()
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active && shown {
                vm?.startPolling()
                clock += 1
            } else if phase != .active {
                vm?.stopPolling()
            }
        }
        .onClockChange { clock += 1 }
        .pondDialog(isPresented: $dialogShown) {
            switch which {
            case .info:
                PondDialog(
                    title: route.peerName,
                    confirmText: tr("common", "common_ok"),
                    onConfirm: { dialogShown = false },
                    onDismissRequest: { dialogShown = false },
                    testTag: "chat_dialog",
                    confirmTestTag: "chat_dialog_ok",
                    text: tr("chat", "chat_info_text", route.peerHandle)
                )
            case .search, .call, nil:
                PondDialog(
                    title: tr("common", "common_coming_soon"),
                    confirmText: tr("common", "common_ok"),
                    onConfirm: { dialogShown = false },
                    onDismissRequest: { dialogShown = false },
                    testTag: "chat_dialog",
                    confirmTestTag: "chat_dialog_ok",
                    text: tr("chat", which == .call ? "chat_call_text" : "chat_search_text")
                )
            }
        }
    }

    private func open(_ which: ChatDialog) {
        dialog = which
        dialogShown = true
    }
}

/// [ChatPage] in the SwiftUI App: it draws [state], and draws the times again when [clock] changes.
private struct ChatPageView: UIViewControllerRepresentable {
    let route: ChatRoute
    let state: ChatState
    let clock: Int
    let vm: ChatViewModel
    let onBack: () -> Void
    let onDialog: (ChatDialog) -> Void

    func makeUIViewController(context: Context) -> ChatPage {
        let page = ChatPage(route: route)
        page.focusOnOpen = route.reply
        page.clock = clock
        return page
    }

    func updateUIViewController(_ page: ChatPage, context: Context) {
        let vm = vm
        page.onBack = onBack
        page.onSearch = { onDialog(.search) }
        page.onCall = { onDialog(.call) }
        page.onInfo = { onDialog(.info) }
        page.onSend = { vm.send($0) }
        page.onUnsentShown = { vm.unsentShown() }
        page.loadViewIfNeeded()
        page.render(state)
        if page.clock != clock {
            page.clock = clock
            page.refreshTimes()
        }
    }
}
