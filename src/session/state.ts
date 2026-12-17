// A session is files, not a process (spec, revision 1): .turtle/sessions/<id>/ in the directory of
// turtle.config.ts holds session.json, what each call needs to reach the device, and refs.json,
// the refs of the last observe. The device keeps the rest of the state itself.
import { randomBytes } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import type { DeviceTime } from '../engine/android.ts'
import type { AppTarget, DeviceSpec } from '../engine/mobilewright.ts'
import type { Suggestion } from '../engine/tree.ts'
import { TurtleError } from '../errors.ts'
import type { Lang } from '../lang.ts'
import type { Touched } from '../net.ts'
import type { Previous, Settings } from '../settings.ts'

export interface Session {
  id: string
  /** The project of turtle.config.ts the session is on */
  project: string
  /** As mobilecli knows the device, and the serial adb knows it by, which is null off Android; its
   *  name and system as mobilecli lists them, where it does (ios-ai-triage) */
  device: DeviceSpec & { serial: string | null; name?: string; osVersion?: string }
  /** The App and the interrupt registry, from the config as the session opened: a call reads them
   *  here, since loading the config loads Playwright, which alone takes much of a call's budget */
  app: AppTarget
  interrupts: string | null
  /** The registry's entries the session turned off with `interrupts off`, by name, which its calls
   *  leave be, as interrupts.except() does in a case (iter-2) */
  except?: string[]
  /** The tunnel turtle.config.ts names, as the session opened: the scenario applied on it, of the
   *  case it opened on or the file --scenario named, null for none, and the rules it changed as
   *  they were, which session close puts back; `since`, the last seq of tunnel's log where the
   *  session's network matchers start reading, as it opened, then as the last verdict or finding
   *  was given. null with no tunnel, or one that did not answer as the session opened. A
   *  session.json written before turtle kept `since` has none, and reads from 0 */
  network: {
    adminUrl: string
    scenario: string | null
    touched: Touched
    since?: number
    /** The last seq as the session opened, which `since` moves on from: `requests --all` reads
     *  from here (iter-1). A session.json without it reads from 0 */
    opened?: number
    /** The rules as they were before the session's own faults, by key, which `fault <key> clear`
     *  puts back (iter-1); touched keeps them as they were before the session, for close */
    faults?: Touched
    /** turtle.config.ts's net.redact, as the session opened */
    redact?: string[]
    /** The scenario the session opened on, null for none: `scenario` is the one on it now, which a
     *  scenario call changes (iter-2). A session.json without it opened on `scenario` */
    initial?: string | null
  } | null
  /** ISO 8601 */
  startedAt: string
  /** Where the App's log of the session starts, ms since the epoch by the host's clock (iter-1) */
  logSince?: number
  /** Where the App's log of the behavior under way starts, by the same clock: logSince till the
   *  first verdict or finding, then as each was given (iter-2) */
  logFrom?: number
  /** The App the session verifies, as the device said when it opened: null when it could not say,
   *  and off Android (iter-1) */
  /** versionCode is a number on Android, CFBundleVersion as written on iOS (ios-app-snapshot) */
  appVersion?: { versionName: string; versionCode: number | string; installedAt: string } | null
  /** The device's time zone, its 12 or 24 hours, and how far its clock is behind this machine's,
   *  as it opened: null when it could not say, and off Android (iter-2) */
  deviceTime?: DeviceTime | null
  /** The device settings the intent or the case asked for, and what the keys held before, which
   *  session close puts back (iter-1) */
  settings?: { applied: Settings; previous: Previous }
  /** Those changed since it opened, by turtle settings, and what each place held before the first
   *  change: session close puts them back before `settings` (settings-mid-case) */
  changed?: { applied: Settings; previous: Previous }
  /** The screen's size as the session opened, which each call gives its connection rather than
   *  reading it again, 0.2 s of an iOS simulator's observe (ios-engine-tree): null where the device
   *  could not say. A session.json without it reads it at each call */
  screen?: { width: number; height: number } | null
  /** Of the outline the last observe sent: the next one sends none while the screen keeps it */
  hash: string | null
  /** ISO 8601, null while it is open */
  closedAt: string | null
  /** An agent.act's session (local-ai-core, design 5), which its executor acts through, with what
   *  the harness holds it to: none for a coding agent's */
  executor?: ExecutorState
  /** The intent session open --intent read, its file as given: the behaviors a verdict names by
   *  number, and an acceptance report lists (intent-acceptance) */
  intent?: {
    file: string
    id: string
    behaviors: { n: number; text: string }[]
    /** draft, as the intent's front matter says, when it does (iter-2) */
    status?: string
    /** The scenario the intent names, which --scenario may have put another in place of (iter-2) */
    network?: string
    /** Of a draft: the questions the requirement leaves open, its own and those of the coverage.md
     *  beside it, as the session opened (iter-2) */
    questions?: { from: 'intent' | 'coverage'; text: string }[]
    /** How many more open questions its coverage.md has, which no behavior of the intent waits on:
     *  where coverage.md says which wait on which, only those are listed (iter-3) */
    moreQuestions?: number
    /** The language of its headings, which the acceptance report is in: none in a session from
     *  before turtle kept it, whose report is in Chinese as it was (report-english) */
    language?: Lang
  }
}

