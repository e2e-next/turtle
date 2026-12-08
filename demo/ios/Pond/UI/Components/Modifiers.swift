import SwiftUI
import UIKit

// Android's screenRoot() (testTagsAsResourceId) has no iOS counterpart: an accessibilityIdentifier is
// in the tree as it is, in every window.

extension View {
    /// The id when there is one: a component's optional `…TestTag`, a literal at its call site.
    @ViewBuilder
    func tagIf(_ tag: String?) -> some View {
        if let tag {
            accessibilityIdentifier(tag)
        } else {
            self
        }
    }
}

/// Puts the keyboard away, whichever field has it.
@MainActor
func dismissKeyboard() {
    UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
}
