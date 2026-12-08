import SwiftUI

/// The kit's count, as its chat list has it: a 20 circle in Primary with the number in white Inter
/// Medium 12/16; it widens into a pill past one digit, and above 99 shows 99+. One element, its
/// label the number.
struct PondBadge: View {
    let count: Int
    let testTag: String

    var body: some View {
        Text(count > 99 ? "99+" : String(count))
            .pondText(PondType.captionSmall)
            .foregroundStyle(PondColors.onBadge)
            .padding(.horizontal, 5)
            .frame(minWidth: 20, minHeight: 20)
            .background(Capsule().fill(PondColors.badge))
            .fixedSize()
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier(testTag)
    }
}

/// An 8 dot in Primary for "something new" where a count would be too much.
struct PondDot: View {
    let testTag: String

    var body: some View {
        Circle()
            .fill(PondColors.badge)
            .frame(width: 8, height: 8)
            .accessibilityElement()
            .accessibilityIdentifier(testTag)
    }
}
