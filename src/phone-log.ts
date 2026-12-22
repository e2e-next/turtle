// The log of a real iPhone's App (ios-real-device). iOS keeps none that a Mac can read later, as
// logcat and a simulator's log show are read, so turtle listens from the start, by mobilecli device
// logs, and reads what it kept. The App's own lines alone are kept: Apple's frameworks log some
// thousands in the App's process at each start. That the App died is in no line of its own: turtle
// says so from its process, with the crash report iOS wrote. A run's worker listens in its own
// process; a session, whose commands are a process each, in one of its own, as its forward is.
import { type ChildProcess, spawn } from 'node:child_process'
import { closeSync, openSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as sleep } from 'node:timers/promises'
import { AGENT_RESTARTED } from './engine/ios.ts'
import { type Exec, LEVEL, LOG_LINES, localTime, UNCAUGHT } from './engine/ios-app.ts'
import { appRuns, ended, executableOf } from './engine/ios-device.ts'
import { NOTHING_CAME } from './wifi-proxy.ts'

/** What is kept of an entry: when this Mac had it, which a time of a step or a session is compared
 *  with, as the phone's clock is its own; its process and its time by the phone's clock; and the
 *  App's own line as logcat writes it. One with no line is the first of its process */
export interface Kept {
  at: number
  pid: number
  time: string
  line?: string
}

/** An entry of mobilecli device logs, a line of JSON each */
interface Entry {
  timestamp: string
  message: string
  level: string
  subsystem?: string
  category?: string
  pid: number
}

/** What is kept of each line mobilecli writes, one after the other: undefined for nothing. `exe` is
 *  the tag of a line with no subsystem */
export function keptOf(exe: string): (line: string, at: number) => Kept | undefined {
  let known: number | undefined
  return (line, at) => {
    let entry: Entry
    try {
      entry = JSON.parse(line) as Entry
    } catch {
      // mobilecli's error, which is JSON over several lines
      return undefined
    }
    const { message, level, subsystem = '', category = '', pid } = entry
    const time = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}/.exec(entry.timestamp ?? '')?.[0]
    if (time === undefined) return undefined
    const first = pid !== known
    known = pid
    if (subsystem.startsWith('com.apple.')) return first ? { at, pid, time } : undefined
    const fatal =
      subsystem === '' && (message.includes('Fatal error: ') || message.includes(UNCAUGHT))
    const tag = subsystem === '' ? exe : [subsystem, category].filter(Boolean).join(':')
    // No thread comes with it: the process stands for it, as it does for the main one
    const head = `${time.slice(5)} ${pid} ${pid} ${fatal ? 'F' : (LEVEL[level] ?? 'I')} ${tag}`
    const said = message.split('\n').map((each) => `${head}: ${each}`)
    return { at, pid, time, line: said.join('\n') }
  }
}

/** How soon it listens again where mobilecli ended, the cable out say; and where it goes on ending,
 *  or cannot start, twice as long each time, up to the most */
const AGAIN_MS = 1_000
const AGAIN_MOST_MS = 10_000

/** Listens to the App's process by its name, from now till it is stopped, with SIGINT as Ctrl-C is,
 *  which has mobilecli end what it opened on the phone */
export function follow(
  binary: string,
  udid: string,
  exe: string,
  keep: (kept: Kept) => void,
): () => void {
  const read = keptOf(exe)
  let child: ChildProcess | undefined
  let stopped = false
  let wait = AGAIN_MS
  const start = () => {
    if (stopped) return
    const began = Date.now()
    const args = ['device', 'logs', '--device', udid, '--filter', `process=${exe}`]
    child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'ignore'] })
    createInterface({ input: child.stdout! }).on('line', (line) => {
      const kept = read(line, Date.now())
      if (kept !== undefined) keep(kept)
    })
    // One that cannot start has an error, and then a close, as any other that ended has
    child.once('error', () => {})
    child.once('close', () => {
      if (Date.now() - began > AGAIN_MOST_MS) wait = AGAIN_MS
      setTimeout(start, wait).unref()
      wait = Math.min(wait * 2, AGAIN_MOST_MS)
    })
  }
  start()
  return () => {
    stopped = true
    child?.kill('SIGINT')
  }
}

