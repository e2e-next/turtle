import SwiftUI

// The kit's colour styles (demo/design/README.md). Greyscale, the accents and the text greys are the
// kit's own; Primary is Pond's teal, made from #12827C with the same tint and shade steps as the kit's
// purple, and stands in for it one for one (Primary/50…900, its opacities and Primary/Shades).
// Android's ui/theme/Color.kt and res/values/colors.xml hold the same values: change all together.
enum PondPalette {
    static let primary50 = Color(argb: 0xFFE8F3F2)
    static let primary100 = Color(argb: 0xFFD0E6E5)
    static let primary200 = Color(argb: 0xFF9FCDCA)
    static let primary300 = Color(argb: 0xFF72B4B1)
    static let primary400 = Color(argb: 0xFF419B96)
    static let primary500 = Color(argb: 0xFF12827C)
    static let primary600 = Color(argb: 0xFF0F6F6A)
    static let primary700 = Color(argb: 0xFF0E645F)
    static let primary800 = Color(argb: 0xFF0D5B57)
    static let primary900 = Color(argb: 0xFF0B4E4B)

    /// The kit's Primary/Shades, the light ring round a story's avatar.
    static let primaryShades = Color(argb: 0xFFB5E6E3)

    static let greyscale50 = Color(argb: 0xFFF7F7F8)
    static let greyscale100 = Color(argb: 0xFFE7E8EA)
    static let greyscale200 = Color(argb: 0xFFCFD0D5)
    static let greyscale300 = Color(argb: 0xFFB8B9C0)
    static let greyscale400 = Color(argb: 0xFFA0A1AB)
    static let greyscale500 = Color(argb: 0xFF707281)
    static let greyscale600 = Color(argb: 0xFF585B6C)
    static let greyscale700 = Color(argb: 0xFF414357)
    static let greyscale800 = Color(argb: 0xFF20233C)
    static let greyscale900 = Color(argb: 0xFF11142D)

    /// Text/Secondary and Text/Tertiary.
    static let textSecondary = Color(argb: 0xFF808191)
    static let textTertiary = Color(argb: 0xFFB2B3BD)

    /// Gray / Gray, the empty photo's fill (used at 50 %).
    static let gray = Color(argb: 0xFFE4E4E4)

    static let white = Color(argb: 0xFFFFFFFF)
    static let blue = Color(argb: 0xFF3F8CFF)
    static let coral = Color(argb: 0xFFFF754C)
    static let deYork = Color(argb: 0xFF7FBA7A)
    static let goldenrod = Color(argb: 0xFFFFCE73)

    /// The brighter green the kit draws in its Password Changed picture (a sparkle, the stars in the bubble); not one of its styles.
    static let green = Color(argb: 0xFF4ADE80)

    /// The kit's other greyscale/500 (lower case), the grey of the text under its pictures.
    static let slate500 = Color(argb: 0xFF64748B)

    /// The kit's shadows are #121212 at a few per cent.
    static let shadow = Color(argb: 0xFF121212)
}

/// What a page asks for: roles, never a scale step. Pond is light only.
enum PondColors {
    /// The page behind everything: white, or Greyscale/50 behind white cards (the Timeline).
    static let background = PondPalette.white
    static let backgroundMuted = PondPalette.greyscale50
    /// Cards, sheets, the tab bar.
    static let surface = PondPalette.white
    /// Text fields, secondary buttons, cards on a white page: Greyscale/50.
    static let surfaceMuted = PondPalette.greyscale50
    /// Borders of fields and outlined buttons, divider lines, the handle of a sheet.
    static let border = PondPalette.greyscale100
    static let divider = PondPalette.greyscale100
    static let textPrimary = PondPalette.greyscale900
    static let textSecondary = PondPalette.greyscale500
    /// Placeholders, times, the "Or" between lines.
    static let textTertiary = PondPalette.greyscale400
    static let icon = PondPalette.greyscale900
    static let iconMuted = PondPalette.greyscale500
    static let primary = PondPalette.primary500
    static let onPrimary = PondPalette.white
    /// Links and other primary-coloured text.
    static let primaryText = PondPalette.primary500
    /// The kit's light buttons (Edit Profile) and soft circles: Primary/50 with Primary text.
    static let primaryContainer = PondPalette.primary50
    static let onPrimaryContainer = PondPalette.primary500
    static let disabledContainer = PondPalette.primary200
    static let disabledContent = PondPalette.white
    /// The ring round the selected tab's avatar (Primary/400) and round a story (Primary/Shades).
    static let ring = PondPalette.primary400
    static let ringSoft = PondPalette.primaryShades
    /// Coral: errors, a liked heart and its count.
    static let error = PondPalette.coral
    static let like = PondPalette.coral
    /// Counts on a tab or a chat: the kit's Primary circle with white text.
    static let badge = PondPalette.primary500
    static let onBadge = PondPalette.white
    /// Hashtags.
    static let link = PondPalette.blue
    static let success = PondPalette.deYork
    /// The kit's Password Changed picture: its green, its card's screen from Primary/300 to /500, the lines on it, the text under it.
    static let pictureGreen = PondPalette.green
    static let pictureScreenTop = PondPalette.primary300
    static let pictureScreenBottom = PondPalette.primary500
    static let pictureLine = PondPalette.primary600
    static let pictureText = PondPalette.slate500
    /// The grey sparkle beside an illustration: Greyscale/200.
    static let ornament = PondPalette.greyscale200
    static let warning = PondPalette.goldenrod
    /// Behind a sheet or a dialog: Greyscale/900 at 30 %.
    static let scrim = PondPalette.greyscale900.opacity(0.30)
    static let shadow = PondPalette.shadow
    /// A photo that has not loaded: Gray at 50 %.
    static let imagePlaceholder = PondPalette.gray.opacity(0.50)
    /// The kit's Text/Secondary #808191, where it draws that rather than Greyscale/500: a segmented control's other tab, Your Story's plus.
    static let textSubtle = PondPalette.textSecondary
    /// The kit's Gray #E4E4E4 as a line: under a segmented control's other tab.
    static let dividerSoft = PondPalette.gray
}

extension Color {
    /// A colour written as Android writes it, 0xAARRGGBB, in sRGB.
    init(argb: UInt32) {
        self.init(
            .sRGB,
            red: Double((argb >> 16) & 0xFF) / 255,
            green: Double((argb >> 8) & 0xFF) / 255,
            blue: Double(argb & 0xFF) / 255,
            opacity: Double((argb >> 24) & 0xFF) / 255
        )
    }
}
