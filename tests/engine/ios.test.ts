// turtle's check of mobilecli's agent on an iOS device, and of the simulator's state, on a fake of
// what runs mobilecli and simctl. What they write is as mobilecli 1.0.22 and 1.0.27, which write it
// alike, and Xcode 26 wrote it on an iPhone 16 simulator (ios-sim-spike, mobilewright-upgrade).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ExecFailed } from '../../src/engine/ios-app.ts'
import {
  agentOn,
  ensureAgent,
  phoneAgent,
  type RunSync,
  simulatorDown,
  simulatorState,
} from '../../src/engine/ios.ts'
import { TurtleError } from '../../src/errors.ts'
import { AGENT, agentIn, OTHER as ORIGINAL, UDID } from '../support/fake-simulator.ts'

/** UDID is a clone of ORIGINAL, and this one a clone of UDID */
const CLONE = '1A2B3C4D-0000-4000-8000-000000000003'
const BIN = '/p/node_modules/@mobilenext/mobilecli-darwin-arm64/mobilecli-darwin-arm64'

/** mobilecli's version, which is its agent's too */
const VERSION = '1.0.27'

/** What agent status says of an agent of the version on the device */
const installed = (version: string) =>
  JSON.stringify({
    status: 'ok',
    data: {
      message: `Agent version ${version} is installed on device`,
      agent: { version, bundleId: AGENT },
    },
  })
const OK = installed(VERSION)
// What mobilecli 1.0.22 put there
const OLD = installed('0.0.36')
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
 *  records the lines. The check reads what it wrote alone, not its exit code. No agent runs on
 *  this Mac but where `answers` has pgrep's */
function fakeRun(given: Record<string, string | string[]>) {
  const answers: typeof given = { [PGREP]: '', ...given }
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
const CONTAINER = `xcrun simctl get_app_container ${UDID} ${AGENT}`
const PGREP = 'pgrep -f devicekit-iosUITests-Runner'

/** A running agent as ps -E writes it, on one line: its command, in the directory of the simulator
 *  it is registered on, and its environment, with the simulator it runs on */
const running = (on: string, registered = on) =>
  `${agentIn(registered)}/devicekit-iosUITests-Runner SIMULATOR_DEVICE_NAME=An iPhone ` +
  `SIMULATOR_UDID=${on} DEVICEKIT_LISTEN_PORT=13102 HOME=/Users/someone/Library/Developer/CoreSimulator/Devices/${registered}/data ` +
  `SIMULATOR_SHARED_RESOURCES_DIRECTORY=/Users/someone/Library/Developer/CoreSimulator/Devices/${on}/data\n`

/** What ensureAgent() throws */
function refused(run: RunSync, say: (line: string) => void = () => {}): TurtleError {
  try {
    ensureAgent({ id: UDID, type: 'simulator' }, { binary: BIN, version: VERSION, run, say })
  } catch (error) {
    assert.ok(error instanceof TurtleError, String(error))
    return error
  }
  return assert.fail('it passed')
}

test("an agent already on the simulator, its own, is all the check reads: one agent status and the agent's path, nothing said", () => {
  const { run, lines } = fakeRun({ [STATUS]: OK, [CONTAINER]: agentIn(UDID) })
  const said: string[] = []

  ensureAgent(
    { id: UDID, type: 'simulator' },
    { binary: BIN, version: VERSION, run, say: (line) => said.push(line) },
  )

  assert.deepEqual(lines, [STATUS, CONTAINER, PGREP])
  assert.deepEqual(said, [])
})

test("on a simulator cloned from another, whose agent is registered in that one's directory, the check puts the agent on it again, saying so first, and goes on once it is in its own (ios-sim-agent-port)", () => {
  const { run, lines } = fakeRun({
    [STATUS]: OK,
    [CONTAINER]: [agentIn(ORIGINAL), agentIn(UDID)],
    [`${INSTALL} --force`]: 'Agent installed successfully\n',
  })
  const said: string[] = []

  ensureAgent(
    { id: UDID, type: 'simulator' },
    { binary: BIN, version: VERSION, run, say: (line) => said.push(line) },
  )

  assert.deepEqual(lines, [STATUS, CONTAINER, `${INSTALL} --force`, CONTAINER, PGREP])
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

    ensureAgent(
      { id: UDID, type: 'simulator' },
      { binary: BIN, version: VERSION, run, say: assert.fail },
    )

    assert.deepEqual(lines, [...Object.keys(answers), PGREP])
  }
})

