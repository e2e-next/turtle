import SwiftUI

/// The tab bar under a page above the tabs, as the kit keeps its Bottom Tabs under another person's
/// Profile (7.2): the tab the page was opened from stays selected, and a tab goes back to the tabs'
/// page and shows that tab.
struct TabBarAbove: View {
    @Environment(AppContainer.self) private var container
    @Environment(TabsState.self) private var tabs
    @Environment(Navigator.self) private var navigator

    var body: some View {
        PondTabBar(
            items: tabBarItems(avatar: tabs.meAvatar, cartCount: container.cartCount),
            selectedIndex: tabs.selected.rawValue,
            onSelect: {
                tabs.selected = Tab(rawValue: $0) ?? .discover
                navigator.popToTabs()
            }
        )
    }
}
