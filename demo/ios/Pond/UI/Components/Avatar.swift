import SwiftUI

/// A round avatar from an API image path, Greyscale/100 until it loads or when there is none, as the
/// kit leaves an empty one. [ring] draws the kit's 1.5 ring outside it (Primary/400 on the selected
/// tab, Primary/Shades on a story); the avatar keeps [size] and the ring adds to it.
struct PondAvatar: View {
    let imagePath: String?
    var size: CGFloat = 40
    var ring: Color? = nil
    var ringWidth: CGFloat = 1.5
    var testTag: String? = nil
    var contentDescription: String? = nil

    var body: some View {
        RemoteImage(path: imagePath, contentDescription: contentDescription, placeholder: PondColors.border)
            .frame(width: size, height: size)
            .clipShape(Circle())
            .padding(ring != nil ? ringWidth : 0)
            .overlay {
                if let ring {
                    Circle().strokeBorder(ring, lineWidth: ringWidth)
                }
            }
            // One element when it has an id or a label (an id alone keeps it in the tree), else decoration.
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(contentDescription ?? "")
            .accessibilityAddTraits(.isImage)
            .accessibilityHidden(testTag == nil && contentDescription == nil)
            .tagIf(testTag)
    }
}
