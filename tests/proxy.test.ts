// The proxy a run and a session set on an Android device, and put back (net-no-app-change): what is
// kept of it outside the device, who holds it, and what one that stopped left. The device is a fake
// of its proxy and its adb reverse; no tunnel is asked for anything.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { beforeEach, test } from 'node:test'
import { TurtleError } from '../src/errors.ts'
import type { Health } from '../src/net.ts'
import {
  handProxy,
  heldFile,
  holdProxy,
  proxiesFile,
  proxyHolders,
  proxyLeft,
  putBackLeft,
  releaseProxy,
} from '../src/proxy.ts'
import type { Holder } from '../src/settings.ts'
import { createSession, saveSession, type Session } from '../src/session/state.ts'
import { FakeProxy } from './support/fake-proxy.ts'

// What turtle keeps of a device goes in XDG_CONFIG_HOME: a directory of each test's own
beforeEach(() => {
  process.env.XDG_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'turtle-config-'))
})

const EMULATOR = { id: 'Pixel_8_API_35', serial: 'emulator-5554' }
const PHONE = { id: 'R5CT1234', serial: 'R5CT1234' }
const OWN = 8991
const LAN = '192.168.1.20'
const health = (port = OWN): Health => ({
  version: '3.3.0',
  session: 'default',
  proxy: { port, lan_ips: [LAN] },
  ca_fingerprint: 'AB:CD',
})
/** This process: the run or the session open a test is */
const ME: Holder = { pid: process.pid }
/** Another turtle, running now */
const OTHER: Holder = { pid: process.ppid }
/** One that stopped */
const GONE: Holder = { pid: spawnSync(process.execPath, ['-e', '']).pid }

const REMOVE = `reverse --remove tcp:${OWN}`
const put = (proxy: string) => `shell settings put global http_proxy ${proxy}`

/** A session open in a directory of its own */
function openSession(): { session: Session; cwd: string; holder: Holder } {
  const cwd = mkdtempSync(join(tmpdir(), 'turtle-project-'))
  const session = createSession(cwd, {
    project: 'phone',
    device: { id: PHONE.id, platform: 'android', type: 'real', serial: PHONE.serial },
    app: { bundleId: 'com.example.app', snapshots: join(cwd, '.turtle', 'snapshots') },
    interrupts: null,
    network: null,
    startedAt: new Date().toISOString(),
  })
  return { session, cwd, holder: { session: session.id, cwd } }
}

/** The device's record as `holders` left it */
function leave(id: string, holders: Holder[], places: object): void {
  mkdirSync(dirname(heldFile(id)), { recursive: true })
  const at = new Date().toISOString()
  writeFileSync(
    heldFile(id),
    JSON.stringify({ holders: holders.map((by) => ({ by, at })), places }),
  )
}

const record = (id: string) => JSON.parse(readFileSync(heldFile(id), 'utf8'))

test("an emulator's proxy is set to 10.0.2.2 at its tunnel's port, a phone's to 127.0.0.1, which adb reverse forwards there first; what each held is kept before it changes, and goes back, the last set first, with nothing kept after", async () => {
  const emulator = new FakeProxy({ global: 'null' })
  await holdProxy(emulator.adb(), EMULATOR, health(), ME)
  assert.deepEqual(emulator.state, [`10.0.2.2:${OWN}`, {}])
  assert.deepEqual(record(EMULATOR.id).places, {
    'global/http_proxy': { was: 'null', set: `10.0.2.2:${OWN}` },
  })
  await releaseProxy(emulator.adb(), EMULATOR, ME)
  assert.deepEqual(emulator.writes, [put(`10.0.2.2:${OWN}`), put(':0')])
  assert.equal(existsSync(heldFile(EMULATOR.id)), false)

  const phone = new FakeProxy()
  await holdProxy(phone.adb(), PHONE, health(), ME)
  assert.deepEqual(phone.state, [`127.0.0.1:${OWN}`, { [OWN]: String(OWN) }])
  const done = await releaseProxy(phone.adb(), PHONE, ME)
  assert.deepEqual(phone.writes, [
    `reverse tcp:${OWN} tcp:${OWN}`,
    put(`127.0.0.1:${OWN}`),
    put(':0'),
    REMOVE,
  ])
  assert.deepEqual(done, [
    { at: 'global/http_proxy', was: `127.0.0.1:${OWN}`, now: ':0', changed: true },
    { at: `reverse/${OWN}`, was: String(OWN), now: null, changed: true },
  ])
  assert.equal(existsSync(heldFile(PHONE.id)), false)
})

