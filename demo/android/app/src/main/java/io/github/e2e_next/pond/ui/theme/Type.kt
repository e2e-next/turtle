package io.github.e2e_next.pond.ui.theme

import androidx.compose.runtime.Immutable
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import io.github.e2e_next.pond.R

// Inter for Latin text; Chinese has no glyphs in Inter and falls back to the system font.
val Inter = FontFamily(
    Font(R.font.inter_regular, FontWeight.Normal),
    Font(R.font.inter_medium, FontWeight.Medium),
    Font(R.font.inter_semibold, FontWeight.SemiBold),
    Font(R.font.inter_bold, FontWeight.Bold),
)

private fun style(size: Int, weight: FontWeight, lineHeight: Float, letterSpacing: TextUnit = 0.sp) = TextStyle(
    fontFamily = Inter,
    fontWeight = weight,
    fontSize = size.sp,
    lineHeight = lineHeight.em,
    letterSpacing = letterSpacing,
)

/** The kit's text styles: Heading 1–6 (Inter Bold, line height 1.25) and Body XL/L/M/S (line height 1.6). */
@Immutable
data class PondTypography(
    val heading1: TextStyle = style(32, FontWeight.Bold, 1.25f),
    val heading2: TextStyle = style(24, FontWeight.Bold, 1.25f),
    val heading3: TextStyle = style(22, FontWeight.Bold, 1.25f),
    val heading4: TextStyle = style(18, FontWeight.Bold, 1.25f),
    val heading5: TextStyle = style(14, FontWeight.Bold, 1.25f),
    val heading6: TextStyle = style(12, FontWeight.Bold, 1.25f),
    val bodyXLarge: TextStyle = style(20, FontWeight.Normal, 1.6f),
    val bodyLargeBold: TextStyle = style(16, FontWeight.Bold, 1.6f, 0.2.sp),
    val bodyLargeSemibold: TextStyle = style(16, FontWeight.SemiBold, 1.6f, 0.2.sp),
    val bodyLargeMedium: TextStyle = style(16, FontWeight.Medium, 1.6f, 0.1.sp),
    val bodyLarge: TextStyle = style(16, FontWeight.Normal, 1.6f, 0.1.sp),
    val bodyMediumBold: TextStyle = style(14, FontWeight.Bold, 1.6f, 0.2.sp),
    val bodyMediumSemibold: TextStyle = style(14, FontWeight.SemiBold, 1.6f, 0.2.sp),
    val bodyMediumMedium: TextStyle = style(14, FontWeight.Medium, 1.6f, 0.1.sp),
    val bodyMedium: TextStyle = style(14, FontWeight.Normal, 1.6f, 0.1.sp),
    val bodySmallSemibold: TextStyle = style(12, FontWeight.SemiBold, 1.6f, 0.2.sp),
    val bodySmallMedium: TextStyle = style(12, FontWeight.Medium, 1.6f, 0.1.sp),
    val bodySmall: TextStyle = style(12, FontWeight.Normal, 1.6f, 0.1.sp),
    /** Counts in badges; not one of the kit's styles, which has no badge with a number. */
    val badge: TextStyle = style(10, FontWeight.Bold, 1.4f),
)
