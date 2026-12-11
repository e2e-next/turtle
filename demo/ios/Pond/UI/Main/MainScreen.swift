import SwiftUI

/// After sign-in: the page of the selected tab over the tab bar. Each tab keeps its state while
/// another is shown: its view model is in [models], made once here. The Me tab shows the user's
/// avatar, as the kit's does; the cart tab's badge is the cart's count.
struct MainScreen: View {
    @Environment(AppContainer.self) private var container
    @Environment(TabsState.self) private var tabs
    @State private var models: TabModels?

    var body: some View {
        VStack(spacing: 0) {
            Group {
                if let models {
                    TabContent(tab: tabs.selected, models: models, select: { tabs.selected = $0 })
                } else {
                    Color.clear
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            PondTabBar(
                items: tabBarItems(avatar: tabs.meAvatar, cartCount: container.cartCount),
                selectedIndex: tabs.selected.rawValue,
                onSelect: { tabs.selected = Tab(rawValue: $0) ?? .discover }
            )
        }
        // The keyboard covers the tab bar, as Android's does, rather than pushing it up.
        .ignoresSafeArea(.keyboard)
        .background(PondColors.background.ignoresSafeArea())
        .onAppear {
            if models == nil {
                let container = container
                models = TabModels(api: container.api, store: container.store, onCart: { container.cartCount = $0 })
            }
        }
        .task {
            do {
                container.cartCount = try await container.api.cart().count
            } catch {
                // The cart page shows what went wrong; the badge just stays as it was.
            }
        }
        .task {
            do {
                tabs.meAvatar = try await container.api.me().avatar
            } catch {
                // The tab keeps the kit's empty grey circle.
            }
        }
        // TODO(GlobalPrompts): GET /prompts with the rate-us sheet and the promo, and the notification
        // permission before them, come with ui/prompts/GlobalPrompts.kt in a later stage, with the
        // sign-in mark it reads (Android's SignIn.happened() in PondNavHost's onSignedIn).
    }
}
