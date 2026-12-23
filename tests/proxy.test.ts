// The proxy a run and a session set on an Android device, and put back (net-no-app-change): what is
// kept of it outside the device, who holds it, and what one that stopped left. The device is a fake
// of its proxy and its adb reverse; no tunnel is asked for anything.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { beforeEach, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Adb } from '../src/engine/android.ts'
import { TurtleError } from '../src/errors.ts'
import type { Health } from '../src/net.ts'
import {
  handProxy,
  heldFile,
  holdProxy,
  phoneWatch,
  proxiesFile,
  proxyHolders,
  proxyLeft,
  proxyLeftOn,
  putBackLeft,
  releaseProxy,
  renewProxy,
} from '../src/proxy.ts'
import type { Holder } from '../src/settings.ts'
import { createSession, saveSession, type Session } from '../src/session/state.ts'
import { FakeProxy } from './support/fake-proxy.ts'
import { tempDir } from './support/temp.ts'

// What turtle keeps of a device goes in XDG_CONFIG_HOME: a directory of each test's own
beforeEach(() => {
  process.env.XDG_CONFIG_HOME = tempDir('turtle-config-')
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
  const cwd = tempDir('turtle-project-')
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
  await handProxy(PHONE.id, ME, first.holder)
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
        `it back as it ends: it is 127.0.0.1:7000 now, another project's tunnel or this one's ` +
        `before it was started again, and the device's own is at port ${OWN} now`,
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
  const cas = { '1A2B3C4D': { cas: ['AB:CD'] } }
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

test("a port a device prepare of before forwarded for a person's own proxy stays forwarded while their proxy goes through it, for the whole device or on its network: prepare's record is forgotten, and the device keeps its network (review 3.2)", async () => {
  const ours = { [OWN]: String(OWN) }
  for (const theirs of [{ global: `127.0.0.1:${OWN}` }, { network: `localhost:${OWN}` }]) {
    const phone = new FakeProxy({ ...theirs, reverse: ours })
    const before = phone.state
    mkdirSync(dirname(proxiesFile()), { recursive: true })
    const change = { reverse: { [OWN]: { was: null, set: OWN } } }
    writeFileSync(proxiesFile(), JSON.stringify({ [PHONE.id]: change }))
    assert.deepEqual(proxyLeft(PHONE.id), {
      whose: 'device prepare',
      set: `adb reverse of port ${OWN}`,
    })

    await holdProxy(phone.adb(), PHONE, health(), ME)
    assert.equal(proxyLeft(PHONE.id), undefined)
    await releaseProxy(phone.adb(), PHONE, ME)

    assert.deepEqual([phone.state, phone.writes], [before, []])
  }
})

test("a device prepare of before run while a session holds the proxy kept the session's as what was there: once the session is done it is what the session kept, which goes back (review 3.3)", async () => {
  const phone = new FakeProxy({ global: '192.0.2.1:3128' })
  await holdProxy(phone.adb(), PHONE, health(), ME)
  // Another project's: it sets its own tunnel's, and keeps what it found
  const theirs = `${LAN}:7000`
  const another = { another: { proxy: { was: ':0', set: '192.168.1.21:1' } } }
  const change = { proxy: { was: phone.global, set: theirs } }
  writeFileSync(proxiesFile(), JSON.stringify({ ...another, [PHONE.id]: change }))
  phone.global = theirs

  await releaseProxy(phone.adb(), PHONE, ME)
  assert.deepEqual(phone.state, [theirs, {}])
  assert.deepEqual(JSON.parse(readFileSync(proxiesFile(), 'utf8')), {
    ...another,
    [PHONE.id]: { proxy: { was: '192.0.2.1:3128', set: theirs } },
  })

  await holdProxy(phone.adb(), PHONE, health(), ME)
  await releaseProxy(phone.adb(), PHONE, ME)
  assert.deepEqual(phone.state, ['192.0.2.1:3128', {}])
  assert.deepEqual(JSON.parse(readFileSync(proxiesFile(), 'utf8')), another)
})

test("what another device's turtle keeps in proxies.json while this one's is put back stays there", async () => {
  const prepared = { [PHONE.id]: { proxy: { was: ':0', set: `${LAN}:7000` } } }
  mkdirSync(dirname(proxiesFile()), { recursive: true })
  writeFileSync(proxiesFile(), JSON.stringify(prepared))
  const another = { another: { proxy: { was: ':0', set: `${LAN}:7001` } } }
  const phone = new FakeProxy({ global: `${LAN}:7000` })
  const adb: Adb = async (args) => {
    if (args.includes('put')) {
      writeFileSync(proxiesFile(), JSON.stringify({ ...prepared, ...another }))
    }
    return phone.adb()(args)
  }

  await putBackLeft(adb, PHONE)

  assert.deepEqual(JSON.parse(readFileSync(proxiesFile(), 'utf8')), another)
})

test('one that starts as another ends waits till the proxy is back, and then sets its own; two that start at once share it (review 4)', async () => {
  const phone = new FakeProxy()
  await holdProxy(phone.adb(), PHONE, health(), OTHER)
  // The end of the one, held up once it has read the proxy; the start of the other meanwhile
  let reading!: () => void
  const read = new Promise<void>((resolve) => (reading = resolve))
  let go!: () => void
  const gate = new Promise<void>((resolve) => (go = resolve))
  const slow: Adb = async (args) => {
    const answer = await phone.adb()(args)
    if (args.includes('get')) {
      reading()
      await gate
    }
    return answer
  }
  const ending = releaseProxy(slow, PHONE, OTHER)
  await read
  const starting = holdProxy(phone.adb(), PHONE, health(), ME)
  setTimeout(go, 200)
  await Promise.all([ending, starting])
  assert.deepEqual(phone.state, [`127.0.0.1:${OWN}`, { [OWN]: String(OWN) }])
  assert.deepEqual(
    record(PHONE.id).holders.map(({ by }: { by: Holder }) => by),
    [ME],
  )
  await releaseProxy(phone.adb(), PHONE, ME)
  assert.deepEqual(phone.state, [':0', {}])

  await Promise.all([ME, OTHER].map((by) => holdProxy(phone.adb(), PHONE, health(), by)))
  await releaseProxy(phone.adb(), PHONE, ME)
  assert.deepEqual(phone.state, [`127.0.0.1:${OWN}`, { [OWN]: String(OWN) }])
  await releaseProxy(phone.adb(), PHONE, OTHER)
  assert.deepEqual(phone.state, [':0', {}])
  assert.deepEqual(readdirSync(dirname(heldFile(PHONE.id))), [])
})

test('a turtle that was killed while it set the proxy keeps no other waiting', async () => {
  const phone = new FakeProxy()
  mkdirSync(dirname(heldFile(PHONE.id)), { recursive: true })
  const gone = (GONE as { pid: number }).pid
  symlinkSync(`${gone} ${new Date().toISOString()}`, `${heldFile(PHONE.id)}.lock`)

  await holdProxy(phone.adb(), PHONE, health(), ME)
  await releaseProxy(phone.adb(), PHONE, ME)

  assert.deepEqual(phone.state, [':0', {}])
  assert.deepEqual(readdirSync(dirname(heldFile(PHONE.id))), [])
})

test('a port adb cannot list as the proxy is put back is kept as left, not taken for one a person changed (review 4)', async () => {
  const phone = new FakeProxy()
  await holdProxy(phone.adb(), PHONE, health(), ME)
  phone.failing = 'reverse --list'
  await assert.rejects(releaseProxy(phone.adb(), PHONE, ME), /device offline/)
  assert.deepEqual(record(PHONE.id).places, { [`reverse/${OWN}`]: { was: null, set: String(OWN) } })
  phone.failing = undefined
  await putBackLeft(phone.adb(), PHONE)
  assert.deepEqual(phone.state, [':0', {}])
})

/** What runs phoneWatch() as a phone does: its shell, with settings, setsid and the sockets of
 *  /proc/net/tcp in files, and a sleep that is over at once. `adbd` says whether it listens */
async function watching(was: string, script = (port: number) => phoneWatch(port, was)) {
  const dir = tempDir('turtle-phone-')
  const [proxy, tcp] = [join(dir, 'proxy'), join(dir, 'tcp')]
  const tool = (name: string, body: string) =>
    writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 })
  tool('setsid', 'echo $$ > "$DIR/pid"; exec "$@"')
  tool('sleep', 'echo >> "$DIR/looks"; exec /bin/sleep 0.02')
  tool(
    'settings',
    `case "$1 $2 $3" in
  "get global http_proxy") cat "$DIR/proxy" ;;
  "put global http_proxy") echo "$4" > "$DIR/proxy"; echo "$4" >> "$DIR/puts" ;;
esac`,
  )
  const HEX = OWN.toString(16).toUpperCase()
  const adbd = (listens: boolean) =>
    writeFileSync(
      tcp,
      '   0: 0100007F:13AD 00000000:0000 0A 00000000:00000000\n' +
        // One connected through the port is not adbd listening at it
        `   1: 0100007F:${HEX} 0100007F:A001 01 00000000:00000000\n` +
        (listens ? `   2: 0100007F:${HEX} 00000000:0000 0A 00000000:00000000\n` : ''),
    )
  const of = (name: string) =>
    existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : ''
  const looks = () => of('looks').length
  const more = async (count: number) => {
    for (const until = looks() + count; looks() < until;) await sleep(10)
  }
  writeFileSync(proxy, `127.0.0.1:${OWN}\n`)
  adbd(true)
  return {
    adbd,
    more,
    proxy: () => of('proxy').trim(),
    puts: () => of('puts'),
    set: (value: string) => writeFileSync(proxy, `${value}\n`),
    start: async () => {
      const line = script(OWN).replaceAll('/proc/net/tcp6', tcp).replaceAll('/proc/net/tcp', tcp)
      const env = { ...process.env, DIR: dir, PATH: `${dir}:${process.env.PATH}` }
      const shell = spawn('/bin/sh', ['-c', line], { env, stdio: 'ignore' })
      await new Promise((ended) => shell.on('close', ended))
      while (of('pid') === '') await sleep(5)
    },
    runs: () => spawnSync('kill', ['-0', of('pid').trim()]).status === 0,
  }
}

