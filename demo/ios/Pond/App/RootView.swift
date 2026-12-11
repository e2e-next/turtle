import SwiftUI

/// How long the splash stays at least, once a launch: long enough to be seen, short enough not to wait on.
private let splashMillis = 800

/// The App's root, as Android's PondNavHost: the splash, then onboarding, sign in or the tabs.
/// Onboarding opens sign in above itself, so back goes to it; signing in replaces everything with
/// the tabs; when the session goes (a 401, or Sign out) every page goes and sign in comes back.
struct RootView: View {
    @Environment(AppContainer.self) private var container

    private enum Root: Hashable {
        case onboarding
        case login
        case main
    }

    /// The pages before sign in that open above another: only sign in, above onboarding.
    private enum SignInRoute: Hashable {
        case login
    }

    @State private var root: Root?
    @State private var splashShown = false
    @State private var signInPath: [SignInRoute] = []
    @State private var navigator = Navigator()
    @State private var tabs = TabsState()

    var body: some View {
        ZStack {
            PondColors.background.ignoresSafeArea()
            if let root, splashShown {
                page(root).id(root)
            } else {
                SplashScreen()
            }
        }
        .task {
            if root == nil {
                let store = container.store
                root = store.current != nil ? .main : store.onboardingSeen ? .login : .onboarding
            }
            try? await Task.sleep(for: .milliseconds(splashMillis))
            splashShown = true
        }
        .onChange(of: container.store.session) { before, now in
            if before != nil && now == nil { show(.login) }
        }
    }

    @ViewBuilder
    private func page(_ root: Root) -> some View {
        switch root {
        case .onboarding:
            NavigationStack(path: $signInPath) {
                OnboardingScreen(onDone: { signInPath.append(.login) })
                    .pondPage()
                    .navigationDestination(for: SignInRoute.self) { _ in
                        LoginScreen(onBack: { signInPath.removeAll() }, onSignedIn: { signedIn() })
                            .pondPage()
                    }
            }
        case .login:
            NavigationStack {
                LoginScreen(onBack: nil, onSignedIn: { signedIn() })
                    .pondPage()
            }
        case .main:
            NavigationStack(path: $navigator.path) {
                MainScreen()
                    .pondPage()
                    .navigationDestination(for: Route.self) { route in
                        switch route {
                        case let .user(id):
                            UserProfileScreen(userId: id).pondPage()
                        case let .chat(chat):
                            ChatScreen(route: chat).pondPage()
                        case let .item(id):
                            ItemScreen(itemId: id).pondPage()
                        case .market:
                            MarketScreen().pondPage()
                        case let .checkout(total, count):
                            CheckoutScreen(total: total, count: count).pondPage()
                        case .settings:
                            // TODO(Settings): SettingsScreen, from ui/settings/, takes this place.
                            Text(verbatim: "Settings").pondPage()
                        }
                    }
            }
            .environment(navigator)
            .environment(tabs)
        }
    }

    /// A sign-in brings the tabs, which then ask for the notification permission (GlobalPrompts).
    private func signedIn() {
        SignIn.happened()
        show(.main)
    }

    /// Everything goes and [next] is the only page: after sign in, or after the session went.
    private func show(_ next: Root) {
        signInPath = []
        navigator = Navigator()
        tabs = TabsState()
        SwipeBack.disabled = false
        root = next
    }
}
