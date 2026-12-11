import SwiftUI

/// The Cart tab, composed from the kit's 6.4 Activity on white: under 4.11 Chat's top bar, sections
/// 24 apart, each named in Headline 4 and Greyscale/500, their rows 16 apart with a Greyscale/100 line
/// under each. A line is an Activity row: the item's photo in the Activity's 40 circle, its title in
/// Body/medium and price in Primary, the quantity between minus and plus in the kit's field squares,
/// and at the right, in the place of the Activity's 48 thumbnail, Remove (Iconly Delete) in 4.11's 48
/// field square, which asks first in the kit-style dialog. Coupons: 4.11's search row (the field with
/// its 24 icon, and the 48 square, here Apply), the server's error under the row, then each coupon as
/// an Activity row (a Primary/50 circle with Iconly Ticket, its code and what it takes off) ending in
/// the kit's small button, Use or Remove, the same width either way. The summary is 7.4 Edit
/// Profile's label and value rows, Subtotal, Discount and Total, and Checkout, the kit's Primary
/// button, 24 under them; the page ends on the kit's Bottom Tabs alone. Empty and failing as 3.4
/// Password Changed, with the button at the foot; loading as the item page, the lines' shapes in the
/// kit's Gray.
///
/// [vm] belongs to TabModels, so the cart and the place in it outlive a switch of tabs.
struct CartScreen: View {
    let vm: CartViewModel

    @Environment(Navigator.self) private var navigator

