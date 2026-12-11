import SwiftUI

/// Discover's own flag, apart from the session's: only whether its tip has been tapped away. Android
/// keeps it in DataStore's `discover` file under this key.
private let tipSeenKey = "tip_seen"

/// The tip the first time the deck shows, until a tap puts it away for good (UserDefaults). Its
/// pointer is aimed at the middle of the view it is applied to.
struct FirstTimeTip: ViewModifier {
    @Environment(Navigator.self) private var navigator
    @State private var seen = UserDefaults.standard.bool(forKey: tipSeenKey)
    @State private var closed = false
    @State private var anchor: CGRect = .zero

    func body(content: Content) -> some View {
        // Only while Discover is the page shown: Android's Popup goes with the deck when a page
        // opens above the tabs (the promo's market), and comes back with it.
        let shown = !seen && !closed && anchor != .zero && navigator.path.isEmpty
        content
            .onGeometryChange(for: CGRect.self, of: { $0.frame(in: .global) }) { anchor = $0 }
            // Only a tap puts it away for good (DiscoverTip's onDismiss); the cover closing because
            // a page opened above the tabs leaves it to come back with the deck.
            .pondDialog(isPresented: Binding(get: { shown }, set: { _ in })) {
                DiscoverTip(anchor: anchor, onDismiss: dismiss)
            }
    }

    private func dismiss() {
        closed = true
        UserDefaults.standard.set(true, forKey: tipSeenKey)
    }
}

/// A bubble of the kit's parts, which has none of its own: Greyscale/900 with radius 12, the text in
/// Body/Medium 13/20 white, 12 by 16 inside, its pointer under it aimed at [anchor]'s middle, 40
/// above it. A window of its own, as Android's Popup that takes the focus: shown full screen and
/// clear, so while it is up the tree has the bubble and nothing of the page behind; a tap on it or
/// anywhere else puts it away.
private struct DiscoverTip: View {
    let anchor: CGRect
    let onDismiss: () -> Void

    var body: some View {
        ZStack(alignment: .topLeading) {
            // Anywhere else: decoration in the tree.
            Color.clear
                .contentShape(Rectangle())
                .onTapGesture(perform: onDismiss)
                .accessibilityHidden(true)
            VStack(spacing: 0) {
                Text(tr("discover", "discover_tip"))
                    .pondText(PondType.textMedium)
                    .foregroundStyle(PondColors.onPrimary)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: 264 - 32)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 12)
                    .background(PondShapes.rounded(PondShapes.control).fill(PondColors.textPrimary))
                    .accessibilityIdentifier("discover_tip_text")
                Pointer()
                    .fill(PondColors.textPrimary)
                    .frame(width: 16, height: 8)
                    .accessibilityHidden(true)
            }
            .contentShape(Rectangle())
            .onTapGesture(perform: onDismiss)
            .accessibilityElement(children: .contain)
            .accessibilityLabel(tr("discover", "discover_tip"))
            .accessibilityAddTraits(.isModal)
            .accessibilityAction(.default, onDismiss)
            .accessibilityAction(.escape, onDismiss)
            .accessibilityIdentifier("discover_tip")
            .alignmentGuide(.leading) { $0[HorizontalAlignment.center] - anchor.midX }
            .alignmentGuide(.top) { $0[.bottom] - (anchor.midY - 40) }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .ignoresSafeArea()
    }
}

/// The bubble's pointer, a triangle pointing down.
private struct Pointer: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.move(to: CGPoint(x: rect.minX, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.midX, y: rect.maxY))
        path.closeSubpath()
        return path
    }
}
