// turtle's check of mobilecli's agent on an iOS device, and of the simulator's state, on a fake of
// what runs mobilecli and simctl. What they write is as mobilecli 1.0.22 and Xcode 26 wrote it on
// an iPhone 16 simulator (ios-sim-spike).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ensureAgent, type RunSync, simulatorDown, simulatorState } from '../../src/engine/ios.ts'
import { TurtleError } from '../../src/errors.ts'

const UDID = '1A2B3C4D-0000-4000-8000-000000000001'
const BIN = '/p/node_modules/@mobilenext/mobilecli-darwin-arm64/mobilecli-darwin-arm64'

const OK = JSON.stringify({
  status: 'ok',
  data: { message: 'Agent version 0.0.36 is installed on device' },
})
// What mobilecli says of a booted simulator without the agent, and of one shut down alike
const MISSING = JSON.stringify({
  status: 'fail',
  data: { message: 'Agent is not installed on the device' },
})

/** simctl's list, with the simulator in the state, or without it */
const listed = (state?: string) =>
  JSON.stringify({
    devices: {
      'com.apple.CoreSimulator.SimRuntime.iOS-18-3': [
        { udid: '1A2B3C4D-0000-4000-8000-000000000009', state: 'Booted', name: 'iPhone SE' },
        ...(state === undefined ? [] : [{ udid: UDID, state, name: 'iPhone 16' }]),
      ],
    },
  })

/** A run that answers each command line from `answers`, in turn where a line has a list, and
 *  records the lines. The check reads what it wrote alone, not its exit code */
function fakeRun(answers: Record<string, string | string[]>) {
  const lines: string[] = []
  const run: RunSync = (file, args) => {
    const line = [file === BIN ? 'mobilecli' : file, ...args].join(' ')
    lines.push(line)
    const answer = answers[line]
    if (answer === undefined) throw new Error(`no answer for ${line}`)
    const stdout = Array.isArray(answer) ? (answer.shift() ?? '') : answer
    return { status: 0, stdout }
  }
  return { run, lines }
}

const STATUS = `mobilecli agent status --device ${UDID}`
const INSTALL = `mobilecli agent install --device ${UDID}`
const SIMCTL = 'xcrun simctl list devices --json'

test('an agent already on the device is all the check reads: one agent status, nothing said', () => {
  const { run, lines } = fakeRun({ [STATUS]: OK })
  const said: string[] = []

  ensureAgent({ id: UDID, type: 'simulator' }, { binary: BIN, run, say: (line) => said.push(line) })

  assert.deepEqual(lines, [STATUS])
  assert.deepEqual(said, [])
})

test("on a booted simulator without the agent, the check puts it there, saying first that it takes a minute or two, and goes on once agent status says ok: where Mobilewright's own threw at its exit code", () => {
  const { run, lines } = fakeRun({
    [STATUS]: [MISSING, OK],
    [SIMCTL]: listed('Booted'),
    [INSTALL]: 'Agent installed successfully\n',
  })
  const said: string[] = []

  ensureAgent({ id: UDID, type: 'simulator' }, { binary: BIN, run, say: (line) => said.push(line) })

  assert.deepEqual(lines, [STATUS, SIMCTL, INSTALL, STATUS])
  assert.equal(said.length, 1)
  assert.match(
    said[0]!,
    new RegExp(`putting mobilecli's agent on simulator ${UDID}, which takes a minute or two`),
  )
})

test('a simulator shut down is DEVICE_NOT_READY that says so, with simctl boot to run: not "the agent is not installed", which mobilecli says of it, and no install', () => {
  const { run, lines } = fakeRun({ [STATUS]: MISSING, [SIMCTL]: listed('Shutdown') })

  const error = (() => {
    try {
      ensureAgent({ id: UDID, type: 'simulator' }, { binary: BIN, run, say: () => {} })
    } catch (error) {
      return error
    }
    return assert.fail('it passed')
  })()

  assert.ok(error instanceof TurtleError)
  assert.equal(error.code, 'DEVICE_NOT_READY')
  assert.equal(error.message, `simulator ${UDID} is not booted: Shutdown`)
  assert.match(error.hint ?? '', new RegExp(`xcrun simctl boot ${UDID}`))
  assert.deepEqual(error.data, { error: 'Agent is not installed on the device', state: 'Shutdown' })
  assert.deepEqual(lines, [STATUS, SIMCTL])
})

test('a simulator this Mac does not have is DEVICE_NOT_READY that says so', () => {
  const { run } = fakeRun({
    [STATUS]: JSON.stringify({ status: 'error', error: `device not found: ${UDID}` }),
    [SIMCTL]: listed(),
  })

  assert.throws(
    () => ensureAgent({ id: UDID, type: 'simulator' }, { binary: BIN, run, say: () => {} }),
    (error: unknown) =>
      error instanceof TurtleError &&
      error.code === 'DEVICE_NOT_READY' &&
      error.message === `no simulator ${UDID} on this Mac` &&
      /xcrun simctl list devices/.test(error.hint ?? '') &&
      (error.data as { error: string }).error === `device not found: ${UDID}`,
  )
})

test('an agent that would not go on is DEVICE_NOT_READY with what mobilecli said, and the install to run by hand with --verbose', () => {
  const { run } = fakeRun({
    [STATUS]: [MISSING, MISSING],
    [SIMCTL]: listed('Booted'),
    [INSTALL]: 'building agent\nxcodebuild failed: exit status 65\n',
  })

  assert.throws(
    () => ensureAgent({ id: UDID, type: 'simulator' }, { binary: BIN, run, say: () => {} }),
    (error: unknown) =>
      error instanceof TurtleError &&
      error.code === 'DEVICE_NOT_READY' &&
      error.message === `mobilecli could not put its agent on simulator ${UDID}` &&
      error.hint ===
        `Put it there by hand, which shows what goes wrong: npx mobilecli agent install --device ${UDID} --verbose` &&
      (error.data as { install: string }).install ===
        'building agent\nxcodebuild failed: exit status 65',
  )
})

test('a real device without the agent is DEVICE_NOT_READY with the install to run: turtle puts it on simulators alone, and asks simctl nothing', () => {
  const id = '00008101-0000000000000001'
  const { run, lines } = fakeRun({ [`mobilecli agent status --device ${id}`]: MISSING })

  assert.throws(
    () => ensureAgent({ id, type: 'real' }, { binary: BIN, run, say: () => {} }),
    (error: unknown) =>
      error instanceof TurtleError &&
      error.code === 'DEVICE_NOT_READY' &&
      error.message === `mobilecli's agent is not on device ${id}` &&
      (error.hint ?? '').startsWith(`Put it there: npx mobilecli agent install --device ${id}.`),
  )
  assert.equal(lines.length, 1)
})

test("simulatorState() is the simulator's state as simctl lists it; simulatorDown() is nothing for one booted, and says what to do once it is for one that is not", () => {
  const booted = fakeRun({ [SIMCTL]: listed('Booted') }).run
  const off = fakeRun({ [SIMCTL]: listed('Shutdown') }).run

  assert.equal(simulatorState(UDID, booted), 'Booted')
  assert.equal(simulatorState(UDID, fakeRun({ [SIMCTL]: listed() }).run), undefined)
  assert.equal(simulatorDown(UDID, booted), undefined)
  assert.match(simulatorDown(UDID, off)?.hint ?? '', /, then try again$/)
  assert.match(
    simulatorDown(UDID, off, {}, 'open the session again')?.hint ?? '',
    /, then open the session again$/,
  )
})
