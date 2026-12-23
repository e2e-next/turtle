// turtle device prepare through main(), in process: a project directory of the test's own, a phone
// faked at adb's command line and in mobilecli's listing, and a real tunnel started in this process,
// whose proxy port and CA the device is pointed at. What turtle has seen the device decrypt is in a
// directory of each test's own, for XDG_CONFIG_HOME.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Writable } from 'node:stream'
import { after, beforeEach, test } from 'node:test'
import type { DeviceInfo } from '@mobilewright/protocol'
import { setLogSink, startTunnel } from 'tunnel-use'
import { trustFile } from '../src/ca-trust.ts'
import type { Exec } from '../src/engine/ios-app.ts'
import { keptFile } from '../src/settings.ts'
import { main } from '../src/cli.ts'
import type { Adb } from '../src/engine/android.ts'
import type { Driver } from '../src/engine/mobilewright.ts'
import { tunnelHealth } from '../src/net.ts'
import { heldFile, proxiesFile } from '../src/proxy.ts'
import { avdName, devices } from './support/fake-adb.ts'
import { FakeDriver } from './support/fake-driver.ts'
import { FakeProxy } from './support/fake-proxy.ts'
import { mac, TEAM, TRY, VERSION } from './support/fake-agent-build.ts'
import { devicectlFailed, PHONE } from './support/fake-iphone.ts'
import { APP, fakeExec, simulator, sql, trusted, UDID } from './support/fake-simulator.ts'
import { refuseCertificate } from './support/refuse-certificate.ts'
import { caDirectory, ownTunnelCa } from './support/tunnel-ca.ts'
import { tempDir } from './support/temp.ts'

setLogSink(() => {})
ownTunnelCa()
const tunnel = await startTunnel({ proxyHost: '127.0.0.1' })
after(() => tunnel.stop())

const SERIAL = 'emulator-5554'
const PIXEL: DeviceInfo = {
  id: 'Pixel_8_API_35',
  name: 'Pixel 8 API 35',
  platform: 'android',
  type: 'emulator',
  state: 'online',
}
const TUNNELS = `10.0.2.2:${tunnel.proxyPort}`
const { ca_fingerprint: FINGERPRINT } = await tunnelHealth(tunnel.adminUrl)
const CERTS = '/data/misc/user/0/cacerts-added'
/** adb on a phone's user build, which it keeps out of the user certificates */
const UNREADABLE = { [`-s ${SERIAL} shell ls ${CERTS}`]: new Error('Permission denied') }

beforeEach(() => {
  process.env.XDG_CONFIG_HOME = tempDir('turtle-config-')
})

/** What turtle has seen the Pixel decrypt through, as cases or sessions left it: each CA by its
 *  fingerprint, with when */
function saw(cas: Record<string, string>): void {
  mkdirSync(join(process.env.XDG_CONFIG_HOME!, 'turtle'), { recursive: true })
  writeFileSync(trustFile(), JSON.stringify({ [PIXEL.id]: cas }))
}
const GET_PROXY = `-s ${SERIAL} shell settings get global http_proxy`

/** net with the Pixel on the tunnel given, by net.devices, which these tests read as its own: by
 *  default it has an instance of the tunnel's (per-device-tunnel) */
const pinned = (adminUrl: string, devices: Record<string, string> = {}) => ({
  adminUrl,
  devices: { [PIXEL.id]: adminUrl, ...devices },
})

/** A project directory: turtle.config.ts as defineConfig returns it, with one project on a Pixel 8
 *  emulator, or on an iPhone simulator, and this test's tunnel as its net, the Pixel's own, or
 *  none */
