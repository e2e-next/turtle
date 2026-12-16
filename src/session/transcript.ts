// The transcript (A§4.8): a JSON line a call in .turtle/sessions/<id>/transcript.jsonl, written by
// the ops, and what session report measures a translation by. Whatever drives the session leaves
// the same lines, which later stages compare against.
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { LocatorSpec } from '../engine/tree.ts'
import type { ErrorCode } from '../errors.ts'
import type { Settings } from '../settings.ts'
import { sessionDir } from './state.ts'

export interface Line {
  /** When the call started, ISO 8601 */
  ts: string
  session: string
  /** The command: open, observe, act, expect, screenshot, run or close */
  op: string
  /** What the call was given */
  args: Record<string, unknown>
  ok: boolean
  /** A failure's: null on success, and for a failure turtle has no code for */
  code: ErrorCode | null
  ms: number
  /** Of the outline of the screen the call read last: null when it read none */
  treeHash: string | null
  /** The interrupts handled during the call, in order: null when it reached no device */
  interrupts: string[] | null
  /** A run's directory */
  runDir?: string
  /** A run's: whether it started Playwright. One refused before, as USAGE refuses one, tried
   *  nothing of the case. A line written before turtle kept it has none */
  started?: boolean
  /** An act's, structured, as agent.act's replay cache keeps it: the action, the ref's locator, as
   *  observe's refs have it, and the line of code it echoed */
  act?: ActLine
  /** An expect's, passed or failed: the line of code it checks, the judge's task directory of one
   *  with --ai, the seqs of the requests a network matcher read. An intent's acceptance report
   *  shows it as evidence (intent-acceptance) */
  expect?: ExpectLine
  /** A screenshot's: where it went (intent-acceptance) */
  screenshot?: string
  /** An observe's: the file of the outline it printed, or would have, one a screen (iter-2) */
  outline?: string
  /** An observe's, or an expect's that found nothing: where the window sits that the tree had
   *  alone, a popup's, the screen behind it left out (iter-3) */
  popup?: { x: number; y: number; width: number; height: number }
  /** A verdict's: the behavior of the intent, by its number, what it came to, and why */
  verdict?: {
    n: number
    result: 'holds' | 'fails' | 'unchecked'
    reason: string
    /** Calls before its own that are its evidence too, by their numbers (iter-1) */
    cite?: number[]
    /** Another try of a behavior that has a verdict, or the last one's correction, whose evidence
     *  it takes on (iter-2). A line before iter-2 with neither, on a behavior with a verdict,
     *  counted as the last */
    again?: true
    amend?: true
    /** The part of the behavior that could not be checked, of one that holds or fails (iter-2) */
    uncheckedPart?: string
  }
  /** A finding's: what was found, and why it matters, and the earlier calls that are its evidence
   *  too, by their numbers (iter-2) */
  finding?: { title: string; reason?: string; cite?: number[] }
  /** A requests call's: the seqs it listed, or the one it showed and the file it saved (iter-1) */
  requests?: { seqs: number[]; saved?: string; path?: string }
  /** A fault's: the key, the kind or clear, and the line of code a case makes it with (iter-1) */
  fault?: { key: string; kind: string; code?: string }
  /** A settings call's: what it set on the device, and the line of code a case sets it with
   *  (settings-mid-case) */
  settings?: { applied: Settings; code: string }
  /** The system's dialog for the App not responding or crashed, on the screen the call read; a
   *  close's, a crash in the App's log (iter-1) */
  app?: 'anr' | 'crash'
  /** Where the App's log went as the call saw the system's dialog (iter-1) */
  log?: string
  /** An interrupts call's: the entry of the registry it turned off, or on again (iter-2) */
  registry?: { action: 'off' | 'on'; name: string }
  /** A scenario call's: the file the session's network is on from it, and the rules it set; `off`
   *  when tunnel refused the file after the session's rules went back, which left it on none
   *  (iter-2) */
  scenario?: { file: string; rules: string[]; off?: true }
  /** A note's (iter-2): what it says, redacted, and the copy of the file it brought in. One with a
   *  behavior or a finding is a remark on it, in no behavior's evidence */
  note?: { text: string; file?: string; behavior?: number; finding?: number }
  /** A logs call's (iter-2): where the lines it printed went, how many, and what it grepped for and
   *  how long it waited for one, if it did */
  logs?: { saved: string; lines: number; grep?: string; waited?: number }
  /** A verdict's or a finding's (iter-2): what its window had that no check looked at, read as it
   *  was given: the App's errors in its log, E and F lines by their tag, the most first, with how
   *  many, `new` for a tag no window of the session had before, and the first line of a new one,
   *  redacted; and the requests tunnel had no rule and no recording for, by their key */
  window?: {
    errors?: { tag: string; count: number; new?: true; example?: string }[]
    /** How many errors the App logged in all, a stack trace one (review 6) */
    errorTotal?: number
    unmatched?: Record<string, number>
  }
}

