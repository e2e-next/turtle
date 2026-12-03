// ca-trust against a real tunnel, started in this process: what turtle keeps of a device once
// tunnel decrypted its HTTPS, in a directory of the test's own for XDG_CONFIG_HOME. The requests
// are tunnel's check, which trusts its CA as a device that installed it does, for hosts under
// .test, which never resolve.
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { setLogSink, startTunnel } from 'tunnel-use'
import {
  recordCase,
  recordSeen,
  recordSession,
  refusalOf,
  seenOf,
  trustFile,
} from '../src/ca-trust.ts'
import { createSession, saveSession } from '../src/session/state.ts'
import { lastSeq, tunnelHealth } from '../src/net.ts'
import { refuseCertificate } from './support/refuse-certificate.ts'
import { ownTunnelCa } from './support/tunnel-ca.ts'

setLogSink(() => {})
ownTunnelCa()
const tunnel = await startTunnel({ proxyHost: '127.0.0.1' })
after(() => tunnel.stop())
await tunnel.decrypt('api.example.test')
const { ca_fingerprint: FINGERPRINT } = await tunnelHealth(tunnel.adminUrl)
const PIXEL = 'Pixel_8_API_35'

beforeEach(() => {
  process.env.XDG_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'turtle-config-'))
})

test('the file is one a machine: turtle/devices.json under XDG_CONFIG_HOME, ~/.config without it', () => {
  assert.equal(trustFile(), join(process.env.XDG_CONFIG_HOME!, 'turtle', 'devices.json'))
  delete process.env.XDG_CONFIG_HOME
  assert.match(trustFile(), /\/\.config\/turtle\/devices\.json$/)
})

test("an HTTPS request tunnel decrypted since the case began is kept: the device by its id, with the fingerprint of tunnel's CA and the time", async () => {
  const since = await lastSeq(tunnel.adminUrl)
  assert.deepEqual(seenOf(PIXEL), [])
  await tunnel.check('GET', 'https://api.example.test/feed')

  await recordSeen(tunnel.adminUrl, since, PIXEL)

  const [seen, ...more] = seenOf(PIXEL)
  assert.equal(seen?.fingerprint, FINGERPRINT)
  assert.ok(Date.now() - Date.parse(seen!.at) < 60_000)
  assert.deepEqual(more, [])
  assert.deepEqual(seenOf('Pixel_7_API_34'), [])
  // Another device is added to the file, which keeps the first
  await recordSeen(tunnel.adminUrl, since, '0123456789ABCDEF')
  assert.equal(seenOf('0123456789ABCDEF')[0]?.fingerprint, FINGERPRINT)
  assert.equal(seenOf(PIXEL)[0]?.fingerprint, FINGERPRINT)
})

test('nothing is kept without one: no request, a plain HTTP request, one before the case began, or a host tunnel does not decrypt', async () => {
  await tunnel.check('GET', 'https://api.example.test/feed')
  const since = await lastSeq(tunnel.adminUrl)
  await recordSeen(tunnel.adminUrl, since, PIXEL)
  assert.deepEqual(seenOf(PIXEL), [])

  await tunnel.check('GET', 'http://api.example.test/feed')
  // Tunnelled through byte for byte, to a host that does not resolve
  await tunnel.check('GET', 'https://other.example.test/feed').catch(() => {})
  await recordSeen(tunnel.adminUrl, since, PIXEL)
  assert.deepEqual(seenOf(PIXEL), [])
  assert.equal(existsSync(trustFile()), false)
})

test('the same CA seen again, the same day too, moves its time on: a refusal is told only after the last time turtle saw it decrypt; another CA is kept beside it, as a device keeps several, the one seen last first (ca-management review I3, third review)', async () => {
  const since = await lastSeq(tunnel.adminUrl)
  await tunnel.check('GET', 'https://api.example.test/feed')
  const yesterday = new Date(Date.now() - 86_400_000).toISOString()
  const write = (cas: object) => writeFileSync(trustFile(), JSON.stringify({ [PIXEL]: cas }))
  const earlier = new Date(Date.now() - 60_000).toISOString()
  mkdirSync(dirname(trustFile()), { recursive: true })
  write({ [FINGERPRINT]: earlier })
  await recordSeen(tunnel.adminUrl, since, PIXEL)
  assert.ok(seenOf(PIXEL)[0]!.at > earlier)

  write({ [FINGERPRINT]: yesterday })
  await recordSeen(tunnel.adminUrl, since, PIXEL)
  assert.notEqual(seenOf(PIXEL)[0]?.at, yesterday)

  write({ 'AA:BB:CC:DD': yesterday, '11:22:33:44': '2026-11-01T00:00:00.000Z' })
  await recordSeen(tunnel.adminUrl, since, PIXEL)
  assert.deepEqual(
    seenOf(PIXEL).map(({ fingerprint }) => fingerprint),
    [FINGERPRINT, 'AA:BB:CC:DD', '11:22:33:44'],
  )
})

