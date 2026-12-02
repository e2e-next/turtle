// The mobilecli server the session reaches the device through. Without one, Mobilewright starts a
// server for each connection and stops it as the connection ends, half a second a CLI call
// (spec, Design options). So a session starts one detached, which outlives the calls, and keeps
// its pid and port in .turtle/. The sessions of a project's directory share it, on a port of its
// own: a server that another turtle uses, a run's or another directory's, stops as that one is
// done with it, and would cut this one off (concurrent-turtles).
import { execFile, spawn } from 'node:child_process'
import {
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { type AddressInfo, connect, createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { TurtleError } from '../errors.ts'

const execFileAsync = promisify(execFile)

/** Where Mobilewright's driver looks for the server unless told another: ws://localhost:12000/ws.
 *  The one turtle started was there before each had a port of its own */
const DEFAULT_PORT = 12_000
/** As long as Mobilewright gives a server it starts */
const START_TIMEOUT = 10_000
const STOP_TIMEOUT = 3_000

/** The server ensureServer() started, as { pid, port } */
const recordFile = (dir: string) => join(dir, 'mobilecli.json')
/** Its pid alone, on the default port, as turtle kept it before: read, never written, so that a
 *  turtle of before, in the same directory, reads only its own */
const pidFile = (dir: string) => join(dir, 'mobilecli.pid')

/** A server ensureServer() started */
interface Started {
  pid: number
  port: number
}

const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : undefined)

/** The servers `dir` records, by the file that does: the one ensureServer() started, and the one
 *  of a pid file of before, on `legacyPort` */
function recorded(dir: string, legacyPort: number): [string, Started][] {
  const found: [string, Started][] = []
  const text = read(recordFile(dir))
  if (text !== undefined) found.push([recordFile(dir), JSON.parse(text) as Started])
  const pid = read(pidFile(dir))
  if (pid !== undefined) found.push([pidFile(dir), { pid: Number(pid), port: legacyPort }])
  return found
}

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

/** A port of localhost that nothing listens on now, as the system picks one: for a mobilecli server,
 *  a session's or a run's. On 127.0.0.1, where mobilecli listens for localhost, and not ::1, where
 *  Node would: a port taken on the one may be free on the other. DEVICE_NOT_READY where nothing may
 *  listen, as in a sandbox that keeps it from the network */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', (error) =>
      reject(
        new TurtleError('DEVICE_NOT_READY', 'found no port for the mobilecli server', {
          hint: 'turtle starts the mobilecli server on a port of localhost: let it listen there',
          data: { error: error.message },
        }),
      ),
    )
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      server.close(() => resolve(port))
    })
  })
}

/** Records the server, unless a record is there already: false then. Whole, by a link, so that a
 *  call reading it meanwhile finds it or nothing */
function record(dir: string, started: Started): boolean {
  const temp = `${recordFile(dir)}.${started.pid}`
  writeFileSync(temp, `${JSON.stringify(started)}\n`)
  try {
    linkSync(temp, recordFile(dir))
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
    throw error
  } finally {
    rmSync(temp)
  }
}

/** The port of the server that the sessions of `dir`, their .turtle, share: the one recorded there,
 *  while it runs and listens; else one started now, detached, in the project's directory, on a
 *  port nothing listens on, whose pid and port go in `dir` once it listens. Of two calls that
 *  start one at once, the one that records it first keeps it, and the other stops its own */