/** The log of this process, a run's worker, for as long as it runs or till it is stopped */
export function logHere(binary: string, udid: string, exe: string) {
  const entries: Kept[] = []
  const stop = follow(binary, udid, exe, (kept) => entries.push(kept))
  process.once('exit', stop)
  return { entries, stop }
}

/** A session's, in its directory: as the phone gave it, tokens and all, till the session closes,
 *  which keeps it redacted as logs.txt */
export const phoneLogFile = (dir: string): string => join(dir, 'phone-log.jsonl')

/** And as it came, kept past the session only where logs.txt cannot be written */
export const keptLogFile = (dir: string): string => join(dir, 'phone-log.kept.jsonl')

/** Its process, as source or as built */
const PROCESS = join(import.meta.dirname, `phone-log-process${extname(import.meta.filename)}`)

/** Has a process of its own listen into `file`, detached, which ends by itself once the file is
 *  gone, or once this process has ended with no session made, by the channel to it */
export function startPhoneLog(file: string, binary: string, udid: string, exe: string): void {
  // Made here, so that a session closed at once has one to take away
  closeSync(openSync(file, 'a', 0o600))
  const child = spawn(process.execPath, [PROCESS, file, binary, udid, exe], {
    detached: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  })
  child.unref()
  child.channel?.unref()
}

/** What the file has so far: nothing without one */
export function readKept(file: string): Kept[] {
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return []
  }
  return text.split('\n').flatMap((line) => {
    try {
      return [JSON.parse(line) as Kept]
    } catch {
      // The last one, not whole yet
      return []
    }
  })
}

/** How long iOS has to write a crash report, once the process is gone */
const CRASH_WAIT_MS = 3_000

/** What the log says of an iPhone out of reach, its cable out say: session close looks for it */
const NO_ANSWER = 'the iPhone did not answer'
export const unanswered = (log: string | undefined): boolean =>
  log?.includes(` W turtle: ${NO_ANSWER}`) ?? false

/** What the log says of the App's way to tunnel gone, at the time it went: triage looks for it */
const CUT =
  "this Mac's address on the iPhone's cable is gone, which the App's requests went to tunnel by: " +
  'they reach nothing from then on'
/** When the App's requests began to reach nothing, as its line has it: MM-DD HH:MM:SS */
export const cutIn = (log: string | undefined): string | undefined =>
  new RegExp(`^(\\S+ \\S{8})\\S* \\d+ \\d+ W turtle: ${CUT}$`, 'm').exec(log ?? '')?.[1]

/** Whether the log says that tunnel had no request of the case: triage adds it to its reason */
export const quietIn = (log: string | undefined): boolean =>
  log?.includes(` W turtle: ${NOTHING_CAME}\n`) ?? false

/** How long phoneAppLog() takes at most, unless told: the iPhone may be slow to answer, or not
 *  answer at all */
const READ_MS = 15_000

/** What `work` gives by `end`, ms since the epoch: undefined where it takes longer */
async function by<T>(end: number, work: Promise<T>): Promise<T | undefined> {
  const timer = new AbortController()
  const late = sleep(Math.max(0, end - Date.now()), undefined, { signal: timer.signal })
  // Aborted, with the work done first
  late.catch(() => {})
  try {
    return await Promise.race([work, late])
  } finally {
    timer.abort()
  }
}

/** A run whose commands end once `signal` is aborted */
const signalled =
  (run: Exec, signal: AbortSignal): Exec =>
  (file, args, input, env) =>
    run(file, args, input, env, signal)

