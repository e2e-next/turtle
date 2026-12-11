import SwiftUI
import UIKit

// The UIKit pieces Messages and Chat share, as Android's res/values/styles_messages.xml and the
// messages_* drawables: their text styles, a label that draws one, the kit's icon buttons.

enum MessagesStyles {
    /// A chat's name in the list: Body/medium/semibold.
    static let name = PondType.bodyMediumSemibold
    /// A top tab's text: Caption/Large, SemiBold 13/18.
    static let tab = PondType.captionLarge
    /// A count in the kit's circle: Inter Medium 12/16.
    static let badge = PondTextStyle(PondFont.interMedium, 12, lineHeight: 16)
    /// The bubble under an unread chat's avatar: Inter Medium 10/16.
    static let bubble = PondTextStyle(PondFont.interMedium, 10, lineHeight: 16)
    /// The name on a chat's Primary header: the kit's Heading/H4, Poppins SemiBold 18/24.
    static let chatName = PondTextStyle(PondFont.poppinsSemiBold, 18, lineHeight: 24)
    /// A message's time: Inter 12/16, Greyscale/400.
    static let chatTime = PondType.textSmall
}

extension PondTextStyle {
    /// UIKit's attributes for this style, as pondText(_:) draws it in SwiftUI: the font, the letter
    /// spacing, and every line [lineHeight] high with the text in its middle.
    func attributes(
        color: UIColor,
        alignment: NSTextAlignment = .natural,
        lineBreak: NSLineBreakMode = .byTruncatingTail
    ) -> [NSAttributedString.Key: Any] {
        let paragraph = NSMutableParagraphStyle()
        paragraph.minimumLineHeight = lineHeight
        paragraph.maximumLineHeight = lineHeight
        paragraph.alignment = alignment
        paragraph.lineBreakMode = lineBreak
        return [
            .font: uiFont,
            .kern: letterSpacing,
            .foregroundColor: color,
            .paragraphStyle: paragraph,
            // A fixed line height puts the glyphs at its foot; this lifts them to its middle.
            .baselineOffset: (lineHeight - uiFont.lineHeight) / 4,
        ]
    }
}

/// A label in one of the kit's text styles: set its text with [styledText]. One line, cut short with
/// "…", unless [lines] says otherwise. [insets] is room inside it, as a TextView's padding, which its
/// frame (and so its accessibility frame) takes in.
class StyledLabel: UILabel {
    let style: PondTextStyle
    var color: UIColor { didSet { restyle() } }
    var insets: UIEdgeInsets = .zero

    init(_ style: PondTextStyle, color: UIColor, alignment: NSTextAlignment = .natural, lines: Int = 1) {
        self.style = style
        self.color = color
        super.init(frame: .zero)
        numberOfLines = lines
        textAlignment = alignment
        lineBreakMode = lines == 1 ? .byTruncatingTail : .byWordWrapping
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    var styledText: String? {
        get { attributedText?.string }
        set {
            attributedText = newValue.map {
                NSAttributedString(string: $0, attributes: style.attributes(color: color, alignment: textAlignment, lineBreak: lineBreakMode))
            }
        }
    }

    private func restyle() { styledText = styledText }

    override func drawText(in rect: CGRect) { super.drawText(in: rect.inset(by: insets)) }

    override func textRect(forBounds bounds: CGRect, limitedToNumberOfLines lines: Int) -> CGRect {
        let inner = super.textRect(forBounds: bounds.inset(by: insets), limitedToNumberOfLines: lines)
        return inner.inset(by: UIEdgeInsets(top: -insets.top, left: -insets.left, bottom: -insets.bottom, right: -insets.right))
    }

    override var intrinsicContentSize: CGSize {
        let size = super.intrinsicContentSize
        return CGSize(width: size.width + insets.left + insets.right, height: size.height + insets.top + insets.bottom)
    }

    /// The text's own width on one line, for a layout that places it by hand.
    var textWidth: CGFloat {
        ceil((attributedText?.size().width ?? 0) + insets.left + insets.right)
    }
}

/// An icon from the asset catalog, tinted, drawn into the view's layer. Not a UIImageView: the tree
/// lists every UIImageView, even one that is no accessibility element and sits inside a button, as
/// an Image whose identifier is the asset's name ("ic_send"), where Android's icon is no node at all.
/// With an id of its own and isAccessibilityElement (a tab's messages_tab_icon), it is an Image.
final class IconView: UIView {
    var name: String? { didSet { if name != oldValue { setNeedsLayout() } } }
    var tint: UIColor = UIColor(PondColors.icon) { didSet { setNeedsLayout() } }

    init(_ name: String? = nil, tint: UIColor = UIColor(PondColors.icon)) {
        self.name = name
        self.tint = tint
        super.init(frame: .zero)
        backgroundColor = .clear
        isUserInteractionEnabled = false
        isAccessibilityElement = false
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard let name, let image = UIImage(named: name), bounds.width > 0 else {
            layer.contents = nil
            return
        }
        let tinted = image.withTintColor(tint, renderingMode: .alwaysOriginal)
        layer.contents = UIGraphicsImageRenderer(bounds: bounds).image { _ in tinted.draw(in: bounds) }.cgImage
    }
}

/// The kit's square icon button, radius 12, its icon in the middle at its own size: with no fill
/// until pressed (messages_icon_button), or a fill and a line of its own (messages_field,
/// chat_action). One element, a button, labelled [label] (Android's contentDescription), or with no
/// label at all. Disabled, it is drawn as an enabled one and says it is not enabled.
final class MessagesIconButton: UIControl {
    private let icon: IconView
    private let fill: UIColor
    private let pressed: UIColor

    init(icon name: String, tint: UIColor, label: String?, fill: UIColor = .clear, pressed: UIColor? = nil, border: UIColor? = nil) {
        self.fill = fill
        icon = IconView(name, tint: tint)
        self.pressed = pressed ?? UIColor(PondPalette.greyscale100)
        super.init(frame: .zero)
        backgroundColor = fill
        layer.cornerRadius = PondShapes.control
        if let border {
            layer.borderWidth = 1
            layer.borderColor = border.cgColor
        }
        addConstrained(icon)
        NSLayoutConstraint.activate([
            icon.centerXAnchor.constraint(equalTo: centerXAnchor),
            icon.centerYAnchor.constraint(equalTo: centerYAnchor),
            icon.widthAnchor.constraint(equalToConstant: 24),
            icon.heightAnchor.constraint(equalToConstant: 24),
        ])
        isAccessibilityElement = true
        accessibilityLabel = label
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    override var isHighlighted: Bool {
        didSet { backgroundColor = isHighlighted ? pressed : fill }
    }

    override var accessibilityTraits: UIAccessibilityTraits {
        get { isEnabled ? .button : [.button, .notEnabled] }
        set {}
    }
}

/// A button that is only its text (Send, Back, Search): no fill, its text in [style], [color]
/// enabled and [disabledColor] not.
func messagesTextButton(_ text: String, style: PondTextStyle, color: UIColor, disabledColor: UIColor? = nil) -> UIButton {
    let button = UIButton(type: .custom)
    button.setAttributedTitle(NSAttributedString(string: text, attributes: style.attributes(color: color)), for: .normal)
    if let disabledColor {
        button.setAttributedTitle(NSAttributedString(string: text, attributes: style.attributes(color: disabledColor)), for: .disabled)
    }
    return button
}

extension UIView {
    /// Lays [view] out with constraints, added to this view.
    func addConstrained(_ view: UIView) {
        view.translatesAutoresizingMaskIntoConstraints = false
        addSubview(view)
    }
}
