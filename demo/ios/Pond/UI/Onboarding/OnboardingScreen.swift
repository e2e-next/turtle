import SwiftUI

/// First launch, one page as the kit's Onboarding (4:101): the logo and name, a collage of Pond's
/// photos with #OurPond, "Continue with phone" (the kit's Login with Google, its white tile holding a
/// phone), the community guidelines (the kit's second button), "Or" and "Already have an account?
/// Sign in". Both the first button and Sign in go on to sign in by phone.
struct OnboardingScreen: View {
    let onDone: () -> Void

    @Environment(AppContainer.self) private var container
    @State private var guidelines = false

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                Spacer().frame(height: 24)
                PondWordmark(testTag: "onboarding_logo")
                Spacer().frame(height: 40)
                Collage()
                    .frame(maxWidth: .infinity)
                    .accessibilityElement(children: .contain)
                    .accessibilityIdentifier("onboarding_collage")
                Spacer().frame(height: 40)
                PrimaryButton(
                    text: tr("onboarding", "onboarding_start"),
                    onClick: finish,
                    testTag: "onboarding_start",
                    leading: AnyView(
                        Image(decorative: "ic_call")
                            .renderingMode(.template)
                            .resizable()
                            .foregroundStyle(PondColors.primary)
                            // The phone's outline is 20 across, as the kit's mark in this tile.
                            .frame(width: 23, height: 23)
                    )
                )
                Spacer().frame(height: 12)
                SecondaryButton(
                    text: tr("onboarding", "onboarding_guidelines"),
                    onClick: { guidelines = true },
                    testTag: "onboarding_guidelines"
                )
                Spacer().frame(height: 24)
                OrDivider(text: tr("common", "common_or"))
                Spacer().frame(height: 24)
                PromptLink(
                    prompt: tr("onboarding", "onboarding_have_account"),
                    link: tr("onboarding", "onboarding_sign_in"),
                    onClick: finish,
                    testTag: "onboarding_sign_in",
                    style: PondType.textMedium
                )
                Spacer().frame(height: 24)
            }
            .padding(.horizontal, PondSpacing.gutter)
        }
        .scrollBounceBehavior(.basedOnSize)
        .background(PondColors.background.ignoresSafeArea())
        .pondDialog(isPresented: $guidelines) {
            PondDialog(
                title: tr("onboarding", "onboarding_guidelines_title"),
                confirmText: tr("onboarding", "onboarding_guidelines_ok"),
                onConfirm: { guidelines = false },
                onDismissRequest: { guidelines = false },
                testTag: "onboarding_guidelines_dialog",
                confirmTestTag: "onboarding_guidelines_ok",
                text: tr("onboarding", "onboarding_guidelines_text"),
                titleTestTag: "onboarding_guidelines_title"
            )
        }
    }

    private func finish() {
        container.store.markOnboardingSeen()
        onDone()
    }
}

/// A tile of the collage in the kit's 327 by 307 frame: where it is, its photo (nil for the tag) and
/// the corner of the frame it rounds, if any.
private struct Tile {
    let x: CGFloat
    let y: CGFloat
    let w: CGFloat
    let h: CGFloat
    let image: String?
    var corners: RectangleCornerRadii = RectangleCornerRadii()
}

private let frameWidth: CGFloat = 327
private let frameHeight: CGFloat = 307

private let tiles: [Tile] = [
    Tile(x: 0, y: 0, w: 222, h: 97, image: "/images/work-01.webp", corners: RectangleCornerRadii(topLeading: 16)),
    Tile(x: 229, y: 0, w: 98, h: 97, image: "/images/work-17.webp", corners: RectangleCornerRadii(topTrailing: 16)),
    Tile(x: 0, y: 105, w: 62, h: 97, image: "/images/work-20.webp"),
    Tile(x: 70, y: 105, w: 152, h: 97, image: "/images/work-04.webp"),
    Tile(x: 229, y: 105, w: 98, h: 155, image: "/images/avatar-05.webp"),
    Tile(x: 0, y: 210, w: 107, h: 97, image: "/images/work-41.webp", corners: RectangleCornerRadii(bottomLeading: 16)),
    Tile(x: 115, y: 210, w: 107, h: 97, image: "/images/onboarding-1.webp"),
    Tile(x: 229, y: 268, w: 98, h: 39, image: nil),
]

/// The gaps between the collage's columns (7 or 8, as the kit draws them), which keep their size.
private let columnGaps: [(CGFloat, CGFloat)] = [(62, 70), (107, 115), (222, 229)]

/// The kit's collage at the width there is: its rows keep their heights and the gaps theirs, only the
/// tiles get wider, so the frame is 307 high on any phone. Photos are cropped to their tiles.
private struct Collage: View {
    var body: some View {
        CollageLayout {
            ForEach(Array(tiles.enumerated()), id: \.offset) { _, tile in
                if let image = tile.image {
                    RemoteImage(path: image)
                        .clipShape(UnevenRoundedRectangle(cornerRadii: tile.corners, style: .circular))
                } else {
                    Text(tr("onboarding", "onboarding_tag"))
                        .pondText(PondType.wordmarkTag)
                        .foregroundStyle(PondColors.textPrimary)
                        .multilineTextAlignment(.center)
                        .accessibilityIdentifier("onboarding_tag")
                        // In the middle of its tile, as Android's Box(contentAlignment = Center).
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
        }
    }
}

private struct CollageLayout: Layout {
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        CGSize(width: proposal.width ?? frameWidth, height: frameHeight)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        // An x of the kit's frame to the width there is: the stretches between gaps grow by the same
        // factor, the gaps stay.
        let gapsWidth = columnGaps.reduce(0) { $0 + $1.1 - $1.0 }
        let stretch = (bounds.width - gapsWidth) / (frameWidth - gapsWidth)
        func x(_ v: CGFloat) -> CGFloat {
            let inGaps = columnGaps.reduce(0) { $0 + min(max(v, $1.0), $1.1) - $1.0 }
            return (v - inGaps) * stretch + inGaps
        }
        for (index, subview) in subviews.enumerated() where index < tiles.count {
            let tile = tiles[index]
            // Each tile ends where the next begins, so the gaps stay as they are.
            let left = x(tile.x)
            let size = ProposedViewSize(width: x(tile.x + tile.w) - left, height: tile.h)
            subview.place(at: CGPoint(x: bounds.minX + left, y: bounds.minY + tile.y), proposal: size)
        }
    }
}