test("an agent of another simulator that runs from this one's directory, a clone's of it, is DEVICE_NOT_READY that names both and, in its message too, the one a run's report shows, the command that ends it: mobilecli would take it for this one's (ios-sim-agent-port)", () => {
  const { run } = fakeRun({
    [STATUS]: OK,
    [CONTAINER]: agentIn(UDID),
    [PGREP]: '501\n502\n',
    'ps -o command= -E -ww -p 501,502': running(UDID) + running(CLONE, UDID),
  })

  const error = refused(run)

  assert.equal(error.code, 'DEVICE_NOT_READY')
  assert.equal(
    error.message,
    `mobilecli's agent on simulator ${CLONE}, a clone, runs from simulator ${UDID}'s directory: what is sent to ${UDID} can reach ${CLONE}, till the agent is put on it again, npx mobilecli agent install --device ${CLONE} --force`,
  )
  assert.equal(
    error.hint,
    `Put the agent on ${CLONE} again, npx mobilecli agent install --device ${CLONE} --force, or shut it down, xcrun simctl shutdown ${CLONE}; then try again`,
  )
  assert.deepEqual(error.data, { device: UDID, others: [CLONE] })
})

test("a clone's agent that runs from this simulator's directory is DEVICE_NOT_READY before anything is put on it or said of that, its own agent another mobilecli's or gone: an install takes the old one out of the directory the clone's runs from (mobilewright-upgrade)", () => {
  const ps = 'ps -o command= -E -ww -p 502'
  for (const [status, before] of [
    [OLD, [STATUS]],
    [MISSING, [STATUS, SIMCTL]],
  ] as const) {
    const { run, lines } = fakeRun({
      [STATUS]: [status, OK],
      [SIMCTL]: listed('Booted'),
      [INSTALL]: 'Agent installed successfully\n',
      [CONTAINER]: agentIn(UDID),
      [PGREP]: '502\n',
      [ps]: running(CLONE, UDID),
    })
    const said: string[] = []

    const error = refused(run, (line) => said.push(line))

    assert.equal(error.code, 'DEVICE_NOT_READY')
    assert.deepEqual(error.data, { device: UDID, others: [CLONE] })
    assert.deepEqual(lines, [...before, PGREP, ps])
    assert.deepEqual(said, [])
  }
})

test("no other agent in this simulator's directory stops nothing: its own, another's in that one's directory, a process that names no simulator, and processes that cannot be read, as in a sandbox (ios-sim-agent-port)", () => {
  const ps = 'ps -o command= -E -ww -p 501'
  const answers = { [STATUS]: OK, [CONTAINER]: agentIn(UDID), [PGREP]: '501\n' }
  const nameless = `${agentIn(UDID)}/devicekit-iosUITests-Runner\n`
  for (const said of [running(UDID), running(CLONE), nameless, '']) {
    const { run, lines } = fakeRun({ ...answers, [ps]: said })

    ensureAgent(
      { id: UDID, type: 'simulator' },
      { binary: BIN, version: VERSION, run, say: assert.fail },
    )

    assert.equal(lines.at(-1), ps)
  }

  const { run } = fakeRun(answers)
  const sandboxed: RunSync = (file, args) => {
    if (file === 'ps') throw Object.assign(new Error('spawnSync ps EPERM'), { code: 'EPERM' })
    return run(file, args)
  }
  ensureAgent(
    { id: UDID, type: 'simulator' },
    { binary: BIN, version: VERSION, run: sandboxed, say: assert.fail },
  )
})

