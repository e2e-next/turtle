// turtle monitor (run-monitor): a page of the runs of this directory, as they go. A server on this
// machine alone, which reads the runs' directories and writes nothing in them: the list of the
// runs, each run's events as they are added to its events.jsonl, and the evidence its page links,
// a step's action.log and screenshot. A directory has one monitor, which .turtle/monitor.json
// names: a second one is refused, and turtle run starts one, detached, where there is none.
import { spawn } from 'node:child_process'
import {
  closeSync,
  createReadStream,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import {
  createServer,
  get,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, resolve, sep } from 'node:path'
import type { Writable } from 'node:stream'
import { setTimeout as sleep } from 'node:timers/promises'
import { TurtleError } from '../errors.ts'
import { loadConfig } from '../load-config.ts'
import { EVENTS, type Logged } from '../report/events.ts'
import type { RunRecord } from '../report/reporter.ts'
import { alive } from '../session/mobilecli.ts'
import { version } from '../version.ts'
import { abort, type CaseState, counts, eventsOf, fold, initial, type RunState } from './state.ts'

/** What the command ends with, as cli.ts prints it */
interface Output {
  data: unknown
  text: string
}

/** The port a monitor takes where it is free: another directory's monitor, or anything else on
 *  it, and this one takes a port the system gives */
export const PORT = 8878
/** This machine alone: the evidence has the App's screens */
const HOST = '127.0.0.1'
/** The runs the list has, the newest first */
const LISTED = 50
/** How often a run's events.jsonl is read for more, and the runs directory for another run */
const TAIL_MS = 250
const LIST_MS = 1_000
/** How long a run's directory may be without its first event before the run is taken for gone */
const FIRST_EVENT_MS = 10_000
/** A monitor turtle run started stops after as long with no run under way and no page open */
const IDLE_MINUTES = 30
/** How long turtle run waits for the monitor it starts */
const START_TIMEOUT = 5_000

/** A run's directory, as turtle run names one: when the run started, in UTC, and -2, -3 … for one
 *  that started in the same second */
const RUN = /^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)(?:-\d+)?$/

/** A run in the list */
export interface RunRow {
  id: string
  state: 'running' | 'ended' | 'aborted'
  /** As its directory is named */
  startedAt: string
  /** Of a run that is over */
  totals: RunRecord['totals'] | null
  exitCode: number | null
}

/** What a page following a run is sent: the run whole, as it is connected and whenever more than
 *  one case changed; a case that changed; and then the events themselves, for the page's log */
export type Message =
  | { kind: 'run'; now: string; run: RunState; counts: ReturnType<typeof counts> }
  | { kind: 'case'; case: CaseState; counts: ReturnType<typeof counts> }
  | { kind: 'log'; events: Logged[] }

function readJson<T>(path: string): T | undefined {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T
  } catch {
    // Not there, or being written
    return undefined
  }
}

/** The whole lines a file has from `offset` on, and where the next ones start */
function readLines(file: string, offset: number): { lines: string[]; offset: number } {
  let fd: number
  try {
    fd = openSync(file, 'r')
  } catch {
    return { lines: [], offset }
  }
  try {
    const more = fstatSync(fd).size - offset
    if (more <= 0) return { lines: [], offset }
    const buffer = Buffer.alloc(more)
    const read = readSync(fd, buffer, 0, more, offset)
    // A line is whole once its newline is written
    const end = buffer.subarray(0, read).lastIndexOf(10)
    if (end === -1) return { lines: [], offset }
    const lines = buffer.subarray(0, end).toString('utf8').split('\n')
    return { lines: lines.filter((line) => line !== ''), offset: offset + end + 1 }
  } finally {
    closeSync(fd)
  }
}

/** The events among the lines: a line that is no JSON is left out */
function parsed(lines: string[]): Logged[] {
  return lines.flatMap((line) => {
    try {
      return [JSON.parse(line) as Logged]
    } catch {
      return []
    }
  })
}

/** How old a directory is, in ms: one that is not there is as old as can be */
const age = (dir: string): number =>
  Date.now() - (statSync(dir, { throwIfNoEntry: false })?.birthtimeMs ?? 0)

