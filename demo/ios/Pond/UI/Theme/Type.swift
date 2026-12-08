import SwiftUI
import UIKit

/// The bundled fonts by PostScript name (Info.plist's UIAppFonts registers the files).
enum PondFont {
    static let interRegular = "Inter-Regular"
    static let interMedium = "Inter-Medium"
    static let interSemiBold = "Inter-SemiBold"
    static let interBold = "Inter-Bold"
    /// The serif the kit sets its name in, on the splash and onboarding; only for Pond's name there.
    static let tinosBold = "Tinos-Bold"
    /// Where the kit sets Poppins (a chat's name, the code field's caret).
    static let poppinsSemiBold = "Poppins-SemiBold"
}

/// One of the kit's text styles: a font at a size, its line height in pt and its letter spacing in pt.
struct PondTextStyle {
    let fontName: String
    let size: CGFloat
    /// The whole line's height, as the kit gives it.
    let lineHeight: CGFloat
    let letterSpacing: CGFloat

    /// [lineHeight] in pt when above 4, else as a multiple of the size, as the kit gives it.
    init(_ fontName: String, _ size: CGFloat, lineHeight: CGFloat, letterSpacing: CGFloat = 0) {
        self.fontName = fontName
        self.size = size
        self.lineHeight = lineHeight > 4 ? lineHeight : lineHeight * size
        self.letterSpacing = letterSpacing
    }

    /// The same style in another font of the family: a bold word in a regular sentence.
    func withFont(_ name: String) -> PondTextStyle {
        PondTextStyle(name, size, lineHeight: lineHeight, letterSpacing: letterSpacing)
    }

    var uiFont: UIFont { UIFont(name: fontName, size: size) ?? .systemFont(ofSize: size) }

    /// A fixed size, as the kit draws it: Pond's layouts are the kit's, in pt.
    var font: Font { .custom(fontName, fixedSize: size) }

    /// The font's own line height, which the style's adds to (or takes from) evenly above and below.
    var naturalLineHeight: CGFloat { uiFont.lineHeight }
}

/// The kit's Inter text styles, each with its line height and letter spacing as styles.md has them.
/// Names follow the kit: Heading 1–6; Body xlarge/large/medium/small in regular, medium, semibold and
/// bold; the older Body/Large, Medium, Small (here `text*`); Button, Caption and Tittle (`title*`).
enum PondType {
    static let heading1 = PondTextStyle(PondFont.interBold, 32, lineHeight: 1.25)
    static let heading2 = PondTextStyle(PondFont.interBold, 24, lineHeight: 1.25)
    static let heading3 = PondTextStyle(PondFont.interBold, 22, lineHeight: 1.25, letterSpacing: 0.2)
    static let heading4 = PondTextStyle(PondFont.interBold, 18, lineHeight: 1.4)
    static let heading5 = PondTextStyle(PondFont.interBold, 14, lineHeight: 1.4, letterSpacing: 0.1)
    static let heading6 = PondTextStyle(PondFont.interBold, 12, lineHeight: 1.0, letterSpacing: 0.1)

    static let bodyXLarge = PondTextStyle(PondFont.interRegular, 20, lineHeight: 32)
    static let bodyLarge = PondTextStyle(PondFont.interRegular, 16, lineHeight: 1.6)
    static let bodyLargeMedium = PondTextStyle(PondFont.interMedium, 16, lineHeight: 1.4, letterSpacing: 0.2)
    static let bodyLargeSemibold = PondTextStyle(PondFont.interSemiBold, 16, lineHeight: 1.4, letterSpacing: 0.2)
    static let bodyLargeBold = PondTextStyle(PondFont.interBold, 16, lineHeight: 1.4, letterSpacing: 0.3)
    static let bodyMedium = PondTextStyle(PondFont.interRegular, 14, lineHeight: 1.6, letterSpacing: 0.1)
    static let bodyMediumMedium = PondTextStyle(PondFont.interMedium, 14, lineHeight: 1.6, letterSpacing: 0.1)
    static let bodyMediumSemibold = PondTextStyle(PondFont.interSemiBold, 14, lineHeight: 1.6, letterSpacing: 0.2)
    static let bodyMediumBold = PondTextStyle(PondFont.interBold, 14, lineHeight: 1.6, letterSpacing: 0.2)
    static let bodySmall = PondTextStyle(PondFont.interRegular, 12, lineHeight: 1.6, letterSpacing: 0.1)
    static let bodySmallMedium = PondTextStyle(PondFont.interMedium, 12, lineHeight: 1.6, letterSpacing: 0.1)
    static let bodySmallSemibold = PondTextStyle(PondFont.interSemiBold, 12, lineHeight: 1.6, letterSpacing: 0.1)

    /// The text under the kit's pictures (Password Changed): its SF Pro Display 14/19.6 with 0.3
    /// spacing, set in Inter.
    static let pictureBody = PondTextStyle(PondFont.interRegular, 14, lineHeight: 19.6, letterSpacing: 0.3)

    /// Body/Large, /Medium, /Small: Inter Regular 14/24, 13/20, 12/16 (fields, captions, times).
    static let textLarge = PondTextStyle(PondFont.interRegular, 14, lineHeight: 24)
    static let textMedium = PondTextStyle(PondFont.interRegular, 13, lineHeight: 20)
    static let textSmall = PondTextStyle(PondFont.interRegular, 12, lineHeight: 16)

    static let buttonLarge = PondTextStyle(PondFont.interBold, 14, lineHeight: 20)
    static let buttonSmall = PondTextStyle(PondFont.interBold, 13, lineHeight: 20)
    static let captionLarge = PondTextStyle(PondFont.interSemiBold, 13, lineHeight: 18)
    static let captionSmall = PondTextStyle(PondFont.interMedium, 12, lineHeight: 16)
    /// The kit's "Tittle" styles: SemiBold 16/20, Medium 14/20, SemiBold 12/16.
    static let titleLarge = PondTextStyle(PondFont.interSemiBold, 16, lineHeight: 20)
    static let titleMedium = PondTextStyle(PondFont.interMedium, 14, lineHeight: 20)
    static let titleSmall = PondTextStyle(PondFont.interSemiBold, 12, lineHeight: 16)

    /// Pond's name in Tinos Bold: 36/41.4 on the splash, 18/24 beside the logo, 11/12.65 for the tag.
    static let wordmarkLarge = PondTextStyle(PondFont.tinosBold, 36, lineHeight: 41.4)
    static let wordmarkSmall = PondTextStyle(PondFont.tinosBold, 18, lineHeight: 24)
    static let wordmarkTag = PondTextStyle(PondFont.tinosBold, 11, lineHeight: 12.65)
}

extension View {
    /// Sets [style]'s font and letter spacing, and its line height as Figma draws it: what the style's
    /// line height adds to the font's own goes half above and half below every line (between lines
    /// as line spacing, above the first and below the last as padding).
    func pondText(_ style: PondTextStyle) -> some View {
        let extra = style.lineHeight - style.naturalLineHeight
        return font(style.font)
            .tracking(style.letterSpacing)
            .lineSpacing(max(0, extra))
            .padding(.vertical, extra / 2)
    }
}
