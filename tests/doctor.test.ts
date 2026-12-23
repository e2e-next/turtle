// turtle doctor, check by check, each passing and failing, on a phone faked at adb's command line
// and in mobilecli's listing, in a project directory of the test's own, against a real tunnel
// started in this process; and the checks turtle run makes of a device before it starts.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { once } from 'node:events'
import {
  chmodSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { type AddressInfo, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Writable } from 'node:stream'
import { after, type TestContext, test } from 'node:test'
import { rootCertificates } from 'node:tls'
import type { DeviceInfo } from '@mobilewright/protocol'
import { setLogSink, startTunnel } from 'tunnel-use'
import { trustFile } from '../src/ca-trust.ts'
import { main } from '../src/cli.ts'
import { type Check, type DoctorDeps, doctor } from '../src/doctor.ts'
import type { Adb } from '../src/engine/android.ts'
import { type Exec, ExecFailed } from '../src/engine/ios-app.ts'
import { dayOf } from '../src/engine/ios-device.ts'
import type { Driver } from '../src/engine/mobilewright.ts'
import { EXIT_CODES, TurtleError } from '../src/errors.ts'
import { deviceTunnel, tunnelHealth } from '../src/net.ts'
import { loadConfig } from '../src/load-config.ts'
import { heldFile, proxiesFile } from '../src/proxy.ts'
import { type RunInfo, run } from '../src/run.ts'
import { deviceOf } from '../src/session/ops.ts'
import type { Running } from '../src/session/mobilecli.ts'
import { createSession, saveSession } from '../src/session/state.ts'
import { keptFile } from '../src/settings.ts'
import { avdName, devices, dumpsys, SCREEN_READ, screenState } from './support/fake-adb.ts'
import { FakeDriver } from './support/fake-driver.ts'
import { AGENT, type Iphone, iphone, PHONE, phoneExec } from './support/fake-iphone.ts'
import {
  AGENT as RUNNER,
  agentIn,
  APP,
  fakeExec,
  OTHER as OTHER_SIM,
  simulator,
  sql,
  UDID,
} from './support/fake-simulator.ts'
import { refuseCertificate } from './support/refuse-certificate.ts'
import { ownTunnelCa } from './support/tunnel-ca.ts'
import { tempDir } from './support/temp.ts'

setLogSink(() => {})
ownTunnelCa()
const tunnel = await startTunnel({ proxyHost: '127.0.0.1' })
after(() => tunnel.stop())
const { adminUrl } = tunnel

// A recording in the session the config names, clean
const RECORDED = 'GET:api.example.test/users/me'
await tunnel.setRule({ key: RECORDED, mode: 'json', json_response: { id: 1 } })
await tunnel.check('GET', 'http://api.example.test/users/me')
const { last_seq } = await tunnel.listRequests({})
await tunnel.importRecordings([await tunnel.getRequest(last_seq)], { session: 'clean' })
await tunnel.deleteRule(RECORDED)

/** The instance of tunnel's an emulator goes through, asked for before any test, as device prepare
 *  asks for it: a healthy one's proxy is its port (per-device-tunnel) */
async function instanceOf(name: string): Promise<{ admin_url: string; proxy: { port: number } }> {
  const response = await fetch(`${adminUrl}/__admin__/instances`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  })
  return (await response.json()) as { admin_url: string; proxy: { port: number } }
}
const PIXEL_TUNNEL = await instanceOf('Pixel_8_API_35')
const PIXEL_2_TUNNEL = await instanceOf('Pixel_8_API_35_2')

const SERIAL = 'emulator-5554'
const PIXEL: DeviceInfo = {
  id: 'Pixel_8_API_35',
  name: 'Pixel 8 API 35',
  platform: 'android',
  type: 'emulator',
  state: 'online',
}

/** The processes of a phone that turtle drives: mobilecli's DeviceServer holds UiAutomation */
const PS = [
  'NAME                        ARGS',
  'init                        /system/bin/init second_stage',
  'app_process                 app_process / com.mobilenext.mobilecli.DeviceServer --idle-timeout-ms=1800000',
  'com.example.app             com.example.app',
  '',
].join('\n')

/** dumpsys activity processes, cut down, with no instrumentation running */
const PROCESSES = [
  'ACTIVITY MANAGER RUNNING PROCESSES (dumpsys activity processes)',
  '  All known processes:',
  '  *APP* UID 10207 ProcessRecord{6b1f2e0 4321:com.example.app/u0a207}',
  '',
].join('\n')

/** The same, with agent-device's snapshot helper running as an instrumentation: the system names
 *  it twice, in its process's record and in the list of instrumentations */
const AGENT_DEVICE = [
  PROCESSES,
  '  *APP* UID 10213 ProcessRecord{b2bc062 20107:com.callstack.agentdevice.snapshothelper/u0a213}',
  '    mInstr=ActiveInstrumentation{25d4271 {com.callstack.agentdevice.snapshothelper/com.callstack.agentdevice.snapshothelper.SnapshotInstrumentation} 1 procs}',
  '',
  '  Active instrumentation:',
  '    Instrumentation #0: ActiveInstrumentation{25d4271 {com.callstack.agentdevice.snapshothelper/com.callstack.agentdevice.snapshothelper.SnapshotInstrumentation} 1 procs}',
  '      mClass=ComponentInfo{com.callstack.agentdevice.snapshothelper/com.callstack.agentdevice.snapshothelper.SnapshotInstrumentation} mFinished=false',
  '',
].join('\n')

const CERTS = '/data/misc/user/0/cacerts-added'

/** tunnel's CA, as the device keeps it among its user certificates: DER */
const TUNNEL_CA = new X509Certificate(readFileSync(tunnel.caFile)).raw

/** The SHA-256 of tunnel's CA, as tunnel's health has it */
const FINGERPRINT = new X509Certificate(readFileSync(tunnel.caFile)).fingerprint256

/** What turtle has seen the devices decrypt through, in a directory of this test's for
 *  XDG_CONFIG_HOME: each device by its id with the fingerprint of a CA */
process.env.XDG_CONFIG_HOME = tempDir('turtle-config-')
function saw(devices: Record<string, string>, at = new Date().toISOString()): void {
  const seen = Object.entries(devices).map(([id, fingerprint]) => [id, { [fingerprint]: at }])
  mkdirSync(join(process.env.XDG_CONFIG_HOME!, 'turtle'), { recursive: true })
  writeFileSync(trustFile(), JSON.stringify(Object.fromEntries(seen)))
}
saw({ Pixel_8_API_35: FINGERPRINT })

/** What adb says to each command line doctor runs, on a Play image that turtle drives through
 *  tunnel: its proxy is its own tunnel's, its instance of tunnel's, adb cannot read its user
 *  certificates, and turtle has seen tunnel decrypt its HTTPS */
const HEALTHY: Record<string, string | Buffer | Error> = {
  devices: devices(`${SERIAL} device`),
  [`-s ${SERIAL} emu avd name`]: avdName('Pixel_8_API_35'),
  [`-s ${SERIAL} shell ps -A -o NAME,ARGS`]: PS,
  [`-s ${SERIAL} shell dumpsys activity processes`]: PROCESSES,
  [`-s ${SERIAL} shell settings get global http_proxy`]: `10.0.2.2:${PIXEL_TUNNEL.proxy.port}\n`,
  [`-s ${SERIAL} shell ls ${CERTS}`]: new Error(`ls: ${CERTS}: Permission denied`),
  [`-s ${SERIAL} shell pm list packages com.example.app`]: 'package:com.example.app\n',
  [`-s ${SERIAL} shell ${SCREEN_READ}`]: screenState(),
  // The image's language: no person picked one, so persist.sys.locale is empty
  [`-s ${SERIAL} shell getprop ro.product.locale`]: 'en-US\n',
}

/** adb as on the healthy phone, save for `answers`: an Error fails the call, as adb fails it */
function adbOf(answers: Record<string, string | Buffer | Error> = {}): Adb {
  const table = { ...HEALTHY, ...answers }
  return async (args) => {
    const line = args.join(' ')
    const answer = table[line] ?? ''
    if (answer instanceof Error) {
      throw new TurtleError('DEVICE_NOT_READY', `adb ${line}: ${answer.message}`)
    }
    return typeof answer === 'string' ? Buffer.from(answer) : answer
  }
}

/** A second emulator of the project, beside the Pixel (stage 2) */
const OTHER = 'emulator-5556'
const PIXEL_2: DeviceInfo = { ...PIXEL, id: 'Pixel_8_API_35_2', name: 'Pixel 8 API 35 2' }

/** adb as on the healthy phone, with the second emulator beside it as healthy, save for `answers` */
function adbOfTwo(answers: Record<string, string | Buffer | Error> = {}): Adb {
  return adbOf({
    devices: devices(`${SERIAL} device`, `${OTHER} device`),
    [`-s ${OTHER} emu avd name`]: avdName('Pixel_8_API_35_2'),
    ...Object.fromEntries(
      Object.entries(HEALTHY)
        .filter(([line]) => line.startsWith(`-s ${SERIAL} shell`))
        .map(([line, answer]) => [line.replace(SERIAL, OTHER), answer]),
    ),
    [`-s ${OTHER} shell settings get global http_proxy`]: `10.0.2.2:${PIXEL_2_TUNNEL.proxy.port}\n`,
    ...answers,
  })
}

/** mobilecli's devices: the Pixel, or those given */
const driverOf =
  (listed: DeviceInfo[] = [PIXEL]) =>
  (): Driver => {
    const driver = new FakeDriver()
    driver.devices = listed
    return driver as unknown as Driver
  }

/** A project directory: turtle.config.ts as defineConfig returns it, with one Android project on a
 *  Pixel 8 emulator, its cases written for the locale given, if one is, and the tunnel given: this
 *  test's, and its session clean, by default */