test('a phone whose cable is out puts back the proxy it had by itself, and is done; while adbd listens for it, or is away for less than the watch waits, the proxy stays (proxy-never-left)', async () => {
  for (const was of [':0', '192.0.2.1:3128']) {
    const phone = await watching(was)
    await phone.start()
    await phone.more(8)
    assert.equal(phone.proxy(), `127.0.0.1:${OWN}`)
    phone.adbd(false)
    await phone.more(1)
    phone.adbd(true)
    await phone.more(6)
    assert.equal(phone.puts(), '')

    phone.adbd(false)
    while (phone.runs()) await sleep(10)
    assert.equal(phone.proxy(), was)
    assert.equal(phone.puts(), `${was}\n`)
  }
})

test('a phone changes nothing where its proxy is no longer the one turtle set, nor where it never saw adbd listen (proxy-never-left)', async () => {
  const back = await watching(':0')
  await back.start()
  await back.more(2)
  back.set('192.0.2.9:8080')
  while (back.runs()) await sleep(10)
  assert.equal(back.puts(), '')

  const blind = await watching(':0')
  blind.adbd(false)
  await blind.start()
  await blind.more(8)
  assert.equal(blind.puts(), '')
  blind.set(':0')
  while (blind.runs()) await sleep(10)
})

/** adb on the phone, with the commands that had it watch its proxy */
function noting(phone: FakeProxy): { adb: Adb; watches: string[] } {
  const watches: string[] = []
  const adb = phone.adb(async (args) => {
    if (args[3]?.startsWith('setsid')) watches.push(args[3])
    return Buffer.from('')
  })
  return { adb, watches }
}

