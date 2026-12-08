import SwiftUI

/// The kit's card, as its post: radius 20, 16 inside, its parts 16 apart, no border and no shadow.
/// White on a Greyscale/50 page (the Timeline); [muted] makes it Greyscale/50 on a white page.
/// Tappable when [onClick] is set. A container: its parts keep their own ids under [testTag].
struct PondCard<Content: View>: View {
    let testTag: String
    var muted: Bool = false
    var contentPadding: EdgeInsets = EdgeInsets(top: 16, leading: 16, bottom: 16, trailing: 16)
    var spacing: CGFloat = 16
    var onClick: (() -> Void)? = nil
    @ViewBuilder let content: () -> Content

    var body: some View {
        let card = VStack(alignment: .leading, spacing: spacing) {
            content()
        }
        .padding(contentPadding)
        .background(PondShapes.rounded(PondShapes.card).fill(muted ? PondColors.surfaceMuted : PondColors.surface))
        .clipShape(PondShapes.rounded(PondShapes.card))
        .accessibilityElement(children: .contain)

        Group {
            if let onClick {
                card
                    .contentShape(PondShapes.rounded(PondShapes.card))
                    .onTapGesture(perform: onClick)
                    .accessibilityAddTraits(.isButton)
                    .accessibilityAction(.default, onClick)
            } else {
                card
            }
        }
        .accessibilityIdentifier(testTag)
    }
}
