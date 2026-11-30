package io.github.e2e_next.pond.ui.theme

import androidx.compose.runtime.Immutable
import androidx.compose.ui.graphics.Color

// The kit's colour styles (demo/design/README.md). Greyscale, the accents and the text greys are the
// kit's own; Primary is Pond's teal, made from #12827C with the same tint and shade steps as the kit's
// purple, and stands in for it one for one (Primary/50…900, its opacities and Primary/Shades).
// res/values/colors.xml holds the same values for the Views pages: change both together.
object PondPalette {
    val Primary50 = Color(0xFFE8F3F2)
    val Primary100 = Color(0xFFD0E6E5)
    val Primary200 = Color(0xFF9FCDCA)
    val Primary300 = Color(0xFF72B4B1)
    val Primary400 = Color(0xFF419B96)
    val Primary500 = Color(0xFF12827C)
    val Primary600 = Color(0xFF0F6F6A)
    val Primary700 = Color(0xFF0E645F)
    val Primary800 = Color(0xFF0D5B57)
    val Primary900 = Color(0xFF0B4E4B)

    /** The kit's Primary/Shades, the light ring round a story's avatar. */
    val PrimaryShades = Color(0xFFB5E6E3)

    val Greyscale50 = Color(0xFFF7F7F8)
    val Greyscale100 = Color(0xFFE7E8EA)
    val Greyscale200 = Color(0xFFCFD0D5)
    val Greyscale300 = Color(0xFFB8B9C0)
    val Greyscale400 = Color(0xFFA0A1AB)
    val Greyscale500 = Color(0xFF707281)
    val Greyscale600 = Color(0xFF585B6C)
    val Greyscale700 = Color(0xFF414357)
    val Greyscale800 = Color(0xFF20233C)
    val Greyscale900 = Color(0xFF11142D)

    /** Text/Secondary and Text/Tertiary. */
    val TextSecondary = Color(0xFF808191)
    val TextTertiary = Color(0xFFB2B3BD)

    /** Gray / Gray, the empty photo's fill (used at 50 %). */
    val Gray = Color(0xFFE4E4E4)

    val White = Color(0xFFFFFFFF)
    val Blue = Color(0xFF3F8CFF)
    val Coral = Color(0xFFFF754C)
    val DeYork = Color(0xFF7FBA7A)
    val Goldenrod = Color(0xFFFFCE73)

    /** The brighter green the kit draws in its Password Changed picture (a sparkle, the stars in the bubble); not one of its styles. */
    val Green = Color(0xFF4ADE80)

    /** The kit's other greyscale/500 (lower case), the grey of the text under its pictures. */
    val Slate500 = Color(0xFF64748B)

    /** The kit's shadows are #121212 at a few per cent. */
    val Shadow = Color(0xFF121212)
}

/** What a page asks for: roles, never a scale step. Pond is light only. */
@Immutable
data class PondColors(
    /** The page behind everything: white, or Greyscale/50 behind white cards (the Timeline). */
    val background: Color = PondPalette.White,
    val backgroundMuted: Color = PondPalette.Greyscale50,
    /** Cards, sheets, the tab bar. */
    val surface: Color = PondPalette.White,
    /** Text fields, secondary buttons, cards on a white page: Greyscale/50. */
    val surfaceMuted: Color = PondPalette.Greyscale50,
    /** Borders of fields and outlined buttons, divider lines, the handle of a sheet. */
    val border: Color = PondPalette.Greyscale100,
    val divider: Color = PondPalette.Greyscale100,
    val textPrimary: Color = PondPalette.Greyscale900,
    val textSecondary: Color = PondPalette.Greyscale500,
    /** Placeholders, times, the "Or" between lines. */
    val textTertiary: Color = PondPalette.Greyscale400,
    val icon: Color = PondPalette.Greyscale900,
    val iconMuted: Color = PondPalette.Greyscale500,
    val primary: Color = PondPalette.Primary500,
    val onPrimary: Color = PondPalette.White,
    /** Links and other primary-coloured text. */
    val primaryText: Color = PondPalette.Primary500,
    /** The kit's light buttons (Edit Profile) and soft circles: Primary/50 with Primary text. */
    val primaryContainer: Color = PondPalette.Primary50,
    val onPrimaryContainer: Color = PondPalette.Primary500,
    val disabledContainer: Color = PondPalette.Primary200,
    val disabledContent: Color = PondPalette.White,
    /** The ring round the selected tab's avatar (Primary/400) and round a story (Primary/Shades). */
    val ring: Color = PondPalette.Primary400,
    val ringSoft: Color = PondPalette.PrimaryShades,
    /** Coral: errors, a liked heart and its count. */
    val error: Color = PondPalette.Coral,
    val like: Color = PondPalette.Coral,
    /** Counts on a tab or a chat: the kit's Primary circle with white text. */
    val badge: Color = PondPalette.Primary500,
    val onBadge: Color = PondPalette.White,
    /** Hashtags. */
    val link: Color = PondPalette.Blue,
    val success: Color = PondPalette.DeYork,
    /** The kit's Password Changed picture: its green, its card's screen from Primary/300 to /500, the lines on it, the text under it. */
    val pictureGreen: Color = PondPalette.Green,
    val pictureScreenTop: Color = PondPalette.Primary300,
    val pictureScreenBottom: Color = PondPalette.Primary500,
    val pictureLine: Color = PondPalette.Primary600,
    val pictureText: Color = PondPalette.Slate500,
    /** The grey sparkle beside an illustration: Greyscale/200. */
    val ornament: Color = PondPalette.Greyscale200,
    val warning: Color = PondPalette.Goldenrod,
    /** Behind a sheet or a dialog: Greyscale/900 at 30 %. */
    val scrim: Color = PondPalette.Greyscale900.copy(alpha = 0.30f),
    val shadow: Color = PondPalette.Shadow,
    /** A photo that has not loaded: Gray at 50 %. */
    val imagePlaceholder: Color = PondPalette.Gray.copy(alpha = 0.50f),
    /** The kit's Text/Secondary #808191, where it draws that rather than Greyscale/500: a segmented control's other tab, Your Story's plus. */
    val textSubtle: Color = PondPalette.TextSecondary,
    /** The kit's Gray #E4E4E4 as a line: under a segmented control's other tab. */
    val dividerSoft: Color = PondPalette.Gray,
)
