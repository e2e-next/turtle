import Observation
import SwiftUI

/// What every page shares: the API, the session and the cart tab's badge. In the environment from
/// the App down: `@Environment(AppContainer.self) private var container`.
@Observable
@MainActor
final class AppContainer {
    let store: SessionStore
    let api: PondApi

    /// The cart tab's badge: pages that change the cart set it from Cart.count.
    var cartCount = 0

    init() {
        store = SessionStore()
        api = PondApi(store: store)
    }
}

/// The App: one window, light only, the root deciding the page (Android's PondApp and MainActivity).
/// Images go through the App's one URLSession too (RemoteImage).
@main
struct PondApp: App {
    @State private var container = AppContainer()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(container)
                .preferredColorScheme(.light)
        }
    }
}
