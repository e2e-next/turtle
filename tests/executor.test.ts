import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TurtleError } from '../src/errors.ts'
import { none } from '../src/executor.ts'

test('executor none replays alone, and with no replay cache act() and explore() fail at once with NO_EXECUTOR', () => {
  assert.equal(none.name, 'none')
  for (const call of [
    () => none.act('like the first profile'),
    () => none.explore('the settings page'),
  ]) {
    assert.throws(call, (error) => {
      assert.ok(error instanceof TurtleError)
      assert.equal(error.code, 'NO_EXECUTOR')
      return true
    })
  }
})
