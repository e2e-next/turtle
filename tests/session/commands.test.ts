// The session commands through main(), in process, as an agent calls them. Each call connects
// anew, as each CLI call is a process of its own: to a fake driver that shows what the phone shows
// now. The project directory is a temporary one, with turtle.config.ts as defineConfig returns it;
// adb and the mobilecli server are fakes too.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Writable } from 'node:stream'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import type { DeviceInfo } from '@mobilewright/protocol'
import { main } from '../../src/cli.ts'
import type { Driver } from '../../src/engine/mobilewright.ts'
import type { ViewNode } from '../../src/engine/types.ts'
import type { Launch } from '../../src/run.ts'
import type { Session } from '../../src/session/state.ts'
import type { Line } from '../../src/session/transcript.ts'
import { avdName, devices, fakeAdb, tarBytes } from '../support/fake-adb.ts'
import { FakeDriver, node, screenOf } from '../support/fake-driver.ts'

const PKG = 'com.example.app'

const VIEWS: ViewNode[] = JSON.parse(
  readFileSync(new URL('../fixtures/trees/views.json', import.meta.url), 'utf8'),
)
// The refs an observe of VIEWS gives (tests/engine/tree.test.ts)
const TITLE = 'e4' // getByTestId('heading_text'), "Tab two"
const MESSAGE = 'e9' // getByTestId('message').nth(0): there are two
const CHATS = 'e26' // getByTestId('tab_three'), at (720,2200) 360 by 128

/** VIEWS under a dialog the registry knows: rate-us, which a tap on "Not now" gets rid of */
const RATE_US = [
  ...VIEWS,
  node({ text: 'Not now', bounds: { x: 600, y: 1500, width: 300, height: 100 } }),
]

const PIXEL: DeviceInfo = {
  id: 'Pixel_8_API_35',
  name: 'Pixel 8 API 35',
  platform: 'android',
  type: 'emulator',
  state: 'online',
}
const OTHERS: DeviceInfo[] = [
  { id: '00008101-000A', name: 'Code', platform: 'ios', type: 'real', state: 'online' },
  { ...PIXEL, id: 'Pixel_7_API_34', name: 'Pixel 7 API 34' },
]

/** A project directory: turtle.config.ts with one Android project of a Pixel 8 emulator, and the
 *  interrupt registry of tests/fixtures */