/** What an expect checked, as the transcript keeps it */
export interface ExpectLine {
  code: string
  taskDir?: string
  seqs?: number[]
  /** A key that matched more than one request: their seqs, of which seqs has the one read */
  matched?: number[]
  /** A check that passed and says less than it seems to (iter-2): `self`, it found the element by
   *  the text it checks; `unseen`, hidden on a locator no call of the session had matched */
  weak?: 'self' | 'unseen'
}

/** What an act did, as the transcript keeps it */
export interface ActLine {
  action: string
  locator?: LocatorSpec
  /** The element by its testID or its text, in place of a ref's locator (iter-2) */
  id?: string
  byText?: string
  /** Where on the element a tap went, shares of its width and height (iter-3) */
  position?: { x: number; y: number }
  /** A swipe's distance, a share of the element, and its duration in ms (iter-3) */
  distance?: number
  duration?: number
  /** A tap's count at the one place, and the ms between two (iter-3) */
  times?: number
  interval?: number
  /** A launch that brought the App back to the front as it was (iter-3) */
  resume?: boolean
  text?: string
  direction?: string
  button?: string
  url?: string
  code: string
}

const file = (cwd: string, id: string) => join(sessionDir(cwd, id), 'transcript.jsonl')

export function appendLine(cwd: string, line: Line): void {
  const {
    ts,
    session,
    op,
    args,
    ok,
    code,
    ms,
    treeHash,
    interrupts,
    runDir,
    started,
    act,
    expect,
    screenshot,
    outline,
    popup,
    verdict,
    finding,
    requests,
    fault,
    settings,
    app,
    log,
    registry,
    scenario,
    note,
    logs,
    window,
  } = line
  // In the spec's order, whichever order the line was built in
  const ordered = {
    ts,
    session,
    op,
    args,
    ok,
    code,
    ms,
    treeHash,
    interrupts,
    runDir,
    started,
    act,
    expect,
    screenshot,
    outline,
    popup,
    verdict,
    finding,
    requests,
    fault,
    settings,
    app,
    log,
    registry,
    scenario,
    note,
    logs,
    window,
  }
  appendFileSync(file(cwd, session), `${JSON.stringify(ordered)}\n`)
}

/** The number the session's next line gets: its line in transcript.jsonl, from 1, by which a
 *  verdict's --cite names a call (iter-2) */
export function nextLineNo(cwd: string, id: string): number {
  if (!existsSync(file(cwd, id))) return 1
  return (readFileSync(file(cwd, id), 'utf8').match(/\n/g)?.length ?? 0) + 1
}

export function readTranscript(cwd: string, id: string): Line[] {
  if (!existsSync(file(cwd, id))) return []
  return readFileSync(file(cwd, id), 'utf8')
    .split('\n')
    .filter((text) => text !== '')
    .map((text) => JSON.parse(text) as Line)
}

/** What session report says of a translation. The cost is not here: turtle cannot see what the
 *  agent spends */
export interface Summary {
  /** From the start of the first call to the end of the last */
  durationMs: number
  /** By command, in the order each was first called */
  calls: Record<string, number>
  /** Whether the first run of the whole case passed, the first without --to-step that started
   *  Playwright: null before any. A run of the first steps alone, while the rest is still being
   *  written, is no try at it, nor is one refused before it started */
  firstRunPassed: boolean | null
}

export function summarize(lines: readonly Line[]): Summary {
  const [first] = lines
  const last = lines.at(-1)
  const durationMs = first && last ? Date.parse(last.ts) + last.ms - Date.parse(first.ts) : 0
  const calls: Record<string, number> = {}
  for (const { op } of lines) calls[op] = (calls[op] ?? 0) + 1
  // started false alone rules a run out: a line without it counts as it did when it was written
  const firstRun = lines.find(
    ({ op, args, started }) => op === 'run' && started !== false && args['to-step'] === undefined,
  )
  return { durationMs, calls, firstRunPassed: firstRun?.ok ?? null }
}
