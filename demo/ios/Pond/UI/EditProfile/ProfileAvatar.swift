import SwiftUI
import UIKit

/// The profile's round photo as the kit's Profile and Edit Profile draw it, 78 across: the server's
/// avatar, or the photo kept on this phone, or, removed, the kit's Greyscale/100 circle with its
/// Iconly Profile in Greyscale/400.
struct ProfileAvatar: View {
    let photo: ProfilePhoto
    let serverPath: String?
    let size: CGFloat
    var contentDescription: String? = nil
    var testTag: String? = nil

    @State private var local: UIImage?

    var body: some View {
        ZStack {
            PondColors.border
            switch photo {
            case .server:
                RemoteImage(path: serverPath, placeholder: PondColors.border)
            case .local:
                if let local {
                    FillImage(image: local)
                }
            case .removed:
                Image(decorative: "ic_user")
                    .renderingMode(.template)
                    .resizable()
                    .foregroundStyle(PondColors.textTertiary)
                    .frame(width: size * 0.4, height: size * 0.4)
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(contentDescription ?? "")
        .accessibilityAddTraits(.isImage)
        .tagIf(testTag)
        // The same file is written again for a new photo: its stamp has it read again.
        .task(id: photo) {
            guard case let .local(file, _) = photo else {
                local = nil
                return
            }
            local = await Task.detached { UIImage(contentsOfFile: file.path)?.preparingForDisplay() }.value
        }
    }
}
