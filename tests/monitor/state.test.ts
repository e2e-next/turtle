// A run as the monitor's page shows it: events folded into where each case stands. The events are
// synthetic, as turtle run and the reporter write them.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  abort,
  type CaseState,
  counts,
  eventsOf,
  fold,
  initial,
  type RunState,
} from '../../src/monitor/state.ts'
import type { Logged, RunEvent } from '../../src/report/events.ts'
import type { RunRecord } from '../../src/report/reporter.ts'

const of = (id: string) => ({ id, project: 'android-emu' })

/** Events a second apart, from 08:00:00 on */
function logged(events: RunEvent[]): Logged[] {
  return events.map((event, i) => ({
    at: new Date(Date.UTC(2026, 10, 10, 8, 0, i)).toISOString(),
    ...event,
  }))
}

const BEGIN: RunEvent = {
  type: 'begin',
  workers: 2,
  cases: [
    { ...of('DEMO-001'), title: 'Case one', steps: ['Tap Tab One', 'Tap Row A'] },
    { ...of('DEMO-002'), title: 'Case two', steps: ['Launch the App'] },
    { ...of('DEMO-003'), title: null, steps: ['Launch the App'] },
  ],
}

/** How a case's end reads, but for what a test says of it */
const ended = (
  id: string,
  more: Partial<Extract<RunEvent, { type: 'case-end' }>> = {},
): RunEvent => ({
  type: 'case-end',
  ...of(id),
  result: 'passed',
  timedOut: false,
  durationMs: 3_000,
  retry: 0,
  again: false,
  device: 'Device_1',
  dir: `${id}/android-emu`,
  steps: [],
  failure: null,
  quarantined: false,
  ...more,
})

/** A run after these events, and the case each changed */
function after(events: RunEvent[]): { run: RunState; changed: (string | undefined)[] } {
  const run = initial('2026-11-10T08-00-00')
  const changed = logged(events).map((event) => fold(run, event)?.id)
  return { run, changed }
}

const stateOf = ({ state, steps }: CaseState) => [state, ...steps.map((step) => step.state)]

test('a run starts with its process and options, then has its cases, each pending with the steps of its md; a case that starts runs, on its worker, and its steps run and pass as they go', () => {
  const { run, changed } = after([
    { type: 'run-start', pid: 4242, options: { tags: 'p0', workers: '2' } },
    BEGIN,
    { type: 'case-begin', ...of('DEMO-001'), retry: 0, worker: 1 },
    { type: 'step-begin', ...of('DEMO-001'), n: 1 },
    { type: 'step-end', ...of('DEMO-001'), n: 1, ok: true, durationMs: 800 },
    { type: 'step-begin', ...of('DEMO-001'), n: 2 },
  ])

  // An event of one case says which: the page draws that case alone
  assert.deepEqual(changed, [undefined, undefined, 'DEMO-001', 'DEMO-001', 'DEMO-001', 'DEMO-001'])
  assert.deepEqual(
    [run.state, run.pid, run.options, run.workers, run.startedAt],
    ['running', 4242, { tags: 'p0', workers: '2' }, 2, '2026-11-10T08:00:00.000Z'],
  )
  const [one, two] = run.cases
  assert.deepEqual(one, {
    key: 'DEMO-001/android-emu',
    id: 'DEMO-001',
    title: 'Case one',
    project: 'android-emu',
    state: 'running',
    retry: 0,
    again: false,
    worker: 1,
    device: null,
    startedAt: '2026-11-10T08:00:02.000Z',
    durationMs: null,
    steps: [
      {
        n: 1,
        title: 'Tap Tab One',
        state: 'passed',
        startedAt: '2026-11-10T08:00:03.000Z',
        durationMs: 800,
      },
      {
        n: 2,
        title: 'Tap Row A',
        state: 'running',
        startedAt: '2026-11-10T08:00:05.000Z',
        durationMs: null,
      },
    ],
    failure: null,
    timedOut: false,
    quarantined: false,
    dir: 'DEMO-001/android-emu',
  })
  assert.deepEqual(stateOf(two!), ['pending', 'pending'])
  assert.deepEqual(counts(run), {
    cases: 3,
    pending: 2,
    running: 1,
    passed: 0,
    'passed-by-ai': 0,
    failed: 0,
    skipped: 0,
  })
})