function project({
  platform = 'android',
  net = true as boolean | object,
}: { platform?: string; net?: boolean | object } = {}): string {
  const cwd = tempDir('turtle-device-')
  const turtle = {
    cases: join(cwd, 'cases'),
    runs: join(cwd, 'runs'),
    snapshots: join(cwd, '.turtle', 'snapshots'),
    net: net === true ? pinned(tunnel.adminUrl) : net,
    projects: { phone: {} },
  }
  const use =
    platform === 'android'
      ? `{ platform: 'android', deviceType: 'emulator', deviceName: /Pixel 8/, bundleId: 'com.example.app' }`
      : `{ platform: 'ios', deviceType: 'simulator', deviceName: /iPhone/, bundleId: 'com.example.app' }`
  writeFileSync(join(cwd, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(
    join(cwd, 'turtle.config.ts'),
    `export default { testDir: ${JSON.stringify(join(cwd, 'tests'))}, metadata: { turtle: ${JSON.stringify(turtle)} }, projects: [{ name: 'phone', use: ${use} }] }\n`,
  )
  return cwd
}

/** The emulator at adb's command line, its proxy as given: each call, and the file pushed to it,
 *  read as the push finds it. It has no user certificate, which adb reads, save for `more` */
function emulator(proxy: string, more: Record<string, string | Buffer | Error> = {}) {
  const calls: string[] = []
  const pushed: Buffer[] = []
  const answers: Record<string, string | Buffer | Error> = {
    devices: devices(`${SERIAL} device`),
    [`-s ${SERIAL} emu avd name`]: avdName('Pixel_8_API_35'),
    [GET_PROXY]: `${proxy}\n`,
    ...more,
  }
  const adb: Adb = async (args) => {
    calls.push(args.join(' '))
    if (args[2] === 'push') pushed.push(readFileSync(args[3]!))
    const answer = answers[args.join(' ')] ?? ''
    if (answer instanceof Error) throw answer
    return Buffer.from(answer)
  }
  return { adb, calls, pushed }
}

const driver = (): Driver => {
  const fake = new FakeDriver()
  fake.devices = [PIXEL]
  return fake as unknown as Driver
}

/** main() in process, on the Pixel unless `listing` lists the devices: its exit code, and what it
 *  wrote as text */
async function turtle(cwd: string, adb: Adb, ...argv: string[]) {
  return turtleWith(driver, cwd, adb, ...argv)
}

async function turtleWith(listing: () => Driver, cwd: string, adb: Adb, ...argv: string[]) {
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
  const code = await main(argv, io, { cwd, adb, driver: listing })
  return { code, out, err }
}

test("a proxy that is tunnel's already is left as it is; tunnel's CA goes to Downloads, with the steps to install it from Settings, and doctor to check", async () => {
  const phone = emulator(TUNNELS)

  const { code, out, err } = await turtle(project(), phone.adb, 'device', 'prepare')

  assert.deepEqual([code, err], [0, ''])
  assert.equal(
    phone.calls.some((call) => call.includes('settings put')),
    false,
  )
  const push = phone.calls.find((call) => call.startsWith(`-s ${SERIAL} push `))
  assert.match(push ?? '', / \S+\/tunnel-ca\.pem \/sdcard\/Download\/tunnel-ca\.pem$/)
  assert.deepEqual(phone.pushed, [readFileSync(tunnel.caFile)])
  // What it pushed from was a file of its own, gone again
  assert.equal(existsSync(push!.split(' ')[3]!), false)
  assert.match(out, new RegExp(`^proxy: ${TUNNELS}, tunnel's already: left as it is$`, 'm'))
  assert.match(
    out,
    /^ca: tunnel's CA is not among the device's user certificates: it is in \/sdcard\/Download\/tunnel-ca\.pem$/m,
  )
  // adb read its certificates: there is nothing to check by eye
  assert.doesNotMatch(out, /SHA-256/)
  assert.match(
    out,
    /Settings > Security > Encryption & credentials > Install a certificate > CA certificate/,
  )
  assert.match(out, /Security & privacy > More security & privacy/)
  assert.match(out.trimEnd().split('\n').at(-1)!, /npx turtle doctor/)
})

test("a device turtle has seen decrypt HTTPS through tunnel's CA gets no CA and no steps: the line says since when, in another project and on another tunnel of this machine's CA as well (ca-management)", async () => {
  // Beside another CA, seen since: a device keeps several
  saw({
    [FINGERPRINT]: '2026-11-30T08:15:00.000Z',
    'AA:BB:CC:DD:EE:FF:00:11': '2026-12-01T09:00:00.000Z',
  })
  // Another tunnel, in a directory of its own: it signs with the machine's CA, as every tunnel does
  const other = await startTunnel({ proxyHost: '127.0.0.1' })
  after(() => other.stop())

  for (const [adminUrl, port] of [
    [tunnel.adminUrl, tunnel.proxyPort],
    [other.adminUrl, other.proxyPort],
  ] as const) {
    const phone = emulator(`10.0.2.2:${port}`, UNREADABLE)

    const text = await turtle(project({ net: pinned(adminUrl) }), phone.adb, 'device', 'prepare')
    const { data } = JSON.parse(
      (await turtle(project({ net: pinned(adminUrl) }), phone.adb, 'device', 'prepare', '--json'))
        .out,
    )

    assert.deepEqual([text.code, text.err], [0, ''])
    assert.deepEqual(phone.pushed, [])
    assert.equal(
      phone.calls.some((call) => call.includes(' push ')),
      false,
    )
    assert.match(
      text.out,
      new RegExp(
        `^ca: tunnel decrypted its HTTPS through this CA, ${FINGERPRINT.slice(0, 11)}…, last on 2026-11-30: nothing to install$`,
        'm',
      ),
    )
    assert.doesNotMatch(text.out, /Install a certificate|npx turtle doctor/)
    // What turtle saw may be older than a wipe: the way to the CA all the same (review I1)
    assert.ok(
      text.out.includes(
        `Wiped, reset, or the certificate removed since? ANDROID_SERIAL=${SERIAL} npx tunnel ` +
          `ca install --android --base ${adminUrl} puts the CA in Download, to install from ` +
          'Settings as a CA certificate',
      ),
      text.out,
    )
    assert.deepEqual(data.ca, {
      trusted: true,
      by: 'seen',
      fingerprint: FINGERPRINT,
      at: '2026-11-30T08:15:00.000Z',
    })
  }
})

test("a device whose user certificates adb reads, tunnel's among them, gets none either (ca-management)", async () => {
  const der = new X509Certificate(readFileSync(tunnel.caFile)).raw
  const phone = emulator(TUNNELS, {
    [`-s ${SERIAL} shell ls ${CERTS}`]: '6dcac88d.0\n',
    [`-s ${SERIAL} exec-out cat ${CERTS}/6dcac88d.0`]: der,
  })

  const { out } = await turtle(project(), phone.adb, 'device', 'prepare')

  assert.deepEqual(phone.pushed, [])
  assert.match(
    out,
    new RegExp(
      `^ca: tunnel's CA, ${FINGERPRINT.slice(0, 11)}…, is among its user certificates: nothing to install$`,
      'm',
    ),
  )
})

test('a device turtle cannot tell of gets the CA, and the steps with why: it has not been seen to decrypt on this machine, or only through other CAs, the last of which it names; and the whole fingerprint, with where the device shows its own, for one that has it already (ca-management)', async () => {
  const unseen = emulator(TUNNELS, UNREADABLE)

  const first = await turtle(project(), unseen.adb, 'device', 'prepare')

  assert.deepEqual(unseen.pushed, [readFileSync(tunnel.caFile)])
  assert.match(
    first.out,
    /^ca: turtle cannot tell whether the device trusts tunnel's CA: adb cannot read its certificates, and tunnel has decrypted no HTTPS of it on this machine yet$/m,
  )
  assert.match(first.out, /^Installed already\? /m)
  assert.ok(first.out.includes(`SHA-256 ${FINGERPRINT}`), first.out)
  assert.match(first.out, /Trusted credentials > User/)
  assert.match(first.out, /nothing to install/)
  assert.match(first.out, /^Else install it on the device: Settings > Security/m)
  assert.match(first.out.trimEnd().split('\n').at(-1)!, /npx turtle doctor/)

  saw({
    'AA:BB:CC:DD:EE:FF:00:11': '2026-11-27T10:00:00.000Z',
    '11:22:33:44:55:66:77:88': '2026-11-20T10:00:00.000Z',
  })
  const changed = emulator(TUNNELS, UNREADABLE)
  const second = await turtle(project(), changed.adb, 'device', 'prepare')
  const { data } = JSON.parse(
    (await turtle(project(), changed.adb, 'device', 'prepare', '--json')).out,
  )

  assert.deepEqual(changed.pushed.length, 2)
  assert.match(
    second.out,
    new RegExp(
      `^ca: turtle saw the device decrypt HTTPS through other CAs, the last AA:BB:CC:DD… on 2026-11-27, and never through tunnel's, ${FINGERPRINT.slice(0, 11)}…$`,
      'm',
    ),
  )
  assert.ok(second.out.includes(`SHA-256 ${FINGERPRINT}`), second.out)
  assert.match(second.out, /Install a certificate > CA certificate/)
  assert.deepEqual(data.ca, {
    trusted: false,
    pushed: '/sdcard/Download/tunnel-ca.pem',
    reason: 'other',
    fingerprint: FINGERPRINT,
    was: { fingerprint: 'AA:BB:CC:DD:EE:FF:00:11', at: '2026-11-27T10:00:00.000Z' },
  })
})

test("a device turtle cannot tell of, whose tunnel has its refusal of tunnel's certificate, gets the CA with the refusal for why, whenever it was, in place of cannot tell; where turtle saw it decrypt through another CA alone, that one is named (ca-refusal-unknown-trust)", async (t) => {
  // A tunnel of the test's own, whose log no other test reads
  const own = await startTunnel({ proxyHost: '127.0.0.1' })
  t.after(() => own.stop())
  await own.decrypt('api.example.test')
  const cwd = project({ net: pinned(own.adminUrl) })
  const proxy = `10.0.2.2:${own.proxyPort}`
  await refuseCertificate(own.proxyPort, 'api.example.test')

  const unseen = emulator(proxy, UNREADABLE)
  const text = await turtle(cwd, unseen.adb, 'device', 'prepare')

  assert.deepEqual([text.code, text.err], [0, ''])
  assert.deepEqual(unseen.pushed, [readFileSync(tunnel.caFile)])
  assert.match(
    text.out,
    new RegExp(
      `^ca: the device refused tunnel's certificate for api\\.example\\.test at \\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d, and tunnel decrypted none of its HTTPS since: the device does not trust tunnel's CA, ${FINGERPRINT.slice(0, 11)}…, or the App's test build trusts no user CA, or pins its server's certificate \\(docs/app-test-build\\.md, section 1\\)\\. The CA is in /sdcard/Download/tunnel-ca\\.pem$`,
      'm',
    ),
  )
  assert.match(text.out, /^Install it on the device: Settings > Security/m)
  assert.match(
    text.out,
    /^Where it went on after that refusal, the next HTTPS tunnel decrypts of it ends this$/m,
  )
  assert.doesNotMatch(text.out, /cannot tell|Installed already/)
  assert.match(text.out.trimEnd().split('\n').at(-1)!, /npx turtle doctor/)
  const json = await turtle(cwd, emulator(proxy, UNREADABLE).adb, 'device', 'prepare', '--json')
  assert.deepEqual(JSON.parse(json.out).data.ca, {
    trusted: false,
    pushed: '/sdcard/Download/tunnel-ca.pem',
    reason: 'refused',
    fingerprint: FINGERPRINT,
    refused: 'api.example.test',
  })

  // Seen through another CA alone: the refusal still says why, and names that one
  saw({ 'AA:BB:CC:DD:EE:FF:00:11': '2026-11-27T10:00:00.000Z' })
  const other = await turtle(cwd, emulator(proxy, UNREADABLE).adb, 'device', 'prepare')
  assert.match(
    other.out,
    /section 1\); turtle saw it decrypt HTTPS through another CA, the last AA:BB:CC:DD… on 2026-11-27\. The CA is in /,
  )
  const again = await turtle(cwd, emulator(proxy, UNREADABLE).adb, 'device', 'prepare', '--json')
  assert.deepEqual(JSON.parse(again.out).data.ca.was, {
    fingerprint: 'AA:BB:CC:DD:EE:FF:00:11',
    at: '2026-11-27T10:00:00.000Z',
  })
})

test("a device net.devices gives a tunnel of its own gets that one's CA: adminUrl's is not asked (stage 2)", async () => {
  const nowhere = 'http://127.0.0.1:9'
  const cwd = project({
    net: { adminUrl: nowhere, devices: { Pixel_8_API_35: tunnel.adminUrl } },
  })
  const phone = emulator(':0')

  const { code, out } = await turtle(cwd, phone.adb, 'device', 'prepare', '--json')

  assert.equal(code, 0, out)
  assert.deepEqual(phone.pushed, [readFileSync(tunnel.caFile)])
})

test("device prepare sets no proxy: it says the one the device has, and that a run and a session set tunnel's as they start and put it back as they end (net-no-app-change)", async () => {
  for (const was of ['null', ':0', '10.0.2.2:8888']) {
    const phone = emulator(was)

    const { code, out } = await turtle(project(), phone.adb, 'device', 'prepare', '--json')

    assert.equal(code, 0, was)
    assert.deepEqual(
      phone.calls.filter((call) => /settings put|reverse tcp:/.test(call)),
      [],
    )
    const { data } = JSON.parse(out)
    assert.deepEqual(data.proxy, { was, now: was, changed: false, via: 'other' })
    assert.deepEqual(data.ca, {
      trusted: false,
      pushed: '/sdcard/Download/tunnel-ca.pem',
      reason: 'missing',
      fingerprint: FINGERPRINT,
    })
  }
  assert.equal(existsSync(proxiesFile()), false)

  const said = async (proxy: string) =>
    (await turtle(project(), emulator(proxy).adb, 'device', 'prepare', '--project', 'phone')).out
  const then = "a run and a session set tunnel's as they start, and put it back as they end"
  assert.match(await said(':0'), new RegExp(`^proxy: none; ${then}$`, 'm'))
  assert.match(
    await said('10.0.2.2:8888'),
    new RegExp(`^proxy: 10\\.0\\.2\\.2:8888; ${then}$`, 'm'),
  )
})

/** main() in process on an iOS device mobilecli lists, the simulator's commands run by `exec` */
async function onIos(device: DeviceInfo, cwd: string, exec: Exec, ...argv: string[]) {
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
  const listing = () => {
    const fake = new FakeDriver()
    fake.devices = [device]
    return fake as unknown as Driver
  }
  const adb: Adb = async () => {
    throw new Error('adb on an iOS device')
  }
  const code = await main(argv, io, { cwd, adb, driver: listing, exec })
  return { code, out, err }
}

const IPHONE: DeviceInfo = {
  id: UDID,
  name: 'iPhone 16',
  platform: 'ios',
  type: 'simulator',
  state: 'online',
}

test("on an iOS simulator, device prepare sets no proxy and says where each launch of turtle's sends the App's requests, its own tunnel, an instance named for its udid; it installs tunnel's CA as a trusted root with simctl keychain, once. device restore takes out the CA it installed and the proxy the App kept, and leaves a person's own CA; a second has nothing to put back (ios-net-simulator)", async () => {
  const sim = simulator()
  const { exec, lines } = fakeExec(sim)
  const cwd = project({ platform: 'ios' })
  const before = await trusted(sim.trust)

  const prepared = await onIos(IPHONE, cwd, exec, 'device', 'prepare')

  assert.deepEqual([prepared.code, prepared.err], [0, ''])
  const listed = (await (await fetch(`${tunnel.adminUrl}/__admin__/instances`)).json()) as {
    instances: { name: string; admin_url: string }[]
  }
  const own = listed.instances.find(({ name }) => name === UDID)!.admin_url
  const { proxy } = await tunnelHealth(own)
  assert.equal(
    prepared.out,
    [
      `phone: ${UDID}`,
      `proxy: none set on the simulator; each launch turtle makes sends the App's requests to ` +
        `127.0.0.1:${proxy.port}, its tunnel's, ${own}`,
      `ca: tunnel's CA, ${FINGERPRINT.slice(0, 11)}…, installed as a trusted root`,
      `Take it out: npx turtle device restore --project phone --device ${UDID}`,
      '',
    ].join('\n'),
  )
  const hex = FINGERPRINT.replaceAll(':', '')
  assert.deepEqual((await trusted(sim.trust)).sort(), [...before, hex].sort())

  const again = await onIos(IPHONE, cwd, exec, 'device', 'prepare')
  assert.match(again.out, /^ca: tunnel's CA, \S+, is among its trusted roots: nothing to install$/m)
  assert.equal(lines.filter((line) => line.includes(' add-root-cert ')).length, 1)

  // The App kept its proxy from a launch of turtle's
  const plist = join(sim.data, 'Library', 'Preferences', `${APP}.plist`)
  writeFileSync(plist, JSON.stringify({ TurtleProxy: `127.0.0.1:${proxy.port}` }))
  execFileSync('plutil', ['-convert', 'binary1', plist])
  // A CA tunnel signed with before, which device prepare installed then: restore takes it out too
  const older = 'CD'.repeat(32)
  await sql(sim.trust, `INSERT INTO tsettings VALUES (X'${older}', X'00', NULL, X'00', X'02');`)
  const changes = JSON.parse(readFileSync(proxiesFile(), 'utf8'))
  changes[UDID].cas.unshift(older.match(/../g)!.join(':'))
  writeFileSync(proxiesFile(), JSON.stringify(changes))
  const restored = await onIos(IPHONE, cwd, exec, 'device', 'restore')
  assert.deepEqual([restored.code, restored.err], [0, ''])
  assert.equal(
    restored.out,
    [
      `phone: ${UDID}`,
      "ca: tunnel's CA, CD:CD:CD:CD…, which device prepare installed: taken out",
      `ca: tunnel's CA, ${FINGERPRINT.slice(0, 11)}…, which device prepare installed: taken out`,
      `proxy: the App kept 127.0.0.1:${proxy.port} from turtle's launches: forgotten`,
      '',
    ].join('\n'),
  )
  assert.deepEqual(await trusted(sim.trust), before)
  assert.doesNotMatch(execFileSync('plutil', ['-p', plist], { encoding: 'utf8' }), /TurtleProxy/)

  const twice = await onIos(IPHONE, cwd, exec, 'device', 'restore')
  assert.equal(twice.out, `phone: ${UDID}\nNothing to put back\n`)
})

test('on an iOS simulator, device restore puts back the global defaults a run or a session left on it, each that holds what turtle set still, and forgets them; one changed since is left and said (doctor-settings-leftover)', async () => {
  const read = (key: string) => `xcrun simctl spawn ${UDID} defaults read -g ${key}`
  const { exec, lines } = fakeExec(simulator(), {
    [read('AppleICUForce24HourTime')]: '1\n',
    // The person turned 12 hours forced on again since
    [read('AppleICUForce12HourTime')]: '1\n',
    [`xcrun simctl spawn ${UDID} defaults delete -g AppleICUForce24HourTime`]: '',
  })
  const cwd = project({ platform: 'ios' })
  mkdirSync(dirname(keptFile(UDID)), { recursive: true })
  writeFileSync(
    keptFile(UDID),
    JSON.stringify({
      by: { pid: spawnSync(process.execPath, ['-e', '']).pid },
      at: new Date().toISOString(),
      settings: { timeFormat: '24h' },
      places: {
        'ios/AppleICUForce24HourTime': { was: null, set: '1' },
        'ios/AppleICUForce12HourTime': { was: '1', set: '0' },
      },
    }),
  )

  const restored = await onIos(IPHONE, cwd, exec, 'device', 'restore')

  assert.deepEqual([restored.code, restored.err], [0, ''])
  assert.equal(
    restored.out,
    [
      `phone: ${UDID}`,
      'settings: AppleICUForce12HourTime 1, not the 0 a run or a session set: left as it is',
      'settings: AppleICUForce24HourTime 1, put back to none, the default',
      '',
    ].join('\n'),
  )
  assert.deepEqual(
    lines.filter((line) => / defaults (write|delete) /.test(line)),
    [`xcrun simctl spawn ${UDID} defaults delete -g AppleICUForce24HourTime`],
  )
  assert.equal(existsSync(keptFile(UDID)), false)
})

/** A project of a real iPhone, and the iPhone as mobilecli lists it */
function realIphone() {
  const cwd = project({ platform: 'ios' })
  const config = join(cwd, 'turtle.config.ts')
  writeFileSync(config, readFileSync(config, 'utf8').replace("'simulator'", "'real'"))
  return { cwd, real: { ...IPHONE, id: PHONE, type: 'real' } as DeviceInfo }
}

test("device prepare on a real iPhone puts mobilecli's agent there, signed with --team and --prefix, the first time alone, and says till when it is signed and what is left to do on the iPhone, its CA too; one that does not start yet says why (ios-real-device)", async () => {
  process.env.XDG_CACHE_HOME = tempDir('turtle-cache-')
  const { cwd, real } = realIphone()
  const signing = ['--team', TEAM, '--prefix', 'com.example.me']

  const first = await onIos(real, cwd, mac().exec, 'device', 'prepare', ...signing)

  assert.equal(first.code, 0, first.err)
  assert.equal(
    first.out,
    [
      `phone: ${PHONE}`,
      `agent: Turtle Runner ${VERSION}, signed for team ${TEAM}, till 2026-12-24, which a prepare before then keeps, as Xcode keeps its profile: once it has passed, npx turtle device prepare --project phone puts a new one there`,
      'On the iPhone, once: Settings > Developer > Enable UI Automation. Keep it on its cable and unlocked while turtle drives it',
      "Tunnel's CA is yours to install on it, once: docs/ca.md",
      // This test's tunnel listens on the loopback alone (tests/wifi-proxy.test.ts has the rest)
      "An App that does not read TurtleProxy goes through tunnel by the iPhone's Wi-Fi proxy, which cannot reach it: tunnel listens on 127.0.0.1 alone, start it with --proxy-host 0.0.0.0",
      'Then check with npx turtle doctor',
      '',
    ].join('\n'),
  )

  const refused = devicectlFailed({
    domain: 'com.apple.dt.CoreDeviceError',
    code: 10002,
    reason: 'its profile has not been explicitly trusted by the user.',
  })
  const { exec } = mac({ answers: { [TRY]: refused } })
  const again = await onIos(real, cwd, exec, 'device', 'prepare')
  assert.equal(again.code, 0, again.err)
  assert.match(
    again.out,
    /^It does not start yet: the iPhone does not trust its developer yet\nOn the iPhone: Settings > General > VPN & Device Management/m,
  )
})

test('device restore on a real iPhone is USAGE, as turtle leaves nothing there to put back, and so are --team and --prefix anywhere but in device prepare there; nothing is touched (ios-net-simulator, ios-real-device)', async () => {
  const { exec, lines } = fakeExec(simulator())
  const { cwd, real } = realIphone()
  const restored = await onIos(real, cwd, exec, 'device', 'restore')
  assert.equal(restored.code, 2)
  assert.match(restored.err, /^USAGE: \S+ of project phone is a real iOS device: device restore /m)
  assert.match(restored.err, /docs\/ca\.md/)

  const team = ['--team', TEAM]
  const simulated = project({ platform: 'ios' })
  for (const { code, err } of [
    await onIos(real, cwd, exec, 'device', 'restore', ...team),
    await onIos(IPHONE, simulated, exec, 'device', 'prepare', ...team),
  ]) {
    assert.equal(code, 2)
    assert.match(err, /^USAGE: --team and --prefix are for device prepare on a real iPhone$/m)
  }
  assert.deepEqual(lines, [])
})

test("every tunnel of the machine signs with its one CA, whatever its config directory, a deleted one too; one started where a project kept a CA of its own, on a machine with none yet, takes that one over (ca-management, tunnel's one-ca-per-machine)", async () => {
  const signs = async (configDir: string, caDir?: string) => {
    const started = await startTunnel({ proxyHost: '127.0.0.1', configDir, caDir })
    try {
      return (await tunnelHealth(started.adminUrl)).ca_fingerprint
    } finally {
      await started.stop()
    }
  }
  const project = caDirectory()
  const another = caDirectory()
  assert.equal(await signs(project), FINGERPRINT)
  assert.equal(await signs(another), FINGERPRINT)
  rmSync(project, { recursive: true })
  mkdirSync(project)
  assert.equal(await signs(project), FINGERPRINT)

  // A project's .tunnel that an older tunnel gave a CA of its own, and a machine with no CA yet
  const older = caDirectory()
  const theirs = await signs(caDirectory(), older)
  const kept = caDirectory()
  for (const file of ['ca.pem', 'ca-key.pem']) copyFileSync(join(older, file), join(kept, file))
  const machine = caDirectory()
  assert.notEqual(theirs, FINGERPRINT)
  assert.equal(await signs(kept, machine), theirs)
  assert.equal(new X509Certificate(readFileSync(join(machine, 'ca.pem'))).fingerprint256, theirs)
})

test("where turtle saw the device decrypt, a refusal of tunnel's certificate since puts the CA in Download again, with the reason; one from before what turtle saw does not; where adb reads the CA among its certificates, nothing goes, and the line says what the refusal may be; a refusal on a tunnel another device online goes through is no device's, and one on a tunnel net.devices gives the device alone is its (ca-management, tunnel's tls-refusals-in-admin-api, review I1-I3)", async (t) => {
  // A tunnel of the test's own, whose log no other test reads
  const own = await startTunnel({ proxyHost: '127.0.0.1' })
  t.after(() => own.stop())
  await own.decrypt('api.example.test')
  const cwd = project({ net: pinned(own.adminUrl) })
  const proxy = `10.0.2.2:${own.proxyPort}`
  saw({ [FINGERPRINT]: '2026-11-30T08:15:00.000Z' })
  await own.check('GET', 'https://api.example.test/feed')
  await refuseCertificate(own.proxyPort, 'api.example.test')

  const seen = emulator(proxy, UNREADABLE)
  const text = await turtle(cwd, seen.adb, 'device', 'prepare')
  assert.deepEqual([text.code, text.err], [0, ''])
  assert.deepEqual(seen.pushed, [readFileSync(tunnel.caFile)])
  assert.match(
    text.out,
    /ca: tunnel decrypted its HTTPS through this CA, last at \d{4}-\d\d-\d\d \d\d:\d\d:\d\d; since, the device refused tunnel's certificate for api\.example\.test at .*: the device does not trust tunnel's CA any more, or the App's test build trusts no user CA/,
  )
  assert.match(text.out, /Not on the device any more\? Install it: /)
  const { data } = JSON.parse(
    (await turtle(cwd, emulator(proxy, UNREADABLE).adb, 'device', 'prepare', '--json')).out,
  )
  assert.deepEqual(data.ca, {
    trusted: false,
    pushed: '/sdcard/Download/tunnel-ca.pem',
    reason: 'refused',
    fingerprint: FINGERPRINT,
    refused: 'api.example.test',
  })

  // Seen decrypting after the refusal, through any tunnel: nothing to install (review I1)
  saw({ [FINGERPRINT]: new Date(Date.now() + 60_000).toISOString() })
  const later = emulator(proxy, UNREADABLE)
  assert.match((await turtle(cwd, later.adb, 'device', 'prepare')).out, /nothing to install/)
  assert.deepEqual(later.pushed, [])
  saw({ [FINGERPRINT]: '2026-11-30T08:15:00.000Z' })

  // adb reads tunnel's CA among the device's certificates: nothing to put there (review I2)
  const certificates = {
    [`-s ${SERIAL} shell ls ${CERTS}`]: '6dcac88d.0\n',
    [`-s ${SERIAL} exec-out cat ${CERTS}/6dcac88d.0`]: new X509Certificate(
      readFileSync(tunnel.caFile),
    ).raw,
  }
  const read = emulator(proxy, certificates)
  const installed = await turtle(cwd, read.adb, 'device', 'prepare')
  assert.deepEqual(read.pushed, [])
  assert.match(
    installed.out,
    /is among its user certificates: nothing to install\nYet the device refused tunnel's certificate for api\.example\.test .*: where that was before the CA went on, the next HTTPS tunnel decrypts of it ends this; else the App's test build trusts no user CA/,
  )
  const json = await turtle(cwd, emulator(proxy, certificates).adb, 'device', 'prepare', '--json')
  assert.deepEqual(JSON.parse(json.out).data.ca, {
    trusted: true,
    by: 'read',
    fingerprint: FINGERPRINT,
    refused: 'api.example.test',
  })

  // Another device online on that one tunnel: the refusal may be its
  const SECOND = { ...PIXEL, id: 'Pixel_8_API_35_2', name: 'Pixel 8 API 35 2' }
  const listing = (): Driver => {
    const fake = new FakeDriver()
    fake.devices = [PIXEL, SECOND]
    return fake as unknown as Driver
  }
  const shared = emulator(proxy, UNREADABLE)
  const sharing = await turtleWith(listing, cwd, shared.adb, 'device', 'prepare')
  assert.deepEqual([sharing.code, shared.pushed], [0, []])
  assert.match(sharing.out, /nothing to install/)

  // The other device on a tunnel of its own, by net.devices: the refusal is the Pixel's
  const apart = project({
    net: pinned(own.adminUrl, { [SECOND.id]: tunnel.adminUrl }),
  })
  const alone = emulator(proxy, UNREADABLE)
  await turtleWith(listing, apart, alone.adb, 'device', 'prepare')
  assert.equal(alone.pushed.length, 1)

  // HTTPS decrypted since: what the refusal said is over
  await own.check('GET', 'https://api.example.test/feed')
  const after = emulator(proxy, UNREADABLE)
  assert.match((await turtle(cwd, after.adb, 'device', 'prepare')).out, /nothing to install/)
  assert.deepEqual(after.pushed, [])
})

test("a phone that refused tunnel's certificate through adb reverse, its proxy 127.0.0.1, is told so: the refusal was made from this machine's loopback, as its requests through tunnel are (ca-management, seen on a Pixel 8; device-proxy-keep-restore)", async (t) => {
  const own = await startTunnel({ proxyHost: '127.0.0.1' })
  t.after(() => own.stop())
  await own.decrypt('api.example.test')
  await refuseCertificate(own.proxyPort, 'api.example.test')

  const PHONE = 'R5CX10ABCDE'
  const cwd = project({ net: { adminUrl: own.adminUrl, devices: { [PHONE]: own.adminUrl } } })
  const config = join(cwd, 'turtle.config.ts')
  writeFileSync(
    config,
    readFileSync(config, 'utf8').replace("deviceType: 'emulator'", "deviceType: 'real'"),
  )
  mkdirSync(join(process.env.XDG_CONFIG_HOME!, 'turtle'), { recursive: true })
  writeFileSync(
    trustFile(),
    JSON.stringify({ [PHONE]: { [FINGERPRINT]: '2026-11-30T08:15:00.000Z' } }),
  )
  const pushed: Buffer[] = []
  const calls: string[] = []
  const answers: Record<string, string | Error> = {
    devices: devices(`${PHONE} device`),
    [`-s ${PHONE} shell settings get global http_proxy`]: `127.0.0.1:${own.proxyPort}\n`,
    [`-s ${PHONE} shell ls ${CERTS}`]: new Error('Permission denied'),
  }
  const adb: Adb = async (args) => {
    calls.push(args.join(' '))
    if (args[2] === 'push') pushed.push(readFileSync(args[3]!))
    const answer = answers[args.join(' ')] ?? ''
    if (answer instanceof Error) throw answer
    return Buffer.from(answer)
  }
  const phone = (): Driver => {
    const fake = new FakeDriver()
    fake.devices = [
      { id: PHONE, name: 'Pixel 8', platform: 'android', type: 'real', state: 'online' },
    ]
    return fake as unknown as Driver
  }

  const { code, out } = await turtleWith(phone, cwd, adb, 'device', 'prepare')

  assert.equal(code, 0)
  assert.equal(
    calls.some((call) => /settings put|reverse tcp:/.test(call)),
    false,
  )
  assert.match(out, /since, the device refused tunnel's certificate for api\.example\.test/)
  assert.equal(pushed.length, 1)
})

test("by default the device goes through its own tunnel, the instance of the project's named for it: prepare asks for it, sets no proxy, and does not make it the project's again. --device names one of the project's devices (per-device-tunnel)", async (t) => {
  const own = await startTunnel({ proxyHost: '127.0.0.1' })
  t.after(() => own.stop())
  const cwd = project({ net: { adminUrl: own.adminUrl } })
  const SECOND = { ...PIXEL, id: 'Pixel_8_API_35_2', name: 'Pixel 8 API 35 2' }
  const OTHER = 'emulator-5556'
  const listing = (): Driver => {
    const fake = new FakeDriver()
    fake.devices = [PIXEL, SECOND]
    return fake as unknown as Driver
  }
  const project_ = `10.0.2.2:${own.proxyPort}`
  const both = {
    devices: devices(`${SERIAL} device`, `${OTHER} device`),
    [`-s ${OTHER} emu avd name`]: avdName(SECOND.id),
    [`-s ${OTHER} shell settings get global http_proxy`]: `${project_}\n`,
    ...UNREADABLE,
  }
  const instance = async (name: string) => {
    const { instances } = (await (await fetch(`${own.adminUrl}/__admin__/instances`)).json()) as {
      instances: { name: string; admin_url: string; proxy: { port: number } }[]
    }
    return instances.find((each) => each.name === name)
  }

  const phone = emulator(project_, both)
  const first = await turtleWith(listing, cwd, phone.adb, 'device', 'prepare', '--json')

  assert.equal(first.code, 0, first.err)
  const pixel = await instance(PIXEL.id)
  assert.ok(pixel, 'the instance prepare asked for')
  const mine = `10.0.2.2:${pixel.proxy.port}`
  assert.notEqual(mine, project_)
  assert.deepEqual(JSON.parse(first.out).data.proxy, {
    was: project_,
    now: project_,
    changed: false,
    via: 'other',
  })
  assert.equal(await instance(SECOND.id), undefined)

  // A rule on the instance, as a session leaves it, and one the project's tunnel has since: prepare
  // makes it the same as the project's again no more than doctor does
  const rule = (key: string) => ({ key, mode: 'json', json_response: {} })
  const post = (url: string, key: string) =>
    fetch(`${url}/__admin__/mocks`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(rule(key)),
    })
  await post(pixel.admin_url, 'GET:api.example.test/kept')
  await post(own.adminUrl, 'GET:api.example.test/later')
  const prepared = emulator(mine, both)
  const again = await turtleWith(listing, cwd, prepared.adb, 'device', 'prepare')

  assert.equal(again.code, 0, again.err)
  assert.match(again.out, new RegExp(`^proxy: ${mine}, tunnel's already: left as it is$`, 'm'))
  assert.equal(
    prepared.calls.some((call) => call.includes('settings put')),
    false,
  )
  const keys = (await (await fetch(`${pixel.admin_url}/__admin__/mocks`)).json()) as {
    mocks: { key: string }[]
  }
  assert.deepEqual(
    keys.mocks.map(({ key }) => key),
    ['GET:api.example.test/kept'],
  )

  const second = emulator(project_, both)
  const named = await turtleWith(
    listing,
    cwd,
    second.adb,
    'device',
    'prepare',
    '--device',
    SECOND.id,
  )

  assert.equal(named.code, 0, named.err)
  const its = await instance(SECOND.id)
  assert.ok(its)
  assert.match(named.out, new RegExp(`: ${OTHER}$`, 'm'))
})

test("a refusal of tunnel's certificate on the project's tunnel, from this machine, an iOS simulator's or curl's, puts no CA on the emulator that goes through its own instance; one on its instance does (per-device-tunnel, ca-management's third review, Important 1)", async (t) => {
  const own = await startTunnel({ proxyHost: '127.0.0.1' })
  t.after(() => own.stop())
  await own.decrypt('api.example.test')
  const response = await fetch(`${own.adminUrl}/__admin__/instances`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: PIXEL.id }),
  })
  const instance = (await response.json()) as { proxy: { port: number } }
  const cwd = project({ net: { adminUrl: own.adminUrl } })
  const proxy = `10.0.2.2:${instance.proxy.port}`
  saw({ [FINGERPRINT]: '2026-11-30T08:15:00.000Z' })

  await refuseCertificate(own.proxyPort, 'api.example.test')
  const elsewhere = emulator(proxy, UNREADABLE)
  const kept = await turtle(cwd, elsewhere.adb, 'device', 'prepare')

  assert.equal(kept.code, 0, kept.err)
  assert.deepEqual(elsewhere.pushed, [])
  assert.match(kept.out, /nothing to install/)

  await refuseCertificate(instance.proxy.port, 'api.example.test')
  const its = emulator(proxy, UNREADABLE)
  const again = await turtle(cwd, its.adb, 'device', 'prepare')

  assert.equal(its.pushed.length, 1)
  assert.match(again.out, /since, the device refused tunnel's certificate for api\.example\.test/)
})