/** The process of the run whose events the file has, from the first of them, which turtle run
 *  writes: undefined till it is written */
function pidOf(file: string): number | undefined {
  let fd: number
  try {
    fd = openSync(file, 'r')
  } catch {
    return undefined
  }
  try {
    // The first event is a line of a few hundred bytes
    const buffer = Buffer.alloc(4_096)
    const head = buffer.subarray(0, readSync(fd, buffer, 0, buffer.length, 0)).toString('utf8')
    const [first] = head.includes('\n') ? parsed([head.slice(0, head.indexOf('\n'))]) : []
    return first?.type === 'run-start' ? first.pid : undefined
  } finally {
    closeSync(fd)
  }
}

/** The runs of a runs directory, the newest first. `kill` tells whether a run's process is there */
export function runsLister(runs: string, kill = process.kill): () => RunRow[] {
  // A run that is over stays as it is, but for turtle triage, which writes its run.json again
  const ended = new Map<string, { mtimeMs: number; row: RunRow }>()
  const pids = new Map<string, number>()
  const row = (id: string): RunRow => {
    const [, day, hours, minutes, seconds] = RUN.exec(id)!
    const startedAt = `${day}T${hours}:${minutes}:${seconds}Z`
    const dir = join(runs, id)
    const report = join(dir, 'run.json')
    const mtimeMs = statSync(report, { throwIfNoEntry: false })?.mtimeMs
    if (mtimeMs !== undefined) {
      const kept = ended.get(id)
      if (kept?.mtimeMs === mtimeMs) return kept.row
      const record = readJson<RunRecord>(report)
      if (record !== undefined) {
        const { totals, exitCode } = record
        const made: RunRow = { id, state: 'ended', startedAt, totals, exitCode }
        ended.set(id, { mtimeMs, row: made })
        return made
      }
    }
    const pid = pids.get(id) ?? pidOf(join(dir, EVENTS))
    if (pid !== undefined) pids.set(id, pid)
    // Without its first event, a directory made a moment ago is a run about to write it
    const running = pid === undefined ? age(dir) < FIRST_EVENT_MS : alive(pid, kill)
    return { id, state: running ? 'running' : 'aborted', startedAt, totals: null, exitCode: null }
  }
  return () => {
    const names = existsSync(runs) ? readdirSync(runs).filter((name) => RUN.test(name)) : []
    return names.sort().reverse().slice(0, LISTED).map(row)
  }
}

/** Follows a run: sends it whole, then what changes as events are added, till the run is over or
 *  its process is gone. Returns what stops the following */
export function follow(
  runs: string,
  id: string,
  send: (message: Message) => void,
  kill = process.kill,
): () => void {
  const dir = join(runs, id)
  const file = join(dir, EVENTS)
  const run = initial(id)
  const whole = (): Message => ({
    kind: 'run',
    now: new Date().toISOString(),
    run,
    counts: counts(run),
  })
  let offset = 0
  let first = true
  let timer: NodeJS.Timeout | undefined
  const stop = () => clearInterval(timer)

  const take = (events: Logged[]): void => {
    const changed = new Set<CaseState>()
    let all = first
    for (const event of events) {
      const one = fold(run, event)
      if (one === undefined) all = true
      else changed.add(one)
    }
    if (all) send(whole())
    else for (const one of changed) send({ kind: 'case', case: one, counts: counts(run) })
    // After the cases they are of, whose sentences the page's log says them in
    if (events.length > 0) send({ kind: 'log', events })
    first = false
  }

  const tick = (): void => {
    // Before the read: what a process wrote last is read after it is found gone
    const gone = run.pid !== null && !alive(run.pid, kill)
    const read = readLines(file, offset)
    offset = read.offset
    take(parsed(read.lines))
    if (run.state === 'ended') return stop()
    // No event at all, in a directory made a while ago: turtle run never got to its first
    const never = offset === 0 && age(dir) > FIRST_EVENT_MS
    if (gone || never) {
      abort(run)
      send(whole())
      stop()
    }
  }

  // A run from before turtle kept events: its run.json, as the events it would have left
  const record = existsSync(file) ? undefined : readJson<RunRecord>(join(dir, 'run.json'))
  if (record !== undefined) {
    take(eventsOf(record))
    return stop
  }
  timer = setInterval(tick, TAIL_MS)
  tick()
  return stop
}

const TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
}

/** The file of a run the path names, the run first: undefined for one outside the run's directory,
 *  or that is not there */
function fileOf(runs: string, segments: string[]): string | undefined {
  const [id, ...rest] = segments
  if (id === undefined || !RUN.test(id) || rest.length === 0) return undefined
  if (rest.some((segment) => segment.includes('\0'))) return undefined
  const dir = resolve(runs, id)
  const file = resolve(dir, ...rest)
  if (!file.startsWith(dir + sep)) return undefined
  return statSync(file, { throwIfNoEntry: false })?.isFile() ? file : undefined
}

/** A monitor that is up */
export interface Monitor {
  url: string
  close(): Promise<void>
  /** Resolves once it has stopped: closed, or idle for as long as it was given */
  closed: Promise<void>
}

/** .turtle/monitor.json: the monitor of the directory, whose url is null till it listens */
interface Claim {
  pid: number
  url: string | null
}

const claimFile = (cwd: string) => join(cwd, '.turtle', 'monitor.json')

/** What answers at a monitor's address says of itself: 'refused' where nothing listens, 'unknown'
 *  where the connection failed any other way, as every one does in a sandbox without network,
 *  and null for an answer no monitor gives. On a connection of its own, which fails as the
 *  system says */
function saidAt(url: string): Promise<{ cwd?: unknown } | null | 'refused' | 'unknown'> {
  return new Promise((resolve) => {
    const asked = get(`${url}/api/info`, { agent: false, timeout: 1_000 }, (response) => {
      let text = ''
      response.setEncoding('utf8')
      response.on('data', (chunk: string) => (text += chunk))
      response.on('end', () => {
        try {
          resolve(JSON.parse(text) as { cwd?: unknown } | null)
        } catch {
          resolve(null)
        }
      })
    })
    asked.on('timeout', () => asked.destroy(new Error('no answer in time')))
    asked.on('error', ({ code }: NodeJS.ErrnoException) =>
      resolve(code === 'ECONNREFUSED' ? 'refused' : 'unknown'),
    )
  })
}

/** A directory as the file system names it: it may be reached through a link */
function real(dir: string): string {
  try {
    return realpathSync(dir)
  } catch {
    return dir
  }
}

/** The monitor of the directory that is up, or starting: null for none. A pid alone does not say,
 *  as another process may have it by now: the monitor says which directory it is of. One that
 *  cannot be asked is taken to be up */
export async function runningMonitor(cwd: string, kill = process.kill): Promise<Claim | null> {
  const claim = readJson<Claim>(claimFile(cwd))
  if (claim === undefined || !alive(claim.pid, kill)) return null
  if (claim.url === null) return claim
  const said = await saidAt(claim.url)
  if (said === 'unknown') return claim
  if (said === 'refused' || typeof said?.cwd !== 'string') return null
  return real(said.cwd) === real(cwd) ? claim : null
}

/** Makes this process the monitor of the directory, or says which one is */
async function claim(cwd: string): Promise<void> {
  const file = claimFile(cwd)
  mkdirSync(join(cwd, '.turtle'), { recursive: true })
  for (const again of [true, false]) {
    try {
      // Fails on a file there already: making it is the check
      writeFileSync(file, `${JSON.stringify({ pid: process.pid, url: null })}\n`, { flag: 'wx' })
      return
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    const found = await runningMonitor(cwd)
    if (found !== null || !again) {
      const where = found?.url ? `, at ${found.url}` : ''
      throw new TurtleError('USAGE', `a monitor of this directory is running already${where}`, {
        hint: 'Open it: one monitor shows every run of the directory',
        data: found,
      })
    }
    // Left by a monitor that is gone
    rmSync(file, { force: true })
  }
}

/** Listens on the port, and resolves with the one it got */
function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, HOST, () => {
      server.off('error', reject)
      resolve((server.address() as AddressInfo).port)
    })
  })
}

