import SwiftUI
import UIKit

/// The kit's bottom sheet (Comments, Share, Profile More): a white card floating 8 from the sides and
/// just above the home indicator, every corner at 32, its 56 by 5 Greyscale/100 handle 16 from the
/// top, the content 24 from the sides and [contentBottom] from the bottom. [title] is the kit's
/// Heading 4 at the top (Share). The system's sheet does the dragging and dims what is behind.
///
/// It is a window of its own, as Android's ModalBottomSheet is: shown with
/// `.pondBottomSheet(isPresented:)`, a `.sheet` with a clear background whose detent is the card's
/// height. [exposeTestTags] false leaves the sheet's own ids out, which only a sheet listed in
/// demo/TRAITS.md does on purpose; such a sheet's content sets no id either.
struct PondBottomSheet<Content: View>: View {
    let onDismissRequest: () -> Void
    let testTag: String
    var title: String? = nil
    var titleTestTag: String? = nil
    /// From the handle to the content: 16 in the kit's Share, 24 in Comments, 32 in Profile More.
    var contentTop: CGFloat = 16
    /// From the content to the sheet's bottom edge: 24, or 32 in Profile More.
    var contentBottom: CGFloat = PondSpacing.xl
    var exposeTestTags: Bool = true
    @ViewBuilder let content: () -> Content

    var body: some View {
        let sheet = VStack(spacing: 0) {
            Capsule()
                .fill(PondColors.border)
                .frame(width: 56, height: 5)
                .padding(.top, 16)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 0) {
                if let title {
                    Text(title)
                        .pondText(PondType.heading4)
                        .foregroundStyle(PondColors.textPrimary)
                        .padding(.bottom, 16)
                        .tagIf(exposeTestTags ? titleTestTag : nil)
                }
                content()
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(EdgeInsets(top: contentTop, leading: PondSpacing.xl, bottom: contentBottom, trailing: PondSpacing.xl))
        }
        .background(PondShapes.rounded(PondShapes.sheet).fill(PondColors.surface))
        .pondShadow(PondShadows.sheet, shape: PondShapes.rounded(PondShapes.sheet))
        .accessibilityElement(children: .contain)
        .accessibilityAction(.escape, onDismissRequest)

        Group {
            if exposeTestTags {
                sheet.accessibilityIdentifier(testTag)
            } else {
                sheet
            }
        }
        .padding(.horizontal, 8)
        .padding(.bottom, 8)
    }
}

/// How high a sheet's content can be, between [contentTop] and [contentBottom]: however much it
/// holds, the card stops 24 under the status bar, as the kit's Comments - Full does. A sheet whose
/// content can be longer (a list) keeps the scrolling part within it.
@MainActor
func pondSheetMaxContentHeight(contentTop: CGFloat, contentBottom: CGFloat) -> CGFloat {
    let window = UIApplication.shared.connectedScenes
        .compactMap { $0 as? UIWindowScene }
        .flatMap(\.windows)
        .first { $0.isKeyWindow }
    let height = window?.bounds.height ?? 0
    let insets = window?.safeAreaInsets ?? .zero
    // The handle's 16 and 5, and the 8 under the card.
    return height - insets.top - 24 - 21 - 8 - insets.bottom - contentTop - contentBottom
}

extension View {
    /// Shows [sheet] (a PondBottomSheet) as a window of its own while [isPresented] holds: the
    /// system's sheet, its background clear, as high as the card. [onDismiss] runs once it has gone,
    /// so that another sheet can come up in its place.
    func pondBottomSheet<S: View>(
        isPresented: Binding<Bool>,
        onDismiss: (() -> Void)? = nil,
        @ViewBuilder sheet: @escaping () -> S
    ) -> some View {
        modifier(PondSheetPresenter(isPresented: isPresented, onDismiss: onDismiss, sheet: sheet))
    }
}

private struct PondSheetPresenter<Sheet: View>: ViewModifier {
    @Binding var isPresented: Bool
    let onDismiss: (() -> Void)?
    let sheet: () -> Sheet

    @State private var height: CGFloat?

    func body(content: Content) -> some View {
        content.sheet(isPresented: $isPresented, onDismiss: {
            height = nil
            onDismiss?()
        }) {
            sheet()
                .fixedSize(horizontal: false, vertical: true)
                .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { height = $0 }
                .frame(maxHeight: .infinity, alignment: .bottom)
                .presentationDetents(height.map { [.height($0)] } ?? [.medium])
                .presentationDragIndicator(.hidden)
                .presentationBackground(.clear)
                .presentationCornerRadius(PondShapes.sheet)
        }
    }
}
