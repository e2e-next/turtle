// The detached mobilecli server, with a fake mobilecli: a script that does what
// `mobilecli server start --listen localhost:<port>` does as far as turtle can tell, which is to
// serve JSON-RPC on the port till it is stopped.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { type AddressInfo, connect, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { TurtleError } from '../../src/errors.ts'
import { ensureServer, runningServers, stopServer } from '../../src/session/mobilecli.ts'

const dirOf = () => mkdtempSync(join(tmpdir(), 'turtle-mobilecli-'))

/** A project's .turtle, which ensureServer() is given: the server runs in the project's directory */
function turtleDir(): string {
  const dir = join(dirOf(), '.turtle')
  mkdirSync(dir)
  return dir
}

/** An executable in a new directory, with this script after the shebang */
function executable(script: string): string {
  const file = join(dirOf(), 'mobilecli.mjs')
  writeFileSync(file, `#!/usr/bin/env node\n${script}\n`, { mode: 0o755 })
  return file
}

/** mobilecli's server: JSON-RPC on /rpc, where server.shutdown answers, then ends the process,
 *  `exitAfter` ms later, and any other method answers with the directory it runs in. A stubborn one
 *  answers it and goes on. With a log, each server started writes its port there */
const fake = (stubborn: boolean, log?: string, exitAfter = 0) =>
  executable(
    [
      "import { appendFileSync } from 'node:fs'",
      "import { createServer } from 'node:http'",
      "const port = Number(process.argv.at(-1).split(':')[1])",
      'createServer((request, response) => {',
      "  let body = ''",
      "  request.on('data', (chunk) => (body += chunk))",
      "  request.on('end', () => {",
      '    const { id, method } = JSON.parse(body)',
      "    const result = { status: 'ok', cwd: process.cwd() }",
      "    response.end(JSON.stringify({ jsonrpc: '2.0', id, result }), () => {",
      `      if (method === 'server.shutdown' && !${stubborn}) setTimeout(() => process.exit(), ${exitAfter})`,
      '    })',
      '  })',
      "}).listen(port, '127.0.0.1', () => {",
      `  if (${JSON.stringify(log ?? null)}) appendFileSync(${JSON.stringify(log ?? '')}, port + '\\n')`,
      '})',
    ].join('\n'),
  )

const FAKE = fake(false)
const STUBBORN = fake(true)
/** One that takes a while to go once asked to stop, as a server with devices to let go of may */
const SLOW = fake(false, undefined, 800)

/** kill() as a sandbox answers it for a process that another sandbox started */
const eperm = (): never => {
  throw Object.assign(new Error('kill EPERM'), { code: 'EPERM' })
}

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  server.close()
  await once(server, 'close')
  return port
}

function listening(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port })
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', () => resolve(false))
  })
}

/** Till the port refuses, or a few seconds: a process killed takes a moment to go */
async function refused(port: number): Promise<boolean> {
  for (let i = 0; i < 50; i++) {
    if (!(await listening(port))) return true
    await sleep(100)
  }
  return false
}

/** What the server on the port answers a method other than server.shutdown with */
async function cwdOf(port: number): Promise<string> {
  const response = await fetch(`http://127.0.0.1:${port}/rpc`, {
    method: 'POST',
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'devices' }),
  })
  return ((await response.json()) as { result: { cwd: string } }).result.cwd
}

/** The server ensureServer() recorded in the directory */
const recorded = (dir: string): { pid: number; port: number } =>
  JSON.parse(readFileSync(join(dir, 'mobilecli.json'), 'utf8'))

/** Stops the server recorded, if it still runs, as a test ends */
function stopAfter(t: { after(fn: () => unknown): void }, dir: string): void {
  const { pid, port } = recorded(dir)
  t.after(async () => {
    if (await listening(port)) process.kill(pid)
  })
}

