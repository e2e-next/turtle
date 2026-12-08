import SwiftUI
import UIKit

/// The kit's text field: 52 high, radius 12, Greyscale/50 with a Greyscale/100 border that turns
/// Primary while focused and coral on [error], 16 inside. Typed text in Tittle/Medium (Inter Medium
/// 14/20), the placeholder in Body/Large and Greyscale/400 (the field's own placeholder, which the
/// tree reads as such). [error] shows under it with [errorTestTag]. [leading] (a prefix, an icon) and
/// [trailing] sit 16 from the text. [onEnter] runs on the keyboard's action key and on a hardware
/// return, when it is set. [focus] lets the page move the focus; without it the field keeps its own.
struct PondTextField: View {
    let value: String
    let onValueChange: (String) -> Void
    let placeholder: String
    let testTag: String
    var error: String?
    var errorTestTag: String?
    var enabled: Bool
    var height: CGFloat
    var keyboardType: UIKeyboardType
    var submitLabel: SubmitLabel
    var textContentType: UITextContentType?
    var onEnter: (() -> Void)?
    var leading: AnyView?
    var trailing: AnyView?
    var focus: FocusState<Bool>.Binding?

    @FocusState private var ownFocus: Bool

    init(
        value: String,
        onValueChange: @escaping (String) -> Void,
        placeholder: String,
        testTag: String,
        error: String? = nil,
        errorTestTag: String? = nil,
        enabled: Bool = true,
        height: CGFloat = PondSpacing.controlHeight,
        keyboardType: UIKeyboardType = .default,
        submitLabel: SubmitLabel = .done,
        textContentType: UITextContentType? = nil,
        onEnter: (() -> Void)? = nil,
        leading: AnyView? = nil,
        trailing: AnyView? = nil,
        focus: FocusState<Bool>.Binding? = nil
    ) {
        self.value = value
        self.onValueChange = onValueChange
        self.placeholder = placeholder
        self.testTag = testTag
        self.error = error
        self.errorTestTag = errorTestTag
        self.enabled = enabled
        self.height = height
        self.keyboardType = keyboardType
        self.submitLabel = submitLabel
        self.textContentType = textContentType
        self.onEnter = onEnter
        self.leading = leading
        self.trailing = trailing
        self.focus = focus
    }

    var body: some View {
        let focusBinding = focus ?? $ownFocus
        let border = error != nil ? PondColors.error : focusBinding.wrappedValue ? PondColors.primary : PondColors.border
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 0) {
                if let leading {
                    leading
                    Spacer().frame(width: PondSpacing.l)
                }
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
                .textContentType(textContentType)
                .submitLabel(submitLabel)
                .autocorrectionDisabled()
                .textInputAutocapitalization(.never)
                .disabled(!enabled)
                .focused(focusBinding)
                .onSubmit { onEnter?() }
                .accessibilityIdentifier(testTag)
                if let trailing {
                    Spacer().frame(width: PondSpacing.l)
                    trailing
                }
            }
            .padding(.horizontal, PondSpacing.l)
            .frame(maxWidth: .infinity)
            .frame(height: height)
            .background(PondShapes.rounded(PondShapes.control).fill(PondColors.surfaceMuted))
            .overlay(PondShapes.rounded(PondShapes.control).strokeBorder(border, lineWidth: 1))
            .contentShape(PondShapes.rounded(PondShapes.control))
            // A tap anywhere on the box puts the focus in the field, as Android's whole box is the field.
            .onTapGesture { if enabled { focusBinding.wrappedValue = true } }
            if let error {
                Text(error)
                    .pondText(PondType.bodySmall)
                    .foregroundStyle(PondColors.error)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 8)
                    .padding(.leading, 4)
                    .tagIf(errorTestTag)
            }
        }
        .frame(maxWidth: .infinity)
    }
}

/// The kit's search field: 48 high, the search icon 16 before the placeholder.
struct PondSearchField: View {
    let value: String
    let onValueChange: (String) -> Void
    let placeholder: String
    let testTag: String
    var onEnter: (() -> Void)? = nil
    var focus: FocusState<Bool>.Binding? = nil

