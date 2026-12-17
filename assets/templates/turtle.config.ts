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
  // Each Android device and iOS simulator has a tunnel of its own, an instance of adminUrl's that
  // tunnel opens for it; npx turtle device prepare --device <id> puts its CA on the device. One you
  // start yourself goes in the same net, by the device's id as turtle doctor prints it, an
  // emulator's AVD name or a simulator's udid
  //   devices: { Pixel_8_API_35_2: 'http://127.0.0.1:8002' },
  // Names whose values turtle takes out of requests and logs, on top of its own: a sign-in's code
  //   redact: ['code'],

  // What a change of the App touches, for turtle run --affected: a glob of the App repository's
  // paths to the tags of the cases. P0, the tag p0, always runs
  // affected: { 'feature/cart/**': ['cart'] },
  // How often a case tagged flaky runs again after it fails, 1 by default; no other case does
  // retries: { flaky: 1 },
  // turtle stats: the runs a case keeps, and the days in quarantine or with no pass to stale
  // stats: { window: 20, staleDays: 14 },
  // More time than the defaults, in ms: for each action, for each matcher (5 s) and for a whole
  // case (5 minutes)
  // timeouts: { action: 15_000, expect: 10_000, case: 600_000 },
  // Where the cases, their tests and the runs are, relative to this file: these by default
  // cases: 'cases', tests: 'tests', runs: 'runs',

  // expect.ai's judge and agent.act's executor, headless commands of your coding agent:
  // turtle init --claude or --codex writes them here. Without them, expect.ai() is
  // JUDGE_UNAVAILABLE and agent.act() NO_EXECUTOR. A judge's call ends after judge.timeoutMs,
  // 120 000 by default, and an agent.act() after executor.budget, { actions: 15, timeoutMs: 300_000 }
  // by default. Claude Code's, for one:
  // judge: {
  //   mode: 'command',
  //   command: [
  //     'claude',
  //     '-p',
  //     '--tools',
  //     'Read,Write',
  //     '--permission-mode',
  //     'dontAsk',
  //     '--allowedTools',
  //     'Read(/{taskDir}/**)',
  //     'Edit(/{out})',
  //     '--no-session-persistence',
  //   ],
  //   env: { ANTHROPIC_API_KEY: null, OPENAI_API_KEY: null },
  // },
  // executor: {
  //   name: 'command',
  //   command: [
  //     'claude',
  //     '-p',
  //     '--tools',
  //     'Bash,Read,Write',
  //     '--permission-mode',
  //     'dontAsk',
  //     '--allowedTools',
  //     'Bash(npx turtle observe -s {session}:*)',
  //     'Bash(npx turtle act -s {session}:*)',
  //     'Bash(npx turtle screenshot -s {session}:*)',
  //     'Read(/{taskDir}/**)',
  //     'Read(/{project}/.turtle/sessions/{session}/**)',
  //     'Edit(/{out})',
  //     '--no-session-persistence',
  //   ],
  //   env: { ANTHROPIC_API_KEY: null, OPENAI_API_KEY: null },
  // },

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
    // An iOS simulator, beside the project above or in its place: one whose name matches the
    // pattern, as xcrun simctl list devices lists it, or one by its udid, as
    // { type: 'simulator', id: '<udid>' }
    // {
    //   name: 'ios-sim',
    //   platform: 'ios',
    //   device: { type: 'simulator', name: /^iPhone 16$/ },
    //   // Your App's bundle id
    //   bundleId: 'com.example.app',
    //   // The UI language the cases are written in, which each launch hands the App
    //   locale: 'en',
    // },
    // For an iPhone on its cable, that project's device is { type: 'real', id: '<udid>' }, with
    // appPath: '<path>.app', the App's build for the iPhone, which putting a snapshot back installs
  ],
})
