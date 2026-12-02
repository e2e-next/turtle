// The mobilecli server the session reaches the device through. Without one, Mobilewright starts a
// server for each connection and stops it as the connection ends, half a second a CLI call
// (spec, Design options). So a session starts one detached, which outlives the calls, and keeps
// its pid in .turtle/: a server turtle did not start is someone else's, and stays.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { TurtleError } from '../errors.ts'

/** Where Mobilewright's driver looks for the server: ws://localhost:12000/ws */
const PORT = 12_000
/** As long as Mobilewright gives a server it starts */
const START_TIMEOUT = 10_000
const STOP_TIMEOUT = 3_000

const pidFile = (dir: string) => join(dir, 'mobilecli.pid')

/** What a connection to the port meets. Only a refusal says that nothing listens: a sandbox
 *  without network fails every connection with EPERM, whatever listens */
function probe(port: number): Promise<'listening' | 'refused' | 'unknown'> {
  return new Promise((resolve) => {
    const socket = connect({ host: 'localhost', port })
    socket.once('connect', () => {
      socket.destroy()
      resolve('listening')
    })
    socket.once('error', ({ code }: NodeJS.ErrnoException) =>
      resolve(code === 'ECONNREFUSED' ? 'refused' : 'unknown'),
    )
  })
}

const listening = async (port: number) => (await probe(port)) === 'listening'

/** Only ESRCH says the process is gone: a sandbox answers EPERM for one it did not start */
export function alive(pid: number, kill: typeof process.kill): boolean {
  try {
    kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH'
  }
}

/** Starts `mobilecli server` on the port, detached, unless something listens there already, and
 *  returns once it listens. Its pid goes in `dir`, which is .turtle */
export async function ensureServer(dir: string, binary: string, port = PORT): Promise<void> {
  if (await listening(port)) return
  // A session of its own, so that the end of this process does not take the server along
  const child = spawn(binary, ['server', 'start', '--listen', `localhost:${port}`], {
    detached: true,
    stdio: 'ignore',
  })
  // A binary that cannot run says so as an event, which unheard would end this process
  let failure: Error | undefined
  child.once('error', (error) => (failure = error))
  child.unref()
  const deadline = performance.now() + START_TIMEOUT
  while (!(await listening(port))) {
    if (failure !== undefined || child.exitCode !== null || performance.now() > deadline) {
      child.kill()
      throw new TurtleError('DEVICE_NOT_READY', `mobilecli server did not start on port ${port}`, {
        hint: `${binary} server start --listen localhost:${port} says why`,
        data: { error: failure?.message ?? null, exitCode: child.exitCode },
      })
    }
    await sleep(100)
  }
  mkdirSync(dir, { recursive: true })
  writeFileSync(pidFile(dir), `${child.pid}\n`)
}

/** The server on the port, as doctor tells it: whether anything listens there, and the pid of the
 *  server ensureServer() started while it still runs, as stopServer() tells it */
export interface ServerState {
  port: number
  listening: boolean
  started: number | null
}

export async function serverState(dir: string, port = PORT): Promise<ServerState> {
  const on = await probe(port)
  const listening = on === 'listening'
  if (!existsSync(pidFile(dir))) return { port, listening, started: null }
  const pid = Number(readFileSync(pidFile(dir), 'utf8'))
  return { port, listening, started: alive(pid, process.kill) && on !== 'refused' ? pid : null }
}

/** What stopServer() did: stopped the server turtle started; found none of turtle's running; or
 *  could not stop it, which still runs with this pid */
export type Stopped = 'stopped' | 'none' | { running: number }

/** Stops the server ensureServer() started, if it did and it still runs. It asks the server, over
 *  mobilecli's own JSON-RPC, rather than sending it a signal: a sandbox keeps signals from a
 *  process another sandbox started, and each command of a Codex session has a sandbox of its own.
 *  The server has stopped once the port refuses connections, and only then does its pid file go,
 *  so that a server left running is still turtle's to stop. Resolves with what it did */
export async function stopServer(dir: string, port = PORT, kill = process.kill): Promise<Stopped> {
  if (!existsSync(pidFile(dir))) return 'none'
  const pid = Number(readFileSync(pidFile(dir), 'utf8'))
  // Its process gone, or nothing on the port: what listens there now is someone else's
  const running = alive(pid, kill) && (await probe(port)) !== 'refused'
  if (running) {
    const deadline = performance.now() + STOP_TIMEOUT
    await fetch(`http://localhost:${port}/rpc`, {
      method: 'POST',
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'server.shutdown' }),
      signal: AbortSignal.timeout(STOP_TIMEOUT),
    }).catch(() => undefined)
    while ((await probe(port)) !== 'refused') {
      if (performance.now() > deadline) return { running: pid }
      await sleep(50)
    }
  }
  rmSync(pidFile(dir))
  return running ? 'stopped' : 'none'
}
