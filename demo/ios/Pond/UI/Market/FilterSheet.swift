import SwiftUI
import UIKit

/// The market's filters, in the kit's floating sheet as 4.7 Share draws it, kept under half the
/// screen: the title in Headline 4 36 under the sheet's top, a close icon at its right; then each
/// section as 5.2 Search's "Recent", its name in Headline 4 and "Clear" as its See All (Body/medium,
/// blue), its content 8 under it: the topics as the kit's pills, wrapping inside the sheet; the
/// highest price as a field ("Up to ¥" inside it) beside a slider, which follow each other; In stock
/// only with a switch; and Reset and Show items as the kit's buttons side by side, 48 high as in its
/// sheets. Sections go 8 apart, and the buttons 16 under the switch, closer than the kit's 16 and 24
/// so that the sheet stays under half the screen (TRAITS). Nothing applies until Show items.
///
/// No id anywhere in it, on purpose (demo/TRAITS.md): a sheet with no ids at all, as many real Apps
/// ship one. So it draws its pills, field and buttons itself, as the kit's components set an id. The
/// switch and the slider are the system's, a Switch whose value is 1 or 0 and a Slider whose value
/// is the price in yuan.
struct FilterSheet: View {
    let onApply: (MarketFilters) -> Void
    let onDismiss: () -> Void

    @State private var topic: String?
    @State private var maxPrice: Int?
    @State private var priceText: String
    @State private var inStock: Bool

    init(initial: MarketFilters, onApply: @escaping (MarketFilters) -> Void, onDismiss: @escaping () -> Void) {
        self.onApply = onApply
        self.onDismiss = onDismiss
        _topic = State(initialValue: initial.topic)
        _maxPrice = State(initialValue: initial.maxPrice)
        _priceText = State(initialValue: initial.maxPrice.map(String.init) ?? "")
        _inStock = State(initialValue: initial.inStockOnly)
    }