test("a case's end has its steps as case.json does: an expect.soft that failed fails a step Playwright said passed, and a step still under way, which the case's timeout cut short, failed", () => {
  const failure = { step: 2, code: null, category: 'undecided' as const, message: 'timed out' }
  const { run } = after([
    BEGIN,
    { type: 'case-begin', ...of('DEMO-001'), retry: 0, worker: 0 },
    { type: 'step-begin', ...of('DEMO-001'), n: 1 },
    { type: 'step-end', ...of('DEMO-001'), n: 1, ok: true, durationMs: 800 },
    { type: 'step-begin', ...of('DEMO-001'), n: 2 },
    ended('DEMO-001', {
      result: 'failed',
      timedOut: true,
      steps: [{ n: 1, ok: false, durationMs: 812 }],
      failure,
    }),
  ])

  const [one] = run.cases
  assert.deepEqual(stateOf(one!), ['failed', 'failed', 'failed'])
  assert.deepEqual(
    [one!.steps[0]!.durationMs, one!.timedOut, one!.failure, one!.device, one!.durationMs],
    [812, true, failure, 'Device_1', 3_000],
  )
})

test('a case that failed and runs again waits, with why it failed; its retry starts clean, its evidence in retry-1/, and how it ends is how the case ended', () => {
  const failure = { step: 1, code: null, category: 'test' as const, message: 'once' }
  const events: RunEvent[] = [
    BEGIN,
    { type: 'case-begin', ...of('DEMO-002'), retry: 0, worker: 0 },
    { type: 'step-begin', ...of('DEMO-002'), n: 1 },
    { type: 'step-end', ...of('DEMO-002'), n: 1, ok: false, durationMs: 500 },
    ended('DEMO-002', { result: 'failed', again: true, failure }),
  ]

  const waiting = after(events).run.cases[1]!
  assert.deepEqual(stateOf(waiting), ['pending', 'failed'])
  assert.deepEqual([waiting.again, waiting.failure], [true, failure])

  events.push({ type: 'case-begin', ...of('DEMO-002'), retry: 1, worker: 0 })
  const again = after(events).run.cases[1]!
  assert.deepEqual(stateOf(again), ['running', 'pending'])
  assert.deepEqual(
    [again.again, again.failure, again.retry, again.dir],
    [false, null, 1, 'DEMO-002/android-emu/retry-1'],
  )

  events.push(ended('DEMO-002', { retry: 1, dir: 'DEMO-002\\android-emu\\retry-1' }))
  const passed = after(events).run.cases[1]!
  // As an address has it, whatever the machine's paths are written with
  assert.deepEqual(
    [passed.state, passed.retry, passed.dir],
    ['passed', 1, 'DEMO-002/android-emu/retry-1'],
  )
})

test('the end of a run settles its cases: one that never started did not run, as run.json says; an error outside the cases is kept', () => {
  const { run } = after([
    BEGIN,
    { type: 'case-begin', ...of('DEMO-001'), retry: 0, worker: 0 },
    ended('DEMO-001', { result: 'passed-by-ai' }),
    { type: 'error', code: 'TUNNEL_UNREACHABLE', message: 'no tunnel' },
    {
      type: 'end',
      totals: { cases: 3, passed: 0, 'passed-by-ai': 1, failed: 0, skipped: 2 },
      exitCode: 4,
      durationMs: 9_000,
    },
  ])

  assert.deepEqual(
    [run.state, run.exitCode, run.endedAt, run.errors],
    [
      'ended',
      4,
      '2026-11-10T08:00:04.000Z',
      [{ code: 'TUNNEL_UNREACHABLE', message: 'no tunnel' }],
    ],
  )
  assert.deepEqual(
    run.cases.map(({ state }) => state),
    ['passed-by-ai', 'skipped', 'skipped'],
  )
  assert.deepEqual(counts(run), {
    cases: 3,
    pending: 0,
    running: 0,
    passed: 0,
    'passed-by-ai': 1,
    failed: 0,
    skipped: 2,
  })
})

