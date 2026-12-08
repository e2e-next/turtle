import SwiftUI

/// While the App finds out where to start: the logo over Pond's name, a little above the middle, with
/// the kit's five sparkles round it. Follows the kit's Splash Screen (33543:7074).
struct SplashScreen: View {
    var body: some View {
        GeometryReader { proxy in
            // The kit's App Logo frame, 183 by 127 with its top at 311 of 812 (Android's vertical bias
            // -0.092 over the whole screen); the sparkles are placed on it.
            let top = (proxy.size.height - 127) / 2 * (1 - 0.092)
            ZStack(alignment: .topLeading) {
                PondSplashMark(testTag: "splash_logo")
                    .frame(width: 183, height: 127)
                Sparkle(color: PondColors.primary, size: 14, rotation: -20).offset(x: 19, y: -28)
                Sparkle(color: PondColors.primary, size: 9, rotation: 15).offset(x: 157, y: 48)
                Sparkle(color: PondColors.warning, size: 8).offset(x: -16, y: 53)
                Sparkle(color: PondColors.ornament, size: 15, rotation: 20).offset(x: 166, y: 146)
                Sparkle(color: PondColors.warning, size: 21, rotation: -25).offset(x: 121, y: -63)
            }
            .frame(width: 183, height: 127, alignment: .topLeading)
            .position(x: proxy.size.width / 2, y: top + 127 / 2)
        }
        .background(PondColors.background)
        .ignoresSafeArea()
    }
}
