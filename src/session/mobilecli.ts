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

function listening(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: 'localhost', port })
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', () => resolve(false))
  })
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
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

/** Stops the server ensureServer() started, if it did and it is still running, and waits for it
 *  to go, so that the next session does not take it for running. Resolves with whether it did */
export async function stopServer(dir: string): Promise<boolean> {
  if (!existsSync(pidFile(dir))) return false
  const pid = Number(readFileSync(pidFile(dir), 'utf8'))
  rmSync(pidFile(dir))
  if (!alive(pid)) return false
  process.kill(pid, 'SIGTERM')
  const deadline = performance.now() + STOP_TIMEOUT
  while (alive(pid)) {
    if (performance.now() > deadline) process.kill(pid, 'SIGKILL')
    await sleep(50)
  }
  return true
}
