// turtle device prepare through main(), in process: a project directory of the test's own, a phone
// faked at adb's command line and in mobilecli's listing, and a real tunnel started in this process,
// whose proxy port and CA the device is pointed at.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Writable } from 'node:stream'
import { after, test } from 'node:test'
import type { DeviceInfo } from '@mobilewright/protocol'
import { setLogSink, startTunnel } from 'tunnel-use'
import { main } from '../src/cli.ts'
import { proxyFor } from '../src/device.ts'
import type { Adb } from '../src/engine/android.ts'
import type { Driver } from '../src/engine/mobilewright.ts'
import type { Health } from '../src/net.ts'
import { avdName, devices } from './support/fake-adb.ts'
import { FakeDriver } from './support/fake-driver.ts'

setLogSink(() => {})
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
const GET_PROXY = `-s ${SERIAL} shell settings get global http_proxy`

/** A project directory: turtle.config.ts as defineConfig returns it, with one project on a Pixel 8
 *  emulator, or on an iPhone simulator, and this test's tunnel as its net, or none */
function project({
  platform = 'android',
  net = true as boolean | object,
}: { platform?: string; net?: boolean | object } = {}): string {
  const cwd = mkdtempSync(join(tmpdir(), 'turtle-device-'))
  const turtle = {
    cases: join(cwd, 'cases'),
    runs: join(cwd, 'runs'),
    snapshots: join(cwd, '.turtle', 'snapshots'),
    net: net === true ? { adminUrl: tunnel.adminUrl } : net,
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
 *  read as the push finds it */
function emulator(proxy: string) {
  const calls: string[] = []
  const pushed: Buffer[] = []
  const answers: Record<string, string> = {
    devices: devices(`${SERIAL} device`),
    [`-s ${SERIAL} emu avd name`]: avdName('Pixel_8_API_35'),
    [GET_PROXY]: `${proxy}\n`,
  }
  const adb: Adb = async (args) => {
    calls.push(args.join(' '))
    if (args[2] === 'push') pushed.push(readFileSync(args[3]!))
    return Buffer.from(answers[args.join(' ')] ?? '')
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
    /Settings > Security > Encryption & credentials > Install a certificate > CA certificate/,
  )
  assert.match(out, /Security & privacy > More security & privacy/)
  assert.match(out.trimEnd().split('\n').at(-1)!, /npx turtle doctor/)
})

test("a device net.devices gives a tunnel of its own is pointed at that one, and gets that one's CA: adminUrl's is not asked (stage 2)", async () => {
  const nowhere = 'http://127.0.0.1:9'
  const cwd = project({
    net: { adminUrl: nowhere, devices: { Pixel_8_API_35: tunnel.adminUrl } },
  })
  const phone = emulator(':0')

  const { code, out } = await turtle(cwd, phone.adb, 'device', 'prepare', '--json')

  assert.equal(code, 0, out)
  assert.ok(phone.calls.includes(`-s ${SERIAL} shell settings put global http_proxy ${TUNNELS}`))
  assert.deepEqual(phone.pushed, [readFileSync(tunnel.caFile)])
})

test("a proxy that is not tunnel's is set to tunnel's, the emulator's way to this machine, and the output says what it was", async () => {
  for (const was of ['null', ':0', '10.0.2.2:8888']) {
    const phone = emulator(was)

    const { code, out } = await turtle(project(), phone.adb, 'device', 'prepare', '--json')

    assert.equal(code, 0, was)
    assert.ok(
      phone.calls.includes(`-s ${SERIAL} shell settings put global http_proxy ${TUNNELS}`),
      phone.calls.join('\n'),
    )
    const { data } = JSON.parse(out)
    assert.deepEqual(data.proxy, { was, now: TUNNELS, changed: true })
    assert.deepEqual(data.ca, { pushed: '/sdcard/Download/tunnel-ca.pem' })
  }

  const phone = emulator(':0')
  const { out } = await turtle(project(), phone.adb, 'device', 'prepare', '--project', 'phone')
  assert.match(out, new RegExp(`^proxy: was :0; set to ${TUNNELS}, tunnel's$`, 'm'))
})

test("the proxy: an emulator's reaches this machine at 10.0.2.2, a phone's at its address on the network, and with none there is no proxy to set", () => {
  const health = (lan_ips: string[]) => ({ proxy: { port: 8891, lan_ips } }) as unknown as Health

  assert.equal(proxyFor('emulator-5554', health(['192.168.1.20'])), '10.0.2.2:8891')
  assert.equal(proxyFor('R5CT1234', health(['192.168.1.20'])), '192.168.1.20:8891')
  assert.throws(
    () => proxyFor('R5CT1234', health([])),
    (error: Error & { code?: string }) => error.code === 'DEVICE_NOT_READY',
  )
})

test('an iOS project is USAGE: device prepare is Android only in this version, and touches nothing', async () => {
  const phone = emulator(TUNNELS)

  const { code, err } = await turtle(project({ platform: 'ios' }), phone.adb, 'device', 'prepare')

  assert.equal(code, 2)
  assert.match(err, /^USAGE: .*Android/m)
  assert.deepEqual(phone.calls, [])
})

test('without net in turtle.config.ts there is no tunnel to point the device at: CONFIG_INVALID', async () => {
  const phone = emulator(TUNNELS)

  const { code, err } = await turtle(project({ net: false }), phone.adb, 'device', 'prepare')

  assert.equal(code, 2)
  assert.match(err, /^CONFIG_INVALID: .*net/m)
  assert.deepEqual(phone.calls, [])
})

test('device takes prepare, and nothing else', async () => {
  const phone = emulator(TUNNELS)

  for (const argv of [['device'], ['device', 'reset'], ['device', 'prepare', 'now']]) {
    const { code, err } = await turtle(project(), phone.adb, ...argv)

    assert.equal(code, 2, argv.join(' '))
    assert.match(err, /^USAGE: turtle device takes prepare/m)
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
