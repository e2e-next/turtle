import Observation
import SwiftUI

/// The five bottom tabs, in order.
enum Tab: Int, CaseIterable {
    case discover
    case feed
    case messages
    case cart
    case me

    /// [label] is the tab's accessibility label; [testTag] its id in the tab bar. [icon] and
    /// [selectedIcon] are the kit's Iconly icons, outlined and filled; the Me tab has none, it shows
    /// the signed-in user's avatar.
    var spec: TabSpec {
        switch self {
        case .discover:
            TabSpec(label: tr("tab", "tab_discover"), icon: "ic_discovery", selectedIcon: "ic_discovery_filled", testTag: "tab_discover")
        case .feed:
            TabSpec(label: tr("tab", "tab_feed"), icon: "ic_home", selectedIcon: "ic_home_filled", testTag: "tab_feed")
        case .messages:
            TabSpec(label: tr("tab", "tab_messages"), icon: "ic_chat", selectedIcon: "ic_chat_filled", testTag: "tab_messages")
        case .cart:
            TabSpec(label: tr("tab", "tab_cart"), icon: "ic_buy", selectedIcon: "ic_buy_filled", testTag: "tab_cart")
        case .me:
            TabSpec(label: tr("tab", "tab_me"), icon: nil, selectedIcon: nil, testTag: "tab_me")
        }
    }
}

struct TabSpec {
    let label: String
    let icon: String?
    let selectedIcon: String?
    let testTag: String
}

/// The tabs' own state, shared by MainScreen and TabBarAbove (Android keeps it in MainRoute's saved
/// state): the selected tab, and the Me tab's avatar once read.
@Observable
@MainActor
final class TabsState {
    var selected: Tab = .discover
    var meAvatar: String?
}

/// Each tab's view model, made by MainScreen once per signed-in session and kept while another tab
/// is shown, as Android's tabs keep theirs (MainScreen.kt's rememberSaveableStateHolder, with
/// ViewModels that outlive the switch). A view model reads nothing until its page first shows.
@MainActor
final class TabModels {
    let discover: DiscoverViewModel
    let feed: FeedViewModel
    let messages: MessagesViewModel
    let cart: CartViewModel
    let me: ProfileViewModel

    /// [onCart] takes each cart answer's count, for the cart tab's badge.
    init(api: PondApi, store: SessionStore, onCart: @escaping (Int) -> Void) {
        discover = DiscoverViewModel(api: api)
        feed = FeedViewModel(api: api)
        messages = MessagesViewModel(api: api)
        cart = CartViewModel(api: api, onCart: onCart)
        me = ProfileViewModel(api: api, store: store, local: LocalProfile(), userId: nil)
    }
}

/// The five tabs as the tab bar shows them.
func tabBarItems(avatar: String?, cartCount: Int) -> [TabBarItem] {
    Tab.allCases.map { tab in
        let spec = tab.spec
        return TabBarItem(
            label: spec.label,
            testTag: spec.testTag,
            icon: spec.icon.map { Image(decorative: $0) },
            selectedIcon: spec.selectedIcon.map { Image(decorative: $0) },
            badge: tab == .cart ? cartCount : 0,
            avatar: tab == .me,
            avatarPath: avatar
        )
    }
}

/// Each tab's page: one case per tab, the page in its own folder under UI/, its view model from
/// [models]. [select] switches to another tab.
struct TabContent: View {
    let tab: Tab
    let models: TabModels
    let select: (Tab) -> Void

    var body: some View {
        switch tab {
        case .discover:
            DiscoverScreen(vm: models.discover)
        case .feed:
            FeedScreen(vm: models.feed, onOpenMessages: { select(.messages) })
        case .messages:
            MessagesScreen(vm: models.messages)
        case .cart:
            CartScreen(vm: models.cart)
        case .me:
            MeScreen(vm: models.me)
        }
    }
}