    var body: some View {
        // The title 36 under the sheet's top, as Share's. With exposeTestTags false the sheet sets no id,
        // so it is given none (Android's is market_filter_sheet, not exposed).
        PondBottomSheet(onDismissRequest: onDismiss, testTag: String(), contentTop: contentTop, exposeTestTags: false) {
            FitOrScroll(maxHeight: maxContentHeight) {
                VStack(alignment: .leading, spacing: 0) {
                    HStack(spacing: 0) {
                        Text(tr("market", "market_filters"))
                            .pondText(PondType.heading4)
                            .foregroundStyle(PondColors.textPrimary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        // No label on purpose (demo/TRAITS.md): an icon-only control nothing names. Its 32
                        // square is centred on the title's line without making the line taller.
                        Button(action: onDismiss) {
                            Image(decorative: "ic_close")
                                .renderingMode(.template)
                                .resizable()
                                .foregroundStyle(PondColors.icon)
                                .frame(width: 24, height: 24)
                                .frame(width: 32, height: 32)
                                .contentShape(PondShapes.rounded(PondShapes.small))
                        }
                        .buttonStyle(PondPressStyle())
                        .frame(height: titleLine)
                    }
                    Spacer().frame(height: PondSpacing.s)

                    FilterSection(name: tr("market", "market_filter_topic"), onClear: { topic = nil }) {
                        FilterFlowLayout(spacing: PondSpacing.s) {
                            ForEach(Topic.allCases, id: \.self) { t in
                                SheetChip(text: t.label, selected: topic == t.id, onSelectedChange: { on in topic = on ? t.id : nil })
                            }
                        }
                    }
                    Spacer().frame(height: PondSpacing.s)

                    FilterSection(
                        name: tr("market", "market_filter_price"),
                        onClear: {
                            maxPrice = nil
                            priceText = ""
                        }
                    ) {
                        HStack(spacing: PondSpacing.l) {
                            PriceField(text: priceText, onChange: { typed in
                                let digits = String(typed.filter(\.isWholeNumber).filter(\.isASCII).prefix(4))
                                priceText = digits
                                maxPrice = Int(digits).flatMap { $0 < maxPriceYuan ? $0 : nil }
                            })
                            .frame(width: priceFieldWidth)
                            PriceSlider(yuan: maxPrice ?? maxPriceYuan, onChange: { yuan in
                                if yuan >= maxPriceYuan {
                                    maxPrice = nil
                                    priceText = ""
                                } else {
                                    maxPrice = yuan
                                    priceText = String(yuan)
                                }
                            })
                        }
                    }
                    Spacer().frame(height: PondSpacing.s)

                    let inStockLabel = tr("market", "market_filter_in_stock")
                    HStack(spacing: 0) {
                        Text(inStockLabel)
                            .pondText(PondType.heading4)
                            .foregroundStyle(PondColors.textPrimary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        // The system's switch, labelled In stock only: the tree's Switch, 1 when on.
                        Toggle(inStockLabel, isOn: $inStock)
                            .labelsHidden()
                            .tint(PondColors.primary)
                    }
                    Spacer().frame(height: PondSpacing.l)

                    HStack(spacing: PondSpacing.m) {
                        SheetButton(text: tr("market", "market_filter_reset"), primary: false, onClick: {
                            topic = nil
                            maxPrice = nil
                            priceText = ""
                            inStock = false
                        })
                        SheetButton(text: tr("market", "market_filter_apply"), primary: true, onClick: {
                            onApply(MarketFilters(topic: topic, maxPrice: maxPrice, inStockOnly: inStock))
                        })
                    }
                }
            }
        }
    }
}

/// The title 36 under the sheet's top, as Share's: 15 under the handle.
private let contentTop: CGFloat = 15

/// The content's room in a card at most 48 % of the screen's height, as Android's sheet is (1168 of
/// 2400 on a Pixel 8): under half the screen on every iPhone (TRAITS), less the handle's 16 and 5, the
/// content's top and the sheet's 24 at the bottom.
@MainActor
private var maxContentHeight: CGFloat {
    let window = UIApplication.shared.connectedScenes
        .compactMap { $0 as? UIWindowScene }
        .flatMap(\.windows)
        .first { $0.isKeyWindow }
    let height = window?.bounds.height ?? 0
    return height * 0.48 - 21 - contentTop - PondSpacing.xl
}

/// [content] as it is while it fits in [maxHeight], else in a scroll view that high (the smaller
/// iPhones), so that the sheet stays under half the screen.
private struct FitOrScroll<Content: View>: View {
    let maxHeight: CGFloat
    @ViewBuilder let content: () -> Content

    @State private var height: CGFloat = 0

    var body: some View {
        let measured = content().onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { height = $0 }
        if height > maxHeight {
            ScrollView { measured }
                .frame(height: maxHeight)
        } else {
            measured
        }
    }
}

/// Headline 4's line: 18/25.2.
private let titleLine: CGFloat = 25.2

/// Room for "Up to ¥" and four digits.
private let priceFieldWidth: CGFloat = 144

/// A section as 5.2 Search's "Recent": the name in Headline 4, "Clear" at the right as its See All
/// (Body/medium in blue), the content 8 under. Each section's Clear is a button of the same name.
private struct FilterSection<Content: View>: View {
    let name: String
    let onClear: () -> Void
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 0) {
                Text(name)
                    .pondText(PondType.heading4)
                    .foregroundStyle(PondColors.textPrimary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Button(action: onClear) {
                    Text(tr("market", "market_filter_clear"))
                        .pondText(PondType.bodyMedium)
                        .foregroundStyle(PondColors.link)
                        .contentShape(PondShapes.rounded(PondShapes.small))
                }
                .buttonStyle(PondPressStyle())
            }
            Spacer().frame(height: PondSpacing.s)
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// PondChip with no id: a pill that toggles, selected when on.
private struct SheetChip: View {
    let text: String
    let selected: Bool
    let onSelectedChange: (Bool) -> Void

    var body: some View {
        Button(action: { onSelectedChange(!selected) }) {
            Text(text)
                .pondText(PondType.captionLarge)
                .foregroundStyle(selected ? PondColors.onPrimary : PondColors.textSecondary)
                .lineLimit(1)
                .padding(.horizontal, 12)
                .frame(height: 36)
                .background(PondShapes.rounded(PondShapes.pill).fill(selected ? PondColors.primary : PondColors.surfaceMuted))
                .contentShape(PondShapes.rounded(PondShapes.pill))
        }
        .buttonStyle(PondPressStyle())
        .accessibilityAddTraits(.isToggle)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// PondTextField, 48 high with "Up to ¥" inside it, and no id: the field is labelled by that text
/// (an iOS text field has no child), its placeholder Any while it is empty. Digits only.
private struct PriceField: View {
    let text: String
    let onChange: (String) -> Void

    @FocusState private var focused: Bool

    var body: some View {
        let prefix = tr("market", "market_filter_price_prefix")
        HStack(spacing: PondSpacing.l) {
            Text(prefix)
                .pondText(PondType.textLarge)
                .foregroundStyle(PondColors.textSecondary)
                .fixedSize()
                .accessibilityHidden(true)
            TextField(
                "",
                text: Binding(get: { text }, set: { onChange($0) }),
                prompt: Text(tr("market", "market_filter_price_any"))
                    .font(PondType.textLarge.font)
                    .foregroundColor(PondColors.textTertiary)
            )
            .font(PondType.titleMedium.font)
            .foregroundStyle(PondColors.textPrimary)
            .tint(PondColors.primary)
            .keyboardType(.numberPad)
            .autocorrectionDisabled()
            .focused($focused)
            .accessibilityLabel(prefix)
        }
        .padding(.horizontal, PondSpacing.l)
        .frame(height: PondSpacing.controlHeightSmall)
        .background(PondShapes.rounded(PondShapes.control).fill(PondColors.surfaceMuted))
        .overlay(PondShapes.rounded(PondShapes.control).strokeBorder(focused ? PondColors.primary : PondColors.border, lineWidth: 1))
        .contentShape(PondShapes.rounded(PondShapes.control))
        .onTapGesture { focused = true }
    }
}

/// The highest price, 0 to maxPriceYuan in whole yuan: the system's slider in Primary, its value in
/// the tree the yuan (where UISlider's own is a percentage), so turtle reads 40 for ¥40.
private struct PriceSlider: View {
    let yuan: Int
    let onChange: (Int) -> Void

    var body: some View {
        Slider(
            value: Binding(get: { Double(yuan) }, set: { onChange(Int($0.rounded()).clamped(0, maxPriceYuan)) }),
            in: 0 ... Double(maxPriceYuan),
            step: 1
        )
        .tint(PondColors.primary)
        .accessibilityValue(String(yuan))
    }
}

/// The kit's Primary and second buttons as its sheets have them, 48 high, with no id: a button
/// with its text inside.
private struct SheetButton: View {
    let text: String
    let primary: Bool
    let onClick: () -> Void

    var body: some View {
        Button(action: onClick) {
            Text(text)
                .pondText(PondType.bodyMediumBold)
                .foregroundStyle(primary ? PondColors.onPrimary : PondColors.primaryText)
                .lineLimit(1)
                .padding(.horizontal, 16)
                .frame(maxWidth: .infinity)
                .frame(height: PondSpacing.controlHeightSmall)
                .background(PondShapes.rounded(PondShapes.control).fill(primary ? PondColors.primary : PondColors.surfaceMuted))
                .contentShape(PondShapes.rounded(PondShapes.control))
        }
        .buttonStyle(PondPressStyle())
    }
}

/// Android's FlowRow: [spacing] between items and between rows, each row as full as it will go.
private struct FilterFlowLayout: Layout {
    let spacing: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = rows(width: proposal.width ?? .infinity, subviews: subviews)
        let height = rows.map(\.height).reduce(0, +) + spacing * CGFloat(max(rows.count - 1, 0))
        let width = rows.map(\.width).max() ?? 0
        return CGSize(width: proposal.width ?? width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for row in rows(width: bounds.width, subviews: subviews) {
            var x = bounds.minX
            for index in row.indices {
                let size = subviews[index].sizeThatFits(.unspecified)
                subviews[index].place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
                x += size.width + spacing
            }
            y += row.height + spacing
        }
    }

    private struct Row {
        var indices: [Int] = []
        var width: CGFloat = 0
        var height: CGFloat = 0
    }

    private func rows(width: CGFloat, subviews: Subviews) -> [Row] {
        var rows: [Row] = []
        var row = Row()
        for (index, subview) in subviews.enumerated() {
            let size = subview.sizeThatFits(.unspecified)
            if !row.indices.isEmpty && row.width + spacing + size.width > width {
                rows.append(row)
                row = Row()
            }
            row.width += (row.indices.isEmpty ? 0 : spacing) + size.width
            row.height = max(row.height, size.height)
            row.indices.append(index)
        }
        if !row.indices.isEmpty { rows.append(row) }
        return rows
    }
}

private extension Int {
    func clamped(_ low: Int, _ high: Int) -> Int { Swift.min(Swift.max(self, low), high) }
}
