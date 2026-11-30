package io.github.e2e_next.pond.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.dropShadow
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.shadow.Shadow
import androidx.compose.ui.unit.dp

private val LocalPondColors = staticCompositionLocalOf { PondColors() }
private val LocalPondTypography = staticCompositionLocalOf { PondTypography() }
private val LocalPondShapes = staticCompositionLocalOf { PondShapes() }

/**
 * Pond's look: the kit's, in light only, whatever the system's dark mode says. Material 3 pieces
 * (text selection, ripples, the sheet's window) get the same colours.
 */
@Composable
fun PondTheme(content: @Composable () -> Unit) {
    val colors = PondColors()
    val type = PondTypography()
    CompositionLocalProvider(
        LocalPondColors provides colors,
        LocalPondTypography provides type,
        LocalPondShapes provides PondShapes(),
    ) {
        MaterialTheme(
            colorScheme = colors.toMaterial(),
            typography = type.toMaterial(),
            shapes = Shapes(
                extraSmall = RoundedCornerShape(8.dp),
                small = RoundedCornerShape(10.dp),
                medium = RoundedCornerShape(12.dp),
                large = RoundedCornerShape(20.dp),
                extraLarge = RoundedCornerShape(32.dp),
            ),
            content = content,
        )
    }
}

object PondTheme {
    val colors: PondColors
        @Composable @ReadOnlyComposable get() = LocalPondColors.current
    val type: PondTypography
        @Composable @ReadOnlyComposable get() = LocalPondTypography.current
    val shapes: PondShapes
        @Composable @ReadOnlyComposable get() = LocalPondShapes.current
}

/** One of [PondShadows] under [shape]. */
fun Modifier.pondShadow(shadow: PondShadow, shape: Shape): Modifier = dropShadow(
    shape,
    Shadow(radius = shadow.blur, color = shadow.color, spread = shadow.spread, offset = shadow.offset),
)

private fun PondColors.toMaterial() = lightColorScheme(
    primary = primary,
    onPrimary = onPrimary,
    primaryContainer = primaryContainer,
    onPrimaryContainer = onPrimaryContainer,
    inversePrimary = primaryText,
    secondary = primary,
    onSecondary = onPrimary,
    secondaryContainer = primaryContainer,
    onSecondaryContainer = onPrimaryContainer,
    tertiary = link,
    background = background,
    onBackground = textPrimary,
    surface = surface,
    onSurface = textPrimary,
    surfaceVariant = surfaceMuted,
    onSurfaceVariant = textSecondary,
    surfaceTint = surface,
    surfaceBright = surface,
    surfaceDim = surfaceMuted,
    surfaceContainerLowest = surface,
    surfaceContainerLow = surface,
    surfaceContainer = surface,
    surfaceContainerHigh = surface,
    surfaceContainerHighest = surfaceMuted,
    inverseSurface = textPrimary,
    inverseOnSurface = surface,
    outline = border,
    outlineVariant = divider,
    error = error,
    onError = onPrimary,
    scrim = scrim,
)

private fun PondTypography.toMaterial() = Typography(
    displayLarge = heading1,
    displayMedium = heading1,
    displaySmall = heading2,
    headlineLarge = heading1,
    headlineMedium = heading2,
    headlineSmall = heading3,
    titleLarge = heading4,
    titleMedium = titleLarge,
    titleSmall = titleMedium,
    bodyLarge = bodyLarge,
    bodyMedium = bodyMedium,
    bodySmall = bodySmall,
    labelLarge = buttonLarge,
    labelMedium = captionSmall,
    labelSmall = captionSmall,
)
