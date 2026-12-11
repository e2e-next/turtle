import SwiftUI

/// Checkout, composed from the kit's 2.2 Sign Up and 3.3 New Password: back in the top bar, the title
/// in Heading 2 16 under it and the text in Body/medium 8 under that, the five fields 32 lower and 12
/// apart, and Place order, the kit's Primary button, at the foot 24 above the home indicator (above
/// the keyboard while it is up). The fields are [AddressForm]. Name has the focus and the keyboard as
/// the page opens. Place order stays faded until every field has something in it; while the order is
/// on its way it turns, the fields fade and wait, and back waits too (the top bar's and the edge
/// swipe). 409 out_of_stock and any other failure show in the kit-style dialog; out of stock goes
/// back to the cart with the short line marked. The order placed is the whole of 3.4 Password
/// Changed, its picture with Iconly Buy, and Done at the foot.
struct CheckoutScreen: View {
    let total: Int64
    let count: Int

    @Environment(AppContainer.self) private var container
    @State private var vm: CheckoutViewModel?

    var body: some View {
        Group {
            if let vm {
                CheckoutPage(vm: vm)
            } else {
                PondColors.background.ignoresSafeArea()
            }
        }
        .onAppear {
            if vm == nil {
                let container = container
                vm = CheckoutViewModel(api: container.api, onCart: { container.cartCount = $0 }, count: count, total: total)
            }
        }
    }
}

private struct CheckoutPage: View {
    let vm: CheckoutViewModel

    @Environment(Navigator.self) private var navigator
    @FocusState private var focused: AddressField?
    /// Full name has had the focus as the page first opened.
    @State private var opened = false
    /// The field the focus left while the order was on its way, to come back to.
    @State private var restore: AddressField?
    /// Back to cart was tapped: once the dialog has gone, the cart, with the line the order was short of.
    @State private var backToCart: (itemId: String?, text: String)?
    @State private var viewportHeight: CGFloat = 0

    var body: some View {
        let state = vm.state
        Group {
            if let order = state.order {
                PageEmptyState(
                    icon: Image(decorative: "ic_buy"),
                    title: tr("checkout", "checkout_done_title"),
                    testTag: "checkout_success",
                    message: tr("checkout", "checkout_done_message", order.id, marketPrice(order.total)),
                    actionText: tr("checkout", "checkout_done"),
                    onAction: { navigator.pop() },
                    actionTestTag: "checkout_done"
                )
            } else {
                form(state)
            }
        }
        .background(PondColors.background.ignoresSafeArea())
        // Leaving while the order is on its way would cancel it halfway: back waits for the answer.
        .swipeBackDisabled(state.placing)
        .onAppear {
            if opened { return }
            opened = true
            focused = .name
        }
        .task {
            // Again a moment later when the page was still sliding in and the first one did not take.
            try? await Task.sleep(for: .milliseconds(400))
            if focused == nil && restore == nil && !vm.state.placing && vm.state.order == nil { focused = .name }
        }
        .onChange(of: state.placing) { _, placing in
            if placing {
                // The focus waits on the form, and the keyboard goes.
                if let field = focused { restore = field }
                focused = nil
            } else {
                restoreFocus()
            }
        }
        .pondDialog(
            isPresented: Binding(get: { vm.state.problem != nil }, set: { if !$0 { vm.dismissProblem() } }),
            onDismiss: {
                if let back = backToCart {
                    backToCart = nil
                    // The cart marks the line the order was short of.
                    if let itemId = back.itemId { CartShortLine.pending = (itemId: itemId, text: back.text) }
                    navigator.pop()
                } else {
                    restoreFocus()
                }
            }
        ) {
            if let problem = vm.state.problem {
                ProblemDialog(
                    problem: problem,
                    onRetry: vm.place,
                    onDismiss: vm.dismissProblem,
                    onBackToCart: {
                        if case let .outOfStock(text, itemId) = problem { backToCart = (itemId: itemId, text: text) }
                        vm.dismissProblem()
                    }
                )
            }
        }
    }

