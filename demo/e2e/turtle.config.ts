// Pond's turtle project. Before a run: the Pond server (../server, npm start) and the tunnel
// (scripts/tunnel.sh live) are up, and the emulator Pixel_8_API_35 runs with Pond installed and
// tunnel's CA trusted (README.md says how); for ios-sim, an iPhone 16 simulator with Pond for iOS.
import { defineConfig } from 'turtle-use'

export default defineConfig({
  interrupts: 'interrupts.ts',
  // Pond's tunnel: each emulator goes through an instance of it of its own, which turtle asks for
  net: {
    adminUrl: 'http://127.0.0.1:8101',
    session: 'default',
    // The sign-in's verification code, which turtle's own words leave alone
    redact: ['code'],
  },
  projects: [
    {
      name: 'android-emu',
      platform: 'android',
      device: { type: 'emulator', name: /^Pixel 8 API 35$/ },
      bundleId: 'io.github.e2e_next.pond',
      locale: 'en',
    },
    // Pond for iOS on a simulator, built from ../ios without a Local.xcconfig, whose bundle id
    // prefix is Pond.xcconfig's
    {
      name: 'ios-sim',
      platform: 'ios',
      device: { type: 'simulator', name: /^iPhone 16$/ },
      bundleId: 'io.github.e2e-next.pond',
      locale: 'en',
    },
    // Device b, for the cases on two devices: the second emulator
    {
      name: 'android-emu-b',
      platform: 'android',
      device: { type: 'emulator', name: /^Pixel 8 API 35 B$/ },
      bundleId: 'io.github.e2e_next.pond',
      locale: 'en',
    },
  ],
})
