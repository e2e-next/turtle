// The way of a real iPhone's App to tunnel over its cable (ios-real-device), with real sockets on
// this Mac's own ::1 in place of its address on the iPhone's tunnel.
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { type AddressInfo, connect, createServer, type Server } from 'node:net'
import os, { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { startTunnel } from 'tunnel-use'
import { macAddress } from '../src/engine/ios-device.ts'
import { TurtleError } from '../src/errors.ts'
import { cutSince, ensureForward, forwardHere, watchAddress } from '../src/forward.ts'
import { phoneProxy } from '../src/proxy.ts'
import { alive } from '../src/session/mobilecli.ts'
import { iphone, PHONE, phoneExec } from './support/fake-iphone.ts'
import { tempDir } from './support/temp.ts'

// An xcrun that writes down each devicectl it is asked for, its pid and its arguments, and waits
// TURTLE_TEST_HOLD_S, as one that waits on a notification does; a forward's process has it too
const bin = mkdtempSync(join(tmpdir(), 'turtle-forward-'))
const asked = join(bin, 'asked')
writeFileSync(
  join(bin, 'xcrun'),
  `#!/bin/sh\necho "$$ $*" >> ${asked}\nexec sleep "\${TURTLE_TEST_HOLD_S:-2}"\n`,
)
chmodSync(join(bin, 'xcrun'), 0o755)
process.env.PATH = `${bin}${delimiter}${process.env.PATH}`
after(() => rmSync(bin, { recursive: true, force: true }))

/** The devicectl each holder for the iPhone `udid` was, in the order they started */
const holders = (udid: string): { pid: number; args: string[] }[] =>
  (existsSync(asked) ? readFileSync(asked, 'utf8') : '')
    .split('\n')
    .map((line) => line.split(' '))
    .filter((words) => words.includes(udid))
    .map(([pid, ...args]) => ({ pid: Number(pid), args }))

/** A server on 127.0.0.1, as tunnel's proxy is, that answers what it gets with its name before it */
async function proxy(name: string): Promise<{ port: number; server: Server }> {
  const server = createServer((socket) => {
    socket.on('error', () => {})
    socket.on('data', (data) => socket.end(`${name}:${data}`))
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  after(() => server.close())
  return { port: (server.address() as AddressInfo).port, server }
}

/** What comes back of `text` sent to host:port, split at the last colon as an App splits it */
function said(address: string, text: string): Promise<string> {
  const colon = address.lastIndexOf(':')
  return new Promise((resolve, reject) => {
    const socket = connect({
      host: address.slice(0, colon),
      port: Number(address.slice(colon + 1)),
    })
    let out = ''
    socket.on('data', (data) => (out += data))
    socket.on('error', reject)
    socket.on('close', () => resolve(out))
    socket.write(text)
  })
}

const refused = (address: string) =>
  said(address, 'x').then(
    () => false,
    () => true,
  )

/** Till it holds: a process ends, or a server closes, a moment later */
async function until(holds: () => boolean | Promise<boolean>): Promise<void> {
  for (let left = 50; !(await holds()); left -= 1) {
    assert.ok(left > 0, 'it did not come')
    await sleep(100)
  }
}

test('forwardHere() listens at the address, on a port of its own, and hands each connection on to the port on 127.0.0.1, both ways; asked again for the same two it is the same one, and for another port a new one in its place', async () => {
  const [one, two] = [await proxy('one'), await proxy('two')]

  const first = await forwardHere('::1', one.port, PHONE)

  assert.match(first, /^::1:\d+$/)
  assert.deepEqual(await Promise.all([said(first, 'a'), said(first, 'b')]), ['one:a', 'one:b'])
  assert.equal(await forwardHere('::1', one.port, PHONE), first)
  const second = await forwardHere('::1', two.port, PHONE)
  assert.equal(await said(second, 'c'), 'two:c')
  await until(() => refused(first))
})

test('a connection through the forward to a tunnel that is gone is closed, and the forward goes on', async () => {
  const gone = await proxy('gone')
  await new Promise((done) => gone.server.close(done))

  const address = await forwardHere('::1', gone.port, PHONE)

  assert.equal(await said(address, 'a').catch(() => ''), '')
  assert.equal(await refused(address).then(() => 'up'), 'up')
})

test('ensureForward() has a process of its own do it, which outlives the call, named in the file; the same one is found again, and one that is gone is started again; it ends once the file is gone', async () => {
  const { port } = await proxy('session')
  const file = join(tempDir('turtle-forward-'), 'forward.json')
  const pid = () => (JSON.parse(readFileSync(file, 'utf8')) as { pid: number }).pid

  const first = await ensureForward(file, '::1', port, PHONE)

  const started = pid()
  assert.notEqual(started, process.pid)
  assert.equal(await said(first, 'a'), 'session:a')
  assert.equal(await ensureForward(file, '::1', port, PHONE), first)
  assert.equal(pid(), started)

  process.kill(started)
  await until(() => !alive(started, process.kill))
  const again = await ensureForward(file, '::1', port, PHONE)
  assert.notEqual(pid(), started)
  assert.equal(await said(again, 'b'), 'session:b')

  // Another tunnel's port: the one before ends
  const before = pid()
  const other = await proxy('other')
  assert.equal(await said(await ensureForward(file, '::1', other.port, PHONE), 'c'), 'other:c')
  await until(() => !alive(before, process.kill))

  const last = pid()
  rmSync(file)
  await until(() => !alive(last, process.kill))
})

test("an address that is not this Mac's is DEVICE_NOT_READY that says so, in this process and in one of its own, which leaves no file and no process", async () => {
  const file = join(tempDir('turtle-forward-'), 'forward.json')

  for (const call of [
    () => forwardHere('2001:db8::2', 1, PHONE),
    () => ensureForward(file, '2001:db8::2', 1, PHONE),
  ]) {
    await assert.rejects(call(), (error) => {
      assert.ok(error instanceof TurtleError, String(error))
      assert.equal(error.code, 'DEVICE_NOT_READY')
      assert.match(
        error.message,
        /^turtle could not listen at 2001:db8::2 for the iPhone: .*EADDRNOTAVAIL/,
      )
      return true
    })
  }
  assert.equal(existsSync(file), false)
})

test("macAddress() is this Mac's address on the network of the iPhone's tunnel, as devicectl gives the iPhone's; none there, or an iPhone with none, is DEVICE_NOT_READY", async () => {
  const details = (tunnelIPAddress?: string) =>
    phoneExec(iphone(), {
      [`device info details --device ${PHONE}`]: {
        connectionProperties: {
          transportType: 'wired',
          ...(tunnelIPAddress && { tunnelIPAddress }),
        },
      },
    }).exec

  assert.equal(await macAddress(details('::9'), PHONE), '::1')
  for (const address of ['2001:db8::1', undefined]) {
    await assert.rejects(macAddress(details(address), PHONE), { code: 'DEVICE_NOT_READY' })
  }
})

test("a file whose pid is another process by now is started over, though something listens at its port: the process tells, as this Mac cannot reach its own address on the iPhone's cable, where a connection to a forward that runs fails", async () => {
  const { port } = await proxy('fresh')
  const file = join(tempDir('turtle-forward-'), 'forward.json')
  const other = createServer((socket) => socket.end('not the forward'))
  await new Promise<void>((done) => other.listen(0, '::1', done))
  after(() => other.close())
  const taken = (other.address() as AddressInfo).port
  writeFileSync(file, JSON.stringify({ pid: process.pid, host: '::1', port: taken, to: port }))

  assert.equal(await said(await ensureForward(file, '::1', port, PHONE), 'a'), 'fresh:a')
  rmSync(file)
})

test("while a forward lives, it holds the iPhone's cable network up, which macOS takes down some 10 s after the last call that needed it, and this Mac's address there with it: a devicectl that waits on a notification of turtle's, 60 s at most, started again as it ends; the forward of a worker stops its own as another takes its place (ios-real-device)", async () => {
  const { port } = await proxy('held')
  process.env.TURTLE_TEST_HOLD_S = '0.3'

  await forwardHere('::1', port, 'PHONE-A')

  await until(() => holders('PHONE-A').length >= 2)
  assert.deepEqual(holders('PHONE-A')[0]!.args, [
    ...['devicectl', '--quiet', '--timeout', '75', 'device', 'notification', 'observe'],
    ...['--device', 'PHONE-A', '--name', 'io.github.e2e-next.turtle.hold'],
    ...['--session-timeout', '60'],
  ])
  process.env.TURTLE_TEST_HOLD_S = '30'
  await forwardHere('::1', port, 'PHONE-B')
  await until(() => holders('PHONE-B').length === 1)
  const before = holders('PHONE-A')
  await until(() => before.every(({ pid }) => !alive(pid, process.kill)))
  await sleep(1500)
  assert.equal(holders('PHONE-A').length, before.length)
})

test('a holder that ends as it starts, as where the iPhone is off its cable, is started again after 1 s, then 2, 4 and so on to 30 s, and after 1 s again once one has held a while, 10 s (third review)', async (t) => {
  const { port } = await proxy('backing-off')
  // The clock the holders' lives are told by, which stands till it is moved: each lives no time
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  process.env.TURTLE_TEST_HOLD_S = '0'

  await forwardHere('::1', port, 'PHONE-E')

  // Started at 0, 1 and 3 s, and not at 2, 4 or 5
  await until(() => holders('PHONE-E').length === 3)
  await sleep(2500)
  assert.equal(holders('PHONE-E').length, 3)
  // The fourth, at 7 s, holds 10 s by the clock: the fifth comes 1 s after it, not 8
  process.env.TURTLE_TEST_HOLD_S = '0.5'
  await until(() => holders('PHONE-E').length === 4)
  t.mock.timers.tick(10_000)
  await until(() => holders('PHONE-E').length === 5)
  process.env.TURTLE_TEST_HOLD_S = '30'
})

test("a session's forward holds it from its own process: the file gone, as session close has it, its holder ends at once; the process killed, the holder is left to end by its own 60 s (ios-real-device)", async () => {
  const { port } = await proxy('session-held')
  const file = join(tempDir('turtle-forward-'), 'forward.json')
  const pid = () => (JSON.parse(readFileSync(file, 'utf8')) as { pid: number }).pid
  process.env.TURTLE_TEST_HOLD_S = '30'

  await ensureForward(file, '::1', port, 'PHONE-C')

  await until(() => holders('PHONE-C').length === 1)
  const [held] = holders('PHONE-C')
  assert.ok(alive(held!.pid, process.kill))
  rmSync(file)
  await until(() => !alive(held!.pid, process.kill))

  await ensureForward(file, '::1', port, 'PHONE-D')
  await until(() => holders('PHONE-D').length === 1)
  const forward = pid()
  process.kill(forward, 'SIGKILL')
  await until(() => !alive(forward, process.kill))
  const [left] = holders('PHONE-D')
  assert.ok(alive(left!.pid, process.kill))
  assert.deepEqual(left!.args.slice(-2), ['--session-timeout', '60'])
  process.kill(left!.pid)
  rmSync(file)
})

test("a run's way to tunnel on a real iPhone, phoneProxy(), watches the address it launches the App at from then on, which cutSince() says the loss of (third review)", async (t) => {
  const tunnel = await startTunnel({ proxyHost: '127.0.0.1' })
  t.after(() => tunnel.stop())
  // A watch of before, of this very address, has lost it already: the launch starts one anew
  const lost = () => {
    t.mock.method(os, 'networkInterfaces', () => ({}))
    syncBuiltinESMExports()
  }
  const back = () => {
    t.mock.restoreAll()
    syncBuiltinESMExports()
  }
  watchAddress('::1')
  lost()
  await until(() => cutSince() !== undefined)
  back()
  // The iPhone's address on its tunnel, which this Mac's, ::1, shares a network with
  const details = { connectionProperties: { tunnelIPAddress: '::9' } }
  const { exec } = phoneExec(iphone(), { [`device info details --device ${PHONE}`]: details })

  const launched = await phoneProxy(tunnel.adminUrl, PHONE, exec)

  assert.match(launched[1] ?? '', /^::1:\d+$/)
  assert.equal(cutSince(), undefined)
  lost()
  await until(() => cutSince() !== undefined)
  back()
})

test('cutSince() is when this Mac lost the address the App was last launched with, its requests reaching nothing from then on: undefined while it has it, and again once a launch is at an address it has (ios-real-device)', async (t) => {
  watchAddress('::1')
  await sleep(700)
  assert.equal(cutSince(), undefined)

  const before = Date.now()
  t.mock.method(os, 'networkInterfaces', () => ({}))
  syncBuiltinESMExports()
  await until(() => cutSince() !== undefined)
  assert.ok(cutSince()! >= before && cutSince()! <= Date.now())
  t.mock.restoreAll()
  syncBuiltinESMExports()
  await sleep(700)
  assert.ok(cutSince() !== undefined)

  watchAddress('::1')
  assert.equal(cutSince(), undefined)
})
