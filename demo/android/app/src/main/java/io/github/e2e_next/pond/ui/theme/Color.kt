package io.github.e2e_next.pond.ui.theme

import androidx.compose.runtime.Immutable
import androidx.compose.ui.graphics.Color

// The kit's colour scales. Greyscale and the accents are the kit's own; Primary is Pond's
// teal, generated from #12827C with the same tint and shade steps as the kit's purple scale.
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

    val Greyscale50 = Color(0xFFF7F7F8)
    val Greyscale100 = Color(0xFFE7E8EA)
    val Greyscale200 = Color(0xFFCFD0D5)
    val Greyscale300 = Color(0xFFB8B9C0)
    val Greyscale400 = Color(0xFFA0A1AB)
    val Greyscale500 = Color(0xFF707281)
    val Greyscale600 = Color(0xFF585B6C)
    val Greyscale700 = Color(0xFF414357)
    val Greyscale800 = Color(0xFF292C42)
    val Greyscale900 = Color(0xFF11142D)

    val White = Color(0xFFFFFFFF)
    val DodgerBlue = Color(0xFF3F8CFF)
    val Goldenrod = Color(0xFFFFCE73)
    val DeYork = Color(0xFF7FBA7A)
    val Coral = Color(0xFFFF754C)

    val Scrim = Color(0x9911142D)
}

/** What a page asks for: roles, never a scale step, so light and dark stay in one place. */
@Immutable
data class PondColors(
    val isDark: Boolean,
    val background: Color,
    val surface: Color,
    /** Text fields, secondary buttons, chips: the kit's Greyscale/50 fill. */
    val surfaceMuted: Color,
    val border: Color,
    val divider: Color,
    val textPrimary: Color,
    val textSecondary: Color,
    val textTertiary: Color,
    val primary: Color,
    val onPrimary: Color,
    /** Links and other primary-coloured text, lighter in dark mode so it reads on the dark background. */
    val primaryText: Color,
    val primaryContainer: Color,
    val onPrimaryContainer: Color,
    val disabledContainer: Color,
    val disabledContent: Color,
    val error: Color,
    val badge: Color,
    val onBadge: Color,
    val success: Color,
    val info: Color,
    val warning: Color,
    val scrim: Color,
)

val LightPondColors = PondColors(
    isDark = false,
    background = PondPalette.White,
    surface = PondPalette.White,
    surfaceMuted = PondPalette.Greyscale50,
    border = PondPalette.Greyscale100,
    divider = PondPalette.Greyscale100,
    textPrimary = PondPalette.Greyscale900,
    textSecondary = PondPalette.Greyscale500,
    textTertiary = PondPalette.Greyscale400,
    primary = PondPalette.Primary500,
    onPrimary = PondPalette.White,
    primaryText = PondPalette.Primary500,
    primaryContainer = PondPalette.Primary50,
    onPrimaryContainer = PondPalette.Primary700,
    disabledContainer = PondPalette.Primary200,
    disabledContent = PondPalette.White,
    error = PondPalette.Coral,
    badge = PondPalette.Coral,
    onBadge = PondPalette.White,
    success = PondPalette.DeYork,
    info = PondPalette.DodgerBlue,
    warning = PondPalette.Goldenrod,
    scrim = PondPalette.Scrim,
)

val DarkPondColors = PondColors(
    isDark = true,
    background = PondPalette.Greyscale900,
    surface = PondPalette.Greyscale800,
    surfaceMuted = PondPalette.Greyscale800,
    border = PondPalette.Greyscale700,
    divider = PondPalette.Greyscale800,
    textPrimary = PondPalette.White,
    textSecondary = PondPalette.Greyscale300,
    textTertiary = PondPalette.Greyscale500,
    primary = PondPalette.Primary500,
    onPrimary = PondPalette.White,
    primaryText = PondPalette.Primary300,
    primaryContainer = PondPalette.Primary900,
    onPrimaryContainer = PondPalette.Primary100,
    disabledContainer = PondPalette.Primary900,
    disabledContent = PondPalette.Greyscale500,
    error = PondPalette.Coral,
    badge = PondPalette.Coral,
    onBadge = PondPalette.White,
    success = PondPalette.DeYork,
    info = PondPalette.DodgerBlue,
    warning = PondPalette.Goldenrod,
    scrim = PondPalette.Scrim,
)