/** Starts the monitor of `cwd`, whose runs are in `runs`: on `port`, or one the system gives when
 *  it is taken. With idleMs, it stops once no run has been under way and no page open for as
 *  long. A directory that has a monitor already is USAGE */
export async function startMonitor({
  cwd,
  runs,
  port = PORT,
  idleMs,
  kill = process.kill,
}: {
  cwd: string
  runs: string
  port?: number
  idleMs?: number
  kill?: typeof process.kill
}): Promise<Monitor> {
  await claim(cwd)
  const list = runsLister(runs, kill)
  /** What stops each page's following, by its response */
  const pages = new Map<ServerResponse, () => void>()
  let busyAt = Date.now()
  /** The port it listens on, once it does */
  let bound = 0

  const json = (response: ServerResponse, value: unknown) => {
    response.writeHead(200, { 'content-type': TYPES['.json'], 'cache-control': 'no-store' })
    response.end(JSON.stringify(value))
  }
  const refuse = (response: ServerResponse, status: number, message: string) => {
    response.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' })
    response.end(`${message}\n`)
  }
  /** A response that stays open, and what writes a message on it */
  const stream = (request: IncomingMessage, response: ServerResponse) => {
    response.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
    })
    const write = (message: unknown) => void response.write(`data: ${JSON.stringify(message)}\n\n`)
    const opened = (stop: () => void) => {
      pages.set(response, stop)
      request.once('close', () => {
        stop()
        pages.delete(response)
        busyAt = Date.now()
      })
    }
    return { write, opened }
  }

  const handle = (request: IncomingMessage, response: ServerResponse): void => {
    busyAt = Date.now()
    // A page of another site that resolves its name to this machine has another Host
    const { host } = request.headers
    if (host !== `${HOST}:${bound}` && host !== `localhost:${bound}`) {
      return refuse(response, 403, 'turtle monitor answers on this machine alone')
    }
    if (request.method !== 'GET') return refuse(response, 405, 'turtle monitor only reads')
    const path = new URL(request.url ?? '/', `http://${HOST}`).pathname
    let segments: string[]
    try {
      segments = path.split('/').filter(Boolean).map(decodeURIComponent)
    } catch {
      return refuse(response, 400, 'a path turtle monitor cannot read')
    }
    const [first, second, third, fourth] = segments
    if (segments.length === 0) {
      // Read at each request: a page of a newer turtle shows without a restart
      response.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
      })
      response.end(readFileSync(new URL('../../assets/monitor.html', import.meta.url)))
      return
    }
    if (first === 'api' && second === 'info' && segments.length === 2) {
      return json(response, { turtle: version, cwd, runs })
    }
    if (first === 'api' && second === 'runs' && segments.length === 2) {
      return json(response, list())
    }
    if (first === 'api' && second === 'runs' && third === 'stream' && segments.length === 3) {
      const { write, opened } = stream(request, response)
      let sent = ''
      const tick = () => {
        const rows = list()
        const text = JSON.stringify(rows)
        if (text !== sent) write({ kind: 'runs', runs: rows })
        sent = text
      }
      const timer = setInterval(tick, LIST_MS)
      opened(() => clearInterval(timer))
      tick()
      return
    }
    if (first === 'api' && second === 'runs' && fourth === 'stream' && segments.length === 4) {
      if (!RUN.test(third!) || !existsSync(join(runs, third!))) {
        return refuse(response, 404, `no run ${third}`)
      }
      const { write, opened } = stream(request, response)
      opened(follow(runs, third!, write, kill))
      return
    }
    if (first === 'files') {
      const file = fileOf(runs, segments.slice(1))
      if (file === undefined) return refuse(response, 404, 'no such file in the runs')
      // Text as text, whatever it says: nothing of a run is shown as a page of this origin
      response.writeHead(200, {
        'content-type': TYPES[extname(file)] ?? 'text/plain; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      })
      createReadStream(file).pipe(response)
      return
    }
    refuse(response, 404, 'not found')
  }

  // Whatever a request does, the monitor stays up
  const server = createServer((request, response) => {
    try {
      handle(request, response)
    } catch (error) {
      if (!response.headersSent) refuse(response, 500, String(error))
      else response.end()
    }
  })
  let stopped!: () => void
  const closed = new Promise<void>((resolve) => (stopped = resolve))
  let idle: NodeJS.Timeout | undefined
  const close = async (): Promise<void> => {
    clearInterval(idle)
    for (const [response, stop] of pages) {
      stop()
      response.end()
    }
    const closing = new Promise((resolve) => server.close(resolve))
    // A browser keeps a connection open for its next request
    server.closeAllConnections()
    await closing
    // Its own alone: another monitor may have taken the directory since
    if (readJson<Claim>(claimFile(cwd))?.pid === process.pid)
      rmSync(claimFile(cwd), { force: true })
    stopped()
  }

  try {
    bound = await listen(server, port).catch((error: NodeJS.ErrnoException) =>
      error.code === 'EADDRINUSE' ? listen(server, 0) : Promise.reject(error),
    )
  } catch (error) {
    rmSync(claimFile(cwd), { force: true })
    throw error
  }
  const url = `http://${HOST}:${bound}`
  writeFileSync(claimFile(cwd), `${JSON.stringify({ pid: process.pid, url })}\n`)

  if (idleMs !== undefined) {
    idle = setInterval(
      () => {
        if (pages.size > 0 || list().some(({ state }) => state === 'running')) busyAt = Date.now()
        else if (Date.now() - busyAt > idleMs) void close()
      },
      Math.min(idleMs, 10_000),
    )
  }
  return { url, close, closed }
}