test('ensureServer() starts mobilecli detached, so that it outlives the call, on a port of its own that it records with the pid, and stopServer() stops it', async (t) => {
  const dir = turtleDir()

  // In a process of its own that ends, as a CLI call does
  const module = new URL('../../src/session/mobilecli.ts', import.meta.url).href
  const script = `const { ensureServer } = await import('${module}')
console.log(await ensureServer(${JSON.stringify(dir)}, ${JSON.stringify(FAKE)}))`
  const call = spawnSync(process.execPath, ['--input-type=module', '--eval', script], {
    encoding: 'utf8',
    timeout: 20_000,
  })
  assert.equal(call.status, 0, call.stderr)
  const port = Number(call.stdout.trim())
  stopAfter(t, dir)

  assert.notEqual(port, 12_000)
  assert.equal(recorded(dir).port, port)
  assert.ok(await listening(port))

  assert.equal(await stopServer(dir), 'stopped')
  assert.equal(await listening(port), false)
  assert.equal(existsSync(join(dir, 'mobilecli.json')), false)
})

test("two projects' directories each start a server of their own, which runs in the project's directory; stopping one leaves the other", async (t) => {
  const [mine, theirs] = [turtleDir(), turtleDir()]

  const [port, other] = [await ensureServer(mine, FAKE), await ensureServer(theirs, FAKE)]
  stopAfter(t, mine)
  stopAfter(t, theirs)

  assert.notEqual(port, other)
  assert.equal(await cwdOf(port), realpathSync(dirname(mine)))
  assert.equal(await cwdOf(other), realpathSync(dirname(theirs)))
  assert.equal(await stopServer(mine), 'stopped')
  assert.equal(await listening(port), false)
  assert.ok(await listening(other))
})

test("a directory's server is there for its next call; once its process is gone, ensureServer() starts another, on another port", async (t) => {
  const dir = turtleDir()
  const port = await ensureServer(dir, FAKE)
  const { pid } = recorded(dir)

  assert.equal(await ensureServer(dir, FAKE), port)
  assert.equal(recorded(dir).pid, pid)

  process.kill(pid)
  assert.ok(await refused(port))
  const again = await ensureServer(dir, FAKE)
  stopAfter(t, dir)

  assert.notEqual(again, port)
  assert.equal(recorded(dir).port, again)
  assert.notEqual(recorded(dir).pid, pid)
  assert.ok(await listening(again))
})

test('two calls of a directory that find no server at once both start one, and keep the one recorded first: the other stops its own', async (t) => {
  const dir = turtleDir()
  const log = join(dirOf(), 'started.log')
  const logged = fake(false, log)

  const ports = await Promise.all([ensureServer(dir, logged), ensureServer(dir, logged)])
  stopAfter(t, dir)

  assert.equal(ports[0], ports[1])
  assert.equal(recorded(dir).port, ports[0])
  const started = readFileSync(log, 'utf8').trim().split('\n').map(Number)
  assert.equal(started.length, 2)
  const stopped = started.find((port) => port !== ports[0])!
  assert.ok(await refused(stopped))
  assert.ok(await listening(ports[0]!))
})

test('from another sandbox, where a signal to the server gets EPERM, stopServer() stops it over its JSON-RPC, and drops the record once the port refuses', async (t) => {
  const dir = turtleDir()
  const port = await ensureServer(dir, FAKE)
  // By the port, not the record: a stopServer() that drops it can leave the server running
  stopAfter(t, dir)

  const stopped = await stopServer(dir, eperm)

  assert.equal(await listening(port), false)
  assert.equal(stopped, 'stopped')
  assert.equal(existsSync(join(dir, 'mobilecli.json')), false)
})

test("a server that goes on when asked to stop: stopServer() resolves with its pid, and keeps the record, so that it stays turtle's to stop", async (t) => {
  const dir = turtleDir()
  const port = await ensureServer(dir, STUBBORN)
  const { pid } = recorded(dir)
  stopAfter(t, dir)

  const stopped = await stopServer(dir, eperm)

  assert.deepEqual(recorded(dir), { pid, port })
  assert.deepEqual(stopped, { running: pid })
  assert.ok(await listening(port))
})

test("a recorded server whose port this process cannot reach, as in a sandbox without network, is still the directory's: ensureServer() gives its port, keeps its record, and starts none (review)", async () => {
  const dir = turtleDir()
  const file = join(dir, 'mobilecli.json')
  // This process stands in for the server, as it runs
  writeFileSync(file, JSON.stringify({ pid: process.pid, port: 50_321 }))
  const before = readFileSync(file, 'utf8')
  // A mobilecli that cannot start: a server started would fail the call
  const none = join(dirOf(), 'no-mobilecli')

  assert.equal(await ensureServer(dir, none, async () => 'unknown'), 50_321)
  assert.equal(readFileSync(file, 'utf8'), before)
})

