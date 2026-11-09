import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { TurtleError } from '../src/errors.ts'
import { loadInterrupts } from '../src/interrupts.ts'

test('the interrupt registry is what the file the config names exports, and empty without one', async () => {
  const file = fileURLToPath(new URL('fixtures/interrupts.ts', import.meta.url))

  const interrupts = await loadInterrupts(file)

  assert.deepEqual(
    interrupts.map(({ name }) => name),
    ['rate-us', 'promo'],
  )
  assert.deepEqual(await loadInterrupts(undefined), [])
})

test('a registry file that exports no interrupts array is CONFIG_INVALID', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'turtle-interrupts-'))
  writeFileSync(join(dir, 'interrupts.mjs'), 'export const registry = []\n')

  await assert.rejects(loadInterrupts(join(dir, 'interrupts.mjs')), (error) => {
    assert.ok(error instanceof TurtleError)
    assert.equal(error.code, 'CONFIG_INVALID')
    return true
  })
})
