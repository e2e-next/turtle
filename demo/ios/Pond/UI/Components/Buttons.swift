import SwiftUI

/// The kit's filled button: Primary, radius 12, 52 high (48 in a sheet), Body/medium/bold in white,
/// the full width unless the caller frames it otherwise. [leading] sits in the kit's white 36 tile at
/// the start, as its "Login with Google" has the logo; the text stays centred on the whole button.
/// Disabled it fades to Primary/200; [loading] shows a spinner and ignores taps.
/// [testTag] is a string literal at the call site, `page_element`.
struct PrimaryButton: View {
    let text: String
    let onClick: () -> Void
    let testTag: String
    var enabled: Bool = true
    var loading: Bool = false
    var height: CGFloat = PondSpacing.controlHeight
    var destructive: Bool = false
    var leading: AnyView? = nil

    var body: some View {
        let container = !enabled ? PondColors.disabledContainer : destructive ? PondColors.error : PondColors.primary
        Button(action: { if !loading { onClick() } }) {
            ZStack {
                if let leading {
                    leading
                        .frame(width: 36, height: 36)
                        .background(PondShapes.rounded(PondShapes.control).fill(PondColors.surface))
                        .padding(.leading, 8)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .accessibilityHidden(true)
                }
                if loading {
                    ProgressView()
                        .progressViewStyle(.circular)
                        .tint(PondColors.onPrimary)
                        .frame(width: 20, height: 20)
                } else {
                    // Clear of the tile on both sides, so the text stays in the middle of the button.
                    ButtonText(
                        text: text,
                        style: PondType.bodyMediumBold,
                        color: enabled ? PondColors.onPrimary : PondColors.disabledContent,
                        sidePadding: leading != nil ? 52 : 16
                    )
                }
            }
            .frame(maxWidth: .infinity)
            .frame(height: height)
            .background(PondShapes.rounded(PondShapes.control).fill(container))
            .contentShape(PondShapes.rounded(PondShapes.control))
        }
        .buttonStyle(PondPressStyle())
        .disabled(!enabled)
        .accessibilityLabel(text)
        .accessibilityIdentifier(testTag)
    }
}

/// The kit's second button: Greyscale/50 with Primary text, no border, 52 high.
struct SecondaryButton: View {
    let text: String
    let onClick: () -> Void
    let testTag: String
    var enabled: Bool = true
    var height: CGFloat = PondSpacing.controlHeight

    var body: some View {
        Button(action: onClick) {
            ButtonText(
                text: text,
                style: PondType.bodyMediumBold,
                color: enabled ? PondColors.primaryText : PondColors.textTertiary
            )
            .frame(maxWidth: .infinity)
            .frame(height: height)
            .background(PondShapes.rounded(PondShapes.control).fill(PondColors.surfaceMuted))
            .contentShape(PondShapes.rounded(PondShapes.control))
        }
        .buttonStyle(PondPressStyle())
        .disabled(!enabled)
        .accessibilityIdentifier(testTag)
    }
}

/// The kit's small button, 36 high with radius 8: [tonal] is Primary/50 with Primary text in
/// Button/Small (Edit Profile), otherwise Primary with white Body/small/semibold (Follow).
struct SmallButton: View {
    let text: String
    let onClick: () -> Void
    let testTag: String
    var tonal: Bool = false
    var enabled: Bool = true

    var body: some View {
        let fill = tonal ? PondColors.primaryContainer : enabled ? PondColors.primary : PondColors.disabledContainer
        Button(action: onClick) {
            Group {
                if tonal {
                    ButtonText(text: text, style: PondType.buttonSmall, color: PondColors.onPrimaryContainer, sidePadding: 0)
                } else {
                    ButtonText(text: text, style: PondType.bodySmallSemibold, color: PondColors.onPrimary, sidePadding: 0)
                }
            }
            .padding(.horizontal, 40)
            .frame(height: 36)
            .background(PondShapes.rounded(PondShapes.small).fill(fill))
            .contentShape(PondShapes.rounded(PondShapes.small))
        }
        .buttonStyle(PondPressStyle())
        .disabled(!enabled)
        .accessibilityIdentifier(testTag)
    }
}

/// A link on its own, like the kit's "Forgot password?": Primary, Body/medium/bold, no fill.
struct LinkButton: View {
    let text: String
    let onClick: () -> Void
    let testTag: String
    var enabled: Bool = true
    var style: PondTextStyle = PondType.bodyMediumBold

    var body: some View {
        Button(action: onClick) {
            Text(text)
                .pondText(style)
                .foregroundStyle(enabled ? PondColors.primaryText : PondColors.textTertiary)
                .contentShape(PondShapes.rounded(PondShapes.small))
        }
        .buttonStyle(PondPressStyle())
        .disabled(!enabled)
        .accessibilityIdentifier(testTag)
    }
}

/// A sentence ending in a link, as the kit's "Already have an account? Sign in": the prompt in
/// Greyscale/500, the link in Primary bold, in [style] and centred.
struct PromptLink: View {
    let prompt: String
    let link: String
    let onClick: () -> Void
    let testTag: String
    var style: PondTextStyle = PondType.bodyMedium
    var enabled: Bool = true

    var body: some View {
        HStack(spacing: 0) {
            Text("\(prompt) ")
                .pondText(style)
                .foregroundStyle(PondColors.textSecondary)
            LinkButton(
                text: link,
                onClick: onClick,
                testTag: testTag,
                enabled: enabled,
                style: style.withFont(PondType.bodyMediumBold.fontName)
            )
        }
    }
}

/// The kit's icon button: a 24 icon in a 40 square with radius 12 and no fill, as the top bars have
/// them. [contentDescription] is its accessibility label, what VoiceOver and turtle read.
struct PondIconButton: View {
    let icon: Image
    let contentDescription: String?
    let onClick: () -> Void
    let testTag: String
    var tint: Color = PondColors.icon
    var enabled: Bool = true

    var body: some View {
        Button(action: onClick) {
            icon
                .renderingMode(.template)
                .resizable()
                .frame(width: 24, height: 24)
                .foregroundStyle(tint)
                .frame(width: 40, height: 40)
                .contentShape(PondShapes.rounded(PondShapes.control))
        }
        .buttonStyle(PondPressStyle())
        .disabled(!enabled)
        .accessibilityLabel(contentDescription ?? "")
        .accessibilityIdentifier(testTag)
    }
}

/// A button's text on one line, cut short at its end, centred.
private struct ButtonText: View {
    let text: String
    let style: PondTextStyle
    let color: Color
    var sidePadding: CGFloat = 16

    var body: some View {
        Text(text)
            .pondText(style)
            .foregroundStyle(color)
            .lineLimit(1)
            .truncationMode(.tail)
            .multilineTextAlignment(.center)
            .padding(.horizontal, sidePadding)
    }
}

/// Pond's buttons dim a little while held, where Android draws its ripple.
struct PondPressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .opacity(configuration.isPressed ? 0.8 : 1)
    }
}
