import SwiftUI
import UIKit

/// The picture of EmptyState for the UIKit pages: the same SwiftUI Illustration, in a hosting view,
/// 190 by 159, with setIcon(_:) putting an asset on its card's screen (where the kit has a lock).
/// Decoration only: it is not in the accessibility tree.
final class EmptyPictureView: UIView {
    private let host = UIHostingController(rootView: Illustration(icon: nil))

    override init(frame: CGRect) {
        super.init(frame: frame)
        setUp()
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        setUp()
    }

    private func setUp() {
        isAccessibilityElement = false
        accessibilityElementsHidden = true
        host.view.backgroundColor = .clear
        host.view.translatesAutoresizingMaskIntoConstraints = false
        addSubview(host.view)
        NSLayoutConstraint.activate([
            host.view.leadingAnchor.constraint(equalTo: leadingAnchor),
            host.view.trailingAnchor.constraint(equalTo: trailingAnchor),
            host.view.topAnchor.constraint(equalTo: topAnchor),
            host.view.bottomAnchor.constraint(equalTo: bottomAnchor),
        ])
    }

    /// The icon on the card's screen, an asset name such as "ic_chat".
    func setIcon(_ name: String) {
        host.rootView = Illustration(icon: Image(decorative: name))
    }

    override var intrinsicContentSize: CGSize { CGSize(width: 190, height: 159) }
}
