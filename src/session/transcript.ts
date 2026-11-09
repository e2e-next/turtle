// The transcript (A§4.8): a JSON line a call in .turtle/sessions/<id>/transcript.jsonl, written by
// the ops, and what session report measures a translation by. Whatever drives the session leaves
// the same lines, which later stages compare against.
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ErrorCode } from '../errors.ts'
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
}

const file = (cwd: string, id: string) => join(sessionDir(cwd, id), 'transcript.jsonl')

export function appendLine(cwd: string, line: Line): void {
  const { ts, session, op, args, ok, code, ms, treeHash, interrupts, runDir } = line
  // In the spec's order, whichever order the line was built in
  const ordered = { ts, session, op, args, ok, code, ms, treeHash, interrupts, runDir }
  appendFileSync(file(cwd, session), `${JSON.stringify(ordered)}\n`)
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
  /** Whether the first run of the whole case passed, the first without --to-step: null before
   *  any. A run of the first steps alone, while the rest is still being written, is no try at it */
  firstRunPassed: boolean | null
}

export function summarize(lines: readonly Line[]): Summary {
  const [first] = lines
  const last = lines.at(-1)
  const durationMs = first && last ? Date.parse(last.ts) + last.ms - Date.parse(first.ts) : 0
  const calls: Record<string, number> = {}
  for (const { op } of lines) calls[op] = (calls[op] ?? 0) + 1
  const firstRun = lines.find(({ op, args }) => op === 'run' && args['to-step'] === undefined)
  return { durationMs, calls, firstRunPassed: firstRun?.ok ?? null }
}