test('a phone is told to watch its proxy as turtle sets it, with what it had; an emulator, which has no cable, is not, nor a phone whose proxy a person set; one that cannot has its proxy all the same (proxy-never-left)', async () => {
  for (const [global, was] of [
    ['null', ':0'],
    [':0', ':0'],
    ['192.0.2.1:3128', '192.0.2.1:3128'],
  ] as const) {
    const { adb, watches } = noting(new FakeProxy({ global }))
    await holdProxy(adb, PHONE, health(), ME)
    assert.deepEqual(watches, [phoneWatch(OWN, was)])
    await releaseProxy(adb, PHONE, ME)
  }
  const emulator = noting(new FakeProxy())
  await holdProxy(emulator.adb, EMULATOR, health(), ME)
  await releaseProxy(emulator.adb, EMULATOR, ME)
  const theirs = noting(new FakeProxy({ global: `${LAN}:${OWN}` }))
  await holdProxy(theirs.adb, PHONE, health(), ME)
  assert.deepEqual([emulator.watches, theirs.watches], [[], []])

  const phone = new FakeProxy()
  phone.failing = 'setsid'
  await holdProxy(phone.adb(), PHONE, health(), ME)
  assert.equal(phone.global, `127.0.0.1:${OWN}`)
  await releaseProxy(phone.adb(), PHONE, ME)
  assert.deepEqual(phone.state, [':0', {}])
})

