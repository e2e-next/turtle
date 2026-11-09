// The detached mobilecli server, with a fake mobilecli: a script that does what
// `mobilecli server start --listen localhost:<port>` does as far as turtle can tell, which is to
// listen on the port till it is stopped.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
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

const FAKE = executable(
  [
    "import { createServer } from 'node:net'",
    "const port = Number(process.argv.at(-1).split(':')[1])",
    "createServer((socket) => socket.end()).listen(port, '127.0.0.1')",
  ].join('\n'),
)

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

  assert.equal(await stopServer(dir), true)
  assert.equal(await listening(port), false)
  assert.equal(existsSync(pidFile), false)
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
  assert.equal(await stopServer(dir), false)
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