/** What an executor's session may still do, kept in session.json as each call is a process */
export interface ExecutorState {
  budget: { actions: number }
  /** act calls so far, refused ones aside */
  acts: number
  /** The last two acts, each as what it did to what, for the loop guard */
  last: string[]
  /** Why the harness stopped it, if it did: its budget spent, or the same act a third time */
  stopped?: 'budget' | 'loop'
}

const sessions = (cwd: string) => join(cwd, '.turtle', 'sessions')

export const sessionDir = (cwd: string, id: string) => join(sessions(cwd), id)

const sessionFile = (cwd: string, id: string) => join(sessionDir(cwd, id), 'session.json')

export function saveSession(cwd: string, session: Session): void {
  writeFileSync(sessionFile(cwd, session.id), `${JSON.stringify(session, null, 2)}\n`)
}

/** How long session close takes at most with a session's files, once it has closed it */
const CLOSE_MS = 60_000

/** Whether the directory is of a session open, or that session close may still be at */
export function sessionGoesOn(dir: string): boolean {
  const file = join(dir, 'session.json')
  if (!existsSync(file)) return false
  try {
    const { closedAt } = JSON.parse(readFileSync(file, 'utf8')) as Session
    return closedAt === null || Date.now() - Date.parse(closedAt) < CLOSE_MS
  } catch {
    // Read as a call writes it
    return true
  }
}

/** In a process that a session has of its own, as it writes `file` in the session's directory:
 *  whether it is still someone's, the session's or, with none yet, that of the call which opens it.
 *  That call started it with a channel to it, which is there as long as the call is, whatever ends
 *  it. Where it is no one's, its file goes, and the directory with the last one: no command would
 *  find them */
export function stillOwned(file: string): boolean {
  if (process.connected || sessionGoesOn(dirname(file))) return true
  rmSync(file, { force: true })
  try {
    rmdirSync(dirname(file))
  } catch {
    // Something else is in it
  }
  return false
}

/** An id no session has yet: short, since an agent types it after every -s */
export const newSessionId = (): string => randomBytes(3).toString('hex')

/** The session, saved: with the id given, whose directory may hold what it opened with */
export function createSession(
  cwd: string,
  { id = newSessionId(), ...opened }: Omit<Session, 'id' | 'hash' | 'closedAt'> & { id?: string },
): Session {
  const session: Session = {
    id,
    ...opened,
    hash: null,
    closedAt: null,
  }
  mkdirSync(sessionDir(cwd, session.id), { recursive: true })
  saveSession(cwd, session)
  return session
}

/** Every session of the directory, open or closed, the oldest first. What has no session.json is
 *  none: a file, as Finder's .DS_Store, or the directory of a session not created yet */
export function listSessions(cwd: string): Session[] {
  if (!existsSync(sessions(cwd))) return []
  return readdirSync(sessions(cwd))
    .filter((id) => existsSync(sessionFile(cwd, id)))
    .map((id) => JSON.parse(readFileSync(sessionFile(cwd, id), 'utf8')) as Session)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
}

const HINT = 'turtle session list lists the sessions; turtle session open opens one'

/** The session `id` names, which has to be open unless `closed`; without an id, the one session
 *  open, so that -s is only needed while more than one is. With `closed` and none open, the one
 *  closed last: what session report reads right after session close */
export function findSession(
  cwd: string,
  id: string | undefined,
  { closed = false }: { closed?: boolean } = {},
): Session {
  if (id === undefined) {
    const sessions = listSessions(cwd)
    const open = sessions.filter((session) => session.closedAt === null)
    if (open.length === 1) return open[0]!
    const last = sessions
      .filter((session) => session.closedAt !== null)
      .sort((a, b) => a.closedAt!.localeCompare(b.closedAt!))
      .at(-1)
    if (closed && open.length === 0 && last !== undefined) return last
    const message =
      open.length === 0
        ? 'no session is open'
        : `${open.length} sessions are open: name one with -s`
    throw new TurtleError('SESSION_NOT_FOUND', message, {
      hint: HINT,
      data: { open: open.map((session) => session.id).sort() },
    })
  }
  if (!existsSync(sessionFile(cwd, id))) {
    throw new TurtleError('SESSION_NOT_FOUND', `no session ${id}`, { hint: HINT })
  }
  const session = JSON.parse(readFileSync(sessionFile(cwd, id), 'utf8')) as Session
  if (session.closedAt !== null && !closed) {
    throw new TurtleError('SESSION_NOT_FOUND', `session ${id} is closed`, { hint: HINT })
  }
  return session
}

const refsFile = (cwd: string, id: string) => join(sessionDir(cwd, id), 'refs.json')

/** The refs of an observe, in place of the last one's */
export function writeRefs(cwd: string, id: string, refs: Record<string, Suggestion>): void {
  writeFileSync(refsFile(cwd, id), `${JSON.stringify(refs, null, 2)}\n`)
}

/** A ref of the last observe: one it did not give is STALE_REF */
export function readRef(cwd: string, id: string, ref: string): Suggestion {
  const refs: Record<string, Suggestion> = existsSync(refsFile(cwd, id))
    ? JSON.parse(readFileSync(refsFile(cwd, id), 'utf8'))
    : {}
  const suggestion = refs[ref]
  if (suggestion === undefined) {
    throw new TurtleError('STALE_REF', `${ref} is not a ref of the last observe`, {
      hint: `A ref lasts till the next observe: turtle observe -s ${id} reads the screen again`,
      data: { ref },
    })
  }
  return suggestion
}
