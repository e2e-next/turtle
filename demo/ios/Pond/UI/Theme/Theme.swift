import SwiftUI

// Pond's look: the kit's, in light only, whatever the system's dark mode says (Info.plist's
// UIUserInterfaceStyle, and PondApp's preferredColorScheme). Colours are PondColors, type PondType,
// radii PondShapes, shadows PondShadows, spacing PondSpacing.

extension View {
    /// One of PondShadows under [shape], drawn as Figma draws it: the shape, grown by the spread,
    /// moved by the offset and blurred by half the blur (Figma's blur is twice the Gaussian radius).
    func pondShadow<S: Shape>(_ shadow: PondShadow, shape: S) -> some View {
        background(
            shape
                .fill(shadow.color)
                .padding(-shadow.spread)
                .offset(shadow.offset)
                .blur(radius: shadow.blur / 2)
                .accessibilityHidden(true)
        )
    }

    /// One of PondShadows under a rectangle.
    func pondShadow(_ shadow: PondShadow) -> some View {
        pondShadow(shadow, shape: Rectangle())
    }
}