test('what in the file turtle did not write reads as nothing seen, and is written over', async () => {
  const since = await lastSeq(tunnel.adminUrl)
  await tunnel.check('GET', 'https://api.example.test/feed')
  await recordSeen(tunnel.adminUrl, since, PIXEL)
  for (const content of [
    'not JSON',
    '[]',
    'null',
    JSON.stringify({ [PIXEL]: 'AA:BB' }),
    JSON.stringify({ [PIXEL]: { fingerprint: FINGERPRINT, at: '2026-11-30T08:15:00.000Z' } }),
    JSON.stringify({ [PIXEL]: { [FINGERPRINT]: 'yesterday' } }),
  ]) {
    writeFileSync(trustFile(), content)
    assert.deepEqual(seenOf(PIXEL), [], content)
  }
  // What turtle wrote beside it still reads
  writeFileSync(
    trustFile(),
    JSON.stringify({ [PIXEL]: { 'AA:BB': 'yesterday', 'CC:DD': '2026-11-30T08:15:00.000Z' } }),
  )
  assert.deepEqual(seenOf(PIXEL), [{ fingerprint: 'CC:DD', at: '2026-11-30T08:15:00.000Z' }])

  await recordSeen(tunnel.adminUrl, since, PIXEL)
  assert.deepEqual(
    seenOf(PIXEL).map(({ fingerprint }) => fingerprint),
    [FINGERPRINT, 'CC:DD'],
  )
})

test('a directory turtle may not write, a sandbox say, and a tunnel that does not answer, fail nothing: nothing is kept', async (t) => {
  // root writes where the mode says no one may, as in a CI container
  if (process.getuid?.() === 0) return t.skip('run as root')
  const since = await lastSeq(tunnel.adminUrl)
  await tunnel.check('GET', 'https://api.example.test/feed')
  chmodSync(process.env.XDG_CONFIG_HOME!, 0o500)

  await recordSeen(tunnel.adminUrl, since, PIXEL)
  assert.deepEqual(seenOf(PIXEL), [])

  chmodSync(process.env.XDG_CONFIG_HOME!, 0o700)
  await recordSeen('http://127.0.0.1:9', since, PIXEL)
  assert.deepEqual(seenOf(PIXEL), [])
})

/** A tunnel's request log with an HTTPS request decrypted in it, and the seq it came after */
async function decrypted(): Promise<{ adminUrl: string; since: number }> {
  const since = await lastSeq(tunnel.adminUrl)
  await tunnel.check('GET', 'https://api.example.test/feed')
  return { adminUrl: tunnel.adminUrl, since }
}

test("as a case ends, the device is kept where the run's other devices go through other tunnels; where another goes through the same, its requests may be the ones decrypted, and nothing is kept (ca-management review I2, I4)", async () => {
  const OTHER = 'Pixel_8_API_35_B'
  const shared = { adminUrl: tunnel.adminUrl }
  const own = { adminUrl: tunnel.adminUrl, devices: { [OTHER]: 'http://127.0.0.1:8102' } }
  const run = (...devices: string[]) => JSON.stringify(devices)

  // Alone in the run, or the other on a tunnel of its own
  await recordCase(shared, await decrypted(), PIXEL, run(PIXEL))
  assert.equal(seenOf(PIXEL)[0]?.fingerprint, FINGERPRINT)
  process.env.XDG_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'turtle-config-'))
  await recordCase(own, await decrypted(), PIXEL, run(PIXEL, OTHER))
  assert.equal(seenOf(PIXEL)[0]?.fingerprint, FINGERPRINT)

  // Both on adminUrl's tunnel; and both given the same one by net.devices
  process.env.XDG_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'turtle-config-'))
  await recordCase(shared, await decrypted(), PIXEL, run(PIXEL, OTHER))
  const same = { [PIXEL]: tunnel.adminUrl, [OTHER]: tunnel.adminUrl }
  await recordCase(
    { adminUrl: 'http://127.0.0.1:8100', devices: same },
    await decrypted(),
    PIXEL,
    run(PIXEL, OTHER),
  )
  assert.deepEqual(seenOf(PIXEL), [])

  // Not run by turtle run, Playwright alone say: which devices share the tunnel, turtle cannot
  // tell; nor from what is not a list of ids
  for (const devices of [undefined, 'not JSON', '{}']) {
    await recordCase(shared, await decrypted(), PIXEL, devices)
    assert.deepEqual(seenOf(PIXEL), [], devices)
  }
})

test("as a case ends on the device's own tunnel, its instance of the project's, which net does not name, the device is kept though the run's other devices go through instances of the same project's tunnel: each has its own (per-device-tunnel)", async (t) => {
  const OTHER = 'Pixel_8_API_35_B'
  // A tunnel of an address of its own, as the device's instance is to a case
  const own = await startTunnel({ proxyHost: '127.0.0.1' })
  t.after(() => own.stop())
  await own.decrypt('api.example.test')
  const since = await lastSeq(own.adminUrl)
  await own.check('GET', 'https://api.example.test/feed')

  await recordCase(
    { adminUrl: tunnel.adminUrl },
    { adminUrl: own.adminUrl, since },
    PIXEL,
    JSON.stringify([PIXEL, OTHER]),
  )

  assert.equal(seenOf(PIXEL)[0]?.fingerprint, FINGERPRINT)
})

