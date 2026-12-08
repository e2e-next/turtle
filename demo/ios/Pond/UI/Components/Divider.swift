import SwiftUI

/// The kit's "Or" between two Greyscale/100 lines, 8 apart: Caption/Large on onboarding, Body/medium on sign in.
struct OrDivider: View {
    let text: String
    var style: PondTextStyle = PondType.captionLarge

    var body: some View {
        HStack(spacing: 8) {
            PondColors.divider.frame(height: 1).accessibilityHidden(true)
            Text(text)
                .pondText(style)
                .foregroundStyle(PondColors.textTertiary)
                .fixedSize()
            PondColors.divider.frame(height: 1).accessibilityHidden(true)
        }
        .frame(maxWidth: .infinity)
    }
}
