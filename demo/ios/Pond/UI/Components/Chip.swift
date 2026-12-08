import SwiftUI

/// A pill that toggles, in the shape of the kit's like pill: 36 high, radius 10, 12 inside, Caption/Large.
/// Greyscale/50 with Greyscale/500 text when off, Primary with white text when on. A toggle in the
/// tree (Android's checkbox role), selected when on.
struct PondChip: View {
    let text: String
    let selected: Bool
    let onSelectedChange: (Bool) -> Void
    let testTag: String
    var enabled: Bool = true

    var body: some View {
        let color = !enabled ? PondColors.textTertiary : selected ? PondColors.onPrimary : PondColors.textSecondary
        Button(action: { onSelectedChange(!selected) }) {
            Text(text)
                .pondText(PondType.captionLarge)
                .foregroundStyle(color)
                .lineLimit(1)
                .padding(.horizontal, 12)
                .frame(height: 36)
                .background(PondShapes.rounded(PondShapes.pill).fill(selected ? PondColors.primary : PondColors.surfaceMuted))
                .contentShape(PondShapes.rounded(PondShapes.pill))
        }
        .buttonStyle(PondPressStyle())
        .disabled(!enabled)
        .accessibilityAddTraits(.isToggle)
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityIdentifier(testTag)
    }
}

/// The kit's counter pill under a post: a 20 icon and a count in Caption/Large, 6 apart, 36 high with
/// radius 10. [active] fills it coral with white (a liked post); otherwise it has no fill and Greyscale/500.
struct PondCountPill: View {
    let icon: Image
    let count: String?
    let contentDescription: String
    let onClick: () -> Void
    let testTag: String
    var active: Bool = false

    var body: some View {
        let content = active ? PondColors.onPrimary : PondColors.textSecondary
        Button(action: onClick) {
            HStack(spacing: 6) {
                icon
                    .renderingMode(.template)
                    .resizable()
                    .frame(width: 20, height: 20)
                    .foregroundStyle(content)
                if let count {
                    Text(count)
                        .pondText(PondType.captionLarge)
                        .foregroundStyle(content)
                }
            }
            .padding(.horizontal, 12)
            .frame(height: 36)
            .background(PondShapes.rounded(PondShapes.pill).fill(active ? PondColors.like : Color.clear))
            .contentShape(PondShapes.rounded(PondShapes.pill))
        }
        .buttonStyle(PondPressStyle())
        .accessibilityLabel(contentDescription)
        .accessibilityValue(count ?? "")
        .accessibilityIdentifier(testTag)
    }
}