/** What `ask` answers by `end`, undefined where it did not, or failed. One call of devicectl in a
 *  few, after the App died, did not answer at all, where the next answered at once: one not
 *  answered by half the time left is ended and asked again. Neither is left running (ios-real-device) */
async function askedBy<T>(run: Exec, end: number, ask: (run: Exec) => Promise<T>) {
  for (const until of [Date.now() + (end - Date.now()) / 2, end]) {
    const given = new AbortController()
    const answer = await by(
      until,
      ask(signalled(run, given.signal)).catch(() => undefined),
    )
    given.abort()
    if (answer !== undefined) return answer
  }
  return undefined
}

/** A crash report, and when it was written, ms since the epoch */
interface Report {
  id: string
  at: number
}

/** A time as mobilecli writes it, of an entry in this Mac's zone, to the second */
const secondOf = (time: string): number => Date.parse(time.slice(0, 19).replace(' ', 'T'))

/** No two time zones are further apart */
const ZONES_MS = 26 * 60 * 60 * 1000

/** When each report read so far was written */
const writtenAt = new Map<string, number>()

/** When a report was written, by its first line, which has the zone. Its name has the time too, by
 *  the iPhone's clock, whose zone may not be this Mac's: that is gone by where it cannot be read */
async function whenWritten({ run, binary }: Reach, udid: string, id: string, named: number) {
  const known = writtenAt.get(id)
  if (known !== undefined) return known
  try {
    const out = await run(binary, ['device', 'crashes', 'get', id, '--device', udid])
    const { content } = (JSON.parse(out) as { data: { content: string } }).data
    const { timestamp } = JSON.parse(content.split('\n', 1)[0]!) as { timestamp: string }
    const at = Date.parse(timestamp)
    if (Number.isNaN(at)) return named
    writtenAt.set(id, at)
    return at
  } catch {
    return named
  }
}

/** The crash reports iOS wrote of the App since `from`, ms since the epoch, the newest first. None
 *  where mobilecli lists none */
async function crashesSince(
  reach: Reach,
  udid: string,
  exe: string,
  from: number,
): Promise<Report[]> {
  let data: { processName: string; timestamp: string; id: string }[]
  try {
    const out = await reach.run(reach.binary, ['device', 'crashes', 'list', '--device', udid])
    data = (JSON.parse(out) as { data?: typeof data }).data ?? []
  } catch {
    return []
  }
  const named = data
    .filter(({ processName }) => processName === exe)
    .map(({ id, timestamp }) => ({ id, at: secondOf(timestamp) }))
    .filter(({ at }) => at >= from - ZONES_MS)
    .sort((a, b) => b.at - a.at)
  const reports: Report[] = []
  for (const { id, at: name } of named) {
    const at = await whenWritten(reach, udid, id, name)
    // Nor is any before it
    if (at < from) break
    reports.push({ id, at })
  }
  return reports
}

interface Reach {
  run: Exec
  /** mobilecli */
  binary: string
  crashWait?: number
}

/** The App's lines since `since`, ms since the epoch by this Mac's clock, the last `lines` of them,
 *  as appLog() of a simulator gives them. The App that died is in them: a line for each crash report
 *  iOS wrote of it since, and one that says its process is gone where there is none. A process that
 *  turtle stopped in this process of its own did not die. It takes `within` ms at most: what was
 *  heard is in this process already, then whether the App runs is asked, then for a crash report,
 *  and what has not come by then is said not to have. `exe` is the name of the App's process, asked
 *  for where it is not given. `cut`, when this Mac lost the address the App's requests went to
 *  tunnel by, is the last line, kept whatever the App said since; `restarts`, when turtle ended
 *  mobilecli's agent and started it again, a line each; `quiet`, that tunnel had no request of the
 *  case till now, is the last line too, unless the way there is cut */
