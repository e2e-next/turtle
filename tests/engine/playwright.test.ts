// What the engine takes from Playwright's test runner, asked outside a running test, as a unit test
// or a session asks it. Inside a case, the pilot shows the config's timeout and expect.soft at work.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { expectTimeout } from '../../src/engine/playwright.ts'

test("outside a running test, the expect timeout is Playwright's own 5 s", () => {
  assert.equal(expectTimeout(), 5_000)
})