    var body: some View {
        let state = vm.state
        VStack(spacing: 0) {
            PondTopBar(title: tr("cart", "cart_title"), titleTestTag: "cart_title")
            Group {
                if let cart = state.cart {
                    if cart.items.isEmpty {
                        PageEmptyState(
                            icon: Image(decorative: "ic_buy"),
                            title: tr("cart", "cart_empty_title"),
                            testTag: "cart_empty",
                            message: tr("cart", "cart_empty_message"),
                            actionText: tr("cart", "cart_start_shopping"),
                            onAction: { navigator.push(.market) },
                            actionTestTag: "cart_start_shopping"
                        )
                    } else {
                        CartContent(cart: cart, state: state, vm: vm, onCheckout: {
                            navigator.push(.checkout(total: cart.total, count: cart.count))
                        })
                    }
                } else if state.loading {
                    LoadingLines()
                } else if state.error == .server {
                    // A server that answered with an error is not a connection that failed.
                    PageEmptyState(
                        icon: Image(decorative: "ic_danger"),
                        title: tr("common", "common_error_title"),
                        testTag: "cart_error",
                        message: tr("cart", "cart_error_server"),
                        actionText: tr("common", "common_retry"),
                        onAction: { vm.load() },
                        actionTestTag: "cart_retry"
                    )
                } else {
                    PageErrorState(onRetry: { vm.load() }, testTag: "cart_error", retryTestTag: "cart_retry")
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .background(PondColors.background)
        // Each time the tab shows, and on coming back from the market, an item or checkout; checkout
        // leaves the line its order was short of.
        .onAppear {
            let short = CartShortLine.pending
            CartShortLine.pending = nil
            vm.load(short: short)
        }
        .pondDialog(isPresented: Binding(get: { vm.state.confirmRemove != nil }, set: { if !$0 { vm.cancelRemove() } })) {
            if let line = vm.state.confirmRemove {
                PondDialog(
                    title: tr("cart", "cart_remove_title"),
                    confirmText: tr("cart", "cart_remove"),
                    onConfirm: vm.remove,
                    onDismissRequest: vm.cancelRemove,
                    testTag: "cart_remove_dialog",
                    confirmTestTag: "cart_remove_confirm",
                    text: tr("cart", "cart_remove_text", line.item.title),
                    titleTestTag: "cart_remove_title",
                    textTestTag: "cart_remove_text",
                    dismissText: tr("cart", "cart_remove_keep"),
                    dismissTestTag: "cart_remove_keep",
                    destructive: true
                )
            }
        }
    }
}

/// The lines, the coupons and the summary in one scroll, each row its own scroll target so the place
/// is kept across a switch of tabs (CONVENTIONS, "Navigation and back").
private struct CartContent: View {
    let cart: Cart
    let state: CartState
    let vm: CartViewModel
    let onCheckout: () -> Void

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    SectionTitle(trPlural("cart", "cart_items", cart.count), titleTestTag: "cart_count")
                        .id("count")
                    ForEach(cart.items, id: \.item.id) { line in
                        Rowed {
                            LineRow(
                                line: line,
                                busy: state.busyItem == line.item.id,
                                problem: state.lineProblem?.itemId == line.item.id ? state.lineProblem?.problem : nil,
                                onLess: { vm.less(line) },
                                onMore: { vm.more(line) },
                                onRemove: { vm.askRemove(line) }
                            )
                        }
                        .padding(.top, PondSpacing.l)
                        .id("line_" + line.item.id)
                    }
                    SectionTitle(tr("cart", "cart_coupons"), titleTestTag: "cart_coupons_title")
                        .padding(.top, PondSpacing.xl)
                        .id("coupons")
                    CouponField(state: state, vm: vm)
                        .padding(.top, PondSpacing.l)
                        .id("coupon_field")
                    ForEach(cart.coupons, id: \.code) { coupon in
                        Rowed {
                            CouponRow(
                                coupon: coupon,
                                applied: true,
                                enabled: !state.couponBusy,
                                onClick: { vm.removeCoupon(coupon.code) },
                                rowTestTag: "cart_coupon",
                                codeTestTag: "cart_coupon_code",
                                titleTestTag: "cart_coupon_title",
                                buttonTestTag: "cart_coupon_remove"
                            )
                        }
                        .padding(.top, PondSpacing.l)
                        .id("coupon_" + coupon.code)
                    }
                    ForEach(cart.availableCoupons, id: \.code) { coupon in
                        Rowed {
                            CouponRow(
                                coupon: coupon,
                                applied: false,
                                enabled: !state.couponBusy,
                                onClick: { vm.use(coupon.code) },
                                rowTestTag: "cart_offer",
                                codeTestTag: "cart_offer_code",
                                titleTestTag: "cart_offer_title",
                                buttonTestTag: "cart_offer_use"
                            )
                        }
                        .padding(.top, PondSpacing.l)
                        .id("offer_" + coupon.code)
                    }
                    SectionTitle(tr("cart", "cart_summary"), titleTestTag: "cart_summary_title")
                        .padding(.top, PondSpacing.xl)
                        .id("summary_title")
                    VStack(spacing: PondSpacing.m) {
                        SummaryRow(label: tr("cart", "cart_subtotal"), value: marketPrice(cart.subtotal), valueTestTag: "cart_subtotal")
                        SummaryRow(
                            label: tr("cart", "cart_discount"),
                            value: cart.discount > 0 ? tr("cart", "cart_discount_value", marketPrice(cart.discount)) : marketPrice(0),
                            valueTestTag: "cart_discount"
                        )
                        SummaryRow(label: tr("cart", "cart_total"), value: marketPrice(cart.total), valueTestTag: "cart_total")
                    }
                    .accessibilityElement(children: .contain)
                    .accessibilityIdentifier("cart_summary")
                    .padding(.top, PondSpacing.l)
                    .id("summary")
                    PrimaryButton(text: tr("cart", "cart_checkout"), onClick: onCheckout, testTag: "cart_checkout")
                        .padding(.top, PondSpacing.xl)
                        .id("checkout")
                }
                .scrollTargetLayout()
                .padding(.horizontal, PondSpacing.gutter)
                .padding(.top, PondSpacing.s)
                .padding(.bottom, PondSpacing.xl)
                // A tap outside the coupon field puts the keyboard away (the controls take their own taps first).
                .contentShape(Rectangle())
                .onTapGesture { dismissKeyboard() }
            }
            .scrollPosition(id: Binding(get: { vm.scroll }, set: { vm.scroll = $0 }))
            .onAppear {
                // scrollPosition brings a kept row back only when it is out of sight from the top.
                guard let id = vm.scroll else { return }
                DispatchQueue.main.async { proxy.scrollTo(id, anchor: .top) }
            }
            .onChange(of: state.revealLines, initial: true) { _, reveal in
                guard reveal else { return }
                withAnimation { proxy.scrollTo("count", anchor: .top) }
                vm.linesRevealed()
            }
        }
    }
}

/// An Activity section's name: Headline 4 in Greyscale/500, the rows 16 under it.
private struct SectionTitle: View {
    let title: String
    let titleTestTag: String

    init(_ title: String, titleTestTag: String) {
        self.title = title
        self.titleTestTag = titleTestTag
    }

