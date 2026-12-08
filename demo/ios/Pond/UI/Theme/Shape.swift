import SwiftUI

/// Corner radii as the kit's frames draw them.
enum PondShapes {
    /// Small buttons (Edit Profile, Follow).
    static let small: CGFloat = 8
    /// The like, comment and share pills, and chips.
    static let pill: CGFloat = 10
    /// Buttons, text fields, code boxes, icon buttons, list rows.
    static let control: CGFloat = 12
    /// A photo inside a card.
    static let image: CGFloat = 16
    /// Cards and story tiles.
    static let card: CGFloat = 20
    /// Bottom sheets and dialogs float with every corner at 32.
    static let sheet: CGFloat = 32

    /// A rectangle with [radius] at every corner, its corners circular as Figma draws them.
    static func rounded(_ radius: CGFloat) -> RoundedRectangle {
        RoundedRectangle(cornerRadius: radius, style: .circular)
    }
}

/// A drop shadow as Figma gives it: offset, blur, spread and colour.
struct PondShadow {
    let offset: CGSize
    let blur: CGFloat
    let spread: CGFloat
    let color: Color
}

/// The kit's shadows.
enum PondShadows {
    /// A small white bubble over a photo or a row (the chat list's last message).
    static let bubble = PondShadow(offset: CGSize(width: 0, height: 4), blur: 8, spread: 0, color: PondPalette.shadow.opacity(0.06))

    /// A bottom sheet, cast upwards.
    static let sheet = PondShadow(offset: CGSize(width: 0, height: -4), blur: 32, spread: 4, color: PondPalette.shadow.opacity(0.04))

    /// A card lifted off its circle in an illustration.
    static let raised = PondShadow(offset: CGSize(width: 2, height: 10), blur: 20, spread: 0, color: PondPalette.primary900.opacity(0.08))

    /// The speech bubble over an illustration's card, cast up and to the left.
    static let callout = PondShadow(offset: CGSize(width: -4, height: -4), blur: 14, spread: 0, color: PondPalette.primary900.opacity(0.12))
}

/// The kit's spacing, in pt one to one.
enum PondSpacing {
    /// The page's side margin.
    static let gutter: CGFloat = 24
    static let xs: CGFloat = 4
    static let s: CGFloat = 8
    static let m: CGFloat = 12
    static let l: CGFloat = 16
    static let xl: CGFloat = 24
    static let xxl: CGFloat = 32
    /// Buttons and text fields.
    static let controlHeight: CGFloat = 52
    /// Search fields and the sheet's buttons.
    static let controlHeightSmall: CGFloat = 48
    /// Under the status bar: the kit's 108 less its 44-high status bar.
    static let topBarHeight: CGFloat = 64
    /// Above the home indicator: the kit's 97 less its 36-high home indicator.
    static let tabBarHeight: CGFloat = 61
}
