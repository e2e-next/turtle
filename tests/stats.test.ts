// runs/stats.json as turtle run brings it up to date, and turtle stats on it (stage 2): synthetic
// run.json of a few runs, and a run of turtle run on a fake Playwright.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { CaseResult } from '../src/contracts.ts'
import type { CaseEntry, RunRecord } from '../src/report/reporter.ts'
import { type Launch, run } from '../src/run.ts'
import { stats, updateStats } from '../src/stats.ts'

// Days are this machine's, and a quarantine's since is its midnight: the test's days are UTC's,
// wherever it runs (review M4). node --test runs each file in a process of its own
process.env.TZ = 'UTC'

/** A project directory, with its runs in runs/ and turtle's fields `more` */
function project(more: Record<string, unknown> = {}): string {
  const cwd = mkdtempSync(join(tmpdir(), 'turtle-stats-'))
  const turtle = { cases: join(cwd, 'cases'), runs: join(cwd, 'runs'), net: false, ...more }
  mkdirSync(join(cwd, 'runs'))
  writeFileSync(join(cwd, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(
    join(cwd, 'turtle.config.ts'),
    `export default ${JSON.stringify({ testDir: join(cwd, 'tests'), metadata: { turtle }, projects: [] })}\n`,
  )
  return cwd
}

/** A case in run.json, with that result */
const ran = (id: string, result: CaseResult, retries = 0): CaseEntry =>
  ({
    id,
    project: 'android-emu',
    result,
    retries,
    quarantined: null,
    failure: null,
  }) as unknown as CaseEntry

/** run.json of a run that started at `at`, of these cases */
const runOf = (at: string, cases: CaseEntry[]) => ({ startedAt: at, cases }) as RunRecord

const json = (cwd: string) => JSON.parse(readFileSync(join(cwd, 'runs', 'stats.json'), 'utf8'))

test('each run adds a run to each case it ran, the last of the window kept, and when it passed last; a case that did not run is no run of it', () => {
  const cwd = project()
  const runs = join(cwd, 'runs')

  updateStats(runs, runOf('2026-11-01T08:00:00.000Z', [ran('A', 'passed'), ran('B', 'skipped')]), 3)
  updateStats(
    runs,
    runOf('2026-11-02T08:00:00.000Z', [ran('A', 'passed-by-ai'), ran('B', 'failed')]),
    3,
  )
  updateStats(
    runs,
    runOf('2026-11-03T08:00:00.000Z', [ran('A', 'failed'), ran('B', 'passed', 1)]),
    3,
  )
  updateStats(runs, runOf('2026-11-04T08:00:00.000Z', [ran('A', 'failed')]), 3)

  assert.deepEqual(json(cwd), {
    A: {
      'android-emu': {
        runs: [
          { at: '2026-11-02T08:00:00.000Z', result: 'passed-by-ai' },
          { at: '2026-11-03T08:00:00.000Z', result: 'failed' },
          { at: '2026-11-04T08:00:00.000Z', result: 'failed' },
        ],
        lastPassedAt: '2026-11-02T08:00:00.000Z',
        firstRunAt: '2026-11-01T08:00:00.000Z',
        failing: 2,
      },
    },
    B: {
      'android-emu': {
        runs: [
          { at: '2026-11-02T08:00:00.000Z', result: 'failed' },
          { at: '2026-11-03T08:00:00.000Z', result: 'passed', retries: 1 },
        ],
        lastPassedAt: '2026-11-03T08:00:00.000Z',
        firstRunAt: '2026-11-02T08:00:00.000Z',
        failing: 0,
      },
    },
  })
})

test('turtle stats: when each case passed last, how many times in a row it failed since, how often it passed of its runs, its days in quarantine; and the stale ones, in quarantine or without a pass for longer than staleDays', async () => {
  const cwd = project({ stats: { staleDays: 14 } })
  const runs = join(cwd, 'runs')
  updateStats(runs, runOf('2026-11-01T08:00:00.000Z', [ran('A', 'passed'), ran('C', 'failed')]))
  updateStats(runs, runOf('2026-11-18T08:00:00.000Z', [ran('A', 'failed'), ran('B', 'passed')]))
  updateStats(runs, runOf('2026-11-19T08:00:00.000Z', [ran('A', 'failed'), ran('B', 'passed')]))
  writeFileSync(
    join(cwd, 'quarantine.json'),
    JSON.stringify({ B: { reason: 'redone', since: '2026-11-01' } }),
  )

  const { data, text } = await stats({ cwd, now: () => new Date('2026-11-20T09:00:00.000Z') })

  assert.deepEqual(
    (data as { cases: unknown[] }).cases.map((each) => {
      const { id, failing, passed, runs, quarantinedDays, stale } = each as Record<string, unknown>
      return { id, failing, passed, runs, quarantinedDays, stale }
    }),
    [
      {
        id: 'A',
        failing: 2,
        passed: 1,
        runs: 3,
        quarantinedDays: null,
        stale: ['no pass for 19 days'],
      },
      {
        id: 'B',
        failing: 0,
        passed: 2,
        runs: 2,
        quarantinedDays: 19,
        stale: ['in quarantine for 19 days'],
      },
      {
        id: 'C',
        failing: 1,
        passed: 0,
        runs: 1,
        quarantinedDays: null,
        stale: ['no pass in 19 days'],
      },
    ],
  )
  assert.match(
    text,
    /^A {2}passed last 2026-11-01T08:00:00\.000Z {2}2 failed in a row {2}1 of the last 3 passed$/m,
  )
  assert.match(
    text,
    /^B {2}passed last 2026-11-19T08:00:00\.000Z {2}0 failed in a row {2}2 of the last 2 passed {2}in quarantine 19 days$/m,
  )
  assert.match(text, /^C {2}never passed {2}1 failed in a row {2}0 of the last 1 passed$/m)
  assert.match(
    text,
    /^stale, over 14 days:\n {2}A: no pass for 19 days\n {2}B: in quarantine for 19 days\n {2}C: no pass in 19 days$/m,
  )

  // Within staleDays, nothing is stale
  const soon = await stats({ cwd, now: () => new Date('2026-11-10T09:00:00.000Z') })
  assert.doesNotMatch(soon.text, /stale/)
})

test('a case that never passes is stale once it has failed for staleDays, however many runs the window has let go of; its failures in a row are counted past the window (review I2)', async () => {
  const cwd = project({ stats: { window: 2, staleDays: 14 } })
  const runs = join(cwd, 'runs')
  for (const day of ['01', '10', '18', '19']) {
    updateStats(runs, runOf(`2026-11-${day}T08:00:00.000Z`, [ran('A', 'failed')]), 2)
  }

  const { data, text } = await stats({ cwd, now: () => new Date('2026-11-20T09:00:00.000Z') })

  const [a] = (data as { cases: Record<string, unknown>[] }).cases
  assert.deepEqual([a?.failing, a?.runs, a?.stale], [4, 2, ['no pass in 19 days']])
  assert.match(text, /^A {2}never passed {2}4 failed in a row {2}0 of the last 2 passed$/m)
})

test('a stats.json that is no JSON: turtle stats is CONFIG_INVALID, which names it; turtle run keeps its own result, and says on stderr that the history is not up to date (review I4)', async () => {
  const cwd = project()
  writeFileSync(join(cwd, 'runs', 'stats.json'), '{ "A": ')

  await assert.rejects(stats({ cwd }), (error: Error & { code?: string }) => {
    return error.code === 'CONFIG_INVALID' && error.message.includes('stats.json is no JSON')
  })
  const launch: Launch = (_args, env) => {
    const record = {
      startedAt: '2026-11-19T08:00:00.000Z',
      runDir: env.TURTLE_RUN_DIR,
      cases: [ran('A', 'passed')],
      totals: { cases: 1, passed: 1, 'passed-by-ai': 0, failed: 0, skipped: 0 },
      errors: [],
      exitCode: 0,
      selection: null,
    }
    writeFileSync(join(env.TURTLE_RUN_DIR!, 'run.json'), JSON.stringify(record))
    return 0
  }
  const result = await run({ all: true }, { launch, json: false, cwd })
  assert.equal((result as { exitCode: number }).exitCode, 0)
})

test('turtle run brings runs/stats.json up to date, by stats.window; not a run with --to-step or --stop-at-failure, which does not run its cases through', async () => {
  const report = (runDir: string): RunRecord =>
    ({
      startedAt: '2026-11-19T08:00:00.000Z',
      runDir,
      cases: [ran('A', 'passed')],
      totals: { cases: 1, passed: 1, 'passed-by-ai': 0, failed: 0, skipped: 0 },
      errors: [],
      exitCode: 0,
      selection: null,
    }) as unknown as RunRecord
  const launch: Launch = (_args, env) => {
    writeFileSync(
      join(env.TURTLE_RUN_DIR!, 'run.json'),
      JSON.stringify(report(env.TURTLE_RUN_DIR!)),
    )
    return 0
  }
  const files = {
    'tests/A.test.ts': "import { test } from 'turtle-use'\ntest.case('A', async () => {})\n",
  }

  for (const options of [
    { case: 'A', 'to-step': '1' },
    { all: true, 'stop-at-failure': true },
  ]) {
    const cwd = project()
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(join(cwd, 'tests'), { recursive: true })
      writeFileSync(join(cwd, name), content)
    }
    await run(options, { launch, json: false, cwd })
    assert.equal(existsSync(join(cwd, 'runs', 'stats.json')), false, JSON.stringify(options))
  }

  const cwd = project({ stats: { window: 1 } })
  await run({ all: true }, { launch, json: false, cwd })
  await run({ all: true }, { launch, json: false, cwd })
  assert.deepEqual(json(cwd).A['android-emu'].runs, [
    { at: '2026-11-19T08:00:00.000Z', result: 'passed' },
  ])
})