test("a record another call put in place while stopServer() waited for the server to go is that call's: stopServer() leaves it; and one dropped meanwhile is no error (review)", async (t) => {
  for (const replaced of [true, false]) {
    const dir = turtleDir()
    const file = join(dir, 'mobilecli.json')
    await ensureServer(dir, SLOW)
    stopAfter(t, dir)

    const stopping = stopServer(dir)
    // The server asked to stop, and still going
    await sleep(300)
    const theirs = JSON.stringify({ pid: process.pid, port: 50_322 })
    if (replaced) writeFileSync(file, theirs)
    else rmSync(file)

    assert.equal(await stopping, 'stopped')
    assert.equal(existsSync(file) ? readFileSync(file, 'utf8') : null, replaced ? theirs : null)
  }
})

test("a record whose process is gone is stale: stopServer() drops it, and asks nothing of the server on the port, which is someone else's", async (t) => {
  const dir = turtleDir()
  const port = await freePort()
  const asked: string[] = []
  const theirs = createHttpServer((request, response) => {
    asked.push(`${request.method} ${request.url}`)
    response.end()
  }).listen(port, '127.0.0.1')
  await once(theirs, 'listening')
  t.after(() => theirs.close())
  // Higher than any system's pids, so that no kill() can reach a process with it
  writeFileSync(join(dir, 'mobilecli.json'), JSON.stringify({ pid: 2 ** 31 - 2, port }))
  const gone = (): never => {
    throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' })
  }

  assert.equal(await stopServer(dir, gone), 'none')
  assert.deepEqual(asked, [])
  assert.equal(existsSync(join(dir, 'mobilecli.json')), false)
})

test("a server on a port no record names is someone else's: ensureServer() starts one of its own, and stopServer() leaves that one be", async (t) => {
  const dir = turtleDir()
  const port = await freePort()
  const theirs = createServer((socket) => socket.end()).listen(port, '127.0.0.1')
  await once(theirs, 'listening')
  t.after(() => theirs.close())

  const mine = await ensureServer(dir, FAKE)
  stopAfter(t, dir)

  assert.notEqual(mine, port)
  assert.equal(await stopServer(dir), 'stopped')
  assert.ok(await listening(port))
})

test("the pid alone in mobilecli.pid, as turtle kept it before servers had ports of their own, is a server on mobilecli's default port, which stopServer() stops", async (t) => {
  const dir = turtleDir()
  // The default port stands in for 12000, which this machine's own turtles may be using
  const port = await freePort()
  const server = spawn(FAKE, ['server', 'start', '--listen', `localhost:${port}`], {
    stdio: 'ignore',
  })
  t.after(() => server.kill())
  while (!(await listening(port))) await sleep(50)
  writeFileSync(join(dir, 'mobilecli.pid'), `${server.pid}\n`)

  assert.equal(await stopServer(dir, process.kill, port), 'stopped')
  assert.equal(await listening(port), false)
  assert.equal(existsSync(join(dir, 'mobilecli.pid')), false)
})

test("runningServers() finds each mobilecli server in this machine's process table: its pid, its port, the directory it runs in, and its parent while that runs", async (t) => {
  const dir = turtleDir()
  const port = await ensureServer(dir, FAKE)
  stopAfter(t, dir)
  const { pid } = recorded(dir)

  const found = (await runningServers())?.find((server) => server.pid === pid)

  // Its parent is this process, which started it, and runs on, as a CLI call would not
  assert.deepEqual(found, { pid, port, parent: process.pid, cwd: realpathSync(dirname(dir)) })
})

test('a mobilecli that cannot start, or exits without listening, is DEVICE_NOT_READY, and leaves no record', async () => {
  for (const binary of [join(dirOf(), 'no-mobilecli'), executable('process.exit(1)')]) {
    const dir = turtleDir()

    await assert.rejects(ensureServer(dir, binary), (error) => {
      assert.ok(error instanceof TurtleError)
      assert.equal(error.code, 'DEVICE_NOT_READY')
      return true
    })
    assert.equal(existsSync(join(dir, 'mobilecli.json')), false)
  }
})
