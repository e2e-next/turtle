import SwiftUI
import UIKit

/// The kit's "New Message" bubble under an unread chat's avatar: a white pill 20 high with a small
/// point up to the avatar in its middle, 24 high in all, and the kit's bubble shadow (0, 4, blur 8,
/// #121212 at 6 %), which falls outside the view: its parents do not clip it. The text, the message's
/// first words, is a label with no id.
final class PreviewBubbleView: UIView {
    override class var layerClass: AnyClass { CAShapeLayer.self }

    let label = StyledLabel(MessagesStyles.bubble, color: UIColor(PondColors.textPrimary), alignment: .center)

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .clear
        let shape = layer as! CAShapeLayer
        shape.fillColor = UIColor(PondColors.surface).cgColor
        shape.shadowColor = UIColor(PondPalette.shadow).cgColor
        shape.shadowOpacity = 0.06
        shape.shadowOffset = CGSize(width: 0, height: 4)
        shape.shadowRadius = 4
        // The text sits in the pill, under the point: 8 at the sides, 4 above.
        label.insets = UIEdgeInsets(top: 4, left: 8, bottom: 0, right: 8)
        addSubview(label)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    override func layoutSubviews() {
        super.layoutSubviews()
        label.frame = bounds
        let tail: CGFloat = 4
        let mid = bounds.midX
        let pill = CGRect(x: 0, y: tail, width: bounds.width, height: bounds.height - tail)
        let path = UIBezierPath(roundedRect: pill, cornerRadius: pill.height / 2)
        path.move(to: CGPoint(x: mid - 4, y: tail + 1))
        path.addLine(to: CGPoint(x: mid, y: 0))
        path.addLine(to: CGPoint(x: mid + 4, y: tail + 1))
        path.close()
        let shape = layer as! CAShapeLayer
        shape.path = path.cgPath
        shape.shadowPath = path.cgPath
    }
}