export async function phoneAppLog(
  { crashWait = CRASH_WAIT_MS, ...reach }: Reach,
  app: {
    udid: string
    bundleId: string
    entries: readonly Kept[]
    exe?: string
    cut?: number
    restarts?: readonly number[]
    quiet?: boolean
  },
  since: number,
  lines = LOG_LINES,
  within = READ_MS,
): Promise<string> {
  const { udid, bundleId, entries } = app
  const end = Date.now() + within
  const window = entries.filter(({ at }) => at >= since)
  const said = window.flatMap(({ time, line }) => (line === undefined ? [] : [{ time, line }]))
  const last = entries.at(-1)
  // undefined where the iPhone did not say, in time or at all: what was heard is here all the same
  const runs =
    last === undefined ||
    ended.has(last.pid) ||
    (await askedBy(reach.run, end, (run) => appRuns(run, udid, bundleId)))
  const gone = runs === false
  const add = (time: string, what: string, level = 'F') => {
    const second = time.slice(0, 19)
    const pid = (entries.findLast((each) => each.time.slice(0, 19) <= second) ?? last!).pid
    said.push({ time, line: `${time.slice(5)} ${pid} ${pid} ${level} turtle: ${what}` })
  }
  // With another process of the App's since, the one before it may have crashed
  if (last !== undefined && (gone || new Set(window.map(({ pid }) => pid)).size > 1)) {
    const due = secondOf(last.time)
    const from = secondOf((window[0] ?? last).time)
    const full = Date.now() + crashWait
    let reports: Report[] = []
    const written = () => reports.some(({ at }) => at >= due)
    // Whether iOS had the time to write it
    let waited = false
    const given = new AbortController()
    const asking = { ...reach, run: signalled(reach.run, given.signal) }
    const reading = async () => {
      const exe = app.exe ?? (await executableOf(asking.run, udid, bundleId))
      while (Date.now() < end) {
        reports = await crashesSince(asking, udid, exe, from)
        if (!gone || written()) return
        if (Date.now() >= full) {
          waited = true
          return
        }
        await sleep(Math.min(500, crashWait))
      }
    }
    await by(
      end,
      reading().catch(() => {}),
    )
    // What it gave up on
    given.abort()
    // Its time is to the second: at the end of it, after what the App said last
    for (const { id, at } of reports) {
      add(`${localTime(new Date(at))}.999`, `${bundleId} crashed: crash report ${id}`)
    }
    if (gone && !written()) {
      add(
        last.time,
        waited
          ? `${bundleId} is not running, and iOS has no crash report of it`
          : `${bundleId} is not running: turtle did not wait for a crash report of it`,
      )
    }
    said.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0))
  }
  if (runs === undefined) {
    add(last!.time, `${NO_ANSWER}, so whether ${bundleId} still runs is not known`, 'W')
  }
  // Where turtle ended mobilecli's agent, which did not get ready, and started it again
  const restarts = (app.restarts ?? []).filter((at) => at >= since)
  for (const at of restarts) {
    const when = new Date(at)
    const time = `${localTime(when)}.${String(when.getMilliseconds()).padStart(3, '0')}`
    const pid = (entries.findLast((each) => each.time <= time) ?? last)?.pid ?? 0
    said.push({ time, line: `${time.slice(5)} ${pid} ${pid} W turtle: ${AGENT_RESTARTED}` })
  }
  if (restarts.length > 0) said.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0))
  const all = said.flatMap(({ line }) => line.split('\n'))
  const kept = Number.isFinite(lines) ? all.slice(-lines) : all
  if (app.cut !== undefined || app.quiet) {
    const at = new Date(app.cut ?? Date.now())
    const time = `${localTime(at)}.${String(at.getMilliseconds()).padStart(3, '0')}`
    const pid = (entries.findLast((each) => each.time <= time) ?? last)?.pid ?? 0
    kept.push(
      `${time.slice(5)} ${pid} ${pid} W turtle: ${app.cut === undefined ? NOTHING_CAME : CUT}`,
    )
    if (kept.length > lines) kept.shift()
  }
  return kept.length > 0 ? `${kept.join('\n')}\n` : ''
}