test("another proxy on the device, for the whole of it or on its network, the tunnel's goes over, and it is as it was after; one on tunnel's port that adb forwards nowhere is forwarded, and no more after", async () => {
  const global = new FakeProxy({ global: '192.0.2.1:3128', reverse: { [OWN]: '9999' } })
  await holdProxy(global.adb(), PHONE, health(), ME)
  assert.deepEqual(global.state, [`127.0.0.1:${OWN}`, { [OWN]: String(OWN) }])
  await releaseProxy(global.adb(), PHONE, ME)
  assert.deepEqual(global.state, ['192.0.2.1:3128', { [OWN]: '9999' }])

  const wifi = new FakeProxy({ global: 'null', network: '192.0.2.1:3128' })
  await holdProxy(wifi.adb(), PHONE, health(), ME)
  assert.deepEqual(wifi.state, [`127.0.0.1:${OWN}`, { [OWN]: String(OWN) }])
  await releaseProxy(wifi.adb(), PHONE, ME)
  assert.deepEqual([...wifi.state, wifi.network], [':0', {}, '192.0.2.1:3128'])

  const lost = new FakeProxy({ global: `127.0.0.1:${OWN}` })
  await holdProxy(lost.adb(), PHONE, health(), ME)
  assert.deepEqual(lost.state, [`127.0.0.1:${OWN}`, { [OWN]: String(OWN) }])
  await releaseProxy(lost.adb(), PHONE, ME)
  assert.deepEqual(lost.state, [`127.0.0.1:${OWN}`, {}])
})

test("a proxy the person set that reaches the device's own tunnel, as an emulator's, at this machine's address or through adb reverse, is left as it is, and nothing is kept", async () => {
  const theirs: [typeof PHONE, FakeProxy][] = [
    [EMULATOR, new FakeProxy({ global: `10.0.2.2:${OWN}` })],
    [PHONE, new FakeProxy({ global: `${LAN}:${OWN}` })],
    [PHONE, new FakeProxy({ network: `${LAN}:${OWN}` })],
    [PHONE, new FakeProxy({ global: 'localhost:7000', reverse: { 7000: String(OWN) } })],
    [PHONE, new FakeProxy({ global: `127.0.0.1:${OWN}`, reverse: { [OWN]: String(OWN) } })],
  ]
  for (const [device, set] of theirs) {
    await holdProxy(set.adb(), device, health(), ME)
    assert.equal(existsSync(heldFile(device.id)), false, set.global)
    assert.deepEqual(await releaseProxy(set.adb(), device, ME), [])
    assert.deepEqual(set.writes, [], set.global)
  }
})

test('a run and a session of one project, or two sessions, hold one proxy: the second sets nothing, the first to end leaves it, and the last puts back what was there before either; a port adb forwards no more, as after the cable was out, the second forwards again', async () => {
  const phone = new FakeProxy({ global: '192.0.2.1:3128' })
  const first = openSession()
  const second = openSession()
  await holdProxy(phone.adb(), PHONE, health(), ME)
  handProxy(PHONE.id, ME, first.holder)
  assert.deepEqual(proxyHolders(PHONE.id), [`session ${first.session.id}, open in ${first.cwd}`])
  const set = phone.writes.length

  await holdProxy(phone.adb(), PHONE, health(), second.holder)
  assert.equal(phone.writes.length, set)
  assert.deepEqual(await releaseProxy(phone.adb(), PHONE, first.holder), [])
  assert.equal(phone.writes.length, set)
  assert.deepEqual(proxyHolders(PHONE.id), [`session ${second.session.id}, open in ${second.cwd}`])

  phone.reverse = {}
  await holdProxy(phone.adb(), PHONE, health(), ME)
  assert.deepEqual(phone.writes.slice(set), [`reverse tcp:${OWN} tcp:${OWN}`])
  await releaseProxy(phone.adb(), PHONE, ME)
  assert.deepEqual(phone.state, [`127.0.0.1:${OWN}`, { [OWN]: String(OWN) }])

  await releaseProxy(phone.adb(), PHONE, second.holder)
  assert.deepEqual(phone.state, ['192.0.2.1:3128', {}])
  assert.equal(existsSync(heldFile(PHONE.id)), false)
})

