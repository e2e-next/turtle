import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Writable } from 'node:stream'
import { test } from 'node:test'
import { main } from '../src/cli.ts'
import { EXIT_CODES, TurtleError } from '../src/errors.ts'
import { version } from '../src/index.ts'
import { TOOLS } from '../src/tools.ts'

const GUIDE = readFileSync(new URL('../assets/SKILL.md', import.meta.url), 'utf8')

/** main() in process: its exit code, and what it wrote as text */
async function turtle(...argv: string[]): Promise<{ code: number; out: string; err: string }> {
  let out = ''
  let err = ''
  // The callback is called at once, so everything written is here by the time main() resolves
  const collect = (keep: (text: string) => void): Writable =>
    new Writable({
      write(chunk, _encoding, callback) {
        keep(String(chunk))
        callback()
      },
    })
  const code = await main(argv, {
    stdout: collect((text) => (out += text)),
    stderr: collect((text) => (err += text)),
  })
  return { code, out, err }
}

test('--version prints the version', async () => {
  assert.deepEqual(await turtle('--version'), { code: 0, out: `${version}\n`, err: '' })
})

test('agents prints the guide as it is', async () => {
  assert.deepEqual(await turtle('agents'), { code: 0, out: GUIDE, err: '' })
})

test('--help lists the commands and the global flags', async () => {
  const { code, out, err } = await turtle('--help')

  assert.deepEqual([code, err], [0, ''])
  assert.match(out, /^ +agents +\S/m)
  for (const flag of ['--json', '-q', '--help', '--version']) assert.ok(out.includes(flag), flag)
})

test('--json wraps a success in the envelope, on either side of the command', async () => {
  for (const argv of [
    ['agents', '--json'],
    ['--json', 'agents'],
  ]) {
    const { code, out, err } = await turtle(...argv)

    assert.deepEqual([code, err], [0, ''])
    assert.deepEqual(JSON.parse(out), { ok: true, data: { guide: GUIDE }, warnings: [] })
  }
})

test('--json says what the text says', async () => {
  const data = async (...argv: string[]): Promise<unknown> =>
    JSON.parse((await turtle(...argv, '--json')).out).data

  assert.deepEqual(await data('--version'), { version })
  assert.deepEqual(await data('--help'), { help: (await turtle('--help')).out })
})

test('an unknown command exits 2, and says so on stderr', async () => {
  const { code, out, err } = await turtle('bogus')

  assert.deepEqual([code, out], [2, ''])
  assert.match(err, /^USAGE: unknown command: bogus\n/)
})

test('--json puts a failure in the envelope, on stdout', async () => {
  const { code, out, err } = await turtle('bogus', '--json')
  const envelope = JSON.parse(out)

  assert.deepEqual([code, err], [2, ''])
  assert.deepEqual(Object.keys(envelope), ['ok', 'error'])
  assert.equal(envelope.ok, false)
  assert.deepEqual(Object.keys(envelope.error), ['code', 'message', 'hint', 'data'])
  assert.equal(envelope.error.code, 'USAGE')
  assert.equal(envelope.error.message, 'unknown command: bogus')
  assert.ok(envelope.error.data.commands.includes('agents'))
})

test('the text of a failure has all that the envelope has', async () => {
  const { error } = JSON.parse((await turtle('bogus', '--json')).out)

  assert.equal(
    (await turtle('bogus')).err,
    `USAGE: ${error.message}\nhint: ${error.hint}\ndata: ${JSON.stringify(error.data)}\n`,
  )
})

test('a flag nobody declared and a missing command are usage errors too', async () => {
  for (const argv of [['--bogus'], ['agents', '--bogus'], ['--json=1'], []]) {
    const { code, err } = await turtle(...argv)
    const { out } = await turtle(...argv, '--json')

    assert.equal(code, 2, argv.join(' '))
    assert.match(err, /^USAGE: /)
    assert.equal(JSON.parse(out).error.code, 'USAGE')
  }
})

test('-q drops the text of a success and nothing else', async () => {
  assert.deepEqual(await turtle('agents', '-q'), { code: 0, out: '', err: '' })
  assert.deepEqual(await turtle('--version', '-q'), { code: 0, out: '', err: '' })
  assert.equal(JSON.parse((await turtle('agents', '-q', '--json')).out).ok, true)

  const failure = await turtle('bogus', '-q')
  assert.equal(failure.code, 2)
  assert.match(failure.err, /^USAGE: /)
})

test('every error code has the exit code of its category', () => {
  assert.deepEqual(EXIT_CODES, {
    ASSERTION_FAILED: 1,
    AI_ASSERTION_FAILED: 1,
    AMBIGUOUS_LOCATOR: 1,
    STEP_MISMATCH: 1,
    INTERRUPT_LOOP: 1,

    USAGE: 2,
    CONFIG_INVALID: 2,
    CASE_NOT_FOUND: 2,
    STALE_REF: 2,
    SESSION_NOT_FOUND: 2,
    JUDGE_BUDGET_EXCEEDED: 2,
    JUDGE_UNAVAILABLE: 2,
    NO_EXECUTOR: 2,

    DEVICE_NOT_READY: 4,
    TUNNEL_UNREACHABLE: 4,
    UNMATCHED_REQUEST: 4,
    APP_CRASHED: 4,

    SYNC_DRIFT: 5,
    SYNC_UNLOCKED: 5,
    LINT_FAILED: 5,
  })
})

test('a TurtleError carries its code, message, hint and data', () => {
  const error = new TurtleError('STALE_REF', 'e12 is gone', {
    hint: 'observe again',
    data: { ref: 'e12' },
  })

  assert.ok(error instanceof Error)
  assert.equal(error.name, 'TurtleError')
  assert.equal(error.code, 'STALE_REF')
  assert.equal(error.message, 'e12 is gone')
  assert.equal(error.hint, 'observe again')
  assert.deepEqual(error.data, { ref: 'e12' })
})

test('the tool table holds the session commands, each requiring only what it declares', () => {
  assert.deepEqual(
    TOOLS.map(({ name }) => name),
    ['observe', 'act', 'expect', 'screenshot'],
  )
  for (const { name, description, parameters } of TOOLS) {
    assert.notEqual(description, '', name)
    assert.ok(parameters.required.includes('sessionId'), name)
    for (const key of parameters.required) {
      assert.ok(Object.hasOwn(parameters.properties, key), `${name}: ${key}`)
    }
  }
})