test('as a session closes, the device is kept unless another session of the directory had another device on the same tunnel while it was open (ca-management review I2)', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'turtle-sessions-'))
  const on = (device: string, adminUrl: string, startedAt: string, closedAt: string | null) => {
    const session = createSession(cwd, {
      project: 'android-emu',
      device: { id: device, platform: 'android', type: 'emulator', serial: 'emulator-5554' },
      app: { bundleId: 'com.example.app', snapshots: join(cwd, '.turtle', 'snapshots') },
      interrupts: null,
      network: { adminUrl, scenario: null, touched: {}, since: 0, opened: 0 },
      startedAt,
    })
    saveSession(cwd, { ...session, closedAt })
    return session
  }
  const { since } = await decrypted()
  const closing = on(PIXEL, tunnel.adminUrl, '2026-12-02T10:00:00.000Z', null)
  closing.network!.opened = since

  // Another device's session before this one, on another tunnel, or this device's own
  on('Pixel_8_API_35_B', tunnel.adminUrl, '2026-12-02T08:00:00.000Z', '2026-12-02T09:00:00.000Z')
  on('Pixel_8_API_35_B', 'http://127.0.0.1:8102', '2026-12-02T10:05:00.000Z', null)
  on(PIXEL, tunnel.adminUrl, '2026-12-02T09:30:00.000Z', '2026-12-02T10:10:00.000Z')
  await recordSession(cwd, closing)
  assert.equal(seenOf(PIXEL)[0]?.fingerprint, FINGERPRINT)

  // Another device on the same tunnel, open as this one closes, or closed while it was open
  for (const closedAt of [null, '2026-12-02T10:20:00.000Z']) {
    process.env.XDG_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'turtle-config-'))
    const other = on('Pixel_8_API_35_B', tunnel.adminUrl, '2026-12-02T09:50:00.000Z', closedAt)
    await recordSession(cwd, closing)
    assert.deepEqual(seenOf(PIXEL), [], String(closedAt))
    saveSession(cwd, { ...other, network: null })
  }

  // No tunnel as it opened, or a session.json from before turtle kept where it read from
  process.env.XDG_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'turtle-config-'))
  await recordSession(cwd, { ...closing, network: null })
  assert.deepEqual(seenOf(PIXEL), [])
  const { opened: _, ...older } = closing.network!
  await recordSession(cwd, { ...closing, network: { ...older, since } })
  assert.equal(seenOf(PIXEL)[0]?.fingerprint, FINGERPRINT)
})

test("the device's refusal is one from the clients its requests come from: an emulator's, and a device's through adb reverse, from this machine's loopback; a phone's on the network, from its address; and after what turtle last saw it decrypt (review I1, I3)", async (t) => {
  const own = await startTunnel({ proxyHost: '127.0.0.1' })
  t.after(() => own.stop())
  await own.decrypt('api.example.test')
  await refuseCertificate(own.proxyPort, 'api.example.test')

  const emulator = await refusalOf(own.adminUrl, 'emulator-5554', '10.0.2.2:8890')
  assert.deepEqual([emulator?.kind, emulator?.host], ['tls_failed', 'api.example.test'])
  assert.ok(await refusalOf(own.adminUrl, 'R5CX10ABCDE', '127.0.0.1:8890'))
  assert.equal(await refusalOf(own.adminUrl, 'R5CX10ABCDE', '192.168.1.20:8890'), undefined)
  // By the proxy in effect: an emulator's through this machine's address comes from that
  // address, not loopback; a phone's 127.0.0.1 on its network is loopback (device-proxy-keep-restore)
  assert.equal(await refusalOf(own.adminUrl, 'emulator-5554', '192.168.1.20:8890'), undefined)
  assert.ok(await refusalOf(own.adminUrl, 'R5CX10ABCDE', 'localhost:8890'))
  assert.ok(await refusalOf(own.adminUrl, 'emulator-5554', ''))
  assert.equal(
    await refusalOf(
      own.adminUrl,
      'emulator-5554',
      '10.0.2.2:8890',
      new Date(Date.now() + 60_000).toISOString(),
    ),
    undefined,
  )
  assert.ok(
    await refusalOf(own.adminUrl, 'emulator-5554', '10.0.2.2:8890', '2026-11-30T08:15:00.000Z'),
  )
  // An unreachable tunnel says no refusal
  assert.equal(await refusalOf('http://127.0.0.1:9', 'emulator-5554', '10.0.2.2:8890'), undefined)
})

test("a handshake the client ended with an alert that is not of the certificate, protocol_version say, is no refusal of tunnel's certificate (third review)", async (t) => {
  const own = await startTunnel({ proxyHost: '127.0.0.1' })
  t.after(() => own.stop())
  await own.decrypt('api.example.test')
  await refuseCertificate(own.proxyPort, 'api.example.test', 70)

  assert.equal(await refusalOf(own.adminUrl, 'emulator-5554', '10.0.2.2:8890'), undefined)
})
