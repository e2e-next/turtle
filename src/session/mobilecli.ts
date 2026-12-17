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
import { sessionGoesOn } from './state.ts'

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

/** A record of a server: its file, the text read from it, and the server */
type Entry = [file: string, text: string, started: Started]

/** The servers `dir` records: the one ensureServer() started, and the one of a pid file of before,
 *  on `legacyPort` */
function recorded(dir: string, legacyPort: number): Entry[] {
  const found: Entry[] = []
  const text = read(recordFile(dir))
  if (text !== undefined) found.push([recordFile(dir), text, JSON.parse(text) as Started])
  const pid = read(pidFile(dir))
  if (pid !== undefined) found.push([pidFile(dir), pid, { pid: Number(pid), port: legacyPort }])
  return found
}

/** Drops the record read as `text`, unless another call has put its own in place since */
function drop(file: string, text: string): void {
  if (read(file) === text) rmSync(file, { force: true })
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

/** Whether a server recorded has gone: its process, or anything on its port. A port that a sandbox
 *  keeps this process from does not say, and the server is taken to run on */
const gone = async ({ pid, port }: Started, kill: typeof process.kill, reach: typeof probe) =>
  !alive(pid, kill) || (await reach(port)) === 'refused'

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
 *  till it has gone; else one started now, detached, in the project's directory, on a port nothing
 *  listens on, whose pid and port go in `dir` once it listens. Of two calls that start one at
 *  once, the one that records it first keeps it, and the other stops its own. `reach` is how a
 *  connection to a port goes, unless a test fakes a sandbox's */
export async function ensureServer(dir: string, binary: string, reach = probe): Promise<number> {
  const text = read(recordFile(dir))
  if (text !== undefined) {
    const started = JSON.parse(text) as Started
    if (!(await gone(started, process.kill, reach))) return started.port
    drop(recordFile(dir), text)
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
  return ensureServer(dir, binary, reach)
}

/** The server recorded, as doctor tells it: its port, and its pid while it still runs, as
 *  stopServer() tells it */
export interface ServerState {
  /** The port of the server recorded: null with none */
  port: number | null
  started: number | null
}

/** The server recorded in `dir`, or else the one of a pid file of before, on `legacyPort` */
export async function serverState(dir: string, legacyPort = DEFAULT_PORT): Promise<ServerState> {
  const [[, , started] = []] = recorded(dir, legacyPort)
  if (started === undefined) return { port: null, started: null }
  const { pid, port } = started
  return { port, started: (await gone(started, process.kill, probe)) ? null : pid }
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

/** This machine's processes, each with the pid of the one that started it, while that runs: null
 *  where ps cannot read them, as in a sandbox */
async function processes(): Promise<
  { pid: number; parent: number | null; command: string }[] | null
> {
  let table: string
  try {
    // Whole lines, however long: what a process of a session's is for is at the end of its own
    const args = ['-axww', '-o', 'pid=,ppid=,command=']
    table = (await execFileAsync('ps', args, { maxBuffer: 64 * 1024 * 1024 })).stdout
  } catch {
    return null
  }
  const rows = table.split('\n').flatMap((line) => {
    const [, pid, ppid, command] = /^\s*(\d+)\s+(\d+)\s(.*)$/.exec(line) ?? []
    return pid === undefined ? [] : [{ pid: Number(pid), ppid: Number(ppid), command: command! }]
  })
  const pids = new Set(rows.map(({ pid }) => pid))
  // Its parent gone, init or launchd, pid 1, has it
  return rows.map(({ pid, ppid, command }) => ({
    pid,
    parent: ppid > 1 && pids.has(ppid) ? ppid : null,
    command,
  }))
}

/** What listens to the log of an App on a real iPhone, or forwards its way to tunnel: a process of
 *  a session's own, with the session's directory, or mobilecli itself (ios-real-device) */
export interface SessionProcess {
  pid: number
  what: 'phone-log' | 'forward' | 'mobilecli'
  dir: string | null
  /** Whether something will end it: its session, open, or the call or process that started it */
  owned: boolean
}

const SESSION_PROCESS =
  /(phone-log|forward)-process\.[jt]s (.+)\/(?:phone-log\.jsonl|forward\.json) /
const LOGS_COMMAND = /mobilecli\S*\s+device\s+logs\b/

/** Those of this machine, whatever project's: null where ps cannot read them */
export async function sessionProcesses(): Promise<SessionProcess[] | null> {
  const rows = await processes()
  return (
    rows?.flatMap(({ pid, parent, command }): SessionProcess[] => {
      const [, what, dir] = SESSION_PROCESS.exec(command) ?? []
      if (dir !== undefined) {
        const owned = parent !== null || sessionGoesOn(dir)
        return [{ pid, what: what as 'phone-log' | 'forward', dir, owned }]
      }
      if (!LOGS_COMMAND.test(command)) return []
      return [{ pid, what: 'mobilecli', dir: null, owned: parent !== null }]
    }) ?? null
  )
}

/** The mobilecli servers running on this machine, from ps, and the directory of each, from lsof
 *  on macOS and /proc on Linux. null where ps cannot read the processes, as in a sandbox */
export async function runningServers(): Promise<Running[] | null> {
  const rows = await processes()
  if (rows === null) return null
  const servers = rows.flatMap(({ pid, parent, command }) => {
    const [, port] = SERVER_COMMAND.exec(command) ?? []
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
  return recorded(dir, DEFAULT_PORT).map(([, , { pid }]) => pid)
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
  for (const record of recorded(dir, legacyPort)) done.push(await stop(record, kill))
  // One still running is for a person to stop
  return (
    done.find((each) => typeof each === 'object') ?? (done.includes('stopped') ? 'stopped' : 'none')
  )
}

async function stop([file, text, started]: Entry, kill: typeof process.kill): Promise<Stopped> {
  const { pid, port } = started
  // Its process gone, or nothing on the port: what listens there now is someone else's
  const running = !(await gone(started, kill, probe))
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
  // Another call may have found it going meanwhile, and recorded one of its own: that one stays
  drop(file, text)
  return running ? 'stopped' : 'none'
}
