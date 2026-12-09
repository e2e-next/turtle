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

test("an interrupt with a platform is that platform's alone: a case or a session on the other does not install it; one without is both's", async () => {
  const dir = mkdtempSync(join(tmpdir(), 'turtle-interrupts-'))
  const entry = (name: string, platform?: string) =>
    `{ name: '${name}', ${platform === undefined ? '' : `platform: '${platform}', `}when: () => null, handle: async () => {} }`
  const file = join(dir, 'interrupts.mjs')
  writeFileSync(
    file,
    `export const interrupts = [${[entry('promo'), entry('permission-prompt', 'android'), entry('open-in-app', 'ios')].join(', ')}]\n`,
  )
  const names = async (platform?: 'android' | 'ios') =>
    (await loadInterrupts(file, platform)).map(({ name }) => name)

  assert.deepEqual(await names('android'), ['promo', 'permission-prompt'])
  assert.deepEqual(await names('ios'), ['promo', 'open-in-app'])
  // Loaded to check it, with no device: every entry
  assert.deepEqual(await names(), ['promo', 'permission-prompt', 'open-in-app'])

  const wrong = join(dir, 'wrong.mjs')
  writeFileSync(wrong, `export const interrupts = [${entry('promo', 'iOS')}]\n`)
  await assert.rejects(loadInterrupts(wrong), (error) => {
    assert.ok(error instanceof TurtleError)
    assert.equal(error.code, 'CONFIG_INVALID')
    assert.match(error.message, /promo.*platform iOS/)
    return true
  })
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

test('a registry Node cannot load is CONFIG_INVALID that says why: a type imported as a value, an enum, a file that is not there', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'turtle-interrupts-'))
  // Types alone, as turtle-use's Interrupt is: there is nothing to import once they are stripped
  const types = fileURLToPath(new URL('../src/engine/types.ts', import.meta.url))
  writeFileSync(
    join(dir, 'value.ts'),
    `import { Interrupt } from '${types}'\nexport const interrupts: Interrupt[] = []\n`,
  )
  writeFileSync(
    join(dir, 'enum.ts'),
    'enum Kind { Dialog }\nexport const interrupts = [Kind.Dialog]\n',
  )

  for (const [name, said] of [
    ['value.ts', /does not provide an export named 'Interrupt'/],
    ['enum.ts', /enum is not supported/],
    ['gone.ts', /Cannot find module/],
  ] as const) {
    const file = join(dir, name)
    await assert.rejects(loadInterrupts(file), (error) => {
      assert.ok(error instanceof TurtleError, String(error))
      assert.equal(error.code, 'CONFIG_INVALID')
      assert.ok(error.message.includes(file), error.message)
      assert.match(error.message, said)
      for (const advice of [/import type/, /enum/, /turtle\.config\.ts/]) {
        assert.match(error.hint ?? '', advice)
      }
      return true
    })
  }
})
