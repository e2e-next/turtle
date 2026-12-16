// The end of the run's half of net: Playwright's globalTeardown, which puts back each Android
// device's proxy the setup set (net-no-app-change). Playwright calls it however the run ends, after
// a Ctrl-C that caught the setup too, where what a globalSetup resolves with is dropped with it.
export { release as default } from './net-setup.ts'
