package io.github.e2e_next.pond.ui.theme

import androidx.compose.runtime.Immutable
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextMotion
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import io.github.e2e_next.pond.R

val Inter = FontFamily(
    Font(R.font.inter_regular, FontWeight.Normal),
    Font(R.font.inter_medium, FontWeight.Medium),
    Font(R.font.inter_semibold, FontWeight.SemiBold),
    Font(R.font.inter_bold, FontWeight.Bold),
)

/** The serif the kit sets its name in, on the splash and onboarding; only for Pond's name there. */
val Tinos = FontFamily(Font(R.font.tinos_bold, FontWeight.Bold))

// Figma puts a line's text in the middle of its line height, with nothing trimmed.
private val FigmaLines = LineHeightStyle(alignment = LineHeightStyle.Alignment.Center, trim = LineHeightStyle.Trim.None)

/**
 * [lineHeight] in sp when above 4, else as a multiple of the size, as the kit gives it. Glyphs sit at
 * their exact widths and heights, as Figma draws them, not snapped to whole pixels by the font's
 * hinting (TextMotion.Static), which set the kit's text about 2 % narrower and its capitals shorter.
 */
private fun style(size: Int, weight: FontWeight, lineHeight: Float, letterSpacing: Float = 0f, family: FontFamily = Inter) =
    TextStyle(
        fontFamily = family,
        fontWeight = weight,
        fontSize = size.sp,
        lineHeight = if (lineHeight > 4f) lineHeight.sp else lineHeight.em,
        letterSpacing = if (letterSpacing == 0f) TextUnit.Unspecified else letterSpacing.sp,
        lineHeightStyle = FigmaLines,
        textMotion = TextMotion.Animated,
    )

/**
 * The kit's Inter text styles, each with its line height and letter spacing as styles.md has them.
 * Names follow the kit: Heading 1–6; Body xlarge/large/medium/small in regular, medium, semibold and
 * bold; the older Body/Large, Medium, Small (here `text*`); Button, Caption and Tittle (`title*`).
 */
@Immutable
data class PondTypography(
    val heading1: TextStyle = style(32, FontWeight.Bold, 1.25f),
    val heading2: TextStyle = style(24, FontWeight.Bold, 1.25f),
    val heading3: TextStyle = style(22, FontWeight.Bold, 1.25f, 0.2f),
    val heading4: TextStyle = style(18, FontWeight.Bold, 1.4f),
    val heading5: TextStyle = style(14, FontWeight.Bold, 1.4f, 0.1f),
    val heading6: TextStyle = style(12, FontWeight.Bold, 1.0f, 0.1f),

    val bodyXLarge: TextStyle = style(20, FontWeight.Normal, 32f),
    val bodyLarge: TextStyle = style(16, FontWeight.Normal, 1.6f),
    val bodyLargeMedium: TextStyle = style(16, FontWeight.Medium, 1.4f, 0.2f),
    val bodyLargeSemibold: TextStyle = style(16, FontWeight.SemiBold, 1.4f, 0.2f),
    val bodyLargeBold: TextStyle = style(16, FontWeight.Bold, 1.4f, 0.3f),
    val bodyMedium: TextStyle = style(14, FontWeight.Normal, 1.6f, 0.1f),
    val bodyMediumMedium: TextStyle = style(14, FontWeight.Medium, 1.6f, 0.1f),
    val bodyMediumSemibold: TextStyle = style(14, FontWeight.SemiBold, 1.6f, 0.2f),
    val bodyMediumBold: TextStyle = style(14, FontWeight.Bold, 1.6f, 0.2f),
    val bodySmall: TextStyle = style(12, FontWeight.Normal, 1.6f, 0.1f),
    val bodySmallMedium: TextStyle = style(12, FontWeight.Medium, 1.6f, 0.1f),
    val bodySmallSemibold: TextStyle = style(12, FontWeight.SemiBold, 1.6f, 0.1f),

    /**
     * The text under the kit's pictures (Password Changed): its SF Pro Display 14/19.6 with 0.3
     * spacing, set in Inter, its lines balanced so that none ends on a word alone, as the kit's do.
     */
    val pictureBody: TextStyle = style(14, FontWeight.Normal, 19.6f, 0.3f).copy(
        lineBreak = LineBreak(LineBreak.Strategy.Balanced, LineBreak.Strictness.Normal, LineBreak.WordBreak.Default),
    ),

    /** Body/Large, /Medium, /Small: Inter Regular 14/24, 13/20, 12/16 (fields, captions, times). */
    val textLarge: TextStyle = style(14, FontWeight.Normal, 24f),
    val textMedium: TextStyle = style(13, FontWeight.Normal, 20f),
    val textSmall: TextStyle = style(12, FontWeight.Normal, 16f),

    val buttonLarge: TextStyle = style(14, FontWeight.Bold, 20f),
    val buttonSmall: TextStyle = style(13, FontWeight.Bold, 20f),
    val captionLarge: TextStyle = style(13, FontWeight.SemiBold, 18f),
    val captionSmall: TextStyle = style(12, FontWeight.Medium, 16f),
    /** The kit's "Tittle" styles: SemiBold 16/20, Medium 14/20, SemiBold 12/16. */
    val titleLarge: TextStyle = style(16, FontWeight.SemiBold, 20f),
    val titleMedium: TextStyle = style(14, FontWeight.Medium, 20f),
    val titleSmall: TextStyle = style(12, FontWeight.SemiBold, 16f),

    /** Pond's name in Tinos Bold: 36/41.4 on the splash, 18/24 beside the logo, 11/12.65 for the tag. */
    val wordmarkLarge: TextStyle = style(36, FontWeight.Bold, 41.4f, family = Tinos),
    val wordmarkSmall: TextStyle = style(18, FontWeight.Bold, 24f, family = Tinos),
    val wordmarkTag: TextStyle = style(11, FontWeight.Bold, 12.65f, family = Tinos),
)
