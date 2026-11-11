// turtle's config, which is also the Playwright config. Change the project below to your device and
// App, then run npx turtle doctor: it says what is still missing.
import { defineConfig } from 'turtle-use'

export default defineConfig({
  // The App's interrupt registry, relative to this file: the dialogs that can turn up anywhere, and
  // what closes each. Add to it as you meet them
  interrupts: 'interrupts.ts',
  // tunnel, the mock server the App's traffic goes through, once you use one: its admin port, and
  // the session of recordings a run replays. Without net, the App talks to its real backend
  // net: { adminUrl: 'http://127.0.0.1:8000', session: 'default' },
  projects: [
    {
      // The name a case's devices: and turtle run --project use
      name: 'android-emu',
      platform: 'android',
      // Your device: an emulator whose name matches the pattern, as mobilecli devices lists it, or
      // one device by its id, as { type: 'real', id: '<adb serial>' }
      device: { type: 'emulator', name: /Pixel/ },
      // Your App's package name
      bundleId: 'com.example.app',
      // The UI language the cases are written in: doctor, run and session open check the device's
      locale: 'en',
      // Optional: the activity to launch the App with, when it has more than one launcher activity
      // launchActivity: '.MainActivity',
    },
  ],
})
