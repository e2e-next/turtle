import SwiftUI

/// A row as the kit's chat list draws one: radius 12, 12 inside, [leading] (a 40 avatar) then 12,
/// the title in Body/medium/semibold over the subtitle in Body/small/regular and Greyscale/500; on the
/// right [meta] (a badge) over [value] (a time) in Body/small/regular. At least 62 high. Rows sit 12
/// apart in a list with the page's 24 margin; the row's own 12 lines its avatar up at 36.
/// The row and its parts take their ids from the page: `chat_row`, `chat_row_title`, `chat_row_time`.
/// A container, a button when [onClick] is set.
struct PondListRow: View {
    let title: String
    let testTag: String
    var titleTestTag: String? = nil
    var subtitle: String? = nil
    var subtitleTestTag: String? = nil
    var value: String? = nil
    var valueTestTag: String? = nil
    var leading: AnyView? = nil
    var meta: AnyView? = nil
    var trailing: AnyView? = nil
    var onClick: (() -> Void)? = nil

    var body: some View {
        let row = HStack(spacing: 0) {
            if let leading {
                leading
                Spacer().frame(width: 12)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .pondText(PondType.bodyMediumSemibold)
                    .foregroundStyle(PondColors.textPrimary)
                    .lineLimit(1)
                    .truncationMode(.tail)
                    .tagIf(titleTestTag)
                if let subtitle {
                    Text(subtitle)
                        .pondText(PondType.bodySmall)
                        .foregroundStyle(PondColors.textSecondary)
                        .lineLimit(1)
                        .truncationMode(.tail)
                        .tagIf(subtitleTestTag)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if meta != nil || value != nil {
                Spacer().frame(width: 8)
                VStack(alignment: .trailing, spacing: 4) {
                    meta
                    if let value {
                        Text(value)
                            .pondText(PondType.bodySmall)
                            .foregroundStyle(PondColors.textSecondary)
                            .lineLimit(1)
                            .tagIf(valueTestTag)
                    }
                }
            }
            if let trailing {
                Spacer().frame(width: 8)
                trailing
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, minHeight: 62)
        .background(PondShapes.rounded(PondShapes.control).fill(PondColors.surface))
        .clipShape(PondShapes.rounded(PondShapes.control))
        .accessibilityElement(children: .contain)

        Group {
            if let onClick {
                row
                    .contentShape(PondShapes.rounded(PondShapes.control))
                    .onTapGesture(perform: onClick)
                    .accessibilityAddTraits(.isButton)
                    .accessibilityAction(.default, onClick)
            } else {
                row
            }
        }
        .accessibilityIdentifier(testTag)
    }
}

/// A menu row as the kit's Profile More sheet has it: a 20 icon, 16, the text in Body/Large, and a
/// Greyscale/100 line 16 under it from the text's start unless [divider] is false (the last row).
/// Rows go 16 apart. [destructive] draws it in coral (Log out). One button, labelled with its text.
struct PondMenuRow: View {
    let icon: Image
    let text: String
    let onClick: () -> Void
    let testTag: String
    var destructive: Bool = false
    var divider: Bool = true

    var body: some View {
        let tint = destructive ? PondColors.error : PondColors.icon
        Button(action: onClick) {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 16) {
                    icon
                        .renderingMode(.template)
                        .resizable()
                        .foregroundStyle(tint)
                        .frame(width: 20, height: 20)
                    Text(text)
                        .pondText(PondType.textLarge)
                        .foregroundStyle(destructive ? PondColors.error : PondColors.textPrimary)
                }
                .frame(height: 24)
                if divider {
                    // The kit's row is 40 high with its line on the bottom edge, so rows 16 apart are 56 apart.
                    Spacer().frame(height: 15)
                    PondColors.divider
                        .frame(height: 1)
                        .padding(.leading, 36)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(PondPressStyle())
        .accessibilityLabel(text)
        .accessibilityIdentifier(testTag)
    }
}
