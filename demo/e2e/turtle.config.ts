// Pond's turtle project. Before a run: the Pond server (../server, npm start) and device a's tunnel
// (scripts/tunnel.sh live a) are up, and the emulator Pixel_8_API_35 runs with Pond installed and
// tunnel's CA trusted (README.md says how).
import { defineConfig } from 'turtle-use'

export default defineConfig({
  interrupts: 'interrupts.ts',
  // Device a's tunnel; device b, the second emulator for the cases with two devices, has its own
  net: {
    adminUrl: 'http://127.0.0.1:8100',
    session: 'default',
    devices: { Pixel_8_API_35_B: 'http://127.0.0.1:8102' },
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
    // Device b, for the cases on two devices: the second emulator, through its own tunnel
    {
      name: 'android-emu-b',
      platform: 'android',
      device: { type: 'emulator', name: /^Pixel 8 API 35 B$/ },
      bundleId: 'io.github.e2e_next.pond',
      locale: 'en',
    },
  ],
})