function project(): string {
  const cwd = mkdtempSync(join(tmpdir(), 'turtle-session-'))
  const turtle = {
    cases: join(cwd, 'cases'),
    runs: join(cwd, 'runs'),
    snapshots: join(cwd, '.turtle', 'snapshots'),
    interrupts: fileURLToPath(new URL('../fixtures/interrupts.ts', import.meta.url)),
    net: false,
    projects: { 'android-emu': { launchActivity: '.Login' } },
  }
  const use = `{ platform: 'android', deviceType: 'emulator', deviceName: /Pixel 8/, bundleId: '${PKG}', autoAppLaunch: false }`
  writeFileSync(join(cwd, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(
    join(cwd, 'turtle.config.ts'),
    `export default { metadata: { turtle: ${JSON.stringify(turtle)} }, projects: [{ name: 'android-emu', use: ${use} }] }\n`,
  )
  return cwd
}

/** The phone and what a call reaches it with: each call gets a driver of its own, on the screen as
 *  the last call left it; a tap shows `afterTap`, when there is one */
function phone(screen: ViewNode[] = VIEWS) {
  const state = {
    screen,
    afterTap: undefined as ViewNode[] | undefined,
    listed: [...OTHERS, PIXEL],
    /** Every call's driver, in order */
    drivers: [] as FakeDriver[],
    server: { ensured: [] as string[], stops: 0 },
  }
  const adb = fakeAdb({
    devices: devices('emulator-5554 device'),
    '-s emulator-5554 emu avd name': avdName('Pixel_8_API_35'),
  })
  const deps = {
    adb: adb.adb,
    driver: (): Driver => {
      const driver = new FakeDriver(state.screen)
      driver.devices = state.listed
      driver.onTap = () => {
        if (state.afterTap === undefined) return
        state.screen = state.afterTap
        driver.show(state.screen)
      }
      state.drivers.push(driver)
      return driver as unknown as Driver
    },
    server: {
      ensure: async (dir: string) => {
        state.server.ensured.push(dir)
      },
      stop: async () => {
        state.server.stops += 1
        return true
      },
    },
  }
  return { state, adb, deps }
}

type Phone = ReturnType<typeof phone>

/** main() in process: its exit code, and what it wrote as text */
async function turtle(cwd: string, { deps }: Phone, ...argv: string[]) {
  let out = ''
  let err = ''
  const collect = (keep: (text: string) => void): Writable =>
    new Writable({
      write(chunk, _encoding, callback) {
        keep(String(chunk))
        callback()
      },
    })
  const io = { stdout: collect((text) => (out += text)), stderr: collect((text) => (err += text)) }
  const launch: Launch = () => 0
  const code = await main(argv, io, { cwd, launch, ...deps })
  return { code, out, err }
}

/** The same, with --json: the exit code and the envelope */
async function json(cwd: string, phone: Phone, ...argv: string[]) {
  const { code, out } = await turtle(cwd, phone, ...argv, '--json')
  return { code, ...JSON.parse(out) }
}

/** A project with a session open on its phone */
async function opened(screen: ViewNode[] = VIEWS) {
  const cwd = project()
  const on = phone(screen)
  const { data } = await json(cwd, on, 'session', 'open')
  return { cwd, on, id: data.sessionId as string }
}

const sessionFile = (cwd: string, id: string): Session =>
  JSON.parse(readFileSync(join(cwd, '.turtle', 'sessions', id, 'session.json'), 'utf8'))

function transcript(cwd: string, id: string): Line[] {
  const file = join(cwd, '.turtle', 'sessions', id, 'transcript.jsonl')
  return readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((text) => JSON.parse(text))
}

/** A transcript line without its time */
const timeless = ({ ts, ms, ...line }: Line) => {
  assert.match(ts, /^\d{4}-\d\d-\d\dT/)
  assert.equal(typeof ms, 'number')
  return line
}

test("session open: the project's device, a mobilecli server, the App launched with its activity, and the session's files", async () => {
  const cwd = project()
  const on = phone()

  const { code, ok, data } = await json(cwd, on, 'session', 'open')

  assert.deepEqual([code, ok], [0, true])
  const id = data.sessionId
  const device = {
    id: 'Pixel_8_API_35',
    platform: 'android',
    type: 'emulator',
    serial: 'emulator-5554',
  }
  assert.deepEqual(data, { sessionId: id, project: 'android-emu', device })
  assert.deepEqual(on.state.server.ensured, [join(cwd, '.turtle')])
  const connected = on.state.drivers.at(-1)
  assert.equal(connected?.connected?.deviceId, 'Pixel_8_API_35')
  assert.deepEqual(connected?.calls, [
    ['terminateApp', PKG],
    ['launchApp', PKG, { activity: '.Login' }],
    ['disconnect'],
  ])
  const { startedAt, ...session } = sessionFile(cwd, id)
  assert.deepEqual(session, {
    id,
    project: 'android-emu',
    device,
    app: { bundleId: PKG, launchActivity: '.Login', snapshots: join(cwd, '.turtle', 'snapshots') },
    interrupts: fileURLToPath(new URL('../fixtures/interrupts.ts', import.meta.url)),
    hash: null,
    closedAt: null,
  })
  assert.equal(transcript(cwd, id)[0]?.ts, startedAt)
  assert.deepEqual(transcript(cwd, id).map(timeless), [
    {
      session: id,
      op: 'open',
      args: {},
      ok: true,
      code: null,
      treeHash: null,
      interrupts: [],
    },
  ])

  const text = await turtle(project(), phone(), 'session', 'open')
  assert.match(text.out, /^session [0-9a-f]{6}: android-emu on Pixel_8_API_35 \(emulator-5554\)\n$/)
})

test('session open --attach leaves the App be; --snapshot puts the snapshot back first; the two together are USAGE', async () => {
  const cwd = project()
  const on = phone()

  const attached = await json(cwd, on, 'session', 'open', '--attach')

  assert.equal(attached.code, 0)
  assert.deepEqual(on.state.drivers.at(-1)?.calls, [['disconnect']])
  assert.deepEqual(transcript(cwd, attached.data.sessionId)[0]?.args, { attach: true })

  const tar = join(cwd, '.turtle', 'snapshots', 'logged-in.tar')
  mkdirSync(join(cwd, '.turtle', 'snapshots'), { recursive: true })
  writeFileSync(tar, tarBytes())
  const restored = await json(cwd, on, 'session', 'open', '--snapshot', 'logged-in')

  assert.equal(restored.code, 0)
  assert.ok(
    on.adb.calls.includes(`-s emulator-5554 push ${tar} /data/local/tmp/turtle-snapshot.tar`),
    on.adb.calls.join('\n'),
  )
  assert.deepEqual(on.state.drivers.at(-1)?.calls, [
    ['terminateApp', PKG],
    ['launchApp', PKG, { activity: '.Login' }],
    ['disconnect'],
  ])

  const both = await json(project(), phone(), 'session', 'open', '--attach', '--snapshot', 'x')
  assert.deepEqual([both.code, both.error.code], [2, 'USAGE'])
})

test("session open with no device of the project's online is DEVICE_NOT_READY, and opens nothing", async () => {
  const cwd = project()
  const on = phone()
  on.state.listed = [...OTHERS, { ...PIXEL, state: 'offline' }]

  const { code, error } = await json(cwd, on, 'session', 'open')

  assert.deepEqual([code, error.code], [4, 'DEVICE_NOT_READY'])
  assert.deepEqual(on.state.server.ensured, [])
  assert.equal(existsSync(join(cwd, '.turtle', 'sessions')), false)
})

test('observe: the outline with its refs and its hash, and refs.json; the same screen again is unchanged, without the outline, unless --full', async () => {
  const { cwd, on, id } = await opened()

  const first = await json(cwd, on, 'observe')

  assert.equal(first.code, 0)
  const { hash, outline, refs } = first.data
  assert.match(hash, /^[0-9a-f]{12}$/)
  assert.deepEqual(first.data, {
    hash,
    unchanged: false,
    interrupted: [],
    outline,
    refs,
    screenshot: null,
  })
  assert.match(outline, /^ *e4 textview "Tab two" id=heading_text \(42,97,338,79\)$/m)
  assert.equal(refs[TITLE].code, "getByTestId('heading_text')")
  assert.deepEqual(
    JSON.parse(readFileSync(join(cwd, '.turtle', 'sessions', id, 'refs.json'), 'utf8')),
    refs,
  )
  assert.equal(sessionFile(cwd, id).hash, hash)

  const again = await json(cwd, on, 'observe')
  assert.deepEqual(again.data, { hash, unchanged: true, interrupted: [], screenshot: null })
  const full = await json(cwd, on, 'observe', '--full')
  assert.deepEqual([full.data.unchanged, full.data.outline], [false, outline])

  const text = await turtle(cwd, on, 'observe', '--full')
  assert.equal(text.out, `${outline}\nhash: ${hash}\n`)
  assert.equal(
    (await turtle(cwd, on, 'observe')).out,
    `unchanged: the screen is as the last observe saw it\nhash: ${hash}\n`,
  )
  const lines = transcript(cwd, id)
  assert.deepEqual(
    lines.map(({ op, treeHash, interrupts }) => [op, treeHash, interrupts]),
    [['open', null, []], ...Array(5).fill(['observe', hash, []])],
  )
  assert.deepEqual(lines[2]?.args, {})
  assert.deepEqual(lines[3]?.args, { full: true })
})

test('observe handles the interrupts it finds, says which, and outlines the screen behind them', async () => {
  const { cwd, on, id } = await opened(RATE_US)
  on.state.afterTap = VIEWS

  const { data } = await json(cwd, on, 'observe')

  assert.deepEqual(data.interrupted, ['rate-us'])
  assert.doesNotMatch(data.outline, /Not now/)
  assert.equal(data.refs[CHATS].code, "getByTestId('tab_three')")
  assert.deepEqual(transcript(cwd, id).at(-1)?.interrupts, ['rate-us'])
  // Handled, the dialog does not come back on the next call
  assert.deepEqual((await json(cwd, on, 'observe')).data.interrupted, [])

  on.state.screen = RATE_US
  const text = await turtle(cwd, on, 'observe', '--full')
  assert.match(text.out, /\ninterrupted: rate-us\nhash: [0-9a-f]{12}\n$/)
})

test('observe --scope outlines what a ref holds; --screenshot saves the screen as well', async () => {
  const { cwd, on } = await opened()
  await json(cwd, on, 'observe')

  const shot = join(cwd, 'shots', 'screen.png')
  const { data } = await json(
    cwd,
    on,
    'observe',
    '--scope',
    'e3',
    '--screenshot',
    'shots/screen.png',
  )

  assert.equal(
    data.outline,
    [
      'e1 relativelayout id=top_bar (0,74,1080,126)',
      '  e2 textview "Tab two" id=heading_text (42,97,338,79)',
      '  e3 imageview label="Learn more" id=title_help clickable (380,74,126,126)',
    ].join('\n'),
  )
  assert.equal(data.screenshot, shot)
  assert.deepEqual(readFileSync(shot), Buffer.from('png'))
})

test("act tap: the ref's locator, rebuilt, taps through the façade, and the call echoes its line of code", async () => {
  const { cwd, on, id } = await opened()
  const { hash } = (await json(cwd, on, 'observe')).data

  const { code, data } = await json(cwd, on, 'act', 'tap', CHATS)

  assert.equal(code, 0)
  assert.deepEqual(data, {
    code: "await screen.getByTestId('tab_three').tap()",
    ambiguous: false,
    interrupted: [],
  })
  // At the center of the tab
  assert.deepEqual(on.state.drivers.at(-1)?.calls, [['tap', 900, 2264], ['disconnect']])
  assert.deepEqual(timeless(transcript(cwd, id).at(-1)!), {
    session: id,
    op: 'act',
    args: { action: 'tap', ref: CHATS },
    ok: true,
    code: null,
    treeHash: hash,
    interrupts: [],
  })
  assert.equal(
    (await turtle(cwd, on, 'act', 'tap', CHATS)).out,
    "await screen.getByTestId('tab_three').tap()\n",
  )
})

test('act echoes each action as the case writes it', async () => {
  const { cwd, on } = await opened()
  await json(cwd, on, 'observe')
  const echo = async (...argv: string[]) => (await json(cwd, on, 'act', ...argv)).data.code

  assert.equal(
    await echo('fill', 'e14', "it's me"),
    "await screen.getByTestId('button_a').fill('it\\'s me')",
  )
  assert.equal(await echo('swipe', 'up'), "await screen.swipe('up')")
  assert.equal(
    await echo('swipe', 'e6', 'left'),
    "await screen.getByTestId('item_list').swipe('left')",
  )
  assert.equal(await echo('press', 'HOME'), "await screen.pressButton('HOME')")
  assert.equal(await echo('back'), "await screen.pressButton('BACK')")
  assert.equal(await echo('launch'), 'await app.launch()')
  assert.equal(await echo('deeplink', 'example://list'), "await app.deeplink('example://list')")
  assert.deepEqual(
    on.state.drivers.slice(-7).map(({ calls }) => calls.at(-2)),
    [
      ['fill', "it's me"],
      ['swipe', 'up', undefined],
      ['swipe', 'left', { startX: 540, startY: 500 }],
      ['pressButton', 'HOME'],
      ['pressButton', 'BACK'],
      ['launchApp', PKG, { activity: '.Login' }],
      ['openUrl', 'example://list'],
    ],
  )
})

test('act launch --snapshot puts the snapshot back, and echoes it', async () => {
  const { cwd, on } = await opened()
  mkdirSync(join(cwd, '.turtle', 'snapshots'), { recursive: true })
  writeFileSync(join(cwd, '.turtle', 'snapshots', 'logged-in.tar'), tarBytes())

  const { data } = await json(cwd, on, 'act', 'launch', '--snapshot', 'logged-in')

  assert.equal(data.code, "await app.launch({ snapshot: 'logged-in' })")
  assert.ok(on.adb.calls.some((line) => line.includes(' push ')))
})

test('an act whose element has gone is ASSERTION_FAILED, in the envelope as any failure is, and recorded', async (t) => {
  const { cwd, on, id } = await opened()
  await json(cwd, on, 'observe')
  on.state.screen = screenOf()
  // Mobilewright gives up on the tap after 5 s by Date.now(): here 5 s pass in a few ms
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const clock = setInterval(() => t.mock.timers.tick(1000), 5)
  t.after(() => clearInterval(clock))

  const { code, ok, error } = await json(cwd, on, 'act', 'tap', CHATS)
  const text = await turtle(cwd, on, 'act', 'tap', CHATS)

  assert.deepEqual([code, ok, error.code], [1, false, 'ASSERTION_FAILED'])
  assert.equal(
    error.message,
    "getByTestId('tab_three').tap(): no matching element after 5000 ms",
  )
  assert.match(error.hint, /observe again/)
  assert.deepEqual([error.data.kind, error.data.action], ['not-found', 'tap'])
  assert.equal(text.code, 1)
  assert.match(
    text.err,
    /^ASSERTION_FAILED: getByTestId\('tab_three'\)\.tap\(\): no matching /,
  )
  assert.doesNotMatch(text.err, /^\s+at /m)
  assert.deepEqual(
    transcript(cwd, id)
      .slice(-2)
      .map(({ op, ok, code }) => [op, ok, code]),
    [
      ['act', false, 'ASSERTION_FAILED'],
      ['act', false, 'ASSERTION_FAILED'],
    ],
  )
})

test('a ref that picks its node with nth() echoes that, and says it is ambiguous', async () => {
  const { cwd, on } = await opened()
  await json(cwd, on, 'observe')

  const { data } = await json(cwd, on, 'act', 'tap', MESSAGE)
  const text = await turtle(cwd, on, 'act', 'tap', MESSAGE)

  assert.deepEqual(
    [data.code, data.ambiguous],
    ["await screen.getByTestId('message').nth(0).tap()", true],
  )
  assert.match(text.out, /^await screen\.getByTestId\('message'\)\.nth\(0\)\.tap\(\)\nambiguous: /)
})

test('a ref the last observe did not give is STALE_REF: recorded, and no device is reached', async () => {
  const { cwd, on, id } = await opened()
  const before = on.state.drivers.length

  for (const argv of [
    ['act', 'tap', CHATS],
    ['expect', 'visible', CHATS],
    ['observe', '--scope', CHATS],
    ['screenshot', '--scope', CHATS],
  ]) {
    const { code, error } = await json(cwd, on, ...argv)

    assert.deepEqual([code, error.code], [2, 'STALE_REF'], argv.join(' '))
    assert.match(error.hint, /observe/)
  }
  assert.equal(on.state.drivers.length, before)
  assert.deepEqual(
    transcript(cwd, id)
      .slice(1)
      .map(({ op, ok, code, interrupts }) => [op, ok, code, interrupts]),
    [
      ['act', false, 'STALE_REF', null],
      ['expect', false, 'STALE_REF', null],
      ['observe', false, 'STALE_REF', null],
      ['screenshot', false, 'STALE_REF', null],
    ],
  )

  // Refs last till the next observe, which replaces them
  await json(cwd, on, 'observe')
  await json(cwd, on, 'observe', '--scope', 'e3')
  assert.equal((await json(cwd, on, 'act', 'tap', CHATS)).error.code, 'STALE_REF')
})

test('expect: one check through the matchers, whose expect line is echoed', async () => {
  const { cwd, on, id } = await opened()
  await json(cwd, on, 'observe')
  const echo = async (...argv: string[]) => (await json(cwd, on, 'expect', ...argv)).data.code

  assert.equal(
    await echo('text', TITLE, 'Tab two'),
    "await expect(screen.getByTestId('heading_text')).toHaveText('Tab two')",
  )
  assert.equal(
    await echo('visible', CHATS),
    "await expect(screen.getByTestId('tab_three')).toBeVisible()",
  )
  assert.equal(
    await echo('disabled', 'e15'),
    "await expect(screen.getByTestId('undo')).toBeDisabled()",
  )
  assert.equal(
    await echo('count', 'e14', '1'),
    "await expect(screen.getByTestId('button_a')).toHaveCount(1)",
  )
  assert.equal(
    await echo('containText', TITLE, 'Tab'),
    "await expect(screen.getByTestId('heading_text')).toContainText('Tab')",
  )
  assert.deepEqual(transcript(cwd, id).at(-1)?.args, {
    matcher: 'containText',
    ref: TITLE,
    expected: 'Tab',
  })
})

test('a failed expect carries its Tier0Failure', async () => {
  const { cwd, on } = await opened()
  await json(cwd, on, 'observe')
  // The title twice on screen now: the matcher fails at its first read
  const title = VIEWS[1]!.children[0]!.children[0]!.children[0]!
  on.state.screen = [...VIEWS, { ...title, bounds: { ...title.bounds, y: 1500 } }]

  const { code, error } = await json(cwd, on, 'expect', 'text', TITLE, 'Tab two')

  assert.deepEqual([code, error.code], [1, 'AMBIGUOUS_LOCATOR'])
  assert.deepEqual(error.data, {
    kind: 'ambiguous',
    matcher: 'toHaveText',
    expected: 'Tab two',
    actual: 2,
    locator: "getByTestId('heading_text')",
    elapsed: error.data.elapsed,
  })
})

test('expect --ai is JUDGE_UNAVAILABLE, as expect.ai() is', async () => {
  const { cwd, on } = await opened()

  const { code, error } = await json(
    cwd,
    on,
    'expect',
    'visible',
    '--ai',
    'Is the like button red?',
  )

  assert.deepEqual([code, error.code], [2, 'JUDGE_UNAVAILABLE'])
})

test('screenshot: the screen, or what a ref holds, to -o or into the session directory', async () => {
  const { cwd, on, id } = await opened()
  await json(cwd, on, 'observe')

  const named = await json(cwd, on, 'screenshot', '-o', 'shots/a.png')
  const scoped = await json(cwd, on, 'screenshot', '--scope', CHATS, '-o', join(cwd, 'b.png'))
  const kept = await json(cwd, on, 'screenshot')

  assert.equal(named.data.path, join(cwd, 'shots', 'a.png'))
  assert.equal(scoped.data.path, join(cwd, 'b.png'))
  assert.ok(kept.data.path.startsWith(join(cwd, '.turtle', 'sessions', id, '')))
  for (const { data } of [named, scoped, kept]) {
    assert.deepEqual(readFileSync(data.path), Buffer.from('png'))
  }
  assert.equal((await turtle(cwd, on, 'screenshot', '-o', 'c.png')).out, `${join(cwd, 'c.png')}\n`)
})

test('-s can be left out while one session is open; with two open, a call without it is SESSION_NOT_FOUND', async () => {
  const { cwd, on, id } = await opened()
  assert.equal((await json(cwd, on, 'observe')).code, 0)

  const other = (await json(cwd, on, 'session', 'open')).data.sessionId

  const { code, error } = await json(cwd, on, 'observe')
  assert.deepEqual([code, error.code], [2, 'SESSION_NOT_FOUND'])
  assert.deepEqual(error.data, { open: [id, other].sort() })
  assert.equal((await json(cwd, on, 'observe', '-s', other)).code, 0)
  assert.equal((await json(cwd, on, 'observe', '-s', 'abcdef')).error.code, 'SESSION_NOT_FOUND')
})

test('session close: the session is closed, and the server turtle started stops once no other session is open', async () => {
  const { cwd, on, id } = await opened()
  const other = (await json(cwd, on, 'session', 'open')).data.sessionId

  const first = await json(cwd, on, 'session', 'close', '-s', id)

  assert.deepEqual(first.data, { sessionId: id, serverStopped: false })
  assert.equal(on.state.server.stops, 0)
  assert.notEqual(sessionFile(cwd, id).closedAt, null)
  assert.equal((await json(cwd, on, 'observe', '-s', id)).error.code, 'SESSION_NOT_FOUND')

  const last = await turtle(cwd, on, 'session', 'close')

  assert.equal(last.out, `closed ${other}, and stopped the mobilecli server turtle started\n`)
  assert.equal(on.state.server.stops, 1)
  assert.deepEqual(
    transcript(cwd, other).map(({ op, interrupts }) => [op, interrupts]),
    [
      ['open', []],
      ['close', null],
    ],
  )
})

test('session list: every session, open or closed', async () => {
  const { cwd, on, id } = await opened()
  const other = (await json(cwd, on, 'session', 'open')).data.sessionId
  await json(cwd, on, 'session', 'close', '-s', id)

  const { data } = await json(cwd, on, 'session', 'list')
  const { out } = await turtle(cwd, on, 'session', 'list')

  assert.deepEqual(
    new Map(data.sessions.map((session: Session) => [session.id, session.closedAt === null])),
    new Map([
      [id, false],
      [other, true],
    ]),
  )
  assert.match(out, new RegExp(`^${id}  closed  android-emu  Pixel_8_API_35  \\S+$`, 'm'))
  assert.match(out, new RegExp(`^${other}  open    android-emu  Pixel_8_API_35  \\S+$`, 'm'))
  assert.equal(
    (await turtle(project(), on, 'session', 'list')).out,
    'no sessions: turtle session open opens one\n',
  )
})

/** main() in process with this fake Playwright, its output dropped: its exit code */
function runIn(cwd: string, on: Phone, launch: Launch, ...argv: string[]): Promise<number> {
  const drop = () => new Writable({ write: (_chunk, _encoding, done) => done() })
  return main(argv, { stdout: drop(), stderr: drop() }, { cwd, launch, ...on.deps })
}

test('turtle run -s records the run in the transcript, with its run directory, passed or failed; an unknown session runs nothing', async () => {
  const { cwd, on, id } = await opened()
  let exit = 1
  let launched = 0
  const launch: Launch = () => {
    launched += 1
    return exit
  }

  assert.equal(await runIn(cwd, on, launch, 'run', '--case', 'APP-NAV-001', '-s', id), 1)
  exit = 0
  const again = ['run', '--case', 'APP-NAV-001', '--stop-at-failure', '-s', id, '--json']
  assert.equal(await runIn(cwd, on, launch, ...again), 0)
  assert.equal(await runIn(cwd, on, launch, 'run', '--all', '-s', 'abcdef'), 2)
  assert.equal(launched, 2)

  const runs = transcript(cwd, id).filter(({ op }) => op === 'run')
  assert.deepEqual(
    runs.map(({ args, ok, code, treeHash, interrupts }) => [args, ok, code, treeHash, interrupts]),
    [
      [{ case: 'APP-NAV-001' }, false, 'ASSERTION_FAILED', null, null],
      [{ case: 'APP-NAV-001', 'stop-at-failure': true }, true, null, null, null],
    ],
  )
  for (const { runDir } of runs) assert.match(runDir ?? '', /\/runs\/\d{4}-\d\d-\d\dT/)
})

test('session report: the time from the first call to the last, the calls by command, whether the first run passed', async () => {
  const { cwd, on, id } = await opened()
  await json(cwd, on, 'observe')
  await json(cwd, on, 'act', 'tap', CHATS)
  await json(cwd, on, 'act', 'tap', 'e99')
  await runIn(cwd, on, () => 0, 'run', '--all', '-s', id)
  await json(cwd, on, 'session', 'close')

  const { data } = await json(cwd, on, 'session', 'report', '-s', id)
  const lines = transcript(cwd, id)
  const last = lines.at(-1)!

  assert.deepEqual(data, {
    sessionId: id,
    durationMs: Date.parse(last.ts) + last.ms - Date.parse(lines[0]!.ts),
    calls: { open: 1, observe: 1, act: 2, run: 1, close: 1 },
    firstRunPassed: true,
  })
  const { out } = await turtle(cwd, on, 'session', 'report', '-s', id)
  assert.match(
    out,
    new RegExp(
      `^session ${id}: \\d+ s from the first call to the last\ncalls: open 1, observe 1, act 2, run 1, close 1\nfirst run: passed\n$`,
    ),
  )
  // The report is no call of the session's
  assert.equal(transcript(cwd, id).length, lines.length)
})

test('what a session command does not take is USAGE', async () => {
  const { cwd, on } = await opened()
  await json(cwd, on, 'observe')

  for (const argv of [
    ['session'],
    ['session', 'bogus'],
    ['session', 'list', 'extra'],
    ['act'],
    ['act', 'jump'],
    ['act', 'tap'],
    ['act', 'tap', 'e1', 'e2'],
    ['act', 'fill', 'e14'],
    ['act', 'swipe', 'sideways'],
    ['act', 'press', 'POWER'],
    ['expect'],
    ['expect', 'shiny', 'e1'],
    ['expect', 'visible'],
    ['expect', 'text', TITLE],
    ['expect', 'count', 'e14', 'one'],
    ['observe', 'extra'],
  ]) {
    const { code, error } = await json(cwd, on, ...argv)

    assert.deepEqual([code, error.code], [2, 'USAGE'], argv.join(' '))
  }
})

test('--help lists the session commands', async () => {
  const { out } = await turtle(project(), phone(), '--help')

  for (const command of ['session', 'observe', 'act', 'expect', 'screenshot']) {
    assert.match(out, new RegExp(`^ +${command} +\\S`, 'm'), command)
  }
})