test("a proxy that reaches tunnel already is left: 127.0.0.1 that adb reverse forwards to tunnel's port, and one on the network the device is on; so is a 127.0.0.1 one on tunnel's port that adb forwards no more, which a run and a session forward (device-proxy-keep-restore, net-no-app-change)", async () => {
  const PORT = tunnel.proxyPort
  const LOOP = `127.0.0.1:${PORT}`
  const REVERSE = `-s ${SERIAL} reverse --list`
  const setting = (calls: string[]) =>
    calls.filter((call) => /settings put|reverse tcp:/.test(call))

  const usb = emulator(LOOP, { [REVERSE]: `UsbFfs tcp:${PORT} tcp:${PORT}\n` })
  const forwarded = await turtle(project(), usb.adb, 'device', 'prepare', '--json')
  assert.equal(forwarded.code, 0, forwarded.err)
  assert.deepEqual(setting(usb.calls), [])
  assert.deepEqual(JSON.parse(forwarded.out).data.proxy, {
    was: LOOP,
    now: LOOP,
    changed: false,
    via: 'reverse',
  })
  const said = await turtle(
    project(),
    emulator(LOOP, { [REVERSE]: `UsbFfs tcp:${PORT} tcp:${PORT}\n` }).adb,
    'device',
    'prepare',
  )
  assert.match(
    said.out,
    new RegExp(
      `^proxy: ${LOOP}, through adb reverse to tunnel's, port ${PORT}: left as it is$`,
      'm',
    ),
  )

  const lost = emulator(LOOP)
  const again = await turtle(project(), lost.adb, 'device', 'prepare', '--json')
  assert.equal(again.code, 0, again.err)
  assert.deepEqual(setting(lost.calls), [])
  assert.deepEqual(JSON.parse(again.out).data.proxy, {
    was: LOOP,
    now: LOOP,
    changed: false,
    via: 'reverse-lost',
  })

  const dumped = readFileSync(
    new URL('./fixtures/dumpsys-connectivity.txt', import.meta.url),
    'utf8',
  )
  const wifi = emulator('null', {
    [`-s ${SERIAL} shell dumpsys connectivity`]: dumped
      .replace('Active default network: 106', 'Active default network: 107')
      .replace('[10.0.2.2] 8891', `[10.0.2.2] ${PORT}`),
  })
  const network = await turtle(project(), wifi.adb, 'device', 'prepare')
  assert.equal(network.code, 0, network.err)
  assert.deepEqual(setting(wifi.calls), [])
  assert.match(
    network.out,
    new RegExp(`^proxy: ${TUNNELS}, tunnel's already, on its network: left as it is$`, 'm'),
  )
})

