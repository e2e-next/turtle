// The detached mobilecli server, with a fake mobilecli: a script that does what
// `mobilecli server start --listen localhost:<port>` does as far as turtle can tell, which is to
// serve JSON-RPC on the port till it is stopped.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { type AddressInfo, connect, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { TurtleError } from '../../src/errors.ts'
import { ensureServer, stopServer } from '../../src/session/mobilecli.ts'

const dirOf = () => mkdtempSync(join(tmpdir(), 'turtle-mobilecli-'))

/** An executable in a new directory, with this script after the shebang */
function executable(script: string): string {
  const file = join(dirOf(), 'mobilecli.mjs')
  writeFileSync(file, `#!/usr/bin/env node\n${script}\n`, { mode: 0o755 })
  return file
}

/** mobilecli's server: JSON-RPC on /rpc, where server.shutdown answers, then ends the process. A
 *  stubborn one answers it and goes on */
const fake = (stubborn: boolean) =>
  executable(
    [
      "import { createServer } from 'node:http'",
      "const port = Number(process.argv.at(-1).split(':')[1])",
      'createServer((request, response) => {',
      "  let body = ''",
      "  request.on('data', (chunk) => (body += chunk))",
      "  request.on('end', () => {",
      '    const { id, method } = JSON.parse(body)',
      "    response.end(JSON.stringify({ jsonrpc: '2.0', id, result: { status: 'ok' } }), () => {",
      `      if (method === 'server.shutdown' && !${stubborn}) process.exit()`,
      '    })',
      '  })',
      "}).listen(port, '127.0.0.1')",
    ].join('\n'),
  )

const FAKE = fake(false)
const STUBBORN = fake(true)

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

test('with nothing listening, ensureServer() starts mobilecli detached, so that it outlives the call, and stopServer() stops it', async (t) => {
  const dir = dirOf()
  const port = await freePort()
  const pidFile = join(dir, 'mobilecli.pid')

  // In a process of its own that ends, as a CLI call does
  const module = new URL('../../src/session/mobilecli.ts', import.meta.url).href
  const script = `const { ensureServer } = await import('${module}')
await ensureServer(${JSON.stringify(dir)}, ${JSON.stringify(FAKE)}, ${port})`
  const call = spawnSync(process.execPath, ['--input-type=module', '--eval', script], {
    encoding: 'utf8',
    timeout: 20_000,
  })
  assert.equal(call.status, 0, call.stderr)
  const pid = Number(readFileSync(pidFile, 'utf8'))
  t.after(() => {
    if (existsSync(pidFile)) process.kill(pid)
  })

  assert.ok(await listening(port))

  assert.equal(await stopServer(dir, port), 'stopped')
  assert.equal(await listening(port), false)
  assert.equal(existsSync(pidFile), false)
})

test('from another sandbox, where a signal to the server gets EPERM, stopServer() stops it over its JSON-RPC, and drops the pid once the port refuses', async (t) => {
  const dir = dirOf()
  const port = await freePort()
  const pidFile = join(dir, 'mobilecli.pid')
  await ensureServer(dir, FAKE, port)
  const pid = Number(readFileSync(pidFile, 'utf8'))
  // By the port, not the pid file: a stopServer() that drops the file can leave the server running
  t.after(async () => {
    if (await listening(port)) process.kill(pid)
  })

  const stopped = await stopServer(dir, port, eperm)

  assert.equal(await listening(port), false)
  assert.equal(stopped, 'stopped')
  assert.equal(existsSync(pidFile), false)
})

test("a server that goes on when asked to stop: stopServer() resolves with its pid, and keeps the pid file, so that it stays turtle's to stop", async (t) => {
  const dir = dirOf()
  const port = await freePort()
  const pidFile = join(dir, 'mobilecli.pid')
  await ensureServer(dir, STUBBORN, port)
  const pid = Number(readFileSync(pidFile, 'utf8'))
  t.after(async () => {
    if (await listening(port)) process.kill(pid)
  })

  const stopped = await stopServer(dir, port, eperm)

  assert.equal(readFileSync(pidFile, 'utf8'), `${pid}\n`)
  assert.deepEqual(stopped, { running: pid })
  assert.ok(await listening(port))
})

test("a pid file whose process is gone is stale: stopServer() drops it, and asks nothing of the server on the port, which is someone else's", async (t) => {
  const dir = dirOf()
  const port = await freePort()
  const asked: string[] = []
  const theirs = createHttpServer((request, response) => {
    asked.push(`${request.method} ${request.url}`)
    response.end()
  }).listen(port, '127.0.0.1')
  await once(theirs, 'listening')
  t.after(() => theirs.close())
  // Higher than any system's pids, so that no kill() can reach a process with it
  writeFileSync(join(dir, 'mobilecli.pid'), `${2 ** 31 - 2}\n`)
  const gone = (): never => {
    throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' })
  }

  assert.equal(await stopServer(dir, port, gone), 'none')
  assert.deepEqual(asked, [])
  assert.equal(existsSync(join(dir, 'mobilecli.pid')), false)
})

test("with mobilecli listening already, ensureServer() starts none, and stopServer() leaves that one be: it is not turtle's", async (t) => {
  const dir = dirOf()
  const port = await freePort()
  const theirs = createServer((socket) => socket.end()).listen(port, '127.0.0.1')
  await once(theirs, 'listening')
  t.after(() => theirs.close())

  // A binary that is not there shows that nothing is started
  await ensureServer(dir, join(dirOf(), 'no-mobilecli'), port)

  assert.equal(existsSync(join(dir, 'mobilecli.pid')), false)
  assert.equal(await stopServer(dir, port), 'none')
  assert.ok(await listening(port))
})

test('a mobilecli that cannot start, or exits without listening, is DEVICE_NOT_READY, and leaves no pid', async () => {
  for (const binary of [join(dirOf(), 'no-mobilecli'), executable('process.exit(1)')]) {
    const dir = dirOf()

    await assert.rejects(ensureServer(dir, binary, await freePort()), (error) => {
      assert.ok(error instanceof TurtleError)
      assert.equal(error.code, 'DEVICE_NOT_READY')
      return true
    })
    assert.equal(existsSync(join(dir, 'mobilecli.pid')), false)
  }
})
