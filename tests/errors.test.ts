// A TurtleError's stack starts at the code that called turtle, since the first frame is the one
// Playwright shows the code of: the case's line, and not one of turtle's own.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { readCase } from '../src/case/load.ts'

test("turtle's own frames are gone from a TurtleError's stack: the first is its caller's", () => {
  let error: Error | undefined
  try {
    // CASE_NOT_FOUND, thrown in src/case/load.ts
    readCase(undefined, 'DEMO-001')
  } catch (thrown) {
    error = thrown as Error
  }
  const stack = error?.stack ?? ''
  const first = stack.split('\n').find((line) => line.trimStart().startsWith('at '))

  assert.ok(first?.includes(fileURLToPath(import.meta.url)), stack)
  assert.ok(!stack.includes(fileURLToPath(new URL('../src/', import.meta.url))), stack)
  assert.ok(stack.startsWith(`TurtleError: ${error?.message}\n`), stack)
})
