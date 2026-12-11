import Observation
import SwiftUI
import UIKit

/// A page above the tabs (an item, a chat, checkout): a case here and one line in
/// RootView's navigationDestination, as Android's routes in ui/PondNavHost.kt.
enum Route: Hashable {
    /// Another person's page, Android's UserRoute: ProfileScreen above the tabs.
    case user(id: String)
    /// A chat, Android's ChatRoute: ChatScreen above the tabs, opened from a row of Messages.
    case chat(ChatRoute)
    /// An item, Android's ItemRoute: ItemScreen, opened from Feed, a person's stall and the market.
    case item(id: String)
    /// The market, Android's MarketRoute: MarketScreen, opened from the empty cart and the promo.
    case market
    /// Checkout, Android's CheckoutRoute: CheckoutScreen with the cart's total and count.
    case checkout(total: Int64, count: Int)
    /// Settings, Android's SettingsRoute: SettingsScreen, opened from Me's menu.
    case settings
}

/// The tabs' navigation stack, in the environment under the tabs, so that a page can open a page
/// above the tabs and TabBarAbove can go back to them.
@Observable
@MainActor
final class Navigator {
    var path: [Route] = []

    func push(_ route: Route) { path.append(route) }

    func pop() {
        if !path.isEmpty { path.removeLast() }
    }

    func popToTabs() { path.removeAll() }
}

/// Whether the edge swipe back is off for now: while a page's back means something else (the code
/// step of sign in goes back to the phone step) or has to wait (an order on its way).
@MainActor
enum SwipeBack {
    static var disabled = false
}

extension View {
    /// Pond draws the kit's top bar on every page, so the system's navigation bar is hidden.
    func pondPage() -> some View {
        toolbar(.hidden, for: .navigationBar)
    }

    /// Turns the edge swipe back off while [disabled] holds and this page is shown.
    func swipeBackDisabled(_ disabled: Bool) -> some View {
        onAppear { SwipeBack.disabled = disabled }
            .onChange(of: disabled) { _, now in SwipeBack.disabled = now }
            .onDisappear { SwipeBack.disabled = false }
    }
}

// A hidden navigation bar also turns off the edge swipe back; giving the swipe a delegate of our own
// turns it on again, on every page but the stack's first.
extension UINavigationController: @retroactive UIGestureRecognizerDelegate {
    override open func viewDidLoad() {
        super.viewDidLoad()
        interactivePopGestureRecognizer?.delegate = self
    }

    public func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        guard gestureRecognizer === interactivePopGestureRecognizer else { return true }
        return viewControllers.count > 1 && !SwipeBack.disabled
    }
}
