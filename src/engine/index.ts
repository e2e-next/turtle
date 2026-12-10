// The engine's one way out. Nothing else in turtle loads Mobilewright or Playwright
// (tests/boundary.test.ts): what the rest needs from them is handed on from here.
export { test } from '@mobilewright/test'
export { defineConfig } from 'mobilewright'
// Playwright's own, for plain values: Mobilewright's takes its own locators, not the façade's
export { expect } from '@playwright/test'
export { adb, appLog, serialOf } from './android.ts'
export type { Hook } from './hook.ts'
export {
  type AppTarget,
  deviceType,
  escapeInvisible,
  literal,
  mobilecliDriver,
  onAgentCheckFailure,
  unwrap,
  wrap,
  wrapApp,
  type Wrapped,
} from './mobilewright.ts'
export { expectTimeout, failSoftly } from './playwright.ts'
export { isTextField } from './tree.ts'
export type * from './types.ts'
