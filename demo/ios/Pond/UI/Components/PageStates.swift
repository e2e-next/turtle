import SwiftUI

/// A page with nothing to show, laid out as the whole of the kit's 3.4 Password Changed, as Messages
/// has it: on white, the picture, the title in Heading 3 48 under it and the message 16 under that in
/// its 298 frame; the room shared as the kit shares its page, 108 above the picture to 246 under the
/// text; and the action, the kit's Primary button the full width between the 24 margins, at the
/// foot, 24 above the home indicator. Its place is kept when there is no action. For a page whose
/// area reaches the screen's foot (no tab bar under it).
struct PageEmptyState: View {
    let icon: Image
    let title: String
    let testTag: String
    var message: String? = nil
    var actionText: String? = nil
    var onAction: (() -> Void)? = nil
    var actionTestTag: String? = nil

    @State private var contentHeight: CGFloat = 0

    var body: some View {
        GeometryReader { proxy in
            let free = max(0, proxy.size.height - contentHeight - PondSpacing.controlHeight - PondSpacing.xl)
            VStack(spacing: 0) {
                Spacer().frame(height: free * 108 / 354)
                VStack(spacing: 0) {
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
                }
                .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { contentHeight = $0 }
                Spacer(minLength: 0)
                ZStack {
                    if let actionText, let onAction {
                        PrimaryButton(
                            text: actionText,
                            onClick: onAction,
                            testTag: requireTag(actionTestTag, "an empty state's action needs its testTag")
                        )
                    }
                }
                .frame(maxWidth: .infinity)
                .frame(height: PondSpacing.controlHeight)
                Spacer().frame(height: PondSpacing.xl)
            }
            .padding(.horizontal, PondSpacing.gutter)
            .frame(width: proxy.size.width, height: proxy.size.height)
        }
        .background(PondColors.surface)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(testTag)
    }
}

/// A page that failed to load, as PageEmptyState with the no-connection icon and Try again. [message] defaults to the network one.
struct PageErrorState: View {
    let onRetry: () -> Void
    let testTag: String
    let retryTestTag: String
    var message: String? = nil

    var body: some View {
        PageEmptyState(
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
