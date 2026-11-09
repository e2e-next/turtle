import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defineConfig } from '../src/config.ts'
import * as entry from '../src/index.ts'
import { test as turtleTest } from '../src/test.ts'

test("the package hands out turtle's defineConfig, test and expect", () => {
  assert.equal(entry.defineConfig, defineConfig)
  assert.equal(entry.test, turtleTest)
  // turtle's matchers, with Playwright's expect for any other value
  assert.throws(() => entry.expect.ai(), { code: 'JUDGE_UNAVAILABLE' })
  entry.expect(42).toBe(42)
})
