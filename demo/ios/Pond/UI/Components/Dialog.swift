import SwiftUI

/// A dialog in the kit's sheet style, which has no dialog of its own: white, radius 32, 24 inside,
/// the title in Heading 4, the text in Body/medium and Greyscale/500, then the buttons 48 high side by
/// side (dismiss as SecondaryButton, confirm as PrimaryButton), over the kit's Greyscale/900 30 %
/// scrim. A tap on the scrim dismisses it. [destructive] makes the confirm button coral (delete, remove).
///
/// It is a window of its own, as Android's Dialog is: shown with `.pondDialog(isPresented:)`, a
/// full-screen cover with a clear background and no slide, so while it is up the tree holds it alone.
struct PondDialog: View {
    let title: String
    let confirmText: String
    let onConfirm: () -> Void
    let onDismissRequest: () -> Void
    let testTag: String
    let confirmTestTag: String
    var text: String? = nil
    var titleTestTag: String? = nil
    var textTestTag: String? = nil
    var dismissText: String? = nil
    var dismissTestTag: String? = nil
    var destructive: Bool = false

    var body: some View {
        ZStack {
            // The scrim: a tap on it dismisses, as Android's. Decoration in the tree.
            PondColors.scrim
                .ignoresSafeArea()
                .contentShape(Rectangle())
                .onTapGesture(perform: onDismissRequest)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: PondSpacing.l) {
                Text(title)
                    .pondText(PondType.heading4)
                    .foregroundStyle(PondColors.textPrimary)
                    .fixedSize(horizontal: false, vertical: true)
                    .tagIf(titleTestTag)
                if let text {
                    Text(text)
                        .pondText(PondType.bodyMedium)
                        .foregroundStyle(PondColors.textSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                        .tagIf(textTestTag)
                }
                HStack(spacing: PondSpacing.m) {
                    if let dismissText {
                        SecondaryButton(
                            text: dismissText,
                            onClick: onDismissRequest,
                            testTag: requireTag(dismissTestTag, "a dialog's dismiss button needs its testTag"),
                            height: PondSpacing.controlHeightSmall
                        )
                    }
                    PrimaryButton(
                        text: confirmText,
                        onClick: onConfirm,
                        testTag: confirmTestTag,
                        height: PondSpacing.controlHeightSmall,
                        destructive: destructive
                    )
                }
                .padding(.top, PondSpacing.s)
            }
            .padding(PondSpacing.xl)
            .frame(maxWidth: 420, alignment: .leading)
            .background(PondShapes.rounded(PondShapes.sheet).fill(PondColors.surface))
            .pondShadow(PondShadows.sheet, shape: PondShapes.rounded(PondShapes.sheet))
            .accessibilityElement(children: .contain)
            .accessibilityAddTraits(.isModal)
            .accessibilityAction(.escape, onDismissRequest)
            .accessibilityIdentifier(testTag)
            .padding(.horizontal, PondSpacing.gutter)
        }
    }
}

extension View {
    /// Shows [dialog] (a PondDialog) as a window of its own while [isPresented] holds: a full-screen
    /// cover with a clear background, put up and taken down without the slide. [onDismiss] runs once
    /// the cover has gone.
    func pondDialog<D: View>(
        isPresented: Binding<Bool>,
        onDismiss: (() -> Void)? = nil,
        @ViewBuilder dialog: @escaping () -> D
    ) -> some View {
        modifier(PondCoverPresenter(isPresented: isPresented, onDismiss: onDismiss, cover: dialog))
    }
}

/// A full-screen cover that follows [isPresented] without animation, its background clear.
private struct PondCoverPresenter<Cover: View>: ViewModifier {
    @Binding var isPresented: Bool
    let onDismiss: (() -> Void)?
    let cover: () -> Cover

    @State private var shown = false

    func body(content: Content) -> some View {
        content
            .onAppear { if isPresented { show(true) } }
            .onChange(of: isPresented) { _, now in show(now) }
            .fullScreenCover(isPresented: Binding(
                get: { shown },
                set: { now in
                    shown = now
                    if !now { isPresented = false }
                }
            ), onDismiss: onDismiss) {
                cover().presentationBackground(.clear)
            }
    }

    private func show(_ value: Bool) {
        var transaction = Transaction()
        transaction.disablesAnimations = true
        withTransaction(transaction) { shown = value }
    }
}

/// A component's optional id that is required once its part is there, as Android's requireNotNull.
func requireTag(_ tag: String?, _ message: String) -> String {
    guard let tag else { preconditionFailure(message) }
    return tag
}
