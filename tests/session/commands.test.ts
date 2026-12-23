// The session commands through main(), in process, as an agent calls them. Each call connects
// anew, as each CLI call is a process of its own: to a fake driver that shows what the phone shows
// now. The project directory is a temporary one, with turtle.config.ts as defineConfig returns it;
// adb and the mobilecli server are fakes too.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer as createHttpServer, request as httpRequest } from 'node:http'
import { createServer as createNetServer } from 'node:net'
import { dirname, join } from 'node:path'
import { Writable } from 'node:stream'
import { after, beforeEach, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import type { DeviceInfo } from '@mobilewright/protocol'
import { setLogSink, startTunnel } from 'tunnel-use'
import { seenOf } from '../../src/ca-trust.ts'
import { main } from '../../src/cli.ts'
import type { Adb } from '../../src/engine/android.ts'
import type { Driver } from '../../src/engine/mobilewright.ts'
import type { RunSync } from '../../src/engine/ios.ts'
import { type Exec, ExecFailed, iosSnapshotFiles } from '../../src/engine/ios-app.ts'
import { saveSnapshot as saveOffPhone } from '../../src/engine/ios-device.ts'
import { fakeExec, simulator as fakeSimulator } from '../support/fake-simulator.ts'
import {
  buildOf,
  devicectlFailed,
  type Iphone,
  iphone,
  NO_PHONE,
  PHONE as IPHONE,
  phoneExec,
} from '../support/fake-iphone.ts'
import type { ViewNode } from '../../src/engine/types.ts'
import { TurtleError } from '../../src/errors.ts'
import { deviceTunnel, tunnelHealth } from '../../src/net.ts'
import { heldFile, proxyHolders, proxyLeft } from '../../src/proxy.ts'
import {
  applySettings,
  forgetSettings,
  holderOf,
  keptFile,
  keptSettings,
} from '../../src/settings.ts'
import { type Launch, run } from '../../src/run.ts'
import { act as actOp, closeExecutor, openExecutor } from '../../src/session/ops.ts'
import { createSession, type Session } from '../../src/session/state.ts'
import { alive } from '../../src/session/mobilecli.ts'
import type { Line } from '../../src/session/transcript.ts'
import { chineseIn } from '../support/english.ts'
import { avdName, devices, fakeAdb, stateful, tarBytes, topResumed } from '../support/fake-adb.ts'
import { FakeDriver, node, screenOf } from '../support/fake-driver.ts'
import { FakeProxy } from '../support/fake-proxy.ts'
import { ownTunnelCa } from '../support/tunnel-ca.ts'
import { tempDir } from '../support/temp.ts'

const PKG = 'com.example.app'

const CONVERSATIONS: ViewNode[] = JSON.parse(
  readFileSync(new URL('../fixtures/trees/conversations.json', import.meta.url), 'utf8'),
)
// The refs an observe of CONVERSATIONS gives (tests/engine/tree.test.ts)
const TITLE = 'e6' // getByTestId('messages_title'), "Messages"
const REPLY = 'e33' // getByTestId('messages_row_reply').nth(0): there are seven
const CART_TAB = 'e80' // getByTestId('tab_cart'), at (643,2177) 208 by 160

/** CONVERSATIONS under a dialog the registry knows: rate-us, which a tap on "Not now" gets rid of */
const RATE_US = [
  ...CONVERSATIONS,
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

const REGISTRY = fileURLToPath(new URL('../fixtures/interrupts.ts', import.meta.url))

/** A project directory: turtle.config.ts with one Android project of a Pixel 8 emulator, its cases
 *  written for the locale given, if one is, and the interrupt registry of tests/fixtures, or the one
 *  given; net: false, or the tunnel given */
function project(net: unknown = false, interrupts = REGISTRY, locale?: string): string {
  const cwd = tempDir('turtle-session-')
  const turtle = {
    cases: join(cwd, 'cases'),
    runs: join(cwd, 'runs'),
    snapshots: join(cwd, '.turtle', 'snapshots'),
    interrupts,
    net,
    projects: {
      'android-emu': { launchActivity: '.Login', ...(locale !== undefined && { locale }) },
    },
  }
  const use = `{ platform: 'android', deviceType: 'emulator', deviceName: /Pixel 8/, bundleId: '${PKG}', autoAppLaunch: false }`
  writeFileSync(join(cwd, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(
    join(cwd, 'turtle.config.ts'),
    `export default { testDir: ${JSON.stringify(join(cwd, 'tests'))}, metadata: { turtle: ${JSON.stringify(turtle)} }, projects: [{ name: 'android-emu', use: ${use} }] }\n`,
  )
  return cwd
}

/** The phone and what a call reaches it with: each call gets a driver of its own, on the screen as
 *  the last call left it; a tap shows `afterTap`, when there is one, and `broken` breaks the
 *  driver, as a device out of reach does */
function phone(screen: ViewNode[] = CONVERSATIONS) {
  const state = {
    screen,
    afterTap: undefined as ViewNode[] | undefined,
    broken: undefined as ((driver: FakeDriver) => void) | undefined,
    listed: [...OTHERS, PIXEL],
    /** Every call's driver, in order, and the port of the mobilecli server it was for */
    drivers: [] as FakeDriver[],
    ports: [] as (number | undefined)[],
    /** `port`, the one of the directory's server; `running`, the pid of a server turtle started
     *  and cannot stop */
    server: {
      ensured: [] as string[],
      port: 50_123,
      stops: 0,
      running: undefined as number | undefined,
    },
    /** Its proxy, which a session with a tunnel sets: `adb` below has none of what that runs */
    proxy: new FakeProxy(),
  }
  const adb = fakeAdb({
    devices: devices('emulator-5554 device'),
    '-s emulator-5554 emu avd name': avdName('Pixel_8_API_35'),
    // The image's language: no person picked one, so persist.sys.locale is empty
    '-s emulator-5554 shell getprop ro.product.locale': 'en-US\n',
    // Online, till a test says otherwise
    '-s emulator-5554 get-state': 'device\n',
    // The App in front, as soon as launched
    '-s emulator-5554 shell dumpsys activity activities | grep -e topResumedActivity= -e mResumedActivity:':
      topResumed(`${PKG}/.Login`),
    // A Pixel 8's density, 2.625 px a dp (iter-3)
    '-s emulator-5554 shell wm density': 'Physical density: 420\n',
  })
  const deps = {
    adb: state.proxy.adb(adb.adb),
    driver: (port?: number): Driver => {
      const driver = new FakeDriver(state.screen)
      driver.devices = state.listed
      driver.onTap = () => {
        if (state.afterTap === undefined) return
        state.screen = state.afterTap
        driver.show(state.screen)
      }
      state.broken?.(driver)
      state.drivers.push(driver)
      state.ports.push(port)
      return driver as unknown as Driver
    },
    server: {
      ensure: async (dir: string) => {
        state.server.ensured.push(dir)
        return state.server.port
      },
      stop: async () => {
        state.server.stops += 1
        const { running } = state.server
        return running === undefined ? ('stopped' as const) : { running }
      },
    },
    // simctl, which an iOS simulator's tests fake
    run: undefined as RunSync | undefined,
    exec: undefined as Exec | undefined,
    // What listens to a real iPhone's App, which its tests fake
    listen: undefined as ((file: string, udid: string, exe: string) => void) | undefined,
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
  // Each session call ends its text with its number, its line in the transcript (iter-2): a test of
  // the number reads `no`, the others what the call said before it
  const numbered = /(?:^|\n)#(\d+)\n$/.exec(out)
  const no = numbered ? Number(numbered[1]) : undefined
  if (numbered) out = out.slice(0, numbered.index + (numbered[0].startsWith('\n') ? 1 : 0))
  return { code, out, err, no }
}

/** The same, with --json: the exit code and the envelope, and the call's number, `call`, out of its
 *  data, or out of its error's data, for the tests of the rest */
async function json(cwd: string, phone: Phone, ...argv: string[]) {
  const { code, out } = await turtle(cwd, phone, ...argv, '--json')
  const envelope = JSON.parse(out)
  const data = envelope.ok ? envelope.data : envelope.error?.data
  const call: number | undefined = data?.call
  if (call !== undefined) {
    delete data.call
    if (!envelope.ok && Object.keys(data).length === 0) delete envelope.error.data
  }
  return { code, call, ...envelope }
}

/** A project with a session open on its phone */
async function opened(screen: ViewNode[] = CONVERSATIONS) {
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
    // Its name, as mobilecli lists it, for the report (ios-ai-triage)
    name: 'Pixel 8 API 35',
  }
  assert.deepEqual(data, {
    sessionId: id,
    project: 'android-emu',
    device,
    appVersion: null,
    deviceTime: null,
  })
  assert.deepEqual(on.state.server.ensured, [join(cwd, '.turtle')])
  const connected = on.state.drivers.at(-1)
  assert.equal(connected?.connected?.deviceId, 'Pixel_8_API_35')
  assert.deepEqual(connected?.calls, [
    ['terminateApp', PKG],
    ['launchApp', PKG, { activity: '.Login', noWaitAfter: true }],
    ['disconnect'],
  ])
  const { startedAt, logSince, ...session } = sessionFile(cwd, id)
  assert.equal(logSince, Date.parse(startedAt))
  assert.deepEqual(session, {
    id,
    project: 'android-emu',
    device,
    app: { bundleId: PKG, launchActivity: '.Login', snapshots: join(cwd, '.turtle', 'snapshots') },
    interrupts: fileURLToPath(new URL('../fixtures/interrupts.ts', import.meta.url)),
    network: null,
    // The fake device says no version of the App, and nothing of its time
    appVersion: null,
    deviceTime: null,
    screen: { width: 1080, height: 2400 },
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
  assert.match(
    text.out,
    /^session [0-9a-f]{6}: android-emu on Pixel_8_API_35 \(emulator-5554\)\napp: com\.example\.app version unknown\n$/,
  )
})

test("each call of a session that reaches the device first makes sure of the project directory's mobilecli server, and connects to the port it is on; one that does not, a note say, neither", async () => {
  const { cwd, on, id } = await opened()
  await json(cwd, on, 'observe')
  on.state.server.port = 50_124
  await json(cwd, on, 'act', 'tap', CART_TAB)
  await json(cwd, on, 'note', 'a note')

  assert.deepEqual(on.state.server.ensured, Array(3).fill(join(cwd, '.turtle')))
  // The first lists the devices, which mobilecli's command does, with no server
  assert.deepEqual(on.state.ports, [undefined, 50_123, 50_123, 50_124])
  assert.equal(transcript(cwd, id).length, 4)
})

test("session open --device takes that device of the project's online ones, by mobilecli's id, where it took the first listed; one that is not the project's, or not online, is DEVICE_NOT_READY naming the ones that are (device-selection)", async () => {
  const cwd = project()
  const on = phone()
  const second = { ...PIXEL, id: 'Pixel_8_API_35_2', name: 'Pixel 8 API 35 2' }
  // Listed first, the one session open took without --device
  on.state.listed = [...OTHERS, second, PIXEL]

  const picked = await json(cwd, on, 'session', 'open', '--device', 'Pixel_8_API_35')
  assert.equal(picked.code, 0)
  assert.equal(sessionFile(cwd, picked.data.sessionId).device.id, 'Pixel_8_API_35')
  assert.equal(on.state.drivers.at(-1)?.connected?.deviceId, 'Pixel_8_API_35')
  await json(cwd, on, 'session', 'close')

  for (const id of ['Pixel_7_API_34', 'Pixel_9']) {
    const refused = await json(cwd, on, 'session', 'open', '--device', id)
    assert.deepEqual([refused.code, refused.error.code], [4, 'DEVICE_NOT_READY'], id)
    assert.equal(
      refused.error.message,
      `${id} is not an online device of project android-emu: Pixel_8_API_35_2, Pixel_8_API_35 are`,
    )
    assert.match(refused.error.hint, /turtle doctor/)
  }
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
    ['launchApp', PKG, { activity: '.Login', noWaitAfter: true }],
    ['disconnect'],
  ])

  const both = await json(project(), phone(), 'session', 'open', '--attach', '--snapshot', 'x')
  assert.deepEqual([both.code, both.error.code], [2, 'USAGE'])
})

// A tunnel for the sessions that apply a scenario, in this process
setLogSink(() => {})
ownTunnelCa()
const tunnel = await startTunnel({ proxyHost: '127.0.0.1' })
after(() => tunnel.stop())
// What a session keeps of a device, its proxy while it is open and tunnel's CA as it closes: not in
// the user's own directory, and none of another test's
beforeEach(() => {
  process.env.XDG_CONFIG_HOME = tempDir('turtle-config-')
})
// net in turtle.config.ts with the device's tunnel named in net.devices: tunnel itself, which these
// tests read as the session's. By default the device has an instance of tunnel's (per-device-tunnel)
const ON_TUNNEL = { adminUrl: tunnel.adminUrl, devices: { [PIXEL.id]: tunnel.adminUrl } }
const LIST_TWO = 'GET:api.example.test/list_two'
const MINE = 'GET:api.example.test/mine'

/** Writes the files into the project directory */
function write(cwd: string, files: Record<string, string>): void {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(cwd, name, '..'), { recursive: true })
    writeFileSync(join(cwd, name), content)
  }
}

/** A case md, with network: when given */
const md = (id: string, network?: string) =>
  [
    '---',
    `id: ${id}`,
    `title: ${id}`,
    ...(network === undefined ? [] : [`network: ${network}`]),
    '---',
    '## 步骤',
    '1. 冷启动 App',
    '   期望：首页底部出现 Messages 标签',
    '',
  ].join('\n')

const LIST_SCENARIO = {
  'cases/DEMO-NET.md': md('DEMO-NET', 'scenarios/list-two.scenario.json'),
  'scenarios/list-two.scenario.json': JSON.stringify({
    mocks: [{ key: LIST_TWO, mode: 'json', json_file: 'list-two.json' }],
  }),
  'scenarios/list-two.json': JSON.stringify({ count: 7 }),
}

test('session open --intent starts from what the intent says: its scenario applied, its snapshot put back, its settings set before the App starts; the command line wins; close puts the rules and the settings back (iter-1)', async () => {
  const cwd = project(ON_TUNNEL)
  const intent = [
    '---',
    'id: APP-Y-I01',
    'network: scenarios/list-two.scenario.json',
    'snapshot: logged-in',
    'settings:',
    '  animations: off',
    '---',
    '## 预期行为',
    '1. 首页显示 7 个条目',
    '',
  ].join('\n')
  write(cwd, { ...LIST_SCENARIO, 'intents/APP-Y-I01.md': intent })
  const tar = join(cwd, '.turtle', 'snapshots', 'logged-in.tar')
  mkdirSync(join(cwd, '.turtle', 'snapshots'), { recursive: true })
  writeFileSync(tar, tarBytes())
  const on = phone()
  const scale = (key: string) => `-s emulator-5554 shell settings get global ${key}`
  const set: string[] = []
  const settled: Phone = {
    ...on,
    deps: {
      ...on.deps,
      adb: async (args) => {
        const line = args.join(' ')
        if (line.includes(' settings put global ') || line.includes(' settings delete global ')) {
          set.push(line.replace('-s emulator-5554 shell settings ', ''))
        }
        return line === scale('animator_duration_scale') ? Buffer.from('1.0\n') : on.deps.adb(args)
      },
    },
  }

  const opened = await turtle(cwd, settled, 'session', 'open', '--intent', 'intents/APP-Y-I01.md')
  const id = /^session ([0-9a-f]+)/.exec(opened.out)![1]!
  const rules = (await tunnel.listRules(LIST_TWO))[0]?.json_response
  const pushed = on.adb.calls.includes(
    `-s emulator-5554 push ${tar} /data/local/tmp/turtle-snapshot.tar`,
  )
  const whileOpen = [...set]
  const closed = await turtle(cwd, settled, 'session', 'close')
  const openedJson = await json(cwd, settled, 'session', 'open', '--intent', 'intents/APP-Y-I01.md')
  const closedJson = await json(cwd, settled, 'session', 'close')

  assert.equal(opened.code, 0, opened.err)
  assert.match(opened.out, /^network: scenarios\/list-two\.scenario\.json, the intent's$/m)
  assert.match(opened.out, /^snapshot: logged-in, the intent's$/m)
  assert.match(opened.out, /^settings: animations off, the intent's$/m)
  assert.deepEqual(rules, { count: 7 })
  assert.ok(pushed, 'the snapshot was put back')
  assert.deepEqual(whileOpen, [
    `put global http_proxy 10.0.2.2:${tunnel.proxyPort}`,
    'put global animator_duration_scale 0',
    'put global transition_animation_scale 0',
    'put global window_animation_scale 0',
  ])
  assert.deepEqual(sessionFile(cwd, id).settings, {
    applied: { animations: 'off' },
    previous: {
      'global/animator_duration_scale': '1.0',
      'global/transition_animation_scale': '',
      'global/window_animation_scale': '',
    },
  })
  assert.match(closed.out, /put back the rules of its scenario, put back the device settings/)
  // --json says it all as well (review 8)
  assert.deepEqual(
    [openedJson.data.snapshot, openedJson.data.settings, openedJson.data.network.from],
    [
      { name: 'logged-in', from: 'intent' },
      { applied: { animations: 'off' }, from: 'intent' },
      'intent',
    ],
  )
  assert.equal(openedJson.data.appVersion, null)
  assert.equal(closedJson.data.settingsRestored, true)
  // Put back the last set first, the proxy last
  assert.deepEqual(set.slice(4, 8), [
    'put global window_animation_scale ',
    'put global transition_animation_scale ',
    'put global animator_duration_scale 1.0',
    'put global http_proxy :0',
  ])
  assert.deepEqual(await tunnel.listRules(), [])

  // The command line wins: no scenario of the intent's, no snapshot, and --attach launches nothing
  const other = await turtle(
    cwd,
    settled,
    'session',
    'open',
    '--intent',
    'intents/APP-Y-I01.md',
    '--scenario',
    'scenarios/list-two.scenario.json',
    '--attach',
  )
  assert.match(other.out, /^network: scenarios\/list-two\.scenario\.json$/m)
  assert.doesNotMatch(other.out, /^snapshot:/m)
  await turtle(cwd, settled, 'session', 'close')
})

test("session open --case sets the device settings of the case's md, as turtle run does; settings turtle does not know open nothing (iter-1)", async () => {
  const cwd = project()
  const withSettings = (id: string, settings: string) =>
    md(id).replace('---\n## 步骤', `settings:\n  ${settings}\n---\n## 步骤`)
  write(cwd, {
    'cases/DEMO-SET.md': withSettings('DEMO-SET', 'animations: off'),
    'cases/DEMO-BAD.md': withSettings('DEMO-BAD', 'fontScale: 2'),
  })
  const on = phone()

  const opened = await turtle(cwd, on, 'session', 'open', '--case', 'DEMO-SET')
  await turtle(cwd, on, 'session', 'close')
  const bad = await json(cwd, on, 'session', 'open', '--case', 'DEMO-BAD')

  assert.match(opened.out, /^settings: animations off, the case's$/m)
  assert.ok(
    on.adb.calls.includes('-s emulator-5554 shell settings put global animator_duration_scale 0'),
  )
  assert.deepEqual(
    [bad.error.code, bad.error.message],
    [
      'CONFIG_INVALID',
      'settings: no setting fontScale: turtle knows animations, timeFormat, timeZone',
    ],
  )
})

test('session open keeps the settings it sets outside the device, by the session it opens, which close forgets once they are back; a close that cannot put them back leaves them kept, by a session closed now (doctor-settings-leftover)', async () => {
  const cwd = project()
  write(cwd, {
    'cases/DEMO-SET.md': md('DEMO-SET').replace(
      '---\n## 步骤',
      'settings:\n  animations: off\n---\n## 步骤',
    ),
  })
  const on = phone()
  const failing: Phone = {
    ...on,
    deps: {
      ...on.deps,
      adb: async (args) => {
        if (args.join(' ').endsWith('settings put global animator_duration_scale '))
          throw new Error('adb: gone')
        return on.deps.adb(args)
      },
    },
  }

  const opened = await json(cwd, on, 'session', 'open', '--case', 'DEMO-SET')
  const whileOpen = keptSettings(PIXEL.id)
  await turtle(cwd, on, 'session', 'close')
  const afterClose = existsSync(keptFile(PIXEL.id))
  const again = await json(cwd, failing, 'session', 'open', '--case', 'DEMO-SET')
  const notBack = await json(cwd, failing, 'session', 'close')
  const left = keptSettings(PIXEL.id)

  assert.deepEqual(whileOpen?.by, { session: opened.data.sessionId, cwd })
  assert.deepEqual(whileOpen?.settings, { animations: 'off' })
  assert.equal(afterClose, false)
  assert.equal(notBack.data.settingsRestored, false)
  assert.deepEqual(left?.by, { session: again.data.sessionId, cwd })
  assert.equal(holderOf(left!), undefined)
  rmSync(keptFile(PIXEL.id))
})

test('session open --case on a device whose settings another session open holds is refused, DEVICE_NOT_READY naming that session, and sets nothing; closing that one first, the device is its own again, and the second opens (settings-two-turtles-one-device)', async () => {
  const withSettings = (settings: string) =>
    md('DEMO-SET').replace('---\n## 步骤', `settings:\n  ${settings}\n---\n## 步骤`)
  const first = project()
  const second = project()
  write(first, { 'cases/DEMO-SET.md': withSettings('animations: off') })
  write(second, { 'cases/DEMO-SET.md': withSettings('timeFormat: 24h') })
  const on = phone()

  const opened = await json(first, on, 'session', 'open', '--case', 'DEMO-SET')
  const refused = await json(second, on, 'session', 'open', '--case', 'DEMO-SET')
  await turtle(first, on, 'session', 'close')
  const after = await json(second, on, 'session', 'open', '--case', 'DEMO-SET')
  await turtle(second, on, 'session', 'close')

  assert.deepEqual(
    [refused.error.code, refused.error.message],
    [
      'DEVICE_NOT_READY',
      `device ${PIXEL.id} has settings set by session ${opened.data.sessionId}, open in ${first}, which puts them back as it ends: two turtles cannot set one device's settings at once`,
    ],
  )
  assert.equal(
    on.adb.calls.filter((call) => call.endsWith('settings put system time_12_24 24')).length,
    1,
  )
  assert.equal(after.error, undefined)
  assert.equal(existsSync(keptFile(PIXEL.id)), false)
})

/** A session on a Pixel 8 that holds what is set on it, its zone Europe/London, set by itself, and
 *  its hours the language's: opened on a case with `settings`, or on none */
async function settingsSession(settings?: string[]) {
  const cwd = project()
  write(cwd, {
    'cases/DEMO-SET.md': md('DEMO-SET').replace(
      '---\n## 步骤',
      ['settings:', ...(settings ?? []).map((line) => `  ${line}`), '---\n## 步骤'].join('\n'),
    ),
  })
  const before: Record<string, string> = { 'global/auto_time_zone': '1' }
  const { adb, state } = stateful({ ...before }, 'Europe/London')
  const plain = phone()
  const ours = /^(settings|getprop persist\.sys\.timezone|cmd alarm) ?/
  const on: Phone = {
    ...plain,
    deps: {
      ...plain.deps,
      adb: async (args) => (ours.test(args.slice(3).join(' ')) ? adb(args) : plain.deps.adb(args)),
    },
  }
  const onCase = settings === undefined ? [] : ['--case', 'DEMO-SET']
  const { data, error } = await json(cwd, on, 'session', 'open', ...onCase)
  assert.equal(error, undefined)
  return { cwd, on, id: data.sessionId as string, state, before }
}

test('turtle settings changes device settings in a session, echoing the line a case does it with: the device has them at once, session.json and what is kept outside the device say so by the session, and session close puts them back; its line in the transcript has them, and the report (settings-mid-case)', async () => {
  const { cwd, on, id, state, before } = await settingsSession()
  const drivers = on.state.drivers.length

  const zone = await turtle(cwd, on, 'settings', 'timeZone=Asia/Tokyo')
  const both = await json(cwd, on, 'settings', 'timeFormat=24h', 'timeZone=Etc/GMT+8', '-s', id)
  const inSession = structuredClone(state)
  const kept = keptSettings(PIXEL.id)
  const { changed, settings } = sessionFile(cwd, id)
  await json(cwd, on, 'finding', '时间跟着时区变')
  const closed = await json(cwd, on, 'session', 'close')
  const report = readFileSync(
    (await json(cwd, on, 'session', 'report', '-s', id)).data.acceptance,
    'utf8',
  )

  assert.equal(zone.out, "await device.settings({ timeZone: 'Asia/Tokyo' })\n")
  assert.deepEqual(both.data, {
    code: "await device.settings({ timeFormat: '24h', timeZone: 'Etc/GMT+8' })",
    applied: { timeFormat: '24h', timeZone: 'Etc/GMT+8' },
  })
  assert.deepEqual(inSession, {
    settings: { 'global/auto_time_zone': '0', 'system/time_12_24': '24' },
    zone: 'Etc/GMT+8',
  })
  assert.deepEqual(changed, {
    applied: { timeZone: 'Etc/GMT+8', timeFormat: '24h' },
    previous: {
      'global/auto_time_zone': '1',
      zone: 'Europe/London',
      'system/time_12_24': null,
    },
  })
  assert.equal(settings, undefined)
  assert.deepEqual(kept?.by, { session: id, cwd })
  assert.equal(on.state.drivers.length, drivers, 'it reads no screen')
  assert.equal(closed.data.settingsRestored, true)
  assert.deepEqual(state, { settings: before, zone: 'Europe/London' })
  assert.equal(existsSync(keptFile(PIXEL.id)), false)
  assert.equal(sessionFile(cwd, id).changed, undefined)
  assert.deepEqual(
    transcript(cwd, id).flatMap(({ settings }) => settings ?? []),
    [
      {
        applied: { timeZone: 'Asia/Tokyo' },
        code: "await device.settings({ timeZone: 'Asia/Tokyo' })",
      },
      { applied: both.data.applied, code: both.data.code },
    ],
  )
  assert.match(
    report,
    /- #2 \d\d:\d\d:\d\d 设置 `await device\.settings\(\{ timeZone: 'Asia\/Tokyo' \}\)`/,
  )
})

test('a session that opened on settings and changed them, one again and one anew, closes with the device as it was before the session; what it opened with stays as it was in session.json till then; a close that cannot put back what it changed says so, and leaves all of it kept (settings-mid-case)', async () => {
  const { cwd, on, id, state, before } = await settingsSession(['timeFormat: 24h'])

  await json(cwd, on, 'settings', 'timeFormat=12h')
  await json(cwd, on, 'settings', 'timeZone=Asia/Tokyo')
  const { settings, changed } = sessionFile(cwd, id)
  const closed = await turtle(cwd, on, 'session', 'close')

  assert.deepEqual(settings, {
    applied: { timeFormat: '24h' },
    previous: { 'system/time_12_24': null },
  })
  assert.deepEqual(changed?.previous, {
    'system/time_12_24': '24',
    'global/auto_time_zone': '1',
    zone: 'Europe/London',
  })
  assert.match(closed.out, /put back the device settings/)
  assert.deepEqual(state, { settings: before, zone: 'Europe/London' })
  assert.equal(existsSync(keptFile(PIXEL.id)), false)

  const again = await json(cwd, on, 'session', 'open', '--case', 'DEMO-SET')
  await json(cwd, on, 'settings', 'timeZone=Asia/Tokyo')
  const offline: Phone = {
    ...on,
    deps: {
      ...on.deps,
      adb: async (args) => {
        if (args.includes('alarm')) throw new Error('adb: gone')
        return on.deps.adb(args)
      },
    },
  }
  const notBack = await json(cwd, offline, 'session', 'close')

  assert.deepEqual(
    [notBack.data.settingsRestored, notBack.data.settingsError],
    [false, 'adb: gone'],
  )
  assert.equal(state.settings['system/time_12_24'], '24')
  const left = keptSettings(PIXEL.id)!
  assert.deepEqual(left.by, { session: again.data.sessionId, cwd })
  assert.deepEqual(Object.keys(left.places), ['system/time_12_24', 'global/auto_time_zone', 'zone'])
  assert.equal(holderOf(left), undefined)
  rmSync(keptFile(PIXEL.id))
})

test("turtle settings of a name or a value settings: does not take, of a word with no =, of one name twice, or of nothing is USAGE, and sets nothing; on a device another run holds it is DEVICE_NOT_READY; an executor's session takes none, and a real iPhone's in a project with no locale no timeFormat (settings-mid-case, ios-real-device)", async () => {
  const { cwd, on, id, state } = await settingsSession()
  const untouched = structuredClone(state)
  const said = async (...words: string[]) =>
    (await json(cwd, on, 'settings', ...words)).error as { code: string; message: string }

  const wrong = [
    await said('fontScale=2'),
    await said('timeFormat=13h'),
    await said('timeZone'),
    await said('timeZone=Asia/Tokyo', 'timeZone=Europe/Paris'),
    await said(),
  ]
  assert.deepEqual(
    wrong.map(({ code }) => code),
    wrong.map(() => 'USAGE'),
  )
  assert.deepEqual(
    wrong.slice(0, 2).map(({ message }) => message),
    [
      'settings: no setting fontScale: turtle knows animations, timeFormat, timeZone',
      'settings: timeFormat takes 12h or 24h, not 13h',
    ],
  )
  assert.deepEqual(state, untouched)

  const theirs = { pid: process.ppid }
  await applySettings(
    fakeAdb().adb,
    'emulator-5554',
    { animations: 'off' },
    { id: PIXEL.id, by: theirs },
  )
  const held = await said('timeZone=Asia/Tokyo')
  forgetSettings(PIXEL.id, theirs)
  assert.equal(held.code, 'DEVICE_NOT_READY')
  assert.deepEqual([state, sessionFile(cwd, id).changed], [untouched, undefined])
  await json(cwd, on, 'session', 'close')

  const app = { bundleId: PKG, snapshots: join(cwd, '.turtle', 'snapshots') }
  const executor = openExecutor(cwd, {
    project: 'android-emu',
    device: { id: PIXEL.id, platform: 'android', type: 'emulator', serial: 'emulator-5554' },
    app,
    interrupts: null,
    actions: 5,
  })
  const refused = await said('timeZone=Asia/Tokyo', '-s', executor.id)
  assert.equal(refused.code, 'USAGE')
  assert.match(refused.message, /^settings is not for an executor's session/)
  closeExecutor(cwd, executor.id)

  createSession(cwd, {
    project: 'ios',
    device: { id: '00008101-000A', platform: 'ios', type: 'real', serial: null },
    app,
    interrupts: null,
    network: null,
    startedAt: new Date().toISOString(),
  })
  const iPhone = await said('timeZone=Asia/Tokyo', 'timeFormat=24h')
  assert.equal(iPhone.code, 'USAGE')
  assert.match(iPhone.message, /^timeFormat on a real iPhone takes a project with a locale/)
})

test('session open that fails after it set the device settings puts them back and says the failure that stopped it, even where putting back fails too (review 4)', async () => {
  const cwd = project()
  write(cwd, {
    'cases/DEMO-SET.md': md('DEMO-SET').replace(
      '---\n## 步骤',
      'settings:\n  animations: off\n---\n## 步骤',
    ),
  })
  const on = phone()
  const refused = 'launchApp: timed out waiting for "com.example.app" to be in foreground'
  on.state.broken = (driver) => {
    driver.launchApp = async () => {
      throw new Error(refused)
    }
  }
  const put: string[] = []
  const failing: Phone = {
    ...on,
    deps: {
      ...on.deps,
      adb: async (args) => {
        const line = args.join(' ')
        if (line.includes(' settings put global ')) put.push(line.split(' ').slice(-2).join(' '))
        // Putting the first key back fails, as an adb that lost the device would
        if (line.endsWith('settings put global animator_duration_scale '))
          throw new Error('adb: gone')
        return on.deps.adb(args)
      },
    },
  }

  const { code, error } = await json(cwd, failing, 'session', 'open', '--case', 'DEMO-SET')

  assert.equal(code, 4)
  assert.equal(error.code, 'DEVICE_NOT_READY')
  assert.equal(error.data.error, refused)
  assert.deepEqual(put.slice(0, 3), [
    'animator_duration_scale 0',
    'transition_animation_scale 0',
    'window_animation_scale 0',
  ])
  assert.equal(existsSync(join(cwd, '.turtle', 'sessions')), false)
  // Not put back: kept by session open's process, for doctor once it is gone
  // (doctor-settings-leftover)
  assert.deepEqual(keptSettings(PIXEL.id)?.by, { pid: process.pid })
  // Put back: forgotten
  const back = await json(cwd, on, 'session', 'open', '--case', 'DEMO-SET')
  assert.equal(back.code, 4)
  assert.equal(existsSync(keptFile(PIXEL.id)), false)
})

test("session open says the device's time zone, its 12 or 24 hours and how far its clock is behind this machine's, which session.json and the acceptance report keep; a device that says none of it opens all the same (iter-2)", async () => {
  const cwd = project()
  write(cwd, { 'intents/APP-REG-I01.md': INTENT })
  const on = phone()
  const timed: Phone = {
    ...on,
    deps: {
      ...on.deps,
      adb: async (args) => {
        const line = args.join(' ')
        if (line.endsWith('getprop persist.sys.timezone')) return Buffer.from('America/Chicago\n')
        if (line.endsWith('settings get system time_12_24')) return Buffer.from('null\n')
        if (line.endsWith('date +%s.%N')) return Buffer.from(`${(Date.now() - 10_200) / 1000}\n`)
        return on.deps.adb(args)
      },
    },
  }

  const opened = await turtle(cwd, timed, 'session', 'open', '--intent', 'intents/APP-REG-I01.md')
  const id = /^session ([0-9a-f]+)/.exec(opened.out)![1]!
  await json(cwd, timed, 'verdict', '1', 'holds', 'x')
  await turtle(cwd, timed, 'session', 'close')
  const report = readFileSync(
    (await json(cwd, timed, 'session', 'report', '-s', id)).data.acceptance,
    'utf8',
  )

  assert.match(
    opened.out,
    /\ndevice time: America\/Chicago, 12- or 24-hour by its language, its clock 10\.\d s behind this machine's\n/,
  )
  const { deviceTime } = sessionFile(cwd, id)
  assert.equal(deviceTime?.timeZone, 'America/Chicago')
  assert.equal(deviceTime?.hours, null)
  assert.ok(Math.abs(deviceTime!.behindMs! - 10_200) < 300)
  assert.match(
    report,
    /- 设备的时间：时区 America\/Chicago，12 还是 24 小时制跟语言走，钟比本机慢 10\.\d s\n/,
  )
})

test('session open says which App the session verifies, its version and when it was installed, which session.json and the acceptance report keep (iter-1)', async () => {
  const cwd = project()
  write(cwd, { 'intents/APP-REG-I01.md': INTENT })
  const on = phone()
  const dumpsys = [
    `Packages:`,
    `  Package [${PKG}] (1a2b3c):`,
    '    versionCode=1120 minSdk=25 targetSdk=36',
    '    versionName=1.12.0',
    '    lastUpdateTime=2026-11-16 16:32:54',
  ].join('\n')
  const versioned: Phone = {
    ...on,
    deps: {
      ...on.deps,
      adb: async (args) =>
        args.join(' ') === `-s emulator-5554 shell dumpsys package ${PKG}`
          ? Buffer.from(dumpsys)
          : on.deps.adb(args),
    },
  }

  const opened = await turtle(
    cwd,
    versioned,
    'session',
    'open',
    '--intent',
    'intents/APP-REG-I01.md',
  )
  const id = /^session ([0-9a-f]+)/.exec(opened.out)![1]!
  const report = readFileSync(
    (await json(cwd, versioned, 'session', 'report')).data.acceptance,
    'utf8',
  )

  assert.match(
    opened.out,
    new RegExp(`^app: ${PKG} 1\\.12\\.0 \\(1120\\), installed 2026-11-16 16:32:54$`, 'm'),
  )
  assert.deepEqual(sessionFile(cwd, id).appVersion, {
    versionName: '1.12.0',
    versionCode: 1120,
    installedAt: '2026-11-16 16:32:54',
  })
  assert.match(
    report,
    new RegExp(`^- App：${PKG} 1\\.12\\.0（1120），安装于 2026-11-16 16:32:54$`, 'm'),
  )
})

test("session open --case applies the scenario of the case's md before the App starts, and session.json keeps what it changed; session close puts that back", async () => {
  const cwd = project(ON_TUNNEL)
  write(cwd, LIST_SCENARIO)
  // A person's rule, which no session touches
  await tunnel.setRule({ key: MINE, mode: 'json', json_response: { mine: true } })
  const on = phone()
  let atLaunch: string[] = []
  on.state.broken = (driver) => {
    const launch = driver.launchApp.bind(driver)
    driver.launchApp = async (...args) => {
      atLaunch = (await tunnel.listRules()).map(({ key }) => key)
      return launch(...args)
    }
  }

  const { code, data } = await json(cwd, on, 'session', 'open', '--case', 'DEMO-NET')

  assert.equal(code, 0)
  assert.deepEqual(atLaunch.sort(), [LIST_TWO, MINE])
  assert.deepEqual((await tunnel.listRules(LIST_TWO))[0]?.json_response, { count: 7 })
  const id = data.sessionId
  assert.deepEqual(data.network, {
    scenario: 'scenarios/list-two.scenario.json',
    rules: [LIST_TWO],
    from: 'case',
  })
  const { since, opened, ...network } = sessionFile(cwd, id).network!
  assert.deepEqual(network, {
    adminUrl: tunnel.adminUrl,
    scenario: 'scenarios/list-two.scenario.json',
    touched: { [LIST_TWO]: null },
    initial: 'scenarios/list-two.scenario.json',
  })
  // Where its network matchers start: tunnel's log as the session opened
  assert.equal(typeof since, 'number')
  assert.equal(opened, since)
  assert.deepEqual(transcript(cwd, id)[0]?.args, { case: 'DEMO-NET' })

  const closed = await json(cwd, on, 'session', 'close')

  assert.equal(closed.code, 0)
  assert.deepEqual(closed.data.restored, [LIST_TWO])
  assert.deepEqual(
    (await tunnel.listRules()).map(({ key }) => key),
    [MINE],
  )
  await tunnel.deleteRule(MINE)
})

test("a session is on its device's own tunnel, where net.devices gives it one: the scenario goes there, the session keeps it for its network matchers, and close puts its rules back there; the other tunnel is left as it was (stage 2)", async () => {
  const own = await startTunnel({ proxyHost: '127.0.0.1' })
  after(() => own.stop())
  const net = { adminUrl: tunnel.adminUrl, devices: { Pixel_8_API_35: own.adminUrl } }
  const cwd = project(net)
  write(cwd, LIST_SCENARIO)
  const on = phone()

  const { code, data } = await json(cwd, on, 'session', 'open', '--case', 'DEMO-NET')

  assert.equal(code, 0)
  assert.deepEqual(
    (await own.listRules()).map(({ key }) => key),
    [LIST_TWO],
  )
  assert.deepEqual(await tunnel.listRules(), [])
  assert.equal(sessionFile(cwd, data.sessionId).network?.adminUrl, own.adminUrl)
  assert.equal((await json(cwd, on, 'session', 'close')).code, 0)
  assert.deepEqual(await own.listRules(), [])

  // Without a scenario, the session still reads its device's tunnel
  write(cwd, { 'cases/DEMO-001.md': md('DEMO-001') })
  const plain = await json(cwd, on, 'session', 'open', '--case', 'DEMO-001')
  assert.equal(sessionFile(cwd, plain.data.sessionId).network?.adminUrl, own.adminUrl)
  await json(cwd, on, 'session', 'close')
})

/** The phone, and a second emulator beside it, Pixel_8_API_35_2 on emulator-5556, which adb answers
 *  for as for the first */
function phoneOfTwo(): Phone {
  const on = phone()
  on.state.listed = [...OTHERS, PIXEL, { ...PIXEL, id: 'Pixel_8_API_35_2' }]
  const second = new FakeProxy()
  const adb: Adb = (args) => {
    const line = args.join(' ')
    if (line === 'devices') {
      return Promise.resolve(Buffer.from(devices('emulator-5554 device', 'emulator-5556 device')))
    }
    if (line === '-s emulator-5556 emu avd name') {
      return Promise.resolve(Buffer.from(avdName('Pixel_8_API_35_2')))
    }
    if (args[1] !== 'emulator-5556') return on.deps.adb(args)
    return second.adb((own) => on.adb.adb(['-s', 'emulator-5554', ...own.slice(2)]))(args)
  }
  return { ...on, deps: { ...on.deps, adb } }
}

/** A session's device has the proxy of its own tunnel, the instance of the project's */
const instancePort = async () => {
  const response = await fetch(`${tunnel.adminUrl}/__admin__/instances`)
  const { instances } = (await response.json()) as {
    instances: { name: string; proxy: { port: number } }[]
  }
  return instances.find(({ name }) => name === PIXEL.id)!.proxy.port
}

test("session open points the device's proxy at its own tunnel, whatever it was, the project's tunnel's port too, before the App starts, held by the session; close puts it back as it was, and says so; a person's own on that tunnel already is left (net-no-app-change)", async () => {
  const cwd = project({ adminUrl: tunnel.adminUrl })
  const on = phone()
  const { proxy } = on.state
  proxy.global = `10.0.2.2:${tunnel.proxyPort}`
  let launchedWith: string | undefined
  on.state.broken = (driver) => {
    const launch = driver.launchApp.bind(driver)
    driver.launchApp = (...args) => {
      launchedWith = proxy.global
      return launch(...args)
    }
  }

  const opened = await json(cwd, on, 'session', 'open')
  assert.equal(opened.code, 0, JSON.stringify(opened.error))
  const own = `10.0.2.2:${await instancePort()}`
  assert.deepEqual([proxy.global, launchedWith], [own, own])
  const id = opened.data.sessionId
  assert.deepEqual(proxyHolders(PIXEL.id), [`session ${id}, open in ${cwd}`])
  const closed = await json(cwd, on, 'session', 'close')
  assert.equal(closed.data.proxyRestored, true)
  assert.equal(proxy.global, `10.0.2.2:${tunnel.proxyPort}`)
  assert.equal(existsSync(heldFile(PIXEL.id)), false)

  await turtle(cwd, on, 'session', 'open')
  const said = await turtle(cwd, on, 'session', 'close')
  assert.match(said.out, /^closed [0-9a-f]{6}, put back the device's proxy, and stopped/)

  proxy.global = own
  const set = proxy.writes.length
  await turtle(cwd, on, 'session', 'open')
  assert.equal(existsSync(heldFile(PIXEL.id)), false)
  const theirs = await json(cwd, on, 'session', 'close')
  assert.equal('proxyRestored' in theirs.data, false)
  assert.equal(proxy.writes.length, set)
})

test('two sessions on one device share its proxy: closing the first leaves it, closing the second puts it back (net-no-app-change)', async () => {
  const cwd = project({ adminUrl: tunnel.adminUrl })
  const on = phone()
  const { proxy } = on.state

  const first = await json(cwd, on, 'session', 'open')
  const second = await json(cwd, on, 'session', 'open')
  assert.equal(second.code, 0, JSON.stringify(second.error))
  const own = `10.0.2.2:${await instancePort()}`
  const one = await json(cwd, on, 'session', 'close', '-s', first.data.sessionId)
  assert.equal('proxyRestored' in one.data, false)
  assert.equal(proxy.global, own)
  const other = await json(cwd, on, 'session', 'close', '-s', second.data.sessionId)
  assert.equal(other.data.proxyRestored, true)
  assert.equal(proxy.global, ':0')
})

test("session close goes by the proxy for what it says: a phone's port that adb forwards no more, the cable out since, is not the proxy changed (net-no-app-change)", async () => {
  const cwd = project({ adminUrl: tunnel.adminUrl })
  const on = phone()
  await json(cwd, on, 'session', 'open')
  // As a phone's record has it, its port forwarded nowhere now
  const held = JSON.parse(readFileSync(heldFile(PIXEL.id), 'utf8')) as { places: object }
  const places = { 'reverse/8899': { was: null, set: '8899' }, ...held.places }
  writeFileSync(heldFile(PIXEL.id), JSON.stringify({ ...held, places }))

  const { out } = await turtle(cwd, on, 'session', 'close')

  assert.match(out, /^closed \w+, put back the device's proxy/)
  assert.equal(on.state.proxy.global, ':0')
})

test("a session whose phone's cable was out goes on through tunnel: the first call after sets the proxy the phone had put back, and says where the App's requests went meanwhile; the next says nothing of it (proxy-never-left)", async () => {
  const cwd = project({ adminUrl: tunnel.adminUrl })
  const on = phone()
  const { proxy } = on.state
  await json(cwd, on, 'session', 'open')
  // As a phone's record has it, and the phone as it is once its cable is back
  const held = JSON.parse(readFileSync(heldFile(PIXEL.id), 'utf8')) as object
  const places = {
    'reverse/8899': { was: null, set: '8899' },
    'global/http_proxy': { was: ':0', set: '127.0.0.1:8899' },
  }
  writeFileSync(heldFile(PIXEL.id), JSON.stringify({ ...held, places }))
  proxy.global = ':0'

  const first = await turtle(cwd, on, 'observe')
  assert.match(
    first.out,
    /^net: the phone's cable was out, and the phone put its own proxy back: /m,
  )
  assert.deepEqual(proxy.state, ['127.0.0.1:8899', { 8899: '8899' }])
  assert.doesNotMatch((await turtle(cwd, on, 'observe')).out, /^net: /m)

  await turtle(cwd, on, 'session', 'close')
  assert.deepEqual(proxy.state, [':0', {}])
})

test('session open that fails as the App starts puts the proxy back and keeps nothing; a close whose device went away closes the session, says the proxy is not back, with device restore, and leaves it kept (net-no-app-change)', async () => {
  const cwd = project({ adminUrl: tunnel.adminUrl })
  const on = phone()
  const { proxy } = on.state
  on.state.broken = (driver) => {
    driver.launchApp = () => Promise.reject(new Error('no such App'))
  }
  await assert.rejects(json(cwd, on, 'session', 'open'), /no such App/)
  assert.deepEqual([proxy.global, proxy.writes.length], [':0', 2])
  assert.equal(existsSync(heldFile(PIXEL.id)), false)

  on.state.broken = undefined
  const opened = await json(cwd, on, 'session', 'open')
  proxy.failing = 'settings put global http_proxy'
  const closed = await json(cwd, on, 'session', 'close')
  assert.equal(closed.code, 0)
  assert.deepEqual(
    [closed.data.proxyRestored, closed.data.proxyError],
    [false, 'adb: device offline'],
  )
  assert.notEqual(sessionFile(cwd, opened.data.sessionId).closedAt, null)
  assert.equal(proxyLeft(PIXEL.id)?.whose, 'a run or a session')

  // The next session puts it back first, and its close is as before either
  proxy.failing = undefined
  await json(cwd, on, 'session', 'open')
  proxy.failing = 'settings put global http_proxy'
  const said = await turtle(cwd, on, 'session', 'close')
  assert.match(
    said.out,
    /, but could not put back the device's proxy: adb: device offline; npx turtle device restore --project android-emu --device Pixel_8_API_35 does, once the device answers/,
  )
})

test("a session without a tunnel, none in turtle.config.ts or one that does not answer, leaves the device's proxy as it is (net-no-app-change)", async () => {
  const gone = await startTunnel({ proxyHost: '127.0.0.1' })
  await gone.stop()
  const on = phone()
  for (const net of [
    false,
    { adminUrl: gone.adminUrl },
    { adminUrl: tunnel.adminUrl, devices: { [PIXEL.id]: gone.adminUrl } },
  ]) {
    const cwd = project(net)
    const opened = await json(cwd, on, 'session', 'open')
    assert.equal(opened.code, 0, JSON.stringify(opened.error))
    assert.equal((await json(cwd, on, 'session', 'close')).code, 0)
  }
  assert.deepEqual(on.state.proxy.writes, [])
})

test("session open with no scenario, its tunnel not answering, opens with no network though a session of the directory is open on another device, as there is nothing to compare; a tunnel that refuses the device's instance says why (per-device-tunnel)", async (t) => {
  const own = await startTunnel({ proxyHost: '127.0.0.1' })
  let stopped = false
  t.after(() => (stopped ? undefined : own.stop()))
  const cwd = project({ adminUrl: own.adminUrl })
  const on = phoneOfTwo()

  const first = await json(cwd, on, 'session', 'open', '--device', 'Pixel_8_API_35_2')
  assert.equal(first.code, 0)
  await own.stop()
  stopped = true
  const second = await json(cwd, on, 'session', 'open', '--device', 'Pixel_8_API_35')

  assert.equal(second.code, 0, JSON.stringify(second.error))
  assert.equal(sessionFile(cwd, second.data.sessionId).network, null)

  // A tunnel that refuses: its words, not a session with no network
  const refusing = createHttpServer((_req, res) => {
    res.writeHead(400, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ detail: 'instances.json cannot be read' }))
  }).listen(0, '127.0.0.1')
  await new Promise((resolve) => refusing.once('listening', resolve))
  t.after(() => refusing.close())
  const at = `http://127.0.0.1:${(refusing.address() as { port: number }).port}`

  const refused = await json(project({ adminUrl: at }), phone(), 'session', 'open')

  assert.equal(refused.code, 2)
  assert.equal(refused.error.code, 'USAGE')
  assert.equal(
    refused.error.message,
    'tunnel refused POST /instances: instances.json cannot be read',
  )
})

test("a session open on one device refuses a session and a run on another device through its tunnel, before anything starts: each would get the other's rules, state and requests. On the session's own device, once it is closed, where net.devices gives the other device a tunnel of its own, or where the project's tunnel opens it an instance, they go ahead (per-device-tunnel)", async () => {
  // net.devices that gives both devices the project's tunnel: one tunnel for the two
  const both = { Pixel_8_API_35: tunnel.adminUrl, Pixel_8_API_35_2: tunnel.adminUrl }
  const cwd = project({ adminUrl: tunnel.adminUrl, devices: both })
  // A case and its ts: the run checks its devices
  const one = {
    'cases/APP-001.md': md('APP-001'),
    'tests/APP-001.test.ts':
      "import { test } from 'turtle-use'\ntest.case('APP-001', async () => {})\n",
  }
  write(cwd, one)
  const on = phoneOfTwo()
  const launched: unknown[] = []
  const launch: Launch = () => {
    launched.push(1)
    return 0
  }
  const first = await json(cwd, on, 'session', 'open', '--device', 'Pixel_8_API_35')
  assert.equal(first.code, 0)
  const id: string = first.data.sessionId
  const refused = (error: { code: string; message: string; hint: string; data: unknown }) => {
    assert.equal(error.code, 'CONFIG_INVALID')
    assert.equal(
      error.message,
      `session ${id} is open on Pixel_8_API_35, through the tunnel ${tunnel.adminUrl} that ` +
        "Pixel_8_API_35_2 goes through too: each would get the other's rules, state and requests",
    )
    assert.match(error.hint, new RegExp(`turtle session close -s ${id}`))
    assert.match(error.hint, /a tunnel of its own in net\.devices/)
    assert.deepEqual(error.data, {
      session: id,
      devices: ['Pixel_8_API_35', 'Pixel_8_API_35_2'],
      adminUrl: tunnel.adminUrl,
    })
  }

  const second = await json(cwd, on, 'session', 'open', '--device', 'Pixel_8_API_35_2')
  assert.equal(second.code, 2)
  refused(second.error)
  assert.equal(readdirSync(join(cwd, '.turtle', 'sessions')).length, 1)
  const { adb, driver } = on.deps
  await assert.rejects(
    run(
      { all: true, device: 'Pixel_8_API_35_2' },
      { launch, json: false, cwd, adb, driver: () => driver() },
    ),
    (error) => {
      assert.ok(error instanceof TurtleError, String(error))
      const { code, message, hint = '', data } = error
      refused({ code, message, hint, data })
      return true
    },
  )
  assert.deepEqual(launched, [])

  assert.equal(await runIn(cwd, on, launch, 'run', '--all', '--device', 'Pixel_8_API_35'), 0)
  assert.equal(await runIn(cwd, on, launch, 'run', '--all', '-s', id), 0)
  assert.equal(launched.length, 2)
  assert.equal((await json(cwd, on, 'session', 'close')).code, 0)
  const again = await json(cwd, on, 'session', 'open', '--device', 'Pixel_8_API_35_2')
  assert.equal(again.code, 0)
  assert.equal((await json(cwd, on, 'session', 'close')).code, 0)

  const own = await startTunnel({ proxyHost: '127.0.0.1' })
  const apart = project({ adminUrl: tunnel.adminUrl, devices: { Pixel_8_API_35_2: own.adminUrl } })
  write(apart, one)
  const each = await json(apart, on, 'session', 'open', '--device', 'Pixel_8_API_35')
  const besides = await json(apart, on, 'session', 'open', '--device', 'Pixel_8_API_35_2')
  assert.deepEqual([each.code, besides.code], [0, 0])
  assert.equal(await runIn(apart, on, launch, 'run', '--all', '--device', 'Pixel_8_API_35_2'), 0)
  for (const opened of [each, besides]) {
    assert.equal((await json(apart, on, 'session', 'close', '-s', opened.data.sessionId)).code, 0)
  }
  await own.stop()

  // The project's tunnel opens an instance for the run's device
  const instances = project({ adminUrl: tunnel.adminUrl })
  write(instances, one)
  const open = await json(instances, on, 'session', 'open', '--device', 'Pixel_8_API_35')
  assert.equal(open.code, 0)
  assert.equal(
    await runIn(instances, on, launch, 'run', '--all', '--device', 'Pixel_8_API_35_2'),
    0,
  )
  assert.equal((await json(instances, on, 'session', 'close')).code, 0)
})

test("a session on each of two devices is on the instance of the project's tunnel for its device: its scenario is its own; session open makes it the project's tunnel again, but where a session of this directory is open on the device, and says where it answers (per-device-tunnel)", async () => {
  const cwd = project({ adminUrl: tunnel.adminUrl })
  write(cwd, LIST_SCENARIO)
  const on = phoneOfTwo()
  const keys = async (url: string) =>
    ((await (await fetch(`${url}/__admin__/mocks`)).json()) as { mocks: { key: string }[] }).mocks
      .map(({ key }) => key)
      .sort()
  const open = (device: string, ...more: string[]) =>
    json(cwd, on, 'session', 'open', '--device', device, ...more)

  const one = await open('Pixel_8_API_35', '--scenario', 'scenarios/list-two.scenario.json')
  const two = await open('Pixel_8_API_35_2')

  assert.deepEqual([one.code, two.code], [0, 0])
  const [first, second] = [one.data.tunnel as string, two.data.tunnel as string]
  assert.equal(new Set([tunnel.adminUrl, first, second]).size, 3)
  assert.deepEqual(await keys(first), [LIST_TWO])
  assert.deepEqual(await keys(second), [])
  assert.deepEqual(await keys(tunnel.adminUrl), [])

  // A rule set on two's instance, and one the project's tunnel has now
  const PROJECT = 'GET:api.example.test/project'
  await fetch(`${second}/__admin__/mocks`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ key: MINE, mode: 'json', json_response: {} }),
  })
  await tunnel.setRule({ key: PROJECT, mode: 'json', json_response: {} })
  try {
    // Another session on two's device, two still open: the instance stays as two left it
    const besides = await turtle(cwd, on, 'session', 'open', '--device', 'Pixel_8_API_35_2')
    assert.equal(besides.code, 0)
    assert.match(besides.out, new RegExp(`^tunnel: ${second.replaceAll('.', '\\.')}$`, 'm'))
    assert.deepEqual(await keys(second), [MINE])
    for (const id of [one.data.sessionId, two.data.sessionId]) {
      assert.equal((await json(cwd, on, 'session', 'close', '-s', id)).code, 0)
    }
    assert.equal((await json(cwd, on, 'session', 'close')).code, 0)
    // None open on it: the project's tunnel as it is now
    const again = await open('Pixel_8_API_35_2')
    assert.equal(again.data.tunnel, second)
    assert.deepEqual(await keys(second), [PROJECT])
    assert.equal((await json(cwd, on, 'session', 'close')).code, 0)
  } finally {
    await tunnel.deleteRule(PROJECT)
  }
})

test("session close keeps that the device trusts tunnel's CA where tunnel decrypted an HTTPS request since the session opened, with or without a scenario; a session that saw none keeps nothing (ca-management)", async () => {
  process.env.XDG_CONFIG_HOME = tempDir('turtle-config-')
  const cwd = project(ON_TUNNEL)
  write(cwd, LIST_SCENARIO)
  await tunnel.decrypt('api.example.test')
  // Before any session: none of them saw it
  await tunnel.check('GET', 'https://api.example.test/mine')

  const none = phone()
  await turtle(cwd, none, 'session', 'open')
  await turtle(cwd, none, 'session', 'close')
  assert.deepEqual(seenOf('Pixel_8_API_35'), [])

  const { ca_fingerprint: fingerprint } = await tunnelHealth(tunnel.adminUrl)
  for (const open of [[], ['--case', 'DEMO-NET']]) {
    process.env.XDG_CONFIG_HOME = tempDir('turtle-config-')
    const on = phone()
    await turtle(cwd, on, 'session', 'open', ...open)
    await tunnel.check('GET', 'https://api.example.test/mine')
    const closed = await turtle(cwd, on, 'session', 'close')

    assert.equal(closed.code, 0)
    assert.deepEqual(
      seenOf('Pixel_8_API_35').map((seen) => seen.fingerprint),
      [fingerprint],
    )
  }
})

test('session open --case says what it applied; session close says it put it back', async () => {
  const cwd = project(ON_TUNNEL)
  write(cwd, LIST_SCENARIO)
  const on = phone()

  const opened = await turtle(cwd, on, 'session', 'open', '--case', 'DEMO-NET')
  const closed = await turtle(cwd, on, 'session', 'close')

  assert.equal(
    opened.out.replace(/^session [0-9a-f]{6}:/, 'session ID:'),
    'session ID: android-emu on Pixel_8_API_35 (emulator-5554)\n' +
      'app: com.example.app version unknown\n' +
      `tunnel: ${tunnel.adminUrl}\n` +
      'network: scenarios/list-two.scenario.json\n',
  )
  assert.match(
    closed.out,
    /^closed [0-9a-f]{6}, put back the rules of its scenario, put back the device's proxy, and stopped the mobilecli server turtle started\n$/,
  )
  assert.deepEqual(await tunnel.listRules(), [])
})

test('session open --case of an md without network: opens as ever, and touches no rule; the session keeps the tunnel, for its network matchers', async () => {
  const cwd = project(ON_TUNNEL)
  write(cwd, { 'cases/DEMO-001.md': md('DEMO-001') })
  const on = phone()

  const { code, data } = await json(cwd, on, 'session', 'open', '--case', 'DEMO-001')

  assert.equal(code, 0)
  assert.equal(data.network, undefined)
  const { since, opened, ...network } = sessionFile(cwd, data.sessionId).network!
  assert.deepEqual(network, {
    adminUrl: tunnel.adminUrl,
    scenario: null,
    touched: {},
    initial: null,
  })
  assert.equal(typeof since, 'number')
  assert.equal(opened, since)
  assert.deepEqual(await tunnel.listRules(), [])
  assert.deepEqual((await json(cwd, on, 'session', 'close')).data, {
    sessionId: data.sessionId,
    serverStopped: true,
    proxyRestored: true,
  })
})

test('session open --case with network: in the md and no tunnel in turtle.config.ts is CONFIG_INVALID; an md that is not there is CASE_NOT_FOUND; neither opens anything', async () => {
  const cwd = project()
  write(cwd, LIST_SCENARIO)
  const on = phone()

  const noTunnel = await json(cwd, on, 'session', 'open', '--case', 'DEMO-NET')
  const noMd = await json(cwd, on, 'session', 'open', '--case', 'DEMO-404')

  assert.deepEqual([noTunnel.code, noTunnel.error.code], [2, 'CONFIG_INVALID'])
  assert.match(
    noTunnel.error.message,
    /DEMO-NET\.md has network: scenarios\/list-two\.scenario\.json/,
  )
  assert.deepEqual([noMd.code, noMd.error.code], [2, 'CASE_NOT_FOUND'])
  assert.deepEqual(on.state.server.ensured, [])
  assert.equal(existsSync(join(cwd, '.turtle', 'sessions')), false)
})

test('session open --scenario applies a scenario file with no md before the App starts, and session close puts its rules back', async () => {
  const cwd = project(ON_TUNNEL)
  write(cwd, LIST_SCENARIO)
  const on = phone()
  let atLaunch: string[] = []
  on.state.broken = (driver) => {
    const launch = driver.launchApp.bind(driver)
    driver.launchApp = async (...args) => {
      atLaunch = (await tunnel.listRules()).map(({ key }) => key)
      return launch(...args)
    }
  }

  const opened = await turtle(
    cwd,
    on,
    'session',
    'open',
    '--scenario',
    'scenarios/list-two.scenario.json',
  )

  assert.equal(opened.code, 0)
  assert.match(opened.out, /\nnetwork: scenarios\/list-two\.scenario\.json\n$/)
  assert.deepEqual(atLaunch, [LIST_TWO])
  const id = readdirSync(join(cwd, '.turtle', 'sessions'))[0]!
  assert.deepEqual(transcript(cwd, id)[0]?.args, { scenario: 'scenarios/list-two.scenario.json' })
  const closed = await json(cwd, on, 'session', 'close')
  assert.deepEqual(closed.data.restored, [LIST_TWO])
  assert.deepEqual(await tunnel.listRules(), [])
})

test('session open takes --case or --scenario, not both; --scenario with no tunnel in turtle.config.ts is CONFIG_INVALID; neither opens anything', async () => {
  const withTunnel = project(ON_TUNNEL)
  write(withTunnel, LIST_SCENARIO)
  const noTunnel = project()
  write(noTunnel, LIST_SCENARIO)
  const on = phone()

  const both = await json(
    withTunnel,
    on,
    'session',
    'open',
    '--case',
    'DEMO-NET',
    '--scenario',
    'scenarios/list-two.scenario.json',
  )
  const without = await json(
    noTunnel,
    on,
    'session',
    'open',
    '--scenario',
    'scenarios/list-two.scenario.json',
  )

  assert.deepEqual([both.code, both.error.code], [2, 'USAGE'])
  assert.deepEqual([without.code, without.error.code], [2, 'CONFIG_INVALID'])
  assert.match(
    without.error.message,
    /--scenario scenarios\/list-two\.scenario\.json takes a tunnel/,
  )
  assert.deepEqual(on.state.server.ensured, [])
  assert.deepEqual(await tunnel.listRules(), [])
  for (const cwd of [withTunnel, noTunnel]) {
    assert.equal(existsSync(join(cwd, '.turtle', 'sessions')), false)
  }
})

test('an interrupt registry Node cannot load is CONFIG_INVALID, which says why: session open opens nothing, and a call records it', async () => {
  const broken = join(tempDir('turtle-registry-'), 'interrupts.ts')
  writeFileSync(broken, 'enum Kind { Dialog }\nexport const interrupts = [Kind.Dialog]\n')
  const cwd = project(false, broken)
  const on = phone()

  const refused = await json(cwd, on, 'session', 'open')

  assert.deepEqual([refused.code, refused.error.code], [2, 'CONFIG_INVALID'])
  assert.match(refused.error.message, /enum is not supported/)
  assert.deepEqual(on.state.server.ensured, [])
  assert.equal(existsSync(join(cwd, '.turtle', 'sessions')), false)

  // A registry that went missing once the session was open
  const { cwd: open, on: phoneOf, id } = await opened()
  const file = join(open, '.turtle', 'sessions', id, 'session.json')
  writeFileSync(
    file,
    JSON.stringify({ ...sessionFile(open, id), interrupts: join(open, 'gone.ts') }),
  )

  const observed = await json(open, phoneOf, 'observe')

  assert.deepEqual([observed.code, observed.error.code], [2, 'CONFIG_INVALID'])
  assert.equal(transcript(open, id).at(-1)?.code, 'CONFIG_INVALID')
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

test("session open on a device in another language than the project's cases is DEVICE_NOT_READY, which says both, before anything starts: no server, no connection, no App, no session", async () => {
  const cwd = project(false, REGISTRY, 'zh')
  const on = phone()

  const { code, error } = await json(cwd, on, 'session', 'open')

  assert.deepEqual([code, error.code], [4, 'DEVICE_NOT_READY'])
  assert.equal(
    error.message,
    "the cases of android-emu are written for zh, and emulator-5554's language is en-US",
  )
  assert.match(error.hint, /^turtle does not change a device's language/)
  assert.deepEqual(error.data, {
    project: 'android-emu',
    serial: 'emulator-5554',
    locale: 'zh',
    deviceLocale: 'en-US',
  })
  assert.deepEqual(on.state.server.ensured, [])
  assert.deepEqual(
    on.state.drivers.map(({ connected, calls }) => [connected, calls]),
    [[undefined, []]],
  )
  assert.equal(existsSync(join(cwd, '.turtle', 'sessions')), false)

  const en = await json(project(false, REGISTRY, 'en'), phone(), 'session', 'open')
  assert.equal(en.code, 0)
})

test("session open takes the App's own language, where it has one, over the device's: a device in zh-Hans-CN whose App shows en-US opens a project written for en, and an App of its own fr-FR stops it, said as the App's (iter-3)", async () => {
  const withApp = (tags: string) => {
    const on = phone()
    const adb = on.deps.adb
    return {
      ...on,
      deps: {
        ...on.deps,
        adb: async (args: readonly string[]) => {
          const line = args.join(' ')
          if (line.endsWith('getprop persist.sys.locale')) return Buffer.from('zh-Hans-CN\n')
          if (line.endsWith(`cmd locale get-app-locales ${PKG}`)) {
            return Buffer.from(`Locales for ${PKG} for user 0 are [${tags}]\n`)
          }
          return adb(args)
        },
      },
    }
  }

  const english = await json(project(false, REGISTRY, 'en'), withApp('en-US'), 'session', 'open')
  const french = await json(
    project(false, REGISTRY, 'en'),
    withApp('fr-FR,en-US'),
    'session',
    'open',
  )
  const none = await json(project(false, REGISTRY, 'en'), withApp(''), 'session', 'open')

  assert.equal(english.code, 0)
  assert.equal(french.error.code, 'DEVICE_NOT_READY')
  assert.equal(
    french.error.message,
    `the cases of android-emu are written for en, and ${PKG} on emulator-5554 has a language of its own, fr-FR`,
  )
  assert.equal(french.error.data.of, 'app')
  // No language of its own: the device's, zh-Hans-CN, as ever
  assert.match(none.error.message, /emulator-5554's language is zh-Hans-CN$/)
})

test('session open on a device whose language turtle cannot read, neither property set, opens the session: doctor says so', async () => {
  const cwd = project(false, REGISTRY, 'zh')
  const on = phone()
  const { adb } = on.deps
  on.deps.adb = async (args) =>
    args.join(' ') === '-s emulator-5554 shell getprop ro.product.locale'
      ? Buffer.from('\n')
      : adb(args)

  const { code, data } = await json(cwd, on, 'session', 'open')

  assert.equal(code, 0)
  assert.ok(existsSync(join(cwd, '.turtle', 'sessions', data.sessionId)))
})

test('session open: a driver that cannot reach the device is DEVICE_NOT_READY, whose hint has no session to close; mobilecli kept out of ~/.mobilecli says what it needs', async () => {
  const cwd = project()
  const on = phone()
  const refused =
    'Failed to connect to ws://localhost:12000/ws: connect ECONNREFUSED 127.0.0.1:12000'
  on.state.broken = (driver) => {
    driver.connect = async () => {
      throw new Error(refused)
    }
  }

  const { code, error } = await json(cwd, on, 'session', 'open')

  assert.deepEqual([code, error.code, error.data], [4, 'DEVICE_NOT_READY', { error: refused }])
  assert.match(error.hint, /turtle session open again/)
  assert.doesNotMatch(error.hint, /session close/)
  assert.equal(existsSync(join(cwd, '.turtle', 'sessions')), false)

  const sandboxed = phone()
  const lock = [
    'Command failed: /m/mobilecli-darwin-arm64 devices',
    'claim spawn lock: mkdir /Users/ada/.mobilecli/spawn.lock: operation not permitted',
    '',
  ].join('\n')
  sandboxed.state.broken = (driver) => {
    driver.listDevices = async () => {
      throw new Error(lock)
    }
  }

  const blocked = await json(project(), sandboxed, 'session', 'open')

  assert.deepEqual(
    [blocked.code, blocked.error.code, blocked.error.data],
    [4, 'DEVICE_NOT_READY', { error: lock }],
  )
  assert.match(blocked.error.hint, /~\/\.mobilecli/)
  assert.deepEqual(sandboxed.state.server.ensured, [])
})

test('observe: the outline with its refs and its hash, and refs.json; the same screen again is unchanged, with its refs but without the outline, unless --full', async () => {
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
  assert.match(outline, /^ *e6 textview "Messages" id=messages_title \(422,181,235,69\)$/m)
  assert.equal(refs[TITLE].code, "getByTestId('messages_title')")
  assert.deepEqual(
    JSON.parse(readFileSync(join(cwd, '.turtle', 'sessions', id, 'refs.json'), 'utf8')),
    refs,
  )
  assert.equal(sessionFile(cwd, id).hash, hash)

  const again = await json(cwd, on, 'observe')
  assert.deepEqual(again.data, { hash, unchanged: true, interrupted: [], refs, screenshot: null })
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

test("session open keeps the screen's size in session.json, and each call after it gives it to the hook rather than reading it again: a read of mobilecli's device info costs an iOS simulator's observe 0.2 s (ios-engine-tree)", async () => {
  const { cwd, on, id } = await opened()

  await json(cwd, on, 'observe')
  await json(cwd, on, 'observe')

  assert.deepEqual(sessionFile(cwd, id).screen, { width: 1080, height: 2400 })
  // The open's read, and none since: the two observes' drivers are the last two
  const reads = on.state.drivers.map(({ sizeReads }) => sizeReads)
  assert.equal(
    reads.reduce((all, one) => all + one),
    1,
  )
  assert.deepEqual(reads.slice(-2), [0, 0])
})

test('observe keeps the outline it read as evidence, once a screen: screens/outline-<hash>.txt, which the transcript names, an unchanged observe the same file (iter-2)', async () => {
  const { cwd, on, id } = await opened()

  await json(cwd, on, 'observe')
  await json(cwd, on, 'observe')
  on.state.screen = RATE_US
  on.state.afterTap = CONVERSATIONS
  await json(cwd, on, 'interrupts', 'off', 'rate-us')
  await json(cwd, on, 'observe')

  const [first, second, , third] = transcript(cwd, id).slice(1)
  assert.ok(first?.outline?.endsWith(`outline-${first.treeHash}.txt`))
  assert.equal(second?.outline, first?.outline)
  assert.notEqual(third?.outline, first?.outline)
  assert.match(readFileSync(first!.outline!, 'utf8'), /tab_cart/)
  assert.match(readFileSync(third!.outline!, 'utf8'), /"Not now"/)
  const files = readdirSync(join(cwd, '.turtle', 'sessions', id, 'screens'))
  assert.equal(files.filter((file) => file.startsWith('outline-')).length, 2)
})

test('observe of a screen with nothing to list says so, and to observe again, the same screen again too; with --json the outline is empty, and so are the refs', async () => {
  const { cwd, on } = await opened()
  // A root with nothing to say, as the tree is while the screen changes
  on.state.screen = screenOf()
  const empty = 'empty: nothing to list, the screen may be changing: observe again'
  // The hash of an outline with no lines
  const hash = 'e3b0c44298fc'

  assert.equal((await turtle(cwd, on, 'observe')).out, `${empty}\nhash: ${hash}\n`)
  assert.equal((await turtle(cwd, on, 'observe')).out, `${empty}\nhash: ${hash}\n`)
  const { data } = await json(cwd, on, 'observe', '--full')
  assert.deepEqual([data.outline, data.refs, data.hash], ['', {}, hash])
})

test("turtle interrupts lists the registry's entries; off turns one off for the session's calls after it, echoed as a case turns it off, and on turns it on again; a name the registry lacks is USAGE, and an executor's session takes none of it (iter-2)", async () => {
  const { cwd, on, id } = await opened(RATE_US)
  on.state.afterTap = CONVERSATIONS

  const listed = await turtle(cwd, on, 'interrupts')
  const off = await turtle(cwd, on, 'interrupts', 'off', 'rate-us')
  const kept = await json(cwd, on, 'observe')
  const offList = await turtle(cwd, on, 'interrupts')
  const back = await turtle(cwd, on, 'interrupts', 'on', 'rate-us')
  const closed = await json(cwd, on, 'observe')
  const wrong = await json(cwd, on, 'interrupts', 'off', 'nope')
  await json(cwd, on, 'finding', '请用户评分的弹窗')
  await turtle(cwd, on, 'session', 'close')
  const report = readFileSync(
    (await json(cwd, on, 'session', 'report', '-s', id)).data.acceptance,
    'utf8',
  )

  assert.equal(listed.out, 'rate-us  on\npromo  on\n')
  assert.equal(off.out, "interrupts.except('rate-us')\n")
  // The dialog stays, for the session to check
  assert.deepEqual(kept.data.interrupted, [])
  assert.match(kept.data.outline, /"Not now"/)
  assert.equal(offList.out, 'rate-us  off\npromo  on\n')
  assert.equal(back.out, 'rate-us handles its dialog again\n')
  assert.deepEqual(closed.data.interrupted, ['rate-us'])
  assert.equal(wrong.error.code, 'USAGE')
  assert.match(wrong.error.message, /the registry has rate-us, promo, not nope/)
  assert.deepEqual(sessionFile(cwd, id).except, [])
  assert.deepEqual(
    transcript(cwd, id)
      .filter(({ registry }) => registry)
      .map(({ registry }) => registry),
    [
      { action: 'off', name: 'rate-us' },
      { action: 'on', name: 'rate-us' },
    ],
  )
  assert.match(report, /- #3 \d\d:\d\d:\d\d 登记表的 `rate-us`：关掉，之后的调用不再处理它/)

  const executor = openExecutor(cwd, {
    project: 'android-emu',
    device: {
      id: 'Pixel_8_API_35',
      platform: 'android',
      type: 'emulator',
      serial: 'emulator-5554',
    },
    app: { bundleId: PKG, launchActivity: '.Login', snapshots: join(cwd, '.turtle', 'snapshots') },
    interrupts: REGISTRY,
    actions: 5,
  })
  const refused = await json(cwd, on, 'interrupts', '-s', executor.id)
  assert.equal(refused.error.code, 'USAGE')
  assert.match(refused.error.message, /^interrupts is not for an executor's session/)
})

test("a popup alone in the tree is said: observe's popup line, a check that found nothing under it gives the reason as its hint, and the report marks both (iter-3)", async () => {
  // The bars and a menu: what the emulator dumps with a settings screen's overflow menu open
  const window = (bounds: ViewNode['bounds'], children: ViewNode[] = []): ViewNode =>
    node({ type: 'android.widget.FrameLayout', bounds, children })
  const MENU = [
    window({ x: 0, y: 0, width: 1080, height: 74 }),
    window({ x: 569, y: 268, width: 500, height: 294 }, [
      node({ text: 'Show system', bounds: { x: 601, y: 321, width: 258, height: 63 } }),
    ]),
  ]
  const { cwd, on, id } = await opened(MENU)

  const seen = await json(cwd, on, 'observe')
  const text = await turtle(cwd, on, 'observe', '--full')
  const missed = await json(cwd, on, 'expect', 'visible', '--id', 'tab_cart', '--timeout', '100')
  on.state.screen = CONVERSATIONS
  const plain = await json(cwd, on, 'observe')
  await json(cwd, on, 'finding', '菜单挡住了列表')
  await turtle(cwd, on, 'session', 'close')
  const report = readFileSync(
    (await json(cwd, on, 'session', 'report', '-s', id)).data.acceptance,
    'utf8',
  )

  assert.deepEqual(seen.data.popup, { x: 569, y: 268, width: 500, height: 294 })
  assert.match(
    text.out,
    /\npopup: the screen's tree has a window of 500x294 at \(569,268\) alone, a popup's/,
  )
  assert.equal(missed.error.code, 'ASSERTION_FAILED')
  assert.match(missed.error.hint, /a window of 500x294 at \(569,268\) alone[\s\S]*act press BACK/)
  assert.equal(plain.data.popup, undefined)
  assert.equal(transcript(cwd, id)[3]?.popup?.width, 500)
  assert.match(
    report,
    /- #2 \d\d:\d\d:\d\d observe[^\n]*；只读得到一个弹出窗口（500×294，在 \(569,268\)），它后面的界面不在树里/,
  )
  assert.match(
    report,
    /- #4 \d\d:\d\d:\d\d `await expect[^\n]*失败（ASSERTION_FAILED）；只读得到一个弹出窗口/,
  )
})

test("on iOS, a popup alone in the tree is said with iOS's ways to close it, a tap on its close or cancel button or outside it, for iOS has no BACK: observe's popup line, and the hint of a check that found nothing under it", async () => {
  // Pond's guidelines dialog on an iPhone 16 simulator, alone in the tree but for the status bar
  const DIALOG: ViewNode[] = JSON.parse(
    readFileSync(new URL('../fixtures/trees/ios/guidelines-dialog.json', import.meta.url), 'utf8'),
  )
  const { cwd, on, ios } = iosSimulatorSession([])
  on.state.broken = (driver) => {
    driver.screenSize = { width: 393, height: 852, scale: 3 }
  }
  await json(cwd, ios, 'session', 'open')
  on.state.screen = DIALOG

  const seen = await turtle(cwd, ios, 'observe')
  const missed = await json(cwd, ios, 'expect', 'visible', '--id', 'tab_cart', '--timeout', '100')

  assert.match(
    seen.out,
    /\npopup: the screen's tree has a window of 353x237 at \(20,316\) alone, a popup's: iOS leaves what is behind it out of the tree while it is up, the App's screen too\. Close it, a tap on its close or cancel button or outside it, to reach that\n/,
  )
  assert.equal(missed.error.code, 'ASSERTION_FAILED')
  assert.match(
    missed.error.hint,
    /a window of 353x237 at \(20,316\) alone[\s\S]*a tap on its close or cancel button or outside it/,
  )
  assert.doesNotMatch(`${seen.out}${missed.error.hint}`, /BACK|Android/)
})

test("under a popup, a check that found its element and failed on it keeps its own failure, with no popup hint; the system's dialog for the App frozen, over the App's window as Android 15 has it, is no popup: the app: line alone says what to do (iter-3, review 7)", async () => {
  const window = (bounds: ViewNode['bounds'], children: ViewNode[] = []): ViewNode =>
    node({ type: 'android.widget.FrameLayout', bounds, children })
  const MENU = [
    window({ x: 569, y: 268, width: 500, height: 294 }, [
      node({ text: 'Show system', bounds: { x: 601, y: 321, width: 258, height: 63 } }),
    ]),
  ]
  const { cwd, on } = await opened(MENU)

  const matched = await json(
    cwd,
    on,
    'expect',
    'text',
    '--text',
    'Show system',
    'Hide system',
    '--timeout',
    '100',
  )
  on.state.screen = systemDialog()
  const frozen = await turtle(cwd, on, 'observe')

  assert.equal(matched.error.data.kind, 'mismatch')
  assert.equal(matched.error.hint, undefined)
  assert.doesNotMatch(frozen.out, /^popup:/m)
  assert.match(frozen.out, /^app: APP_NOT_RESPONDING/m)
})

test('observe handles the interrupts it finds, says which, and outlines the screen behind them', async () => {
  const { cwd, on, id } = await opened(RATE_US)
  on.state.afterTap = CONVERSATIONS

  const { data } = await json(cwd, on, 'observe')

  assert.deepEqual(data.interrupted, ['rate-us'])
  assert.doesNotMatch(data.outline, /Not now/)
  assert.equal(data.refs[CART_TAB].code, "getByTestId('tab_cart')")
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
    'e4',
    '--screenshot',
    'shots/screen.png',
  )

  assert.equal(
    data.outline,
    [
      'e1 framelayout id=messages_top_bar (0,132,1080,168)',
      '  e2 imagebutton label="Help" clickable (42,163,105,105)',
      '  e3 textview "Messages" id=messages_title (422,181,235,69)',
      '  e4 imagebutton label="New message" id=messages_new disabled clickable (933,163,105,105)',
    ].join('\n'),
  )
  assert.equal(data.screenshot, shot)
  assert.deepEqual(readFileSync(shot), Buffer.from('png'))
})

test("observe --screenshot with no path saves it in the session's screens/; at a path outside the project, a copy goes there too, which the transcript keeps (iter-1)", async () => {
  const { cwd, on, id } = await opened()
  const screens = join(cwd, '.turtle', 'sessions', id, 'screens')

  const bare = await json(cwd, on, 'observe', '--screenshot', '--full')
  const last = await json(cwd, on, 'observe', '--full', '--screenshot')
  const outside = join(tempDir('turtle-shot-'), 'screen.png')
  const away = await json(cwd, on, 'observe', '--screenshot', outside)

  for (const { data } of [bare, last]) {
    assert.equal(dirname(data.screenshot), screens)
    assert.deepEqual(readFileSync(data.screenshot), Buffer.from('png'))
  }
  assert.deepEqual(readFileSync(outside), Buffer.from('png'))
  assert.equal(dirname(away.data.screenshot), screens)
  assert.match(away.data.screenshot, /-screen\.png$/)
  assert.deepEqual(readFileSync(away.data.screenshot), Buffer.from('png'))
  assert.equal(transcript(cwd, id).at(-1)!.screenshot, away.data.screenshot)
})

test('an observe whose screenshot cannot be saved changes nothing: the refs and the hash stay the last observe’s, so the next one sends its outline', async () => {
  const { cwd, on, id } = await opened()
  await json(cwd, on, 'observe')
  const refs = join(cwd, '.turtle', 'sessions', id, 'refs.json')
  const before = { refs: readFileSync(refs, 'utf8'), hash: sessionFile(cwd, id).hash }
  on.state.screen = screenOf(node({ text: 'Settings', identifier: 'com.example:id/title' }))
  // A file where the screenshot's directory would be
  writeFileSync(join(cwd, 'shots'), '')

  await assert.rejects(turtle(cwd, on, 'observe', '--screenshot', 'shots/screen.png'))

  assert.deepEqual({ refs: readFileSync(refs, 'utf8'), hash: sessionFile(cwd, id).hash }, before)
  const { data } = await json(cwd, on, 'observe')
  assert.equal(data.unchanged, false)
  assert.match(data.outline, /Settings/)
})

test("act tap: the ref's locator, rebuilt, taps through the façade, and the call echoes its line of code, which the transcript keeps with the action and the locator, structured", async () => {
  const { cwd, on, id } = await opened()
  const { hash } = (await json(cwd, on, 'observe')).data

  const { code, data } = await json(cwd, on, 'act', 'tap', CART_TAB)

  assert.equal(code, 0)
  assert.deepEqual(data, {
    code: "await screen.getByTestId('tab_cart').tap()",
    ambiguous: false,
    interrupted: [],
  })
  // At the center of the tab
  assert.deepEqual(on.state.drivers.at(-1)?.calls, [['tap', 747, 2257], ['disconnect']])
  assert.deepEqual(timeless(transcript(cwd, id).at(-1)!), {
    session: id,
    op: 'act',
    args: { action: 'tap', ref: CART_TAB },
    ok: true,
    code: null,
    treeHash: hash,
    interrupts: [],
    act: {
      action: 'tap',
      locator: [{ testId: 'tab_cart' }],
      code: "await screen.getByTestId('tab_cart').tap()",
    },
  })
  assert.equal(
    (await turtle(cwd, on, 'act', 'tap', CART_TAB)).out,
    "await screen.getByTestId('tab_cart').tap()\n",
  )
})

test("each call ends with its number, its line in the transcript, which --cite takes: the text's last line, call in the data, and in a failure's data (iter-2)", async () => {
  const { cwd, on, id } = await opened()

  const seen = await turtle(cwd, on, 'observe')
  const tapped = await turtle(cwd, on, 'act', 'tap', CART_TAB)
  const listed = await json(cwd, on, 'observe')
  const failed = await json(cwd, on, 'expect', 'visible', '--text', 'Nobody', '--timeout', '100')
  const closed = await turtle(cwd, on, 'session', 'close')

  assert.deepEqual([seen.no, tapped.no, listed.call, failed.call, closed.no], [2, 3, 4, 5, 6])
  assert.equal(failed.error.code, 'ASSERTION_FAILED')
  assert.deepEqual(
    transcript(cwd, id).map(({ op }, i) => [i + 1, op]),
    [
      [1, 'open'],
      [2, 'observe'],
      [3, 'act'],
      [4, 'observe'],
      [5, 'expect'],
      [6, 'close'],
    ],
  )
  // The number is the text's last line, after what the call said
  const raw = await turtle(cwd, on, 'session', 'list')
  assert.equal(raw.no, undefined)
})

test('act tap --at x,y taps that place on the element, echoed as tap({ position }); a tap of a center a clickable child covers says so, covered:, and --at goes with tap alone, never with an executor (iter-3)', async () => {
  const more = node({
    identifier: `${PKG}:id/more`,
    text: 'More',
    bounds: { x: 480, y: 1060, width: 120, height: 80 },
    raw: { clickable: true },
  })
  const card = node({
    identifier: `${PKG}:id/card`,
    bounds: { x: 0, y: 1000, width: 1080, height: 200 },
    raw: { clickable: true },
    children: [more],
  })
  const { cwd, on, id } = await opened(screenOf(card))
  const act = (...argv: string[]) => json(cwd, on, 'act', ...argv)

  const centered = await turtle(cwd, on, 'act', 'tap', '--id', 'card')
  const aside = await act('tap', '--id', 'card', '--at', '0.1,0.5')
  const asideText = await turtle(cwd, on, 'act', 'tap', '--id', 'card', '--at', '0.1,0.5')
  const taps = on.state.drivers.flatMap(({ calls }) => calls.filter(([method]) => method === 'tap'))
  const bad = await act('tap', '--id', 'card', '--at', '1.5,0')
  const filled = await act('fill', '--id', 'card', 'x', '--at', '0.1,0.5')

  assert.match(
    centered.out,
    /^covered: the center of getByTestId\('card'\) is on "More" \(480,1060,120,80\), a clickable child, which took the tap: --at x,y taps another part of the element$/m,
  )
  assert.equal(
    aside.data.code,
    "await screen.getByTestId('card').tap({ position: { x: 0.1, y: 0.5 } })",
  )
  assert.doesNotMatch(asideText.out, /covered:/)
  // The card's center, (540,1100), then a tenth of its width in, half its height down, twice
  assert.deepEqual(taps, [
    ['tap', 540, 1100],
    ['tap', 108, 1100],
    ['tap', 108, 1100],
  ])
  assert.deepEqual(transcript(cwd, id)[2]?.act?.position, { x: 0.1, y: 0.5 })
  assert.deepEqual([bad.error.code, filled.error.code], ['USAGE', 'USAGE'])
  assert.equal(filled.error.message, 'act fill takes no --at: tap does')

  const executor = openExecutor(cwd, {
    project: 'android-emu',
    device: {
      id: 'Pixel_8_API_35',
      platform: 'android',
      type: 'emulator',
      serial: 'emulator-5554',
    },
    app: { bundleId: PKG, launchActivity: '.Login', snapshots: join(cwd, '.turtle', 'snapshots') },
    interrupts: REGISTRY,
    actions: 5,
  })
  // On a ref the executor's own observe gave
  const seen = await turtle(cwd, on, 'observe', '-s', executor.id)
  const ref = /^\s*(e\d+) .*id=card/m.exec(seen.out)?.[1]
  assert.ok(ref, seen.out)
  for (const argv of [
    ['tap', ref!, '--at', '0.1,0.5'],
    ['tap', ref!, '--times', '2'],
    ['tap', ref!, '--times', '2', '--interval', '50'],
    ['swipe', ref!, 'left', '--distance', '0.8'],
    ['swipe', ref!, 'left', '--duration', '150'],
  ]) {
    const refused = await json(cwd, on, 'act', '-s', executor.id, ...argv)
    assert.equal(refused.error.code, 'USAGE', argv.join(' '))
    assert.match(refused.error.message, /none of a gesture's options/)
  }
})

test('act swipe <target> <direction> --distance share --duration ms swipes that share of the element, centered on it, that fast, echoed as swipe(direction, { distance, duration }); both need an element, and go with swipe alone (iter-3)', async () => {
  const carousel = node({
    identifier: `${PKG}:id/carousel`,
    bounds: { x: 84, y: 800, width: 912, height: 600 },
  })
  const { cwd, on, id } = await opened(screenOf(carousel))
  const act = (...argv: string[]) => json(cwd, on, 'act', ...argv)

  const swiped = await act(
    'swipe',
    '--id',
    'carousel',
    'left',
    '--distance',
    '0.8',
    '--duration',
    '150',
  )
  const swipes = on.state.drivers.flatMap(({ calls }) =>
    calls.filter(([method]) => method === 'swipe'),
  )
  const screenWide = await act('swipe', 'left', '--distance', '0.8')
  const tapped = await act('tap', '--id', 'carousel', '--duration', '150')
  const word = await act('swipe', '--id', 'carousel', 'left', '--distance', 'most')

  assert.equal(
    swiped.data.code,
    "await screen.getByTestId('carousel').swipe('left', { distance: 0.8, duration: 150 })",
  )
  // 0.8 of 912 is 730, from 365 right of the center, (540,1100), to 365 left of it
  assert.deepEqual(swipes, [
    ['swipe', 'left', { startX: 905, startY: 1100, distance: 730, duration: 150 }],
  ])
  assert.deepEqual(
    [transcript(cwd, id)[1]?.act?.distance, transcript(cwd, id)[1]?.act?.duration],
    [0.8, 150],
  )
  assert.deepEqual(
    [screenWide.error.code, tapped.error.code, word.error.code],
    ['USAGE', 'USAGE', 'USAGE'],
  )
  assert.equal(
    screenWide.error.message,
    "act swipe --distance is for an element's swipe: give its ref, --id or --text",
  )
})

test('act tap <target> --times n --interval ms taps it that many times at the one place, echoed as tap({ times, interval }); they go with tap alone (iter-3)', async () => {
  const { cwd, on, id } = await opened()
  const act = (...argv: string[]) => json(cwd, on, 'act', ...argv)

  const tapped = await act('tap', '--id', 'tab_cart', '--times', '3', '--interval', '50')
  const taps = on.state.drivers.flatMap(({ calls }) => calls.filter(([method]) => method === 'tap'))
  const swiped = await act('swipe', '--id', 'tab_cart', 'left', '--times', '2')
  const none = await act('tap', '--id', 'tab_cart', '--times', '0')

  assert.equal(
    tapped.data.code,
    "await screen.getByTestId('tab_cart').tap({ times: 3, interval: 50 })",
  )
  // At the middle of the tab, (643,2177) 208 by 160
  assert.deepEqual(taps, [
    ['tap', 747, 2257],
    ['tap', 747, 2257],
    ['tap', 747, 2257],
  ])
  assert.deepEqual(
    [transcript(cwd, id)[1]?.act?.times, transcript(cwd, id)[1]?.act?.interval],
    [3, 50],
  )
  assert.deepEqual([swiped.error.code, none.error.code], ['USAGE', 'USAGE'])
  assert.equal(swiped.error.message, 'act swipe takes no --times: tap does')
})

test("act takes the numbers of a gesture as the tool table declares them, numbers, as well as the command line's text (iter-3, review 4)", async () => {
  const { cwd, on, id } = await opened()

  const tapped = await actOp(
    { sessionId: id, action: 'tap', id: 'tab_cart', times: 2, interval: 0 },
    { cwd, ...on.deps },
  )
  const swiped = await actOp(
    {
      sessionId: id,
      action: 'swipe',
      id: 'messages_list',
      direction: 'left',
      distance: 0.5,
      duration: 100,
    },
    { cwd, ...on.deps },
  )

  assert.match(tapped.text, /tap\(\{ times: 2, interval: 0 \}\)/)
  assert.match(swiped.text, /swipe\('left', \{ distance: 0\.5, duration: 100 \}\)/)
})

test('act launch --resume brings the App back to the front as it was, echoed as app.launch({ resume: true }); it goes with launch alone, and not with --snapshot (iter-3)', async () => {
  const { cwd, on, id } = await opened()
  const act = (...argv: string[]) => json(cwd, on, 'act', ...argv)

  const resumed = await act('launch', '--resume')
  // The act's own driver: the open before it launched the App cold
  const calls = on.state.drivers.at(-1)!.calls.map(([method]) => method)
  const both = await act('launch', '--resume', '--snapshot', 'logged-in')
  const tapped = await act('tap', '--id', 'tab_cart', '--resume')

  assert.equal(resumed.data.code, 'await app.launch({ resume: true })')
  assert.equal(calls.includes('terminateApp'), false)
  assert.equal(calls.includes('launchApp'), true)
  assert.equal(transcript(cwd, id)[1]?.act?.resume, true)
  assert.deepEqual([both.error.code, tapped.error.code], ['USAGE', 'USAGE'])
  assert.equal(
    both.error.message,
    'act launch takes --snapshot or --resume: a snapshot is put back with the App stopped',
  )
  assert.equal(tapped.error.message, 'act tap takes no --resume: launch does')
})

test('expect above|below|leftOf|rightOf|inside <A> <B> checks where A is against B, B a ref, id=testID or text=text, echoed as toBeAbove(screen.…); expect size <A> --min-width dp --min-height dp checks its size in dp; a B of no such form, or a size with neither, is USAGE (iter-3)', async () => {
  const { cwd, on } = await opened()
  await json(cwd, on, 'observe')
  const expect = (...argv: string[]) => json(cwd, on, 'expect', ...argv)

  const above = await expect('above', TITLE, 'id=tab_cart')
  const below = await expect('below', '--id', 'tab_cart', TITLE)
  const wide = await expect('size', '--id', 'messages_search', '--min-width', '44')
  // 126 px high is 48 dp
  const high = await expect(
    'size',
    '--id',
    'messages_search',
    '--min-height',
    '80',
    '--timeout',
    '50',
  )
  const bare = await expect('above', TITLE, 'tab_cart')
  const none = await expect('size', '--id', 'messages_search')
  const stray = await expect('text', TITLE, 'Messages', '--min-width', '44')

  assert.equal(
    above.data.code,
    "await expect(screen.getByTestId('messages_title')).toBeAbove(screen.getByTestId('tab_cart'))",
  )
  assert.equal(
    below.data.code,
    "await expect(screen.getByTestId('tab_cart')).toBeBelow(screen.getByTestId('messages_title'))",
  )
  assert.equal(
    wide.data.code,
    "await expect(screen.getByTestId('messages_search')).toHaveSize({ minWidth: 44 })",
  )
  assert.equal(high.error.code, 'ASSERTION_FAILED')
  assert.equal(high.error.data.actual, '227.4 by 48 dp, 597 by 126 px')
  assert.deepEqual(
    [bare.error.code, none.error.code, stray.error.code],
    ['USAGE', 'USAGE', 'USAGE'],
  )
  assert.equal(
    bare.error.message,
    'expect above takes the other element as a ref, id=testID or text=text, not tab_cart',
  )
})

test('expect texts <list> \'["A",…]\' --item id=testID reads the list to its end and is echoed as toHaveTexts(…, { item }); without --item, with --timeout, or with a value that is no JSON array of strings, it is USAGE, and --item goes with texts alone (stage 2)', async () => {
  const list = (items: [string, number][]) =>
    screenOf(
      node({
        type: 'androidx.recyclerview.widget.RecyclerView',
        identifier: 'com.example.app:id/list',
        bounds: { x: 0, y: 0, width: 1080, height: 1000 },
        children: items.map(([text, y]) =>
          node({
            identifier: 'com.example.app:id/name',
            text,
            bounds: { x: 40, y, width: 500, height: 40 },
          }),
        ),
      }),
    )
  const screens: [string, number][][] = [
    [
      ['A', 100],
      ['B', 300],
      ['C', 500],
    ],
    [
      ['B', 100],
      ['C', 300],
      ['D', 500],
    ],
  ]
  const { cwd, on } = await opened(list(screens[0]!))
  on.state.broken = (driver) => {
    let shown = 0
    driver.onSwipe = () => {
      shown = Math.min(shown + 1, screens.length - 1)
      on.state.screen = list(screens[shown]!)
      driver.show(on.state.screen)
    }
  }
  const expect = (...argv: string[]) => json(cwd, on, 'expect', ...argv)

  const held = await expect('texts', '--id', 'list', '["A","B","C","D"]', '--item', 'id=name')

  assert.equal(held.code, 0)
  assert.equal(
    held.data.code,
    "await expect(screen.getByTestId('list')).toHaveTexts(['A', 'B', 'C', 'D'], { item: screen.getByTestId('name') })",
  )
  for (const argv of [
    ['texts', '--id', 'list', '["A"]'],
    ['texts', '--id', 'list', '["A"]', '--item', 'id=name', '--timeout', '100'],
    ['texts', '--id', 'list', 'A,B', '--item', 'id=name'],
    ['texts', '--id', 'list', '[1,2]', '--item', 'id=name'],
    ['visible', '--id', 'list', '--item', 'id=name'],
    // An item's ref or text finds that item alone (final review)
    ['texts', '--id', 'list', '["A"]', '--item', 'e1'],
    ['texts', '--id', 'list', '["A"]', '--item', 'text=A'],
  ]) {
    assert.equal((await expect(...argv)).error?.code, 'USAGE', argv.join(' '))
  }
  // What --item takes is said as it is taken: an id alone
  const bare = await expect('texts', '--id', 'list', '["A"]')
  assert.match(bare.error.message, /takes --item: the id each item's text has, id=testID$/)
  // Neither a matcher nor --ai, which takes its place
  const none = await expect()
  assert.deepEqual(
    [none.error.code, none.error.message],
    ['USAGE', 'expect takes a matcher, or --ai and its question'],
  )
})

test("expect attribute of an attribute the element does not have fails with the ones it has, in its hint and its data, and what Android's names are (iter-3)", async () => {
  const { cwd, on } = await opened()

  const { error } = await json(
    cwd,
    on,
    'expect',
    'attribute',
    '--id',
    'messages_search',
    'x',
    '--attribute',
    'nope',
    '--timeout',
    '50',
  )

  assert.equal(error.code, 'ASSERTION_FAILED')
  // What mobilecli gave the search field
  assert.deepEqual(error.data.attributes, [
    'clickable',
    'identifier',
    'placeholder',
    'rect',
    'ref',
    'text',
    'type',
  ])
  assert.match(
    error.hint,
    /^It has no nope: it has clickable, identifier, placeholder, rect, ref, text, type\. On Android, label is its content-desc/,
  )
})

test('act takes --id or --text in place of a ref, as expect does: an element no observe has seen, echoed by its locator; one of the three, and none for an action on no element (iter-2)', async () => {
  const { cwd, on, id } = await opened()
  const act = (...argv: string[]) => json(cwd, on, 'act', ...argv)

  const tapped = await act('tap', '--id', 'tab_cart')
  const taps = on.state.drivers.at(-1)!.calls.filter(([method]) => method === 'tap')
  const filled = await act('fill', '--id', 'messages_search', "it's me")
  const swiped = await act('swipe', '--id', 'messages_list', 'left')
  const byText = await act('tap', '--text', 'Owen Kessler')
  const two = await act('tap', '--id', 'messages_row_reply')
  const both = await act('tap', TITLE, '--id', 'tab_cart')
  const pressed = await act('press', 'HOME', '--id', 'tab_cart')

  assert.deepEqual(
    [tapped.data.code, filled.data.code, swiped.data.code, byText.data.code],
    [
      "await screen.getByTestId('tab_cart').tap()",
      "await screen.getByTestId('messages_search').fill('it\\'s me')",
      "await screen.getByTestId('messages_list').swipe('left')",
      "await screen.getByText('Owen Kessler').tap()",
    ],
  )
  // At the middle of the tab, (643,2177) 208 by 160
  assert.deepEqual(taps, [['tap', 747, 2257]])
  assert.equal(two.error.code, 'AMBIGUOUS_LOCATOR')
  assert.deepEqual([both.error.code, pressed.error.code], ['USAGE', 'USAGE'])
  assert.deepEqual(transcript(cwd, id)[1]?.act, {
    action: 'tap',
    id: 'tab_cart',
    code: "await screen.getByTestId('tab_cart').tap()",
  })
  assert.equal(transcript(cwd, id)[4]?.act?.byText, 'Owen Kessler')

  // An executor's act is cached by its ref's locator, which --id and --text have none of
  const executor = openExecutor(cwd, {
    project: 'android-emu',
    device: {
      id: 'Pixel_8_API_35',
      platform: 'android',
      type: 'emulator',
      serial: 'emulator-5554',
    },
    app: { bundleId: PKG, launchActivity: '.Login', snapshots: join(cwd, '.turtle', 'snapshots') },
    interrupts: REGISTRY,
    actions: 5,
  })
  const refused = await json(cwd, on, 'act', '-s', executor.id, 'tap', '--id', 'tab_cart')
  assert.equal(refused.error.code, 'USAGE')
  assert.match(refused.error.message, /acts on refs/)
})

test('act echoes each action as the case writes it', async () => {
  const { cwd, on } = await opened()
  await json(cwd, on, 'observe')
  const echo = async (...argv: string[]) => (await json(cwd, on, 'act', ...argv)).data.code

  assert.equal(
    await echo('fill', 'e8', "it's me"),
    "await screen.getByTestId('messages_search').fill('it\\'s me')",
  )
  assert.equal(await echo('swipe', 'up'), "await screen.swipe('up')")
  assert.equal(
    await echo('swipe', 'e26', 'left'),
    "await screen.getByTestId('messages_list').swipe('left')",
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
      ['swipe', 'left', { startX: 540, startY: 1402 }],
      ['pressButton', 'HOME'],
      ['pressButton', 'BACK'],
      ['launchApp', PKG, { activity: '.Login', noWaitAfter: true }],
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

  const { code, ok, error } = await json(cwd, on, 'act', 'tap', CART_TAB)
  const text = await turtle(cwd, on, 'act', 'tap', CART_TAB)

  assert.deepEqual([code, ok, error.code], [1, false, 'ASSERTION_FAILED'])
  assert.equal(error.message, "getByTestId('tab_cart').tap(): no matching element after 5000 ms")
  assert.match(error.hint, /observe again/)
  assert.deepEqual([error.data.kind, error.data.action], ['not-found', 'tap'])
  assert.equal(text.code, 1)
  assert.match(text.err, /^ASSERTION_FAILED: getByTestId\('tab_cart'\)\.tap\(\): no matching /)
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

  const { data } = await json(cwd, on, 'act', 'tap', REPLY)
  const text = await turtle(cwd, on, 'act', 'tap', REPLY)

  assert.deepEqual(
    [data.code, data.ambiguous],
    ["await screen.getByTestId('messages_row_reply').nth(0).tap()", true],
  )
  assert.match(
    text.out,
    /^await screen\.getByTestId\('messages_row_reply'\)\.nth\(0\)\.tap\(\)\nambiguous: /,
  )
})

test('a ref the last observe did not give is STALE_REF: recorded, and no device is reached', async () => {
  const { cwd, on, id } = await opened()
  const before = on.state.drivers.length

  for (const argv of [
    ['act', 'tap', CART_TAB],
    ['expect', 'visible', CART_TAB],
    ['observe', '--scope', CART_TAB],
    ['screenshot', '--scope', CART_TAB],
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
  assert.equal((await json(cwd, on, 'act', 'tap', CART_TAB)).error.code, 'STALE_REF')
})

test('a device that stops answering mid-call is DEVICE_NOT_READY, with what the driver said, recorded, and its hint starts a new session', async () => {
  const { cwd, on, id } = await opened()
  const said = 'RPC call "device.dump.ui" timed out after 30000ms'
  on.state.broken = (driver) => {
    driver.getViewHierarchy = async () => {
      throw new Error(said)
    }
  }

  const { code, error } = await json(cwd, on, 'observe')
  const text = await turtle(cwd, on, 'observe')

  assert.deepEqual([code, error.code, error.data], [4, 'DEVICE_NOT_READY', { error: said }])
  assert.match(error.hint, new RegExp(`^turtle session close -s ${id}, then turtle session open`))
  assert.equal(text.code, 4)
  assert.match(text.err, /^DEVICE_NOT_READY: /)
  assert.doesNotMatch(text.err, /^\s+at /m)
  assert.deepEqual(
    transcript(cwd, id)
      .slice(-2)
      .map(({ op, ok, code }) => [op, ok, code]),
    [
      ['observe', false, 'DEVICE_NOT_READY'],
      ['observe', false, 'DEVICE_NOT_READY'],
    ],
  )
})

test('a dump that fails as the device goes offline is DEVICE_NOT_READY, which adb tells: with the device online, the same failure is thrown as it is (iter-1)', async () => {
  const { cwd, on, id } = await opened()
  const said =
    'failed to dump UI from device emulator-5554: failed to get view tree dump: uiautomator dump: exit status 255'
  on.state.broken = (driver) => {
    driver.getViewHierarchy = async () => {
      throw new Error(said)
    }
  }
  const gone = (answer: string | Error): Phone => ({
    ...on,
    deps: {
      ...on.deps,
      adb: async (args) =>
        args.join(' ') === '-s emulator-5554 get-state'
          ? typeof answer === 'string'
            ? Buffer.from(answer)
            : Promise.reject(answer)
          : on.deps.adb(args),
    },
  })

  const offline = await json(cwd, gone('offline\n'), 'observe')
  const missing = await json(
    cwd,
    gone(new Error("error: device 'emulator-5554' not found")),
    'observe',
  )
  const text = await turtle(cwd, gone('offline\n'), 'observe')

  assert.deepEqual(
    [offline.code, offline.error.code, offline.error.data],
    [4, 'DEVICE_NOT_READY', { error: said, state: 'offline' }],
  )
  assert.match(offline.error.message, /^device emulator-5554 is not online: offline$/)
  assert.match(
    offline.error.hint,
    new RegExp(`turtle session close -s ${id}, then turtle session open`),
  )
  assert.equal(missing.error.code, 'DEVICE_NOT_READY')
  assert.match(missing.error.message, /not found/)
  assert.match(text.err, /^DEVICE_NOT_READY: /)
  assert.doesNotMatch(text.err, /^\s+at /m)
  assert.equal(transcript(cwd, id).at(-1)!.code, 'DEVICE_NOT_READY')

  await assert.rejects(json(cwd, on, 'observe'), { message: said })
})

test('on an iOS simulator, a call that fails with the simulator shut down is DEVICE_NOT_READY, which simctl tells, with simctl boot to run: not "the agent is not installed", which mobilecli says of it. With the simulator booted, the failure is thrown as it is (ios-driver-errors)', async () => {
  const udid = '1A2B3C4D-0000-4000-8000-000000000001'
  const cwd = tempDir('turtle-session-')
  const turtle = {
    cases: join(cwd, 'cases'),
    runs: join(cwd, 'runs'),
    snapshots: join(cwd, '.turtle', 'snapshots'),
    interrupts: REGISTRY,
    net: false,
    projects: { 'ios-sim': {} },
  }
  const use = `{ platform: 'ios', deviceType: 'simulator', deviceId: '${udid}', bundleId: '${PKG}', autoAppLaunch: false }`
  writeFileSync(join(cwd, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(
    join(cwd, 'turtle.config.ts'),
    `export default { testDir: ${JSON.stringify(join(cwd, 'tests'))}, metadata: { turtle: ${JSON.stringify(turtle)} }, projects: [{ name: 'ios-sim', use: ${use} }] }\n`,
  )
  const on = phone()
  on.state.listed = [
    { id: udid, name: 'iPhone 16', platform: 'ios', type: 'simulator', state: 'online' },
  ]
  const asked: string[] = []
  // The App on the simulator: simctl launches it, which brings it to the front, and its bundle
  // says its version (ios-app-snapshot)
  const sim = fakeSimulator()
  const { exec } = fakeExec(sim, {
    [`xcrun simctl get_app_container ${udid} ${PKG} app`]: `${sim.app}\n`,
  })
  const simulatorIn = (state: string): Phone => ({
    ...on,
    deps: {
      ...on.deps,
      run: (file: string, args: string[]) => {
        asked.push([file, ...args].join(' '))
        const devices = { 'iOS-18-3': [{ udid, state, name: 'iPhone 16' }] }
        return { status: 0, stdout: JSON.stringify({ devices }) }
      },
      exec: async (file: string, args: readonly string[], input?: string) => {
        const said = await exec(file, args, input)
        if (args[1] === 'launch') on.state.drivers.at(-1)!.bringToFront(PKG)
        return said
      },
    },
  })
  const opened = await json(cwd, simulatorIn('Booted'), 'session', 'open')
  const { data } = opened
  assert.deepEqual([data.appVersion.versionName, data.appVersion.versionCode], ['2.11.0', '1130'])
  asked.length = 0
  const id = data.sessionId as string
  // What mobilecli said of a dump on a simulator shut down is not known: one deviceNotReady does
  // not know of, as it would be
  const said = `failed to dump UI from device ${udid}: device not booted`
  on.state.broken = (driver) => {
    driver.getViewHierarchy = async () => {
      throw new Error(said)
    }
  }
  const simulator = simulatorIn
  const down = await json(cwd, simulator('Shutdown'), 'observe')

  assert.deepEqual(
    [down.code, down.error.code, down.error.message, down.error.data],
    [
      4,
      'DEVICE_NOT_READY',
      `simulator ${udid} is not booted: Shutdown`,
      { error: said, state: 'Shutdown' },
    ],
  )
  assert.match(
    down.error.hint,
    new RegExp(
      `^Boot it, with xcrun simctl boot ${udid} or in Xcode's Simulator, then turtle session close -s ${id}, then turtle session open`,
    ),
  )
  assert.deepEqual(asked, ['xcrun simctl list devices --json'])
  await assert.rejects(json(cwd, simulator('Booted'), 'observe'), { message: said })
})

/** A session's project on an iOS simulator, with the project's locale and the case DEMO-SET with
 *  `settings`; the simulator's global defaults, its log and what is in front, which the test
 *  changes (ios-logs-locale-settings) */
function iosSimulatorSession(settings: string[], net: { adminUrl: string } | false = false) {
  const udid = '1A2B3C4D-0000-4000-8000-000000000002'
  const cwd = tempDir('turtle-session-')
  const turtle = {
    cases: join(cwd, 'cases'),
    runs: join(cwd, 'runs'),
    snapshots: join(cwd, '.turtle', 'snapshots'),
    interrupts: REGISTRY,
    net,
    projects: { 'ios-sim': { locale: 'fr-FR' } },
  }
  const use = `{ platform: 'ios', deviceType: 'simulator', deviceId: '${udid}', bundleId: '${PKG}', autoAppLaunch: false }`
  writeFileSync(join(cwd, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(
    join(cwd, 'turtle.config.ts'),
    `export default { testDir: ${JSON.stringify(join(cwd, 'tests'))}, metadata: { turtle: ${JSON.stringify(turtle)} }, projects: [{ name: 'ios-sim', use: ${use} }] }\n`,
  )
  write(cwd, {
    'cases/DEMO-SET.md': md('DEMO-SET').replace(
      '---\n## 步骤',
      ['settings:', ...settings.map((line) => `  ${line}`), '---\n## 步骤'].join('\n'),
    ),
  })
  const on = phone()
  on.state.listed = [
    { id: udid, name: 'iPhone 16', platform: 'ios', type: 'simulator', state: 'online' },
  ]
  const sim = fakeSimulator()
  const state = {
    global: { AppleLanguages: '(\n    "en-US"\n)' } as Record<string, string>,
    log: '',
    running: true,
    launches: [] as { line: string; env?: Record<string, string> }[],
    lines: [] as string[],
  }
  const { exec } = fakeExec(sim, {
    [`xcrun simctl get_app_container ${udid} ${PKG} app`]: `${sim.app}\n`,
  })
  const ios: Phone = {
    ...on,
    deps: {
      ...on.deps,
      run: () => {
        const devices = { 'iOS-18-3': [{ udid, state: 'Booted', name: 'iPhone 16' }] }
        return { status: 0, stdout: JSON.stringify({ devices }) }
      },
      exec: async (
        file: string,
        args: readonly string[],
        input?: string,
        env?: Record<string, string>,
      ) => {
        const line = [file, ...args].join(' ')
        state.lines.push(line)
        const global =
          /^xcrun simctl spawn \S+ defaults (read|write|delete) -g (\S+)(?: -bool (YES|NO))?$/.exec(
            line,
          )
        if (global !== null) {
          const [, verb, key, value] = global
          if (verb === 'read') {
            // As defaults says it of a key the simulator has none of
            if (state.global[key!] === undefined) {
              throw new Error(
                `The domain/default pair of (kCFPreferencesAnyApplication, ${key}) does not exist`,
              )
            }
            return `${state.global[key!]}\n`
          }
          if (verb === 'write') state.global[key!] = value === 'YES' ? '1' : '0'
          else delete state.global[key!]
          return ''
        }
        if (line.includes(' log show ')) return state.log
        if (line.endsWith(' launchctl list')) {
          return state.running ? `4242\t0\tUIKitApplication:${PKG}[d4b8][rb-legacy]\n` : ''
        }
        const said = await exec(file, args, input)
        if (args[1] === 'launch') {
          state.launches.push({ line, ...(env !== undefined && { env }) })
          on.state.drivers.at(-1)!.bringToFront(PKG)
        }
        return said
      },
    },
  }
  return { cwd, on, ios, state, udid }
}

/** The App's log on the simulator, as log show writes it: a line of its own, an error, and one of
 *  another time */
function iosLog(when: number) {
  const at = (ms: number) => {
    const local = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString()
    const offset = -new Date(ms).getTimezoneOffset()
    const sign = offset >= 0 ? '+' : '-'
    const hhmm = `${String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0')}${String(Math.abs(offset) % 60).padStart(2, '0')}`
    return `${local.slice(0, 10)} ${local.slice(11, 23)}000${sign}${hhmm}`
  }
  const event = (ms: number, messageType: string, eventMessage: string) =>
    JSON.stringify({
      timestamp: at(ms),
      messageType,
      eventMessage,
      subsystem: PKG,
      category: 'sync',
      processID: '4242',
      threadID: '7',
      senderImagePath: '/x/Example.app/Example',
    })
  return [
    event(when + 1000, 'Info', 'sync started'),
    event(when + 2000, 'Error', 'sync failed: token=abc'),
  ].join('\n')
}

test("on an iOS simulator, session open launches the App in the project's language and the case's time zone, by its launch arguments and TZ, sets timeFormat in the simulator's global defaults, says what iOS has no setting of, and says the time the App reads: this Mac's clock, the case's zone, the hours set. session close puts the defaults back (ios-logs-locale-settings)", async () => {
  const { cwd, ios, state, udid } = iosSimulatorSession([
    'animations: off',
    'timeFormat: 24h',
    'timeZone: Asia/Tokyo',
  ])

  const opened = await turtle(cwd, ios, 'session', 'open', '--case', 'DEMO-SET')
  const id = /^session ([0-9a-f]+)/.exec(opened.out)?.[1] ?? ''

  assert.ok(id !== '', opened.out + opened.err)
  assert.deepEqual(state.launches, [
    {
      line: `xcrun simctl launch 1A2B3C4D-0000-4000-8000-000000000002 ${PKG} -AppleLanguages (fr-FR) -AppleLocale fr_FR`,
      env: { SIMCTL_CHILD_TZ: 'Asia/Tokyo' },
    },
  ])
  assert.deepEqual(state.global, {
    AppleLanguages: '(\n    "en-US"\n)',
    AppleICUForce24HourTime: '1',
    AppleICUForce12HourTime: '0',
  })
  assert.deepEqual(sessionFile(cwd, id).deviceTime, {
    timeZone: 'Asia/Tokyo',
    hours: '24',
    behindMs: 0,
  })
  assert.match(opened.out, /^device time: Asia\/Tokyo, 24-hour, /m)
  assert.match(opened.out, /^settings: timeFormat 24h, timeZone Asia\/Tokyo, the case's$/m)
  assert.match(
    opened.out,
    /^settings: animations: off is not set on iOS, which has no setting that turns animations off; XCUITest waits for them to end$/m,
  )
  assert.deepEqual(sessionFile(cwd, id).app.launchEnvironment, { TZ: 'Asia/Tokyo' })
  // Kept outside the simulator by the session till close puts them back (doctor-settings-leftover)
  assert.deepEqual(keptSettings(udid)?.by, { session: id, cwd })
  assert.deepEqual(Object.keys(keptSettings(udid)!.places), [
    'ios/AppleICUForce24HourTime',
    'ios/AppleICUForce12HourTime',
  ])

  // A launch in the session launches it the same
  await json(cwd, ios, 'act', 'launch')
  assert.equal(state.launches.length, 2)
  assert.deepEqual(state.launches[1], state.launches[0])

  const closed = await json(cwd, ios, 'session', 'close')
  assert.equal(closed.code, 0)
  assert.deepEqual(state.global, { AppleLanguages: '(\n    "en-US"\n)' })
  assert.equal(existsSync(keptFile(udid)), false)
})

test("on an iOS simulator, turtle settings sets timeFormat in its global defaults and gives the App's next act launch the new time zone, in place of the case's, and says so; what iOS has no setting of it says; session close puts the defaults back (settings-mid-case)", async () => {
  const { cwd, ios, state, udid } = iosSimulatorSession(['timeZone: Asia/Tokyo'])
  const opened = await json(cwd, ios, 'session', 'open', '--case', 'DEMO-SET')
  const id = opened.data.sessionId as string
  const globals = () => state.lines.filter((line) => line.includes(' defaults ')).length
  const from = globals()

  const zone = await turtle(cwd, ios, 'settings', 'timeZone=Europe/Paris')
  const touched = globals() - from
  const launchEnvironment = sessionFile(cwd, id).app.launchEnvironment
  await json(cwd, ios, 'act', 'launch')
  const hours = await json(cwd, ios, 'settings', 'timeFormat=24h', 'animations=off')
  const global = { ...state.global }
  const { changed, app } = sessionFile(cwd, id)
  const animations = await turtle(cwd, ios, 'settings', 'animations=off')
  const closed = await json(cwd, ios, 'session', 'close')

  assert.equal(
    zone.out,
    "await device.settings({ timeZone: 'Europe/Paris' })\n" +
      'The App takes it at its next launch on iOS: act launch starts it again\n',
  )
  assert.equal(touched, 0)
  assert.deepEqual(launchEnvironment, { TZ: 'Europe/Paris' })
  assert.deepEqual(state.launches.at(-1)?.env, { SIMCTL_CHILD_TZ: 'Europe/Paris' })
  assert.deepEqual(hours.data, {
    code: "await device.settings({ timeFormat: '24h', animations: 'off' })",
    applied: { timeFormat: '24h' },
    notSet: [
      'animations: off is not set on iOS, which has no setting that turns animations off; XCUITest waits for them to end',
    ],
  })
  assert.deepEqual([global.AppleICUForce24HourTime, global.AppleICUForce12HourTime], ['1', '0'])
  assert.deepEqual(changed?.applied, { timeZone: 'Europe/Paris', timeFormat: '24h' })
  assert.deepEqual(app.launchEnvironment, { TZ: 'Europe/Paris' })
  assert.equal(
    animations.out,
    "await device.settings({ animations: 'off' })\n" +
      'animations: off is not set on iOS, which has no setting that turns animations off; XCUITest waits for them to end\n',
  )
  assert.equal(closed.data.settingsRestored, true)
  assert.deepEqual(state.global, { AppleLanguages: '(\n    "en-US"\n)' })
  assert.equal(existsSync(keptFile(udid)), false)
  assert.deepEqual(sessionFile(cwd, id).app.launchEnvironment, { TZ: 'Asia/Tokyo' })
})

test("on an iOS simulator, a session is on the simulator's own instance of the project's tunnel, named for its udid: its scenario goes there, and each launch hands the App -TurtleProxy, 127.0.0.1 and the instance's proxy port, after its language, and the library that sends its requests there, in its environment beside the case's time zone; the project's tunnel is left as it was, and close puts the instance's rules back (ios-net-simulator, net-no-app-change)", async () => {
  const { cwd, ios, state, udid } = iosSimulatorSession(['timeZone: Asia/Tokyo'], {
    adminUrl: tunnel.adminUrl,
  })
  const set = join(cwd, 'cases', 'DEMO-SET.md')
  const network = 'network: scenarios/list-two.scenario.json\nsettings:'
  write(cwd, {
    ...LIST_SCENARIO,
    'cases/DEMO-SET.md': readFileSync(set, 'utf8').replace('settings:', network),
  })
  const keys = async (url: string) =>
    ((await (await fetch(`${url}/__admin__/mocks`)).json()) as { mocks: { key: string }[] }).mocks
      .map(({ key }) => key)
      .sort()

  const opened = await json(cwd, ios, 'session', 'open', '--case', 'DEMO-SET')

  assert.equal(opened.code, 0, JSON.stringify(opened))
  const own = opened.data.tunnel as string
  const listed = (await (await fetch(`${tunnel.adminUrl}/__admin__/instances`)).json()) as {
    instances: { name: string; admin_url: string }[]
  }
  assert.equal(listed.instances.find(({ name }) => name === udid)?.admin_url, own)
  const { proxy } = await tunnelHealth(own)
  const line =
    `xcrun simctl launch ${udid} ${PKG} -AppleLanguages (fr-FR) -AppleLocale fr_FR ` +
    `-TurtleProxy 127.0.0.1:${proxy.port}`
  const made = readdirSync(join(process.env.XDG_CONFIG_HOME!, 'turtle', 'ios'))
  assert.equal(made.length, 1)
  const library = join(process.env.XDG_CONFIG_HOME!, 'turtle', 'ios', made[0]!)
  const env = {
    SIMCTL_CHILD_TZ: 'Asia/Tokyo',
    SIMCTL_CHILD_DYLD_INSERT_LIBRARIES: library,
    SIMCTL_CHILD_TURTLE_PROXY: `127.0.0.1:${proxy.port}`,
  }
  assert.deepEqual(state.launches, [{ line, env }])
  assert.deepEqual(await keys(own), [LIST_TWO])
  assert.deepEqual(await keys(tunnel.adminUrl), [])

  // A launch in the session hands it the same
  await json(cwd, ios, 'act', 'launch')
  assert.deepEqual(state.launches, [
    { line, env },
    { line, env },
  ])
  // A zone changed in the session takes the place of the case's, and of nothing else
  await json(cwd, ios, 'settings', 'timeZone=Europe/Paris')
  await json(cwd, ios, 'act', 'launch')
  assert.deepEqual(state.launches[2], { line, env: { ...env, SIMCTL_CHILD_TZ: 'Europe/Paris' } })
  assert.equal((await json(cwd, ios, 'session', 'close')).code, 0)
  assert.deepEqual(await keys(own), [])
})

test("on an iOS simulator, act launch makes the library again where it is gone since the session opened, someone having cleared turtle's directory: the App would start without it, its requests past tunnel; where it cannot be made, DEVICE_NOT_READY with what the compiler said, the App left as it is, and the hint what to do about the compiler, with the App stopped too: an act launch that failed, as for a snapshot there is none of, is not told to act launch (net-no-app-change)", async () => {
  const { cwd, on, ios, state } = iosSimulatorSession([], { adminUrl: tunnel.adminUrl })
  const { exec } = ios.deps as { exec: Exec }
  const said = 'xcrun: error: unable to find utility "clang", not a developer tool or in PATH'
  let xcode = true
  ios.deps.exec = async (file, args, input, env) => {
    if (!xcode && args.includes('clang')) throw new ExecFailed('xcrun', 72, said)
    return exec(file, args, input, env)
  }
  const opened = await json(cwd, ios, 'session', 'open')
  assert.equal(opened.code, 0, JSON.stringify(opened))
  const library = state.launches[0]!.env!.SIMCTL_CHILD_DYLD_INSERT_LIBRARIES!
  const dir = dirname(library)

  rmSync(dir, { recursive: true })
  assert.equal((await json(cwd, ios, 'act', 'launch')).code, 0)
  assert.equal(existsSync(library), true)
  assert.deepEqual(state.launches[1], state.launches[0])

  rmSync(dir, { recursive: true })
  xcode = false
  const stops = () =>
    on.state.drivers.flatMap(({ calls }) => calls).filter(([call]) => call === 'terminateApp')
  const before = stops().length
  const refused = await json(cwd, ios, 'act', 'launch')
  assert.equal(refused.error.code, 'DEVICE_NOT_READY')
  assert.ok(refused.error.message.endsWith(`cannot be made: ${said}`), refused.error.message)
  assert.equal(state.launches.length, 2)
  assert.equal(stops().length, before)
  assert.match(refused.error.hint, /^xcrun --sdk iphonesimulator clang --version says/)

  // The App stopped, which is said, the way out the compiler still, not the launch that just failed
  state.running = false
  on.state.broken = (d) => d.bringToFront('com.apple.springboard')
  const stopped = await json(cwd, ios, 'act', 'launch')
  const mistaken = await json(cwd, ios, 'act', 'launch', '--snapshot', 'nobody')
  on.state.broken = undefined
  assert.equal(stopped.error.code, 'DEVICE_NOT_READY')
  assert.match(stopped.error.message, /: the App is not running, crashed or stopped: /)
  assert.equal(stopped.error.hint, refused.error.hint)
  assert.match(mistaken.error.hint, /^turtle snapshot list lists the snapshots/)
  assert.equal((await json(cwd, ios, 'session', 'close')).code, 0)
})

test('on an iOS simulator, session open whose library cannot be made, as with no Xcode, is DEVICE_NOT_READY with what the compiler said, before a rule is set or the App starts; without a tunnel in the config, none is made (net-no-app-change)', async () => {
  const said = 'xcrun: error: unable to find utility "clang", not a developer tool or in PATH'
  const onSimulator = (net?: { adminUrl: string }) => {
    const on = iosSimulatorSession([], net)
    const { exec } = on.ios.deps as { exec: Exec }
    on.ios.deps.exec = async (file, args, input, env) => {
      if (args.includes('clang')) throw new ExecFailed('xcrun', 72, said)
      return exec(file, args, input, env)
    }
    return on
  }
  const { cwd, ios, state, udid } = onSimulator({ adminUrl: tunnel.adminUrl })
  write(cwd, LIST_SCENARIO)

  const opened = await json(
    cwd,
    ios,
    'session',
    'open',
    '--scenario',
    'scenarios/list-two.scenario.json',
  )

  assert.equal(opened.error.code, 'DEVICE_NOT_READY')
  assert.ok(opened.error.message.endsWith(`cannot be made: ${said}`), opened.error.message)
  assert.deepEqual(state.launches, [])
  const own = await deviceTunnel(
    { adminUrl: tunnel.adminUrl },
    { id: udid, platform: 'ios', type: 'simulator' },
  )
  const { mocks } = (await (await fetch(`${own}/__admin__/mocks`)).json()) as { mocks: object[] }
  assert.deepEqual(mocks, [])

  const plain = onSimulator()
  assert.equal((await json(plain.cwd, plain.ios, 'session', 'open')).code, 0)
})

test("on an iOS simulator, a session reads the App's log: logs and --grep, redacted, as on Android (ios-logs-locale-settings)", async () => {
  const { cwd, ios, state } = iosSimulatorSession(['timeFormat: 24h'])
  const opened = await json(cwd, ios, 'session', 'open', '--case', 'DEMO-SET')
  assert.equal(opened.code, 0, JSON.stringify(opened.error))
  state.log = iosLog(Date.now())

  const logs = await turtle(cwd, ios, 'logs')
  const grep = await json(cwd, ios, 'logs', '--grep', 'failed')

  assert.match(logs.out, / 4242 7 I com\.example\.app:sync: sync started$/m)
  // Redacted as Android's is
  assert.match(logs.out, / 4242 7 E com\.example\.app:sync: sync failed: token=\[REDACTED\]$/m)
  assert.equal(grep.data.lines, 1)
  assert.ok(state.lines.some((line) => line.includes(' log show --start ')))
  // Closed: the simulator's settings are this session's till then
  await turtle(cwd, ios, 'session', 'close')
})

test("on an iOS simulator, a call that reads the screen says the App is gone from the front: not running, crashed or stopped, or another App in front; SpringBoard's alert over the App running is the App's (ios-logs-locale-settings)", async () => {
  const { cwd, ios, state, on } = iosSimulatorSession(['timeFormat: 24h'])
  const opened = await json(cwd, ios, 'session', 'open', '--case', 'DEMO-SET')
  assert.equal(opened.code, 0, JSON.stringify(opened.error))

  state.running = false
  on.state.broken = (d) =>
    d.bringToFront('com.apple.springboard', 'WidgetRenderer.SecureHostingController')
  const crashed = await turtle(cwd, ios, 'observe')
  assert.match(
    crashed.out,
    /^app: the App is not running, crashed or stopped: com\.apple\.springboard is in front\. /m,
  )

  state.running = true
  on.state.broken = (d) => d.bringToFront('com.apple.mobilesafari', 'BrowserViewController')
  const other = await json(cwd, ios, 'observe')
  assert.equal(other.data.away, 'the App is not in front: com.apple.mobilesafari is in front')

  on.state.broken = (d) => d.bringToFront('com.apple.springboard', '_SBAlertController')
  const prompt = await turtle(cwd, ios, 'observe')
  assert.doesNotMatch(prompt.out, /^app: /m)
})

/** The App behind the system's dialog for it, as Android 15 draws it, its ids in full: frozen, or
 *  with `crashed`, keeping on stopping */
function systemDialog(crashed = false): ViewNode[] {
  const button = (text: string, id: string, y: number) =>
    node({
      type: 'android.widget.Button',
      text,
      identifier: `android:id/${id}`,
      bounds: { x: 70, y, width: 940, height: 126 },
    })
  return [
    ...screenOf(node({ text: 'Messages', identifier: `${PKG}:id/messages_title` })),
    node({
      type: 'android.widget.FrameLayout',
      identifier: 'android:id/content',
      bounds: { x: 70, y: 1023, width: 940, height: 422 },
      children: [
        node({
          text: crashed ? 'Demo keeps stopping' : "Demo isn't responding",
          identifier: 'android:id/alertTitle',
          bounds: { x: 133, y: 1070, width: 814, height: 63 },
        }),
        button('Close app', 'aerr_close', 1172),
        crashed ? button('App info', 'aerr_app_info', 1298) : button('Wait', 'aerr_wait', 1298),
      ],
    }),
  ]
}

test("mobilecli's agent timing out on an action, the device online, is APP_NOT_RESPONDING with the App's log kept, not the driver's own error", async () => {
  const { cwd, on, id } = await opened()
  // As mobilecli 1.0.22 and 1.0.27 say it, through Mobilewright's RpcError
  const said =
    'failed to tap on device Pixel_8_API_35: agent timed out on port 52821 after 10s: Post ' +
    '"http://127.0.0.1:52821/rpc": context deadline exceeded (Client.Timeout exceeded while awaiting headers)'
  on.state.broken = (driver) => {
    driver.tap = async () => {
      throw new Error(said)
    }
  }

  const frozen = await json(cwd, on, 'act', 'tap', '--id', 'tab_cart')

  assert.equal(frozen.code, 4)
  assert.equal(frozen.error.code, 'APP_NOT_RESPONDING')
  assert.match(frozen.error.message, /did not answer in time/)
  assert.match(frozen.error.hint, /act launch/)
  // Where the log of this call is: logs.txt is session close's
  assert.match(frozen.error.hint, /logs-crash-… or logs-anr-…\.txt in the session's directory/)
  assert.equal(frozen.error.data.error, said)
  const dir = join(cwd, '.turtle', 'sessions', id)
  assert.equal(readdirSync(dir).filter((file) => /^logs-anr-\d+\.txt$/.test(file)).length, 1)
})

test("the device refusing the touch mobilecli injects is DEVICE_NOT_READY in its JSON envelope, with mobilecli's words and the transcript's code, not Node's stack (device-refused-event)", async () => {
  const { cwd, on, id } = await opened()
  const said = (verb: string) =>
    `failed to ${verb} on device Pixel_8_API_35: agent error -32603: device refused ` +
    'MotionEvent { action=ACTION_UP, actionButton=0, id[0]=0, x[0]=540.0, y[0]=1200.0 }'
  on.state.broken = (driver) => {
    driver.tap = async () => {
      throw new Error(said('tap'))
    }
    driver.swipe = async () => {
      throw new Error(said('swipe'))
    }
  }

  const tapped = await json(cwd, on, 'act', 'tap', '--id', 'tab_cart')
  const swiped = await json(cwd, on, 'act', 'swipe', 'up')

  for (const [verb, refused] of [
    ['tap', tapped],
    ['swipe', swiped],
  ] as const) {
    assert.equal(refused.code, 4, verb)
    assert.equal(refused.error.code, 'DEVICE_NOT_READY')
    assert.equal(refused.error.data.error, said(verb))
    assert.equal(refused.error.message, 'the device refused the touch mobilecli injected')
    assert.match(refused.error.hint, /the device's doing/)
  }
  assert.deepEqual(
    transcript(cwd, id)
      .filter(({ op }) => op === 'act')
      .map(({ ok, code }) => [ok, code]),
    [
      [false, 'DEVICE_NOT_READY'],
      [false, 'DEVICE_NOT_READY'],
    ],
  )
})

test("a call that reached the device says when the App is not in front: not running, as after a crash, or another App on top; a permission prompt in its own task is the App's", async () => {
  const { cwd, on } = await opened()
  const front = { activity: `${PKG}/.Login`, task: 848, running: true }
  const away: Phone = {
    ...on,
    deps: {
      ...on.deps,
      adb: async (args) => {
        const line = args.join(' ')
        if (line.includes('topResumedActivity=')) {
          // None resumed, as between two activities: grep finds no line and fails
          if (front.activity === '') throw new Error('adb: exit status 1')
          return Buffer.from(topResumed(front.activity, front.task))
        }
        if (line.endsWith('am stack list')) {
          return Buffer.from(`RootTask id=1\n  taskId=848: ${PKG}/.Login bounds=[0,0][1080,2400]\n`)
        }
        if (line.endsWith(`pidof ${PKG}`)) {
          if (!front.running) throw new Error('adb: exit status 1')
          return Buffer.from('4242\n')
        }
        return on.deps.adb(args)
      },
    },
  }

  const home = 'com.android.launcher3/.uioverrides.QuickstepLauncher'
  Object.assign(front, { activity: home, task: 1, running: false })
  const crashed = await turtle(cwd, away, 'observe')
  const missing = await json(cwd, away, 'expect', 'visible', '--text', 'Nobody', '--timeout', '100')
  Object.assign(front, { activity: 'com.example.browser/.Main', task: 900, running: true })
  const other = await json(cwd, away, 'observe')
  // A permission prompt the App asked for, in the App's task
  Object.assign(front, {
    activity: 'com.android.permissioncontroller/.GrantPermissionsActivity',
    task: 848,
  })
  const prompt = await turtle(cwd, away, 'observe')
  // Between two activities none is resumed: what is in front cannot be told, which says nothing
  Object.assign(front, { activity: '', running: true })
  const between = await turtle(cwd, away, 'observe')

  assert.match(
    crashed.out,
    new RegExp(
      `^app: the App is not running, crashed or stopped: ${home.replace(/\./g, '\\.')} is in front\\. `,
      'm',
    ),
  )
  assert.match(
    missing.error.message,
    /: the App is not running, crashed or stopped: com\.android\.launcher3/,
  )
  assert.match(missing.error.hint, /act launch starts it again/)
  assert.match(other.data.away, /not in front/)
  assert.equal(other.data.away, 'the App is not in front: com.example.browser/.Main is in front')
  assert.doesNotMatch(prompt.out, /^app: /m)
  assert.doesNotMatch(between.out, /^app: /m)
})

test("the system's dialog for the App frozen is said by observe, and fails a check as APP_NOT_RESPONDING with the check's own failure as its cause; the App's log goes in logs.txt, and close finds a crash in it (iter-1)", async () => {
  const { cwd, on, id } = await opened()
  // The crash first, then more than the last 1000 lines a capture keeps (review 2)
  const log = [
    '11-16 10:00:01.000 10123 10123 E AndroidRuntime: FATAL EXCEPTION: main',
    '11-16 10:00:01.000 10123 10123 E AndroidRuntime: Process: com.example.app, PID: 10123',
    '11-16 10:00:01.000 10123 10123 E AndroidRuntime: java.lang.IllegalStateException: boom',
    ...Array.from({ length: 1500 }, (_, i) => `11-16 10:00:02.000 10123 10123 I Demo: line ${i}`),
  ].join('\n')
  const logged: Phone = {
    ...on,
    deps: {
      ...on.deps,
      adb: async (args) => {
        const line = args.join(' ')
        if (line.includes(' logcat ')) return Buffer.from(log)
        if (line.includes('pm list packages')) return Buffer.from(`package:${PKG} uid:10123\n`)
        if (line.endsWith('date +%s.%N')) return Buffer.from(`${Date.now() / 1000}\n`)
        return on.deps.adb(args)
      },
    },
  }
  on.state.screen = systemDialog()

  const seen = await turtle(cwd, logged, 'observe')
  const checked = await json(
    cwd,
    logged,
    'expect',
    'visible',
    '--text',
    'Nobody',
    '--timeout',
    '100',
  )
  on.state.screen = systemDialog(true)
  const crashed = await json(cwd, logged, 'observe')
  await json(cwd, logged, 'finding', '点了之后卡住')
  const closed = await turtle(cwd, logged, 'session', 'close')
  const report = readFileSync(
    (await json(cwd, logged, 'session', 'report', '-s', id)).data.acceptance,
    'utf8',
  )

  assert.match(
    seen.out,
    /^app: APP_NOT_RESPONDING: the system's dialog says the App is not responding\./m,
  )
  assert.deepEqual(
    [checked.error.code, checked.error.data.cause.code],
    ['APP_NOT_RESPONDING', 'ASSERTION_FAILED'],
  )
  // act launch, which got past the dialog where BACK did not (iter-2)
  assert.match(checked.error.hint, /act launch/)
  assert.doesNotMatch(`${checked.error.hint}\n${seen.out}`, /BACK, |press BACK/)
  assert.equal(crashed.data.app, 'APP_CRASHED')
  const dir = join(cwd, '.turtle', 'sessions', id)
  assert.equal(readFileSync(join(dir, 'logs.txt'), 'utf8'), log)
  // Each capture a file of its own, the last 1000 lines, which close does not touch
  const captures = readdirSync(dir)
    .filter((file) => /^logs-(anr|crash)-\d+\.txt$/.test(file))
    .sort()
  assert.equal(captures.length, 3)
  // The capture has the last lines alone, the crash not among them: close read the whole log
  const capture = readFileSync(join(dir, captures[0]!), 'utf8')
  assert.ok(capture.split('\n').length <= 1001)
  assert.doesNotMatch(capture, /FATAL EXCEPTION/)
  assert.equal(transcript(cwd, id)[1]?.log, join(dir, captures[0]!))
  assert.match(
    closed.out,
    /the App crashed in the session: logs\.txt has FATAL EXCEPTION \(java\.lang\.IllegalStateException: boom\)\n/,
  )
  assert.deepEqual(
    transcript(cwd, id).map(({ op, app }) => [op, app]),
    [
      ['open', undefined],
      ['observe', 'anr'],
      ['expect', 'anr'],
      ['observe', 'crash'],
      ['finding', undefined],
      ['close', 'crash'],
    ],
  )
  assert.match(report, /App 的日志：`\.turtle\/sessions\/[0-9a-f]+\/logs\.txt`/)
  assert.match(report, /会话里 App 崩溃过/)
})

test("the App's log a session keeps is redacted, as a run's: no Bearer token, no JWT, in logs.txt or a capture of it (iter-2)", async () => {
  const { cwd, on, id } = await opened()
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlLXN0dWZm'
  const log = [
    '11-16 10:00:01.000 10123 10200 D OkHttp: Authorization: Bearer s3cr3t-t0ken-value',
    `11-16 10:00:01.000 10123 10200 D OkHttp: {"session":"${jwt}","name":"Ada"}`,
    '11-16 10:00:02.000 10123 10123 I Demo: nothing to hide',
  ].join('\n')
  const logged: Phone = {
    ...on,
    deps: {
      ...on.deps,
      adb: async (args) => {
        const line = args.join(' ')
        if (line.includes(' logcat ')) return Buffer.from(log)
        if (line.includes('pm list packages')) return Buffer.from(`package:${PKG} uid:10123\n`)
        if (line.endsWith('date +%s.%N')) return Buffer.from(`${Date.now() / 1000}\n`)
        return on.deps.adb(args)
      },
    },
  }
  on.state.screen = systemDialog()

  await turtle(cwd, logged, 'observe')
  await turtle(cwd, logged, 'session', 'close')

  const dir = join(cwd, '.turtle', 'sessions', id)
  const kept = readdirSync(dir).filter((file) => /^logs.*\.txt$/.test(file))
  assert.equal(kept.length, 2)
  for (const file of kept) {
    const text = readFileSync(join(dir, file), 'utf8')
    assert.doesNotMatch(text, /s3cr3t-t0ken-value/, file)
    assert.ok(!text.includes(jwt), file)
    assert.match(text, /Authorization: \[REDACTED\]/, file)
    assert.match(text, /nothing to hide/, file)
  }
})

test("turtle logs prints the App's log since the last verdict or finding, or since the session opened with --all, redacted and saved in the session; --grep keeps what matches, --wait waits for a line logged after the call starts and fails as a check does when none comes (iter-2)", async () => {
  const { cwd, on, id } = await opened()
  const LOG = [
    '11-17 10:00:01.000 10123 10200 D OkHttp: Authorization: Bearer s3cr3t-t0ken-value',
    '11-17 10:00:02.000 10123 10123 I Feed: reconnected',
    '11-17 10:00:03.000 10123 10123 E Store: insert failed',
  ].join('\n')
  /** What the next logcat reads answer, in turn, then LOG; and the -t each was given */
  const answers: string[] = []
  const sinces: number[] = []
  const logged: Phone = {
    ...on,
    deps: {
      ...on.deps,
      adb: async (args) => {
        const line = args.join(' ')
        if (line.includes(' logcat ')) {
          sinces.push(Number(args[args.indexOf('-t') + 1]))
          return Buffer.from(answers.shift() ?? LOG)
        }
        if (line.includes('pm list packages')) return Buffer.from(`package:${PKG} uid:10123\n`)
        if (line.endsWith('date +%s.%N')) return Buffer.from(`${Date.now() / 1000}\n`)
        return on.deps.adb(args)
      },
    },
  }

  const all = await turtle(cwd, logged, 'logs', '--all')
  await json(cwd, logged, 'finding', 'the store fails')
  const window = await turtle(cwd, logged, 'logs', '--grep', 'Store|Feed')
  answers.push('', '')
  const reads = sinces.length
  const waited = await turtle(cwd, logged, 'logs', '--grep', 'reconnected', '--wait', '5000')
  // From the end of the call before it, the one whose effect it waits for (review 5)
  const before = transcript(cwd, id).at(-2)!
  assert.ok(Math.abs(sinces[reads]! - (Date.parse(before.ts) + before.ms) / 1000) < 0.5)
  answers.push('', '', '', '')
  const none = await json(cwd, logged, 'logs', '--grep', 'never', '--wait', '1500')
  const wrong = await json(cwd, logged, 'logs', '--grep', '(')
  const lonely = await json(cwd, logged, 'logs', '--wait', '100')

  assert.match(
    all.out,
    /Authorization: \[REDACTED\]\n.*reconnected\n.*insert failed\nsaved: \.turtle\/sessions\/[0-9a-f]+\/logs\/\d+\.txt\n$/,
  )
  assert.doesNotMatch(all.out, /s3cr3t/)
  assert.equal(window.out.split('\n').filter((line) => / [IE] /.test(line)).length, 2)
  // Since the finding, by the device's clock, which the fake keeps the host's: later than --all's
  const { logSince, logFrom } = sessionFile(cwd, id)
  assert.ok(Math.abs(sinces[0]! - logSince! / 1000) < 1)
  assert.ok(Math.abs(sinces[1]! - logFrom! / 1000) < 1 && logFrom! > logSince!)
  assert.match(waited.out, /I Feed: reconnected\n/)
  assert.equal(none.error.code, 'ASSERTION_FAILED')
  assert.deepEqual(none.error.data, { kind: 'not-found', grep: 'never', ms: 1500 })
  assert.deepEqual([wrong.error.code, lonely.error.code], ['USAGE', 'USAGE'])
  const lines = transcript(cwd, id)
  const at = lines.findIndex(({ logs }) => logs?.grep === 'Store|Feed')
  const saved = lines[at]?.logs
  assert.equal(saved?.lines, 2)
  // Named by the call's number
  assert.ok(saved?.saved.endsWith(`/logs/${at + 1}.txt`))
  assert.equal(readFileSync(saved!.saved, 'utf8').split('\n').filter(Boolean).length, 2)
})

test("the App's log a session keeps loses the headers tunnel redacts by its own names too, as a run's evidence does (review)", async (t) => {
  const { redact_headers } = await tunnel.getConfig()
  await tunnel.setConfig({ redact_headers: [...redact_headers, 'x-app-sign'] })
  t.after(() => tunnel.setConfig({ redact_headers }))
  const cwd = project(ON_TUNNEL)
  const on = phone()
  const { data } = await json(cwd, on, 'session', 'open')
  const logged: Phone = {
    ...on,
    deps: {
      ...on.deps,
      adb: async (args) => {
        const line = args.join(' ')
        if (line.includes(' logcat ')) {
          return Buffer.from('11-17 10:00:01.000 10123 10200 D OkHttp: x-app-sign: 5f3c9e1d2b7a\n')
        }
        if (line.includes('pm list packages')) return Buffer.from(`package:${PKG} uid:10123\n`)
        if (line.endsWith('date +%s.%N')) return Buffer.from(`${Date.now() / 1000}\n`)
        return on.deps.adb(args)
      },
    },
  }

  const read = await turtle(cwd, logged, 'logs')
  await turtle(cwd, logged, 'session', 'close')

  const kept = readFileSync(join(cwd, '.turtle', 'sessions', data.sessionId, 'logs.txt'), 'utf8')
  assert.match(read.out, /x-app-sign: \[REDACTED\]/)
  assert.match(kept, /x-app-sign: \[REDACTED\]/)
  assert.doesNotMatch(`${read.out}${kept}`, /5f3c9e1d2b7a/)
})

test("an executor's session takes none of iter-2's session commands: scenario, note, logs and interrupts are USAGE, and reach nothing (review)", async () => {
  const { cwd, on } = await opened()
  const executor = openExecutor(cwd, {
    project: 'android-emu',
    device: {
      id: 'Pixel_8_API_35',
      platform: 'android',
      type: 'emulator',
      serial: 'emulator-5554',
    },
    app: { bundleId: PKG, launchActivity: '.Login', snapshots: join(cwd, '.turtle', 'snapshots') },
    interrupts: REGISTRY,
    actions: 5,
  })

  for (const argv of [
    ['scenario', 'scenarios/x.scenario.json'],
    ['note', 'x'],
    ['logs'],
    ['interrupts'],
  ]) {
    const refused = await json(cwd, on, ...argv, '-s', executor.id)
    assert.equal(refused.error.code, 'USAGE', argv[0])
    assert.match(refused.error.message, new RegExp(`^${argv[0]} is not for an executor's session`))
  }
})

test("a failure of turtle's own is no DEVICE_NOT_READY: it is thrown as it is, and the transcript has no code for it", async () => {
  const { cwd, on, id } = await opened()
  on.state.broken = (driver) => {
    driver.getViewHierarchy = async () => {
      throw new TypeError("Cannot read properties of undefined (reading 'children')")
    }
  }

  await assert.rejects(json(cwd, on, 'observe'), TypeError)
  const { op, ok, code } = transcript(cwd, id).at(-1)!
  assert.deepEqual([op, ok, code], ['observe', false, null])
})

test('expect --id and --text locate what no observe has seen, one yet to show and one gone, and --timeout says how long to wait for it (iter-1)', async () => {
  const { cwd, on, id } = await opened()
  const later = screenOf(node({ text: 'Later', identifier: `${PKG}:id/later` }))
  const echo = async (...argv: string[]) => {
    const { code, data, error } = await json(cwd, on, 'expect', ...argv)
    return code === 0 ? data.code : error.code
  }

  // No observe before any of it
  assert.equal(
    await echo('hidden', '--text', 'Nobody here'),
    "await expect(screen.getByText('Nobody here')).toBeHidden()",
  )
  assert.equal(
    await echo('hidden', '--text', 'Owen Kessler', '--timeout', '100'),
    'ASSERTION_FAILED',
  )
  assert.equal(
    await echo('text', '--id', 'messages_title', 'Messages'),
    "await expect(screen.getByTestId('messages_title')).toHaveText('Messages')",
  )

  on.state.broken = (driver) => {
    setTimeout(() => driver.show(later), 300)
  }
  assert.equal(await echo('visible', '--id', 'later', '--timeout', '100'), 'ASSERTION_FAILED')
  assert.equal(
    await echo('visible', '--id', 'later', '--timeout', '3000'),
    "await expect(screen.getByTestId('later')).toBeVisible({ timeout: 3000 })",
  )
  on.state.broken = undefined
  assert.deepEqual(
    transcript(cwd, id)
      .slice(-2)
      .map(({ ok, expect }) => [ok, expect?.code]),
    [
      [false, "await expect(screen.getByTestId('later')).toBeVisible({ timeout: 100 })"],
      [true, "await expect(screen.getByTestId('later')).toBeVisible({ timeout: 3000 })"],
    ],
  )

  await json(cwd, on, 'observe')
  for (const argv of [
    ['visible', 'e6', '--id', 'messages_title'],
    ['visible', '--id', 'messages_title', '--text', 'Messages'],
    ['visible'],
    ['visible', '--id', 'messages_title', '--timeout', 'soon'],
    ['visible', '--id', 'messages_title', '--timeout', '0'],
    ['status', 'GET:api.example.test/items', '200', '--id', 'messages_title'],
    // A ref with --id reads as the value expected otherwise (review 7)
    ['text', 'e6', '--id', 'messages_title'],
  ]) {
    assert.equal(await echo(...argv), 'USAGE', argv.join(' '))
  }
})

test('expect: one check through the matchers, whose expect line is echoed', async () => {
  const { cwd, on, id } = await opened()
  await json(cwd, on, 'observe')
  const echo = async (...argv: string[]) => (await json(cwd, on, 'expect', ...argv)).data.code

  assert.equal(
    await echo('text', TITLE, 'Messages'),
    "await expect(screen.getByTestId('messages_title')).toHaveText('Messages')",
  )
  assert.equal(
    await echo('visible', CART_TAB),
    "await expect(screen.getByTestId('tab_cart')).toBeVisible()",
  )
  assert.equal(
    await echo('disabled', 'e7'),
    "await expect(screen.getByTestId('messages_new')).toBeDisabled()",
  )
  // A count by --id: a ref's locator finds its one element (iter-2)
  assert.equal(
    await echo('count', '--id', 'messages_search', '1'),
    "await expect(screen.getByTestId('messages_search')).toHaveCount(1)",
  )
  assert.equal(
    await echo('containText', TITLE, 'Mess'),
    "await expect(screen.getByTestId('messages_title')).toContainText('Mess')",
  )
  // A row has no text of its own: it reads the texts it holds
  assert.equal(
    await echo('containText', 'e27', 'Darren Brooks'),
    "await expect(screen.getByTestId('messages_row').nth(0)).toContainText('Darren Brooks')",
  )
  assert.deepEqual(transcript(cwd, id).at(-1)?.args, {
    matcher: 'containText',
    ref: 'e27',
    expected: 'Darren Brooks',
  })
})

test('expect says when a check that passed says less than it seems to: weak, one that finds its element by the text it checks; unseen, hidden on a locator no call of the session found before; and refuses count on a ref, whose locator finds one element (iter-2)', async () => {
  const { cwd, on, id } = await opened()
  await json(cwd, on, 'observe')

  const selfText = await turtle(cwd, on, 'expect', 'text', '--text', 'Owen Kessler', 'Owen Kessler')
  const byId = await turtle(cwd, on, 'expect', 'text', '--id', 'messages_title', 'Messages')
  const partly = await json(cwd, on, 'expect', 'containText', '--text', 'Owen Kessler', 'Owen')
  const counted = await json(cwd, on, 'expect', 'count', 'e8', '1')
  const unseen = await turtle(cwd, on, 'expect', 'hidden', '--text', 'Sold out')
  await json(cwd, on, 'expect', 'visible', '--text', 'Darren Brooks')
  // A screen Darren Brooks has gone from
  on.state.screen = screenOf(node({ text: 'Something else' }))
  const seenFirst = await turtle(cwd, on, 'expect', 'hidden', '--text', 'Darren Brooks')
  assert.equal(seenFirst.code, 0)

  assert.match(selfText.out, /\nweak: it finds the element by the text it checks/)
  assert.doesNotMatch(byId.out, /weak:/)
  assert.equal(
    partly.data.code,
    "await expect(screen.getByText('Owen Kessler')).toContainText('Owen')",
  )
  assert.equal(counted.error.code, 'USAGE')
  assert.match(
    unseen.out,
    /\nunseen: no check or action of this session found getByText\('Sold out'\) before/,
  )
  assert.doesNotMatch(seenFirst.out, /unseen:/)
  const weak = transcript(cwd, id).flatMap(({ expect }) => (expect?.weak ? [expect.weak] : []))
  assert.deepEqual(weak, ['self', 'self', 'unseen'])
})

test('a failed expect carries its Tier0Failure', async () => {
  const { cwd, on } = await opened()
  await json(cwd, on, 'observe')
  // The title twice on screen now: the matcher fails at its first read
  const title = CONVERSATIONS[2]!.children[0]!.children[0]!.children[0]!.children[1]!
  on.state.screen = [...CONVERSATIONS, { ...title, bounds: { ...title.bounds, y: 1500 } }]

  const { code, error } = await json(cwd, on, 'expect', 'text', TITLE, 'Messages')

  assert.deepEqual([code, error.code], [1, 'AMBIGUOUS_LOCATOR'])
  assert.deepEqual(error.data, {
    kind: 'ambiguous',
    matcher: 'toHaveText',
    expected: 'Messages',
    actual: 2,
    locator: "getByTestId('messages_title')",
    elapsed: error.data.elapsed,
  })
})

test('expect --ai with no judge in turtle.config.ts is JUDGE_UNAVAILABLE, as expect.ai() is', async () => {
  const { cwd, on } = await opened()

  const { code, error } = await json(cwd, on, 'expect', '--ai', 'Is the like button red?')

  assert.deepEqual([code, error.code], [2, 'JUDGE_UNAVAILABLE'])
  // The way there is: init leaves the config the project has as it is
  assert.match(error.hint, /copy one from turtle's package, assets\/templates\/ai-claude\.txt/)
  assert.match(error.hint, /ai-codex\.txt\. turtle init writes one only into a config it creates$/)
})

/** The project's config with a judge, a node script that answers `verdict` */
function judged(cwd: string, verdict: string): void {
  writeFileSync(
    join(cwd, 'judge.mjs'),
    `import { readFileSync, writeFileSync } from 'node:fs'
     const prompt = readFileSync(0, 'utf8')
     writeFileSync(process.env.TURTLE_OUT, JSON.stringify({ verdict: '${verdict}', confidence: 0.8,
       reason: prompt.includes('from a session') ? 'the button is red' : 'no session', evidence: ['shot:after'] }))`,
  )
  const config = join(cwd, 'turtle.config.ts')
  const judge = {
    mode: 'command',
    command: [process.execPath, join(cwd, 'judge.mjs')],
    timeoutMs: 10_000,
    env: {},
  }
  writeFileSync(
    config,
    readFileSync(config, 'utf8').replace(
      'metadata: { turtle: {',
      `metadata: { turtle: { "judge": ${JSON.stringify(judge)},`,
    ),
  )
}

/** A session open on a project whose judge answers `verdict`: Node loads turtle.config.ts once */
async function judging(verdict: string) {
  const cwd = project()
  judged(cwd, verdict)
  const on = phone()
  const { data } = await json(cwd, on, 'session', 'open')
  return { cwd, on, id: data.sessionId as string }
}

test('expect --ai asks the judge about the screen as it is now, in a task directory of the session, and echoes the line of code; the transcript records it', async () => {
  const { cwd, on, id } = await judging('holds')

  const { code, data } = await json(cwd, on, 'expect', '--ai', 'Is the like button red?')

  assert.equal(code, 0)
  assert.equal(data.code, "await expect.ai('Is the like button red?')")
  assert.deepEqual([data.verdict.verdict, data.verdict.reason], ['holds', 'the button is red'])
  assert.ok(data.taskDir.startsWith(join(cwd, '.turtle', 'sessions', id)))
  assert.ok(existsSync(join(data.taskDir, 'verdict.json')))
  assert.ok(existsSync(join(data.taskDir, 'screenshot.png')))
  assert.deepEqual(transcript(cwd, id).at(-1)?.args, { ai: 'Is the like button red?' })

  const text = (await turtle(cwd, on, 'expect', '--ai', 'Is the like button red?')).out
  assert.match(
    text,
    /^holds \(0\.8\): the button is red\nawait expect\.ai\('Is the like button red\?'\)\n$/,
  )
})

test("expect --ai --scope eN asks the judge about that part of the screen alone, as expect.ai()'s scope does, and echoes it; a stale ref is STALE_REF, and --scope without --ai is USAGE (iter-2)", async () => {
  const { cwd, on, id } = await judging('holds')
  await json(cwd, on, 'observe')

  const scoped = await json(cwd, on, 'expect', '--ai', 'Is the title bold?', '--scope', TITLE)
  const stale = await json(cwd, on, 'expect', '--ai', 'Is it bold?', '--scope', 'e999')
  const stray = await json(cwd, on, 'expect', 'visible', '--id', 'messages_title', '--scope', TITLE)

  assert.equal(
    scoped.data.code,
    "await expect.ai('Is the title bold?', { scope: screen.getByTestId('messages_title') })",
  )
  // The judge was shown the title alone
  const scene = JSON.parse(readFileSync(join(scoped.data.taskDir, 'scene.json'), 'utf8'))
  assert.match(scene.tree, /messages_title/)
  assert.doesNotMatch(scene.tree, /tab_cart/)
  assert.equal(transcript(cwd, id).at(-3)?.expect?.code, scoped.data.code)
  assert.equal(stale.error.code, 'STALE_REF')
  assert.equal(stray.error.code, 'USAGE')
})

test('expect --ai whose verdict is not holds is AI_ASSERTION_FAILED, exit 1, with the verdict', async () => {
  const { cwd, on } = await judging('fails')

  const { code, error } = await json(cwd, on, 'expect', '--ai', 'Is the like button red?')

  assert.deepEqual([code, error.code, error.data.verdict], [1, 'AI_ASSERTION_FAILED', 'fails'])
})

test('expect --ai says which interrupts it closed before it asked the judge, as observe does', async () => {
  const { cwd, on, id } = await judging('holds')
  const ask = ['expect', '--ai', 'Is the like button red?']
  on.state.afterTap = CONVERSATIONS

  on.state.screen = RATE_US
  const closed = await json(cwd, on, ...ask)
  const none = await json(cwd, on, ...ask)
  on.state.screen = RATE_US
  const text = await turtle(cwd, on, ...ask)

  assert.deepEqual(closed.data.interrupted, ['rate-us'])
  assert.deepEqual(transcript(cwd, id).at(1)?.interrupts, ['rate-us'])
  assert.deepEqual(none.data.interrupted, [])
  assert.match(text.out, /\nawait expect\.ai\([^\n]*\)\ninterrupted: rate-us\n$/)
})

test('screenshot --scope says which interrupts it closed, as observe does; a screenshot of the whole screen closes none, and says nothing', async () => {
  const { cwd, on } = await opened()
  await json(cwd, on, 'observe')
  on.state.afterTap = CONVERSATIONS
  const shot = ['screenshot', '--scope', CART_TAB, '-o', 'a.png']

  on.state.screen = RATE_US
  const whole = await turtle(cwd, on, 'screenshot', '-o', 'b.png')
  const wholeJson = await json(cwd, on, 'screenshot', '-o', 'b.png')
  const closed = await json(cwd, on, ...shot)
  on.state.screen = RATE_US
  const text = await turtle(cwd, on, ...shot)

  assert.equal(whole.out, `${join(cwd, 'b.png')}\n`)
  assert.deepEqual(wholeJson.data.interrupted, [])
  assert.deepEqual(closed.data.interrupted, ['rate-us'])
  assert.equal(text.out, `${join(cwd, 'a.png')}\ninterrupted: rate-us\n`)
})

test('screenshot: the screen, or what a ref holds, to -o or into the session directory', async () => {
  const { cwd, on, id } = await opened()
  await json(cwd, on, 'observe')

  const named = await json(cwd, on, 'screenshot', '-o', 'shots/a.png')
  const scoped = await json(cwd, on, 'screenshot', '--scope', CART_TAB, '-o', join(cwd, 'b.png'))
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

test('session close: a server turtle started and cannot stop, as from a sandbox without network, it names with its pid and what to do; the session closes all the same', async () => {
  const { cwd, on, id } = await opened()
  on.state.server.running = 4242

  const text = await turtle(cwd, on, 'session', 'close')

  assert.equal(text.code, 0)
  assert.equal(
    text.out,
    `closed ${id}, but the mobilecli server turtle started still runs, pid 4242\n` +
      'hint: kill 4242, from outside any sandbox\n',
  )
  assert.notEqual(sessionFile(cwd, id).closedAt, null)

  const other = (await json(cwd, on, 'session', 'open')).data.sessionId
  const { data } = await json(cwd, on, 'session', 'close')

  assert.deepEqual(data, {
    sessionId: other,
    serverStopped: false,
    serverRunning: { pid: 4242, hint: 'kill 4242, from outside any sandbox' },
  })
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

test("turtle run -s runs on the session's device and its project, where it names no device, workers or other project: a session open --device on the second of two devices runs its case there, not on the first listed (device-selection)", async () => {
  const cwd = project()
  const on = phone()
  on.state.listed = [...OTHERS, { ...PIXEL, id: 'Pixel_8_API_35_2' }, PIXEL]
  const { data } = await json(cwd, on, 'session', 'open', '--device', 'Pixel_8_API_35')
  mkdirSync(join(cwd, 'tests'))
  writeFileSync(
    join(cwd, 'tests', 'APP-NAV-001.test.ts'),
    "import { test } from 'turtle-use'\ntest.case('APP-NAV-001', async () => {})\n",
  )
  const launched: [readonly string[], Readonly<Record<string, string>>][] = []
  const launch: Launch = (args, env) => {
    launched.push([args, env])
    return 0
  }

  assert.equal(
    await runIn(cwd, on, launch, 'run', '--case', 'APP-NAV-001', '-s', data.sessionId),
    0,
  )
  // --workers 1 is one device, as none is
  const one = ['run', '--case', 'APP-NAV-001', '--workers', '1', '-s', data.sessionId]
  assert.equal(await runIn(cwd, on, launch, ...one), 0)

  const [[args, env]] = launched as [[readonly string[], Readonly<Record<string, string>>]]
  assert.equal(env.TURTLE_DEVICE, 'Pixel_8_API_35')
  // The session, whose settings the case's go over (run-in-session-own-settings)
  assert.deepEqual(JSON.parse(env.TURTLE_RUN_SESSION!), { session: data.sessionId, cwd })
  assert.equal(launched[1]![1].TURTLE_DEVICE, 'Pixel_8_API_35')
  assert.deepEqual(args.slice(args.indexOf('--project'), args.indexOf('--project') + 2), [
    '--project',
    'android-emu',
  ])
  // What the person gave is what the transcript keeps
  assert.deepEqual(transcript(cwd, data.sessionId).find(({ op }) => op === 'run')?.args, {
    case: 'APP-NAV-001',
  })
})

test('turtle run -s records the run in the transcript, passed or failed, with its directory; an unknown session runs nothing', async () => {
  const { cwd, on, id } = await opened()
  // The ts --case asks for
  mkdirSync(join(cwd, 'tests'))
  writeFileSync(
    join(cwd, 'tests', 'APP-NAV-001.test.ts'),
    "import { test } from 'turtle-use'\ntest.case('APP-NAV-001', async () => {})\n",
  )
  let exit = 1
  const runDirs: string[] = []
  const launch: Launch = (_args, env) => {
    runDirs.push(env.TURTLE_RUN_DIR!)
    return exit
  }

  assert.equal(await runIn(cwd, on, launch, 'run', '--case', 'APP-NAV-001', '-s', id), 1)
  exit = 0
  const again = ['run', '--case', 'APP-NAV-001', '--stop-at-failure', '-s', id, '--json']
  assert.equal(await runIn(cwd, on, launch, ...again), 0)
  assert.equal(await runIn(cwd, on, launch, 'run', '--all', '-s', 'abcdef'), 2)
  assert.equal(runDirs.length, 2)

  const runs = transcript(cwd, id).filter(({ op }) => op === 'run')
  assert.deepEqual(
    runs.map(({ args, ok, code, treeHash, interrupts, runDir }) => [
      args,
      ok,
      code,
      treeHash,
      interrupts,
      runDir,
    ]),
    [
      [{ case: 'APP-NAV-001' }, false, 'ASSERTION_FAILED', null, null, runDirs[0]],
      [{ case: 'APP-NAV-001', 'stop-at-failure': true }, true, null, null, null, runDirs[1]],
    ],
  )
})

test('a run refused before Playwright starts, as one without a selector is, is recorded as not started, and is no first run for session report', async () => {
  const { cwd, on, id } = await opened()
  let launched = 0
  const launch: Launch = () => {
    launched += 1
    return 0
  }

  assert.equal(await runIn(cwd, on, launch, 'run', '-s', id), 2)
  assert.equal(await runIn(cwd, on, launch, 'run', '--all', '-s', id), 0)

  assert.equal(launched, 1)
  assert.deepEqual(
    transcript(cwd, id)
      .filter(({ op }) => op === 'run')
      .map(({ ok, code, started }) => [ok, code, started]),
    [
      [false, 'USAGE', false],
      [true, null, true],
    ],
  )
  assert.equal((await json(cwd, on, 'session', 'report', '-s', id)).data.firstRunPassed, true)
})

test('session report: the time from the first call to the last, the calls by command, whether the first whole run passed', async () => {
  const { cwd, on, id } = await opened()
  await json(cwd, on, 'observe')
  await json(cwd, on, 'act', 'tap', CART_TAB)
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
      `^session ${id}: \\d+ s from the first call to the last\ncalls: open 1, observe 1, act 2, run 1, close 1\nfirst whole run \\(without --to-step\\): passed\n$`,
    ),
  )
  // The report is no call of the session's
  assert.equal(transcript(cwd, id).length, lines.length)
})

test('session report without -s reads the one session open, else the one closed last', async () => {
  const { cwd, on, id } = await opened()
  const other = (await json(cwd, on, 'session', 'open')).data.sessionId
  await json(cwd, on, 'session', 'close', '-s', other)
  // Each call is a process of its own, so no two close in the same millisecond, as these could
  await sleep(5)
  await json(cwd, on, 'session', 'close', '-s', id)

  assert.equal((await json(cwd, on, 'session', 'report')).data.sessionId, id)

  const third = (await json(cwd, on, 'session', 'open')).data.sessionId
  assert.equal((await json(cwd, on, 'session', 'report')).data.sessionId, third)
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

/** Babel, which only lint and sync need, and Playwright, which only a run needs */
const HEAVY = /^(?:@babel\/parser|@playwright\/test|playwright|playwright-core)$/

test('a session call, a process of its own as every CLI call is, loads neither Babel nor Playwright: a call has 500 ms', async () => {
  const { cwd, on } = await opened()
  await json(cwd, on, 'observe')
  const call = fileURLToPath(new URL('../support/session-call.ts', import.meta.url))
  const loads = (...argv: string[]) => {
    const node = ['--disable-warning=ExperimentalWarning', call, cwd, ...argv]
    const { stdout, stderr } = spawnSync(process.execPath, node, { encoding: 'utf8' })
    const { code, packages } = JSON.parse(stdout || '{}') as { code?: number; packages?: string[] }
    assert.equal(code, 0, `${argv.join(' ')}: ${stderr}`)
    return packages!
  }

  // Not session open: it loads turtle.config.ts, and turtle-use with it, once a session
  for (const argv of [
    ['observe'],
    ['act', 'tap', CART_TAB],
    ['expect', 'visible', TITLE],
    ['screenshot', '-o', join(cwd, 'screen.png')],
    ['session', 'list'],
    ['session', 'report'],
    ['session', 'close'],
  ]) {
    const packages = loads(...argv)

    // Seeing the device's packages is what shows that the list would have the others
    if (argv[0] === 'observe') assert.ok(packages.includes('mobilewright'), packages.join(' '))
    assert.deepEqual(
      packages.filter((name) => HEAVY.test(name)),
      [],
      argv.join(' '),
    )
  }
})

test('--help lists the session commands', async () => {
  const { out } = await turtle(project(), phone(), '--help')

  for (const command of ['session', 'observe', 'act', 'expect', 'screenshot']) {
    assert.match(out, new RegExp(`^ +${command} +\\S`, 'm'), command)
  }
})

/** A project with an executor's session open on its phone, as agent.act opens one, with a budget
 *  of `actions` */
async function executing(actions: number) {
  const cwd = project()
  const on = phone()
  const session = openExecutor(cwd, {
    project: 'android-emu',
    device: {
      id: 'Pixel_8_API_35',
      platform: 'android',
      type: 'emulator',
      serial: 'emulator-5554',
    },
    app: { bundleId: PKG, launchActivity: '.Login', snapshots: join(cwd, '.turtle', 'snapshots') },
    interrupts: REGISTRY,
    actions,
  })
  return { cwd, on, id: session.id }
}

test("an executor's session observes, acts and takes screenshots, and nothing else: expect, run and act launch are USAGE, recorded, and reach no device; session close closes it, one left open say", async () => {
  const { cwd, on, id } = await executing(5)
  await json(cwd, on, 'observe', '-s', id)
  assert.equal((await json(cwd, on, 'act', '-s', id, 'tap', CART_TAB)).code, 0)
  assert.equal((await json(cwd, on, 'screenshot', '-s', id)).code, 0)
  const drivers = on.state.drivers.length

  for (const argv of [
    ['expect', '-s', id, 'visible', CART_TAB],
    ['run', '-s', id, '--all'],
    ['act', '-s', id, 'launch'],
  ]) {
    const { code, error } = await json(cwd, on, ...argv)
    assert.deepEqual([code, error.code], [2, 'USAGE'], argv.join(' '))
  }
  assert.equal(on.state.drivers.length, drivers)
  assert.equal(sessionFile(cwd, id).closedAt, null)
  assert.equal((await json(cwd, on, 'session', 'close', '-s', id)).code, 0)
  assert.notEqual(sessionFile(cwd, id).closedAt, null)
  // The mobilecli server is the run's, which goes on using it
  assert.equal(on.state.server.stops, 0)
  assert.deepEqual(
    transcript(cwd, id).map(({ op, ok }) => `${op} ${ok}`),
    [
      'open true',
      'observe true',
      'act true',
      'screenshot true',
      'expect false',
      'run false',
      'act false',
      'close true',
    ],
  )
})

test("an executor's session is on the mobilecli server of its run, whose port the run gives its executor in TURTLE_MOBILECLI_PORT: its calls start none, and its close stops none", async (t) => {
  const was = process.env.TURTLE_MOBILECLI_PORT
  process.env.TURTLE_MOBILECLI_PORT = '50555'
  t.after(() => {
    if (was === undefined) delete process.env.TURTLE_MOBILECLI_PORT
    else process.env.TURTLE_MOBILECLI_PORT = was
  })
  const { cwd, on, id } = await executing(5)

  await json(cwd, on, 'observe', '-s', id)
  await json(cwd, on, 'act', '-s', id, 'tap', CART_TAB)
  await json(cwd, on, 'session', 'close', '-s', id)

  assert.deepEqual(on.state.ports, [50_555, 50_555])
  assert.deepEqual(on.state.server.ensured, [])
  assert.equal(on.state.server.stops, 0)
})

test("the last of a directory's sessions to close stops its server, though an executor's session is open there, which is on its run's (review)", async () => {
  const { cwd, on, id } = await opened()
  openExecutor(cwd, {
    project: 'android-emu',
    device: {
      id: 'Pixel_8_API_35',
      platform: 'android',
      type: 'emulator',
      serial: 'emulator-5554',
    },
    app: { bundleId: PKG, launchActivity: '.Login', snapshots: join(cwd, '.turtle', 'snapshots') },
    interrupts: REGISTRY,
    actions: 5,
  })

  const closed = await json(cwd, on, 'session', 'close', '-s', id)

  assert.equal(closed.data.serverStopped, true)
  assert.equal(on.state.server.stops, 1)
})

test("an executor's observe gives what nothing else locates a ref by its place, which it can act on; a coding agent's gives none", async () => {
  const { cwd, on, id } = await executing(5)
  const outline = (await json(cwd, on, 'observe', '-s', id)).data.outline as string
  const byPlace = outline
    .split('\n')
    .filter((line) => line.includes('[needs a testID, by its place]'))

  assert.ok(byPlace.length > 0)
  assert.ok(!outline.split('\n').some((line) => line.trimStart().startsWith('- ')))
  const ref = /^ *(e\d+) /.exec(byPlace[0]!)![1]!
  const { code, data } = await json(cwd, on, 'act', '-s', id, 'tap', ref)
  assert.equal(code, 0)
  assert.match(data.code, /\.getByType\('[\w.]+'\)(\.nth\(\d+\))?\.tap\(\)$/)

  const plain = await opened()
  const theirs = (await json(plain.cwd, plain.on, 'observe')).data.outline as string
  assert.ok(!theirs.includes('by its place'))
  assert.ok(theirs.includes('[needs a testID]'))
})

test("an observe keeps what another call wrote to session.json while it read the screen: an act's count, the guard's stop", async () => {
  const { cwd, on, id } = await executing(5)
  const file = join(cwd, '.turtle', 'sessions', id, 'session.json')
  on.state.broken = (driver) => {
    const read = driver.getViewHierarchy.bind(driver)
    driver.getViewHierarchy = async () => {
      const session = JSON.parse(readFileSync(file, 'utf8'))
      const executor = { ...session.executor, acts: 4, stopped: 'loop' }
      writeFileSync(file, JSON.stringify({ ...session, executor }))
      return read()
    }
  }
  await json(cwd, on, 'observe', '-s', id)
  const { executor, hash } = sessionFile(cwd, id)
  assert.deepEqual([executor?.acts, executor?.stopped], [4, 'loop'])
  assert.notEqual(hash, null)
})

test("an executor's act past its budget is ACT_FAILED, budget, and reaches no device; session.json says why it stopped", async () => {
  const { cwd, on, id } = await executing(2)
  await json(cwd, on, 'observe', '-s', id)
  await json(cwd, on, 'act', '-s', id, 'tap', CART_TAB)
  await json(cwd, on, 'act', '-s', id, 'swipe', 'up')
  const drivers = on.state.drivers.length

  const { code, error } = await json(cwd, on, 'act', '-s', id, 'back')

  assert.deepEqual([code, error.code, error.data], [1, 'ACT_FAILED', { reason: 'budget' }])
  assert.equal(on.state.drivers.length, drivers)
  assert.deepEqual(sessionFile(cwd, id).executor?.stopped, 'budget')
  assert.equal(sessionFile(cwd, id).executor?.acts, 2)
})

test("an executor's same act on the same element a third time in a row is ACT_FAILED, loop; another act between them, or another element, is not", async () => {
  const { cwd, on, id } = await executing(15)
  await json(cwd, on, 'observe', '-s', id)
  const tap = (ref: string) => json(cwd, on, 'act', '-s', id, 'tap', ref)

  assert.deepEqual([(await tap(CART_TAB)).code, (await tap(CART_TAB)).code], [0, 0])
  assert.equal((await tap(TITLE)).code, 0)
  assert.deepEqual([(await tap(CART_TAB)).code, (await tap(CART_TAB)).code], [0, 0])
  const { code, error } = await tap(CART_TAB)

  assert.deepEqual([code, error.code, error.data], [1, 'ACT_FAILED', { reason: 'loop' }])
  assert.equal(sessionFile(cwd, id).executor?.stopped, 'loop')
})

test('closeExecutor closes the session as turtle does, its transcript ending in a close, with what its guards stopped', async () => {
  const { cwd, on, id } = await executing(1)
  await json(cwd, on, 'observe', '-s', id)
  await json(cwd, on, 'act', '-s', id, 'tap', CART_TAB)
  await json(cwd, on, 'act', '-s', id, 'tap', TITLE)

  const closed = closeExecutor(cwd, id)

  assert.notEqual(closed.closedAt, null)
  assert.equal(closed.executor?.stopped, 'budget')
  assert.equal(transcript(cwd, id).at(-1)?.op, 'close')
  assert.equal((await json(cwd, on, 'observe', '-s', id)).error.code, 'SESSION_NOT_FOUND')
})

// ---- The requests a session checks (intent-acceptance, step 2)

const PHONE = 'POST:api.example.test/auth/phone'
const ITEMS = 'GET:api.example.test/items'

/** A request from the App, through tunnel's proxy port, which answers it by the rule its key has */
function send(method: string, path: string, body?: unknown): Promise<number> {
  const payload = body === undefined ? undefined : JSON.stringify(body)
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port: tunnel.proxyPort,
        method,
        path: `http://api.example.test${path}`,
        headers: {
          host: 'api.example.test',
          ...(payload !== undefined && { 'content-type': 'application/json' }),
        },
        agent: false,
      },
      (res) => {
        res.resume()
        res.on('end', () => resolve(res.statusCode ?? 0))
      },
    )
    req.on('error', reject)
    req.end(payload)
  })
}

/** Two scenarios for a session to go from one to the other: A answers ITEMS and PHONE, B answers
 *  ITEMS alone, by a script that counts the requests it answered, 201, 202 and on */
const TWO_SCENARIOS = {
  'scenarios/a.scenario.json': JSON.stringify({
    mocks: [
      { key: ITEMS, mode: 'json', json_response: { from: 'a' } },
      { key: PHONE, mode: 'json', json_response: { ok: true } },
    ],
  }),
  'scenarios/b.scenario.json': JSON.stringify({
    mocks: [{ key: ITEMS, mode: 'script', script_file: 'b.js' }],
  }),
  'scenarios/b.js':
    'async function handler(ctx) {\n' +
    '  ctx.state.n = (ctx.state.n ?? 0) + 1\n' +
    '  return ctx.reply({ from: "b" }, 200 + ctx.state.n)\n' +
    '}\n',
}

test("turtle scenario puts the session on another scenario mid-session: the rules it changed go back first, a fault's too, then the file's, with tunnel's state started over, the same file again as well; close puts every rule back as before the session; the report says which scenario each behavior was on (iter-2)", async (t) => {
  const cwd = project(ON_TUNNEL)
  write(cwd, TWO_SCENARIOS)
  write(cwd, {
    'intents/APP-X-I01.md': [
      '---',
      'id: APP-X-I01',
      '---',
      '## 预期行为',
      '1. 一',
      '2. 二',
      '',
    ].join('\n'),
  })
  const on = phone()
  // Rules from before the session: MINE, and whatever the tests before left
  await tunnel.setRule({ key: MINE, mode: 'json', json_response: { mine: true } })
  t.after(() => tunnel.deleteRule(MINE).catch(() => {}))
  const before = await tunnel.listRules()
  const { data } = await json(
    cwd,
    on,
    ...['session', 'open', '--intent', 'intents/APP-X-I01.md'],
    ...['--scenario', 'scenarios/a.scenario.json'],
  )
  const id = data.sessionId as string
  await json(cwd, on, 'fault', PHONE, 'status', '--status', '503')
  await json(cwd, on, 'verdict', '1', 'holds', 'on a')

  const switched = await turtle(cwd, on, 'scenario', 'scenarios/b.scenario.json')
  const keys = (await tunnel.listRules()).map(({ key }) => key).sort()
  const counted = [await send('GET', '/items'), await send('GET', '/items')]
  await json(cwd, on, 'scenario', 'scenarios/b.scenario.json')
  const again = await send('GET', '/items')
  await json(cwd, on, 'verdict', '2', 'fails', 'on b')
  const missing = await json(cwd, on, 'scenario', 'scenarios/none.scenario.json')
  const still = [
    sessionFile(cwd, id).network?.scenario,
    (await tunnel.listRules()).filter(({ key }) => key === ITEMS).length,
  ]
  const closed = await json(cwd, on, 'session', 'close')
  const rulesAfter = await tunnel.listRules()
  const report = readFileSync(
    (await json(cwd, on, 'session', 'report', '-s', id)).data.acceptance,
    'utf8',
  )

  assert.equal(
    switched.out,
    "network: scenarios/b.scenario.json, 1 rules, tunnel's state started over\n" +
      'The App may still hold what the last scenario gave: act launch starts it again\n',
  )
  // A's PHONE, faulted or not, is back as before the session; MINE, there before it, stays
  assert.deepEqual(keys, [...new Set([...before.map(({ key }) => key), ITEMS])].sort())
  const now = await tunnel.listRules()
  assert.deepEqual(
    [PHONE, MINE].map((key) => now.filter((rule) => rule.key === key).length),
    [before.filter(({ key }) => key === PHONE).length, 1],
  )

  assert.deepEqual(counted, [201, 202])
  assert.equal(again, 201)
  // A file that is not there changes nothing, as session open --scenario refuses it
  assert.equal(missing.error.code, 'USAGE')
  assert.deepEqual(still, ['scenarios/b.scenario.json', 1])
  assert.deepEqual(closed.data.restored.sort(), [ITEMS, PHONE].sort())
  assert.deepEqual(rulesAfter, before)
  assert.match(
    report,
    /- 场景：`scenarios\/a\.scenario\.json`（命令行给的）；#4 起 `scenarios\/b\.scenario\.json`；#5 起 `scenarios\/b\.scenario\.json`/,
  )
  assert.match(report, /理由：on a\n\n场景：`scenarios\/a\.scenario\.json`\n/)
  assert.match(
    report,
    // A window that starts with a change ran nothing on the scenario before it (review)
    /理由：on b\n\n场景：#4 起 `scenarios\/b\.scenario\.json`，#5 起 `scenarios\/b\.scenario\.json`\n/,
  )
  assert.match(
    report,
    /- #4 \d\d:\d\d:\d\d 换场景 `scenarios\/b\.scenario\.json`：1 条规则，tunnel 的状态从头开始/,
  )
})

test("a verdict, or a finding, keeps what its window had that no check looked at: the App's errors by tag, the most first, those no window of the session had before marked new with an example, redacted, and the requests tunnel had no rule and no recording for, by key; the report lists them under the behavior, the new ones first, and reminds of what is new alone; a log that cannot be read leaves the verdict as it is (iter-2)", async (t) => {
  // Under replay, as an App's tunnel runs: a request with no rule and no recording is unmatched
  const { default_mode } = await tunnel.getConfig()
  await tunnel.setConfig({ default_mode: 'replay' })
  t.after(() => tunnel.setConfig({ default_mode }))
  const cwd = project(ON_TUNNEL)
  write(cwd, {
    'intents/APP-X-I01.md': [
      '---',
      'id: APP-X-I01',
      '---',
      '## 预期行为',
      '1. 一',
      '2. 二',
      '3. 三',
      '',
    ].join('\n'),
  })
  const on = phone()
  const LOG = [
    '11-17 10:00:01.000 10123 10200 E Store   : insert failed: Bearer s3cr3t-t0ken-value',
    '11-17 10:00:02.000 10123 10200 W Feed    : slow',
    '11-17 10:00:03.000 10123 10200 E Store   : insert failed again',
    '11-17 10:00:04.000 10123 10200 F Net     : socket closed',
    // A stack trace, its lines logged at once by one thread: one error (review 6)
    '11-17 10:00:05.000 10123 10201 E Worker  : Exception thrown by RxJava.',
    '11-17 10:00:05.000 10123 10201 E Worker  : \tat io.reactivex.Single.subscribe(Single.java:1)',
    '11-17 10:00:05.000 10123 10201 E Worker  : Caused by: java.util.NoSuchElementException: List is empty',
    // A secret the tag names, redacted as the line is
    '11-17 10:00:06.000 10123 10200 E AuthToken: 9f8e7d6c5b4a39281706f5e4d3c2b1a0',
  ].join('\n')
  let broken = false
  const logged: Phone = {
    ...on,
    deps: {
      ...on.deps,
      adb: async (args) => {
        const line = args.join(' ')
        if (line.includes(' logcat ')) {
          if (broken) throw new Error('adb: device offline')
          return Buffer.from(LOG)
        }
        if (line.includes('pm list packages')) return Buffer.from(`package:${PKG} uid:10123\n`)
        if (line.endsWith('date +%s.%N')) return Buffer.from(`${Date.now() / 1000}\n`)
        return on.deps.adb(args)
      },
    },
  }
  const { data } = await json(cwd, logged, 'session', 'open', '--intent', 'intents/APP-X-I01.md')
  const id = data.sessionId as string
  await send('GET', '/nothing')
  await send('GET', '/nothing?page=2')
  await send('GET', '/else')

  await json(cwd, logged, 'verdict', '1', 'holds', 'it shows')
  // The same errors and the same endpoint again: nothing new
  await send('GET', '/nothing')
  await json(cwd, logged, 'verdict', '2', 'holds', 'it shows too')
  broken = true
  const third = await json(cwd, logged, 'verdict', '3', 'holds', 'and so')
  await turtle(cwd, logged, 'session', 'close')
  const report = readFileSync(
    (await json(cwd, logged, 'session', 'report', '-s', id)).data.acceptance,
    'utf8',
  )

  const windows = transcript(cwd, id).flatMap(({ verdict, window }) => (verdict ? [window] : []))
  assert.deepEqual(windows[0], {
    errors: [
      { tag: 'Store', count: 2, new: true, example: 'insert failed: Bearer [REDACTED]' },
      { tag: 'Net', count: 1, new: true, example: 'socket closed' },
      {
        tag: 'Worker',
        count: 1,
        new: true,
        example: 'Caused by: java.util.NoSuchElementException: List is empty',
      },
      { tag: 'AuthToken', count: 1, new: true, example: '[REDACTED]' },
    ],
    errorTotal: 5,
    unmatched: { 'GET:api.example.test/nothing': 2, 'GET:api.example.test/else': 1 },
  })
  assert.deepEqual(windows[1], {
    errors: [
      { tag: 'Store', count: 2 },
      { tag: 'Net', count: 1 },
      { tag: 'Worker', count: 1 },
      { tag: 'AuthToken', count: 1 },
    ],
    errorTotal: 5,
    unmatched: { 'GET:api.example.test/nothing': 1 },
  })
  assert.equal(third.code, 0)
  assert.equal(windows[2], undefined)
  assert.match(
    report,
    /- App 的报错：5 次；会话里新出现的：`Store` ×2（例：insert failed: Bearer \[REDACTED\]）；`Net` ×1（例：socket closed）；`Worker` ×1（例：Caused by: java\.util\.NoSuchElementException: List is empty）；`AuthToken` ×1（例：\[REDACTED\]）\n- tunnel 没有规则也没有录制、答了 404 的请求：`GET:api\.example\.test\/nothing` ×2、`GET:api\.example\.test\/else` ×1\n/,
  )
  assert.match(
    report,
    /- App 的报错：5 次；之前出现过的：`Store` ×2、`Net` ×1、`Worker` ×1、`AuthToken` ×1\n/,
  )
  assert.doesNotMatch(report, /9f8e7d6c/)
  assert.match(
    report,
    /- 预期行为 1 的窗口里，App 第一次打出这些报错（Store ×2、Net ×1、Worker ×1、AuthToken ×1）：看看和这条行为有没有关系/,
  )
  assert.match(
    report,
    /- 预期行为 1 的窗口里有 tunnel 第一次答不了的请求（GET:api\.example\.test\/nothing ×2、GET:api\.example\.test\/else ×1）/,
  )
  assert.doesNotMatch(report, /预期行为 2 的窗口里/)
})

test("a scenario tunnel refuses after the session's rules went back says so, and leaves the session on none, which the report shows (review)", async () => {
  const cwd = project(ON_TUNNEL)
  write(cwd, TWO_SCENARIOS)
  write(cwd, {
    'scenarios/bad.scenario.json': JSON.stringify({
      mocks: [{ key: ITEMS, mode: 'no-such-mode' }],
    }),
    'intents/APP-X-I01.md': ['---', 'id: APP-X-I01', '---', '## 预期行为', '1. 一', ''].join('\n'),
  })
  const on = phone()
  const { data } = await json(
    cwd,
    on,
    ...['session', 'open', '--intent', 'intents/APP-X-I01.md'],
    ...['--scenario', 'scenarios/a.scenario.json'],
  )
  const id = data.sessionId as string

  const refused = await json(cwd, on, 'scenario', 'scenarios/bad.scenario.json')
  await json(cwd, on, 'verdict', '1', 'unchecked', 'no scenario')
  await turtle(cwd, on, 'session', 'close')
  const report = readFileSync(
    (await json(cwd, on, 'session', 'report', '-s', id)).data.acceptance,
    'utf8',
  )

  assert.equal(refused.ok, false)
  assert.match(refused.error.message, /it is on no scenario now$/)
  assert.equal(sessionFile(cwd, id).network?.scenario, null)
  assert.match(report, /- 场景：`scenarios\/a\.scenario\.json`（命令行给的）；#2 起 无\n/)
})

/** A session on a project with the tunnel, and rules that answer PHONE and ITEMS */
async function requestsSession() {
  const cwd = project(ON_TUNNEL)
  const on = phone()
  await tunnel.setRule({ key: PHONE, mode: 'json', json_response: { ok: true } })
  await tunnel.setRule({ key: ITEMS, mode: 'json', json_response: { items: [] } })
  // Before the session: none of its matchers sees it
  await send('POST', '/auth/phone', { phone: '+10000000000' })
  const { data } = await json(cwd, on, 'session', 'open')
  after(async () => {
    await tunnel.deleteRule(PHONE)
    await tunnel.deleteRule(ITEMS)
  })
  return { cwd, on, id: data.sessionId as string }
}

test("a session redacts the names turtle.config.ts's net.redact gives, in what requests shows and a matcher reads", async () => {
  const cwd = project({ ...ON_TUNNEL, redact: ['code'] })
  const on = phone()
  await tunnel.setRule({ key: PHONE, mode: 'json', json_response: { ok: true } })
  after(() => tunnel.deleteRule(PHONE))
  await json(cwd, on, 'session', 'open')
  await send('POST', '/auth/phone', { phone: '+15550100', code: '246810' })

  const shown = await turtle(cwd, on, 'requests', '--key', PHONE)
  const seq = (await json(cwd, on, 'requests', '--key', PHONE)).data.requests[0].seq
  const one = await turtle(cwd, on, 'requests', String(seq))
  const matched = await json(cwd, on, 'expect', 'json', PHONE, '{"code":"[REDACTED]"}')
  await json(cwd, on, 'session', 'close')

  assert.equal(shown.code, 0)
  assert.doesNotMatch(one.out, /246810/)
  assert.match(one.out, /"code":"\[REDACTED\]"/)
  assert.equal(matched.error, undefined)
})

test('a key that matches more than one request reads the newest and says which it matched, as the report does; a seq reads the one it names, in code that says a case names it by its key (iter-1)', async () => {
  const { cwd, on, id } = await requestsSession()
  await send('POST', '/auth/phone', { phone: '+15550101' })
  await send('POST', '/auth/phone', { phone: '+15550102' })
  await send('GET', '/items?tab=all')

  const both = await turtle(cwd, on, 'expect', 'json', PHONE, '{"phone":"+15550102"}')
  const line = transcript(cwd, id).at(-1)!
  const [older, newer] = line.expect!.matched!
  const one = await json(cwd, on, 'expect', 'json', String(older), '{"phone":"+15550101"}')
  const alone = await json(cwd, on, 'expect', 'status', ITEMS, '200')
  const counted = await json(cwd, on, 'expect', 'requests', String(older), '1')

  assert.equal(both.code, 0)
  assert.deepEqual(line.expect!.matched, [older, newer])
  assert.deepEqual(line.expect!.seqs, [newer])
  assert.ok(newer! > older!)
  assert.match(
    both.out,
    new RegExp(
      `^matched 2 requests: seq ${older}, ${newer}; read ${newer}, the newest; give a seq to read another$`,
      'm',
    ),
  )
  assert.equal(
    one.data.code,
    `await expect(net!.request(${older})).toHaveJson({ phone: '+15550101' }) // seq ${older}: this session's alone; a case names the request by its key`,
  )
  assert.deepEqual([one.data.seqs, one.data.matched], [[older], undefined])
  assert.equal(alone.data.matched, undefined)
  assert.equal(counted.error.code, 'USAGE')

  await json(cwd, on, 'finding', '同一个号码发了两次')
  const { data } = await json(cwd, on, 'session', 'report')
  const report = readFileSync(data.acceptance, 'utf8')
  assert.match(
    report,
    new RegExp(`key 匹配了 2 条请求（seq ${older}、${newer}），读的是最新的 seq ${newer}`),
  )
})

test("turtle requests lists the requests of the window the matchers read, or of the whole session with --all, by --key too; a seq shows one, its response with it, redacted, and saves it in the session's requests/ (iter-1)", async () => {
  const { cwd, on, id } = await requestsSession()
  await send('POST', '/auth/phone', { phone: '+15550103', token: 'secret-token-value' })
  await send('GET', '/items?tab=all')

  const listed = await json(cwd, on, 'requests')
  const seqs = listed.data.requests.map(({ seq }: { seq: number }) => seq)
  const text = await turtle(cwd, on, 'requests')
  const phoneOnly = await json(cwd, on, 'requests', '--key', PHONE)
  const [phoneSeq] = phoneOnly.data.requests.map(({ seq }: { seq: number }) => seq)
  const one = await turtle(cwd, on, 'requests', String(phoneSeq))
  const saved = join(cwd, '.turtle', 'sessions', id, 'requests', `${phoneSeq}.json`)

  assert.equal(seqs.length, 2)
  assert.deepEqual(
    text.out
      .trim()
      .split('\n')
      .map((line) => line.split('  ').slice(2, 4)),
    [
      ['POST api.example.test/auth/phone', '200'],
      ['GET api.example.test/items?tab=all', '200'],
    ].map(([request, status]) => [request!.replace('?tab=all', ''), status]),
  )
  // The time tunnel logged it at, the same clock for every listing (iter-2)
  assert.match(text.out, /^\d+  \d\d:\d\d:\d\d(?:\.\d+)?  POST /)
  assert.equal(phoneOnly.data.requests.length, 1)
  assert.match(one.out, new RegExp(`^seq ${phoneSeq}  POST api.example.test/auth/phone  200`))
  assert.match(one.out, /^response body: \{"ok":true\}$/m)
  assert.match(one.out, new RegExp(`^saved: ${saved}$`, 'm'))
  const exchange = JSON.parse(readFileSync(saved, 'utf8'))
  assert.deepEqual(exchange.response.body, { ok: true })
  assert.notEqual(exchange.request.body.token, 'secret-token-value')
  assert.deepEqual(transcript(cwd, id).at(-1)!.requests, { seqs: [phoneSeq], saved })

  // After a finding, the window starts again; --all still has the whole session
  await json(cwd, on, 'finding', 'two requests')
  assert.equal(
    (await turtle(cwd, on, 'requests')).out,
    'no requests since the last verdict or finding\n',
  )
  assert.equal((await json(cwd, on, 'requests', '--all')).data.requests.length, 2)

  assert.equal((await json(cwd, on, 'requests', '999999999')).error.code, 'USAGE')
  assert.equal((await json(cwd, on, 'requests', String(phoneSeq), '--all')).error.code, 'USAGE')
  const { data } = await json(cwd, on, 'session', 'report')
  assert.match(readFileSync(data.acceptance, 'utf8'), new RegExp(`requests/${phoneSeq}\\.json`))
  // A token in a query stays out of the listing's JSON, as out of the matchers' (review 1)
  await send('GET', '/items?tab=all&access_token=SECRET123')
  const tokens = JSON.stringify((await json(cwd, on, 'requests', '--key', ITEMS)).data)
  assert.doesNotMatch(tokens, /SECRET123/)
  assert.match(tokens, /"tab":"all"/)
})

test('turtle requests marks the requests tunnel had no rule and no recording for, unmatched, as a run would fail on them (iter-2)', async (t) => {
  const { default_mode } = await tunnel.getConfig()
  await tunnel.setConfig({ default_mode: 'replay' })
  t.after(() => tunnel.setConfig({ default_mode }))
  const { cwd, on } = await requestsSession()
  await send('GET', '/items')
  await send('GET', '/nobody')

  const listed = await turtle(cwd, on, 'requests')

  const rows = listed.out
    .trim()
    .split('\n')
    .slice(0, -0 || undefined)
  assert.match(
    rows.find((row) => row.includes('/items'))!,
    /  200  GET:api\.example\.test\/items$/,
  )
  assert.match(
    rows.find((row) => row.includes('/nobody'))!,
    /  404  replay  unmatched$/,
  )
})

test("requests <seq> --path prints that field of the response's body whole, redacted as the rest is: what lies past the first 2000 characters too; a path that goes nowhere says how far it went, and --path without a seq is USAGE (iter-2)", async () => {
  const { cwd, on, id } = await requestsSession()
  const people = Array.from({ length: 40 }, (_, i) => ({ id: i, bio: 'x'.repeat(100) }))
  await tunnel.setRule({
    key: ITEMS,
    mode: 'json',
    json_response: {
      people,
      tabs: [{ id: 'all', picked: { total: 5, ids: [7, 8], token: 'abc' } }],
    },
  })
  await send('GET', '/items')
  const [seq] = (await json(cwd, on, 'requests', '--key', ITEMS)).data.requests.map(
    ({ seq }: { seq: number }) => seq,
  )

  const field = await turtle(cwd, on, 'requests', String(seq), '--path', 'tabs[0].picked')
  const dotted = await json(cwd, on, 'requests', String(seq), '--path', 'tabs.0.picked.total')
  const nowhere = await json(cwd, on, 'requests', String(seq), '--path', 'tabs[0].hidden')
  const noSeq = await json(cwd, on, 'requests', '--path', 'tabs')
  await json(cwd, on, 'finding', '服务端给了五个')
  await turtle(cwd, on, 'session', 'close')
  const report = readFileSync(
    (await json(cwd, on, 'session', 'report', '-s', id)).data.acceptance,
    'utf8',
  )

  assert.match(
    field.out,
    /\ntabs\[0\]\.picked: \{\n {2}"total": 5,\n {2}"ids": \[\n {4}7,\n {4}8\n {2}\],\n {2}"token": "\[REDACTED\]"\n\}\nsaved: /,
  )
  assert.equal(dotted.data.value, 5)
  assert.equal(nowhere.error.code, 'USAGE')
  assert.match(nowhere.error.message, /tabs\.0 has no hidden; it has id, picked/)
  assert.equal(noSeq.error.code, 'USAGE')
  assert.match(
    report,
    new RegExp(`- #\\d+ \\d\\d:\\d\\d:\\d\\d 请求 seq ${seq} 的 \`tabs\\[0\\]\\.picked\`：`),
  )
})

test('turtle fault makes an endpoint go wrong in a session, echoing the net.fault() of a case; clear puts its rule back as it was, echoing net.unfault(), and session close every rule its faults changed (iter-1)', async () => {
  const { cwd, on, id } = await requestsSession()
  const phoneBefore = await tunnel.listRules(PHONE)
  const itemsBefore = await tunnel.listRules(ITEMS)

  const delayed = await turtle(cwd, on, 'fault', PHONE, 'delay', '--ms', '400')
  let started = Date.now()
  await send('POST', '/auth/phone', { phone: '+15550104' })
  const slow = Date.now() - started
  const cleared = await turtle(cwd, on, 'fault', PHONE, 'clear')
  const phoneCleared = await tunnel.listRules(PHONE)
  const down = await json(
    cwd,
    on,
    'fault',
    ITEMS,
    'status',
    '--status',
    '503',
    '--body',
    '{"error":"down"}',
  )
  const status = await send('GET', '/items')
  // A delay in its place answers as the rule did before the session's fault, held
  await json(cwd, on, 'fault', ITEMS, 'delay', '--ms', '300')
  started = Date.now()
  const passed = await send('GET', '/items')
  const held = Date.now() - started
  const refused = await Promise.all(
    [
      [PHONE, 'delay'],
      [PHONE, 'boom'],
      ['items', 'delay', '--ms', '10'],
      [PHONE, 'clear'],
      [ITEMS, 'status', '--status', '503', '--body', '[1]'],
    ].map(async (argv) => (await json(cwd, on, 'fault', ...argv)).error?.code),
  )
  // A key in another spelling is the same rule's, as tunnel reads it
  await json(cwd, on, 'fault', PHONE, 'close')
  const clearedSpelled = await json(
    cwd,
    on,
    'fault',
    PHONE.replace('api.example', 'API.Example'),
    'clear',
  )
  const phoneAgain = await tunnel.listRules(PHONE)
  await json(cwd, on, 'finding', '列表接口挂了')
  const closed = await turtle(cwd, on, 'session', 'close')
  const report = readFileSync(
    (await json(cwd, on, 'session', 'report', '-s', id)).data.acceptance,
    'utf8',
  )

  assert.match(report, /故障 `await net!\.fault\('GET:api\.example\.test\/items', 'status'/)
  assert.match(report, /撤掉 `POST:api\.example\.test\/auth\/phone` 的故障（clear）/)
  assert.equal(delayed.out, `await net!.fault('${PHONE}', 'delay', { ms: 400 })\n`)
  assert.ok(slow >= 350, `${slow} ms`)
  assert.equal(cleared.out, `await net!.unfault('${PHONE}')\n`)
  assert.deepEqual(phoneCleared, phoneBefore)
  assert.equal(
    down.data.code,
    `await net!.fault('${ITEMS}', 'status', { status: 503, body: { error: 'down' } })`,
  )
  assert.equal(status, 503)
  assert.equal(passed, 200)
  assert.ok(held >= 250, `${held} ms`)
  assert.deepEqual(refused, ['USAGE', 'USAGE', 'USAGE', 'USAGE', 'USAGE'])
  assert.match(closed.out, /put back the rules its faults changed/)
  assert.deepEqual(await tunnel.listRules(ITEMS), itemsBefore)
  assert.deepEqual(await tunnel.listRules(PHONE), phoneBefore)
  assert.deepEqual(
    transcript(cwd, id).flatMap(({ fault, ok }) => (fault && ok ? [fault.kind] : [])),
    ['delay', 'clear', 'status', 'delay', 'close', 'clear'],
  )
  assert.equal(clearedSpelled.code, 0)
  assert.deepEqual(phoneAgain, phoneBefore)
  assert.equal(
    transcript(cwd, id).find(({ fault }) => fault?.kind === 'clear')?.fault?.code,
    `await net!.unfault('${PHONE}')`,
  )
})

test('a session checks the requests sent since it opened with the network matchers of a case, and echoes the line of code that makes the same check', async () => {
  const { cwd, on, id } = await requestsSession()
  await send('POST', '/auth/phone', { phone: '+15550100' })
  await send('GET', '/items?tab=all')
  const drivers = on.state.drivers.length

  const body = await turtle(cwd, on, 'expect', 'json', PHONE, '{"phone":"+15550100"}')
  const status = await turtle(cwd, on, 'expect', 'status', PHONE, '200')
  const header = await turtle(
    cwd,
    on,
    'expect',
    'header',
    PHONE,
    'application/json',
    '--header',
    'content-type',
  )
  const query = await turtle(cwd, on, 'expect', 'query', ITEMS, '{"tab":"all"}')
  const count = await turtle(cwd, on, 'expect', 'requests', PHONE, '1')

  assert.deepEqual(
    [body, status, header, query, count].map(({ code, out }) => [code, out]),
    [
      [0, `await expect(net!.request('${PHONE}')).toHaveJson({ phone: '+15550100' })\n`],
      [0, `await expect(net!.request('${PHONE}')).toHaveStatus(200)\n`],
      [
        0,
        `await expect(net!.request('${PHONE}')).toHaveHeader('content-type', 'application/json')\n`,
      ],
      [0, `await expect(net!.request('${ITEMS}')).toHaveQuery({ tab: 'all' })\n`],
      [0, `await expect(net!.requests({ key: '${PHONE}' })).toHaveLength(1)\n`],
    ],
  )
  const lines = transcript(cwd, id).filter(({ op }) => op === 'expect')
  assert.equal(lines.length, 5)
  assert.match(lines[0]!.expect!.code, /toHaveJson/)
  assert.equal(lines[0]!.expect!.seqs!.length, 1)
  // No device for a request: the call reached none
  assert.deepEqual(
    lines.map(({ interrupts }) => interrupts),
    [null, null, null, null, null],
  )
  assert.equal(on.state.drivers.length, drivers)
})

test("a request matcher that does not hold fails as a case's does, ASSERTION_FAILED with what it read; one given what is no JSON, or no request key, is USAGE", async () => {
  const { cwd, on } = await requestsSession()
  await send('POST', '/auth/phone', { phone: '+15550100' })

  const wrong = await json(cwd, on, 'expect', 'json', PHONE, '{"phone":"+19999999999"}')
  const notJson = await json(cwd, on, 'expect', 'json', PHONE, '{phone')
  const notKey = await json(cwd, on, 'expect', 'status', 'e4', '200')

  assert.deepEqual([wrong.code, wrong.error.code], [1, 'ASSERTION_FAILED'])
  assert.equal(wrong.error.data.matcher, 'toHaveJson')
  assert.equal(wrong.error.data.locator, `net.request('${PHONE}')`)
  assert.deepEqual([notJson.code, notJson.error.code], [2, 'USAGE'])
  assert.deepEqual([notKey.code, notKey.error.code], [2, 'USAGE'])
  assert.match(notKey.error.message, /request key/)
})

const EVENTS = 'POST:api.example.test/events'

/** requestsSession(), with a rule that answers EVENTS: the uploads of an analytics SDK */
async function eventsSession() {
  const opened = await requestsSession()
  await tunnel.setRule({ key: EVENTS, mode: 'json', json_response: {} })
  after(() => tunnel.deleteRule(EVENTS))
  return opened
}

/** An event as an analytics SDK batches it: its properties a string that holds JSON */
const event = (name: string, properties: Record<string, unknown>) => ({
  event: name,
  properties: JSON.stringify(properties),
})

test('expect item finds an item of an array in the JSON bodies of the requests a key matches in the window, any of them, and echoes toHaveItem; expect json reads a field that holds JSON by its content', async () => {
  const { cwd, on, id } = await eventsSession()
  const drivers = on.state.drivers.length
  await send('POST', '/events', [event('item_opened', { tab: 'tab_one', position: 2 })])
  await send('POST', '/events', [event('list_shown', { tab: 'tab_two' })])
  const [first, second] = (await json(cwd, on, 'requests', '--key', EVENTS)).data.requests.map(
    ({ seq }: { seq: number }) => seq,
  )

  const found = await turtle(
    cwd,
    on,
    'expect',
    'item',
    EVENTS,
    '{"event":"item_opened","properties":{"position":2}}',
  )
  const timed = await turtle(
    cwd,
    on,
    'expect',
    'item',
    EVENTS,
    '{"event":"list_shown"}',
    '--timeout',
    '3000',
  )
  const body = await json(cwd, on, 'expect', 'json', EVENTS, '[{"properties":{"tab":"tab_two"}}]')

  assert.deepEqual(
    [found, timed].map(({ code, out }) => [code, out]),
    [
      [
        0,
        `await expect(net!.requests({ key: '${EVENTS}' })).toHaveItem({ event: 'item_opened', properties: { position: 2 } })\n`,
      ],
      [
        0,
        `await expect(net!.requests({ key: '${EVENTS}' })).toHaveItem({ event: 'list_shown' }, { timeout: 3000 })\n`,
      ],
    ],
  )
  assert.equal(body.error, undefined)
  assert.equal(
    body.data.code,
    `await expect(net!.request('${EVENTS}')).toHaveJson([{ properties: { tab: 'tab_two' } }])`,
  )
  // The request the item was in
  const lines = transcript(cwd, id).filter(({ op }) => op === 'expect')
  assert.deepEqual(
    lines.map(({ expect }) => [expect!.seqs, expect!.matched]),
    [
      [[first], undefined],
      [[second], undefined],
      [[second], [first, second]],
    ],
  )
  assert.equal(on.state.drivers.length, drivers)
})

test('expect item that does not hold fails as in a case, with the items it read, and keeps every request it read; one given what is no JSON, or a seq, is USAGE; after a finding, what came before is not read', async () => {
  const { cwd, on, id } = await eventsSession()
  await send('POST', '/events', [event('list_shown', { tab: 'tab_two' })])
  await send('POST', '/events', [event('list_shown', { tab: 'tab_two' })])
  const seqs = (await json(cwd, on, 'requests', '--key', EVENTS)).data.requests.map(
    ({ seq }: { seq: number }) => seq,
  )

  const wrong = await json(
    cwd,
    on,
    'expect',
    'item',
    EVENTS,
    '{"event":"item_opened"}',
    '--timeout',
    '200',
  )
  const notJson = await json(cwd, on, 'expect', 'item', EVENTS, '{event')
  const bySeq = await json(cwd, on, 'expect', 'item', String(seqs[0]), '{"event":"list_shown"}')
  await json(cwd, on, 'finding', 'the list was shown twice')
  const gone = await json(
    cwd,
    on,
    'expect',
    'item',
    EVENTS,
    '{"event":"list_shown"}',
    '--timeout',
    '200',
  )

  assert.deepEqual([wrong.code, wrong.error.code], [1, 'ASSERTION_FAILED'])
  assert.equal(wrong.error.data.matcher, 'toHaveItem')
  assert.equal(wrong.error.data.locator, `net.requests({ key: '${EVENTS}' })`)
  assert.match(
    wrong.error.message,
    /: got 2 items in 2 requests, none with these fields: \{"event":"list_shown"\} ×2 after 200 ms$/,
  )
  const [failed] = transcript(cwd, id).filter(({ op, ok }) => op === 'expect' && !ok)
  assert.deepEqual(failed!.expect!.seqs, seqs)
  assert.deepEqual([notJson.code, notJson.error.code], [2, 'USAGE'])
  assert.deepEqual([bySeq.code, bySeq.error.code], [2, 'USAGE'])
  assert.match(bySeq.error.message, /^expect item takes a request key/)
  assert.deepEqual(
    [gone.code, gone.error.code, gone.error.data.kind],
    [1, 'ASSERTION_FAILED', 'not-found'],
  )
  assert.match(gone.error.message, /: nothing matched after 200 ms$/)
})

test('a request matcher in a session of a project with no tunnel is CONFIG_INVALID', async () => {
  const { cwd, on } = await opened()

  const none = await json(cwd, on, 'expect', 'status', PHONE, '200')

  assert.deepEqual([none.code, none.error.code], [2, 'CONFIG_INVALID'])
})

// ---- Intents (intent-acceptance, step 3)

const INTENT = [
  '---',
  'id: APP-REG-I01',
  'priority: P0',
  '---',
  '## 预期行为',
  '1. 号码格式不对时不能继续',
  '2. 输入正确验证码后进入资料页',
  '',
].join('\n')

test('turtle note records what came from outside the session in the window, a file of it copied in and redacted; with --behavior or --finding it remarks on that verdict or finding, a closed session too, in no window (iter-2)', async () => {
  const cwd = project()
  write(cwd, {
    'intents/APP-REG-I01.md': INTENT,
    'curl.txt': 'HTTP/1.1 404\nAuthorization: Bearer s3cr3t-t0ken-value\n',
  })
  const on = phone()
  const { data } = await json(cwd, on, 'session', 'open', '--intent', 'intents/APP-REG-I01.md')
  const id = data.sessionId as string

  const noted = await turtle(
    cwd,
    on,
    'note',
    'the photo host answers 404 to curl',
    '--file',
    'curl.txt',
  )
  await json(cwd, on, 'verdict', '1', 'holds', 'the grey placeholder shows')
  const early = await json(cwd, on, 'note', 'about 2', '--behavior', '2')
  await json(cwd, on, 'finding', 'the badge stays')
  await turtle(cwd, on, 'session', 'close')
  const closed = await json(cwd, on, 'note', 'more')
  const later = await turtle(
    cwd,
    on,
    'note',
    '-s',
    id,
    'a later session showed it on 1 of 5',
    '--behavior',
    '1',
  )
  const onF1 = await turtle(
    cwd,
    on,
    'note',
    '-s',
    id,
    'it goes after a cold start',
    '--finding',
    '1',
  )
  const noF2 = await json(cwd, on, 'note', '-s', id, 'x', '--finding', '2')
  const report = readFileSync(
    (await json(cwd, on, 'session', 'report', '-s', id)).data.acceptance,
    'utf8',
  )

  assert.match(noted.out, /^noted, with \.turtle\/sessions\/[0-9a-f]+\/notes\/\d+-curl\.txt\n$/)
  const copy = transcript(cwd, id)[1]?.note?.file!
  assert.match(readFileSync(copy, 'utf8'), /Authorization: \[REDACTED\]/)
  assert.doesNotMatch(readFileSync(copy, 'utf8'), /s3cr3t/)
  assert.equal(early.error.code, 'USAGE')
  assert.equal(closed.error.code, 'SESSION_NOT_FOUND')
  assert.equal(later.out, 'a remark on behavior 1\n')
  assert.equal(onF1.out, 'a remark on F1\n')
  assert.equal(noF2.error.code, 'USAGE')
  // In behavior 1's evidence, and the remarks under it and under F1
  assert.match(
    report,
    /- #2 \d\d:\d\d:\d\d 备注：the photo host answers 404 to curl（文件 `\.turtle\/sessions\/[0-9a-f]+\/notes\/\d+-curl\.txt`）/,
  )
  assert.match(report, /备注：\n- #\d+ a later session showed it on 1 of 5\n/)
  assert.match(
    report,
    /### F1\. the badge stays\n[\s\S]*备注：\n- #\d+ it goes after a cold start\n/,
  )
  assert.doesNotMatch(report, /没有归到任何一条/)
})

test("session open --intent on a draft says so, with the questions it leaves open, its own and its coverage.md's, which session.json and the report keep; the report says the scenario is the command line's in place of the intent's (iter-2)", async () => {
  const cwd = project(ON_TUNNEL)
  write(cwd, LIST_SCENARIO)
  write(cwd, { 'scenarios/other.scenario.json': JSON.stringify({ mocks: [] }) })
  write(cwd, {
    'intents/list-two/APP-Y-I01.md': [
      '---',
      'id: APP-Y-I01',
      'status: draft',
      'network: scenarios/list-two.scenario.json',
      '---',
      '## 预期行为',
      '1. 有新条目时显示计数',
      '',
      '## 待确认',
      '1. 计数有上限吗',
      '',
    ].join('\n'),
    'intents/list-two/coverage.md': [
      '## 待确认',
      '1. Q1 列表空了还显示标题吗',
      '   - 开发验收看到：显示',
      '2. Q2 没登录也显示吗',
      '',
    ].join('\n'),
    'intents/APP-Y-I02.md': ['---', 'id: APP-Y-I02', '---', '## 预期行为', '1. 一', ''].join('\n'),
  })
  const on = phone()

  const draft = await turtle(
    cwd,
    on,
    ...['session', 'open', '--intent', 'intents/list-two/APP-Y-I01.md'],
    ...['--scenario', 'scenarios/other.scenario.json'],
  )
  const id = /^session ([0-9a-f]+)/.exec(draft.out)![1]!
  await json(cwd, on, 'verdict', '1', 'unchecked', 'Q1 decides it')
  await turtle(cwd, on, 'session', 'close')
  const report = readFileSync(
    (await json(cwd, on, 'session', 'report', '-s', id)).data.acceptance,
    'utf8',
  )
  const plain = await turtle(cwd, on, 'session', 'open', '--intent', 'intents/APP-Y-I02.md')
  await turtle(cwd, on, 'session', 'close')

  assert.match(
    draft.out,
    /\nstatus: draft\nopen questions:\n- 计数有上限吗\n- coverage\.md: Q1 列表空了还显示标题吗\n- coverage\.md: Q2 没登录也显示吗\n$/,
  )
  assert.deepEqual(sessionFile(cwd, id).intent?.questions, [
    { from: 'intent', text: '计数有上限吗' },
    { from: 'coverage', text: 'Q1 列表空了还显示标题吗' },
    { from: 'coverage', text: 'Q2 没登录也显示吗' },
  ])
  assert.equal(sessionFile(cwd, id).intent?.network, 'scenarios/list-two.scenario.json')
  assert.match(
    report,
    /- 意图：`intents\/list-two\/APP-Y-I01\.md`，草稿\n- 待确认（打开会话时）：\n {2}- 计数有上限吗\n {2}- coverage\.md：Q1 列表空了还显示标题吗\n/,
  )
  assert.match(
    report,
    /- 场景：`scenarios\/other\.scenario\.json`（命令行给的；意图写的是 `scenarios\/list-two\.scenario\.json`）\n/,
  )
  assert.doesNotMatch(plain.out, /status:|open questions/)
})

test("session open --intent on a draft lists of coverage.md's questions those its behaviors wait on, as coverage.md says, and how many more it has; the report too (iter-3)", async () => {
  const cwd = project()
  write(cwd, {
    'intents/list-two/APP-Y-I01.md': [
      '---',
      'id: APP-Y-I01',
      'status: draft',
      '---',
      '## 预期行为',
      '1. 有新条目时显示计数',
      '2. 计数到 99 以后显示 99+',
      '',
    ].join('\n'),
    'intents/list-two/coverage.md': [
      '## 需求条目',
      '| # | 条目 | 出处 | 意图 |',
      '| --- | --- | --- | --- |',
      '| 1 | 计数 | PRD | APP-Y-I01#1 |',
      '| 2 | 封顶 | PRD | APP-Y-I01#2；待确认 Q3 |',
      '| 3 | 订阅 | PRD | 待确认 Q2 |',
      '',
      '## 待确认',
      '1. Q1 列表空了还显示标题吗',
      '2. Q2 没登录也显示吗',
      '3. Q3 计数有上限吗',
      '',
    ].join('\n'),
  })
  const on = phone()

  const draft = await turtle(
    cwd,
    on,
    'session',
    'open',
    '--intent',
    'intents/list-two/APP-Y-I01.md',
  )
  const id = /^session ([0-9a-f]+)/.exec(draft.out)![1]!
  await turtle(cwd, on, 'session', 'close')
  const report = readFileSync(
    (await json(cwd, on, 'session', 'report', '-s', id)).data.acceptance,
    'utf8',
  )

  assert.match(
    draft.out,
    /\nopen questions:\n- coverage\.md: Q3 计数有上限吗\n- coverage\.md: 2 more open questions, which no behavior of this intent waits on\n$/,
  )
  assert.equal(sessionFile(cwd, id).intent?.moreQuestions, 2)
  assert.match(
    report,
    /- 待确认（打开会话时）：\n {2}- coverage\.md：Q3 计数有上限吗\n {2}- coverage\.md 里还有 2 个待确认问题，这条意图的预期行为都不依赖它们\n/,
  )
})

test('finding takes --reason, what was found at length under its title, and --cite, earlier calls that are its evidence too: a finding that cites calls is no finding without evidence; a number after it is USAGE (iter-2)', async () => {
  const { cwd, on, id } = await opened()

  await json(cwd, on, 'observe')
  await json(cwd, on, 'act', 'tap', CART_TAB)
  await json(cwd, on, 'finding', '列表打开了')
  const late = await json(cwd, on, 'finding', 'x', '--cite', '9')
  const cited = await turtle(
    cwd,
    on,
    ...['finding', 'the profile opens the next person at once'],
    ...[
      '--reason',
      'after the pass on the profile, the next one opened: what Q1 asks',
      '--cite',
      '3',
    ],
  )
  await turtle(cwd, on, 'session', 'close')
  const report = readFileSync(
    (await json(cwd, on, 'session', 'report', '-s', id)).data.acceptance,
    'utf8',
  )

  assert.equal(late.error.code, 'USAGE')
  assert.equal(cited.out, 'finding: the profile opens the next person at once\n')
  assert.deepEqual(transcript(cwd, id).at(-2)?.finding, {
    title: 'the profile opens the next person at once',
    reason: 'after the pass on the profile, the next one opened: what Q1 asks',
    cite: [3],
  })
  assert.match(
    report,
    /### F2\. the profile opens the next person at once\n\nafter the pass on the profile, the next one opened: what Q1 asks\n\n- 没有调用\n- 引用：\n {2}- #3 \d\d:\d\d:\d\d .*tab_cart.*tap\(\)/,
  )
  assert.doesNotMatch(report, /发现 F2 没有证据/)
})

test('note --file takes a text whose 8 KB read ends inside a character for the text it is, and redacts it: no token is copied raw (review 4)', async () => {
  const { cwd, on, id } = await opened()
  const head = 'Authorization: Bearer s3cr3t-t0ken-value-x\n'
  // So many 3-byte characters that the 8192nd byte falls inside one
  const body = '中'.repeat(Math.ceil((8192 - head.length) / 3) + 100)
  assert.notEqual((8192 - Buffer.byteLength(head)) % 3, 0)
  write(cwd, { 'dump.txt': `${head}${body}\n` })

  await turtle(cwd, on, 'note', 'what the dump said', '--file', 'dump.txt')

  const copy = transcript(cwd, id).at(-1)!.note!.file!
  assert.ok(copy.endsWith(`/notes/${transcript(cwd, id).length}-dump.txt`))
  const text = readFileSync(copy, 'utf8')
  assert.doesNotMatch(text, /s3cr3t/)
  assert.match(text, /^Authorization: \[REDACTED\]\n中中/)
})

test("a note's text loses its tokens and nothing else, in the report and in the transcript's args alike: a word and a colon in a sentence is no header (iter-2)", async () => {
  const { cwd, on, id } = await opened()
  const said =
    'Build check, outside the session: build.json says ref feat/x at 550b5552, Bearer abc.def-ghi'

  await turtle(cwd, on, 'note', said)

  const line = transcript(cwd, id).at(-1)!
  const kept =
    'Build check, outside the session: build.json says ref feat/x at 550b5552, Bearer [REDACTED]'
  assert.equal(line.note?.text, kept)
  assert.equal(line.args['text'], kept)
})

test('review: hidden after a check that passed but was weak by its text is not unseen, the text was found; hidden after hidden that passed is, as nothing was found (iter-2)', async () => {
  const { cwd, on } = await opened()

  await json(cwd, on, 'expect', 'text', '--text', 'Owen Kessler', 'Owen Kessler')
  // A screen Owen Kessler has gone from
  on.state.screen = screenOf(node({ text: 'Something else' }))
  const afterWeak = await turtle(cwd, on, 'expect', 'hidden', '--text', 'Owen Kessler')
  await json(cwd, on, 'expect', 'hidden', '--text', 'Nobody here')
  const afterHidden = await turtle(cwd, on, 'expect', 'hidden', '--text', 'Nobody here')

  assert.deepEqual([afterWeak.code, afterHidden.code], [0, 0])
  assert.doesNotMatch(afterWeak.out, /unseen:/)
  assert.match(afterHidden.out, /unseen:/)
})

test('session open --intent keeps the intent in the session, its behaviors by number, and says so in the transcript', async () => {
  const cwd = project()
  write(cwd, { 'intents/APP-REG-I01.md': INTENT })
  const on = phone()

  const { code, data } = await json(
    cwd,
    on,
    'session',
    'open',
    '--intent',
    'intents/APP-REG-I01.md',
  )

  assert.equal(code, 0)
  assert.deepEqual(sessionFile(cwd, data.sessionId).intent, {
    file: 'intents/APP-REG-I01.md',
    id: 'APP-REG-I01',
    behaviors: [
      { n: 1, text: '号码格式不对时不能继续' },
      { n: 2, text: '输入正确验证码后进入资料页' },
    ],
    language: 'zh',
  })
  assert.deepEqual(transcript(cwd, data.sessionId)[0]?.args, { intent: 'intents/APP-REG-I01.md' })
})

test('session open --intent on an md that is no intent, or is not there, is CONFIG_INVALID naming the line, and opens nothing', async () => {
  const cwd = project()
  write(cwd, { 'intents/BAD.md': '---\nid: BAD\n---\n## 预期行为\n2. b\n' })
  const on = phone()

  const bad = await json(cwd, on, 'session', 'open', '--intent', 'intents/BAD.md')
  const missing = await json(cwd, on, 'session', 'open', '--intent', 'intents/NONE.md')

  assert.deepEqual([bad.code, bad.error.code], [2, 'CONFIG_INVALID'])
  assert.match(bad.error.message, /^intents\/BAD\.md:5: behavior 2 comes first/)
  assert.deepEqual([missing.code, missing.error.code], [2, 'CONFIG_INVALID'])
  assert.deepEqual(on.state.server.ensured, [])
  assert.equal(existsSync(join(cwd, '.turtle', 'sessions')), false)
})

// ---- Verdicts and findings (intent-acceptance, step 4)

test('verdict --cite names earlier calls by their numbers in the transcript as its evidence too, kept with the verdict; a number that is no call before it is USAGE (iter-1)', async () => {
  const cwd = project()
  write(cwd, { 'intents/APP-REG-I01.md': INTENT })
  const on = phone()
  const { data } = await json(cwd, on, 'session', 'open', '--intent', 'intents/APP-REG-I01.md')
  const id = data.sessionId as string
  await json(cwd, on, 'observe')
  await json(cwd, on, 'expect', 'visible', '--id', 'messages_title')
  await json(cwd, on, 'verdict', '1', 'holds', 'shown')

  const cited = await json(cwd, on, 'verdict', '2', 'holds', 'its request', '--cite', '#3,2,3')
  const refused = await Promise.all(
    ['0', '6', 'x', '1,'].map(
      async (cite) =>
        (await json(cwd, on, 'verdict', '2', 'holds', 'why', '--cite', cite)).error?.code,
    ),
  )

  assert.equal(cited.code, 0)
  assert.deepEqual(transcript(cwd, id)[4]?.verdict, {
    n: 2,
    result: 'holds',
    reason: 'its request',
    cite: [2, 3],
  })
  assert.deepEqual(refused, ['USAGE', 'USAGE', 'USAGE', 'USAGE'])
})

test('verdict gives a behavior of the intent its verdict and reason, in the transcript; a behavior with one takes another only with --again, another try of it, or --amend, a correction of the last; --unchecked-part goes with holds or fails (iter-2)', async () => {
  const cwd = project()
  write(cwd, { 'intents/APP-REG-I01.md': INTENT })
  const on = phone()
  const { data } = await json(cwd, on, 'session', 'open', '--intent', 'intents/APP-REG-I01.md')
  const drivers = on.state.drivers.length

  const first = await turtle(cwd, on, 'verdict', '2', 'fails', 'the code page did not open')
  const plain = await json(cwd, on, 'verdict', '2', 'holds', 'opened')
  const tried = await turtle(
    cwd,
    on,
    'verdict',
    '2',
    'holds',
    'opened',
    'after',
    'a',
    'wait',
    '--again',
  )
  const fixed = await turtle(
    cwd,
    on,
    ...['verdict', '2', 'holds', 'opened at once', '--amend'],
    ...['--unchecked-part', 'the page in Chinese'],
  )
  const both = await json(cwd, on, 'verdict', '2', 'holds', 'x', '--again', '--amend')
  const none = await json(cwd, on, 'verdict', '1', 'holds', 'x', '--amend')
  const part = await json(cwd, on, 'verdict', '1', 'unchecked', 'x', '--unchecked-part', 'y')

  assert.equal(first.code, 0)
  assert.equal(first.out, '2. 输入正确验证码后进入资料页: fails\n')
  assert.equal(plain.error.code, 'USAGE')
  assert.match(plain.error.message, /^behavior 2 has a verdict, #2: --again records another try/)
  assert.equal(tried.out, '2. 输入正确验证码后进入资料页: holds (try 2)\n')
  assert.equal(fixed.out, '2. 输入正确验证码后进入资料页: holds (in place of the verdict at #4)\n')
  assert.deepEqual([both.error.code, none.error.code, part.error.code], ['USAGE', 'USAGE', 'USAGE'])
  const verdicts = transcript(cwd, data.sessionId).flatMap(({ verdict }) =>
    verdict ? [verdict] : [],
  )
  assert.deepEqual(verdicts, [
    { n: 2, result: 'fails', reason: 'the code page did not open' },
    { n: 2, result: 'holds', reason: 'opened after a wait', again: true },
    {
      n: 2,
      result: 'holds',
      reason: 'opened at once',
      amend: true,
      uncheckedPart: 'the page in Chinese',
    },
  ])
  // A verdict reaches no device
  assert.equal(on.state.drivers.length, drivers)
})

test('verdict in a session with no intent, on a behavior the intent has not, with a result other than holds, fails or unchecked, or with no reason, is USAGE', async () => {
  const cwd = project()
  write(cwd, { 'intents/APP-REG-I01.md': INTENT })
  const on = phone()
  const plain = await json(cwd, on, 'session', 'open')
  const noIntent = await json(cwd, on, 'verdict', '-s', plain.data.sessionId, '1', 'holds', 'ok')
  const withIntent = await json(cwd, on, 'session', 'open', '--intent', 'intents/APP-REG-I01.md')
  const s = withIntent.data.sessionId

  const outOfRange = await json(cwd, on, 'verdict', '-s', s, '3', 'holds', 'ok')
  const result = await json(cwd, on, 'verdict', '-s', s, '1', 'passed', 'ok')
  const noReason = await json(cwd, on, 'verdict', '-s', s, '1', 'holds')

  for (const refused of [noIntent, outOfRange, result, noReason]) {
    assert.deepEqual([refused.code, refused.error.code], [2, 'USAGE'])
  }
  assert.match(noIntent.error.message, /verifies no intent/)
  assert.match(outOfRange.error.message, /behaviors 1 to 2, not 3/)
})

test('finding records what an exploration found, with no intent needed; an executor session takes neither finding nor verdict', async () => {
  const { cwd, on, id } = await opened()
  const found = await turtle(cwd, on, 'finding', 'the badge', 'stays after the row is read')
  const executor = await executing(5)
  const refusedFinding = await json(executor.cwd, executor.on, 'finding', '-s', executor.id, 'x')
  const refusedVerdict = await json(
    executor.cwd,
    executor.on,
    'verdict',
    '-s',
    executor.id,
    '1',
    'holds',
    'x',
  )

  assert.deepEqual([found.code, found.out], [0, 'finding: the badge stays after the row is read\n'])
  assert.deepEqual(
    transcript(cwd, id).flatMap(({ finding }) => (finding ? [finding] : [])),
    [{ title: 'the badge stays after the row is read' }],
  )
  assert.deepEqual([refusedFinding.code, refusedFinding.error.code], [2, 'USAGE'])
  assert.deepEqual([refusedVerdict.code, refusedVerdict.error.code], [2, 'USAGE'])
  // Nor the requests of iter-1
  const refusedRequests = await json(executor.cwd, executor.on, 'requests', '-s', executor.id)
  assert.deepEqual([refusedRequests.code, refusedRequests.error.code], [2, 'USAGE'])
})

test("the requests sent before a verdict or a finding are the last behavior's: the network matchers after it read from there", async () => {
  const { cwd, on } = await requestsSession()
  await send('POST', '/auth/phone', { phone: '+15550100' })
  assert.equal((await turtle(cwd, on, 'expect', 'requests', PHONE, '1')).code, 0)

  await turtle(cwd, on, 'finding', 'the phone was sent once')
  const afterFinding = await turtle(cwd, on, 'expect', 'requests', PHONE, '0')
  await send('POST', '/auth/phone', { phone: '+15550101' })
  const next = await turtle(cwd, on, 'expect', 'json', PHONE, '{"phone":"+15550101"}')

  assert.equal(afterFinding.code, 0)
  assert.equal(next.code, 0)
})

// ---- The acceptance report (intent-acceptance, step 5)

test('session report of a session that verified an intent writes acceptance.md from its transcript, and says where; one with no intent and no finding writes none', async () => {
  const cwd = project()
  write(cwd, { 'intents/APP-REG-I01.md': INTENT })
  const on = phone()
  const { data } = await json(cwd, on, 'session', 'open', '--intent', 'intents/APP-REG-I01.md')
  const id = data.sessionId
  await turtle(cwd, on, 'observe')
  await turtle(cwd, on, 'expect', 'visible', TITLE)
  await turtle(cwd, on, 'screenshot')
  await turtle(cwd, on, 'verdict', '1', 'holds', 'the title is shown')
  await turtle(cwd, on, 'session', 'close')

  const reported = await json(cwd, on, 'session', 'report', '-s', id)
  const plain = await opened()
  const none = await json(plain.cwd, plain.on, 'session', 'report')

  const file = join(cwd, '.turtle', 'sessions', id, 'acceptance.md')
  assert.equal(reported.data.acceptance, file)
  const report = readFileSync(file, 'utf8')
  assert.match(report, /^# 验收：APP-REG-I01\n/)
  assert.match(report, /\| 1\. 号码格式不对时不能继续 \| 成立 \| the title is shown \|/)
  assert.match(
    report,
    /- #3 \d\d:\d\d:\d\d `await expect\(screen\.getByTestId\('messages_title'\)\)\.toBeVisible\(\)`：通过/,
  )
  assert.match(
    report,
    /- #4 \d\d:\d\d:\d\d 截图 `\.turtle\/sessions\/[0-9a-f]{6}\/screenshot-\d+\.png`/,
  )
  assert.match(report, /- 预期行为 2 没有结论/)
  assert.equal(none.data.acceptance, undefined)
  assert.equal(existsSync(join(plain.cwd, '.turtle', 'sessions', plain.id, 'acceptance.md')), false)
})

test("the acceptance.md of an intent in English, by the heading of its behaviors, is in English, as the session keeps the intent's language (report-english)", async () => {
  const cwd = project()
  write(cwd, {
    'intents/APP-REG-I02.md':
      '---\nid: APP-REG-I02\n---\n## Expected behavior\n1. The title is shown\n',
  })
  const on = phone()
  const { data } = await json(cwd, on, 'session', 'open', '--intent', 'intents/APP-REG-I02.md')
  await turtle(cwd, on, 'expect', 'visible', TITLE)
  await turtle(cwd, on, 'verdict', '1', 'holds', 'the title is shown')
  await turtle(cwd, on, 'session', 'close')
  const reported = await json(cwd, on, 'session', 'report', '-s', data.sessionId)

  assert.equal(sessionFile(cwd, data.sessionId).intent?.language, 'en')
  const report = readFileSync(reported.data.acceptance, 'utf8')
  assert.match(report, /^# Acceptance: APP-REG-I02\n/)
  assert.match(report, /\| 1\. The title is shown \| holds \| the title is shown \|/)
  assert.deepEqual(chineseIn(report), [])
})

// ---- Review M1 of intent-acceptance: the paths it found untested

/** An admin URL nothing answers at: a port that was free a moment ago */
async function deadUrl(): Promise<string> {
  const server = createNetServer()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as { port: number }
  await new Promise<void>((resolve) => server.close(() => resolve()))
  return `http://127.0.0.1:${port}`
}

test('session open with a tunnel in turtle.config.ts that does not answer opens all the same, with no network; a request matcher then says the tunnel did not answer', async () => {
  const cwd = project({ adminUrl: await deadUrl() })
  const on = phone()

  const { code, data } = await json(cwd, on, 'session', 'open')
  const matcher = await json(cwd, on, 'expect', 'status', PHONE, '200')

  assert.equal(code, 0)
  assert.equal(sessionFile(cwd, data.sessionId).network, null)
  assert.deepEqual([matcher.code, matcher.error.code], [2, 'CONFIG_INVALID'])
  assert.match(matcher.error.message, /did not answer as the session opened/)
})

test('a session with no scenario closes with its tunnel gone', async () => {
  const own = await startTunnel({ proxyHost: '127.0.0.1' })
  const cwd = project({ adminUrl: own.adminUrl })
  const on = phone()
  const { data } = await json(cwd, on, 'session', 'open')
  assert.notEqual(sessionFile(cwd, data.sessionId).network, null)
  await own.stop()

  const closed = await json(cwd, on, 'session', 'close')

  assert.equal(closed.code, 0)
  assert.equal(closed.data.restored, undefined)
  assert.notEqual(sessionFile(cwd, data.sessionId).closedAt, null)
})

test('a request matcher that fails keeps the seq of the request it read in the transcript; status that does not hold fails as json does; requests takes a whole number', async () => {
  const { cwd, on, id } = await requestsSession()
  await send('POST', '/auth/phone', { phone: '+15550100' })

  const wrong = await json(cwd, on, 'expect', 'status', PHONE, '500')
  const fraction = await json(cwd, on, 'expect', 'requests', PHONE, '1.5')

  assert.deepEqual([wrong.code, wrong.error.code], [1, 'ASSERTION_FAILED'])
  assert.equal(wrong.error.data.matcher, 'toHaveStatus')
  assert.deepEqual([fraction.code, fraction.error.code], [2, 'USAGE'])
  const [failed] = transcript(cwd, id).filter(({ op, ok }) => op === 'expect' && !ok)
  assert.equal(failed!.expect!.seqs!.length, 1)
})

test("the requests sent before a verdict are the last behavior's too", async () => {
  const cwd = project(ON_TUNNEL)
  write(cwd, { 'intents/APP-REG-I01.md': INTENT })
  const on = phone()
  await tunnel.setRule({ key: PHONE, mode: 'json', json_response: { ok: true } })
  after(() => tunnel.deleteRule(PHONE))
  await json(cwd, on, 'session', 'open', '--intent', 'intents/APP-REG-I01.md')
  await send('POST', '/auth/phone', { phone: '+15550100' })
  const before = await turtle(cwd, on, 'expect', 'requests', PHONE, '1')

  await turtle(cwd, on, 'verdict', '1', 'holds', 'sent once')
  const afterVerdict = await turtle(cwd, on, 'expect', 'requests', PHONE, '0')

  assert.equal(before.code, 0)
  assert.equal(afterVerdict.code, 0)
})

test('review M2: header, query and requests that do not hold fail as in a case; expect query takes a JSON object and nothing else; a tunnel that did not answer says to close the session first', async () => {
  const { cwd, on } = await requestsSession()
  await send('POST', '/auth/phone', { phone: '+15550100' })
  await send('GET', '/items?tab=all')

  const header = await json(
    cwd,
    on,
    'expect',
    'header',
    PHONE,
    'text/plain',
    '--header',
    'content-type',
  )
  const query = await json(cwd, on, 'expect', 'query', ITEMS, '{"tab":"mine"}')
  const count = await json(cwd, on, 'expect', 'requests', PHONE, '2')
  const notObject = await Promise.all(
    ['[]', '1', 'true', 'null'].map((value) => json(cwd, on, 'expect', 'query', ITEMS, value)),
  )

  assert.deepEqual(
    [header, query, count].map(({ code, error }) => [code, error.code, error.data.matcher]),
    [
      [1, 'ASSERTION_FAILED', 'toHaveHeader'],
      [1, 'ASSERTION_FAILED', 'toHaveQuery'],
      [1, 'ASSERTION_FAILED', 'toHaveLength'],
    ],
  )
  for (const refused of notObject)
    assert.deepEqual([refused.code, refused.error.code], [2, 'USAGE'])

  const dead = project({ adminUrl: await deadUrl() })
  await json(dead, on, 'session', 'open')
  const none = await json(dead, on, 'expect', 'status', PHONE, '200')
  assert.match(none.error.hint, /turtle session close -s [0-9a-f]{6}, then open a session again/)
})

/** A session's project on a real iPhone, with the project's locale and the case DEMO-SET with
 *  `settings`: the devicectl lines run, and the fake iPhone (ios-real-device) */
function iphoneSession(
  settings: string[],
  net: { adminUrl: string } | false = false,
  named: { locale?: string; appPath?: string } = { locale: 'fr-FR' },
) {
  const cwd = tempDir('turtle-session-')
  const turtle = {
    cases: join(cwd, 'cases'),
    runs: join(cwd, 'runs'),
    snapshots: join(cwd, '.turtle', 'snapshots'),
    interrupts: REGISTRY,
    net,
    projects: { 'ios-real': named },
  }
  const use = `{ platform: 'ios', deviceType: 'real', deviceId: '${IPHONE}', bundleId: '${PKG}', autoAppLaunch: false }`
  writeFileSync(join(cwd, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(
    join(cwd, 'turtle.config.ts'),
    `export default { testDir: ${JSON.stringify(join(cwd, 'tests'))}, metadata: { turtle: ${JSON.stringify(turtle)} }, projects: [{ name: 'ios-real', use: ${use} }] }\n`,
  )
  write(cwd, {
    'cases/DEMO-SET.md': md('DEMO-SET').replace(
      '---\n## 步骤',
      ['settings:', ...settings.map((line) => `  ${line}`), '---\n## 步骤'].join('\n'),
    ),
  })
  const on = phone()
  on.state.listed = [
    {
      ...{ id: IPHONE, name: "Ada's iPhone", model: 'iPhone14,3' },
      ...{ platform: 'ios', type: 'real', state: 'online' },
    } as DeviceInfo,
  ]
  // The iPhone's address on its tunnel: this Mac's there, the one a forward listens at, is ::1
  const details = { connectionProperties: { tunnelIPAddress: '::9' } }
  const there = iphone()
  const { exec, lines } = phoneExec(there, {
    [`device info details --device ${IPHONE}`]: details,
  })
  const real: Phone = {
    ...on,
    deps: {
      ...on.deps,
      adb: async (args) => assert.fail(`adb ${args.join(' ')}`),
      run: () => assert.fail('it asked simctl'),
      exec: async (file, args, input) => {
        const said = await exec(file, args, input)
        if (args.includes('launch')) on.state.drivers.at(-1)!.bringToFront(PKG)
        return said
      },
      listen: (file, udid, exe) => {
        lines.push(`listen to ${exe} on ${udid}`)
        writeFileSync(file, '')
      },
    },
  }
  const launches = () => lines.filter((line) => line.startsWith('device process launch '))
  return { cwd, on, real, lines, launches, there }
}

test("on a real iPhone, session open launches the App with devicectl, in the project's language and the case's time zone, by its launch arguments and TZ, says what iOS has no setting of, and the App's version, whose install iOS gives no time of; turtle settings has the next launch in another zone (ios-real-device)", async () => {
  const { cwd, real, launches } = iphoneSession(['animations: off', 'timeZone: Asia/Tokyo'])
  const launched = (zone: string) =>
    `device process launch --device ${IPHONE} --environment-variables {"TZ":"${zone}"} -- ${PKG} -AppleLanguages (fr-FR) -AppleLocale fr_FR`

  const opened = await turtle(cwd, real, 'session', 'open', '--case', 'DEMO-SET')

  assert.equal(opened.code, 0, opened.err)
  assert.deepEqual(launches(), [launched('Asia/Tokyo')])
  assert.match(opened.out, /^app: com\.example\.app 2\.11\.0 \(1130\)$/m)
  assert.match(opened.out, /^settings: timeZone Asia\/Tokyo, the case's$/m)
  assert.match(opened.out, /^settings: animations: off is not set on iOS/m)
  assert.doesNotMatch(opened.out, /^device time: /m)

  const set = await turtle(cwd, real, 'settings', 'timeZone=Europe/Paris')
  assert.equal(set.code, 0, set.err)
  assert.match(set.out, /The App takes it at its next launch on iOS: act launch starts it again/)
  const again = await turtle(cwd, real, 'act', 'launch')
  assert.equal(again.code, 0, again.err)
  assert.deepEqual(launches(), [launched('Asia/Tokyo'), launched('Europe/Paris')])

  const closed = await json(cwd, real, 'session', 'close')
  assert.equal(closed.code, 0)
  assert.notEqual(closed.data.settingsRestored, false)
})

test("session open on a real iPhone that is locked, has another agent than this mobilecli's or not the App is DEVICE_NOT_READY with what to do, before anything is set or started; one not connected says so (ios-real-device)", async () => {
  const opening = async (change: (there: Iphone) => void, connected = true) => {
    const { cwd, on, real, lines, there } = iphoneSession([])
    change(there)
    if (!connected) on.state.listed = []
    const { code, error } = await json(cwd, real, 'session', 'open')
    assert.equal(code, 4)
    assert.equal(error.code, 'DEVICE_NOT_READY')
    assert.deepEqual(on.state.server.ensured, [])
    assert.ok(!lines.some((line) => / launch |^listen /.test(line)))
    return `${error.message}\n${error.hint}`
  }

  assert.match(await opening((there) => (there.locked = true)), /is locked: .*\nUnlock it/)
  assert.match(
    await opening((there) => (there.agent!.version = '1.0')),
    /is version 1\.0, .*\nnpx turtle device prepare/,
  )
  assert.match(
    await opening((there) => (there.installed = false)),
    /^the App \S+ is not installed on/,
  )
  assert.match(
    await opening(() => {}, false),
    /^no iPhone of project ios-real is connected.*\nPut it/,
  )
})

test("on a real iPhone, session open has the App's log listened to before its launch, as iOS keeps none to read later; turtle logs reads what was heard, redacted, and once the App is gone says so, with the crash report iOS has of it; close finds the crash, keeps the log redacted, and no log as it came (ios-real-device)", async () => {
  const { cwd, real, lines, there } = iphoneSession([])
  const opened = await json(cwd, real, 'session', 'open')
  assert.equal(opened.code, 0, JSON.stringify(opened.error))
  const listened = lines.indexOf(`listen to Example on ${IPHONE}`)
  assert.ok(listened !== -1 && listened < lines.findIndex((line) => line.includes(' launch ')))
  const dir = join(cwd, '.turtle', 'sessions', opened.data.sessionId)
  const heard = join(dir, 'phone-log.jsonl')
  // The process the launch started: the one before it, turtle stopped
  const pid = there.pid!
  const said = (second: number, what: string) => ({
    at: Date.now(),
    pid,
    time: `2026-12-17 17:12:${second}.100`,
    line: `12-17 17:12:${second}.100 ${pid} ${pid} ${what}`,
  })
  const entries = [
    said(14, 'E com.example.app:sync: sync failed: token=abc123'),
    said(15, 'F Example: Cart.swift:12: Fatal error: no cart'),
  ]
  writeFileSync(heard, entries.map((each) => `${JSON.stringify(each)}\n`).join(''))

  const running = await turtle(cwd, real, 'logs')
  there.pid = undefined
  there.crashes = ['Example-2026-12-17-171215.ips']
  const gone = await turtle(cwd, real, 'logs')
  const closed = await json(cwd, real, 'session', 'close')

  assert.match(running.out, / E com\.example\.app:sync: sync failed: token=\[REDACTED\]$/m)
  assert.doesNotMatch(running.out, /crash/)
  assert.match(
    gone.out,
    /turtle: com\.example\.app crashed: crash report Example-2026-12-17-171215\.ips$/m,
  )
  assert.equal(closed.code, 0)
  assert.equal(
    closed.data.crash,
    'crash report Example-2026-12-17-171215.ips (Cart.swift:12: Fatal error: no cart)',
  )
  assert.match(readFileSync(join(dir, 'logs.txt'), 'utf8'), /token=\[REDACTED\]\n/)
  assert.equal(existsSync(heard), false)
})

test("session close keeps what was heard of a real iPhone's App whose cable is out, and says that the iPhone did not answer; where logs.txt cannot be written it leaves what was heard as it came, and says where (R3 of the review)", async () => {
  for (const unwritable of [false, true]) {
    const { cwd, real, there } = iphoneSession([])
    const opened = await json(cwd, real, 'session', 'open')
    const dir = join(cwd, '.turtle', 'sessions', opened.data.sessionId)
    const heard = join(dir, 'phone-log.jsonl')
    const entry = {
      at: Date.now(),
      pid: there.pid!,
      time: '2026-12-17 17:12:15.100',
      line: '12-17 17:12:15.100 1 1 F Example: Cart.swift:12: Fatal error: no cart',
    }
    writeFileSync(heard, `${JSON.stringify(entry)}\n`)
    if (unwritable) mkdirSync(join(dir, 'logs.txt'))
    real.deps.exec = async () => {
      throw NO_PHONE(IPHONE)
    }

    const logs = await turtle(cwd, real, 'logs')
    const closed = await turtle(cwd, real, 'session', 'close')

    assert.equal(logs.code, 0, logs.err)
    assert.match(logs.out, /Fatal error: no cart\n.*the iPhone did not answer/)
    assert.equal(closed.code, 0, closed.err)
    // What listens ends by it
    assert.equal(existsSync(heard), false)
    if (unwritable) {
      assert.match(
        closed.out,
        /^logs\.txt could not be written: .*phone-log\.kept\.jsonl, not redacted: delete it/m,
      )
      assert.match(readFileSync(join(dir, 'phone-log.kept.jsonl'), 'utf8'), /no cart/)
    } else {
      assert.match(closed.out, /^the iPhone did not answer: logs\.txt has .* till then/m)
      assert.match(readFileSync(join(dir, 'logs.txt'), 'utf8'), /Fatal error: no cart\n/)
    }
  }
})

test("a real iPhone's own name, its owner's often, is in nothing a session keeps or says: its model is (S6 of the review)", async () => {
  const { cwd, real } = iphoneSession([])
  const opened = await json(cwd, real, 'session', 'open')
  const file = join(cwd, '.turtle', 'sessions', opened.data.sessionId, 'session.json')
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).device.name, 'iPhone14,3')

  const { error } = await json(cwd, real, 'session', 'open', '--device', 'another')
  assert.equal(error.code, 'DEVICE_NOT_READY')
  assert.equal(error.data.devices[0].name, 'iPhone14,3')
  assert.doesNotMatch(JSON.stringify([opened, error]), /Ada/)
})

test('on a real iPhone, act launch --snapshot and session open --snapshot put a snapshot back with the build the project names in appPath; without one both are USAGE that says to name it (ios-real-device)', async () => {
  const appPath = buildOf({ id: PKG })
  for (const named of [{ appPath }, {}]) {
    const { cwd, real, lines } = iphoneSession(['timeZone: Asia/Tokyo'], false, named)
    const files = iosSnapshotFiles(join(cwd, '.turtle', 'snapshots'), 'logged-in')
    await saveOffPhone(real.deps.exec!, IPHONE, PKG, files, { settle: 0 })
    const installs = () => lines.filter((line) => line.startsWith('device install app '))
    const { data } = await json(cwd, real, 'session', 'open')

    const launched = await json(cwd, real, 'act', 'launch', '--snapshot', 'logged-in')
    await json(cwd, real, 'session', 'close', '-s', data.id)
    const opened = await json(cwd, real, 'session', 'open', '--snapshot', 'logged-in')

    if ('appPath' in named) {
      assert.deepEqual([launched.code, opened.code], [0, 0])
      const install = `device install app --device ${IPHONE} ${appPath}`
      assert.deepEqual(installs(), [install, install])
    } else {
      assert.deepEqual([launched.error.code, opened.error.code], ['USAGE', 'USAGE'])
      assert.match(launched.error.hint, /appPath/)
      assert.deepEqual(installs(), [])
    }
  }
})

test('session open --snapshot that the config and the files alone refuse, a snapshot of that name not there, or on a real iPhone no appPath or one of another App, refuses before it starts anything: no mobilecli server, nothing listening, nothing on the device (ios-real-device)', async () => {
  const refused = async (named: { appPath?: string }, snapshot: string) => {
    const { cwd, on, real, lines } = iphoneSession([], false, { locale: 'fr-FR', ...named })
    const files = iosSnapshotFiles(join(cwd, '.turtle', 'snapshots'), 'logged-in')
    await saveOffPhone(real.deps.exec!, IPHONE, PKG, files, { settle: 0 })
    lines.length = 0
    const { code, error } = await json(cwd, real, 'session', 'open', '--snapshot', snapshot)
    assert.deepEqual(on.state.server.ensured, [], error.message)
    assert.deepEqual(lines, [], error.message)
    assert.equal(existsSync(join(cwd, '.turtle', 'sessions')), false)
    return [code, error.code]
  }

  assert.deepEqual(await refused({}, 'logged-in'), [2, 'USAGE'])
  assert.deepEqual(await refused({ appPath: buildOf({ id: 'com.example.other' }) }, 'logged-in'), [
    2,
    'CONFIG_INVALID',
  ])
  assert.deepEqual(await refused({ appPath: buildOf({ id: PKG }) }, 'gone'), [2, 'USAGE'])

  const cwd = project()
  const on = phone()
  const { code, error } = await json(cwd, on, 'session', 'open', '--snapshot', 'gone')
  assert.deepEqual([code, error.code], [2, 'USAGE'])
  assert.deepEqual(on.state.server.ensured, [])
  assert.equal(existsSync(join(cwd, '.turtle', 'sessions')), false)
})

test("on a real iPhone, a case's timeFormat is the App's own, by the hours of its launch's AppleLocale, and turtle settings changes it for the next launch; in a project with no locale it is USAGE before the session reaches the phone (ios-real-device)", async () => {
  const { cwd, real, launches } = iphoneSession(['timeFormat: 24h'])
  const launched = (hours: string) =>
    `device process launch --device ${IPHONE} -- ${PKG} -AppleLanguages (fr-FR) -AppleLocale fr_FR@hours=${hours}`

  const opened = await turtle(cwd, real, 'session', 'open', '--case', 'DEMO-SET')
  assert.equal(opened.code, 0, opened.err)
  assert.match(opened.out, /^settings: timeFormat 24h, the case's$/m)
  assert.equal((await turtle(cwd, real, 'settings', 'timeFormat=12h')).code, 0)
  assert.equal((await turtle(cwd, real, 'act', 'launch')).code, 0)
  assert.deepEqual(launches(), [launched('h23'), launched('h12')])

  const plain = iphoneSession(['timeFormat: 24h'], false, {})
  const { code, error } = await json(plain.cwd, plain.real, 'session', 'open', '--case', 'DEMO-SET')
  assert.deepEqual([code, error.code], [2, 'USAGE'])
  assert.match(error.message, /^timeFormat on a real iPhone takes a project with a locale/)
  assert.deepEqual([plain.lines, plain.on.state.server.ensured], [[], []])
})

test("on a real iPhone, each launch of a session hands the App -TurtleProxy, this Mac's address on the iPhone's cable and a port there that goes to the project's tunnel, the same one for the whole session; session close, or an open that fails, leaves no process of it; with no tunnel there is none (ios-real-device)", async () => {
  const { cwd, real, launches } = iphoneSession([], { adminUrl: tunnel.adminUrl })
  const dirs = () => readdirSync(join(cwd, '.turtle', 'sessions'))
  const ended = async (pid: number) => {
    for (let left = 50; alive(pid, process.kill); left -= 1) {
      assert.ok(left > 0, `${pid} still runs`)
      await sleep(100)
    }
  }

  const opened = await json(cwd, real, 'session', 'open', '--case', 'DEMO-SET')

  assert.equal(opened.code, 0, JSON.stringify(opened))
  assert.equal(opened.data.tunnel, tunnel.adminUrl)
  const file = join(cwd, '.turtle', 'sessions', opened.data.sessionId, 'forward.json')
  const { pid, port } = JSON.parse(readFileSync(file, 'utf8')) as { pid: number; port: number }
  const line =
    `device process launch --device ${IPHONE} -- ${PKG} -AppleLanguages (fr-FR) ` +
    `-AppleLocale fr_FR -TurtleProxy ::1:${port}`
  assert.deepEqual(launches(), [line])
  // What listens there is tunnel's proxy
  const answered = await new Promise<number | undefined>((resolve, reject) => {
    const health = new URL('/__admin__/health', tunnel.adminUrl)
    const path = `http://127.0.0.1:${health.port}/__admin__/health`
    httpRequest({ host: '::1', port, path }, ({ statusCode }) => resolve(statusCode))
      .on('error', reject)
      .end()
  })
  assert.equal(answered, 200)
  assert.equal((await json(cwd, real, 'act', 'launch')).code, 0)
  assert.deepEqual(launches(), [line, line])
  assert.equal((await json(cwd, real, 'session', 'close')).code, 0)
  await ended(pid)

  const before = dirs()
  let started = 0
  const failing: Phone = {
    ...real,
    deps: {
      ...real.deps,
      exec: async (file, args, input) => {
        if (args.includes('launch')) {
          const [made] = dirs().filter((id) => !before.includes(id))
          const forward = join(cwd, '.turtle', 'sessions', made!, 'forward.json')
          started = (JSON.parse(readFileSync(forward, 'utf8')) as { pid: number }).pid
          throw new ExecFailed('xcrun devicectl', 1, 'it would not')
        }
        return real.deps.exec!(file, args, input)
      },
    },
  }
  const refused = await json(cwd, failing, 'session', 'open', '--case', 'DEMO-SET')
  assert.equal(refused.error.code, 'DEVICE_NOT_READY')
  assert.ok(started > 0)
  await ended(started)
  assert.deepEqual(dirs(), before)

  const without = iphoneSession([])
  assert.equal((await json(without.cwd, without.real, 'session', 'open')).code, 0)
  assert.doesNotMatch(without.launches().join('\n'), /TurtleProxy/)
})

test("on a real iPhone, a session's command once this Mac has lost the address its forward is at, the iPhone's cable network gone, says that the App's requests reach nothing, and that a launch gives it a new one; after that launch, nothing (ios-real-device)", async () => {
  const { cwd, real } = iphoneSession([], { adminUrl: tunnel.adminUrl })
  const opened = await json(cwd, real, 'session', 'open', '--case', 'DEMO-SET')
  assert.equal(opened.code, 0, JSON.stringify(opened))
  const file = join(cwd, '.turtle', 'sessions', opened.data.sessionId, 'forward.json')
  // As the forward has it, at an address the cable's network had before it went
  const forward = JSON.parse(readFileSync(file, 'utf8')) as { host: string }
  writeFileSync(file, JSON.stringify({ ...forward, host: '2001:db8::2' }))

  const set = await turtle(cwd, real, 'settings', 'timeZone=Europe/Paris')

  assert.equal(set.code, 0, set.err)
  assert.match(
    set.out,
    /^net: the App's requests reach nothing: this Mac's address on the iPhone's cable, which they went to tunnel by, is gone\. act launch starts the App with a new one; what failed since may be that, not the App$/m,
  )
  const again = await turtle(cwd, real, 'act', 'launch')
  assert.equal(again.code, 0, again.err)
  assert.doesNotMatch(again.out, /^net: the App's requests reach nothing/m)
  assert.equal((await json(cwd, real, 'session', 'close')).code, 0)
})

test("on a real iPhone, a session's command says that tunnel had no request since the session opened, one that fails too, whose own hint stays, till one comes; with no tunnel, nothing does (ios-net-real-device)", async (t) => {
  const { cwd, real } = iphoneSession([], { adminUrl: tunnel.adminUrl })
  const opened = await json(cwd, real, 'session', 'open', '--case', 'DEMO-SET')
  assert.equal(opened.code, 0, JSON.stringify(opened))
  const NOTHING =
    /tunnel has had no request yet: .* set to the address and port npx turtle doctor has/

  const listed = await turtle(cwd, real, 'requests')
  assert.equal(listed.code, 0, listed.err)
  assert.match(listed.out, new RegExp(`^net: ${NOTHING.source}$`, 'm'))
  const failed = await json(cwd, real, 'requests', '999999')
  assert.notEqual(failed.code, 0)
  assert.match(failed.error.message, NOTHING)
  assert.doesNotMatch(failed.error.hint ?? '', /Wi-Fi/)

  await tunnel.setRule({ key: ITEMS, mode: 'json', json_response: { items: [] } })
  t.after(() => tunnel.deleteRule(ITEMS))
  await send('GET', '/items')
  const after = await turtle(cwd, real, 'requests')
  assert.equal(after.code, 0, after.err)
  assert.doesNotMatch(after.out, /^net: /m)
  assert.equal((await json(cwd, real, 'session', 'close')).code, 0)

  const without = iphoneSession([])
  assert.equal((await json(without.cwd, without.real, 'session', 'open')).code, 0)
  const observed = await turtle(without.cwd, without.real, 'observe')
  assert.doesNotMatch(observed.out, /^net: /m)
})

test("on a real iPhone, a session's command that mobilecli's agent did not get ready for, nothing else in the way, ends the agent on the phone with devicectl and is made once more, which its output says (ios-real-device)", async () => {
  const { cwd, on, real, lines, there } = iphoneSession([])
  const opened = await json(cwd, real, 'session', 'open', '--case', 'DEMO-SET')
  assert.equal(opened.code, 0, JSON.stringify(opened))
  // The runner XCTest started runs, and does not get ready: as on "Code"
  there.agentRuns = true
  const notReady =
    `failed to start agent on device ${IPHONE}: failed to wait for agent: timed out waiting for ` +
    'DeviceKit agent to be ready'
  let stuck = true
  on.state.broken = (driver) => {
    const call = driver.call.bind(driver)
    driver.call = async (method, params) => {
      if (stuck) {
        stuck = false
        throw new Error(notReady)
      }
      return call(method, params)
    }
  }

  const launched = await turtle(cwd, real, 'act', 'launch')

  assert.equal(launched.code, 0, launched.err)
  assert.match(
    launched.out,
    /^agent: mobilecli's agent on the iPhone did not get ready; turtle ended it and started it again$/m,
  )
  assert.ok(
    lines.some((line) =>
      line.startsWith(`device process terminate --device ${IPHONE} --pid 4100 `),
    ),
  )
  assert.equal(there.agentRuns, false)
  on.state.broken = undefined
  assert.equal((await json(cwd, real, 'session', 'close')).code, 0)
})

test("on a real iPhone off its cable, a session's command that fails as the iPhone is out of reach says that the App's requests reach nothing, and that the iPhone goes back on its cable: act launch could not help then (ios-real-device)", async () => {
  const { cwd, real } = iphoneSession([], { adminUrl: tunnel.adminUrl })
  const opened = await json(cwd, real, 'session', 'open', '--case', 'DEMO-SET')
  assert.equal(opened.code, 0, JSON.stringify(opened))
  const file = join(cwd, '.turtle', 'sessions', opened.data.sessionId, 'forward.json')
  const forward = JSON.parse(readFileSync(file, 'utf8')) as { host: string }
  writeFileSync(file, JSON.stringify({ ...forward, host: '2001:db8::2' }))
  // The cable out: devicectl reaches the iPhone no more, as "Code" said
  const away: Phone = {
    ...real,
    deps: {
      ...real.deps,
      exec: async (file, args, input) => {
        if (file !== 'xcrun') return real.deps.exec!(file, args, input)
        throw devicectlFailed({
          domain: 'com.apple.dt.CoreDeviceError',
          code: 1011,
          description: 'This device is not currently reachable.',
        })
      },
    },
  }

  const launched = await json(cwd, away, 'act', 'launch')

  assert.equal(launched.error.code, 'DEVICE_NOT_READY')
  assert.match(
    launched.error.message,
    /This device is not currently reachable\.: the App's requests reach nothing: this Mac's address on the iPhone's cable, which they went to tunnel by, is gone$/,
  )
  assert.match(launched.error.hint, /on its cable/)
  assert.doesNotMatch(launched.error.hint, /act launch/)
  assert.equal((await json(cwd, real, 'session', 'close')).code, 0)
})