    private func form(_ state: CheckoutState) -> some View {
        VStack(spacing: 0) {
            PondTopBar(title: nil, onBack: { if !vm.state.placing { navigator.pop() } }, backTestTag: "checkout_back")
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: 0) {
                        Spacer().frame(height: PondSpacing.l)
                        Text(tr("checkout", "checkout_title"))
                            .pondText(PondType.heading2)
                            .foregroundStyle(PondColors.textPrimary)
                            .accessibilityIdentifier("checkout_title")
                        Spacer().frame(height: PondSpacing.s)
                        Text(trPlural("checkout", "checkout_subtitle", state.count, marketPrice(state.total)))
                            .pondText(PondType.bodyMedium)
                            .foregroundStyle(PondColors.textSecondary)
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityIdentifier("checkout_subtitle")
                        Spacer().frame(height: PondSpacing.xxl)
                        AddressForm(state: state, vm: vm, focused: $focused, proxy: proxy, viewportHeight: viewportHeight)
                        Spacer().frame(height: PondSpacing.xl)
                    }
                    .padding(.horizontal, PondSpacing.gutter)
                    .frame(maxWidth: .infinity, minHeight: viewportHeight, alignment: .topLeading)
                    // A tap on the page outside the fields puts the keyboard away (the fields take their own taps first).
                    .contentShape(Rectangle())
                    .onTapGesture { focused = nil }
                }
                .scrollBounceBehavior(.basedOnSize)
                .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { viewportHeight = $0 }
            }
            VStack(spacing: 0) {
                if state.placing {
                    Text(tr("checkout", "checkout_placing"))
                        .pondText(PondType.bodySmall)
                        .foregroundStyle(PondColors.textSecondary)
                        .multilineTextAlignment(.center)
                        .frame(maxWidth: .infinity)
                        .padding(.bottom, PondSpacing.m)
                        .accessibilityIdentifier("checkout_placing")
                }
                PrimaryButton(
                    text: tr("checkout", "checkout_submit"),
                    onClick: vm.place,
                    testTag: "checkout_submit",
                    enabled: state.complete,
                    loading: state.placing
                )
            }
            .padding(.horizontal, PondSpacing.gutter)
            .padding(.bottom, PondSpacing.xl)
        }
    }

    /// The focus back to the field it left, once the order is no longer on its way and no dialog is up.
    private func restoreFocus() {
        let state = vm.state
        guard !state.placing, state.problem == nil, state.order == nil, let field = restore else { return }
        restore = nil
        focused = field
    }
}

/// The kit-style dialog: out of stock goes back to the cart; anything else offers to try again.
private struct ProblemDialog: View {
    let problem: OrderProblem
    let onRetry: () -> Void
    let onDismiss: () -> Void
    let onBackToCart: () -> Void

    var body: some View {
        if case let .outOfStock(text, _) = problem {
            PondDialog(
                title: tr("checkout", "checkout_stock_title"),
                confirmText: tr("checkout", "checkout_back_to_cart"),
                onConfirm: onBackToCart,
                onDismissRequest: onDismiss,
                testTag: "checkout_error",
                confirmTestTag: "checkout_error_confirm",
                text: text,
                titleTestTag: "checkout_error_title",
                textTestTag: "checkout_error_text"
            )
        } else {
            let text: String = if case let .server(_, serverText) = problem {
                serverText ?? tr("checkout", "checkout_failed_server")
            } else {
                tr("common", "common_error_network")
            }
            PondDialog(
                title: tr("checkout", "checkout_failed_title"),
                confirmText: tr("common", "common_retry"),
                onConfirm: onRetry,
                onDismissRequest: onDismiss,
                testTag: "checkout_error",
                confirmTestTag: "checkout_error_confirm",
                text: text,
                titleTestTag: "checkout_error_title",
                textTestTag: "checkout_error_text",
                dismissText: tr("common", "common_cancel"),
                dismissTestTag: "checkout_error_cancel"
            )
        }
    }
}