    var body: some View {
        PondTextField(
            value: value,
            onValueChange: onValueChange,
            placeholder: placeholder,
            testTag: testTag,
            height: PondSpacing.controlHeightSmall,
            submitLabel: .search,
            onEnter: onEnter,
            leading: AnyView(
                Image(decorative: "ic_search")
                    .renderingMode(.template)
                    .resizable()
                    .foregroundStyle(PondColors.icon)
                    .frame(width: 24, height: 24)
                    .accessibilityHidden(true)
            ),
            focus: focus
        )
    }
}

/// The kit's verification code: one 52 box per digit, radius 12, Greyscale/50 with a Greyscale/100
/// border; the box being typed into has a Primary border and the kit's caret, its Poppins SemiBold 24
/// "|" in Primary (3 by 22.5). Digits in Heading 3.
/// Boxes are 52 wide and 16 apart, closer together when [length] of them do not fit.
/// One real text field lies over the boxes, its text and caret invisible, and takes the typing, so
/// [testTag] is a single field to type into and to read; the boxes are decoration.
struct PondCodeField: View {
    let value: String
    let onValueChange: (String) -> Void
    let length: Int
    let testTag: String
    var error: Bool
    var onEnter: (() -> Void)?
    var focus: FocusState<Bool>.Binding?

    @FocusState private var ownFocus: Bool

    init(
        value: String,
        onValueChange: @escaping (String) -> Void,
        length: Int,
        testTag: String,
        error: Bool = false,
        onEnter: (() -> Void)? = nil,
        focus: FocusState<Bool>.Binding? = nil
    ) {
        self.value = value
        self.onValueChange = onValueChange
        self.length = length
        self.testTag = testTag
        self.error = error
        self.onEnter = onEnter
        self.focus = focus
    }

    var body: some View {
        let focusBinding = focus ?? $ownFocus
        let focused = focusBinding.wrappedValue
        let digits = Array(value)
        ZStack {
            CodeBoxesLayout {
                ForEach(0..<length, id: \.self) { index in
                    let current = focused && index == min(digits.count, length - 1) && digits.count < length
                    ZStack {
                        PondShapes.rounded(PondShapes.control).fill(PondColors.surfaceMuted)
                        PondShapes.rounded(PondShapes.control).strokeBorder(
                            error ? PondColors.error : current ? PondColors.primary : PondColors.border,
                            lineWidth: 1
                        )
                        if index < digits.count {
                            Text(String(digits[index]))
                                .pondText(PondType.heading3)
                                .foregroundStyle(PondColors.textPrimary)
                        } else if current {
                            PondColors.primary.frame(width: 3, height: 22.5)
                        }
                    }
                    .frame(height: 52)
                }
            }
            .accessibilityHidden(true)

            TextField("", text: Binding(
                get: { value },
                set: { onValueChange(String($0.filter(\.isNumber).prefix(length))) }
            ))
            .font(PondType.heading3.font)
            .foregroundStyle(Color.clear)
            .tint(Color.clear)
            .keyboardType(.numberPad)
            .textContentType(.oneTimeCode)
            .autocorrectionDisabled()
            .focused(focusBinding)
            .onSubmit { onEnter?() }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .accessibilityIdentifier(testTag)
        }
        .frame(maxWidth: .infinity)
        .frame(height: 52)
        .contentShape(Rectangle())
        .onTapGesture { focusBinding.wrappedValue = true }
    }
}

/// The code's boxes, 52 wide and up to 16 apart, centred; narrower gaps, then boxes, when they do not fit.
private struct CodeBoxesLayout: Layout {
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        CGSize(width: proposal.width ?? 0, height: 52)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let count = CGFloat(subviews.count)
        guard count > 0 else { return }
        let width = bounds.width
        let boxMax: CGFloat = 52
        let gap = count > 1 ? min(max((width - boxMax * count) / (count - 1), 8), 16) : 0
        let box = min((width - gap * (count - 1)) / count, boxMax)
        let total = box * count + gap * (count - 1)
        var x = bounds.minX + (width - total) / 2
        for subview in subviews {
            subview.place(at: CGPoint(x: x, y: bounds.minY), proposal: ProposedViewSize(width: box, height: 52))
            x += box + gap
        }
    }
}
