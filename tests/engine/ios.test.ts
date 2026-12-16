// turtle's check of mobilecli's agent on an iOS device, and of the simulator's state, on a fake of
// what runs mobilecli and simctl. What they write is as mobilecli 1.0.22 and Xcode 26 wrote it on
// an iPhone 16 simulator (ios-sim-spike).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ensureAgent, type RunSync, simulatorDown, simulatorState } from '../../src/engine/ios.ts'
import { TurtleError } from '../../src/errors.ts'

const UDID = '1A2B3C4D-0000-4000-8000-000000000001'
/** The simulator UDID is a clone of */
const ORIGINAL = '1A2B3C4D-0000-4000-8000-000000000002'
const BIN = '/p/node_modules/@mobilenext/mobilecli-darwin-arm64/mobilecli-darwin-arm64'

const RUNNER = 'com.mobilenext.devicekit-iosUITests.xctrunner'
const OK = JSON.stringify({
  status: 'ok',
  data: {
    message: 'Agent version 0.0.36 is installed on device',
    agent: { version: '0.0.36', bundleId: RUNNER },
  },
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
const CONTAINER = `xcrun simctl get_app_container ${UDID} ${RUNNER}`

/** The agent's path as simctl gives it, in a simulator's directory on this Mac */
const agentIn = (udid: string) =>
  `/Users/someone/Library/Developer/CoreSimulator/Devices/${udid}/data/Containers/Bundle/Application/2C3D4E5F-0000-4000-8000-000000000001/devicekit-iosUITests-Runner.app\n`

/** What ensureAgent() throws */
function refused(run: RunSync, say: (line: string) => void = () => {}): TurtleError {
  try {
    ensureAgent({ id: UDID, type: 'simulator' }, { binary: BIN, run, say })
  } catch (error) {
    assert.ok(error instanceof TurtleError, String(error))
    return error
  }
  return assert.fail('it passed')
}

test("an agent already on the simulator, its own, is all the check reads: one agent status and the agent's path, nothing said", () => {
  const { run, lines } = fakeRun({ [STATUS]: OK, [CONTAINER]: agentIn(UDID) })
  const said: string[] = []

  ensureAgent({ id: UDID, type: 'simulator' }, { binary: BIN, run, say: (line) => said.push(line) })

  assert.deepEqual(lines, [STATUS, CONTAINER])
  assert.deepEqual(said, [])
})

test("on a simulator cloned from another, whose agent is registered in that one's directory, the check puts the agent on it again, saying so first, and goes on once it is in its own (ios-sim-agent-port)", () => {
  const { run, lines } = fakeRun({
    [STATUS]: OK,
    [CONTAINER]: [agentIn(ORIGINAL), agentIn(UDID)],
    [`${INSTALL} --force`]: 'Agent installed successfully\n',
  })
  const said: string[] = []

  ensureAgent({ id: UDID, type: 'simulator' }, { binary: BIN, run, say: (line) => said.push(line) })

  assert.deepEqual(lines, [STATUS, CONTAINER, `${INSTALL} --force`, CONTAINER])
  assert.deepEqual(said, [
    `turtle: simulator ${UDID} is a clone, with mobilecli's agent registered in simulator ${ORIGINAL}'s directory: ` +
      'putting the agent on it again, which takes a minute or two; once there, it stays',
  ])
})

test("a clone's agent that is still not its own once put on it again is DEVICE_NOT_READY with the other simulator and the install to run by hand, --force --verbose: registered where it was, or gone (ios-sim-agent-port)", () => {
  for (const after of [agentIn(ORIGINAL), '']) {
    const { run } = fakeRun({
      [STATUS]: OK,
      [CONTAINER]: [agentIn(ORIGINAL), after],
      [`${INSTALL} --force`]: 'installing agent\nsimctl install failed: exit status 1\n',
    })

    const error = refused(run)

    assert.equal(error.code, 'DEVICE_NOT_READY')
    assert.equal(
      error.message,
      `mobilecli could not put its agent on simulator ${UDID} again, which is a clone with the agent registered in simulator ${ORIGINAL}'s directory`,
    )
    assert.equal(
      error.hint,
      `Put it there by hand, which shows what goes wrong: npx mobilecli agent install --device ${UDID} --force --verbose`,
    )
    assert.deepEqual(error.data, {
      registeredIn: ORIGINAL,
      install: 'installing agent\nsimctl install failed: exit status 1',
    })
  }
})

test('where the agent is registered cannot be read, the check goes on as before: agent status names no bundle id, or simctl gives no path (ios-sim-agent-port)', () => {
  const unread: Record<string, string>[] = [
    { [STATUS]: JSON.stringify({ status: 'ok', data: {} }) },
    { [STATUS]: OK, [CONTAINER]: '' },
  ]
  for (const answers of unread) {
    const { run, lines } = fakeRun(answers)

    ensureAgent({ id: UDID, type: 'simulator' }, { binary: BIN, run, say: assert.fail })

    assert.deepEqual(lines, Object.keys(answers))
  }
})

test('a real device with the agent is one agent status: simctl, which knows simulators alone, is not asked (ios-sim-agent-port)', () => {
  const id = '00008101-0000000000000001'
  const { run, lines } = fakeRun({ [`mobilecli agent status --device ${id}`]: OK })

  ensureAgent({ id, type: 'real' }, { binary: BIN, run, say: assert.fail })

  assert.equal(lines.length, 1)
})

test("on a booted simulator without the agent, the check puts it there, saying first that it takes a minute or two, and goes on once agent status says ok: where Mobilewright's own threw at its exit code", () => {
  const { run, lines } = fakeRun({
    [STATUS]: [MISSING, OK],
    [SIMCTL]: listed('Booted'),
    [INSTALL]: 'Agent installed successfully\n',
    [CONTAINER]: agentIn(UDID),
  })
  const said: string[] = []

  ensureAgent({ id: UDID, type: 'simulator' }, { binary: BIN, run, say: (line) => said.push(line) })

  assert.deepEqual(lines, [STATUS, SIMCTL, INSTALL, STATUS, CONTAINER])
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
