import SwiftUI

/// One tab of PondSegmentedTabs: its text and its id (`feed_tab_latest`), a literal at the call site.
struct SegmentedTab {
    let label: String
    let testTag: String
}

/// The kit's segmented control (2.3 OTP Verification's Email / Phone): equal tabs across the width,
/// 44 high, the text in Tittle/Large 11 from the top, Primary when selected and Text/Secondary when
/// not, and 12 under it a 1 high line, Primary under the selected tab and the kit's Gray under the
/// others. Each tab is a button with the selected trait, so VoiceOver and turtle read which one is.
struct PondSegmentedTabs: View {
    let tabs: [SegmentedTab]
    let selectedIndex: Int
    let onSelect: (Int) -> Void

    var body: some View {
        HStack(spacing: 1) {
            ForEach(Array(tabs.enumerated()), id: \.offset) { index, tab in
                let selected = index == selectedIndex
                Button(action: { onSelect(index) }) {
                    VStack(spacing: 0) {
                        Spacer().frame(height: 11)
                        Text(tab.label)
                            .pondText(PondType.titleLarge)
                            .foregroundStyle(selected ? PondColors.primaryText : PondColors.textSubtle)
                            .multilineTextAlignment(.center)
                            .lineLimit(1)
                            .padding(.horizontal, 8)
                        Spacer(minLength: 0)
                        PondShapes.rounded(PondShapes.small)
                            .fill(selected ? PondColors.primary : PondColors.dividerSoft)
                            .frame(height: 1)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .contentShape(Rectangle())
                }
                .buttonStyle(PondPressStyle())
                .accessibilityAddTraits(selected ? .isSelected : [])
                .accessibilityIdentifier(tab.testTag)
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: 44)
    }
}