test("a proxy a turtle of another project holds is DEVICE_NOT_READY, which says whose it is, and changes nothing; one a person put on this project's tunnel meanwhile is used as it is", async () => {
  const phone = new FakeProxy()
  await holdProxy(phone.adb(), PHONE, health(7000), OTHER)
  const before = phone.writes.length
  const kept = record(PHONE.id)

  await assert.rejects(holdProxy(phone.adb(), PHONE, health(), ME), (error) => {
    assert.ok(error instanceof TurtleError, String(error))
    assert.equal(error.code, 'DEVICE_NOT_READY')
    assert.equal(
      error.message,
      `device R5CT1234's proxy is held by the turtle running now as pid ${process.ppid}, which puts ` +
        `it back as it ends: it is 127.0.0.1:7000 now, not this project's tunnel, at port ${OWN}`,
    )
    assert.match(error.hint!, /wait for that run to end or close that session/)
    return true
  })
  assert.equal(phone.writes.length, before)
  assert.deepEqual(record(PHONE.id), kept)

  phone.global = `${LAN}:${OWN}`
  await holdProxy(phone.adb(), PHONE, health(), ME)
  assert.equal(phone.writes.length, before)
  assert.deepEqual(record(PHONE.id), kept)
})

test('what a run or a session that stopped left is put back before the next sets its own: it ends as the person had it, with their proxy and no port forwarded; a session closed since counts as stopped', async () => {
  const left = {
    'reverse/7000': { was: null, set: '7000' },
    'global/http_proxy': { was: '192.0.2.1:3128', set: '127.0.0.1:7000' },
  }
  const closed = openSession()
  saveSession(closed.cwd, { ...closed.session, closedAt: new Date().toISOString() })
  for (const holders of [[GONE], [closed.holder], [], [GONE, closed.holder]]) {
    const phone = new FakeProxy({ global: '127.0.0.1:7000', reverse: { 7000: '7000' } })
    leave(PHONE.id, holders, left)
    assert.equal(proxyLeft(PHONE.id)?.whose, 'a run or a session')

    await holdProxy(phone.adb(), PHONE, health(), ME)
    assert.deepEqual(phone.state, [`127.0.0.1:${OWN}`, { [OWN]: String(OWN) }])
    await releaseProxy(phone.adb(), PHONE, ME)
    assert.deepEqual(phone.state, ['192.0.2.1:3128', {}])
    assert.equal(existsSync(heldFile(PHONE.id)), false)
  }
  // One of two that stopped: the other holds it still
  leave(PHONE.id, [GONE, OTHER], left)
  assert.equal(proxyLeft(PHONE.id), undefined)
})

test('a place a person changed meanwhile is left as it is, and said so; what device restore puts back says who set it, and forgets it', async () => {
  const phone = new FakeProxy()
  await holdProxy(phone.adb(), PHONE, health(), ME)
  phone.global = '192.0.2.1:3128'
  const done = await releaseProxy(phone.adb(), PHONE, ME)
  assert.deepEqual(phone.state, ['192.0.2.1:3128', {}])
  assert.deepEqual(done, [
    { at: 'global/http_proxy', was: '192.0.2.1:3128', now: '192.0.2.1:3128', changed: false },
    { at: `reverse/${OWN}`, was: String(OWN), now: null, changed: true },
  ])
  assert.equal(existsSync(heldFile(PHONE.id)), false)

  leave(PHONE.id, [GONE], { 'global/http_proxy': { was: ':0', set: '127.0.0.1:7000' } })
  assert.deepEqual(await putBackLeft(phone.adb(), PHONE), [
    {
      was: '192.0.2.1:3128',
      now: '192.0.2.1:3128',
      changed: false,
      whose: 'a run or a session',
      set: '127.0.0.1:7000',
    },
  ])
  assert.equal(existsSync(heldFile(PHONE.id)), false)
})

