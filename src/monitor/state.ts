// A run as the monitor's page shows it (run-monitor): the events of events.jsonl folded into where
// each case stands now, and how many stand where. A run from before turtle kept events has its
// run.json alone, which is written out as the events it would have left.
import type { CaseResult } from '../contracts.ts'
import type { Logged } from '../report/events.ts'
import type { RunRecord } from '../report/reporter.ts'

/** A step of a case: pending till it starts */
export interface StepState {
  n: number
  /** The md's sentence */
  title: string
  state: 'pending' | 'running' | 'passed' | 'failed'
  startedAt: string | null
  durationMs: number | null
}

export interface CaseState {
  /** Of the case in its project, the run over: its directory in the run's, without a retry's */
  key: string
  id: string
  title: string | null
  project: string
  /** pending till it starts, and again between a failure and the retry it gets */
  state: 'pending' | 'running' | CaseResult
  /** How often it has run again, and whether it is about to, having failed */
  retry: number
  again: boolean
  /** The worker that has it, from 0, and the device, which is known once a try of it is over */
  worker: number | null
  device: string | null
  startedAt: string | null
  durationMs: number | null
  steps: StepState[]
  failure: Extract<Logged, { type: 'case-end' }>['failure']
  timedOut: boolean
  quarantined: boolean
  /** The evidence of the try under way, or of its last, from the run's directory, with a / between
   *  its parts as an address has: null till it starts */
  dir: string | null
}

export interface RunState {
  /** The run's directory, by its name */
  id: string
  /** starting: turtle run has made its directory, and Playwright has not said which cases it
   *  runs; aborted: its process is gone and it never said it was over */
  state: 'starting' | 'running' | 'ended' | 'aborted'
  startedAt: string | null
  endedAt: string | null
  /** turtle run's process, and its options by the names of its flags */
  pid: number | null
  options: Record<string, string | boolean | undefined> | null
  workers: number | null
  exitCode: number | null
  errors: { code: string | null; message: string }[]
  cases: CaseState[]
}

/** How many cases stand where */
export type Counts = Record<CaseState['state'], number> & { cases: number }

export const keyOf = (id: string, project: string): string => `${id}/${project}`

export function initial(id: string): RunState {
  return {
    id,
    state: 'starting',
    startedAt: null,
    endedAt: null,
    pid: null,
    options: null,
    workers: null,
    exitCode: null,
    errors: [],
    cases: [],
  }
}

export function counts({ cases }: RunState): Counts {
  const all: Counts = {
    cases: cases.length,
    pending: 0,
    running: 0,
    passed: 0,
    'passed-by-ai': 0,
    failed: 0,
    skipped: 0,
  }
  for (const { state } of cases) all[state] += 1
  return all
}

