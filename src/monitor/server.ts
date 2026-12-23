// turtle monitor (run-monitor): a page of the runs of this directory, as they go. A server on this
// machine alone, which reads the runs' directories: the runs, in their batches, and every case of the
// directory with its last result (history.ts); each run's events as they are added to its
// events.jsonl; what a step did, in words (said.ts); and the evidence its page links, a step's
// action.log, net.jsonl and screenshot. It writes nothing else in them itself: its page's two buttons start,
// detached, turtle explain on a case that failed, which writes the case's explain.json, what it says
// going to the case's explain.log beside it, which the monitor opens for it, and turtle run of one
// case again, a run of its own (ai-failure-explain). It takes those POSTs from its own page alone,
// for a case of a run it has. A directory has one monitor, which .turtle/monitor.json names: a second
// one is refused, and turtle run starts one, detached, where there is none.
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
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import type { Writable } from 'node:stream'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Explained } from '../ai/explain.ts'
import { parseCase, readCase } from '../case/load.ts'
import { TurtleError } from '../errors.ts'
import type { CaseRecord } from '../evidence.ts'
import type { Lang } from '../lang.ts'
import { loadConfig } from '../load-config.ts'
import { EVENTS, type Logged } from '../report/events.ts'
import type { RunRecord } from '../report/reporter.ts'
import { alive } from '../session/mobilecli.ts'
import { version } from '../version.ts'
import {
  batch,
  batches,
  batchOf,
  type Indexed,
  later,
  numbered,
  type Options,
  overview,
  type RunRow,
} from './history.ts'
import { actionsOf, mockedOf, type Names } from './said.ts'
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
/** How often a run's events.jsonl is read for more, and the runs directory for another run */
const TAIL_MS = 250
const LIST_MS = 1_000
/** How long a run's directory may be without its first event before the run is taken for gone */
const FIRST_EVENT_MS = 10_000
/** A monitor turtle run started stops after as long with no run under way and no page open */
const IDLE_MINUTES = 30
/** How long turtle run waits for the monitor it starts */
const START_TIMEOUT = 5_000
/** How long a run the page started may take to make its directory, before it is taken for one
 *  that never started */
const RERUN_START_MS = 30_000

/** A run's directory, as turtle run names one: when the run started, in UTC, and -2, -3 … for one
 *  that started in the same second */
const RUN = /^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)(?:-\d+)?$/

/** What a page is sent: the runs of the directory, as it is connected and whenever they change;
 *  and of a run it follows, the run whole, as it is connected and whenever more than one case
 *  changed; a case that changed; and then the events themselves, for the page's log. All on the
 *  one connection a page keeps open: a browser gives a site few */
export type Message =
  | { kind: 'runs'; runs: RunRow[] }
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

/** The first event of the run whose events the file has, which turtle run writes: its process
 *  and the options it was given. Undefined till it is written, and for a file that starts with
 *  anything else */
function startOf(file: string): { pid: number; options: Options } | undefined {
  let fd: number
  try {
    fd = openSync(file, 'r')
  } catch {
    return undefined
  }
  try {
    // A line of a few hundred bytes
    const buffer = Buffer.alloc(4_096)
    const head = buffer.subarray(0, readSync(fd, buffer, 0, buffer.length, 0)).toString('utf8')
    const [first] = head.includes('\n') ? parsed([head.slice(0, head.indexOf('\n'))]) : []
    return first?.type === 'run-start' ? first : undefined
  } finally {
    closeSync(fd)
  }
}

/** Whether a run that does not say what it was given was a trial, under --to-step n: each case
 *  of its that passed ran n steps, or all its md has where that is fewer, and one at least has
 *  more, as the lock in its case.json counts them. A case that passed short of its md among
 *  others that ran further is no trial's: its ts leaves a step out */