test('a real device with the agent is one agent status: simctl, which knows simulators alone, is not asked, nor what runs on this Mac (ios-sim-agent-port)', () => {
  const id = '00008101-0000000000000001'
  const { run, lines } = fakeRun({ [`mobilecli agent status --device ${id}`]: OK })

  ensureAgent({ id, type: 'real' }, { binary: BIN, version: VERSION, run, say: assert.fail })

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

  ensureAgent(
    { id: UDID, type: 'simulator' },
    { binary: BIN, version: VERSION, run, say: (line) => said.push(line) },
  )

  assert.deepEqual(lines, [STATUS, SIMCTL, PGREP, INSTALL, STATUS, CONTAINER, PGREP])
  assert.equal(said.length, 1)
  assert.match(
    said[0]!,
    new RegExp(`putting mobilecli's agent on simulator ${UDID}, which takes a minute or two`),
  )
})

test("on a simulator with the agent of another mobilecli, the check puts its own mobilecli's there, saying so first, once, and goes on as with one just put there: agent status says ok of any version, and what this mobilecli sends, that one may not know, a double tap say (mobilewright-upgrade)", () => {
  const { run, lines } = fakeRun({
    [STATUS]: [OLD, OK],
    [INSTALL]: 'Agent installed successfully\n',
    [CONTAINER]: agentIn(UDID),
  })
  const said: string[] = []

  ensureAgent(
    { id: UDID, type: 'simulator' },
    { binary: BIN, version: VERSION, run, say: (line) => said.push(line) },
  )

  // Not --force, which a clone's takes: without, mobilecli takes the old one off first. On a clone
  // as well, the agent is then in its own directory, and is not put there a second time
  assert.deepEqual(lines, [STATUS, PGREP, INSTALL, STATUS, CONTAINER, PGREP])
  assert.deepEqual(said, [
    `turtle: mobilecli's agent on simulator ${UDID} is version 0.0.36, and this mobilecli's is ${VERSION}: ` +
      'putting that one there, which takes a minute or two; once there, it stays',
  ])
})

test("the agent of this mobilecli's version that would not go on in place of another's is DEVICE_NOT_READY with the install to run by hand: the old one still there, or none (mobilewright-upgrade)", () => {
  for (const [after, said] of [
    [OLD, 'Agent version 0.0.36 is installed on device'],
    [MISSING, 'Agent is not installed on the device'],
  ] as const) {
    const { run } = fakeRun({
      [STATUS]: [OLD, after],
      [INSTALL]: 'failed to download agent: no such host\n',
    })

    const error = refused(run)

    assert.equal(error.code, 'DEVICE_NOT_READY')
    assert.equal(error.message, `mobilecli could not put its agent on simulator ${UDID}`)
    assert.equal(
      error.hint,
      `Put it there by hand, which shows what goes wrong: npx mobilecli agent install --device ${UDID} --verbose`,
    )
    assert.deepEqual(error.data, { error: said, install: 'failed to download agent: no such host' })
  }
})

test("a real device's agent of another version is DEVICE_NOT_READY with turtle device prepare to run, which builds one signed for the device: turtle puts none there by itself, and an old one may answer a call and not do it (ios-real-device)", () => {
  const id = '00008101-0000000000000001'
  const { run, lines } = fakeRun({ [`mobilecli agent status --device ${id}`]: OLD })

  assert.throws(
    () =>
      ensureAgent({ id, type: 'real' }, { binary: BIN, version: VERSION, run, say: assert.fail }),
    (error: unknown) =>
      error instanceof TurtleError &&
      error.code === 'DEVICE_NOT_READY' &&
      new RegExp(
        `^mobilecli's agent on device ${id} is version \\S+, and this mobilecli's is ${VERSION}$`,
      ).test(error.message) &&
      (error.hint ?? '').startsWith('npx turtle device prepare --project '),
  )
  assert.equal(lines.length, 1)
})