/** turtle monitor, in the directory `cwd`: up till it is interrupted, or idle for --idle minutes.
 *  Its address goes to `err` as it starts, where a person reads it */
export async function monitor(
  options: { idle?: string },
  { cwd, err }: { cwd: string; err: Writable },
): Promise<Output> {
  const { idle } = options
  if (idle !== undefined && !/^[1-9]\d*$/.test(idle)) {
    throw new TurtleError('USAGE', `--idle takes a number of minutes, not ${idle}`, {
      hint: 'turtle monitor --idle 30 stops after 30 minutes with no run under way and no page open',
    })
  }
  const { runs } = (await loadConfig(cwd)).metadata.turtle
  const up = await startMonitor({
    cwd,
    runs,
    ...(idle !== undefined && { idleMs: Number(idle) * 60_000 }),
  })
  err.write(`turtle monitor: ${up.url}\n`)
  const stop = () => void up.close()
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  await up.closed
  process.off('SIGINT', stop)
  process.off('SIGTERM', stop)
  return { data: { url: up.url }, text: '' }
}

/** The turtle command, as source or as built */
const CLI = join(import.meta.dirname, '..', `cli${extname(import.meta.filename)}`)

/** The address of the directory's monitor, which is started where there is none: detached, so that
 *  it outlives the run that started it, and stops by itself once idle. Rejects where none comes up */
export async function ensureMonitor(cwd: string, kill = process.kill): Promise<string> {
  const found = await runningMonitor(cwd, kill)
  if (found?.url) return found.url
  // One that is starting is waited for as well
  const child =
    found === null
      ? spawn(process.execPath, [CLI, 'monitor', '--idle', String(IDLE_MINUTES)], {
          cwd,
          detached: true,
          stdio: 'ignore',
        })
      : undefined
  // A node that cannot start says so as an event, which unheard would end this process
  let failure: Error | undefined
  child?.once('error', (error) => (failure = error))
  child?.unref()
  const deadline = performance.now() + START_TIMEOUT
  for (;;) {
    const made = readJson<Claim>(claimFile(cwd))
    // The one started here, by its pid: a file a monitor long gone left may still be there
    if (made?.url && (child === undefined || made.pid === child.pid)) return made.url
    if (failure !== undefined || (child !== undefined && child.exitCode !== null)) {
      // Another one may have taken the directory first, which refuses this one
      const other = await runningMonitor(cwd, kill)
      if (other?.url) return other.url
      throw new Error(failure?.message ?? 'it stopped as it started')
    }
    if (performance.now() > deadline) throw new Error(`it did not start in ${START_TIMEOUT} ms`)
    await sleep(50)
  }
}
