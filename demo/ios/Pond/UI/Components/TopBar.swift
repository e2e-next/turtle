import SwiftUI

/// A page's top bar under the status bar, as the kit's Message page has it: 64 high, back on the
/// left when [onBack] is set, the title in Heading 4 in the middle (a header), [actions] on the
/// right. The buttons are the kit's 40 squares, 16 from the edges. [containerColor] goes on up
/// under the status bar.
struct PondTopBar: View {
    let title: String?
    var titleTestTag: String? = nil
    var onBack: (() -> Void)? = nil
    var backTestTag: String? = nil
    var containerColor: Color = .clear
    var actions: AnyView? = nil

    var body: some View {
        ZStack {
            if let onBack {
                PondIconButton(
                    icon: Image(decorative: "ic_arrow_left"),
                    contentDescription: tr("common", "common_back"),
                    onClick: onBack,
                    testTag: requireTag(backTestTag, "a back button needs its testTag")
                )
                .padding(.leading, 16)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            if let title {
                Text(title)
                    .pondText(PondType.heading4)
                    .foregroundStyle(PondColors.textPrimary)
                    .multilineTextAlignment(.center)
                    .lineLimit(1)
                    .truncationMode(.tail)
                    .padding(.horizontal, 64)
                    .accessibilityAddTraits(.isHeader)
                    .tagIf(titleTestTag)
            }
            if let actions {
                HStack(spacing: 8) { actions }
                    .padding(.trailing, 16)
                    .frame(maxWidth: .infinity, alignment: .trailing)
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: PondSpacing.topBarHeight)
        .background(containerColor.ignoresSafeArea(edges: .top))
    }
}

/// The kit's Timeline and Profile bar: Pond's logo in the middle, [start] and [end] (a
/// PondIconButton each) at the sides. [logoLabel] is the logo's label, the page's name for VoiceOver
/// and turtle, with [logoTestTag].
struct PondLogoTopBar: View {
    let logoLabel: String
    let logoTestTag: String
    var containerColor: Color = .clear
    var start: AnyView? = nil
    var end: AnyView? = nil

    var body: some View {
        ZStack {
            if let start {
                start
                    .padding(.leading, 16)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            PondLogo(size: 24, contentDescription: logoLabel)
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier(logoTestTag)
            if let end {
                end
                    .padding(.trailing, 16)
                    .frame(maxWidth: .infinity, alignment: .trailing)
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: PondSpacing.topBarHeight)
        .background(containerColor.ignoresSafeArea(edges: .top))
    }
}