test('what a device prepare of before changed, the proxy and the ports adb reverse forwards, device restore puts back where it is still what prepare set, and forgets; a proxy the person changed since is left and said; with nothing kept, nothing changes (device-proxy-keep-restore)', async () => {
  const PORT = tunnel.proxyPort
  const REVERSE = `-s ${SERIAL} reverse --list`
  const record = () => JSON.parse(readFileSync(proxiesFile(), 'utf8'))
  /** As device prepare kept it, before a run and a session set the proxy */
  const prepared = (change: object) => {
    mkdirSync(dirname(proxiesFile()), { recursive: true })
    writeFileSync(proxiesFile(), JSON.stringify({ [PIXEL.id]: change }))
  }
  const changes = (calls: string[]) =>
    calls.filter((call) => /settings put|reverse (tcp:|--remove)/.test(call))
  const restored = async (proxy: string, more: Record<string, string> = {}) => {
    const phone = emulator(proxy, more)
    const run = await turtle(project(), phone.adb, 'device', 'restore', '--json')
    assert.equal(run.code, 0, run.err)
    return { calls: changes(phone.calls), data: JSON.parse(run.out).data }
  }

  // The proxy: null and :0 both put back as :0, none for the whole device
  for (const was of ['null', ':0']) {
    prepared({ proxy: { was, set: TUNNELS } })
    const back = await restored(TUNNELS)
    assert.deepEqual(back.calls, [`-s ${SERIAL} shell settings put global http_proxy :0`])
    assert.deepEqual(back.data.proxy, { was: TUNNELS, now: ':0', changed: true })
    assert.equal(back.data.restored, true)
    assert.deepEqual(record(), {})
  }

  // Nothing kept: nothing to put back
  const none = await restored(TUNNELS)
  assert.deepEqual([none.calls, none.data.restored], [[], false])
  const said = await turtle(project(), emulator(TUNNELS).adb, 'device', 'restore')
  assert.match(said.out, /Nothing to put back/)

  // Changed since by the person: left, and said
  prepared({ proxy: { was: '10.0.2.2:8888', set: TUNNELS } })
  const theirs = await turtle(project(), emulator('10.0.2.2:9999').adb, 'device', 'restore')
  assert.match(theirs.out, /proxy: 10\.0\.2\.2:9999, not the .* device prepare set: left as it is/)
  assert.deepEqual(record(), {})

  // adb reverse: each port prepare forwarded, put back as it was, nowhere or elsewhere, with the
  // proxy where prepare changed that too; but where the person's proxy goes through it (review 3.2)
  prepared({ reverse: { [PORT]: { was: null, set: PORT } } })
  const forwarded = { [REVERSE]: `UsbFfs tcp:${PORT} tcp:${PORT}\n` }
  const used = emulator(`127.0.0.1:${PORT}`, forwarded)
  const { out } = await turtle(project(), used.adb, 'device', 'restore')
  assert.match(
    out,
    new RegExp(`^adb reverse: port ${PORT} forwarded to ${PORT} still: the device's proxy `, 'm'),
  )
  assert.equal(
    used.calls.some((line) => line.includes('--remove')),
    false,
  )
  assert.deepEqual(record(), {})
  prepared({ reverse: { [PORT]: { was: null, set: PORT } } })
  const removed = await restored('10.0.2.2:8888', forwarded)
  assert.deepEqual(removed.calls, [`-s ${SERIAL} reverse --remove tcp:${PORT}`])
  assert.deepEqual(removed.data.reverse, [{ port: PORT, was: PORT, now: null, changed: true }])

  prepared({
    proxy: { was: '10.0.2.2:8888', set: TUNNELS },
    reverse: { [PORT]: { was: 9999, set: PORT } },
  })
  const both = await restored(TUNNELS, forwarded)
  assert.deepEqual(both.calls, [
    `-s ${SERIAL} shell settings put global http_proxy 10.0.2.2:8888`,
    `-s ${SERIAL} reverse tcp:${PORT} tcp:9999`,
  ])
  assert.deepEqual(record(), {})
})