    var body: some View {
        Text(title)
            .pondText(PondType.heading4)
            .foregroundStyle(PondColors.textSecondary)
            .accessibilityIdentifier(titleTestTag)
    }
}

/// A row and the Activity's Greyscale/100 line 16 under it.
private struct Rowed<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(spacing: PondSpacing.l) {
            content()
            Rectangle().fill(PondColors.divider).frame(height: 1)
        }
    }
}

private struct LineRow: View {
    let line: Line
    let busy: Bool
    let problem: CartProblem?
    let onLess: () -> Void
    let onMore: () -> Void
    let onRemove: () -> Void

    var body: some View {
        HStack(alignment: .top, spacing: PondSpacing.l) {
            RemoteImage(path: line.item.image)
                .frame(width: 40, height: 40)
                .clipShape(Circle())
                // An id alone keeps it in the tree, as Android's testTag on the image does.
                .accessibilityElement(children: .ignore)
                .accessibilityAddTraits(.isImage)
                .accessibilityHidden(false)
                .accessibilityIdentifier("cart_item_photo")
            VStack(alignment: .leading, spacing: PondSpacing.xs) {
                Text(line.item.title)
                    .pondText(PondType.bodyMedium)
                    .foregroundStyle(PondColors.textPrimary)
                    .lineLimit(2)
                    .truncationMode(.tail)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("cart_item_title")
                Text(marketPrice(line.item.price))
                    .pondText(PondType.bodyMediumBold)
                    .foregroundStyle(PondColors.primaryText)
                    .accessibilityIdentifier("cart_item_price")
                // 8 between the squares and the count, as Android keeps them apart for leftOf and rightOf.
                HStack(spacing: PondSpacing.s) {
                    StepButton(
                        icon: "ic_minus",
                        label: tr("cart", "cart_quantity_less"),
                        enabled: !busy && line.quantity > 1,
                        onClick: onLess,
                        testTag: "cart_item_less"
                    )
                    Text(String(line.quantity))
                        .pondText(PondType.heading5)
                        .foregroundStyle(PondColors.textPrimary)
                        .multilineTextAlignment(.center)
                        .frame(width: 32)
                        .accessibilityIdentifier("cart_item_quantity")
                    StepButton(
                        icon: "ic_plus_line",
                        label: tr("cart", "cart_quantity_more"),
                        enabled: !busy,
                        onClick: onMore,
                        testTag: "cart_item_more"
                    )
                }
                .padding(.top, PondSpacing.xs)
                if let problem {
                    Text(problem.text)
                        .pondText(PondType.textSmall)
                        .foregroundStyle(PondColors.error)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.top, PondSpacing.xs)
                        .accessibilityIdentifier("cart_item_error")
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            FieldSquare(
                icon: "ic_delete",
                label: tr("cart", "cart_remove"),
                enabled: !busy,
                onClick: onRemove,
                testTag: "cart_item_remove"
            )
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("cart_item")
    }
}

/// 4.11 Chat's square beside its search field: 48, radius 12, Greyscale/50 with a 1 Greyscale/100
/// line inside, a 24 icon in Greyscale/900. [label] is what VoiceOver and turtle read; [loading] shows
/// the kit's Primary spinner in place of the icon.
private struct FieldSquare: View {
    let icon: String
    let label: String
    let enabled: Bool
    let onClick: () -> Void
    let testTag: String
    var loading = false

    var body: some View {
        Button(action: { if !loading { onClick() } }) {
            ZStack {
                if loading {
                    ProgressView()
                        .progressViewStyle(.circular)
                        .tint(PondColors.primary)
                        .frame(width: 20, height: 20)
                } else {
                    Image(decorative: icon)
                        .renderingMode(.template)
                        .resizable()
                        .frame(width: 24, height: 24)
                        .foregroundStyle(PondColors.icon)
                }
            }
            .frame(width: 48, height: 48)
            .background(PondShapes.rounded(PondShapes.control).fill(PondColors.surfaceMuted))
            .overlay(PondShapes.rounded(PondShapes.control).strokeBorder(PondColors.border, lineWidth: 1))
            .contentShape(PondShapes.rounded(PondShapes.control))
        }
        .buttonStyle(PondPressStyle())
        .disabled(!enabled)
        .accessibilityLabel(label)
        .accessibilityIdentifier(testTag)
    }
}

/// The item page's quantity square at the kit's small size: 32, radius 8, Greyscale/50 with a
/// Greyscale/100 line, its 16 icon Greyscale/400 while disabled.
private struct StepButton: View {
    let icon: String
    let label: String
    let enabled: Bool
    let onClick: () -> Void
    let testTag: String

    var body: some View {
        Button(action: onClick) {
            Image(decorative: icon)
                .renderingMode(.template)
                .resizable()
                .frame(width: 16, height: 16)
                .foregroundStyle(enabled ? PondColors.icon : PondColors.textTertiary)
                .frame(width: 32, height: 32)
                .background(PondShapes.rounded(PondShapes.small).fill(PondColors.surfaceMuted))
                .overlay(PondShapes.rounded(PondShapes.small).strokeBorder(PondColors.border, lineWidth: 1))
                .contentShape(PondShapes.rounded(PondShapes.small))
        }
        .buttonStyle(PondPressStyle())
        .disabled(!enabled)
        .accessibilityLabel(label)
        .accessibilityIdentifier(testTag)
    }
}

/// 4.11 Chat's search row: the field (48 high, its 24 icon 16 in, here Iconly Ticket) and, 16 to its
/// right, the 48 square, here Apply. A refusal turns the field's line coral and shows under the whole
/// row, from the page's margin; tapped with nothing typed, it says so there.
private struct CouponField: View {
    let state: CartState
    let vm: CartViewModel

    var body: some View {
        let problem = state.couponProblem
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .center, spacing: PondSpacing.l) {
                PondTextField(
                    value: state.couponCode,
                    onValueChange: vm.onCouponCodeChange,
                    placeholder: tr("cart", "cart_coupon_placeholder"),
                    testTag: "cart_coupon_field",
                    height: PondSpacing.controlHeightSmall,
                    submitLabel: .done,
                    onEnter: vm.applyTyped,
                    leading: AnyView(
                        Image(decorative: "ic_ticket")
                            .renderingMode(.template)
                            .resizable()
                            .frame(width: 24, height: 24)
                            .foregroundStyle(PondColors.icon)
                    )
                )
                // The field's own error would sit 4 inside the margin and wrap at the field's width:
                // only its coral line is drawn here, over the field's.
                .overlay {
                    if problem != nil {
                        PondShapes.rounded(PondShapes.control)
                            .strokeBorder(PondColors.error, lineWidth: 1)
                            .allowsHitTesting(false)
                    }
                }
                FieldSquare(
                    icon: "ic_check",
                    label: tr("cart", "cart_coupon_apply"),
                    enabled: true,
                    onClick: vm.applyTyped,
                    testTag: "cart_coupon_apply",
                    loading: state.couponBusy && !state.couponCode.trimmingCharacters(in: .whitespaces).isEmpty
                )
            }
            if let problem {
                Text(problem.text)
                    .pondText(PondType.bodySmall)
                    .foregroundStyle(PondColors.error)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, PondSpacing.s)
                    .accessibilityIdentifier("cart_coupon_error")
            }
        }
    }
}

