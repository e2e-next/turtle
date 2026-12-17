// The way of a real iPhone's App to tunnel over its cable (ios-real-device), with real sockets on
// this Mac's own ::1 in place of its address on the iPhone's tunnel.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { type AddressInfo, connect, createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { macAddress } from '../src/engine/ios-device.ts'
import { TurtleError } from '../src/errors.ts'
import { ensureForward, forwardHere } from '../src/forward.ts'
import { alive } from '../src/session/mobilecli.ts'
import { iphone, PHONE, phoneExec } from './support/fake-iphone.ts'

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

  const first = await forwardHere('::1', one.port)

  assert.match(first, /^::1:\d+$/)
  assert.deepEqual(await Promise.all([said(first, 'a'), said(first, 'b')]), ['one:a', 'one:b'])
  assert.equal(await forwardHere('::1', one.port), first)
  const second = await forwardHere('::1', two.port)
  assert.equal(await said(second, 'c'), 'two:c')
  await until(() => refused(first))
})

test('a connection through the forward to a tunnel that is gone is closed, and the forward goes on', async () => {
  const gone = await proxy('gone')
  await new Promise((done) => gone.server.close(done))

  const address = await forwardHere('::1', gone.port)

  assert.equal(await said(address, 'a').catch(() => ''), '')
  assert.equal(await refused(address).then(() => 'up'), 'up')
})

test('ensureForward() has a process of its own do it, which outlives the call, named in the file; the same one is found again, and one that is gone is started again; it ends once the file is gone', async () => {
  const { port } = await proxy('session')
  const file = join(mkdtempSync(join(tmpdir(), 'turtle-forward-')), 'forward.json')
  const pid = () => (JSON.parse(readFileSync(file, 'utf8')) as { pid: number }).pid

  const first = await ensureForward(file, '::1', port)

  const started = pid()
  assert.notEqual(started, process.pid)
  assert.equal(await said(first, 'a'), 'session:a')
  assert.equal(await ensureForward(file, '::1', port), first)
  assert.equal(pid(), started)

  process.kill(started)
  await until(() => !alive(started, process.kill))
  const again = await ensureForward(file, '::1', port)
  assert.notEqual(pid(), started)
  assert.equal(await said(again, 'b'), 'session:b')

  // Another tunnel's port: the one before ends
  const before = pid()
  const other = await proxy('other')
  assert.equal(await said(await ensureForward(file, '::1', other.port), 'c'), 'other:c')
  await until(() => !alive(before, process.kill))

  const last = pid()
  rmSync(file)
  await until(() => !alive(last, process.kill))
})

test("an address that is not this Mac's is DEVICE_NOT_READY that says so, in this process and in one of its own, which leaves no file and no process", async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'turtle-forward-')), 'forward.json')

  for (const call of [
    () => forwardHere('2001:db8::2', 1),
    () => ensureForward(file, '2001:db8::2', 1),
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
  const file = join(mkdtempSync(join(tmpdir(), 'turtle-forward-')), 'forward.json')
  const other = createServer((socket) => socket.end('not the forward'))
  await new Promise<void>((done) => other.listen(0, '::1', done))
  after(() => other.close())
  const taken = (other.address() as AddressInfo).port
  writeFileSync(file, JSON.stringify({ pid: process.pid, host: '::1', port: taken, to: port }))

  assert.equal(await said(await ensureForward(file, '::1', port), 'a'), 'fresh:a')
  rmSync(file)
})
