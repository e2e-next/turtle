import SwiftUI

/// A page with nothing to show, drawn as the kit's Password Changed: its picture (a card with [icon]
/// on its screen, a speech bubble and three sparkles round a 120 Primary/50 circle) 44 below the top
/// of the page's area (the kit's 108 below the status bar, less the 64 top bar), 48 to the title in
/// Heading 3, 16 to the message in the kit's 14/19.6, both centred in its 298 wide text frame; then
/// maybe one action, 32 below. A container: [testTag] with the action's id inside.
struct EmptyState: View {
    let icon: Image
    let title: String
    let testTag: String
    var message: String? = nil
    var actionText: String? = nil
    var onAction: (() -> Void)? = nil
    var actionTestTag: String? = nil

    var body: some View {
        VStack(spacing: 0) {
            Spacer().frame(height: 44)
            Illustration(icon: icon)
            Spacer().frame(height: 48)
            Text(title)
                .pondText(PondType.heading3)
                .foregroundStyle(PondColors.textPrimary)
                .multilineTextAlignment(.center)
                .frame(maxWidth: stateTextWidth)
                .fixedSize(horizontal: false, vertical: true)
            if let message {
                Spacer().frame(height: 16)
                Text(message)
                    .pondText(PondType.pictureBody)
                    .foregroundStyle(PondColors.pictureText)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: stateTextWidth)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let actionText, let onAction {
                Spacer().frame(height: 32)
                PrimaryButton(
                    text: actionText,
                    onClick: onAction,
                    testTag: requireTag(actionTestTag, "an empty state's action needs its testTag")
                )
                .frame(maxWidth: 327)
            }
        }
        .padding(.horizontal, 24)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(testTag)
    }
}

/// The kit's text frame under its picture.
let stateTextWidth: CGFloat = 298

/// A page still loading: a Primary spinner in the middle, labelled "Loading".
struct LoadingState: View {
    let testTag: String

    var body: some View {
        ProgressView()
            .progressViewStyle(.circular)
            .tint(PondColors.primary)
            .controlSize(.large)
            .frame(width: 32, height: 32)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(tr("common", "common_loading"))
            .accessibilityIdentifier(testTag)
    }
}

/// A page that failed to load, as EmptyState with the no-connection icon, and "Try again". [message] defaults to the network one.
struct ErrorState: View {
    let onRetry: () -> Void
    let testTag: String
    let retryTestTag: String
    var message: String? = nil

    var body: some View {
        EmptyState(
            icon: Image(decorative: "ic_wifi_off"),
            title: tr("common", "common_error_title"),
            testTag: testTag,
            message: message ?? tr("common", "common_error_network"),
            actionText: tr("common", "common_retry"),
            onAction: onRetry,
            actionTestTag: retryTestTag
        )
    }
}

/// The kit's Password Changed picture, in its 190 by 159 frame and at its places: the Primary/50
/// circle; inside it, cut off by it, a white card (radius 10, the raised shadow) with its grabber and a
/// screen from Primary/300 to /500 holding a white tile with [icon] (where the kit has a lock) and two
/// Primary/600 lines; a white speech bubble with four green stars over the card's right edge; and the
/// Goldenrod, Greyscale/200 and green sparkles. The circle sits 6 left of the frame's middle, as drawn.
/// Decoration only: it is not in the accessibility tree. EmptyPictureView shows it in a UIKit page.
struct Illustration: View {
    let icon: Image?