function project(net: unknown = { adminUrl, session: 'clean' }, locale?: string): string {
  const cwd = tempDir('turtle-doctor-')
  const turtle = {
    cases: join(cwd, 'cases'),
    runs: join(cwd, 'runs'),
    snapshots: join(cwd, '.turtle', 'snapshots'),
    net,
    projects: { 'android-emu': locale === undefined ? {} : { locale } },
  }
  const use = `{ platform: 'android', deviceType: 'emulator', deviceName: /Pixel 8/, bundleId: 'com.example.app', autoAppLaunch: false }`
  writeFileSync(join(cwd, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(
    join(cwd, 'turtle.config.ts'),
    `export default { testDir: ${JSON.stringify(join(cwd, 'tests'))}, metadata: { turtle: ${JSON.stringify(turtle)} }, projects: [{ name: 'android-emu', use: ${use} }] }\n`,
  )
  // A case, of no devices, and its ts: every project runs it, and turtle run checks their devices
  mkdirSync(join(cwd, 'cases'))
  writeFileSync(join(cwd, 'cases', 'APP-001.md'), CASE)
  mkdirSync(join(cwd, 'tests'))
  writeFileSync(join(cwd, 'tests', 'APP-001.test.ts'), CASE_TS)
  return cwd
}

const CASE = '---\ntitle: A case\n---\n\n## Steps\n\n1. Open the App\n'
const CASE_TS = "import { test } from 'turtle-use'\ntest.case('APP-001', async () => {})\n"

/** mobilecli as far as doctor runs it: --version */
const MOBILECLI = join(tempDir('turtle-doctor-bin-'), 'mobilecli')
writeFileSync(MOBILECLI, '#!/bin/sh\necho "mobilecli version 1.0.27"\n', { mode: 0o755 })
writeFileSync(join(dirname(MOBILECLI), 'package.json'), '{ "version": "1.0.27" }\n')

/** A port nothing listens on */
async function closedPort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  server.close()
  await once(server, 'close')
  return port
}

/** A port a server listens on, till the test ends */
async function listeningPort(t: TestContext): Promise<number> {
  const server = createServer((socket) => socket.destroy()).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  return (server.address() as AddressInfo).port
}

const CLOSED = await closedPort()

/** What doctor works with: the healthy phone, a Node turtle runs on, a mobilecli that runs and a
 *  state directory it can write, and no mobilecli server */
/** A home with the user's turtle Skill, the guide of this version, as init --user writes it */
function homeWithGuide(): string {
  const home = tempDir('turtle-doctor-user-')
  mkdirSync(join(home, '.claude/skills/turtle'), { recursive: true })
  writeFileSync(
    join(home, '.claude/skills/turtle/SKILL.md'),
    readFileSync(new URL('../assets/SKILL.md', import.meta.url), 'utf8'),
  )
  return home
}

function deps(cwd: string, more: Partial<DoctorDeps> = {}): DoctorDeps {
  return {
    cwd,
    adb: adbOf(),
    driver: driverOf(),
    node: 'v24.2.0',
    mobilecli: () => MOBILECLI,
    mobilecliHome: tempDir('turtle-doctor-home-'),
    legacyPort: CLOSED,
    // No mobilecli server runs, as this machine's own processes have nothing to do with the test
    servers: async () => [],
    sessionProcesses: async () => [],
    home: homeWithGuide(),
    ...more,
  }
}

interface Examined {
  verdict: string
  checks: Check[]
  text: string
  /** What doctor threw, when a check is blocked */
  error?: TurtleError
}

/** doctor's verdict and its checks, whether it threw them or returned them */
async function examine(given: DoctorDeps): Promise<Examined> {
  try {
    const { data, text } = await doctor(given)
    return { ...data, text }
  } catch (error) {
    assert.ok(error instanceof TurtleError, String(error))
    const data = error.data as { verdict: string; checks: Check[] }
    return { ...data, text: error.text ?? '', error }
  }
}

/** The check of that name, which has to be there */
function row({ checks }: Examined, name: string): Check {
  const found = checks.find((check) => check.name === name)
  assert.ok(found, `no ${name} in ${checks.map((check) => check.name).join(', ')}`)
  return found
}

const statuses = ({ checks }: Examined) => checks.map(({ name, status }) => [name, status])

/** A session open on the project, as session open leaves it */
function openSession(cwd: string): void {
  createSession(cwd, {
    project: 'android-emu',
    device: { id: PIXEL.id, platform: 'android', type: 'emulator', serial: SERIAL },
    app: { bundleId: 'com.example.app', snapshots: join(cwd, '.turtle', 'snapshots') },
    interrupts: null,
    network: null,
    startedAt: new Date().toISOString(),
  })
}

test('everything in place is ready: a line for each check, all ok, and the verdict last', async () => {
  const examined = await examine(deps(project()))

  assert.equal(examined.verdict, 'ready')
  assert.deepEqual(statuses(examined), [
    ['config', 'ok'],
    ['node', 'ok'],
    ['skill', 'ok'],
    ['adb', 'ok'],
    ['device', 'ok'],
    ['app', 'ok'],
    ['animations', 'ok'],
    ['settings', 'ok'],
    ['screen', 'ok'],
    ['mobilecli', 'ok'],
    ['server', 'ok'],
    ['servers', 'ok'],
    ['uiautomation', 'ok'],
    ['tunnel', 'ok'],
    ['recordings', 'ok'],
    ['tunnel', 'ok'],
    ['proxy', 'ok'],
    ['ca', 'ok'],
  ])
  assert.match(row(examined, 'device').detail, /android-emu: Pixel_8_API_35, adb's emulator-5554/)
  assert.match(row(examined, 'app').detail, /android-emu: com\.example\.app on emulator-5554/)
  assert.match(row(examined, 'mobilecli').detail, /mobilecli version 1\.0\.27/)
  assert.match(row(examined, 'uiautomation').detail, /mobilecli's DeviceServer/)
  assert.match(row(examined, 'recordings').detail, /session clean: 1 recording/)
  // The global proxy, which a line says from the one on the network (iter-3)
  assert.match(row(examined, 'proxy').detail, /, tunnel's, for the whole device: a person's/)
  assert.ok(examined.checks.every(({ fix }) => fix === undefined))
  const lines = examined.text.trimEnd().split('\n')
  assert.equal(lines.length, examined.checks.length + 1)
  assert.match(lines[0]!, /^ok +config +turtle\.config\.ts/)
  assert.equal(lines.at(-1), 'ready')
})

test('a turtle.config.ts that does not load is blocked, CONFIG_INVALID: the checks that need none still run', async () => {
  const cwd = tempDir('turtle-doctor-')

  const examined = await examine(deps(cwd))

  assert.equal(examined.verdict, 'blocked')
  assert.equal(examined.error?.code, 'CONFIG_INVALID')
  assert.equal(EXIT_CODES[examined.error!.code], 2)
  assert.deepEqual(statuses(examined), [
    ['config', 'blocked'],
    ['node', 'ok'],
    ['skill', 'ok'],
    ['adb', 'ok'],
    ['mobilecli', 'ok'],
    ['server', 'ok'],
    ['servers', 'ok'],
  ])
  assert.match(row(examined, 'config').detail, /no turtle\.config\.ts/)
  assert.equal(examined.text.trimEnd().split('\n').at(-1), 'blocked: config')
})

test("a Node older than turtle's engines is blocked, CONFIG_INVALID, which no retry fixes", async () => {
  for (const [node, status] of [
    ['v22.17.1', 'blocked'],
    ['v22.18.0', 'ok'],
    ['v24.2.0', 'ok'],
  ] as const) {
    const examined = await examine(deps(project(), { node }))

    assert.equal(row(examined, 'node').status, status, node)
    assert.match(row(examined, 'node').detail, />=22\.18\.0/)
    if (status === 'blocked') assert.equal(examined.error?.code, 'CONFIG_INVALID')
  }
})

test('adb that does not run is blocked, DEVICE_NOT_READY, and so is the device it maps', async () => {
  const adb = adbOf({ devices: new Error('spawn adb ENOENT') })

  const examined = await examine(deps(project(), { adb }))

  assert.equal(examined.error?.code, 'DEVICE_NOT_READY')
  assert.equal(row(examined, 'adb').status, 'blocked')
  assert.match(row(examined, 'adb').detail, /ENOENT/)
  assert.match(row(examined, 'adb').fix ?? '', /PATH/)
  assert.equal(row(examined, 'device').status, 'blocked')
})

test('without its device online, doctor still runs: the device is blocked, and the checks that need it are left out', async () => {
  const examined = await examine(deps(project(), { driver: driverOf([]) }))

  assert.equal(examined.error?.code, 'DEVICE_NOT_READY')
  assert.deepEqual(statuses(examined), [
    ['config', 'ok'],
    ['node', 'ok'],
    ['skill', 'ok'],
    ['adb', 'ok'],
    ['device', 'blocked'],
    ['mobilecli', 'ok'],
    ['server', 'ok'],
    ['servers', 'ok'],
    ['tunnel', 'ok'],
    ['recordings', 'ok'],
  ])
  assert.match(row(examined, 'device').detail, /no device of project android-emu is online/)
})

test("the project's locale is checked against the App's own language where it has one, and the line says so (iter-3)", async () => {
  const appLanguage = (tags: string) =>
    adbOf({
      [`-s ${SERIAL} shell getprop persist.sys.locale`]: 'zh-Hans-CN\n',
      [`-s ${SERIAL} shell cmd locale get-app-locales com.example.app`]: `Locales for com.example.app for user 0 are [${tags}]\n`,
    })

  const en = await examine(deps(project(undefined, 'en'), { adb: appLanguage('en-US') }))
  const fr = await examine(deps(project(undefined, 'en'), { adb: appLanguage('fr-FR') }))

  assert.equal(row(en, 'locale').status, 'ok')
  assert.equal(
    row(en, 'locale').detail,
    `android-emu: its cases are written for en, and com.example.app on ${SERIAL} has en-US, a language of its own`,
  )
  assert.equal(row(fr, 'locale').status, 'blocked')
  assert.match(
    row(fr, 'locale').detail,
    /com\.example\.app on emulator-5554 has a language of its own, fr-FR$/,
  )
  assert.match(
    row(fr, 'locale').fix ?? '',
    /^turtle does not change a language: set the App's language/,
  )
})

test("the project's App not on its device is blocked, DEVICE_NOT_READY: a bundleId to change, or an App to install", async () => {
  const listing = `-s ${SERIAL} shell pm list packages com.example.app`
  // pm lists each package with the App's id in its own: the App's tests as well
  for (const listed of ['', 'package:com.example.app.test\n']) {
    const examined = await examine(deps(project(), { adb: adbOf({ [listing]: listed }) }))

    assert.equal(examined.error?.code, 'DEVICE_NOT_READY')
    assert.equal(row(examined, 'app').status, 'blocked')
    assert.match(row(examined, 'app').detail, /com\.example\.app is not installed on emulator-5554/)
    assert.match(row(examined, 'app').fix ?? '', /bundleId in turtle\.config\.ts/)
    assert.match(row(examined, 'app').fix ?? '', /install/)
  }
})

test("the project's locale: ok where the device's language is it, which the line names with the locale; blocked, DEVICE_NOT_READY, where it is another, and turtle does not change it", async () => {
  const en = await examine(deps(project(undefined, 'en')))

  assert.equal(en.verdict, 'ready')
  assert.deepEqual(statuses(en).slice(4, 7), [
    ['device', 'ok'],
    ['app', 'ok'],
    ['locale', 'ok'],
  ])
  assert.equal(
    row(en, 'locale').detail,
    `android-emu: its cases are written for en, and ${SERIAL}'s language is en-US`,
  )

  const zh = await examine(deps(project(undefined, 'zh')))

  assert.equal(zh.error?.code, 'DEVICE_NOT_READY')
  assert.equal(EXIT_CODES[zh.error!.code], 4)
  assert.equal(row(zh, 'locale').status, 'blocked')
  assert.equal(
    row(zh, 'locale').detail,
    `the cases of android-emu are written for zh, and ${SERIAL}'s language is en-US`,
  )
  assert.match(row(zh, 'locale').fix ?? '', /^turtle does not change a device's language/)
  assert.match(zh.error!.message, /^locale: the cases of android-emu/)
  assert.equal(zh.text.trimEnd().split('\n').at(-1), 'blocked: locale')

  // A language a person picked is the device's, over the image's
  const picked = await examine(
    deps(project(undefined, 'zh'), {
      adb: adbOf({ [`-s ${SERIAL} shell getprop persist.sys.locale`]: 'zh-Hans-CN\n' }),
    }),
  )
  assert.equal(row(picked, 'locale').status, 'ok')
  assert.match(row(picked, 'locale').detail, /language is zh-Hans-CN$/)
})

test("a device's language turtle cannot read, neither property set, is degraded, not blocked: the line says which properties turtle read", async () => {
  const blank = adbOf({ [`-s ${SERIAL} shell getprop ro.product.locale`]: '\n' })

  const examined = await examine(deps(project(undefined, 'en'), { adb: blank }))

  assert.equal(examined.error, undefined)
  assert.equal(examined.verdict, 'degraded')
  assert.equal(row(examined, 'locale').status, 'degraded')
  assert.equal(
    row(examined, 'locale').detail,
    `android-emu: turtle could not read ${SERIAL}'s language: persist.sys.locale and ro.product.locale are empty`,
  )
  // A person can see it: run and session open go on without it
  assert.match(row(examined, 'locale').fix ?? '', new RegExp(`${SERIAL}.* en\\b`))
  assert.match(row(examined, 'locale').fix ?? '', /run and session open/)
  assert.equal(examined.text.trimEnd().split('\n').at(-1), 'degraded: locale')
})

test('no locale is checked for a project that names none, nor without its device online', async () => {
  const none = await examine(deps(project()))
  const offline = await examine(deps(project(undefined, 'en'), { driver: driverOf([]) }))

  for (const examined of [none, offline]) {
    assert.ok(!examined.checks.some(({ name }) => name === 'locale'), examined.text)
  }
})

test('mobilecli that does not run, or cannot write its state directory, is blocked; for Codex, the permission profile that lets it', async () => {
  const missing = await examine(
    deps(project(), { mobilecli: () => join(tmpdir(), 'no-mobilecli') }),
  )
  assert.equal(row(missing, 'mobilecli').status, 'blocked')
  assert.equal(missing.error?.code, 'DEVICE_NOT_READY')

  const home = tempDir('turtle-doctor-home-')
  chmodSync(home, 0o500)
  const unwritable = await examine(deps(project(), { mobilecliHome: home }))
  assert.equal(row(unwritable, 'mobilecli').status, 'blocked')
  assert.match(row(unwritable, 'mobilecli').detail, /cannot write/)
  // turtle's own directory with it, where it keeps which devices trust tunnel's CA (ca-management)
  for (const advice of [
    /~\/\.mobilecli/,
    /permissions\.turtle\.filesystem/,
    /"~\/\.config\/turtle"="write"/,
  ]) {
    assert.match(row(unwritable, 'mobilecli').fix ?? '', advice)
  }
})

test("doctor's mobilecli line is about the directory mobilecli keeps its daemon in as turtle runs it, MOBILECLI_HOME, which the engine sets as it loads, or ~/.mobilecli where it does not (mobilewright-upgrade)", async (t) => {
  const was = process.env.MOBILECLI_HOME
  t.after(() => {
    if (was === undefined) delete process.env.MOBILECLI_HOME
    else process.env.MOBILECLI_HOME = was
  })
  process.env.MOBILECLI_HOME = tempDir('turtle-doctor-home-')

  const examined = await examine(deps(project(), { mobilecliHome: undefined }))

  assert.deepEqual(row(examined, 'mobilecli'), {
    name: 'mobilecli',
    status: 'ok',
    detail: `mobilecli version 1.0.27; it can write ${process.env.MOBILECLI_HOME}`,
  })

  // Not set, where its socket would be too long a path there: mobilecli's own directory
  delete process.env.MOBILECLI_HOME
  const home = homeWithGuide()
  const own = await examine(deps(project(), { mobilecliHome: undefined, home }))

  assert.equal(
    row(own, 'mobilecli').detail,
    `mobilecli version 1.0.27; it can write ${join(home, '.mobilecli')}`,
  )
})

test("the directory's mobilecli server: none is ok, with a session open too, whose next call starts one; one recorded says its pid and port; turtle's left running with no session open is degraded, and kill stops it, a pid file of before's too", async (t) => {
  const idle = await examine(deps(project()))
  assert.equal(row(idle, 'server').status, 'ok')
  assert.match(row(idle, 'server').detail, /session open starts one/)

  const opened = project()
  openSession(opened)
  const none = await examine(deps(opened))
  assert.equal(row(none, 'server').status, 'ok')
  assert.match(
    row(none, 'server').detail,
    /open, and no mobilecli server: the next call .* starts one/,
  )

  // A pid that runs, as the server's, which is this process
  const port = await listeningPort(t)
  mkdirSync(join(opened, '.turtle'), { recursive: true })
  const record = JSON.stringify({ pid: process.pid, port })
  writeFileSync(join(opened, '.turtle', 'mobilecli.json'), record)
  const running = await examine(deps(opened))
  assert.equal(row(running, 'server').status, 'ok')
  assert.match(row(running, 'server').detail, new RegExp(`pid ${process.pid}, on port ${port}$`))

  const left = project()
  mkdirSync(join(left, '.turtle'))
  writeFileSync(join(left, '.turtle', 'mobilecli.json'), record)
  const before = project()
  mkdirSync(join(before, '.turtle'))
  writeFileSync(join(before, '.turtle', 'mobilecli.pid'), `${process.pid}\n`)
  for (const dir of [left, before]) {
    const leftOver = await examine(deps(dir, { legacyPort: port }))
    assert.equal(row(leftOver, 'server').status, 'degraded')
    assert.match(row(leftOver, 'server').detail, new RegExp(`pid ${process.pid}`))
    assert.match(row(leftOver, 'server').fix ?? '', new RegExp(`^kill ${process.pid}\\b`))
  }
})

test("servers lists every mobilecli server on this machine and whose it is: this directory's sessions', another directory's, a run's; one no one has, which nothing will stop, is degraded, and kill stops it; one whose directory the system does not say is listed alone", async () => {
  const [here, there, ran, broken] = [project(), project(), project(), project()]
  for (const [dir, pid, port] of [
    [here, 101, 50_101],
    [there, 202, 50_202],
  ] as const) {
    mkdirSync(join(dir, '.turtle'), { recursive: true })
    writeFileSync(join(dir, '.turtle', 'mobilecli.json'), JSON.stringify({ pid, port }))
  }
  // A record turtle cannot read, half a merge's say: whose its server is, doctor cannot tell
  mkdirSync(join(broken, '.turtle'))
  writeFileSync(join(broken, '.turtle', 'mobilecli.json'), '{')
  // As lsof gives a directory: real, not through a link, as /var is on macOS
  const real = (dir: string) => realpathSync(dir)
  const table: Running[] = [
    { pid: 101, port: 50_101, parent: null, cwd: real(here) },
    { pid: 202, port: 50_202, parent: null, cwd: real(there) },
    { pid: 303, port: 50_303, parent: 3_000, cwd: real(ran) },
    { pid: 404, port: 12_000, parent: null, cwd: real(ran) },
    { pid: 505, port: 50_505, parent: null, cwd: null },
    { pid: 606, port: 50_606, parent: null, cwd: real(broken) },
  ]

  const all = await examine(deps(here, { servers: async () => table }))

  const { status, detail, fix } = row(all, 'servers')
  assert.equal(status, 'degraded')
  for (const said of [
    "pid 101 on port 50101: the sessions' of this directory",
    `pid 202 on port 50202: the sessions' of ${real(there)}`,
    `pid 303 on port 50303: a run's, pid 3000's, in ${real(ran)}`,
    `pid 404 on port 12000: no one's, in ${real(ran)}`,
    'pid 505 on port 50505, in a directory the system does not say',
    `pid 606 on port 50606, in ${real(broken)}, whose .turtle/mobilecli.json turtle cannot read`,
  ]) {
    assert.ok(detail.includes(said), `${said}\nin ${detail}`)
  }
  assert.match(fix ?? '', /^kill 404\b/)
  // Another tool's, which a person started by hand say, looks the same
  assert.match(fix ?? '', /once sure no other tool uses it/)

  const owned = await examine(
    deps(here, { servers: async () => table.filter((s) => s.pid !== 404) }),
  )
  assert.equal(row(owned, 'servers').status, 'ok')
  const none = await examine(deps(here))
  assert.deepEqual(row(none, 'servers'), {
    name: 'servers',
    status: 'ok',
    detail: 'no mobilecli server runs on this machine',
  })
  // A sandbox that keeps ps from the other processes
  const sandboxed = await examine(deps(here, { servers: async () => null }))
  assert.equal(row(sandboxed, 'servers').status, 'ok')
  assert.match(row(sandboxed, 'servers').detail, /cannot read this machine's processes/)
})

test("another tool on UiAutomation is blocked, DEVICE_NOT_READY, which names it; mobilecli's own DeviceServer is not one", async () => {
  const agentDevice = await examine(
    deps(project(), {
      adb: adbOf({ [`-s ${SERIAL} shell dumpsys activity processes`]: AGENT_DEVICE }),
    }),
  )
  assert.equal(agentDevice.error?.code, 'DEVICE_NOT_READY')
  assert.equal(row(agentDevice, 'uiautomation').status, 'blocked')
  // Once, as am names it
  assert.equal(
    row(agentDevice, 'uiautomation').detail,
    `${SERIAL}: agent-device (instrumentation com.callstack.agentdevice.snapshothelper/.SnapshotInstrumentation) holds UiAutomation, which turtle drives the device through`,
  )
  assert.match(row(agentDevice, 'uiautomation').fix ?? '', /turtle stops no/)

  const uiautomator = await examine(
    deps(project(), {
      adb: adbOf({
        [`-s ${SERIAL} shell ps -A -o NAME,ARGS`]: `${PS}uiautomator                 uiautomator events\n`,
      }),
    }),
  )
  assert.equal(row(uiautomator, 'uiautomation').status, 'blocked')
  assert.match(row(uiautomator, 'uiautomation').detail, /uiautomator/)

  const finished = await examine(
    deps(project(), {
      adb: adbOf({
        [`-s ${SERIAL} shell dumpsys activity processes`]: AGENT_DEVICE.replaceAll(
          '} 1 procs}',
          '} FINISHED 0 procs}',
        ),
      }),
    }),
  )
  assert.equal(row(finished, 'uiautomation').status, 'ok')
})

test('a tunnel that does not answer, or something else at adminUrl, is blocked, TUNNEL_UNREACHABLE, and says how to start one; with no net, no tunnel is checked', async () => {
  const nowhere = await examine(deps(project({ adminUrl: `http://127.0.0.1:${CLOSED}` })))
  assert.equal(nowhere.error?.code, 'TUNNEL_UNREACHABLE')
  assert.equal(EXIT_CODES[nowhere.error!.code], 4)
  assert.equal(row(nowhere, 'tunnel').status, 'blocked')
  assert.match(row(nowhere, 'tunnel').fix ?? '', /npx tunnel serve --background/)
  // What needs the tunnel's health is left out
  assert.deepEqual(
    ['recordings', 'proxy', 'ca'].filter((name) => nowhere.checks.some((c) => c.name === name)),
    [],
  )

  const proxyPort = await examine(
    deps(project({ adminUrl: `http://127.0.0.1:${tunnel.proxyPort}` })),
  )
  assert.equal(proxyPort.error?.code, 'TUNNEL_UNREACHABLE')
  assert.match(row(proxyPort, 'tunnel').detail, /not tunnel's admin port/)

  const offline = await examine(deps(project(false)))
  assert.equal(offline.verdict, 'ready')
  assert.deepEqual(
    offline.checks.map(({ name }) => name),
    [
      'config',
      'node',
      'skill',
      'adb',
      'device',
      'app',
      'animations',
      'settings',
      'screen',
      'mobilecli',
      'server',
      'servers',
      'uiautomation',
    ],
  )
})

test("a session the tunnel has no recordings in is degraded: a case's requests get no answer under replay", async () => {
  const examined = await examine(deps(project({ adminUrl, session: 'nowhere' })))

  assert.equal(examined.verdict, 'degraded')
  assert.equal(row(examined, 'recordings').status, 'degraded')
  assert.match(row(examined, 'recordings').detail, /nowhere/)
  assert.match(row(examined, 'recordings').fix ?? '', /clean \(1\)/)
})

test("no proxy on the device, or one that is not tunnel's, is ok: a run and a session set tunnel's over it as they start, and put it back as they end (net-no-app-change)", async () => {
  const detail = async (proxy: string) => {
    const examined = await examine(
      deps(project(), {
        adb: adbOf({ [`-s ${SERIAL} shell settings get global http_proxy`]: `${proxy}\n` }),
      }),
    )
    assert.equal(row(examined, 'proxy').status, 'ok', proxy)
    return row(examined, 'proxy').detail
  }
  // The emulator's network says nothing of a proxy here: unread, as the line says
  const then = "a run and a session set tunnel's as they start, and put it back as they end"
  const unread = 'none for the whole device, and turtle could not read the one of its network'
  assert.equal(await detail(':0'), `${SERIAL}: ${unread}; ${then}`)
  assert.equal(await detail('null'), `${SERIAL}: ${unread}; ${then}`)
  const theirs = '10.0.2.2:8888'
  assert.equal(await detail(theirs), `${SERIAL}: ${theirs}, for the whole device; ${then}`)
})

test('a proxy a run or a session that stopped left on the device, or a device prepare of before, is degraded, with the device restore that puts it back, the tunnel stopped or none in turtle.config.ts as well; one a turtle running now or a session open holds is ok, and says whose it is (net-no-app-change)', async (t) => {
  const own = `10.0.2.2:${PIXEL_TUNNEL.proxy.port}`
  t.after(() => {
    rmSync(heldFile(PIXEL.id), { force: true })
    rmSync(proxiesFile(), { force: true })
  })
  const leave = (by: object) => {
    mkdirSync(dirname(heldFile(PIXEL.id)), { recursive: true })
    const holders = [{ by, at: new Date().toISOString() }]
    const places = { 'global/http_proxy': { was: ':0', set: own } }
    writeFileSync(heldFile(PIXEL.id), JSON.stringify({ holders, places }))
  }
  const proxies = (examined: Examined) => examined.checks.filter(({ name }) => name === 'proxy')
  const restore = 'npx turtle device restore --device Pixel_8_API_35'

  // A run that was killed
  leave({ pid: spawnSync(process.execPath, ['-e', '']).pid })
  const nowhere = `http://127.0.0.1:${CLOSED}`
  for (const net of [{ adminUrl, session: 'clean' }, { adminUrl: nowhere }, false]) {
    assert.deepEqual(proxies(await examine(deps(project(net)))), [
      {
        name: 'proxy',
        status: 'degraded',
        detail:
          `${SERIAL}: ${own}, which a run or a session set and did not put back: with the ` +
          'tunnel stopped the device has no network. The next run or session puts it back first',
        fix: restore,
      },
    ])
  }

  // One the phone has put back itself since, its cable out (proxy-never-left)
  const itself = { [`-s ${SERIAL} shell settings get global http_proxy`]: ':0\n' }
  const back = proxies(await examine(deps(project(), { adb: adbOf(itself) })))
  assert.deepEqual(
    back.map(({ status }) => status),
    ['ok'],
  )
  assert.doesNotMatch(back[0]!.detail, /did not put back/)

  // A turtle running now
  leave({ pid: process.ppid })
  const held = row(await examine(deps(project())), 'proxy')
  const holder = `the turtle running now as pid ${process.ppid}`
  assert.deepEqual(
    [held.status, held.detail],
    ['ok', `${SERIAL}: ${own}, tunnel's, held by ${holder}, which puts it back as it ends`],
  )
  // Another project's, at its own tunnel
  const elsewhere = { [`-s ${SERIAL} shell settings get global http_proxy`]: '10.0.2.2:7000\n' }
  const another = row(await examine(deps(project(), { adb: adbOf(elsewhere) })), 'proxy')
  assert.deepEqual(
    [another.status, another.detail],
    [
      'ok',
      `${SERIAL}: 10.0.2.2:7000, not tunnel's, port ${PIXEL_TUNNEL.proxy.port}, held by ` +
        `${holder}, which puts it back as it ends`,
    ],
  )

  // A device prepare of before
  rmSync(heldFile(PIXEL.id))
  writeFileSync(proxiesFile(), JSON.stringify({ [PIXEL.id]: { proxy: { was: ':0', set: own } } }))
  const [prepared] = proxies(await examine(deps(project())))
  assert.deepEqual([prepared!.status, prepared!.fix], ['degraded', restore])
  assert.match(prepared!.detail, /, which device prepare set and did not put back: /)
})

test("where turtle saw the device decrypt, a refusal of tunnel's certificate since makes the CA degraded: for which host, when, and why it may be; one from before what turtle saw is over; where adb reads tunnel's CA among its certificates the line stays ok and says what the refusal may be; with nothing seen the refusal is what turtle knows, whenever it was, with the CA it saw it decrypt through where it saw another; a refusal on a tunnel another device online goes through, is not the device's (ca-management, tunnel's tls-refusals-in-admin-api, review I1-I3, ca-refusal-unknown-trust)", async (t) => {
  // A tunnel of the test's own, whose log no other test reads
  const own = await startTunnel({ proxyHost: '127.0.0.1' })
  t.after(() => own.stop())
  await own.decrypt('api.example.test')
  await own.importRecordings([await tunnel.getRequest(last_seq)], { session: 'clean' })
  // Both devices on it, by net.devices, which this test reads as theirs: by default each has an
  // instance of it (per-device-tunnel)
  const net = {
    adminUrl: own.adminUrl,
    session: 'clean',
    devices: { Pixel_8_API_35: own.adminUrl, Pixel_8_API_35_2: own.adminUrl },
  }
  saw({ Pixel_8_API_35: FINGERPRINT, Pixel_8_API_35_2: FINGERPRINT }, '2026-11-30T08:15:00.000Z')
  t.after(() => saw({ Pixel_8_API_35: FINGERPRINT }))
  await own.check('GET', 'https://api.example.test/feed')
  await refuseCertificate(own.proxyPort, 'api.example.test')
  const TIME = '\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d'

  const refused = await examine(deps(project(net)))
  assert.equal(row(refused, 'ca').status, 'degraded')
  assert.match(
    row(refused, 'ca').detail,
    new RegExp(
      `^${SERIAL}: tunnel decrypted its HTTPS through this CA, last at ${TIME}; since, the device refused tunnel's certificate for api\\.example\\.test at ${TIME}, and tunnel decrypted none of its HTTPS since: the device does not trust tunnel's CA any more, or the App's test build trusts no user CA, or pins its server's certificate \\(docs/app-test-build\\.md, section 1\\)$`,
    ),
  )
  assert.match(
    row(refused, 'ca').fix ?? '',
    /npx turtle device prepare .* the next HTTPS tunnel decrypts of it ends this/,
  )

  // Seen decrypting after the refusal, through any tunnel: the refusal is over (review I1)
  saw({ Pixel_8_API_35: FINGERPRINT }, new Date(Date.now() + 60_000).toISOString())
  assert.equal(row(await examine(deps(project(net))), 'ca').status, 'ok')
  saw({ Pixel_8_API_35: FINGERPRINT }, '2026-11-30T08:15:00.000Z')

  // adb reads tunnel's CA among the device's certificates: still ok, and what it may be (review I2)
  const installed = await examine(
    deps(project(net), {
      adb: adbOf({
        [`-s ${SERIAL} shell ls ${CERTS}`]: '6dcac88d.0\n',
        [`-s ${SERIAL} exec-out cat ${CERTS}/6dcac88d.0`]: TUNNEL_CA,
      }),
    }),
  )
  assert.equal(row(installed, 'ca').status, 'ok')
  assert.match(
    row(installed, 'ca').detail,
    /: tunnel's CA is installed; yet the device refused tunnel's certificate for api\.example\.test .*: where that was before the CA went on, the next HTTPS tunnel decrypts of it ends this; else the App's test build trusts no user CA/,
  )

  // Nothing seen: the refusal on the device's own tunnel is what turtle knows, in place of cannot
  // tell, whenever it was (ca-refusal-unknown-trust)
  saw({ Pixel_7_API_34: FINGERPRINT })
  const unseen = await examine(deps(project(net)))
  assert.equal(row(unseen, 'ca').status, 'degraded')
  assert.match(
    row(unseen, 'ca').detail,
    new RegExp(
      `^${SERIAL}: the device refused tunnel's certificate for api\\.example\\.test at ${TIME}, and tunnel decrypted none of its HTTPS since: the device does not trust tunnel's CA, ${FINGERPRINT.slice(0, 11)}…, or the App's test build trusts no user CA, or pins its server's certificate \\(docs/app-test-build\\.md, section 1\\)$`,
    ),
  )
  assert.match(
    row(unseen, 'ca').fix ?? '',
    /^npx turtle device prepare puts tunnel's CA in Download, with the steps; where it went on after that refusal, the next HTTPS tunnel decrypts of it ends this$/,
  )
  // Seen through another CA alone: that one is named
  saw({ Pixel_8_API_35: 'AA:BB:CC:DD:EE:FF:00:11' }, '2026-11-27T10:00:00.000Z')
  assert.match(
    row(await examine(deps(project(net))), 'ca').detail,
    /section 1\); turtle saw it decrypt HTTPS through another CA, the last AA:BB:CC:DD… on 2026-11-27$/,
  )
  saw({ Pixel_8_API_35: FINGERPRINT, Pixel_8_API_35_2: FINGERPRINT }, '2026-11-30T08:15:00.000Z')

  // Two devices online on that one tunnel: the refusal may be either's
  const shared = await examine(
    deps(project(net), { driver: driverOf([PIXEL, PIXEL_2]), adb: adbOfTwo() }),
  )
  assert.deepEqual(
    shared.checks.filter(({ name }) => name === 'ca').map(({ status }) => status),
    ['ok', 'ok'],
  )
  // and with nothing seen of either, turtle cannot tell, as without a refusal
  saw({ Pixel_7_API_34: FINGERPRINT })
  const sharedUnseen = await examine(
    deps(project(net), { driver: driverOf([PIXEL, PIXEL_2]), adb: adbOfTwo() }),
  )
  for (const { detail } of sharedUnseen.checks.filter(({ name }) => name === 'ca')) {
    assert.match(detail, /turtle cannot tell whether it trusts tunnel's CA/)
    assert.doesNotMatch(detail, /refused/)
  }
  saw({ Pixel_8_API_35: FINGERPRINT, Pixel_8_API_35_2: FINGERPRINT }, '2026-11-30T08:15:00.000Z')

  // HTTPS decrypted since: what the refusal said is over
  await own.check('GET', 'https://api.example.test/feed')
  const decrypted = await examine(deps(project(net)))
  assert.equal(row(decrypted, 'ca').status, 'ok')
})

test("a refusal of tunnel's certificate on the project's tunnel, from this machine, an iOS simulator's or curl's, is not the emulator's that goes through its own instance; one on its instance is (per-device-tunnel, ca-management's third review, Important 1)", async (t) => {
  const own = await startTunnel({ proxyHost: '127.0.0.1' })
  t.after(() => own.stop())
  await own.decrypt('api.example.test')
  await own.importRecordings([await tunnel.getRequest(last_seq)], { session: 'clean' })
  const response = await fetch(`${own.adminUrl}/__admin__/instances`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Pixel_8_API_35' }),
  })
  const instance = (await response.json()) as { admin_url: string; proxy: { port: number } }
  const cwd = project({ adminUrl: own.adminUrl, session: 'clean' })
  const on = adbOf({
    [`-s ${SERIAL} shell settings get global http_proxy`]: `10.0.2.2:${instance.proxy.port}\n`,
  })
  saw({ Pixel_8_API_35: FINGERPRINT }, '2026-11-30T08:15:00.000Z')
  t.after(() => saw({ Pixel_8_API_35: FINGERPRINT }))

  await refuseCertificate(own.proxyPort, 'api.example.test')
  const elsewhere = await examine(deps(cwd, { adb: on }))

  assert.equal(row(elsewhere, 'ca').status, 'ok', row(elsewhere, 'ca').detail)

  await refuseCertificate(instance.proxy.port, 'api.example.test')
  const its = await examine(deps(cwd, { adb: on }))

  assert.equal(row(its, 'ca').status, 'degraded')
  assert.match(
    row(its, 'ca').detail,
    /the device refused tunnel's certificate for api\.example\.test/,
  )
})

test('two devices of the project, each with a tunnel of its own: every device and every tunnel has its checks, and a proxy pointed at the other tunnel is the line of that device (stage 2)', async (t) => {
  const second = await startTunnel({ proxyHost: '127.0.0.1' })
  after(() => second.stop())
  await second.importRecordings([await tunnel.getRequest(last_seq)], { session: 'clean' })
  const net = { adminUrl, session: 'clean', devices: { Pixel_8_API_35_2: second.adminUrl } }
  const both = (proxy: number) =>
    adbOfTwo({ [`-s ${OTHER} shell settings get global http_proxy`]: `10.0.2.2:${proxy}\n` })
  const two = { driver: driverOf([PIXEL, PIXEL_2]) }
  // Each has decrypted through the CA of its own tunnel
  const { ca_fingerprint } = await tunnelHealth(second.adminUrl)
  saw({ Pixel_8_API_35: FINGERPRINT, Pixel_8_API_35_2: ca_fingerprint })
  t.after(() => saw({ Pixel_8_API_35: FINGERPRINT }))

  const right = await examine(deps(project(net), { ...two, adb: both(second.proxyPort) }))

  assert.equal(right.verdict, 'ready')
  assert.match(
    row(right, 'device').detail,
    /android-emu: Pixel_8_API_35, adb's emulator-5554; Pixel_8_API_35_2, adb's emulator-5556/,
  )
  const lines = (name: string, examined: Examined) =>
    examined.checks.filter((check) => check.name === name).map(({ detail }) => detail)
  assert.deepEqual(
    lines('tunnel', right)
      .filter((detail) => detail.startsWith('tunnel '))
      .map((detail) => detail.replace(/^tunnel \S+ at /, '')),
    [adminUrl, second.adminUrl],
  )
  // Each device's own: the Pixel's instance of the project's, the other's by net.devices
  assert.deepEqual(
    lines('tunnel', right).filter((detail) => !detail.startsWith('tunnel ')),
    [
      `${SERIAL}: ${PIXEL_TUNNEL.admin_url}, its instance of the project's tunnel`,
      `${OTHER}: ${second.adminUrl}, its own, by net.devices`,
    ],
  )
  assert.equal(lines('recordings', right).length, 2)
  assert.equal(lines('app', right).length, 2)
  assert.equal(lines('uiautomation', right).length, 2)
  assert.deepEqual(
    lines('proxy', right).map((detail) => detail.split(':')[0]),
    [SERIAL, OTHER],
  )

  // The second device's proxy on the first device's tunnel
  const wrong = await examine(deps(project(net), { ...two, adb: both(tunnel.proxyPort) }))

  assert.equal(wrong.verdict, 'ready')
  const [first, its] = lines('proxy', wrong)
  assert.match(first!, /, tunnel's, for the whole device: a person's/)
  assert.equal(
    its,
    `${OTHER}: 10.0.2.2:${tunnel.proxyPort}, for the whole device; a run and a session set ` +
      "tunnel's as they start, and put it back as they end",
  )
})

test("each device online has a tunnel line of its own: its instance of the project's tunnel, which its proxy and ca are checked against; one that has none yet is degraded, as device prepare makes it. doctor reads the instances, and makes none (per-device-tunnel)", async (t) => {
  const two = { driver: driverOf([PIXEL, PIXEL_2]) }
  saw({ Pixel_8_API_35: FINGERPRINT, Pixel_8_API_35_2: FINGERPRINT })
  t.after(() => saw({ Pixel_8_API_35: FINGERPRINT }))
  const named = async (url: string) =>
    (
      (await (await fetch(`${url}/__admin__/instances`)).json()) as {
        instances: { name: string }[]
      }
    ).instances
      .map(({ name }) => name)
      .sort()
  const before = await named(adminUrl)
  const own = (examined: Examined) =>
    examined.checks.filter(({ name, detail }) => name === 'tunnel' && !detail.startsWith('tunnel '))

  const ready = await examine(deps(project(), { ...two, adb: adbOfTwo() }))

  assert.equal(ready.verdict, 'ready', ready.text)
  assert.deepEqual(
    own(ready).map(({ status, detail }) => [status, detail]),
    [
      ['ok', `${SERIAL}: ${PIXEL_TUNNEL.admin_url}, its instance of the project's tunnel`],
      ['ok', `${OTHER}: ${PIXEL_2_TUNNEL.admin_url}, its instance of the project's tunnel`],
    ],
  )
  assert.match(
    ready.text,
    new RegExp(
      `^ok {7}tunnel {8}${SERIAL}: ${PIXEL_TUNNEL.admin_url.replaceAll('.', '\\.')}, `,
      'm',
    ),
  )

  // A project's tunnel that has opened none for them yet
  const fresh = await startTunnel({ proxyHost: '127.0.0.1' })
  t.after(() => fresh.stop())

  const none = await examine(
    deps(project({ adminUrl: fresh.adminUrl }), { ...two, adb: adbOfTwo() }),
  )

  assert.equal(none.verdict, 'degraded')
  assert.deepEqual(
    own(none).map(({ status, detail, fix }) => [status, detail, fix]),
    [PIXEL, PIXEL_2].map(({ id }, at) => [
      'degraded',
      `${[SERIAL, OTHER][at]} has no tunnel of its own yet`,
      `npx turtle device prepare --device ${id} makes it`,
    ]),
  )
  // Nothing to check a proxy or a CA against
  assert.equal(
    none.checks.some(({ name }) => name === 'proxy' || name === 'ca'),
    false,
  )
  assert.deepEqual(await named(fresh.adminUrl), [])
  assert.deepEqual(await named(adminUrl), before)
})

test(`a tunnel-use before instances: the project's tunnel line is degraded, and says to upgrade to 3.3.0 or later for a tunnel each device; its devices go through it, as before, and are checked against it (per-device-tunnel)`, async (t) => {
  // tunnel's admin API, but for /__admin__/instances, which it does not have
  const older = createHttpServer(async (req, res) => {
    if (req.url!.startsWith('/__admin__/instances')) {
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end('{"detail": "Not Found"}')
      return
    }
    const body: Buffer[] = []
    for await (const chunk of req) body.push(chunk as Buffer)
    const answer = await fetch(`${adminUrl}${req.url}`, {
      method: req.method,
      headers: { 'content-type': req.headers['content-type'] ?? 'application/json' },
      ...(body.length > 0 && { body: Buffer.concat(body) }),
    })
    res.writeHead(answer.status, { 'content-type': answer.headers.get('content-type') ?? '' })
    res.end(Buffer.from(await answer.arrayBuffer()))
  }).listen(0, '127.0.0.1')
  await once(older, 'listening')
  t.after(() => older.close())
  const shared = `http://127.0.0.1:${(older.address() as AddressInfo).port}`
  const onIt = adbOf({
    [`-s ${SERIAL} shell settings get global http_proxy`]: `10.0.2.2:${tunnel.proxyPort}\n`,
  })

  const examined = await examine(
    deps(project({ adminUrl: shared, session: 'clean' }), { adb: onIt }),
  )

  assert.equal(examined.verdict, 'degraded', examined.text)
  const [line, device] = examined.checks.filter(({ name }) => name === 'tunnel')
  assert.equal(line!.status, 'degraded')
  assert.match(
    line!.detail,
    new RegExp(`^tunnel \\S+ at ${shared.replaceAll('.', '\\.')} opens no tunnel for each device`),
  )
  assert.match(line!.fix!, /upgrade tunnel-use to 3\.3\.0 or later/)
  assert.deepEqual(
    [device!.status, device!.detail],
    ['ok', `${SERIAL}: ${shared}, the project's, which its devices share`],
  )
  assert.equal(row(examined, 'proxy').status, 'ok')
  assert.equal(row(examined, 'ca').status, 'ok')
})

test('a tunnel net.devices gives a device that is not online is not checked, as the device is not: a run would not go through it (stage 2)', async () => {
  const net = {
    adminUrl,
    session: 'clean',
    devices: { Pixel_8_API_35_2: `http://127.0.0.1:${CLOSED}` },
  }

  const examined = await examine(deps(project(net)))

  assert.equal(examined.verdict, 'ready')
  assert.deepEqual(
    examined.checks
      .filter(({ name, detail }) => name === 'tunnel' && detail.startsWith('tunnel '))
      .map(({ detail }) => detail.replace(/^tunnel \S+ at /, '')),
    [adminUrl],
  )
})

test("a device with no proxy for the whole device is checked by the proxy of the network it is on, which a phone's Wi-Fi network has (iter-3)", async () => {
  const dumped = readFileSync(
    new URL('./fixtures/dumpsys-connectivity.txt', import.meta.url),
    'utf8',
  )
  // The Wi-Fi network the default one, and its proxy tunnel's, as a phone on Wi-Fi has it
  const onWifi = (port: number) =>
    dumped
      .replace('Active default network: 106', 'Active default network: 107')
      .replace('[10.0.2.2] 8891', `[10.0.2.2] ${port}`)
  const examined = (dump: string) =>
    examine(
      deps(project(), {
        adb: adbOf({
          [`-s ${SERIAL} shell settings get global http_proxy`]: 'null\n',
          [`-s ${SERIAL} shell dumpsys connectivity`]: dump,
        }),
      }),
    )

  const wifi = await examined(onWifi(PIXEL_TUNNEL.proxy.port))
  const elsewhere = await examined(onWifi(9999))
  // The emulator as it was dumped: its default network the mobile one, with no proxy
  const mobile = await examined(dumped)

  assert.equal(row(wifi, 'proxy').status, 'ok')
  assert.equal(
    row(wifi, 'proxy').detail,
    `${SERIAL}: 10.0.2.2:${PIXEL_TUNNEL.proxy.port}, tunnel's, set on the network it is on: a ` +
      "person's, which a run and a session leave as it is",
  )
  const then = "a run and a session set tunnel's as they start, and put it back as they end"
  for (const [examined, said] of [
    [elsewhere, '10.0.2.2:9999, set on the network it is on'],
    [mobile, 'none'],
  ] as const) {
    assert.deepEqual(
      [row(examined, 'proxy').status, row(examined, 'proxy').detail],
      ['ok', `${SERIAL}: ${said}; ${then}`],
    )
  }
  // A dump that says no default network: the network's proxy unread, said so (review)
  const unread = await examined('nothing of the kind')
  assert.equal(row(unread, 'proxy').status, 'ok')
  assert.match(row(unread, 'proxy').detail, /could not read the one of its network; /)
})

test("a device whose proxy is 127.0.0.1, for the whole device or on its network, is tunnel's where adb reverse forwards its port to its tunnel's proxy, its own port or the project's, which it had before it had a tunnel of its own; one adb forwards nowhere leaves the device with no network, and is degraded, held or not (device-proxy-keep-restore, net-no-app-change)", async (t) => {
  const OWN = PIXEL_TUNNEL.proxy.port
  const PROJECT = tunnel.proxyPort
  const dumped = readFileSync(
    new URL('./fixtures/dumpsys-connectivity.txt', import.meta.url),
    'utf8',
  )
  const examined = (proxy: string, reverse: string, more: Record<string, string> = {}) =>
    examine(
      deps(project(), {
        adb: adbOf({
          [`-s ${SERIAL} shell settings get global http_proxy`]: `${proxy}\n`,
          [`-s ${SERIAL} reverse --list`]: reverse,
          ...more,
        }),
      }),
    )

  const own = await examined(`127.0.0.1:${OWN}`, `UsbFfs tcp:${OWN} tcp:${OWN}\n`)
  assert.equal(row(own, 'proxy').status, 'ok')
  assert.equal(
    row(own, 'proxy').detail,
    `${SERIAL}: 127.0.0.1:${OWN}, through adb reverse to tunnel's, port ${OWN}, for the whole device: ` +
      "a person's, which a run and a session leave as it is",
  )
  const before = await examined(`127.0.0.1:${PROJECT}`, `UsbFfs tcp:${PROJECT} tcp:${OWN}\n`)
  assert.equal(row(before, 'proxy').status, 'ok')
  const onWifi = await examined('null', `UsbFfs tcp:${OWN} tcp:${OWN}\n`, {
    [`-s ${SERIAL} shell dumpsys connectivity`]: dumped
      .replace('Active default network: 106', 'Active default network: 107')
      .replace('[10.0.2.2] 8891', `[127.0.0.1] ${OWN}`),
  })
  assert.match(
    row(onWifi, 'proxy').detail,
    /through adb reverse to tunnel's, port \d+, set on the network it is on: a person's/,
  )

  // Forwarded nowhere, as after the cable was out: no network, whoever set it, whatever its port
  const forwards = (port: number) => `adb -s ${SERIAL} reverse tcp:${port} tcp:${port}`
  for (const port of [OWN, 8888]) {
    const lost = row(await examined(`127.0.0.1:${port}`, ''), 'proxy')
    assert.deepEqual(
      [lost.status, lost.detail, lost.fix],
      [
        'degraded',
        `${SERIAL}: 127.0.0.1:${port}, for the whole device, which adb reverse forwards nowhere, ` +
          'as after the cable was out: the device has no network, but where an App on it answers there',
        `${forwards(port)}, for a proxy on this machine; or adb -s ${SERIAL} shell settings put ` +
          'global http_proxy :0 takes it away',
      ],
    )
  }
  const lostOnWifi = await examined('null', '', {
    [`-s ${SERIAL} shell dumpsys connectivity`]: dumped
      .replace('Active default network: 106', 'Active default network: 107')
      .replace('[10.0.2.2] 8891', `[127.0.0.1] ${OWN}`),
  })
  assert.equal(row(lostOnWifi, 'proxy').status, 'degraded')
  assert.equal(
    row(lostOnWifi, 'proxy').fix,
    `${forwards(OWN)}, for a proxy on this machine; or set the Wi-Fi network's proxy to None in ` +
      'its Settings',
  )
  // A session holds it: its requests go nowhere
  mkdirSync(dirname(heldFile(PIXEL.id)), { recursive: true })
  const places = { 'global/http_proxy': { was: ':0', set: `127.0.0.1:${OWN}` } }
  const holders = [{ by: { pid: process.ppid }, at: new Date().toISOString() }]
  writeFileSync(heldFile(PIXEL.id), JSON.stringify({ holders, places }))
  t.after(() => rmSync(heldFile(PIXEL.id), { force: true }))
  const dropped = row(await examined(`127.0.0.1:${OWN}`, ''), 'proxy')
  assert.deepEqual(
    [dropped.status, dropped.detail, dropped.fix],
    [
      'degraded',
      `${SERIAL}: 127.0.0.1:${OWN}, which adb reverse forwards nowhere, as after the cable was ` +
        `out: the device has no network, held by the turtle running now as pid ${process.ppid}, ` +
        'which puts it back as it ends',
      `${forwards(OWN)}, as the next run or session open does`,
    ],
  )
})

test("the CA: where adb reads the device's user certificates, tunnel's is among them by its fingerprint; where it cannot, what turtle saw tunnel decrypt says, and with nothing seen turtle cannot tell, which is not that none is installed (ca-management)", async (t) => {
  t.after(() => saw({ Pixel_8_API_35: FINGERPRINT }))
  const listed = (answers: Record<string, string | Buffer | Error>) =>
    examine(
      deps(project(), {
        adb: adbOf({ [`-s ${SERIAL} shell ls ${CERTS}`]: 'a1b2c3d4.0\n6dcac88d.0\n', ...answers }),
      }),
    )
  const other = Buffer.from(rootCertificates[0]!.replace(/-----[^-]+-----|\s/g, ''), 'base64')
  const cat = (name: string) => `-s ${SERIAL} exec-out cat ${CERTS}/${name}`
  const short = FINGERPRINT.slice(0, 11)

  const installed = await listed({ [cat('a1b2c3d4.0')]: other, [cat('6dcac88d.0')]: TUNNEL_CA })
  assert.equal(row(installed, 'ca').status, 'ok')
  assert.match(row(installed, 'ca').detail, /tunnel's CA is installed/)

  // What adb reads counts, not what turtle saw: the certificate was taken off since
  const absent = await listed({ [cat('a1b2c3d4.0')]: other, [cat('6dcac88d.0')]: other })
  assert.equal(row(absent, 'ca').status, 'degraded')
  assert.match(row(absent, 'ca').detail, /is not among its user certificates$/)
  assert.match(row(absent, 'ca').fix ?? '', /tunnel ca install --android/)

  // An image adb may read, with no user certificate yet: no directory
  const empty = await listed({
    [`-s ${SERIAL} shell ls ${CERTS}`]: new Error(`ls: ${CERTS}: No such file or directory`),
  })
  assert.equal(row(empty, 'ca').status, 'degraded')
  assert.match(row(empty, 'ca').detail, /is not among its user certificates$/)

  // A phone's user build, or a Play image: adb is not let in, and turtle saw it decrypt
  saw({ Pixel_8_API_35: FINGERPRINT }, '2026-11-30T08:15:00.000Z')
  const seen = await examine(deps(project()))
  assert.equal(row(seen, 'ca').status, 'ok')
  assert.equal(
    row(seen, 'ca').detail,
    `${SERIAL}: tunnel decrypted its HTTPS through this CA, ${short}…, last on 2026-11-30; adb cannot read its certificates`,
  )

  // Nothing seen: turtle cannot tell, whatever the system's notifications say
  saw({ Pixel_7_API_34: FINGERPRINT })
  const unknown = await examine(deps(project()))
  assert.equal(row(unknown, 'ca').status, 'degraded')
  assert.equal(
    row(unknown, 'ca').detail,
    `${SERIAL}: turtle cannot tell whether it trusts tunnel's CA: adb cannot read its certificates, and tunnel has decrypted no HTTPS of it on this machine yet`,
  )
  assert.doesNotMatch(unknown.text, /no user CA is installed/)
  const fix = row(unknown, 'ca').fix ?? ''
  assert.match(fix, /a case or a session whose App sends HTTPS through tunnel settles it/)
  // Where turtle keeps what it saw, which a sandbox may keep it out of (review M2)
  assert.ok(fix.includes(`where turtle may write ${join(process.env.XDG_CONFIG_HOME!, 'turtle')};`))
  assert.ok(fix.includes(`SHA-256 ${FINGERPRINT}`), fix)
  assert.match(fix, /Trusted credentials > User/)
  assert.match(fix, /npx turtle device prepare/)

  // Seen through another CA alone: this machine's has changed since, say
  saw({ Pixel_8_API_35: 'AA:BB:CC:DD:EE:FF:00:11' }, '2026-11-27T10:00:00.000Z')
  const changed = await examine(deps(project()))
  assert.equal(row(changed, 'ca').status, 'degraded')
  assert.equal(
    row(changed, 'ca').detail,
    `${SERIAL}: turtle cannot tell whether it trusts tunnel's CA: it decrypted HTTPS through other CAs, the last AA:BB:CC:DD… on 2026-11-27, and never through tunnel's, ${short}…`,
  )
  assert.ok((row(changed, 'ca').fix ?? '').includes(`SHA-256 ${FINGERPRINT}`))
})

test('turtle doctor on the command line: the table, the verdict, and the code of the first check blocked', async () => {
  let out = ''
  let err = ''
  const sink = (keep: (text: string) => void) =>
    new Writable({
      write(chunk, _encoding, done) {
        keep(String(chunk))
        done()
      },
    })
  const cwd = tempDir('turtle-doctor-')

  const code = await main(
    ['doctor'],
    { stdout: sink((text) => (out += text)), stderr: sink((text) => (err += text)) },
    { cwd, adb: adbOf() },
  )

  assert.equal(code, 2)
  assert.equal(out, '')
  assert.match(err, /^blocked +config +no turtle\.config\.ts/)
  assert.match(err, /\nblocked: config\nCONFIG_INVALID: /)
})

test('a screen off or locked is blocked, DEVICE_NOT_READY, which says which and that a person wakes and unlocks it; one turtle cannot read is degraded', async () => {
  const SCREEN = `-s ${SERIAL} shell ${SCREEN_READ}`
  for (const [said, what] of [
    [screenState('Dozing', true), 'off and locked'],
    [screenState('Asleep'), 'off'],
    [screenState('Awake', true), 'locked'],
  ] as const) {
    const examined = await examine(deps(project(), { adb: adbOf({ [SCREEN]: said }) }))
    assert.equal(examined.error?.code, 'DEVICE_NOT_READY')
    assert.equal(row(examined, 'screen').status, 'blocked')
    assert.match(row(examined, 'screen').detail, new RegExp(`^${SERIAL}'s screen is ${what} \\(`))
    assert.match(row(examined, 'screen').fix ?? '', /turtle neither wakes nor unlocks a device/)
  }

  const unread = await examine(deps(project(), { adb: adbOf({ [SCREEN]: '' }) }))
  assert.equal(row(unread, 'screen').status, 'degraded')
  assert.match(row(unread, 'screen').detail, /could not read whether its screen is on and unlocked/)
})

test("turtle run checks the screen of the project's device before it starts anything: off or locked is DEVICE_NOT_READY, which says so", async () => {
  const launched: unknown[] = []
  const launch = () => {
    launched.push(1)
    return 0
  }
  const cwd = project(false)
  const off = adbOf({ [`-s ${SERIAL} shell ${SCREEN_READ}`]: screenState('Dozing', true) })

  await assert.rejects(
    run({ all: true }, { launch, json: false, cwd, adb: off, driver: driverOf() }),
    (error) => {
      assert.ok(error instanceof TurtleError, String(error))
      assert.equal(error.code, 'DEVICE_NOT_READY')
      assert.match(error.message, /^emulator-5554's screen is off and locked/)
      assert.match(error.hint ?? '', /power button and unlock it/)
      return true
    },
  )
  assert.deepEqual(launched, [])
})

test("turtle run checks the project's device before it starts anything: another tool on UiAutomation is DEVICE_NOT_READY, which names it", async () => {
  const launched: unknown[] = []
  const launch = () => {
    launched.push(1)
    return 0
  }
  const cwd = project(false)
  const busy = adbOf({ [`-s ${SERIAL} shell dumpsys activity processes`]: AGENT_DEVICE })

  await assert.rejects(
    run({ all: true }, { launch, json: false, cwd, adb: busy, driver: driverOf() }),
    (error) => {
      assert.ok(error instanceof TurtleError, String(error))
      assert.equal(error.code, 'DEVICE_NOT_READY')
      assert.match(error.message, /agent-device/)
      assert.match(error.message, /emulator-5554/)
      return true
    },
  )
  assert.deepEqual(launched, [])
  assert.deepEqual(readdirSync(cwd).sort(), ['cases', 'package.json', 'tests', 'turtle.config.ts'])

  await run({ all: true }, { launch, json: false, cwd, adb: adbOf(), driver: driverOf() })
  assert.equal(launched.length, 1)
})

test('turtle run --workers n takes n devices of the project at once: with fewer online, USAGE before anything starts, which says how many there are; with as many, Playwright gets --workers n (stage 2)', async () => {
  const launched: (readonly string[])[] = []
  const launch = (args: readonly string[]) => {
    launched.push(args)
    return 0
  }
  const cwd = project(false)

  await assert.rejects(
    run(
      { all: true, workers: '2' },
      { launch, json: false, cwd, adb: adbOf(), driver: driverOf() },
    ),
    (error) => {
      assert.ok(error instanceof TurtleError, String(error))
      assert.equal(error.code, 'USAGE')
      assert.equal(
        error.message,
        '--workers 2 runs 2 devices at once, and project android-emu has 1 online: Pixel_8_API_35',
      )
      assert.match(error.hint ?? '', /--workers 1/)
      return true
    },
  )
  assert.equal(launched.length, 0)

  await run(
    { all: true, workers: '2' },
    { launch, json: false, cwd, adb: adbOfTwo(), driver: driverOf([PIXEL, PIXEL_2]) },
  )
  assert.deepEqual(launched[0]!.slice(-2), ['--workers', '2'])
})

test("turtle run --workers above 1 refuses two of its devices that go through one tunnel, before anything starts: each would get the other's rules, state and requests. --workers 1 runs them one after the other; an instance of the project's tunnel each, a tunnel of its own in net.devices, or no tunnel, runs them at once (per-device-tunnel)", async (t) => {
  const launched: unknown[] = []
  const launch = () => {
    launched.push(1)
    return 0
  }
  const two = { launch, json: false, adb: adbOfTwo(), driver: driverOf([PIXEL, PIXEL_2]) }
  // A tunnel-use that opens no instances answers 404: both devices go through it
  const old = createHttpServer((_req, res) => {
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end('{"detail": "Not Found"}')
  }).listen(0, '127.0.0.1')
  await once(old, 'listening')
  t.after(() => old.close())
  const shared = `http://127.0.0.1:${(old.address() as AddressInfo).port}`
  const own = 'http://127.0.0.1:8002'
  const refused = (url: string, upgrade: boolean) => (error: unknown) => {
    assert.ok(error instanceof TurtleError, String(error))
    assert.equal(error.code, 'CONFIG_INVALID')
    assert.equal(
      error.message,
      `--workers 2 runs Pixel_8_API_35 and Pixel_8_API_35_2 at once, through one tunnel, ${url}: ` +
        "each would get the other's rules, state and requests",
    )
    assert.match(error.hint ?? '', /a tunnel of its own in net\.devices/)
    assert.match(error.hint ?? '', /--workers 1/)
    // An older tunnel-use shares the project's tunnel: a newer one opens one for each device
    assert.equal(/upgrade tunnel-use to 3\.3\.0 or later/.test(error.hint ?? ''), upgrade)
    assert.deepEqual(error.data, { devices: ['Pixel_8_API_35', 'Pixel_8_API_35_2'], adminUrl: url })
    return true
  }

  const cwd = project({ adminUrl: shared })
  await assert.rejects(run({ all: true, workers: '2' }, { ...two, cwd }), refused(shared, true))
  // net.devices that gives both the same tunnel is one tunnel as well
  const same = project({
    adminUrl: shared,
    devices: { Pixel_8_API_35: own, Pixel_8_API_35_2: own },
  })
  await assert.rejects(run({ all: true, workers: '2' }, { ...two, cwd: same }), refused(own, false))
  assert.deepEqual(launched, [])
  assert.deepEqual(readdirSync(cwd).sort(), ['cases', 'package.json', 'tests', 'turtle.config.ts'])

  await run({ all: true, workers: '1' }, { ...two, cwd })
  const apart = project({ adminUrl: shared, devices: { Pixel_8_API_35_2: own } })
  await run({ all: true, workers: '2' }, { ...two, cwd: apart })
  await run({ all: true, workers: '2' }, { ...two, cwd: project(false) })
  assert.equal(launched.length, 3)
  // A tunnel that opens them: an instance each
  await run({ all: true, workers: '2' }, { ...two, cwd: project({ adminUrl }) })
  assert.equal(launched.length, 4)
  const listed = (await (await fetch(`${adminUrl}/__admin__/instances`)).json()) as {
    instances: { name: string }[]
  }
  for (const name of ['Pixel_8_API_35', 'Pixel_8_API_35_2']) {
    assert.ok(
      listed.instances.some((each) => each.name === name),
      name,
    )
  }
})

test("a device's proxy stops no run, wherever it points, the project's tunnel's port too, as before the device had a tunnel of its own: the run's setup, which gets the Android devices by id and serial, points it at its tunnel (net-no-app-change)", async () => {
  const handed: string[] = []
  const launch = (_args: readonly string[], env: Readonly<Record<string, string>>) => {
    handed.push(env.TURTLE_ANDROID_DEVICES!)
    return 0
  }
  const cwd = project()
  const proxies = [
    `10.0.2.2:${tunnel.proxyPort}`,
    `127.0.0.1:${tunnel.proxyPort}`,
    `10.0.2.2:${PIXEL_TUNNEL.proxy.port}`,
    'null',
  ]
  for (const proxy of proxies) {
    const adb = adbOf({ [`-s ${SERIAL} shell settings get global http_proxy`]: `${proxy}\n` })
    await run({ all: true }, { launch, json: false, cwd, adb, driver: driverOf() })
  }
  const pixel = JSON.stringify([{ project: 'android-emu', id: 'Pixel_8_API_35', serial: SERIAL }])
  assert.deepEqual(
    handed,
    proxies.map(() => pixel),
  )
})

test("turtle run checks the devices it takes before it starts anything, --workers of them, the first listed: another tool on the second one's UiAutomation is DEVICE_NOT_READY, and so are Apps of different versions, each named; the same App on each is run.json's (stage 2)", async () => {
  const infos: string[] = []
  const found: string[] = []
  const launch = (_args: readonly string[], env: Readonly<Record<string, string>>) => {
    infos.push(env.TURTLE_RUN_INFO!)
    found.push(env.TURTLE_DEVICES!)
    return 0
  }
  const cwd = project(false)
  const two = { launch, json: false, cwd, driver: driverOf([PIXEL, PIXEL_2]) }
  const app = (serial: string, name: string, code: number) => ({
    [`-s ${serial} shell dumpsys package com.example.app`]: dumpsys(name, code),
  })
  const both = { all: true, workers: '2' }

  await assert.rejects(
    run(both, {
      ...two,
      adb: adbOfTwo({ [`-s ${OTHER} shell dumpsys activity processes`]: AGENT_DEVICE }),
    }),
    (error) => error instanceof TurtleError && /emulator-5556/.test(error.message),
  )
  const older = adbOfTwo({
    ...app(SERIAL, '2.12.0', 1140),
    ...app(OTHER, '2.11.0', 1100),
  })
  await assert.rejects(run(both, { ...two, adb: older }), (error) => {
    assert.ok(error instanceof TurtleError, String(error))
    assert.equal(error.code, 'DEVICE_NOT_READY')
    assert.equal(
      error.message,
      'the devices of project android-emu have different Apps: emulator-5554 2.12.0 (1140), emulator-5556 2.11.0 (1100)',
    )
    return true
  })
  assert.deepEqual(infos, [])

  const same = adbOfTwo({ ...app(SERIAL, '2.12.0', 1140), ...app(OTHER, '2.12.0', 1140) })
  await run(both, { ...two, adb: same })
  assert.deepEqual((JSON.parse(infos[0]!) as RunInfo).apps, {
    'android-emu': { versionName: '2.12.0', versionCode: 1140 },
  })
  // The run's setup readies the tunnels of these
  assert.deepEqual(JSON.parse(found[0]!), ['Pixel_8_API_35', 'Pixel_8_API_35_2'])

  // One worker takes the first device alone: the second, held and of another App, stops nothing
  const held = adbOfTwo({
    [`-s ${OTHER} shell dumpsys activity processes`]: AGENT_DEVICE,
    ...app(SERIAL, '2.12.0', 1140),
    ...app(OTHER, '2.11.0', 1100),
  })
  await run({ all: true }, { ...two, adb: held })
  assert.deepEqual(JSON.parse(found[1]!), ['Pixel_8_API_35'])
})

test("turtle run --device takes that device of the project's online ones alone: its checks, its tunnel, and TURTLE_DEVICE for the workers; one that is not one of them is DEVICE_NOT_READY, and --workers above 1 USAGE, before anything starts (device-selection)", async () => {
  const envs: Readonly<Record<string, string>>[] = []
  const launch = (_args: readonly string[], env: Readonly<Record<string, string>>) => {
    envs.push(env)
    return 0
  }
  const cwd = project(false)
  const two = { launch, json: false, cwd, driver: driverOf([PIXEL, PIXEL_2]) }
  // The first listed, which a run takes without --device, held by another tool: it stops nothing
  const held = adbOfTwo({ [`-s ${SERIAL} shell dumpsys activity processes`]: AGENT_DEVICE })

  await run({ all: true, device: 'Pixel_8_API_35_2' }, { ...two, adb: held })
  assert.equal(envs[0]!.TURTLE_DEVICE, 'Pixel_8_API_35_2')
  assert.deepEqual(JSON.parse(envs[0]!.TURTLE_DEVICES!), ['Pixel_8_API_35_2'])

  await assert.rejects(
    run({ all: true, device: 'Pixel_9' }, { ...two, adb: adbOfTwo() }),
    (error) => {
      assert.ok(error instanceof TurtleError, String(error))
      assert.equal(error.code, 'DEVICE_NOT_READY')
      assert.equal(
        error.message,
        'Pixel_9 is not an online device of project android-emu: Pixel_8_API_35, Pixel_8_API_35_2 are',
      )
      return true
    },
  )
  await assert.rejects(
    run({ all: true, device: 'Pixel_8_API_35', workers: '2' }, { ...two, adb: adbOfTwo() }),
    (error) => error instanceof TurtleError && error.code === 'USAGE',
  )
  assert.equal(envs.length, 1)
  await run({ all: true }, { ...two, adb: adbOfTwo() })
  assert.equal(envs[1]!.TURTLE_DEVICE, undefined)
})

test('turtle run with no device of the project online is DEVICE_NOT_READY before it starts anything: it says to start the device, or to run turtle doctor', async () => {
  const launched: unknown[] = []
  const launch = () => {
    launched.push(1)
    return 0
  }
  const cwd = project(false)

  const lists: DeviceInfo[][] = [
    [],
    [{ ...PIXEL, state: 'offline' }],
    [{ ...PIXEL, name: 'Pixel 9' }],
  ]
  for (const listed of lists) {
    await assert.rejects(
      run({ all: true }, { launch, json: false, cwd, adb: adbOf(), driver: driverOf(listed) }),
      (error) => {
        assert.ok(error instanceof TurtleError, String(error))
        assert.equal(error.code, 'DEVICE_NOT_READY')
        assert.match(error.message, /android-emu/)
        assert.match(error.hint ?? '', /turtle doctor/)
        return true
      },
      JSON.stringify(listed),
    )
  }
  assert.deepEqual(launched, [])
  assert.deepEqual(readdirSync(cwd).sort(), ['cases', 'package.json', 'tests', 'turtle.config.ts'])
})

test('turtle run whose mobilecli cannot list the devices is DEVICE_NOT_READY before it starts anything, with what mobilecli said in data.error, as doctor has it: not that no device is online', async () => {
  const launched: unknown[] = []
  const launch = () => {
    launched.push(1)
    return 0
  }
  const cwd = project(false)
  const failing = (said: string) => (): Driver =>
    ({
      listDevices: async () => {
        throw new Error(said)
      },
    }) as unknown as Driver
  // Codex's sandbox, which keeps mobilecli out of ~/.mobilecli; and no mobilecli at all
  const sandboxed = [
    'Command failed: /m/mobilecli-darwin-arm64 devices',
    'claim spawn lock: mkdir /Users/ada/.mobilecli/spawn.lock: operation not permitted',
    '',
  ].join('\n')
  const missing =
    'mobilecli binary not found at /m/mobilecli-darwin-arm64. Please reinstall mobilecli.'

  for (const [said, message, hint] of [
    [sandboxed, 'mobilecli cannot write its state directory', /~\/\.mobilecli/],
    [missing, `mobilecli cannot list the devices: ${missing}`, /turtle doctor/],
  ] as const) {
    const driver = failing(said)
    await assert.rejects(
      run({ all: true }, { launch, json: false, cwd, adb: adbOf(), driver }),
      (error) => {
        assert.ok(error instanceof TurtleError, String(error))
        assert.deepEqual(
          [error.code, error.message, error.data],
          ['DEVICE_NOT_READY', message, { error: said }],
        )
        assert.match(error.hint ?? '', hint)
        return true
      },
    )
    assert.equal(row(await examine(deps(cwd, { driver })), 'device').detail, message)
  }
  assert.deepEqual(launched, [])
})

test("turtle run checks the device's language before it starts anything: another than the project's locale is DEVICE_NOT_READY, which says both; one adb cannot read leaves the run to say what is wrong, and one turtle cannot read, neither property set, does not stop it", async () => {
  const launched: unknown[] = []
  const launch = () => {
    launched.push(1)
    return 0
  }
  const cwd = project(false, 'zh')

  await assert.rejects(
    run({ all: true }, { launch, json: false, cwd, adb: adbOf(), driver: driverOf() }),
    (error) => {
      assert.ok(error instanceof TurtleError, String(error))
      assert.equal(error.code, 'DEVICE_NOT_READY')
      assert.equal(
        error.message,
        `the cases of android-emu are written for zh, and ${SERIAL}'s language is en-US`,
      )
      assert.match(error.hint ?? '', /^turtle does not change a device's language/)
      assert.deepEqual(error.data, {
        project: 'android-emu',
        serial: SERIAL,
        locale: 'zh',
        deviceLocale: 'en-US',
      })
      return true
    },
  )
  assert.deepEqual(launched, [])
  assert.deepEqual(readdirSync(cwd).sort(), ['cases', 'package.json', 'tests', 'turtle.config.ts'])

  const unread = adbOf({ [`-s ${SERIAL} shell getprop persist.sys.locale`]: new Error('closed') })
  await run({ all: true }, { launch, json: false, cwd, adb: unread, driver: driverOf() })
  assert.equal(launched.length, 1)

  const blank = adbOf({ [`-s ${SERIAL} shell getprop ro.product.locale`]: '\n' })
  await run({ all: true }, { launch, json: false, cwd, adb: blank, driver: driverOf() })
  assert.equal(launched.length, 2)

  const en = project(false, 'en')
  await run({ all: true }, { launch, json: false, cwd: en, adb: adbOf(), driver: driverOf() })
  assert.equal(launched.length, 3)
})

test("turtle run checks the App's own language where it has one: a device in zh-Hans-CN whose App shows en-US runs a project written for en, and an App in fr-FR stops it, said as the App's (iter-3, review)", async () => {
  const launched: unknown[] = []
  const launch = () => {
    launched.push(1)
    return 0
  }
  const cwd = project(false, 'en')
  const appIn = (tags: string) =>
    adbOf({
      [`-s ${SERIAL} shell getprop persist.sys.locale`]: 'zh-Hans-CN\n',
      [`-s ${SERIAL} shell cmd locale get-app-locales com.example.app`]: `Locales for com.example.app for user 0 are [${tags}]\n`,
    })

  await run({ all: true }, { launch, json: false, cwd, adb: appIn('en-US'), driver: driverOf() })
  assert.equal(launched.length, 1)
  await assert.rejects(
    run({ all: true }, { launch, json: false, cwd, adb: appIn('fr-FR'), driver: driverOf() }),
    (error) => {
      assert.ok(error instanceof TurtleError, String(error))
      assert.equal(
        error.message,
        `the cases of android-emu are written for en, and com.example.app on ${SERIAL} has a language of its own, fr-FR`,
      )
      assert.equal((error.data as { of?: string }).of, 'app')
      return true
    },
  )
  assert.equal(launched.length, 1)
})

test('animations off with no session open is degraded, with the commands that turn them back on: a run or a session stopped before it put the settings back; with a session open, ok (iter-1)', async () => {
  const cwd = project()
  const off = (key: string) => `-s emulator-5554 shell settings get global ${key}`
  const adb = adbOf()
  const scales: Adb = async (args) =>
    args.join(' ') === off('animator_duration_scale') ? Buffer.from('0\n') : adb(args)

  const left = await examine(deps(cwd, { adb: scales }))
  mkdirSync(join(cwd, '.turtle', 'sessions', 'abc123'), { recursive: true })
  writeFileSync(
    join(cwd, '.turtle', 'sessions', 'abc123', 'session.json'),
    JSON.stringify({ id: 'abc123', startedAt: '2026-11-16T00:00:00.000Z', closedAt: null }),
  )
  const open = await examine(deps(cwd, { adb: scales }))

  assert.equal(row(left, 'animations').status, 'degraded')
  assert.match(row(left, 'animations').detail, /off, and no session is open/)
  assert.equal(
    row(left, 'animations').fix,
    ['animator_duration_scale', 'transition_animation_scale', 'window_animation_scale']
      .map((key) => `adb -s emulator-5554 shell settings put global ${key} 1`)
      .join(' && '),
  )
  assert.equal(row(open, 'animations').status, 'ok')
})

test('settings a run or a session set on the device and did not put back, as turtle keeps them outside it: degraded where the one that set them is gone, a run stopped or a session closed, with device restore for it; ok with none, and where a turtle running now or a session open holds them (doctor-settings-leftover)', async () => {
  const cwd = project()
  const leave = (by: object) => {
    mkdirSync(dirname(keptFile(PIXEL.id)), { recursive: true })
    writeFileSync(
      keptFile(PIXEL.id),
      JSON.stringify({
        by,
        at: new Date().toISOString(),
        settings: { timeZone: 'Asia/Tokyo', timeFormat: '24h' },
        places: { zone: { was: 'Europe/London', set: 'Asia/Tokyo' } },
      }),
    )
  }
  const settingsRow = async () => row(await examine(deps(cwd)), 'settings')
  const session = createSession(cwd, {
    project: 'android-emu',
    device: { id: PIXEL.id, platform: 'android', type: 'emulator', serial: SERIAL },
    app: { bundleId: 'com.example.app', snapshots: join(cwd, '.turtle', 'snapshots') },
    interrupts: null,
    network: null,
    startedAt: new Date().toISOString(),
  })

  const none = await settingsRow()
  leave({ pid: spawnSync(process.execPath, ['-e', '']).pid })
  const stopped = await settingsRow()
  leave({ pid: process.ppid })
  const running = await settingsRow()
  leave({ session: session.id, cwd })
  const open = await settingsRow()
  saveSession(cwd, { ...session, closedAt: new Date().toISOString() })
  const closed = await settingsRow()
  rmSync(keptFile(PIXEL.id))

  assert.deepEqual([none.status, none.detail], ['ok', 'emulator-5554: nothing turtle set is left'])
  assert.equal(stopped.status, 'degraded')
  assert.match(
    stopped.detail,
    /^emulator-5554: timeZone Asia\/Tokyo, timeFormat 24h, which a run or a session set at \d{4}-\d\d-\d\d \d\d:\d\d:\d\d and did not put back$/,
  )
  assert.equal(stopped.fix, 'npx turtle device restore --device Pixel_8_API_35')
  assert.deepEqual(
    [running.status, running.detail],
    [
      'ok',
      `emulator-5554: timeZone Asia/Tokyo, timeFormat 24h, set by the turtle running now as pid ${process.ppid}`,
    ],
  )
  assert.deepEqual(
    [open.status, open.detail],
    [
      'ok',
      `emulator-5554: timeZone Asia/Tokyo, timeFormat 24h, set by session ${session.id}, open in ${cwd}`,
    ],
  )
  assert.equal(closed.status, 'degraded')

  // With several projects, the fix names the project, which device restore wants then: a
  // directory of its own, as Node keeps a config once loaded
  const two = project()
  const config = join(two, 'turtle.config.ts')
  writeFileSync(
    config,
    readFileSync(config, 'utf8').replace(
      /projects: \[\{ name: 'android-emu', use: (\{[^}]*\}) \}\]/,
      "projects: [{ name: 'android-emu', use: $1 }, { name: 'android-other', use: $1 }]",
    ),
  )
  leave({ pid: spawnSync(process.execPath, ['-e', '']).pid })
  const named = row(await examine(deps(two)), 'settings')
  rmSync(keptFile(PIXEL.id))
  assert.equal(named.fix, 'npx turtle device restore --project android-emu --device Pixel_8_API_35')
})

test('animations off that turtle keeps it set says so and leaves it to the settings line, whose fix puts back what they were; with nothing kept, the commands that turn them on (doctor-settings-leftover)', async () => {
  const cwd = project()
  const off = (key: string) => `-s emulator-5554 shell settings get global ${key}`
  const adb = adbOf()
  const scales: Adb = async (args) =>
    args.join(' ') === off('animator_duration_scale') ? Buffer.from('0\n') : adb(args)
  mkdirSync(dirname(keptFile(PIXEL.id)), { recursive: true })
  writeFileSync(
    keptFile(PIXEL.id),
    JSON.stringify({
      by: { pid: spawnSync(process.execPath, ['-e', '']).pid },
      at: '2026-12-04T01:02:03.000Z',
      settings: { animations: 'off' },
      places: { 'global/animator_duration_scale': { was: '0.5', set: '0' } },
    }),
  )

  const kept = await examine(deps(cwd, { adb: scales }))
  rmSync(keptFile(PIXEL.id))

  assert.deepEqual(
    [row(kept, 'animations').status, row(kept, 'animations').detail],
    ['ok', 'emulator-5554: off, as turtle set them: the settings line says whether they are back'],
  )
  assert.equal(row(kept, 'settings').status, 'degraded')
})

test("the turtle Skill the agents find here: ok, each named, where all are this turtle's version; degraded with none, or with one of another version, and the fix for each (iter-1)", async () => {
  const cwd = project()
  const pointer = readFileSync(new URL('../assets/templates/SKILL.md', import.meta.url), 'utf8')
  const write = (dir: string, text: string) => {
    mkdirSync(join(dir, '.claude/skills/turtle'), { recursive: true })
    writeFileSync(join(dir, '.claude/skills/turtle/SKILL.md'), text)
  }
  write(cwd, pointer)
  const empty = tempDir('turtle-doctor-user-')

  const both = row(await examine(deps(cwd)), 'skill')
  const none = row(await examine(deps(project(), { home: empty })), 'skill')
  write(cwd, pointer.replace(/^version: .*$/m, 'version: 0.0.1'))
  const old = row(await examine(deps(cwd, { home: empty })), 'skill')

  assert.equal(both.status, 'ok')
  assert.match(
    both.detail,
    /^project claude: pointer \d+\.\d+\.\d+(-[\w.]+)?, which the user's shadows; user claude: guide \d+\.\d+\.\d+(-[\w.]+)?$/,
  )
  assert.equal(none.status, 'degraded')
  assert.match(none.detail, /^no turtle Skill for Claude Code or Codex/)
  assert.match(none.fix ?? '', /turtle init --user --claude/)
  assert.equal(old.status, 'degraded')
  assert.match(old.detail, /project claude: pointer 0\.0\.1: turtle is \d/)
  assert.equal(old.fix, 'turtle init --claude')
})

test("on an iOS simulator, doctor says its own tunnel, with device prepare to make it; its proxy, where each launch of turtle's sends the App's requests, ok whether or not the App reads -TurtleProxy, which says what becomes of a process started otherwise: there too where the App kept it from a launch or its build names it, past tunnel where turtle cannot tell; blocked, with what the compiler said, where the library that does it cannot be made; and whether its trust store has tunnel's CA, degraded with device prepare --project where it has not (ios-net-simulator, net-no-app-change)", async () => {
  const cwd = tempDir('turtle-doctor-')
  const turtle = {
    cases: join(cwd, 'cases'),
    runs: join(cwd, 'runs'),
    snapshots: join(cwd, '.turtle', 'snapshots'),
    net: { adminUrl, session: 'clean' },
    projects: { 'ios-sim': {} },
  }
  const use = `{ platform: 'ios', deviceType: 'simulator', deviceName: /iPhone/, bundleId: '${APP}', autoAppLaunch: false }`
  writeFileSync(join(cwd, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(
    join(cwd, 'turtle.config.ts'),
    `export default { testDir: ${JSON.stringify(join(cwd, 'tests'))}, metadata: { turtle: ${JSON.stringify(turtle)} }, projects: [{ name: 'ios-sim', use: ${use} }] }\n`,
  )
  const iphone: DeviceInfo = {
    id: UDID,
    name: 'iPhone 16',
    platform: 'ios',
    type: 'simulator',
    state: 'online',
  }
  const sim = simulator()
  writeFileSync(join(sim.app, 'Example'), 'no such name in here')
  const { exec } = fakeExec(sim)
  const given = deps(cwd, { driver: driverOf([iphone]), exec })
  const its = (examined: Examined, name: string) =>
    examined.checks.find((check) => check.name === name && check.detail.startsWith(`${UDID}`))
  const prepare = `npx turtle device prepare --project ios-sim --device ${UDID}`

  const first = await examine(given)
  assert.equal(its(first, 'tunnel')?.status, 'degraded')
  assert.match(its(first, 'tunnel')?.fix ?? '', new RegExp(`^${prepare} makes it`))
  assert.equal(its(first, 'proxy'), undefined)

  await deviceTunnel({ adminUrl }, { id: UDID, platform: 'ios', type: 'simulator' })
  const own = (await (await fetch(`${adminUrl}/__admin__/instances`)).json()) as {
    instances: { name: string; admin_url: string }[]
  }
  const instance = own.instances.find(({ name }) => name === UDID)!.admin_url
  const { proxy, ca_fingerprint } = await tunnelHealth(instance)
  const sends = `${UDID}: each launch turtle makes sends the App's requests to 127.0.0.1:${proxy.port}, its tunnel's; a process started otherwise, from its icon or by a link, `

  const second = await examine(given)
  assert.deepEqual(its(second, 'tunnel'), {
    name: 'tunnel',
    status: 'ok',
    detail: `${UDID}: ${instance}, its instance of the project's tunnel`,
  })
  assert.deepEqual(its(second, 'proxy'), {
    name: 'proxy',
    status: 'ok',
    detail: `${sends}goes past tunnel, unless the App reads TurtleProxy, which turtle cannot tell (docs/app-test-build.md)`,
  })
  const untrusted = its(second, 'ca')!
  assert.equal(untrusted.status, 'degraded')
  assert.equal(untrusted.fix, `${prepare} installs it`)

  // A trust store that cannot be read is a degraded line, the rest of doctor as it was
  const good = readFileSync(sim.trust)
  writeFileSync(sim.trust, 'not a database')
  const unreadable = its(await examine(given), 'ca')!
  assert.equal(unreadable.status, 'degraded')
  assert.match(unreadable.detail, /its trust store cannot be read/)
  writeFileSync(sim.trust, good)

  // Its build names it; then it kept it from a launch
  writeFileSync(join(sim.app, 'Example.debug.dylib'), '\0TurtleProxy\0')
  assert.deepEqual(its(await examine(given), 'proxy'), {
    name: 'proxy',
    status: 'ok',
    detail: `${sends}goes there where the App reads TurtleProxy, which its build names`,
  })
  const plist = join(sim.data, 'Library', 'Preferences', `${APP}.plist`)
  writeFileSync(plist, JSON.stringify({ TurtleProxy: '127.0.0.1:53000' }))
  execFileSync('plutil', ['-convert', 'binary1', plist])
  const hex = ca_fingerprint.replaceAll(':', '')
  await sql(sim.trust, `INSERT INTO tsettings VALUES (X'${hex}', X'00', NULL, X'00', X'02');`)
  const third = await examine(given)
  assert.equal(
    its(third, 'proxy')?.detail,
    `${sends}goes to 127.0.0.1:53000, the TurtleProxy the App kept from one`,
  )
  assert.deepEqual(its(third, 'ca'), {
    name: 'ca',
    status: 'ok',
    detail: `${UDID}: tunnel's CA, ${ca_fingerprint.slice(0, 11)}…, is among its trusted roots`,
  })

  // The library that sends them there cannot be made: no launch of turtle's can go there
  const license = 'You have not agreed to the Xcode license agreements.'
  const failing: Exec = async (file, args, input) => {
    if (args.includes('clang')) throw new ExecFailed('xcrun', 69, license)
    return exec(file, args, input)
  }
  rmSync(join(process.env.XDG_CONFIG_HOME!, 'turtle', 'ios'), { recursive: true })
  const unmade = await examine({ ...given, exec: failing })
  const blocked = its(unmade, 'proxy')!
  assert.equal(blocked.status, 'blocked')
  assert.ok(blocked.detail.endsWith(`cannot be made: ${license}`), blocked.detail)
  assert.match(blocked.fix ?? '', /^xcrun --sdk iphonesimulator clang --version says/)
  assert.equal(unmade.error?.code, 'DEVICE_NOT_READY')
})

test("an iOS project's doctor (ios-doctor-run-checks): no adb line without an Android project; Xcode's simctl, blocked where it does not answer; a simulator not booted or not on this Mac, as simctl lists them, with the command that boots it; on one booted, mobilecli's agent, degraded with the command that puts it there; the App and its version, blocked where it is not installed; and the simulator's own language against the cases', degraded where it is another", async () => {
  const cwd = tempDir('turtle-doctor-')
  const turtle = {
    cases: join(cwd, 'cases'),
    runs: join(cwd, 'runs'),
    snapshots: join(cwd, '.turtle', 'snapshots'),
    net: false,
    projects: { 'ios-sim': { locale: 'en-US' } },
  }
  const use = `{ platform: 'ios', deviceType: 'simulator', deviceName: /^iPhone 16$/, bundleId: '${APP}', autoAppLaunch: false }`
  writeFileSync(join(cwd, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(
    join(cwd, 'turtle.config.ts'),
    `export default { testDir: ${JSON.stringify(join(cwd, 'tests'))}, metadata: { turtle: ${JSON.stringify(turtle)} }, projects: [{ name: 'ios-sim', use: ${use} }] }\n`,
  )
  const iphone: DeviceInfo = {
    id: UDID,
    name: 'iPhone 16',
    platform: 'ios',
    type: 'simulator',
    state: 'online',
  }
  const sim = simulator()
  const LIST = 'xcrun simctl list devices --json'
  const AGENT = `${MOBILECLI} agent status --device ${UDID}`
  const LANGUAGE = `xcrun simctl spawn ${UDID} defaults read -g AppleLanguages`
  const APP_CONTAINER = `xcrun simctl get_app_container ${UDID} ${APP} app`
  const english = { [LANGUAGE]: '(\n    "en-GB"\n)\n' }
  const listing = (...devices: { name: string; state: string }[]) =>
    JSON.stringify({
      devices: {
        'com.apple.CoreSimulator.SimRuntime.iOS-18-3': devices.map((device, i) => ({
          udid: i === 0 ? UDID : `1A2B3C4D-0000-4000-8000-00000000001${i}`,
          isAvailable: true,
          ...device,
        })),
      },
    })
  const examined = (answers: Record<string, string | ExecFailed>, listed = [iphone]) =>
    examine(deps(cwd, { driver: driverOf(listed), exec: fakeExec(sim, answers).exec }))
  const of = (found: Examined, name: string) => {
    const { status, detail, fix } = row(found, name)
    return { status, detail, fix }
  }

  const ready = await examined(english)
  assert.equal(
    ready.checks.find(({ name }) => name === 'adb'),
    undefined,
  )
  assert.deepEqual(
    statuses(ready).filter(([name]) =>
      ['xcode', 'device', 'agent', 'app', 'locale'].includes(name!),
    ),
    [
      ['xcode', 'ok'],
      ['device', 'ok'],
      ['agent', 'ok'],
      ['app', 'ok'],
      ['locale', 'ok'],
    ],
  )
  assert.equal(of(ready, 'xcode').detail, 'xcrun simctl lists 2 simulators, 2 booted')
  assert.equal(of(ready, 'app').detail, `ios-sim: ${APP} 2.11.0 (1130) on ${UDID}`)
  assert.equal(
    of(ready, 'locale').detail,
    `ios-sim: its cases are written for en-US, which each launch hands the App, and ${UDID}'s own, which its system's alerts are in, is en-GB`,
  )

  // The global defaults a run stopped before it put them back left, as on Android
  // (doctor-settings-leftover)
  assert.deepEqual(
    [of(ready, 'settings').status, of(ready, 'settings').detail],
    ['ok', `${UDID}: nothing turtle set is left`],
  )
  mkdirSync(dirname(keptFile(UDID)), { recursive: true })
  writeFileSync(
    keptFile(UDID),
    JSON.stringify({
      by: { pid: spawnSync(process.execPath, ['-e', '']).pid },
      at: new Date().toISOString(),
      settings: { timeFormat: '24h' },
      places: { 'ios/AppleICUForce24HourTime': { was: null, set: '1' } },
    }),
  )
  const left = of(await examined(english), 'settings')
  rmSync(keptFile(UDID))
  assert.equal(left.status, 'degraded')
  assert.match(
    left.detail,
    new RegExp(
      `^${UDID}: timeFormat 24h, which a run or a session set at .* and did not put back$`,
    ),
  )
  assert.equal(left.fix, `npx turtle device restore --device ${UDID}`)

  // Its own language another: the system's alerts are in it
  const german = await examined({ [LANGUAGE]: '(\n    "de-DE",\n    en\n)\n' })
  assert.equal(of(german, 'locale').status, 'degraded')
  assert.match(of(german, 'locale').detail, /its system's alerts, a permission's say, are in de-DE/)
  assert.equal(
    of(german, 'locale').fix,
    `set ${UDID}'s language to en-US in its Settings > General > Language & Region`,
  )

  // No agent: a run and a session put it there, which takes a while
  const agentless = await examined({
    ...english,
    [AGENT]: new ExecFailed(AGENT, 1, 'Agent is not installed on the device'),
  })
  assert.deepEqual(of(agentless, 'agent'), {
    status: 'degraded',
    detail:
      `${UDID}: mobilecli's agent does not answer: Agent is not installed on the device. ` +
      'turtle run and session open put it there first, which takes a minute or two',
    fix: `npx mobilecli agent install --device ${UDID} puts it there now; once there, it stays`,
  })

  // The agent of another mobilecli, which answers too: a run and a session put their own there
  // (mobilewright-upgrade)
  const outdated = await examined({
    ...english,
    [AGENT]: JSON.stringify({
      status: 'ok',
      data: {
        message: 'Agent version 0.0.36 is installed on device',
        agent: { version: '0.0.36', bundleId: RUNNER },
      },
    }),
  })
  assert.deepEqual(of(outdated, 'agent'), {
    status: 'degraded',
    detail:
      `${UDID}: mobilecli's agent is version 0.0.36, and this mobilecli's is 1.0.27. turtle run ` +
      'and session open put that one there first, which takes a minute or two',
    fix: `npx mobilecli agent install --device ${UDID} puts it there now; once there, it stays`,
  })

  // A clone, whose agent is registered in the directory of the simulator it was cloned from: a run
  // and a session put it there again (ios-sim-agent-port)
  const CONTAINER = `xcrun simctl get_app_container ${UDID} ${RUNNER}`
  const clone = { ...english, [CONTAINER]: `${agentIn(OTHER_SIM)}\n` }
  assert.deepEqual(of(await examined(clone), 'agent'), {
    status: 'degraded',
    detail:
      `${UDID}: a clone, with mobilecli's agent registered in simulator ${OTHER_SIM}'s directory: ` +
      `what is sent to ${OTHER_SIM} can reach it. turtle run and session open put the agent on it ` +
      'again first, which takes a minute or two',
    fix: `npx mobilecli agent install --device ${UDID} --force puts it there now; once there, it stays`,
  })
  // Its own clone's agent running from its directory: nothing may be sent to it, whatever else
  const PGREP = 'pgrep -f devicekit-iosUITests-Runner'
  const PS = 'ps -o command= -E -ww -p 501'
  const shared = await examined({
    ...clone,
    [PGREP]: '501\n',
    [PS]: `${agentIn(UDID)}/devicekit-iosUITests-Runner SIMULATOR_UDID=${OTHER_SIM} DEVICEKIT_LISTEN_PORT=13102\n`,
  })
  assert.deepEqual(of(shared, 'agent'), {
    status: 'blocked',
    detail: `${UDID}: mobilecli's agent on simulator ${OTHER_SIM}, a clone, runs from simulator ${UDID}'s directory: what is sent to ${UDID} can reach ${OTHER_SIM}, till the agent is put on it again, npx mobilecli agent install --device ${OTHER_SIM} --force`,
    fix: `Put the agent on ${OTHER_SIM} again, npx mobilecli agent install --device ${OTHER_SIM} --force, or shut it down, xcrun simctl shutdown ${OTHER_SIM}; then try again`,
  })
  assert.equal(shared.error?.code, 'DEVICE_NOT_READY')

  // mobilecli that does not run: a degraded agent line, and its own line blocked
  const broken = await examine(
    deps(cwd, {
      driver: driverOf([iphone]),
      exec: fakeExec(sim, english).exec,
      mobilecli: () => {
        throw new Error('mobilecli is not installed')
      },
    }),
  )
  assert.equal(of(broken, 'agent').status, 'degraded')
  assert.match(of(broken, 'agent').detail, /does not answer: mobilecli is not installed/)
  assert.equal(of(broken, 'mobilecli').status, 'blocked')

  // No App
  const appless = await examined({
    ...english,
    [APP_CONTAINER]: new ExecFailed(APP_CONTAINER, 2, 'No such file or directory'),
  })
  assert.equal(of(appless, 'app').status, 'blocked')
  assert.equal(of(appless, 'app').detail, `the App ${APP} is not installed on device ${UDID}`)
  assert.match(
    of(appless, 'app').fix ?? '',
    new RegExp(`^Install the App's build on it: xcrun simctl install ${UDID} `),
  )
  assert.equal(appless.error?.code, 'DEVICE_NOT_READY')

  // Shut down, as mobilecli lists it not: simctl says which, and the device's own checks wait
  const off = await examined({ [LIST]: listing({ name: 'iPhone 16', state: 'Shutdown' }) }, [])
  assert.deepEqual(of(off, 'device'), {
    status: 'blocked',
    detail: `no simulator of project ios-sim is booted: iPhone 16 (${UDID}) is Shutdown`,
    fix: `Boot it: xcrun simctl boot ${UDID}, or open it in Xcode's Simulator`,
  })
  assert.equal(
    off.checks.find(({ name }) => name === 'agent' || name === 'app'),
    undefined,
  )
  // None on this Mac is the one it names
  const elsewhere = await examined({ [LIST]: listing({ name: 'iPhone 17', state: 'Booted' }) }, [])
  assert.equal(
    of(elsewhere, 'device').detail,
    'no simulator on this Mac is the one project ios-sim names',
  )
  assert.match(of(elsewhere, 'device').fix ?? '', /^xcrun simctl list devices lists the simulators/)

  // No Xcode: blocked, and the device says what mobilecli does
  const noXcode = await examined(
    { [LIST]: new ExecFailed(LIST, 72, 'unable to find utility "simctl"') },
    [],
  )
  assert.equal(of(noXcode, 'xcode').status, 'blocked')
  assert.match(of(noXcode, 'xcode').fix ?? '', /^install Xcode/)
  assert.equal(of(noXcode, 'device').detail, 'no device of project ios-sim is online')
})

/** A project of one real iPhone, named by its udid, with a case */
function phoneProject(
  named: { appPath?: string } = {},
  net: { adminUrl: string } | false = false,
): string {
  const cwd = tempDir('turtle-doctor-')
  const turtle = {
    cases: join(cwd, 'cases'),
    runs: join(cwd, 'runs'),
    snapshots: join(cwd, '.turtle', 'snapshots'),
    net,
    projects: { 'ios-real': named },
  }
  const use = `{ platform: 'ios', deviceType: 'real', deviceId: '${PHONE}', bundleId: '${APP}', autoAppLaunch: false }`
  writeFileSync(join(cwd, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(
    join(cwd, 'turtle.config.ts'),
    `export default { testDir: ${JSON.stringify(join(cwd, 'tests'))}, metadata: { turtle: ${JSON.stringify(turtle)} }, projects: [{ name: 'ios-real', use: ${use} }] }\n`,
  )
  mkdirSync(join(cwd, 'cases'))
  mkdirSync(join(cwd, 'tests'))
  writeFileSync(join(cwd, 'cases', 'APP-001.md'), CASE)
  writeFileSync(join(cwd, 'tests', 'APP-001.test.ts'), CASE_TS)
  return cwd
}

const REAL: DeviceInfo = {
  id: PHONE,
  name: 'iPhone',
  platform: 'ios',
  type: 'real',
  state: 'online',
}

test("with a project on a real iPhone, doctor names what still listens to an App's log, or forwards to tunnel, for a session that is not open, and the kill that ends it; one of a session open, or of a call that opens one now, is no one's to end (R4 of the review)", async () => {
  const left = [
    { pid: 101, what: 'phone-log', dir: '/cases/.turtle/sessions/aaa111', owned: true },
    { pid: 202, what: 'phone-log', dir: '/cases/.turtle/sessions/bbb222', owned: false },
    { pid: 303, what: 'forward', dir: '/cases/.turtle/sessions/bbb222', owned: false },
    { pid: 404, what: 'mobilecli', dir: null, owned: false },
  ] as const
  const looked = async (found: readonly (typeof left)[number][] | null, cwd = phoneProject()) =>
    examine(
      deps(cwd, {
        driver: driverOf([REAL]),
        exec: phoneOn(iphone()),
        sessionProcesses: async () => found && [...found],
      }),
    )

  const { status, detail, fix } = row(await looked(left), 'listeners')
  assert.equal(status, 'degraded')
  assert.match(detail, /pid 202 .*bbb222.*pid 303 .*bbb222.*pid 404 /)
  assert.doesNotMatch(detail, /101/)
  assert.match(fix ?? '', /^kill 202 303 404\b/)

  assert.equal(row(await looked(left.slice(0, 1)), 'listeners').status, 'ok')
  assert.equal(row(await looked(null), 'listeners').status, 'ok')
})

test("with a tunnel, a real iPhone's doctor says what to set as its Wi-Fi proxy for an App that does not read TurtleProxy, which is no fault; with the tunnel down its own line says so, and with none there is neither (ios-net-real-device)", async () => {
  const examined = (net: { adminUrl: string } | false) =>
    examine(deps(phoneProject({}, net), { driver: driverOf([REAL]), exec: phoneOn(iphone()) }))

  const { status, detail } = row(await examined({ adminUrl: tunnel.adminUrl }), 'proxy')
  assert.equal(status, 'ok')
  assert.match(
    detail,
    new RegExp(`^${PHONE}: an App that does not read TurtleProxy goes through tunnel by the`),
  )

  const down = await examined({ adminUrl: 'http://127.0.0.1:9' })
  assert.equal(row(down, 'tunnel').status, 'blocked')
  assert.ok(!down.checks.some(({ name }) => name === 'proxy'))
  assert.ok(!(await examined(false)).checks.some(({ name }) => name === 'proxy'))
})

const inDays = (days: number) => new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString()

/** phoneExec(), with simctl and devicectl --version as doctor asks them */
function phoneOn(phone: Iphone): Exec {
  const { exec } = phoneExec(phone)
  return async (file, args, input) => {
    const line = [file, ...args].join(' ')
    if (line === 'xcrun simctl list devices --json') return '{ "devices": {} }'
    if (line === 'xcrun devicectl --version') return '699.4\n'
    return exec(file, args, input)
  }
}

test("a real iPhone's doctor: devicectl, the iPhone on its cable with Developer Mode on and unlocked, mobilecli's agent and the App with the day each is signed till, soon is degraded and past blocked; the App's data out of reach; a project with no appPath is ok and says what it goes without; an iPhone not connected (ios-real-device)", async () => {
  const examined = (
    change: (phone: Iphone) => void = () => {},
    { cwd = phoneProject({ appPath: '/builds/Example.app' }), listed = [REAL] } = {},
  ) => {
    const phone = iphone()
    phone.until = { [AGENT]: inDays(6), [APP]: inDays(5) }
    change(phone)
    return examine(deps(cwd, { driver: driverOf(listed), exec: phoneOn(phone) }))
  }
  const names = ['device', 'devicectl', 'iphone', 'screen', 'agent', 'app']
  const day = (days: number) => dayOf(new Date(inDays(days)))
  const version = JSON.parse(readFileSync(join(dirname(MOBILECLI), 'package.json'), 'utf8')).version

  const ready = await examined()
  assert.deepEqual(
    names.map((name) => [name, row(ready, name).status, row(ready, name).detail]),
    [
      ['device', 'ok', `ios-real: ${PHONE}`],
      ['devicectl', 'ok', 'xcrun devicectl 699.4'],
      ['iphone', 'ok', `${PHONE}: iOS 27.2.1, on its cable, Developer Mode on`],
      ['screen', 'ok', `${PHONE}: unlocked`],
      ['agent', 'ok', `${PHONE}: mobilecli's agent ${version}, signed till ${day(6)}`],
      ['app', 'ok', `ios-real: ${APP} 2.11.0 (1130) on ${PHONE}, signed till ${day(5)}`],
    ],
  )

  const bare = row(await examined(() => {}, { cwd: phoneProject() }), 'app')
  assert.equal(bare.status, 'ok')
  assert.match(bare.detail, /; a snapshot cannot be put back there: the project's appPath names no/)

  for (const [name, status, detail, fix, change] of [
    [
      'iphone',
      'blocked',
      /Developer Mode off/,
      /^on the iPhone, Settings >/,
      (p) => (p.developerMode = false),
    ],
    ['iphone', 'degraded', /not on its cable/, /cable/, (p) => (p.wired = false)],
    ['screen', 'blocked', /is locked/, /^Unlock it/, (p) => (p.locked = true)],
    [
      'agent',
      'blocked',
      /is not on device/,
      /^npx turtle device prepare --project ios-real --device /,
      (p) => (p.agent = undefined),
    ],
    [
      'agent',
      'blocked',
      /is version 1\.0, and this/,
      /^npx turtle device prepare/,
      (p) => (p.agent!.version = '1.0'),
    ],
    [
      'agent',
      'degraded',
      /signed till/,
      /^built before then, it keeps that day, as Xcode keeps its profile: once it has passed, npx turtle device prepare/,
      (p) => (p.until[AGENT] = inDays(1)),
    ],
    [
      'agent',
      'blocked',
      /starts it no more$/,
      /^npx turtle device prepare/,
      (p) => (p.until[AGENT] = inDays(-1)),
    ],
    ['app', 'blocked', /starts it no more$/, /^build it again/, (p) => (p.until[APP] = inDays(-1))],
    [
      'app',
      'degraded',
      /out of this Mac's reach/,
      /Debug configuration/,
      (p) => (p.accessible = false),
    ],
    [
      'app',
      'blocked',
      /is not installed on device/,
      /devicectl device install app/,
      (p) => (p.installed = false),
    ],
  ] as [string, string, RegExp, RegExp, (phone: Iphone) => void][]) {
    const found = row(await examined(change), name)
    assert.equal(found.status, status, found.detail)
    assert.match(found.detail, detail)
    assert.match(found.fix ?? '', fix)
  }

  // Nothing of the iPhone's, or in no form turtle knows: neither stops it, and neither looks fine
  for (const until of ['', 'soon']) {
    const unread = await examined((p) => (p.until = { [AGENT]: until, [APP]: until }))
    for (const name of ['agent', 'app']) {
      assert.equal(row(unread, name).status, 'ok')
      assert.match(row(unread, name).detail, /; turtle could not read till when it is signed$/)
    }
  }

  const away = await examined(() => {}, { listed: [] })
  assert.deepEqual(row(away, 'device'), {
    name: 'device',
    status: 'blocked',
    detail: `no iPhone of project ios-real is connected: it names ${PHONE}`,
    fix: 'Put it on its cable and unlock it, and trust this Mac where it asks: xcrun devicectl list devices says connected of one that is',
  })
  assert.ok(!away.checks.some(({ name }) => ['iphone', 'agent', 'app'].includes(name)))
})

test("turtle run on a real iPhone that is not connected, is locked, has another agent than this mobilecli's or not the App stops before it starts anything, with what to do; one that is ready runs (ios-real-device)", async () => {
  const cwd = phoneProject()
  let launched = 0
  const launch = () => {
    launched += 1
    return 0
  }
  const go = async (change: (phone: Iphone) => void, listed = [REAL]) => {
    const phone = iphone()
    change(phone)
    const exec = phoneOn(phone)
    return run({ all: true }, { launch, json: false, cwd, driver: driverOf(listed), exec }).then(
      () => undefined,
      (error: unknown) => {
        assert.ok(error instanceof TurtleError, String(error))
        assert.equal(error.code, 'DEVICE_NOT_READY')
        return `${error.message}\n${error.hint}`
      },
    )
  }

  assert.match(
    (await go(() => {}, []))!,
    /^no iPhone of project ios-real is connected.*\nPut it on/,
  )
  assert.match((await go((phone) => (phone.locked = true)))!, /is locked.*\nUnlock it/)
  assert.match(
    (await go((phone) => (phone.agent!.version = '1.0')))!,
    /\nnpx turtle device prepare/,
  )
  assert.match((await go((phone) => (phone.installed = false)))!, /is not installed on device/)
  assert.equal(launched, 0)
  assert.equal(await go(() => {}), undefined)
  assert.equal(launched, 1)
})

/** A project with an Android emulator and an iOS simulator, and the cases given, by their md */
function twoPlatforms(cases: Record<string, string>, net: object | false = false): string {
  const cwd = tempDir('turtle-doctor-')
  const turtle = {
    cases: join(cwd, 'cases'),
    runs: join(cwd, 'runs'),
    snapshots: join(cwd, '.turtle', 'snapshots'),
    net,
    projects: { 'android-emu': {}, 'ios-sim': {} },
  }
  const android = `{ platform: 'android', deviceType: 'emulator', deviceName: /Pixel 8/, bundleId: 'com.example.app', autoAppLaunch: false }`
  const ios = `{ platform: 'ios', deviceType: 'simulator', deviceName: /^iPhone 16$/, bundleId: '${APP}', autoAppLaunch: false }`
  writeFileSync(join(cwd, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(
    join(cwd, 'turtle.config.ts'),
    `export default { testDir: ${JSON.stringify(join(cwd, 'tests'))}, metadata: { turtle: ${JSON.stringify(turtle)} }, projects: [{ name: 'android-emu', use: ${android} }, { name: 'ios-sim', use: ${ios} }] }\n`,
  )
  mkdirSync(join(cwd, 'cases'))
  mkdirSync(join(cwd, 'tests'))
  for (const [id, md] of Object.entries(cases)) {
    writeFileSync(join(cwd, 'cases', `${id}.md`), md)
    writeFileSync(
      join(cwd, 'tests', `${id}.test.ts`),
      `import { test } from 'turtle-use'\ntest.case('${id}', async () => {})\n`,
    )
  }
  return cwd
}

const IPHONE: DeviceInfo = {
  id: UDID,
  name: 'iPhone 16',
  platform: 'ios',
  type: 'simulator',
  state: 'online',
}

const IPHONE_2: DeviceInfo = { ...IPHONE, id: OTHER_SIM }

test("turtle run checks an iOS project's simulator before it starts anything (ios-doctor-run-checks): one not booted is DEVICE_NOT_READY that says so, as simctl lists it, and an App not installed on it; mobilecli's agent not on it stops nothing, as the run puts it there; --device takes a simulator by its udid, and one that is not the project's is DEVICE_NOT_READY, which says the id is a simulator's udid", async () => {
  const cwd = twoPlatforms({ 'APP-001': '---\ntitle: A case\ndevices: [ios-sim]\n---\n' })
  const launched: (string | undefined)[] = []
  const infos: RunInfo[] = []
  // What each run hands its workers as --device's, and as what ran it
  const launch = (_args: readonly string[], env: Readonly<Record<string, string>>) => {
    launched.push(env.TURTLE_DEVICE)
    infos.push(JSON.parse(env.TURTLE_RUN_INFO!) as RunInfo)
    return 0
  }
  const sim = simulator()
  const LIST = 'xcrun simctl list devices --json'
  const APP_CONTAINER = `xcrun simctl get_app_container ${UDID} ${APP} app`
  const go = (
    answers: Record<string, string | ExecFailed>,
    listed: DeviceInfo[],
    options: { device?: string } = {},
  ) =>
    run(
      { all: true, ...options },
      { launch, json: false, cwd, driver: driverOf(listed), exec: fakeExec(sim, answers).exec },
    )
  const refused = async (promise: Promise<unknown>) => {
    const error = await promise.then(
      () => assert.fail('the run started'),
      (error: unknown) => error,
    )
    assert.ok(error instanceof TurtleError, String(error))
    assert.equal(error.code, 'DEVICE_NOT_READY')
    return error
  }

  const shutdown = JSON.stringify({
    devices: {
      'com.apple.CoreSimulator.SimRuntime.iOS-18-3': [
        { udid: UDID, name: 'iPhone 16', state: 'Shutdown', isAvailable: true },
      ],
    },
  })
  const off = await refused(go({ [LIST]: shutdown }, []))
  assert.equal(
    off.message,
    `no simulator of project ios-sim is booted: iPhone 16 (${UDID}) is Shutdown`,
  )
  assert.equal(off.hint, `Boot it: xcrun simctl boot ${UDID}, or open it in Xcode's Simulator`)

  const appless = await refused(
    go({ [APP_CONTAINER]: new ExecFailed(APP_CONTAINER, 2, 'No such file or directory') }, [
      IPHONE,
    ]),
  )
  assert.equal(appless.message, `the App ${APP} is not installed on device ${UDID}`)
  assert.deepEqual(launched, [])

  // mobilecli's agent the run's own call puts there: the run does not ask
  const AGENT = `${MOBILECLI} agent status --device ${UDID}`
  await go({ [AGENT]: new ExecFailed(AGENT, 1, 'Agent is not installed on the device') }, [IPHONE])
  assert.equal(launched.length, 1)

  // --device: the simulator by its udid, which the run hands its workers
  const second = { ...IPHONE, id: OTHER_SIM }
  await go({}, [IPHONE, second], { device: OTHER_SIM })
  assert.equal(launched.length, 2)
  assert.equal(launched[1], OTHER_SIM)
  // Each simulator online by its name, for run.json and trace.md: the one --device names, and the
  // one the pool might take without it (ios-ai-triage)
  assert.deepEqual(infos[1]!.devices, { [UDID]: 'iPhone 16', [OTHER_SIM]: 'iPhone 16' })
  const wrong = await refused(go({}, [IPHONE, second], { device: 'Pixel_8_API_35' }))
  assert.equal(
    wrong.message,
    `Pixel_8_API_35 is not an online device of project ios-sim: ${UDID}, ${OTHER_SIM} are`,
  )
  // As session open and device prepare say it: the id --device takes is a simulator's udid
  const config = await loadConfig(cwd)
  assert.throws(
    () =>
      deviceOf(
        [IPHONE],
        config.projects.find(({ name }) => name === 'ios-sim')!,
        'emulator-5554',
      ),
    (error: TurtleError) => /: a simulator's udid$/.test(error.hint ?? ''),
  )
})

test("turtle run on an iOS simulator makes the library that sends the App's requests through tunnel before it starts anything, once; one that cannot be made is DEVICE_NOT_READY with what the compiler said; with no net in the config, or on Android alone, none is made (net-no-app-change)", async (t) => {
  // Where no other test has made it
  const before = process.env.XDG_CONFIG_HOME
  process.env.XDG_CONFIG_HOME = tempDir('turtle-config-')
  t.after(() => {
    process.env.XDG_CONFIG_HOME = before
  })
  const cases = { 'APP-001': '---\ntitle: A case\n---\n' }
  const cwd = twoPlatforms(cases, { adminUrl, session: 'clean' })
  const clang: string[][] = []
  let failing = true
  const { exec: fake } = fakeExec(simulator())
  const exec: Exec = async (file, args, input) => {
    if (args.includes('clang')) {
      clang.push([...args])
      if (failing) throw new ExecFailed('xcrun', 69, 'You have not agreed to the Xcode license')
    }
    return fake(file, args, input)
  }
  let launched = 0
  const launch = () => {
    launched++
    return 0
  }
  const go = (at: string, project: string) =>
    run(
      { all: true, project },
      { launch, json: false, cwd: at, adb: adbOf(), driver: driverOf([PIXEL, IPHONE]), exec },
    )

  await go(cwd, 'android-emu')
  await go(twoPlatforms(cases), 'ios-sim')
  assert.deepEqual([launched, clang.length], [2, 0])
  await assert.rejects(go(cwd, 'ios-sim'), (error) => {
    assert.ok(error instanceof TurtleError, String(error))
    assert.equal(error.code, 'DEVICE_NOT_READY')
    assert.match(error.message, /cannot be made: You have not agreed to the Xcode license$/)
    return true
  })
  assert.deepEqual([launched, clang.length], [2, 1])

  failing = false
  await go(cwd, 'ios-sim')
  await go(cwd, 'ios-sim')
  assert.deepEqual([launched, clang.length], [4, 2])
})

test("turtle run checks the devices of the projects its cases run on alone, each project of a case's that has a ts of it, which --case, --tags and --project narrow: a project none of them runs on takes no device, and one offline stops nothing, as for a draft with no ts or another project's own ts (ios-doctor-run-checks)", async () => {
  const cwd = twoPlatforms({
    'APP-IOS-001': '---\ntitle: On iOS\ntags: [login]\ndevices: [ios-sim]\n---\n',
    'APP-ANDROID-001': '---\ntitle: On Android\ntags: [feed]\ndevices: [android-emu]\n---\n',
  })
  let launched = 0
  const launch = () => {
    launched++
    return 0
  }
  const sim = simulator()
  // The simulator alone is online
  const go = (options: Parameters<typeof run>[0]) =>
    run(options, {
      launch,
      json: false,
      cwd,
      adb: adbOf(),
      driver: driverOf([IPHONE]),
      exec: fakeExec(sim).exec,
    })
  const androidOff = async (options: Parameters<typeof run>[0]) => {
    await assert.rejects(go(options), (error) => {
      assert.ok(error instanceof TurtleError, String(error))
      assert.equal(error.message, 'no device of project android-emu is online')
      return true
    })
  }

  await go({ tags: 'login' })
  await go({ case: 'APP-IOS-001' })
  await go({ all: true, project: 'ios-sim' })
  assert.equal(launched, 3)
  await androidOff({ tags: 'feed' })
  await androidOff({ tags: 'login,feed' })
  await androidOff({ all: true })
  assert.equal(launched, 3)

  // A draft with no ts yet, or a case whose only ts is another project's own, takes no device of
  // the project: Playwright runs nothing on it
  writeFileSync(
    join(cwd, 'cases', 'APP-DRAFT-001.md'),
    '---\ntitle: A draft\ntags: [feed]\nstatus: draft\n---\n',
  )
  writeFileSync(join(cwd, 'cases', 'APP-OWN-001.md'), '---\ntitle: Its own\ntags: [login]\n---\n')
  writeFileSync(
    join(cwd, 'tests', 'APP-OWN-001.ios-sim.test.ts'),
    "import { test } from 'turtle-use'\ntest.case('APP-OWN-001', async () => {})\n",
  )
  await go({ tags: 'login' })
  await go({ case: 'APP-OWN-001' })
  assert.equal(launched, 5)
  // A md of no devices runs on every project that has its ts
  writeFileSync(join(cwd, 'cases', 'APP-IOS-001.md'), '---\ntitle: Anywhere\ntags: [login]\n---\n')
  await androidOff({ tags: 'login' })
})

test("a run whose cases run on an Android and an iOS project hands Playwright --workers for each platform, as Mobilewright's pool binds a worker's slot to its first device's platform, which an iOS case would wait on till the pool's timeout; one platform alone, --workers as given (ios-doctor-run-checks)", async () => {
  const cwd = twoPlatforms({ 'APP-001': '---\ntitle: On both\n---\n' })
  const launched: (readonly string[])[] = []
  const launch = (args: readonly string[]) => {
    launched.push(args)
    return 0
  }
  const go = (options: Parameters<typeof run>[0], listed = [PIXEL, IPHONE, IPHONE_2]) =>
    run(options, {
      launch,
      json: false,
      cwd,
      adb: adbOfTwo(),
      driver: driverOf(listed),
      exec: fakeExec(simulator()).exec,
    })
  const workers = (args: readonly string[]) => {
    const at = args.indexOf('--workers')
    return at === -1 ? undefined : args[at + 1]
  }

  await go({ all: true })
  await go({ all: true, workers: '2' }, [PIXEL, PIXEL_2, IPHONE, IPHONE_2])
  await go({ all: true, project: 'ios-sim' })
  await go({ all: true, project: 'android-emu', workers: '2' }, [PIXEL, PIXEL_2])
  assert.deepEqual(launched.map(workers), ['2', '4', undefined, '2'])
})