test("where the phone put its own proxy back, its cable out, nothing is left on it: doctor's look finds none, a release and a device restore change nothing and forget it (proxy-never-left)", async () => {
  const phone = new FakeProxy({ global: '192.0.2.1:3128' })
  const cableOut = async (by: Holder) => {
    await holdProxy(phone.adb(), PHONE, health(), by)
    Object.assign(phone, { global: '192.0.2.1:3128', reverse: {} })
    phone.writes.length = 0
  }
  await cableOut(ME)
  assert.deepEqual(await releaseProxy(phone.adb(), PHONE, ME), [])
  assert.deepEqual([phone.writes, existsSync(heldFile(PHONE.id))], [[], false])

  await cableOut(GONE)
  assert.notEqual(proxyLeft(PHONE.id), undefined)
  assert.equal(await proxyLeftOn(phone.adb(), PHONE), undefined)
  // One not put back is, as before, and so is one adb cannot read
  phone.global = `127.0.0.1:${OWN}`
  assert.equal((await proxyLeftOn(phone.adb(), PHONE))?.set, `127.0.0.1:${OWN}`)
  phone.global = '192.0.2.1:3128'
  assert.deepEqual(await putBackLeft(phone.adb(), PHONE), [])
  assert.deepEqual([phone.writes, existsSync(heldFile(PHONE.id))], [[], false])
})

test("a run or a session that goes on after the phone's cable was out has its port forwarded and its proxy set again, and the phone watch it; a proxy that is there still, or a person's, is not set, and one no turtle holds is left (proxy-never-left)", async () => {
  const phone = new FakeProxy()
  const { adb, watches } = noting(phone)
  const OURS = `127.0.0.1:${OWN}`
  assert.equal(await renewProxy(adb, PHONE), false)
  // A case's worker is not the process that holds the run's
  await holdProxy(adb, PHONE, health(), OTHER)
  phone.writes.length = 0

  assert.equal(await renewProxy(adb, PHONE), false)
  assert.deepEqual(phone.writes, [])

  phone.reverse = {}
  assert.equal(await renewProxy(adb, PHONE), false)
  assert.deepEqual(phone.state, [OURS, { [OWN]: String(OWN) }])
  assert.equal(watches.length, 1)

  Object.assign(phone, { global: ':0', reverse: {} })
  assert.equal(await renewProxy(adb, PHONE), true)
  assert.deepEqual(phone.state, [OURS, { [OWN]: String(OWN) }])
  assert.equal(watches.length, 2)

  Object.assign(phone, { global: '192.0.2.9:8080', reverse: {} })
  assert.equal(await renewProxy(adb, PHONE), false)
  assert.deepEqual(phone.state, ['192.0.2.9:8080', {}])

  Object.assign(phone, { global: ':0', reverse: {} })
  leave(PHONE.id, [GONE], { 'global/http_proxy': { was: ':0', set: OURS } })
  assert.equal(await renewProxy(adb, PHONE), false)
  assert.deepEqual(phone.state, [':0', {}])
})