test('the proxy a device prepare of before set for good is put back as a run starts, before its own, and forgotten, the CAs prepare installed kept', async () => {
  const cas = { '1B47BA06': { cas: ['AB:CD'] } }
  const prepared = {
    ...cas,
    [PHONE.id]: {
      proxy: { was: 'null', set: `${LAN}:7000` },
      reverse: { 7001: { was: 9999, set: OWN }, 7002: { was: null, set: OWN } },
    },
  }
  mkdirSync(dirname(proxiesFile()), { recursive: true })
  writeFileSync(proxiesFile(), JSON.stringify(prepared))
  assert.equal(proxyLeft(PHONE.id)?.whose, 'device prepare')
  const phone = new FakeProxy({
    global: `${LAN}:7000`,
    reverse: { 7001: String(OWN), 7002: String(OWN) },
  })

  await holdProxy(phone.adb(), PHONE, health(), ME)
  assert.deepEqual(phone.state, [`127.0.0.1:${OWN}`, { 7001: '9999', [OWN]: String(OWN) }])
  assert.deepEqual(JSON.parse(readFileSync(proxiesFile(), 'utf8')), cas)
  await releaseProxy(phone.adb(), PHONE, ME)
  assert.deepEqual(phone.state, [':0', { 7001: '9999' }])
})

test('a device that goes away before its proxy is put back keeps what is left to put back, held by no one; one that does not take the proxy gets its port back, and the failure is the one said', async () => {
  const phone = new FakeProxy()
  await holdProxy(phone.adb(), PHONE, health(), ME)
  phone.failing = 'settings put'
  await assert.rejects(releaseProxy(phone.adb(), PHONE, ME), /device offline/)
  assert.deepEqual(record(PHONE.id).holders, [])
  assert.equal(proxyLeft(PHONE.id)?.whose, 'a run or a session')
  // The proxy back, and the port not yet: that alone is left
  phone.failing = '--remove'
  await assert.rejects(putBackLeft(phone.adb(), PHONE), /device offline/)
  assert.deepEqual(record(PHONE.id).places, { [`reverse/${OWN}`]: { was: null, set: String(OWN) } })
  phone.failing = undefined
  await putBackLeft(phone.adb(), PHONE)
  assert.deepEqual(phone.state, [':0', {}])
  assert.equal(existsSync(heldFile(PHONE.id)), false)

  const refusing = new FakeProxy()
  refusing.failing = `http_proxy 127.0.0.1:${OWN}`
  await assert.rejects(holdProxy(refusing.adb(), PHONE, health(), ME), /device offline/)
  assert.deepEqual(refusing.state, [':0', {}])
  assert.equal(existsSync(heldFile(PHONE.id)), false)
})

test('a directory turtle cannot write, as in a sandbox, is DEVICE_NOT_READY, and the device unchanged: a proxy with nothing kept of what it was, no one could put back', async (t) => {
  const config = process.env.XDG_CONFIG_HOME!
  chmodSync(config, 0o500)
  t.after(() => chmodSync(config, 0o700))
  const phone = new FakeProxy()
  await assert.rejects(holdProxy(phone.adb(), PHONE, health(), ME), (error) => {
    assert.ok(error instanceof TurtleError, String(error))
    assert.equal(error.code, 'DEVICE_NOT_READY')
    assert.match(error.message, /cannot keep what R5CT1234's proxy was/)
    return true
  })
  assert.deepEqual(phone.writes, [])
})