    var body: some View {
        ZStack(alignment: .topLeading) {
            ZStack(alignment: .topLeading) {
                PondColors.primaryContainer
                // The card, in the circle's own coordinates (the kit's card at 56,58 of the frame).
                ZStack(alignment: .topLeading) {
                    Capsule()
                        .fill(PondColors.ornament)
                        .frame(width: 18, height: 2)
                        .offset(x: 24, y: 9)
                    ZStack(alignment: .topLeading) {
                        ZStack {
                            PondShapes.rounded(4).fill(PondColors.surface)
                            icon?
                                .renderingMode(.template)
                                .resizable()
                                .foregroundStyle(PondColors.primary)
                                .frame(width: 15, height: 15)
                        }
                        .frame(width: 21, height: 21)
                        .offset(x: 4, y: 14)
                        Capsule().fill(PondColors.pictureLine).frame(width: 37, height: 3).offset(x: 4, y: 43)
                        Capsule().fill(PondColors.pictureLine).frame(width: 28, height: 3).offset(x: 4, y: 49)
                    }
                    .frame(width: 58, height: 76, alignment: .topLeading)
                    .background(
                        PondShapes.rounded(6).fill(
                            LinearGradient(
                                colors: [PondColors.pictureScreenTop, PondColors.pictureScreenBottom],
                                startPoint: UnitPoint(x: 1, y: -1.1),
                                endPoint: UnitPoint(x: 0, y: 1.2)
                            )
                        )
                    )
                    .offset(x: 4, y: 15)
                }
                .frame(width: 67, height: 91, alignment: .topLeading)
                .background(PondShapes.rounded(10).fill(PondColors.surface))
                .pondShadow(PondShadows.raised, shape: PondShapes.rounded(10))
                .offset(x: 27, y: 32)
            }
            .frame(width: 120, height: 120, alignment: .topLeading)
            .clipShape(Circle())
            .offset(x: 29, y: 26)

            // Four stars 9 across, at 7, 20, 32 and 46 from the bubble's left, 9 from its top.
            ZStack(alignment: .topLeading) {
                ForEach([7.0, 20.0, 32.0, 46.0], id: \.self) { x in
                    StarShape()
                        .fill(PondColors.pictureGreen)
                        .frame(width: 9, height: 9)
                        .offset(x: x, y: 9)
                }
            }
            .frame(width: 62, height: 32, alignment: .topLeading)
            .background(BubbleShape().fill(PondColors.surface))
            .pondShadow(PondShadows.callout, shape: BubbleShape())
            .offset(x: 94, y: 78)

            // Each sparkle centred where the kit's is and as big as it shows (11, 9 and 14 across), leaning as it does.
            Sparkle(color: PondColors.warning, size: 13, rotation: 25).offset(x: 7.25 - 6.5, y: 7.5 - 6.5)
            Sparkle(color: PondColors.ornament, size: 11, rotation: 15).offset(x: 183.25 - 5.5, y: 64.25 - 5.5)
            Sparkle(color: PondColors.pictureGreen, size: 17, rotation: 20).offset(x: 10.75 - 8.5, y: 148 - 8.5)
        }
        .frame(width: 190, height: 159, alignment: .topLeading)
        .accessibilityHidden(true)
    }
}

/// The bubble: a 62 by 26 box with radius 2 and a tail under its left part, down to 32.
private struct BubbleShape: Shape {
    func path(in rect: CGRect) -> Path {
        let u = rect.width / 62
        var path = Path(roundedRect: CGRect(x: 0, y: 0, width: rect.width, height: 26 * u), cornerRadius: 2 * u)
        path.move(to: CGPoint(x: 9 * u, y: 25 * u))
        path.addLine(to: CGPoint(x: 12.5 * u, y: 32 * u))
        path.addLine(to: CGPoint(x: 20 * u, y: 25 * u))
        path.closeSubpath()
        return path
    }
}

/// An eight-pointed star filling its square, as the kit's asterisks for a hidden password.
private struct StarShape: Shape {
    func path(in rect: CGRect) -> Path {
        let r = min(rect.width, rect.height) / 2
        let center = CGPoint(x: rect.midX, y: rect.midY)
        var path = Path()
        for i in 0..<16 {
            let radius = i % 2 == 0 ? r : r * 0.5
            let angle = CGFloat.pi * CGFloat(i) / 8 - CGFloat.pi / 2
            let point = CGPoint(x: center.x + radius * cos(angle), y: center.y + radius * sin(angle))
            if i == 0 { path.move(to: point) } else { path.addLine(to: point) }
        }
        path.closeSubpath()
        return path
    }
}