test('device restore puts back the proxy a run or a session left on the device, and forgets it; one changed since is left and said; one a turtle running now or a session open holds it leaves, and says whose it is (net-no-app-change)', async () => {
  const PORT = tunnel.proxyPort
  const LOOP = `127.0.0.1:${PORT}`
  const leave = (by: object) => {
    mkdirSync(dirname(heldFile(PIXEL.id)), { recursive: true })
    const held = {
      holders: [{ by, at: new Date().toISOString() }],
      places: {
        [`reverse/${PORT}`]: { was: null, set: String(PORT) },
        'global/http_proxy': { was: '192.0.2.1:3128', set: LOOP },
      },
    }
    writeFileSync(heldFile(PIXEL.id), JSON.stringify(held))
  }
  const gone = { pid: spawnSync(process.execPath, ['-e', '']).pid }
  const restore = (phone: FakeProxy, ...more: string[]) =>
    turtle(project(), phone.adb(emulator('').adb), 'device', 'restore', ...more)
  const asSet = () => new FakeProxy({ global: LOOP, reverse: { [PORT]: String(PORT) } })

  leave(gone)
  const left = asSet()
  const back = await restore(left)
  assert.deepEqual(left.state, ['192.0.2.1:3128', {}])
  assert.deepEqual(back.out.split('\n').slice(1, 3), [
    `proxy: ${LOOP}, put back to 192.0.2.1:3128`,
    `adb reverse: port ${PORT}, forwarded no more`,
  ])
  assert.equal(existsSync(heldFile(PIXEL.id)), false)

  leave(gone)
  const itself = new FakeProxy({ global: '192.0.2.1:3128' })
  assert.match((await restore(itself)).out, /^Nothing to put back: the phone has done it itself$/m)
  assert.deepEqual([itself.writes, existsSync(heldFile(PIXEL.id))], [[], false])

  leave({ session: 'abc123', cwd: project() })
  const changed = asSet()
  changed.global = '192.0.2.2:3128'
  const theirs = await restore(changed)
  assert.deepEqual(changed.state, ['192.0.2.2:3128', {}])
  assert.match(
    theirs.out,
    new RegExp(
      `^proxy: 192.0.2.2:3128, not the ${LOOP} a run or a session set: left as it is$`,
      'm',
    ),
  )

  leave({ pid: process.ppid })
  const held = asSet()
  const holder = `the turtle running now as pid ${process.ppid}`
  const json = JSON.parse((await restore(held, '--json')).out).data
  assert.deepEqual([json.restored, json.proxy], [false, { holder, changed: false }])
  assert.match(
    (await restore(held)).out,
    new RegExp(`^proxy: held by ${holder}, which puts it back as it ends: left as it is$`, 'm'),
  )
  assert.deepEqual(held.writes, [])
  assert.equal(existsSync(heldFile(PIXEL.id)), true)
})

