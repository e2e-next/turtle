package io.github.e2e_next.pond.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.unit.dp

private val LocalPondColors = staticCompositionLocalOf { LightPondColors }
private val LocalPondTypography = staticCompositionLocalOf { PondTypography() }
private val LocalPondShapes = staticCompositionLocalOf { PondShapes() }

/** Pond's look, light or dark as the system is. Material 3 pieces (dialogs, sheets, switches) get the same colours. */
@Composable
fun PondTheme(darkTheme: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    val colors = if (darkTheme) DarkPondColors else LightPondColors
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
                small = RoundedCornerShape(12.dp),
                medium = RoundedCornerShape(14.dp),
                large = RoundedCornerShape(20.dp),
                extraLarge = RoundedCornerShape(24.dp),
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

private fun PondColors.toMaterial(): ColorScheme {
    val base = if (isDark) darkColorScheme() else lightColorScheme()
    return base.copy(
        primary = primary,
        onPrimary = onPrimary,
        primaryContainer = primaryContainer,
        onPrimaryContainer = onPrimaryContainer,
        inversePrimary = primaryText,
        secondary = primary,
        onSecondary = onPrimary,
        secondaryContainer = primaryContainer,
        onSecondaryContainer = onPrimaryContainer,
        tertiary = info,
        background = background,
        onBackground = textPrimary,
        surface = background,
        onSurface = textPrimary,
        surfaceVariant = surfaceMuted,
        onSurfaceVariant = textSecondary,
        surfaceTint = background,
        surfaceBright = surface,
        surfaceDim = surfaceMuted,
        surfaceContainerLowest = background,
        surfaceContainerLow = surface,
        surfaceContainer = surface,
        surfaceContainerHigh = surface,
        surfaceContainerHighest = surfaceMuted,
        inverseSurface = textPrimary,
        inverseOnSurface = background,
        outline = border,
        outlineVariant = divider,
        error = error,
        onError = onBadge,
        scrim = scrim,
    )
}

private fun PondTypography.toMaterial() = Typography(
    displayLarge = heading1,
    displayMedium = heading1,
    displaySmall = heading2,
    headlineLarge = heading1,
    headlineMedium = heading2,
    headlineSmall = heading3,
    titleLarge = heading4,
    titleMedium = bodyLargeSemibold,
    titleSmall = bodyMediumSemibold,
    bodyLarge = bodyLarge,
    bodyMedium = bodyMedium,
    bodySmall = bodySmall,
    labelLarge = bodyMediumBold,
    labelMedium = bodySmallSemibold,
    labelSmall = bodySmallMedium,
)
