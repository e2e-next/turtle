// A run as it goes (run-monitor): events.jsonl in the run's directory, a line an event. turtle run
// writes the first, before Playwright starts; the reporter writes the rest, as Playwright tells it
// of each case and each step. The monitor reads them for its page. They say how a run is going:
// how it went is run.json's to say, once it is over.
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CaseResult } from '../contracts.ts'
import type { ErrorCode } from '../errors.ts'
import type { Category } from './triage.ts'

export const EVENTS = 'events.jsonl'

/** A case of a run: its id in the project it runs in */
interface Of {
  id: string
  project: string
}

/** What a run says of itself as it goes */
export type RunEvent =
  /** turtle run, before Playwright starts: its process, which is there for as long as the run
   *  is, and the options it was given, by the names of its flags */
  | { type: 'run-start'; pid: number; options: Record<string, string | boolean | undefined> }
  /** Playwright has the cases it will run: each with its md's title and the sentence of each of
   *  its steps, in the md's order */
  | {
      type: 'begin'
      workers: number
      cases: (Of & { title: string | null; steps: string[] })[]
    }
  /** A case starts, or starts again: retry counts from 0, and worker is the one of the run's
   *  workers that has it, from 0 as well */
  | ({ type: 'case-begin'; retry: number; worker: number } & Of)
  | ({ type: 'step-begin'; n: number } & Of)
  /** ok as Playwright has it, which knows of no expect.soft that failed: the case's end has the
   *  steps as case.json does */
  | ({ type: 'step-end'; n: number; ok: boolean; durationMs: number } & Of)
  /** A case is over, as run.json will have it. again: it failed and runs once more, as a case
   *  tagged flaky does. dir is its evidence, from the run's directory */
  | ({
      type: 'case-end'
      result: CaseResult
      timedOut: boolean
      durationMs: number
      retry: number
      again: boolean
      device: string | null
      dir: string
      steps: { n: number; ok: boolean; durationMs: number }[]
      failure: {
        step: number | null
        code: ErrorCode | null
        category: Category
        message: string
      } | null
      quarantined: boolean
    } & Of)
  /** A failure outside every case */
  | { type: 'error'; code: ErrorCode | null; message: string }
  /** The run is over, and run.json is written */
  | {
      type: 'end'
      totals: { cases: number } & Record<CaseResult, number>
      exitCode: number
      durationMs: number
    }

/** An event as events.jsonl keeps it: with when it was written, ISO 8601 */
export type Logged = RunEvent & { at: string }

/** Adds an event to the run's events.jsonl. One that cannot be written takes nothing from the
 *  run: the monitor shows less */
export function appendEvent(runDir: string, event: RunEvent, now = new Date()): void {
  try {
    appendFileSync(join(runDir, EVENTS), `${JSON.stringify({ at: now.toISOString(), ...event })}\n`)
  } catch {
    // The run goes on
  }
}
