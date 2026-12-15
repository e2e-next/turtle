import SwiftUI
import UIKit

/// The address form's five fields, in order.
enum AddressField: Int, CaseIterable {
    case name
    case phone
    case line1
    case city
    case postcode
}

/// The address form: five SwiftUI text fields drawn as the kit's Input, 12 apart. Android's are
/// EditTexts (`res/layout/checkout_form.xml`) so that each has an Android hint; on iOS a SwiftUI
/// field's placeholder is already in the tree as its placeholder, and stays there once the field is
/// filled. City and Postcode have no id on purpose (demo/TRAITS.md): turtle finds them by their
/// placeholder or their place. The page owns the focus ([focused]): Full name has it as the page first
/// opens, each field's Next moves it on, and Postcode's Done (a hardware return too) places the order.
/// While the order is on its way the fields are disabled and faded. The page scrolls so that the field
/// with the focus and the one after it are above Place order, as the focus moves and once the keyboard
/// has come up ([proxy], [viewportHeight]).
struct AddressForm: View {
    let state: CheckoutState
    let vm: CheckoutViewModel
    let focused: FocusState<AddressField?>.Binding
    let proxy: ScrollViewProxy
    let viewportHeight: CGFloat

    /// Each field's frame in the scroll view's visible area.
    @State private var frames: [AddressField: CGRect] = [:]

    var body: some View {
        let enabled = !state.placing
        VStack(spacing: PondSpacing.m) {
            AddressInput(
                value: state.name,
                onValueChange: vm.onName,
                placeholder: tr("checkout", "checkout_name"),
                testTag: "checkout_name",
                field: .name,
                focused: focused,
                enabled: enabled,
                capitalization: .words,
                onSubmit: { focused.wrappedValue = .phone }
            )
            .modifier(FrameReader(field: .name, frames: $frames))
            AddressInput(
                value: state.phone,
                onValueChange: vm.onPhone,
                placeholder: tr("checkout", "checkout_phone"),
                testTag: "checkout_phone",
                field: .phone,
                focused: focused,
                enabled: enabled,
                keyboardType: .phonePad,
                onSubmit: { focused.wrappedValue = .line1 }
            )
            .modifier(FrameReader(field: .phone, frames: $frames))
            AddressInput(
                value: state.line1,
                onValueChange: vm.onLine1,
                placeholder: tr("checkout", "checkout_line1"),
                testTag: "checkout_line1",
                field: .line1,
                focused: focused,
                enabled: enabled,
                capitalization: .words,
                onSubmit: { focused.wrappedValue = .city }
            )
            .modifier(FrameReader(field: .line1, frames: $frames))
            AddressInput(
                value: state.city,
                onValueChange: vm.onCity,
                placeholder: tr("checkout", "checkout_city"),
                testTag: nil,
                field: .city,
                focused: focused,
                enabled: enabled,
                capitalization: .words,
                onSubmit: { focused.wrappedValue = .postcode }
            )
            .modifier(FrameReader(field: .city, frames: $frames))
            // The number pad has no return key: the digits and punctuation keyboard keeps Done.
            AddressInput(
                value: state.postcode,
                onValueChange: vm.onPostcode,
                placeholder: tr("checkout", "checkout_postcode"),
                testTag: nil,
                field: .postcode,
                focused: focused,
                enabled: enabled,
                keyboardType: .numbersAndPunctuation,
                submitLabel: .done,
                onSubmit: vm.place
            )
            .modifier(FrameReader(field: .postcode, frames: $frames))
        }
        .opacity(enabled ? 1 : disabledAlpha)
        .onChange(of: focused.wrappedValue) { bringIntoView() }
        .onChange(of: viewportHeight) { bringIntoView() }
        // Once the keyboard has come to rest: a scroll while it is still sliding in is lost.
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidChangeFrameNotification)) { _ in
            bringIntoView()
        }
    }

    /// The field with the focus and the one after it, into the visible area with as little scroll as it takes.
    private func bringIntoView() {
        // After the layout the change brings (the keyboard's room) has settled.
        DispatchQueue.main.async {
            guard let field = focused.wrappedValue, let frame = frames[field] else { return }
            let next = AddressField(rawValue: field.rawValue + 1) ?? field
            let bottom = frames[next]?.maxY ?? frame.maxY
            withAnimation {
                if bottom > viewportHeight {
                    proxy.scrollTo(next, anchor: .bottom)
                } else if frame.minY < 0 {
                    proxy.scrollTo(field, anchor: .top)
                }
            }
        }
    }
}

/// Keeps a field's frame in the scroll view's visible area, and makes the field a target of scrollTo.
private struct FrameReader: ViewModifier {
    let field: AddressField
    @Binding var frames: [AddressField: CGRect]

    func body(content: Content) -> some View {
        content
            .id(field)
            .onGeometryChange(for: CGRect.self, of: { $0.frame(in: .scrollView) }) { frames[field] = $0 }
    }
}

/// The kit's Input (2.2 Sign Up): 52 high, Greyscale/50, a 1 Greyscale/100 line inside that turns
/// Primary while the field has the focus, radius 12, 16 inside. Typed text in Inter Medium, the
/// placeholder in Body/Large and Greyscale/400. A tap anywhere on the box puts the focus in the field.
/// [testTag] is the field's id, nil for City and Postcode.
private struct AddressInput: View {
    let value: String
    let onValueChange: (String) -> Void
    let placeholder: String
    let testTag: String?
    let field: AddressField
    let focused: FocusState<AddressField?>.Binding
    let enabled: Bool
    var keyboardType: UIKeyboardType = .default
    var capitalization: TextInputAutocapitalization = .never
    var submitLabel: SubmitLabel = .next
    let onSubmit: () -> Void

    var body: some View {
        let hasFocus = focused.wrappedValue == field
        TextField(
            "",
            text: Binding(get: { value }, set: { onValueChange($0) }),
            prompt: Text(placeholder)
                .font(PondType.textLarge.font)
                .foregroundColor(PondColors.textTertiary)
        )
        .font(PondType.titleMedium.font)
        .foregroundStyle(PondColors.textPrimary)
        .tint(PondColors.primary)
        .keyboardType(keyboardType)
        .textInputAutocapitalization(capitalization)
        .autocorrectionDisabled()
        .submitLabel(submitLabel)
        .disabled(!enabled)
        .focused(focused, equals: field)
        .onSubmit(onSubmit)
        .tagIf(testTag)
        .padding(.horizontal, PondSpacing.l)
        .frame(maxWidth: .infinity)
        .frame(height: PondSpacing.controlHeight)
        .background(PondShapes.rounded(PondShapes.control).fill(PondColors.surfaceMuted))
        .overlay(PondShapes.rounded(PondShapes.control).strokeBorder(hasFocus ? PondColors.primary : PondColors.border, lineWidth: 1))
        .contentShape(PondShapes.rounded(PondShapes.control))
        .onTapGesture { if enabled { focused.wrappedValue = field } }
    }
}

/// The faded look of a disabled control, as the kit's button fades to Primary/200.
private let disabledAlpha: Double = 0.5