/// An Activity row: the 40 circle with Iconly Ticket (Primary/50, filled Primary once applied, as the
/// kit's selected pill), the code over what it takes off, and the kit's small button: Use, or Remove
/// in its tonal style, both as wide as Remove is.
private struct CouponRow: View {
    let coupon: Coupon
    let applied: Bool
    let enabled: Bool
    let onClick: () -> Void
    let rowTestTag: String
    let codeTestTag: String
    let titleTestTag: String
    let buttonTestTag: String

    var body: some View {
        HStack(alignment: .center, spacing: PondSpacing.l) {
            Image(decorative: "ic_ticket")
                .renderingMode(.template)
                .resizable()
                .frame(width: 20, height: 20)
                .foregroundStyle(applied ? PondColors.onPrimary : PondColors.primary)
                .frame(width: 40, height: 40)
                .background(Circle().fill(applied ? PondColors.primary : PondColors.primaryContainer))
            VStack(alignment: .leading, spacing: PondSpacing.xs) {
                Text(coupon.code)
                    .pondText(PondType.bodyMediumSemibold)
                    .foregroundStyle(PondColors.textPrimary)
                    .accessibilityIdentifier(codeTestTag)
                Text(coupon.title)
                    .pondText(PondType.textSmall)
                    .foregroundStyle(PondColors.textTertiary)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier(titleTestTag)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            CouponButton(
                text: tr("cart", applied ? "cart_coupon_remove" : "cart_coupon_use"),
                onClick: onClick,
                testTag: buttonTestTag,
                tonal: applied,
                enabled: enabled
            )
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(rowTestTag)
    }
}

/// The kit's small button (SmallButton's look) at least as wide as Remove, its text in Button/Small
/// and the kit's 40 each side, so Use and Remove and the text beside them keep one edge. SmallButton
/// takes no width, hence this copy of it.
private struct CouponButton: View {
    let text: String
    let onClick: () -> Void
    let testTag: String
    let tonal: Bool
    let enabled: Bool

    var body: some View {
        let fill = tonal ? PondColors.primaryContainer : enabled ? PondColors.primary : PondColors.disabledContainer
        Button(action: onClick) {
            Text(text)
                .pondText(tonal ? PondType.buttonSmall : PondType.bodySmallSemibold)
                .foregroundStyle(tonal ? PondColors.onPrimaryContainer : PondColors.onPrimary)
                .lineLimit(1)
                .padding(.horizontal, 40)
                .frame(minWidth: couponButtonWidth)
                .frame(height: 36)
                .background(PondShapes.rounded(PondShapes.small).fill(fill))
                .contentShape(PondShapes.rounded(PondShapes.small))
        }
        .buttonStyle(PondPressStyle())
        .disabled(!enabled)
        .accessibilityIdentifier(testTag)
    }
}

/// 7.4 Edit Profile's label and value: Body/Large (Inter 14/24), the label in Greyscale/500, the value
/// 92 in and Greyscale/900 with a Greyscale/100 line 12 under it from there to the right.
private struct SummaryRow: View {
    let label: String
    let value: String
    let valueTestTag: String

    var body: some View {
        HStack(alignment: .top, spacing: 0) {
            Text(label)
                .pondText(PondType.textLarge)
                .foregroundStyle(PondColors.textSecondary)
                .frame(width: summaryValueStart, alignment: .leading)
            VStack(alignment: .leading, spacing: 0) {
                Text(value)
                    .pondText(PondType.textLarge)
                    .foregroundStyle(PondColors.textPrimary)
                    .accessibilityIdentifier(valueTestTag)
                // The row 36 high with its line, as the kit's.
                Spacer().frame(height: 11)
                Rectangle().fill(PondColors.divider).frame(height: 1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// Where 7.4 Edit Profile's values start, from the label's left.
private let summaryValueStart: CGFloat = 92

/// Remove, the wider of the two coupon buttons: its text in Button/Small and the kit's 40 each side.
private let couponButtonWidth: CGFloat = 132

/// The cart on its way, as the item page and the market show theirs (the kit has no loader): the
/// section's name and two lines as they will stand, their photo and text in the kit's Gray at 50 %,
/// breathing slowly. One element, labelled "Loading".
private struct LoadingLines: View {
    @State private var dim = false

    var body: some View {
        let placeholder = PondColors.imagePlaceholder
        VStack(alignment: .leading, spacing: PondSpacing.l) {
            Capsule().fill(placeholder).frame(width: 88, height: 25).opacity(dim ? 0.5 : 1)
            ForEach(0..<2, id: \.self) { _ in
                Rowed {
                    HStack(alignment: .top, spacing: PondSpacing.l) {
                        Circle().fill(placeholder).frame(width: 40, height: 40)
                        GeometryReader { proxy in
                            VStack(alignment: .leading, spacing: PondSpacing.s) {
                                Capsule().fill(placeholder).frame(width: proxy.size.width * 0.8, height: 14)
                                Capsule().fill(placeholder).frame(width: proxy.size.width * 0.3, height: 14)
                                PondShapes.rounded(PondShapes.small).fill(placeholder).frame(width: 104, height: 32)
                            }
                        }
                        .frame(height: 14 + 14 + 32 + 2 * PondSpacing.s)
                        PondShapes.rounded(PondShapes.control).fill(placeholder).frame(width: 48, height: 48)
                    }
                    .opacity(dim ? 0.5 : 1)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, PondSpacing.gutter)
        .padding(.top, PondSpacing.s)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .animation(.easeInOut(duration: 0.8).repeatForever(autoreverses: true), value: dim)
        .onAppear { dim = true }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(tr("common", "common_loading"))
        .accessibilityIdentifier("cart_loading")
    }
}

private extension CartProblem {
    var text: String {
        switch self {
        case .server(let text): text
        case .network: tr("common", "common_error_network")
        case .noCode: tr("cart", "cart_coupon_missing")
        }
    }
}