export async function ensureServer(dir: string, binary: string): Promise<number> {
  const text = read(recordFile(dir))
  if (text !== undefined) {
    const { pid, port } = JSON.parse(text) as Started
    if (alive(pid, process.kill) && (await listening(port))) return port
    // Gone: dropped, unless another call has recorded its own since
    if (read(recordFile(dir)) === text) rmSync(recordFile(dir), { force: true })
  }
  const port = await freePort()
  // A session of its own, so that the end of this process does not take the server along
  const child = spawn(binary, ['server', 'start', '--listen', `localhost:${port}`], {
    cwd: dirname(dir),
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
  if (record(dir, { pid: child.pid!, port })) return port
  // Another call's, recorded first
  child.kill()
  return ensureServer(dir, binary)
}

/** The server on the port, as doctor tells it: whether anything listens there, and the pid of the
 *  server ensureServer() started while it still runs, as stopServer() tells it */
export interface ServerState {
  /** The port of the server recorded: null with none */
  port: number | null
  listening: boolean
  started: number | null
}

/** The server recorded in `dir`, or else the one of a pid file of before, on `legacyPort` */
export async function serverState(dir: string, legacyPort = DEFAULT_PORT): Promise<ServerState> {
  const [[, started] = []] = recorded(dir, legacyPort)
  if (started === undefined) return { port: null, listening: false, started: null }
  const { pid, port } = started
  const on = await probe(port)
  const listening = on === 'listening'
  return { port, listening, started: alive(pid, process.kill) && on !== 'refused' ? pid : null }
}

/** A mobilecli server running on this machine, as its process table has it */
export interface Running {
  pid: number
  port: number
  /** The pid of the process that started it, while that runs: a run's Playwright, say. null once
   *  gone, as a session's CLI call is */
  parent: number | null
  /** The directory it runs in, null where the system does not say: a session's server runs in its
   *  project's directory, and a run's in the one the run was started in */
  cwd: string | null
}

/** How a mobilecli server's command line names its port */
const SERVER_COMMAND = /mobilecli\S*\s+server\s+start\b.*\s--listen[= ]\S*:(\d+)/

/** The mobilecli servers running on this machine, from ps, and the directory of each, from lsof
 *  on macOS and /proc on Linux. null where ps cannot read the processes, as in a sandbox */
export async function runningServers(): Promise<Running[] | null> {
  let table: string
  try {
    table = (await execFileAsync('ps', ['-axo', 'pid=,ppid=,command='])).stdout
  } catch {
    return null
  }
  const rows = table.split('\n').flatMap((line) => {
    const [, pid, ppid, command] = /^\s*(\d+)\s+(\d+)\s(.*)$/.exec(line) ?? []
    return pid === undefined ? [] : [{ pid: Number(pid), ppid: Number(ppid), command: command! }]
  })
  const pids = new Set(rows.map(({ pid }) => pid))
  const servers = rows.flatMap(({ pid, ppid, command }) => {
    const [, port] = SERVER_COMMAND.exec(command) ?? []
    // Its parent gone, init or launchd, pid 1, has it
    const parent = ppid > 1 && pids.has(ppid) ? ppid : null
    return port === undefined ? [] : [{ pid, port: Number(port), parent }]
  })
  const cwds = await directories(servers.map(({ pid }) => pid))
  return servers.map((server) => ({ ...server, cwd: cwds.get(server.pid) ?? null }))
}

/** The directory each process runs in, where the system says: none for one of another user's, say */
async function directories(pids: number[]): Promise<Map<number, string>> {
  const found = new Map<number, string>()
  if (pids.length === 0) return found
  if (process.platform === 'linux') {
    for (const pid of pids) {
      try {
        found.set(pid, readlinkSync(`/proc/${pid}/cwd`))
      } catch {
        // Not ours to read
      }
    }
    return found
  }
  // lsof fails a pid it cannot read, or that is gone, and still prints the others
  const output = await execFileAsync('lsof', ['-a', '-d', 'cwd', '-p', pids.join(','), '-Fn']).then(
    ({ stdout }) => stdout,
    (error: { stdout?: string }) => error.stdout ?? '',
  )
  let pid: number | undefined
  for (const line of output.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1))
    else if (line.startsWith('n') && pid !== undefined) found.set(pid, line.slice(1))
  }
  return found
}

/** The pids of the servers ensureServer() started that `dir`, a project's .turtle, records, and the
 *  one of a pid file of before */
export function startedIn(dir: string): number[] {
  return recorded(dir, DEFAULT_PORT).map(([, { pid }]) => pid)
}

/** What stopServer() did: stopped the server turtle started; found none of turtle's running; or
 *  could not stop it, which still runs with this pid */
export type Stopped = 'stopped' | 'none' | { running: number }

/** Stops the server ensureServer() started, if it did and it still runs, and the one a pid file of
 *  before names, on `legacyPort`. It asks the server, over mobilecli's own JSON-RPC, rather than
 *  sending it a signal: a sandbox keeps signals from a process another sandbox started, and each
 *  command of a Codex session has a sandbox of its own. The server has stopped once the port
 *  refuses connections, and only then does its record go, so that a server left running is still
 *  turtle's to stop. Resolves with what it did */
export async function stopServer(
  dir: string,
  kill = process.kill,
  legacyPort = DEFAULT_PORT,
): Promise<Stopped> {
  const done: Stopped[] = []
  for (const [file, started] of recorded(dir, legacyPort)) {
    done.push(await stop(file, started, kill))
  }
  // One still running is for a person to stop
  return (
    done.find((each) => typeof each === 'object') ?? (done.includes('stopped') ? 'stopped' : 'none')
  )
}

async function stop(
  file: string,
  { pid, port }: Started,
  kill: typeof process.kill,
): Promise<Stopped> {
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
  rmSync(file)
  return running ? 'stopped' : 'none'
}