function cutShort(dir: string, { cases }: RunRecord): boolean {
  const passed = cases.flatMap((entry) => {
    if (entry.result === 'failed' || entry.result === 'skipped') return []
    const lock = readJson<CaseRecord>(join(dir, entry.dir, 'case.json'))?.lock ?? {}
    const md = Object.keys(lock).filter((key) => /^s\d+$/.test(key)).length
    // No case.json to count by says nothing
    return md === 0 ? [] : [{ ran: entry.steps.length, md }]
  })
  const short = passed.find(({ ran, md }) => ran < md)
  return short !== undefined && passed.every(({ ran, md }) => ran === Math.min(short.ran, md))
}

/** The runs of a runs directory, the newest first, each in its batch and with its number in it:
 *  one that is over with how each of its cases ended. `kill` tells whether a run's process is
 *  there */
export function runsIndex(runs: string, kill = process.kill): () => Indexed[] {
  // A run that is over stays as it is, but for turtle triage, which writes its run.json again
  const ended = new Map<string, { mtimeMs: number; run: Indexed }>()
  const starts = new Map<string, ReturnType<typeof startOf>>()
  const one = (id: string): Indexed => {
    const [, day, hours, minutes, seconds] = RUN.exec(id)!
    const startedAt = `${day}T${hours}:${minutes}:${seconds}Z`
    const dir = join(runs, id)
    const report = join(dir, 'run.json')
    const start = starts.get(id) ?? startOf(join(dir, EVENTS))
    if (start !== undefined) starts.set(id, start)
    const options = start?.options ?? null
    const mtimeMs = statSync(report, { throwIfNoEntry: false })?.mtimeMs
    if (mtimeMs !== undefined) {
      const kept = ended.get(id)
      if (kept?.mtimeMs === mtimeMs) return kept.run
      const record = readJson<RunRecord>(report)
      if (record !== undefined) {
        const cases = record.cases.map(({ id: of, project, title, result, failure }) => ({
          id: of,
          project,
          title,
          result,
          step: failure?.step ?? null,
        }))
        const run: Indexed = {
          id,
          state: 'ended',
          startedAt,
          durationMs: record.durationMs,
          totals: record.totals,
          exitCode: record.exitCode,
          ...batchOf(options, cases),
          partial: options === null ? cutShort(dir, record) : options['to-step'] !== undefined,
          n: null,
          cases,
        }
        ended.set(id, { mtimeMs, run })
        return run
      }
    }
    // Without its first event, a directory made a moment ago is a run about to write it
    const running = start === undefined ? age(dir) < FIRST_EVENT_MS : alive(start.pid, kill)
    return {
      id,
      state: running ? 'running' : 'aborted',
      startedAt,
      durationMs: null,
      totals: null,
      exitCode: null,
      ...batchOf(options, []),
      partial: options?.['to-step'] !== undefined,
      n: null,
      cases: [],
    }
  }
  return () => {
    const names = existsSync(runs) ? readdirSync(runs).filter((name) => RUN.test(name)) : []
    return numbered(names.sort().reverse().map(one))
  }
}

/** The cases of a cases directory, by the names of its md files, each with its md's title: none
 *  for a directory that is not there */