test('device restore puts back the settings a run or a session left on the device, each place that holds what turtle set still, the last set first, and forgets them; one changed since is left and said; what a turtle running now or a session open holds it leaves; with neither settings nor a proxy kept, nothing (doctor-settings-leftover)', async () => {
  const GET_AUTO = `-s ${SERIAL} shell settings get global auto_time_zone`
  const GET_ZONE = `-s ${SERIAL} shell getprop persist.sys.timezone`
  const leave = (by: object) => {
    mkdirSync(dirname(keptFile(PIXEL.id)), { recursive: true })
    writeFileSync(
      keptFile(PIXEL.id),
      JSON.stringify({
        by,
        at: new Date().toISOString(),
        settings: { timeZone: 'Asia/Tokyo', timeFormat: '24h' },
        places: {
          'global/auto_time_zone': { was: '1', set: '0' },
          zone: { was: 'Europe/London', set: 'Asia/Tokyo' },
          'system/time_12_24': { was: null, set: '24' },
        },
      }),
    )
  }
  const changes = (calls: string[]) =>
    calls.filter((call) => /settings (put|delete)|set-timezone/.test(call))
  const restore = async (more: Record<string, string>) => {
    const phone = emulator(':0', more)
    const run = await turtle(project(), phone.adb, 'device', 'restore', '--json')
    assert.equal(run.code, 0, run.err)
    const said = await turtle(project(), emulator(':0', more).adb, 'device', 'restore')
    return { calls: changes(phone.calls), data: JSON.parse(run.out).data, said }
  }
  const asSet = {
    [GET_AUTO]: '0\n',
    [GET_ZONE]: 'Asia/Tokyo\n',
    [`-s ${SERIAL} shell settings get system time_12_24`]: '24\n',
  }

  // Left by a run that stopped: each put back, the last set first, and forgotten
  leave({ pid: spawnSync(process.execPath, ['-e', '']).pid })
  const back = await restore(asSet)
  assert.deepEqual(back.calls, [
    `-s ${SERIAL} shell settings delete system time_12_24`,
    `-s ${SERIAL} shell cmd alarm set-timezone Europe/London`,
    `-s ${SERIAL} shell settings put global auto_time_zone 1`,
  ])
  assert.equal(back.data.restored, true)
  assert.deepEqual(back.data.settings, [
    { at: 'system/time_12_24', was: '24', now: null, changed: true },
    { at: 'zone', was: 'Asia/Tokyo', now: 'Europe/London', changed: true },
    { at: 'global/auto_time_zone', was: '0', now: '1', changed: true },
  ])
  assert.equal(existsSync(keptFile(PIXEL.id)), false)
  assert.match(back.said.out, /Nothing to put back/)

  // The zone changed since: left, and said; the rest put back
  leave({ session: 'abc123', cwd: project() })
  const theirs = await restore({ ...asSet, [GET_ZONE]: 'America/Chicago\n' })
  assert.ok(!theirs.calls.some((call) => call.includes('set-timezone')))
  assert.equal(theirs.calls.length, 2)
  assert.equal(existsSync(keptFile(PIXEL.id)), false)

  // Said, as text
  leave({ pid: spawnSync(process.execPath, ['-e', '']).pid })
  const text = await turtle(
    project(),
    emulator(':0', { ...asSet, [GET_ZONE]: 'America/Chicago\n' }).adb,
    'device',
    'restore',
  )
  assert.deepEqual(text.out.split('\n').slice(1, 4), [
    'settings: system/time_12_24 24, put back to none, the default',
    'settings: the time zone America/Chicago, not the Asia/Tokyo a run or a session set: left as it is',
    'settings: global/auto_time_zone 0, put back to 1',
  ])

  // A turtle running now holds them: left, and kept
  leave({ pid: process.ppid })
  const held = await restore(asSet)
  assert.deepEqual(held.calls, [])
  assert.equal(held.data.restored, false)
  assert.deepEqual(held.data.settings, {
    holder: `the turtle running now as pid ${process.ppid}`,
    changed: false,
  })
  assert.match(
    held.said.out,
    new RegExp(
      `^settings: timeZone Asia/Tokyo, timeFormat 24h, set by the turtle running now as pid ${process.ppid}, which puts them back: left as they are$`,
      'm',
    ),
  )
  assert.equal(existsSync(keptFile(PIXEL.id)), true)

  // A zone the device had none of before: left, and said so (review 5)
  writeFileSync(
    keptFile(PIXEL.id),
    JSON.stringify({
      by: { pid: spawnSync(process.execPath, ['-e', '']).pid },
      at: new Date().toISOString(),
      settings: { timeZone: 'Asia/Tokyo' },
      places: { zone: { was: null, set: 'Asia/Tokyo' } },
    }),
  )
  const none = await turtle(project(), emulator(':0', asSet).adb, 'device', 'restore')
  assert.match(
    none.out,
    /^settings: the time zone Asia\/Tokyo: the device had none before, which Android cannot set back: left as it is$/m,
  )
  assert.equal(existsSync(keptFile(PIXEL.id)), false)
})