/** Takes an event into the run, and returns the case it changed, if it was one case's */
export function fold(run: RunState, event: Logged): CaseState | undefined {
  const found =
    'id' in event ? run.cases.find(({ key }) => key === keyOf(event.id, event.project)) : undefined
  switch (event.type) {
    case 'run-start':
      run.startedAt = event.at
      run.pid = event.pid
      run.options = event.options
      return undefined
    case 'begin':
      run.state = 'running'
      run.startedAt ??= event.at
      run.workers = event.workers
      run.cases = event.cases.map(({ id, title, project, steps }) => ({
        key: keyOf(id, project),
        id,
        title,
        project,
        state: 'pending',
        retry: 0,
        again: false,
        worker: null,
        device: null,
        startedAt: null,
        durationMs: null,
        steps: steps.map((sentence, i) => pendingStep(i + 1, sentence)),
        failure: null,
        timedOut: false,
        quarantined: false,
        dir: null,
      }))
      return undefined
    case 'case-begin':
      if (found === undefined) return undefined
      found.state = 'running'
      found.retry = event.retry
      found.again = false
      found.worker = event.worker
      found.startedAt = event.at
      found.durationMs = null
      // A retry starts clean: what failed the try before is in the log
      found.failure = null
      found.timedOut = false
      // As the evidence names it: a retry's beside the first try's
      found.dir = [
        event.id,
        event.project,
        ...(event.retry === 0 ? [] : [`retry-${event.retry}`]),
      ].join('/')
      found.steps = found.steps.map(({ n, title }) => pendingStep(n, title))
      return found
    case 'step-begin': {
      const step = found?.steps[event.n - 1]
      if (step === undefined) return undefined
      step.state = 'running'
      step.startedAt = event.at
      return found
    }
    case 'step-end': {
      const step = found?.steps[event.n - 1]
      if (step === undefined) return undefined
      step.state = event.ok ? 'passed' : 'failed'
      step.durationMs = event.durationMs
      return found
    }
    case 'case-end':
      if (found === undefined) return undefined
      // A case that failed and runs again is not over: it waits for its retry
      found.state = event.again ? 'pending' : event.result
      found.again = event.again
      found.retry = event.retry
      found.device = event.device
      found.durationMs = event.durationMs
      found.failure = event.failure
      found.timedOut = event.timedOut
      found.quarantined = event.quarantined
      found.dir = event.dir.replaceAll('\\', '/')
      // As case.json has them, which knows of an expect.soft that failed
      for (const { n, ok, durationMs } of event.steps) {
        const step = found.steps[n - 1]
        if (step !== undefined) Object.assign(step, { state: ok ? 'passed' : 'failed', durationMs })
      }
      // A step still under way as its case ended did not end well: its timeout cut it short
      for (const step of found.steps) if (step.state === 'running') step.state = 'failed'
      return found
    case 'error':
      run.errors.push({ code: event.code, message: event.message })
      return undefined
    case 'end':
      run.state = 'ended'
      run.endedAt = event.at
      run.exitCode = event.exitCode
      // What never started did not run, as run.json says of it
      for (const each of run.cases) settle(each)
      return undefined
  }
}

const pendingStep = (n: number, title: string): StepState => ({
  n,
  title,
  state: 'pending',
  startedAt: null,
  durationMs: null,
})

/** A case of a run that is over, or gone: one that was not over did not run to its end */
function settle(each: CaseState): void {
  if (each.state !== 'pending' && each.state !== 'running') return
  // One that waited for a retry which never came stays failed, as its last try was
  each.state = each.again ? 'failed' : 'skipped'
  each.again = false
  for (const step of each.steps) if (step.state === 'running') step.state = 'pending'
}

/** A run whose process is gone before it said it was over */
export function abort(run: RunState): void {
  run.state = 'aborted'
  for (const each of run.cases) settle(each)
}

/** The sentences of a case's steps, by their numbers, from the steps that ran: the only ones
 *  run.json has. A number none of them has gets no sentence */
function sentences(steps: { n: number; title: string }[]): string[] {
  const all: string[] = []
  for (const { n, title } of steps) all[n - 1] = title
  return Array.from(all, (sentence) => sentence ?? '')
}

/** The events a run that is over would have left, from its run.json: for a run from before turtle
 *  kept them */
export function eventsOf(run: RunRecord): Logged[] {
  const at = run.startedAt
  const ended = new Date(Date.parse(at) + run.durationMs).toISOString()
  return [
    {
      at,
      type: 'begin',
      workers: run.config.workers,
      cases: run.cases.map(({ id, title, project, steps }) => ({
        id,
        title,
        project,
        steps: sentences(steps),
      })),
    },
    ...run.cases.map((entry): Logged => ({
      at: ended,
      type: 'case-end',
      id: entry.id,
      project: entry.project,
      result: entry.result,
      timedOut: entry.status === 'timedOut',
      durationMs: entry.durationMs,
      retry: entry.retries ?? 0,
      again: false,
      device: entry.device ?? null,
      dir: entry.dir,
      steps: entry.steps.map(({ n, ok, durationMs }) => ({ n, ok, durationMs })),
      failure: entry.failure && {
        step: entry.failure.step,
        code: entry.failure.code,
        // A run.json from before triage has none
        category: entry.failure.triage?.category ?? 'undecided',
        message: entry.failure.message,
      },
      quarantined: !!entry.quarantined,
    })),
    ...run.errors.map(({ code, message }): Logged => ({ at: ended, type: 'error', code, message })),
    {
      at: ended,
      type: 'end',
      totals: run.totals,
      exitCode: run.exitCode,
      durationMs: run.durationMs,
    },
  ]
}