test('a run whose process is gone is aborted: a case under way did not run to its end, one that waited for its retry stays failed, and one that passed stays passed', () => {
  const { run } = after([
    BEGIN,
    { type: 'case-begin', ...of('DEMO-001'), retry: 0, worker: 0 },
    ended('DEMO-001'),
    { type: 'case-begin', ...of('DEMO-002'), retry: 0, worker: 0 },
    ended('DEMO-002', {
      result: 'failed',
      again: true,
      failure: { step: null, code: null, category: 'undecided', message: 'x' },
    }),
    { type: 'case-begin', ...of('DEMO-003'), retry: 0, worker: 1 },
    { type: 'step-begin', ...of('DEMO-003'), n: 1 },
  ])

  abort(run)

  assert.equal(run.state, 'aborted')
  assert.deepEqual(run.cases.map(stateOf), [
    ['passed', 'pending', 'pending'],
    ['failed', 'pending'],
    ['skipped', 'pending'],
  ])
  assert.equal(run.cases[1]!.again, false)
})

test('an event of a case the run does not have, or of a step its md does not have, changes nothing', () => {
  const { run, changed } = after([
    BEGIN,
    { type: 'case-begin', ...of('DEMO-009'), retry: 0, worker: 0 },
    { type: 'step-begin', ...of('DEMO-002'), n: 7 },
    { type: 'step-end', ...of('DEMO-002'), n: 7, ok: true, durationMs: 1 },
  ])

  assert.deepEqual(changed, [undefined, undefined, undefined, undefined])
  assert.deepEqual(
    run.cases.map(({ state }) => state),
    ['pending', 'pending', 'pending'],
  )
})

test('a run from before turtle kept events is shown from its run.json: its cases as they ended, with the steps that ran by their numbers; one from before triage has a failure of no category', () => {
  const entry = (id: string, more: object) => ({
    id,
    title: `Title of ${id}`,
    project: 'android-emu',
    device: 'Device_1',
    result: 'passed',
    status: 'passed',
    durationMs: 2_000,
    steps: [],
    retries: 0,
    quarantined: null,
    failure: null,
    dir: `${id}/android-emu`,
    ...more,
  })
  const record = {
    startedAt: '2026-11-10T08:00:00.000Z',
    durationMs: 60_000,
    config: { workers: 1 },
    cases: [
      entry('DEMO-001', {
        steps: [
          { n: 1, title: 'Tap Tab One', durationMs: 900, ok: true, interrupts: [] },
          // Step 2 did not run: the case called step 3 after step 1
          { n: 3, title: 'Tap Row A', durationMs: 1_100, ok: false, interrupts: [] },
        ],
        result: 'failed',
        status: 'timedOut',
        failure: { step: 3, code: 'ASSERTION_FAILED', message: 'not there' },
      }),
      // As an older run.json has a case: no device, no retries, nothing of quarantine
      { ...entry('DEMO-002', {}), device: undefined, retries: undefined, quarantined: undefined },
      entry('DEMO-003', { result: 'skipped', status: 'skipped', durationMs: 0 }),
    ],
    totals: { cases: 3, passed: 1, 'passed-by-ai': 0, failed: 1, skipped: 1 },
    errors: [{ code: null, message: 'a teardown failed' }],
    exitCode: 1,
  } as unknown as RunRecord

  const run = initial('2026-11-10T08-00-00')
  for (const event of eventsOf(record)) fold(run, event)

  assert.deepEqual(
    [run.state, run.exitCode, run.startedAt, run.endedAt, run.workers, run.errors],
    [
      'ended',
      1,
      '2026-11-10T08:00:00.000Z',
      '2026-11-10T08:01:00.000Z',
      1,
      [{ code: null, message: 'a teardown failed' }],
    ],
  )
  const [one, two, three] = run.cases
  assert.deepEqual(
    one!.steps.map(({ n, title, state, durationMs }) => [n, title, state, durationMs]),
    [
      [1, 'Tap Tab One', 'passed', 900],
      [2, '', 'pending', null],
      [3, 'Tap Row A', 'failed', 1_100],
    ],
  )
  assert.deepEqual(
    [one!.state, one!.timedOut, one!.failure, one!.dir],
    [
      'failed',
      true,
      { step: 3, code: 'ASSERTION_FAILED', category: 'undecided', message: 'not there' },
      'DEMO-001/android-emu',
    ],
  )
  assert.deepEqual(
    [two!.state, two!.device, two!.retry, two!.quarantined],
    ['passed', null, 0, false],
  )
  assert.equal(three!.state, 'skipped')
  assert.deepEqual(counts(run), {
    cases: 3,
    pending: 0,
    running: 0,
    passed: 1,
    'passed-by-ai': 0,
    failed: 1,
    skipped: 1,
  })
})