test('a simulator shut down is DEVICE_NOT_READY that says so, with simctl boot to run: not "the agent is not installed", which mobilecli says of it, and no install', () => {
  const { run, lines } = fakeRun({ [STATUS]: MISSING, [SIMCTL]: listed('Shutdown') })

  const error = (() => {
    try {
      ensureAgent(
        { id: UDID, type: 'simulator' },
        { binary: BIN, version: VERSION, run, say: () => {} },
      )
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
    () =>
      ensureAgent(
        { id: UDID, type: 'simulator' },
        { binary: BIN, version: VERSION, run, say: () => {} },
      ),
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
    () =>
      ensureAgent(
        { id: UDID, type: 'simulator' },
        { binary: BIN, version: VERSION, run, say: () => {} },
      ),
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

test('a real device without the agent is DEVICE_NOT_READY with turtle device prepare to run: a run and a session put it on simulators alone, and ask simctl nothing', () => {
  const id = '00008101-0000000000000001'
  const { run, lines } = fakeRun({ [`mobilecli agent status --device ${id}`]: MISSING })

  assert.throws(
    () => ensureAgent({ id, type: 'real' }, { binary: BIN, version: VERSION, run, say: () => {} }),
    (error: unknown) =>
      error instanceof TurtleError &&
      error.code === 'DEVICE_NOT_READY' &&
      error.message === `mobilecli's agent is not on device ${id}` &&
      (error.hint ?? '').startsWith(
        `npx turtle device prepare --project <its project> --device ${id} `,
      ),
  )
  assert.equal(lines.length, 1)
})

test('phoneAgent() says that the agent is not there where mobilecli says so; of any other failure it gives its words, as signing the agent anew helps none of them (S8 of the review)', async () => {
  const id = '00008101-0000000000000001'
  const of = async (message: string) => {
    const stdout = JSON.stringify({ status: 'fail', data: { message } })
    const exec = async () => {
      throw new ExecFailed('mobilecli', 1, stdout, stdout)
    }
    return phoneAgent(id, await agentOn(exec, BIN, id), VERSION)!
  }

  const missing = await of('Agent is not installed on the device')
  assert.equal(missing.message, `mobilecli's agent is not on device ${id}`)
  assert.match(missing.hint ?? '', /^npx turtle device prepare /)
  const other = await of('failed to get device: usbmuxd: connection refused')
  assert.equal(
    other.message,
    `mobilecli could not say whether its agent is on device ${id}: failed to get device: usbmuxd: connection refused`,
  )
  assert.match(other.hint ?? '', /on its cable and unlocked/)
  assert.doesNotMatch(other.hint ?? '', /device prepare/)
})

test("phoneAgent() of mobilecli that says its agent did not get ready says that, in mobilecli's words, with the passcode iOS may ask for before XCTest drives the iPhone, and not that it could not say whether the agent is there (ios-real-device)", async () => {
  const id = '00008101-0000000000000001'
  const said = `failed to start agent on device ${id}: failed to wait for agent: timed out waiting for DeviceKit agent to be ready`
  const stdout = JSON.stringify({ status: 'error', error: said })
  const exec = async () => {
    throw new ExecFailed('mobilecli', 1, stdout, stdout)
  }

  const found = phoneAgent(id, await agentOn(exec, BIN, id), VERSION)!

  assert.equal(found.code, 'DEVICE_NOT_READY')
  assert.equal(found.message, `mobilecli's agent on device ${id} did not get ready: ${said}`)
  assert.match(found.hint ?? '', /passcode/)
  assert.match(found.hint ?? '', /Turtle Runner/)
  assert.deepEqual(found.data, { error: said })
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
