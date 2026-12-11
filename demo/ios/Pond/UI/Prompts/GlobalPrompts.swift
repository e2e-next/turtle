import Observation
import SwiftUI
import UIKit
import UserNotifications

/// Marks a sign-in for the tabs that come after it, as Android's SignIn in ui/prompts/GlobalPrompts.kt:
/// the first arrival at the tabs after signing in asks for the notification permission, and a cold
/// start already signed in does not.
@MainActor
enum SignIn {
    private static var pending = false

    static func happened() { pending = true }

    /// Whether a sign-in came since the last call.
    static func consume() -> Bool {
        defer { pending = false }
        return pending
    }
}

/// What GET /prompts asks for, read once each time the tabs come after sign-in or a cold start: this
/// lives as long as the tabs' page, so going to a page above them and back reads nothing again.
@Observable
@MainActor
final class PromptsViewModel {
    enum Shown {
        case rateUs
        case promo
    }

    private(set) var prompts: Prompts?
    /// The notification permission prompt is up, or about to be: the others wait for it.
    private(set) var askingPermission: Bool
    private(set) var rateUsClosed = false
    /// The rate-us sheet has gone from the screen, so the promo can come up in its place.
    private(set) var rateUsGone = false
    private(set) var promoClosed = false

    init(api: PondApi, askPermission: Bool) {
        askingPermission = askPermission
        Task {
            do {
                prompts = try await api.prompts()
            } catch {
                // No prompt this time.
            }
        }
        if askPermission {
            Task {
                // iOS shows its alert once per install; asked again, it answers at once.
                _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound])
                askingPermission = false
            }
        }
    }

    /// The sheet to show now, one at a time: the rate-us sheet, then the promo once it has gone.
    var shown: Shown? {
        guard let prompts, !askingPermission else { return nil }
        if prompts.rateUs && !rateUsGone { return rateUsClosed ? nil : .rateUs }
        if prompts.promo != nil && !promoClosed { return .promo }
        return nil
    }

    func closeRateUs() { rateUsClosed = true }

    /// The rate-us sheet's onDismiss: it has gone, if it was closed (not only hidden under a page).
    func rateUsDismissed() { rateUsGone = rateUsClosed }

    func closePromo() { promoClosed = true }
}

/// The prompts that can come over the tabs, one at a time: the notification permission (on the
/// first arrival at the tabs after signing in), then the rate-us sheet when the server's `rate_us`
/// is true, then the promotion sheet when it sends a `promo`. Each sheet is a window of its own; the
/// promo comes up from the rate-us sheet's onDismiss. MainScreen holds it, so it lives as the tabs do.
struct GlobalPrompts: View {
    @Environment(AppContainer.self) private var container
    @Environment(Navigator.self) private var navigator
    @State private var vm: PromptsViewModel?
    /// Take a look was tapped: the market opens once the promo has gone.
    @State private var openMarket = false

    var body: some View {
        // Only over the tabs, as Android's: a page above them keeps the sheets till it goes.
        let shown = navigator.path.isEmpty ? vm?.shown : nil
        Color.clear
            .onAppear {
                if vm == nil {
                    vm = PromptsViewModel(api: container.api, askPermission: SignIn.consume())
                }
            }
            .pondBottomSheet(
                isPresented: Binding(get: { shown == .rateUs }, set: { if !$0 { vm?.closeRateUs() } }),
                onDismiss: { vm?.rateUsDismissed() }
            ) {
                rateUs
            }
            .pondBottomSheet(
                isPresented: Binding(get: { shown == .promo }, set: { if !$0 { vm?.closePromo() } }),
                onDismiss: {
                    if openMarket {
                        openMarket = false
                        navigator.push(.market)
                    }
                }
            ) {
                promo
            }
    }

    // The kit's overlays are its floating sheets: 4.7 Share's title in Heading 4, the text in
    // Body/medium 16 under it, and the two buttons 48 high side by side 24 under that, the second as
    // the kit's (1.1 Onboarding's Greyscale/50 with Primary text).
    private var rateUs: some View {
        PondBottomSheet(
            onDismissRequest: { vm?.closeRateUs() },
            testTag: "rate_us_dialog",
            title: tr("prompts", "prompts_rate_title"),
            titleTestTag: "rate_us_title"
        ) {
            Text(tr("prompts", "prompts_rate_text"))
                .pondText(PondType.bodyMedium)
                .foregroundStyle(PondColors.textSecondary)
                .accessibilityIdentifier("rate_us_text")
            HStack(spacing: PondSpacing.m) {
                SecondaryButton(
                    text: tr("prompts", "prompts_rate_later"),
                    onClick: { vm?.closeRateUs() },
                    testTag: "rate_us_later",
                    height: PondSpacing.controlHeightSmall
                )
                PrimaryButton(
                    text: tr("prompts", "prompts_rate_confirm"),
                    // Pond is in no store yet, so rating it only closes the sheet.
                    onClick: { vm?.closeRateUs() },
                    testTag: "rate_us_confirm",
                    height: PondSpacing.controlHeightSmall
                )
            }
            .padding(.top, PondSpacing.xl)
        }
    }

    // 4.7 Share's sheet: the title in Heading 4, the photo, and the Primary button 48 high at the foot.
    // Android's is closed only by back; iOS has no back key, so a drag down closes it, and the
    // scrim, which closes every other sheet, does not.
    @ViewBuilder
    private var promo: some View {
        if let promo = vm?.prompts?.promo {
            PondBottomSheet(
                onDismissRequest: { vm?.closePromo() },
                testTag: "promo_sheet",
                title: promo.title,
                titleTestTag: "promo_title"
            ) {
                RemoteImage(path: promo.image)
                    .aspectRatio(promoAspect, contentMode: .fit)
                    .frame(maxWidth: .infinity)
                    .clipShape(PondShapes.rounded(PondShapes.image))
                    // An id alone keeps it in the tree, as Android's testTag on the image does.
                    .accessibilityElement(children: .ignore)
                    .accessibilityAddTraits(.isImage)
                    .accessibilityHidden(false)
                    .accessibilityIdentifier("promo_image")
                PrimaryButton(
                    text: tr("prompts", "prompts_promo_open"),
                    onClick: {
                        openMarket = true
                        vm?.closePromo()
                    },
                    testTag: "promo_open",
                    height: PondSpacing.controlHeightSmall
                )
                .padding(.top, PondSpacing.xl)
            }
            .background(ScrimTapOff())
        }
    }
}

/// The photo at 327 by 200, the sheet's width between its 24 margins.
private let promoAspect: CGFloat = 327 / 200

/// Inside a sheet, turns off the taps of the system's dimming view behind it, so that a tap on the
/// scrim does not close it and only a drag down does.
private struct ScrimTapOff: UIViewRepresentable {
    func makeUIView(context: Context) -> Probe { Probe() }
    func updateUIView(_ uiView: Probe, context: Context) {}

    final class Probe: UIView {
        override func didMoveToWindow() {
            super.didMoveToWindow()
            guard window != nil else { return }
            // Once the presentation has put the sheet in its container, beside the dimming view.
            DispatchQueue.main.async { [weak self] in self?.turnOff() }
        }

        private func turnOff() {
            let controller = sequence(first: self as UIResponder, next: { $0.next })
                .lazy
                .compactMap { $0 as? UIViewController }
                .first
            guard let container = controller?.presentationController?.containerView else { return }
            for view in [container] + container.subviews where !isDescendant(of: view) || view === container {
                for tap in view.gestureRecognizers ?? [] where tap is UITapGestureRecognizer {
                    tap.isEnabled = false
                }
            }
        }
    }
}