test('without net in turtle.config.ts there is no tunnel to point the device at: CONFIG_INVALID', async () => {
  const phone = emulator(TUNNELS)

  const { code, err } = await turtle(project({ net: false }), phone.adb, 'device', 'prepare')

  assert.equal(code, 2)
  assert.match(err, /^CONFIG_INVALID: .*net/m)
  assert.deepEqual(phone.calls, [])
})

test('device takes prepare or restore, and nothing else', async () => {
  const phone = emulator(TUNNELS)

  for (const argv of [['device'], ['device', 'reset'], ['device', 'prepare', 'now']]) {
    const { code, err } = await turtle(project(), phone.adb, ...argv)

    assert.equal(code, 2, argv.join(' '))
    assert.match(err, /^USAGE: turtle device takes prepare or restore/m)
  }
  assert.deepEqual(phone.calls, [])
})

test('mobilecli that cannot list the devices is DEVICE_NOT_READY, with what it said', async () => {
  const phone = emulator(TUNNELS)
  const failing = (): Driver =>
    ({
      listDevices: async () => {
        throw new Error('spawn mobilecli ENOENT')
      },
    }) as unknown as Driver

  const { code, err } = await turtleWith(failing, project(), phone.adb, 'device', 'prepare')

  assert.equal(code, 4)
  assert.match(err, /^DEVICE_NOT_READY: mobilecli cannot list the devices: spawn mobilecli ENOENT/m)
  assert.deepEqual(phone.calls, [])
})
