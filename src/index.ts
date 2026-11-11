// The package: what turtle.config.ts, the cases and the interrupt registry import
import { expectTimeout, failSoftly, expect as playwrightExpect } from './engine/index.ts'
import { expectAi } from './ai/step.ts'
import { createExpect, type Expect } from './expect.ts'
import { logToStep } from './test.ts'

export { defineConfig } from './config.ts'
export type { Interrupt } from './engine/index.ts'
export { test } from './test.ts'

/** What a case asserts with: turtle's matchers on Playwright's runner, and Playwright's own expect
 *  for any other value. Each matcher is logged to the step under way */
export const expect: Expect = createExpect({
  timeout: expectTimeout,
  failSoftly,
  expect: playwrightExpect,
  log: logToStep,
  ai: expectAi,
})
