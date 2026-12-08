import SwiftUI

/// One tab of PondTabBar. [label] is not drawn: the kit's tabs are icons only, and the label is the
/// tab's accessibility label, what VoiceOver and turtle read. [testTag] is the tab's own id (`tab_cart`).
/// [selectedIcon] is drawn as it is (Primary with white details), [icon] is tinted Greyscale/900.
/// [avatar] makes the tab the kit's avatar tab instead (the Me tab), showing [avatarPath].
struct TabBarItem {
    let label: String
    let testTag: String
    var icon: Image? = nil
    var selectedIcon: Image? = nil
    /// Shows `tab_badge` with this count when it is above 0.
    var badge: Int = 0
    var avatar: Bool = false
    var avatarPath: String? = nil
}

/// The kit's Bottom Tabs: a white bar with a 2 high Greyscale/100 line on top, the tabs in equal
/// cells, 24 icons 26 below the line. The selected tab's icon is filled in Primary (an avatar gets a
/// Primary/400 ring) and a 24 by 2 Primary bar sits on the line above it. 61 high above the home
/// indicator, its white going on under it.
/// Every tab is a container with the same child ids, `tab_icon` and `tab_badge`, so a test chains
/// `tab_cart` > `tab_badge`; the tab itself is a button, selected when it is.
struct PondTabBar: View {
    let items: [TabBarItem]
    let selectedIndex: Int
    let onSelect: (Int) -> Void

    var body: some View {
        ZStack(alignment: .top) {
            // The line on top; the selected tab's bar is drawn over it.
            PondColors.divider
                .frame(height: 2)
                .accessibilityHidden(true)
            HStack(spacing: 0) {
                ForEach(Array(items.enumerated()), id: \.offset) { index, item in
                    TabCell(item: item, selected: index == selectedIndex, onSelect: { onSelect(index) })
                }
            }
            .padding(.horizontal, 8)
        }
        .frame(maxWidth: .infinity)
        .frame(height: PondSpacing.tabBarHeight)
        .background(PondColors.surface.ignoresSafeArea(edges: .bottom))
    }
}

private struct TabCell: View {
    let item: TabBarItem
    let selected: Bool
    let onSelect: () -> Void

    var body: some View {
        ZStack(alignment: .top) {
            TabIcon(item: item, selected: selected)
                .overlay(alignment: .topTrailing) {
                    if item.badge > 0 {
                        PondBadge(count: item.badge, testTag: "tab_badge")
                            .offset(x: 10, y: -10)
                    }
                }
                .padding(.top, 26)
            if selected {
                PondColors.primary
                    .frame(width: 24, height: 2)
                    .accessibilityHidden(true)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .contentShape(Rectangle())
        .onTapGesture(perform: onSelect)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(item.label)
        .accessibilityAddTraits(selected ? [.isButton, .isSelected] : .isButton)
        .accessibilityAction(.default, onSelect)
        .accessibilityIdentifier(item.testTag)
    }
}

/// The tab's 24 icon, `tab_icon`: an element of its own with no label, as Android's has none.
private struct TabIcon: View {
    let item: TabBarItem
    let selected: Bool

    var body: some View {
        ZStack {
            if item.avatar {
                // The ring goes outside the 24 circle, so a selected avatar does not move.
                PondAvatar(imagePath: item.avatarPath, size: 24, ring: selected ? PondColors.ring : nil)
            } else if selected, let selectedIcon = item.selectedIcon {
                selectedIcon
                    .renderingMode(.original)
                    .resizable()
            } else if let icon = item.icon {
                icon
                    .renderingMode(.template)
                    .resizable()
                    .foregroundStyle(PondColors.icon)
            }
        }
        .frame(width: 24, height: 24)
        .accessibilityElement(children: .ignore)
        .accessibilityAddTraits(.isImage)
        .accessibilityIdentifier("tab_icon")
    }
}