function catalogOf(cases: string | undefined): { id: string; title: string | null }[] {
  if (cases === undefined || !existsSync(cases)) return []
  return readdirSync(cases)
    .filter((name) => name.endsWith('.md'))
    .map((name) => {
      const id = name.slice(0, -'.md'.length)
      return { id, title: readCase(cases, id).title }
    })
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

/** What a project calls its App's elements, by their testIDs, and its requests, by their keys:
 *  names.json beside turtle.config.ts, in git, which a person or an agent writes */
const NAMES = 'names.json'

/** names.json of the directory: none is no name, and so is one that does not read, with why in
 *  the page's language */
function readNames(cwd: string, lang: Lang): { names: Names; problem: string | null } {
  const file = join(cwd, NAMES)
  if (!existsSync(file)) return { names: {}, problem: null }
  let names: unknown
  try {
    names = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    const why = (error as Error).message
    const problem =
      lang === 'zh' ? `${NAMES} 不是合法的 JSON：${why}` : `${NAMES} is not valid JSON: ${why}`
    return { names: {}, problem }
  }
  if (
    typeof names !== 'object' ||
    names === null ||
    !Object.values(names).every((name) => typeof name === 'string')
  ) {
    const problem =
      lang === 'zh'
        ? `${NAMES} 要写成 { "<testID>": "<名字>" }`
        : `${NAMES} must be { "<testID>": "<name>" }`
    return { names: {}, problem }
  }
  return { names: names as Names, problem: null }
}

/** A case's md as the page shows it */
export interface CaseMd {
  /** From the directory the monitor is of */
  file: string
  text: string
  /** What each step expects, in the md's order. `changed`: the step is no longer what the run ran,
   *  and what it expects now is not sent as what was expected then */
  steps: { expect: string | null; changed: boolean }[]
  /** Anything the lock has changed since the run */
  changed: boolean
}

/** The md of a case, against the hashes `lock` a run kept of it: none yet, for a case under way,
 *  whose md is taken as it is. Undefined where there is no such md */
function mdOf(
  { cwd, cases }: { cwd: string; cases: string | undefined },
  id: string,
  lock: Record<string, string> | undefined,
): CaseMd | undefined {
  if (cases === undefined || /[/\\\0]/.test(id)) return undefined
  const path = join(cases, `${id}.md`)
  if (!statSync(path, { throwIfNoEntry: false })?.isFile()) return undefined
  const text = readFileSync(path, 'utf8')
  const { steps, ctxHash } = parseCase(text)
  const now = Object.fromEntries([
    ['ctx', ctxHash],
    ...steps.map(({ hash }, i) => [`s${i + 1}`, hash]),
  ]) as Record<string, string>
  const differs = (key: string) => lock !== undefined && lock[key] !== now[key]
  return {
    file: relative(cwd, path),
    text,
    steps: steps.map(({ expect }, i) => {
      const changed = differs(`s${i + 1}`)
      return { expect: changed ? null : expect, changed }
    }),
    changed: Object.keys({ ...lock, ...now }).some(differs),
  }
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

/** Starts the monitor of `cwd`, whose runs are in `runs` and whose mds in `cases`: on `port`, or
 *  one the system gives when it is taken. With idleMs, it stops once no run has been under way
 *  and no page open for as long. `explain`: the config has a judge, which explains a failure.
 *  `start` starts a turtle command for the page's buttons, its output going to the file `log`.
 *  A directory that has a monitor already is USAGE */
export async function startMonitor({
  cwd,
  runs,
  cases,
  port = PORT,
  idleMs,
  kill = process.kill,
  explain = false,
  start = startDetached,
}: {
  cwd: string
  runs: string
  cases?: string
  port?: number
  idleMs?: number
  kill?: typeof process.kill
  explain?: boolean
  start?: (args: string[], cwd: string, log: string) => void
}): Promise<Monitor> {
  // Read once, as it starts: the page asks this server what it knows to answer, and the page of
  // a newer turtle, put in its place while it runs, would ask it what it does not
  const page = readFileSync(new URL('../../assets/monitor.html', import.meta.url))
  await claim(cwd)
  const index = runsIndex(runs, kill)
  /** The runs as a list has them: without how each case of each ended */
  const list = (): RunRow[] => index().map(({ cases: _cases, ...row }) => row)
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
    const write = (message: Message) => void response.write(`data: ${JSON.stringify(message)}\n\n`)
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

  /** Sends the runs now, and again whenever they change: returns what stops it */
  const listed = (write: (message: Message) => void): (() => void) => {
    let sent = ''
    const tick = () => {
      const rows = list()
      const text = JSON.stringify(rows)
      if (text !== sent) write({ kind: 'runs', runs: rows })
      sent = text
    }
    const timer = setInterval(tick, LIST_MS)
    tick()
    return () => clearInterval(timer)
  }

  /** The case of a run the path names, the run then the case's directory in it, as run.json has
   *  them: undefined for a run the index does not have, or a case it did not run */
  const caseOf = (segments: string[]) => {
    const [id, ...dir] = segments
    if (id === undefined || !index().some((run) => run.id === id)) return undefined
    const record = readJson<RunRecord>(join(runs, id, 'run.json'))
    const entry = record?.cases.find((one) => one.dir === dir.join('/'))
    return entry === undefined ? undefined : { id, record: record!, entry }
  }
  /** A case's explain.json, and whether the process of one under way is there */
  const explanation = (id: string, dir: string) => {
    const explained = readJson<Explained>(join(runs, id, dir, 'explain.json'))
    if (explained === undefined) return null
    const { status, pid } = explained
    return { ...explained, alive: status === 'running' && pid !== undefined && alive(pid, kill) }
  }
  /** What the page's buttons start, its output going to `log`: 202 once it is started, with when,
   *  to the second, as a run's directory is named, and the log, from the directory. Returns when */
  const started = (response: ServerResponse, args: string[], log: string): string => {
    // Before it starts: the run's directory is named by a time no earlier
    const startedAt = `${new Date().toISOString().slice(0, 19)}Z`
    start(args, cwd, log)
    response.writeHead(202, { 'content-type': TYPES['.json'], 'cache-control': 'no-store' })
    response.end(JSON.stringify({ startedAt, log: relative(cwd, log) }))
    return startedAt
  }
  /** The run of a case again started last, till the index has a run that started since: before
   *  its process has made its directory, nothing else says it is under way */
  let rerun: { startedAt: string; until: number } | null = null
  const press = (
    request: IncomingMessage,
    response: ServerResponse,
    button: string,
    segments: string[],
  ): void => {
    // A page of another site, or none, has another Origin, or none: what it asks starts nothing
    if (request.headers.origin !== `http://${request.headers.host}`) {
      return refuse(response, 403, 'turtle monitor takes this from its own page alone')
    }
    const found = caseOf(segments)
    if (found === undefined) return refuse(response, 404, 'no such case in the runs')
    const { id, record, entry } = found
    if (button === 'explain') {
      if (!explain) return refuse(response, 409, 'turtle.config.ts has no judge to explain with')
      if (entry.result !== 'failed' || entry.failure === null || entry.failure.step === null) {
        return refuse(response, 409, `${entry.dir} did not fail in a step: nothing to explain`)
      }
      if (explanation(id, entry.dir)?.alive) {
        return refuse(response, 409, `the explanation of ${entry.dir} is under way already`)
      }
      // The case's own, beside its explain.json: two cases explained at once write two
      started(
        response,
        ['explain', join(runs, id), '--case', entry.dir],
        join(runs, id, entry.dir, 'explain.log'),
      )
      return
    }
    const all = index()
    const since = rerun?.startedAt ?? ''
    if (rerun !== null && (Date.now() > rerun.until || all.some((run) => run.startedAt >= since))) {
      rerun = null
    }
    if (rerun !== null || all.some(({ state }) => state === 'running')) {
      return refuse(response, 409, 'a run is under way here: a case runs again once it is over')
    }
    const device = record.devices?.[entry.project]?.id
    // One at a time, as the runs are
    const startedAt = started(
      response,
      [
        'run',
        '--case',
        entry.id,
        '--project',
        entry.project,
        ...(device === undefined ? [] : ['--device', device]),
      ],
      join(cwd, '.turtle', 'run.log'),
    )
    rerun = { startedAt, until: Date.now() + RERUN_START_MS }
  }

  const handle = (request: IncomingMessage, response: ServerResponse): void => {
    busyAt = Date.now()
    // A page of another site that resolves its name to this machine has another Host
    const { host } = request.headers
    if (host !== `${HOST}:${bound}` && host !== `localhost:${bound}`) {
      return refuse(response, 403, 'turtle monitor answers on this machine alone')
    }
    const url = new URL(request.url ?? '/', `http://${HOST}`)
    const path = url.pathname
    let segments: string[]
    try {
      segments = path.split('/').filter(Boolean).map(decodeURIComponent)
    } catch {
      return refuse(response, 400, 'a path turtle monitor cannot read')
    }
    const [first, second, third, fourth] = segments
    const button = first === 'api' && (second === 'explain' || second === 'rerun')
    if (request.method === 'POST' && button && segments.length > 2) {
      return press(request, response, second, segments.slice(2))
    }
    if (request.method !== 'GET') {
      return refuse(response, 405, 'turtle monitor only reads, but for its two buttons')
    }
    if (segments.length === 0) {
      response.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
      })
      response.end(page)
      return
    }
    if (first === 'api' && second === 'info' && segments.length === 2) {
      return json(response, { turtle: version, cwd, runs, explain })
    }
    if (first === 'api' && second === 'explain' && segments.length > 2) {
      const found = caseOf(segments.slice(2))
      if (found === undefined) return refuse(response, 404, 'no such case in the runs')
      return json(response, explanation(found.id, found.entry.dir))
    }
    if (first === 'api' && second === 'later' && segments.length === 3) {
      const all = index()
      if (!all.some((run) => run.id === third)) return refuse(response, 404, `no run ${third}`)
      return json(response, later(all, third!))
    }
    if (first === 'api' && second === 'runs' && segments.length === 2) {
      return json(response, list())
    }
    if (first === 'api' && second === 'overview' && segments.length === 2) {
      const all = index()
      return json(response, { cases: overview(all, catalogOf(cases)), batches: batches(all) })
    }
    if (first === 'api' && second === 'batches' && segments.length === 3) {
      const found = batch(index(), third!)
      if (found === undefined) return refuse(response, 404, `no batch ${third}`)
      return json(response, found)
    }
    if (first === 'api' && second === 'runs' && third === 'stream' && segments.length === 3) {
      const { write, opened } = stream(request, response)
      opened(listed(write))
      return
    }
    if (first === 'api' && second === 'runs' && fourth === 'stream' && segments.length === 4) {
      if (!RUN.test(third!) || !existsSync(join(runs, third!))) {
        return refuse(response, 404, `no run ${third}`)
      }
      const { write, opened } = stream(request, response)
      // The runs first: the page names the run it follows by its batch and its number in it
      const stops = [listed(write), follow(runs, third!, write, kill)]
      opened(() => stops.forEach((stop) => stop()))
      return
    }
    if (first === 'api' && second === 'actions') {
      const file = fileOf(runs, [...segments.slice(2), 'action.log'])
      if (file === undefined) return refuse(response, 404, 'no such step in the runs')
      // The page's language: English but where it asks for Chinese
      const lang = url.searchParams.get('lang') === 'zh' ? 'zh' : 'en'
      const { names, problem } = readNames(cwd, lang)
      const net = fileOf(runs, [...segments.slice(2), 'net.jsonl'])
      return json(response, {
        actions: [
          ...actionsOf(readFileSync(file, 'utf8'), names, lang),
          ...(net === undefined ? [] : mockedOf(readFileSync(net, 'utf8'), names, lang)),
        ],
        // Written after action.log: the page asks again where it had not come
        net: net !== undefined,
        problem,
      })
    }
    if (first === 'api' && second === 'md' && third !== undefined) {
      const kept = fileOf(runs, [...segments.slice(3), 'case.json'])
      const lock = kept === undefined ? undefined : readJson<CaseRecord>(kept)?.lock
      const md = mdOf({ cwd, cases }, third, lock)
      if (md === undefined) return refuse(response, 404, `no md of ${third}`)
      return json(response, md)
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
  const { runs, cases, judge } = (await loadConfig(cwd)).metadata.turtle
  const up = await startMonitor({
    cwd,
    runs,
    cases,
    explain: judge !== undefined,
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

/** Starts the turtle command with `args` in `cwd`, detached, as the monitor is started below: it
 *  outlives the monitor, which may stop once idle. What it says goes to `log`, which the next one
 *  given it writes over: where it fails before it writes anything else, that says why. A log
 *  that cannot be opened is thrown, and the request that asked is answered 500 */
export function startDetached(args: string[], cwd: string, log: string): void {
  mkdirSync(dirname(log), { recursive: true })
  const fd = openSync(log, 'w')
  try {
    const child = spawn(process.execPath, [CLI, ...args], {
      cwd,
      detached: true,
      stdio: ['ignore', fd, fd],
    })
    // A node that cannot start says so as an event, which unheard would end the monitor
    child.once('error', () => {})
    child.unref()
  } finally {
    closeSync(fd)
  }
}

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
