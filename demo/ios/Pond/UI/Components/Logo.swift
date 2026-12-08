import SwiftUI

/// Pond's ripple logo, drawn as it is. [contentDescription] is what VoiceOver and turtle read; nil
/// leaves it to the text beside it (and out of the tree).
struct PondLogo: View {
    let size: CGFloat
    var contentDescription: String? = nil

    var body: some View {
        let logo = Image(decorative: "ic_pond_logo")
            .renderingMode(.original)
            .resizable()
            .frame(width: size, height: size)
        if let contentDescription {
            logo
                .accessibilityElement()
                .accessibilityLabel(contentDescription)
                .accessibilityAddTraits(.isImage)
        } else {
            logo
        }
    }
}

/// The logo and the name side by side, where the kit sets its own: 24 and Tinos 18 on onboarding
/// (PondType.wordmarkSmall), 32 and Heading 2 on sign in. 8 between them.
struct PondWordmark: View {
    let testTag: String
    var logoSize: CGFloat = 24
    var style: PondTextStyle = PondType.wordmarkSmall

    var body: some View {
        HStack(spacing: 8) {
            PondLogo(size: logoSize)
            Text(tr("common", "app_name"))
                .pondText(style)
                .foregroundStyle(PondColors.textPrimary)
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(testTag)
    }
}

/// The splash's mark: the logo over the name in Tinos 36, 12 between, as the kit's App Logo. One
/// element, labelled with the name.
struct PondSplashMark: View {
    let testTag: String

    var body: some View {
        let name = tr("common", "app_name")
        VStack(spacing: 12) {
            PondLogo(size: 74)
            Text(name)
                .pondText(PondType.wordmarkLarge)
                .foregroundStyle(PondColors.textPrimary)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(name)
        .accessibilityIdentifier(testTag)
    }
}

/// One of the outlined four-pointed sparkles the kit scatters round its logo and pictures.
struct Sparkle: View {
    let color: Color
    let size: CGFloat
    var rotation: Double = -15

    var body: some View {
        Image(decorative: "ic_sparkle")
            .renderingMode(.template)
            .resizable()
            .foregroundStyle(color)
            .frame(width: size, height: size)
            .rotationEffect(.degrees(rotation))
            .accessibilityHidden(true)
    }
}
