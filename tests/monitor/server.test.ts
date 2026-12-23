// turtle monitor on runs' directories made by hand: the runs in their batches, every case with its
// last result, a run followed as events are added to it, the evidence it serves and what it
// refuses, and one monitor a directory. The
// servers are real ones, on ports the system gives; the last test starts one as turtle run does.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { request } from 'node:http'
import { dirname, join } from 'node:path'
import { Writable } from 'node:stream'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseCase } from '../../src/case/load.ts'
import { TurtleError } from '../../src/errors.ts'
import {
  ensureMonitor,
  type Message,
  monitor,
  runningMonitor,
  runsIndex,
  startDetached,
  startMonitor,
} from '../../src/monitor/server.ts'
import type { RunEvent } from '../../src/report/events.ts'
import { version } from '../../src/version.ts'
import { tempDir } from '../support/temp.ts'

/** A pid no process has, for the kill below */
const GONE = 999_999_999

/** process.kill, for which the process GONE is gone, and every other is there */
const kill = ((pid: number) => {
  if (pid === GONE) throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' })
  return true
}) as typeof process.kill

/** A directory to run turtle in, by its real path as a process started there names it, with a
 *  turtle.config.ts as far as turtle monitor reads one, and its runs directory with the files
 *  given, by their paths from it */
function project(files: Record<string, string> = {}): { cwd: string; runs: string } {
  const cwd = realpathSync(tempDir('turtle-monitor-'))
  const runs = join(cwd, 'runs')
  mkdirSync(runs)
  writeFileSync(join(cwd, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(
    join(cwd, 'turtle.config.ts'),
    `export default ${JSON.stringify({ testDir: join(cwd, 'tests'), metadata: { turtle: { runs } }, projects: [] })}\n`,
  )
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(runs, name)), { recursive: true })
    writeFileSync(join(runs, name), content)
  }
  return { cwd, runs }
}

/** Events as events.jsonl has them, a line each */
const lines = (...events: RunEvent[]): string =>
  events
    .map((event) => `${JSON.stringify({ at: '2026-11-10T08:00:00.000Z', ...event })}\n`)
    .join('')

const of = (id: string) => ({ id, project: 'android-emu' })

const STARTED = (pid: number): RunEvent => ({ type: 'run-start', pid, options: { all: true } })
const BEGIN: RunEvent = {
  type: 'begin',
  workers: 1,
  cases: [
    { ...of('DEMO-001'), title: 'Case one', steps: ['Tap Tab One', 'Tap Row A'] },
    { ...of('DEMO-002'), title: 'Case two', steps: ['Launch the App'] },
  ],
}

/** A case in run.json, as far as the monitor reads one: passed, its steps all run, unless said */
const entry = (id: string, more: object = {}) => ({
  id,
  title: `Title of ${id}`,
  project: 'android-emu',
  result: 'passed',
  steps: [{ n: 1 }, { n: 2 }],
  failure: null,
  dir: `${id}/android-emu`,
  ...more,
})

/** run.json, as far as the monitor reads one */
const report = (totals: object, exitCode: number, cases: object[] = []): string =>
  JSON.stringify({
    startedAt: '2026-11-10T08:00:00.000Z',
    durationMs: 5_000,
    config: { workers: 1 },
    cases,
    totals,
    errors: [],
    exitCode,
  })

const TOTALS = { cases: 2, passed: 1, 'passed-by-ai': 0, failed: 1, skipped: 0 }

/** A page at the address: what it has been sent so far, `until` it is as many messages, 5 s at
 *  most, and what closes it. The runs, which come on every connection, are kept apart in `runs`
 *  for a page that follows a run */
async function open(url: string, { following = false } = {}) {
  const control = new AbortController()
  const response = await fetch(url, { signal: control.signal })
  const all: Message[] = []
  const runs: Message[] = []
  const reading = (async () => {
    const decoder = new TextDecoder()
    let text = ''
    for await (const chunk of response.body!) {
      text += decoder.decode(chunk, { stream: true })
      for (let end = text.indexOf('\n\n'); end !== -1; end = text.indexOf('\n\n')) {
        const message = JSON.parse(text.slice('data: '.length, end)) as Message
        ;(following && message.kind === 'runs' ? runs : all).push(message)
        text = text.slice(end + 2)
      }
    }
    // Closed: the read ends in the abort
  })().catch(() => undefined)
  const until = async (count: number): Promise<Message[]> => {
    for (let waited = 0; all.length < count; waited += 20) {
      if (waited > 5_000) throw new Error(`${all.length} of ${count} messages came`)
      await sleep(20)
    }
    return all
  }
  const close = (): Promise<void> => {
    control.abort()
    return reading
  }
  return { response, all, runs, until, close }
}

/** A request with the headers given, which fetch does not let a caller set all of */
function plain(url: string, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve, reject) => {
    request(url, { headers }, (response) => {
      response.resume()
      resolve(response.statusCode ?? 0)
    })
      .on('error', reject)
      .end()
  })
}

test('the index has the runs of the directory, the newest first, and nothing else that is there: one that is over with its totals and how each of its cases ended, as its run.json has them now; one whose process is there, running; one whose process is gone, aborted; one made a moment ago, before its first event, running. Each is of its batch, by what its first event says turtle run was given, or by its cases, and has its number in it', () => {
  const failed = entry('DEMO-002', { result: 'failed', failure: { step: 2 } })
  const { runs } = project({
    '2026-11-10T08-00-00/run.json': report(TOTALS, 1, [entry('DEMO-001'), failed]),
    '2026-11-10T09-00-00/events.jsonl': lines(STARTED(process.pid), BEGIN),
    '2026-11-10T10-00-00/events.jsonl': lines(STARTED(GONE), BEGIN),
    '2026-11-10T10-00-00-2/sync.json': '{}',
    'test-results/.last-run.json': '{}',
    'stats.json': '{}',
  })
  const index = runsIndex(runs, kill)

  const none = { durationMs: null, totals: null, exitCode: null, partial: false, cases: [] }
  const all = { batch: 'all@', label: '--all', single: false }
  const [fresh, gone, live, over, ...rest] = index()
  assert.deepEqual(rest, [])
  assert.deepEqual(fresh, {
    id: '2026-11-10T10-00-00-2',
    state: 'running',
    startedAt: '2026-11-10T10:00:00Z',
    ...none,
    batch: '',
    label: '',
    single: false,
    n: null,
  })
  assert.deepEqual(gone, {
    id: '2026-11-10T10-00-00',
    state: 'aborted',
    startedAt: '2026-11-10T10:00:00Z',
    ...none,
    ...all,
    n: null,
  })
  assert.deepEqual(live, {
    id: '2026-11-10T09-00-00',
    state: 'running',
    startedAt: '2026-11-10T09:00:00Z',
    ...none,
    ...all,
    n: 1,
  })
  assert.match(over!.batch, /^set:[0-9a-f]{12}$/)
  assert.deepEqual(
    { ...over, batch: '' },
    {
      id: '2026-11-10T08-00-00',
      state: 'ended',
      startedAt: '2026-11-10T08:00:00Z',
      durationMs: 5_000,
      totals: TOTALS,
      exitCode: 1,
      batch: '',
      label: '2 cases (selection not recorded)',
      single: false,
      partial: false,
      n: 1,
      cases: [
        {
          id: 'DEMO-001',
          project: 'android-emu',
          title: 'Title of DEMO-001',
          result: 'passed',
          step: null,
        },
        {
          id: 'DEMO-002',
          project: 'android-emu',
          title: 'Title of DEMO-002',
          result: 'failed',
          step: 2,
        },
      ],
    },
  )

  // turtle triage writes a run's run.json again
  const again = join(runs, '2026-11-10T08-00-00', 'run.json')
  writeFileSync(again, report({ ...TOTALS, passed: 2, failed: 0 }, 0, [entry('DEMO-001')]))
  utimesSync(again, new Date(), new Date(Date.now() + 5_000))
  assert.deepEqual(index().at(-1)?.totals, { ...TOTALS, passed: 2, failed: 0 })
  assert.deepEqual([index().at(-1)?.exitCode, index().at(-1)?.batch], [0, 'case:DEMO-001'])

  assert.deepEqual(runsIndex(join(runs, 'none'), kill)(), [])
})

test('a run under --to-step is a trial: by its first event, which says what turtle run was given; and for a run from before turtle kept that, by its cases that passed, each with as many steps run, or all its md has where that is fewer, as the lock in its case.json counts them. A case that passed short of its md among others that ran further makes no trial', () => {
  const lock = (steps: number) =>
    JSON.stringify({
      lock: Object.fromEntries([
        ['ctx', 'c'],
        ...Array.from({ length: steps }, (_, i) => [`s${i + 1}`, 'h']),
      ]),
    })
  const one = report(TOTALS, 0, [entry('DEMO-001')])
  const { runs } = project({
    // Two of its md's three steps ran, and it passed
    '2026-11-10T08-00-00/run.json': one,
    '2026-11-10T08-00-00/DEMO-001/android-emu/case.json': lock(3),
    // Both of its md's two
    '2026-11-10T08-10-00/run.json': one,
    '2026-11-10T08-10-00/DEMO-001/android-emu/case.json': lock(2),
    // It failed in its second step of three: it ran as far as it could
    '2026-11-10T08-20-00/run.json': report(TOTALS, 1, [
      entry('DEMO-001', { result: 'failed', failure: { step: 2 } }),
    ]),
    '2026-11-10T08-20-00/DEMO-001/android-emu/case.json': lock(3),
    // It left no case.json to count by
    '2026-11-10T08-30-00/run.json': one,
    // Several cases, one short of its md and one that ran further: its ts leaves a step out
    '2026-11-10T08-32-00/run.json': report(TOTALS, 0, [
      entry('DEMO-001'),
      entry('DEMO-002', { steps: [{ n: 1 }, { n: 2 }, { n: 3 }, { n: 4 }] }),
    ]),
    '2026-11-10T08-32-00/DEMO-001/android-emu/case.json': lock(3),
    '2026-11-10T08-32-00/DEMO-002/android-emu/case.json': lock(4),
    // Several cases, each stopped after its second step, or run through where it has one
    '2026-11-10T08-34-00/run.json': report(TOTALS, 0, [
      entry('DEMO-001'),
      entry('DEMO-002'),
      entry('DEMO-003', { steps: [{ n: 1 }] }),
    ]),
    '2026-11-10T08-34-00/DEMO-001/android-emu/case.json': lock(3),
    '2026-11-10T08-34-00/DEMO-002/android-emu/case.json': lock(5),
    '2026-11-10T08-34-00/DEMO-003/android-emu/case.json': lock(1),
    // What it was given says: a trial, whatever ran
    '2026-11-10T08-40-00/run.json': one,
    '2026-11-10T08-40-00/events.jsonl': lines({
      type: 'run-start',
      pid: GONE,
      options: { case: 'DEMO-001', 'to-step': '2', 'stop-at-failure': true },
    }),
    // And no trial, whatever the lock says
    '2026-11-10T08-50-00/run.json': one,
    '2026-11-10T08-50-00/events.jsonl': lines({
      type: 'run-start',
      pid: GONE,
      options: { tags: 'qa', project: 'android-emu' },
    }),
    '2026-11-10T08-50-00/DEMO-001/android-emu/case.json': lock(3),
  })

  assert.deepEqual(
    runsIndex(runs, kill)()
      .toReversed()
      .map(({ id, partial, batch, n }) => [
        id.slice(11, 16),
        partial,
        batch.replace(/^set:.*/, 'set'),
        n,
      ]),
    [
      ['08-00', true, 'case:DEMO-001', null],
      ['08-10', false, 'case:DEMO-001', 1],
      ['08-20', false, 'case:DEMO-001', 2],
      ['08-30', false, 'case:DEMO-001', 3],
      ['08-32', false, 'set', 1],
      ['08-34', true, 'set', null],
      ['08-40', true, 'case:DEMO-001', null],
      ['08-50', false, 'tags:qa@android-emu', 1],
    ],
  )
})

test('the monitor has every batch and every case of the directory, a case its md’s title and its last result, or none for one that never ran; and a batch by its key, with its runs and its table: every run there is, however many', async (t) => {
  const qa = lines({ type: 'run-start', pid: GONE, options: { tags: 'qa' } })
  const failed = entry('DEMO-002', { result: 'failed', failure: { step: 2 } })
  const files: Record<string, string> = {
    '2026-11-10T08-00-00/run.json': report(TOTALS, 1, [entry('DEMO-001'), failed]),
    '2026-11-10T08-00-00/events.jsonl': qa,
    '2026-11-10T08-10-00/run.json': report(TOTALS, 0, [entry('DEMO-001'), entry('DEMO-002')]),
    '2026-11-10T08-10-00/events.jsonl': qa,
  }
  // More runs than a page of anything: each is there
  for (let i = 0; i < 60; i += 1) {
    files[`2026-11-09T08-${String(i).padStart(2, '0')}-00/run.json`] = report(TOTALS, 0, [
      entry('DEMO-001'),
    ])
  }
  const { cwd, runs } = project(files)
  const cases = join(cwd, 'cases')
  mkdirSync(cases)
  for (const [id, title] of [
    ['DEMO-001', 'Case one'],
    ['DEMO-002', 'Case two'],
    ['DEMO-009', 'Never run'],
  ]) {
    writeFileSync(
      join(cases, `${id}.md`),
      `---\nid: ${id}\ntitle: ${title}\n---\n## Steps\n1. Tap Tab One\n`,
    )
  }
  writeFileSync(join(cases, 'notes.txt'), 'no case')
  const up = await startMonitor({ cwd, runs, cases, port: 0, kill })
  t.after(() => up.close())

  const rows = (await (await fetch(`${up.url}/api/runs`)).json()) as { id: string }[]
  assert.equal(rows.length, 62)
  assert.ok(!('cases' in rows[0]!))

  const all = (await (await fetch(`${up.url}/api/overview`)).json()) as {
    cases: {
      id: string
      title: string
      project: string | null
      runs: number
      last: { run: string; result: string } | null
    }[]
    batches: {
      key: string
      label: string
      runs: number
      cases: number
      last: { id: string; n: number }
    }[]
  }
  assert.deepEqual(
    all.cases.map(({ id, title, project, runs: ran, last }) => [
      id,
      title,
      project,
      ran,
      last?.result,
      last?.run,
    ]),
    [
      ['DEMO-001', 'Case one', 'android-emu', 62, 'passed', '2026-11-10T08-10-00'],
      ['DEMO-002', 'Case two', 'android-emu', 2, 'passed', '2026-11-10T08-10-00'],
      ['DEMO-009', 'Never run', null, 0, undefined, undefined],
    ],
  )
  assert.deepEqual(
    all.batches.map(({ key, label, runs: ran, cases: of, last }) => [
      key,
      label,
      ran,
      of,
      last.id,
      last.n,
    ]),
    [
      ['tags:qa@', '--tags qa', 2, 2, '2026-11-10T08-10-00', 2],
      ['case:DEMO-001', 'DEMO-001', 60, 1, '2026-11-09T08-59-00', 60],
    ],
  )

  const found = (await (
    await fetch(`${up.url}/api/batches/${encodeURIComponent('tags:qa@')}`)
  ).json()) as {
    label: string
    runs: { n: number }[]
    columns: { n: number }[]
    cases: { id: string; cells: ({ result: string } | null)[] }[]
  }
  assert.deepEqual(
    [found.label, found.runs.map(({ n }) => n), found.columns.map(({ n }) => n)],
    ['--tags qa', [2, 1], [1, 2]],
  )
  assert.deepEqual(
    found.cases.map(({ id, cells }) => [id, cells.map((past) => past?.result)]),
    [
      ['DEMO-001', ['passed', 'passed']],
      ['DEMO-002', ['failed', 'passed']],
    ],
  )
  assert.equal(
    (await fetch(`${up.url}/api/batches/${encodeURIComponent('tags:other@')}`)).status,
    404,
  )
  assert.equal((await fetch(`${up.url}/api/batches`)).status, 404)
})

test("the monitor answers on this machine alone, and only reads: its page, what it is the monitor of, the runs, and a run's files as text or as a picture; nothing outside a run's directory, no other method, and no page that reaches it by another name", async (t) => {
  const run = '2026-11-10T08-00-00'
  const { cwd, runs } = project({
    [`${run}/run.json`]: report(TOTALS, 1),
    [`${run}/DEMO-001/android-emu/step-1/action.log`]: '1. Tap Tab One\nstep 1: 0.812s\n',
    [`${run}/DEMO-001/android-emu/step-1/screenshot.png`]: 'not a picture, but named one',
    [`${run}/DEMO-001/android-emu/step-1/page.html`]: '<script>document.title = 1</script>',
  })
  writeFileSync(join(cwd, 'secret.txt'), 'not a run')
  const up = await startMonitor({ cwd, runs, port: 0, kill })
  t.after(() => up.close())

  assert.match(up.url, /^http:\/\/127\.0\.0\.1:\d+$/)
  assert.deepEqual(await (await fetch(`${up.url}/api/info`)).json(), {
    turtle: version,
    cwd,
    runs,
    explain: false,
  })
  // A run with no case is of no batch
  assert.deepEqual(await (await fetch(`${up.url}/api/runs`)).json(), [
    {
      id: run,
      state: 'ended',
      startedAt: '2026-11-10T08:00:00Z',
      durationMs: 5_000,
      totals: TOTALS,
      exitCode: 1,
      batch: '',
      label: '',
      single: false,
      partial: false,
      n: null,
    },
  ])
  const page = await fetch(up.url)
  assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8')
  const source = await page.text()
  assert.match(source, /<title>turtle monitor<\/title>/)
  // English, but where this browser chose Chinese, which the page's script sees to
  assert.match(source, /<html lang="en">/)

  const file = (path: string) => fetch(`${up.url}/files/${path}`)
  const step = `${run}/DEMO-001/android-emu/step-1`
  const log = await file(`${step}/action.log`)
  assert.equal(log.headers.get('content-type'), 'text/plain; charset=utf-8')
  assert.equal(await log.text(), '1. Tap Tab One\nstep 1: 0.812s\n')
  assert.equal((await file(`${step}/screenshot.png`)).headers.get('content-type'), 'image/png')
  assert.match((await file(`${run}/run.json`)).headers.get('content-type')!, /^application\/json/)
  // Whatever a run's file says, it is no page of the monitor's
  const html = await file(`${step}/page.html`)
  assert.equal(html.headers.get('content-type'), 'text/plain; charset=utf-8')
  assert.equal(html.headers.get('x-content-type-options'), 'nosniff')

  for (const path of [
    `${run}/..%2F..%2Fsecret.txt`,
    `${run}/DEMO-001/..%2F..%2F..%2F..%2Fsecret.txt`,
    `${run}/%00`,
    `${run}/DEMO-001/android-emu/step-9/action.log`,
    `${run}/DEMO-001`,
    run,
    'test-results/x.txt',
    '2026-11-10T09-00-00/run.json',
  ]) {
    assert.equal((await file(path)).status, 404, path)
  }
  assert.equal((await fetch(`${up.url}/api/runs/${run}/other`)).status, 404)
  assert.equal((await fetch(`${up.url}/api/runs/2026-11-10T09-00-00/stream`)).status, 404)
  assert.equal((await fetch(`${up.url}/api/info`, { method: 'POST' })).status, 405)
  assert.equal(await plain(`${up.url}/api/info`, { host: 'example.test' }), 403)
  assert.equal(
    await plain(`${up.url}/api/info`, { host: `localhost:${new URL(up.url).port}` }),
    200,
  )

  await up.close()
  await assert.rejects(fetch(`${up.url}/api/info`))
  assert.ok(!existsSync(join(cwd, '.turtle', 'monitor.json')))
})

/** A POST with the headers given, Host and Origin those of the monitor's page unless said */
function post(
  url: string,
  path: string,
  headers: Record<string, string | undefined> = {},
): Promise<{ status: number; body: string }> {
  const { host } = new URL(url)
  const given = { host, origin: url, ...headers }
  return new Promise((resolve, reject) => {
    request(
      `${url}${path}`,
      {
        method: 'POST',
        headers: Object.fromEntries(
          Object.entries(given).filter(([, value]) => value !== undefined),
        ),
      },
      (response) => {
        let body = ''
        response.setEncoding('utf8')
        response.on('data', (chunk: string) => (body += chunk))
        response.on('end', () => resolve({ status: response.statusCode ?? 0, body }))
      },
    )
      .on('error', reject)
      .end()
  })
}

test("the monitor's two buttons: from its own page alone, for a case of a run it has, it starts turtle explain on a case that failed in a step, and turtle run of a case alone, in the project and on the device the run had, while no run is under way. It says which runs came after, and an explanation as explain.json has it, with whether its process is there", async (t) => {
  const run = '2026-11-10T08-00-00'
  const failed = { result: 'failed', failure: { step: 2 } }
  const { cwd, runs } = project({
    [`${run}/run.json`]: JSON.stringify({
      ...(JSON.parse(report(TOTALS, 1)) as object),
      devices: { 'android-emu': { id: 'emulator-5554', platform: 'android' } },
      cases: [
        entry('DEMO-001', failed),
        entry('DEMO-002'),
        entry('DEMO-003', { result: 'failed', failure: { step: null } }),
        entry('DEMO-004', { ...failed, project: 'android-phone', dir: 'DEMO-004/android-phone' }),
      ],
    }),
    '2026-11-10T08-10-00/run.json': report(TOTALS, 0, [entry('DEMO-001')]),
  })
  const started: { args: string[]; cwd: string; log: string }[] = []
  const start = (args: string[], at: string, log: string) => {
    started.push({ args, cwd: at, log })
  }
  const up = await startMonitor({ cwd, runs, port: 0, kill, explain: true, start })
  t.after(() => up.close())
  const info = (await (await fetch(`${up.url}/api/info`)).json()) as { explain: boolean }
  assert.equal(info.explain, true)

  const explained = await post(up.url, `/api/explain/${run}/DEMO-001/android-emu`)
  assert.equal(explained.status, 202)
  const { startedAt, log } = JSON.parse(explained.body) as { startedAt: string; log: string }
  assert.match(startedAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/)
  // Where what it says goes, from the directory: the page names it, should nothing come. The
  // case's own, beside its explain.json: another case explained at once has another
  assert.equal(log, join('runs', run, 'DEMO-001', 'android-emu', 'explain.log'))
  const other = await post(up.url, `/api/explain/${run}/DEMO-004/android-phone`)
  assert.equal(other.status, 202)
  assert.equal(
    (JSON.parse(other.body) as { log: string }).log,
    join('runs', run, 'DEMO-004', 'android-phone', 'explain.log'),
  )
  const rerun = await post(up.url, `/api/rerun/${run}/DEMO-001/android-emu`)
  assert.equal(rerun.status, 202)
  assert.equal((JSON.parse(rerun.body) as { log: string }).log, join('.turtle', 'run.log'))
  // Another at once, before the run started has a directory: it would run beside the first
  const again = await post(up.url, `/api/rerun/${run}/DEMO-004/android-phone`)
  assert.equal(again.status, 409)
  assert.match(again.body, /under way/)
  assert.equal(started.length, 3)
  // Once the run started is in the index, and over, another may start
  const { startedAt: rerunAt } = JSON.parse(rerun.body) as { startedAt: string }
  const made = rerunAt.slice(0, -1).replaceAll(':', '-')
  mkdirSync(join(runs, made))
  writeFileSync(join(runs, made, 'run.json'), report(TOTALS, 0))
  // A project the run had no device of runs on the one its config picks
  assert.equal((await post(up.url, `/api/rerun/${run}/DEMO-004/android-phone`)).status, 202)
  const runLog = join(cwd, '.turtle', 'run.log')
  assert.deepEqual(started, [
    {
      args: ['explain', join(runs, run), '--case', 'DEMO-001/android-emu'],
      cwd,
      log: join(runs, run, 'DEMO-001', 'android-emu', 'explain.log'),
    },
    {
      args: ['explain', join(runs, run), '--case', 'DEMO-004/android-phone'],
      cwd,
      log: join(runs, run, 'DEMO-004', 'android-phone', 'explain.log'),
    },
    {
      args: ['run', '--case', 'DEMO-001', '--project', 'android-emu', '--device', 'emulator-5554'],
      cwd,
      log: runLog,
    },
    { args: ['run', '--case', 'DEMO-004', '--project', 'android-phone'], cwd, log: runLog },
  ])
  started.length = 0

  const port = new URL(up.url).port
  const refused: [string, Record<string, string | undefined>, number][] = [
    // Not its own page: another site, none at all, another name of this machine's
    [`/api/explain/${run}/DEMO-001/android-emu`, { origin: 'http://example.test' }, 403],
    [`/api/rerun/${run}/DEMO-001/android-emu`, { origin: undefined }, 403],
    [`/api/rerun/${run}/DEMO-001/android-emu`, { origin: `http://localhost:${port}` }, 403],
    [
      `/api/explain/${run}/DEMO-001/android-emu`,
      { host: 'example.test', origin: 'http://example.test' },
      403,
    ],
    // Nothing the runs have
    ['/api/explain/2026-11-10T09-00-00/DEMO-001/android-emu', {}, 404],
    [`/api/rerun/${run}/DEMO-009/android-emu`, {}, 404],
    [`/api/explain/${run}/..%2F${run}/DEMO-001/android-emu`, {}, 404],
    [`/api/rerun/${run}/DEMO-001/android-emu/..`, {}, 404],
    [`/api/explain/${run}`, {}, 404],
    // A case that did not fail in a step has nothing to explain
    [`/api/explain/${run}/DEMO-002/android-emu`, {}, 409],
    [`/api/explain/${run}/DEMO-003/android-emu`, {}, 409],
    // Any other POST
    ['/api/info', {}, 405],
    ['/api/explain', {}, 405],
    [`/files/${run}/run.json`, {}, 405],
  ]
  for (const [path, headers, status] of refused) {
    const said = `${path} ${JSON.stringify(headers)}`
    assert.equal((await post(up.url, path, headers)).status, status, said)
  }
  assert.deepEqual(started, [])

  // An explanation: none yet; one under way, whose process is there or gone
  const explanation = async () =>
    (await fetch(`${up.url}/api/explain/${run}/DEMO-001/android-emu`)).json()
  assert.equal(await explanation(), null)
  const file = join(runs, run, 'DEMO-001', 'android-emu', 'explain.json')
  mkdirSync(dirname(file), { recursive: true })
  const running = {
    status: 'running',
    startedAt: '2026-11-10T09:00:00.000Z',
    pid: process.pid,
    prompt: 'explain-v1',
  }
  writeFileSync(file, JSON.stringify(running))
  assert.deepEqual(await explanation(), { ...running, alive: true })
  // Not started again while it is under way
  assert.equal((await post(up.url, `/api/explain/${run}/DEMO-001/android-emu`)).status, 409)
  writeFileSync(file, JSON.stringify({ ...running, pid: GONE }))
  assert.deepEqual(await explanation(), { ...running, pid: GONE, alive: false })
  assert.equal((await post(up.url, `/api/explain/${run}/DEMO-001/android-emu`)).status, 202)
  assert.equal((await fetch(`${up.url}/api/explain/${run}/DEMO-009/android-emu`)).status, 404)

  // What came of its cases after it
  assert.deepEqual(await (await fetch(`${up.url}/api/later/${run}`)).json(), {
    'DEMO-001/android-emu': { run: '2026-11-10T08-10-00', result: 'passed' },
  })
  assert.equal((await fetch(`${up.url}/api/later/2026-11-10T09-00-00`)).status, 404)

  // A run under way: no case runs again till it is over
  started.length = 0
  mkdirSync(join(runs, '2026-11-10T09-00-00'))
  appendFileSync(join(runs, '2026-11-10T09-00-00', 'events.jsonl'), lines(STARTED(process.pid)))
  const busy = await post(up.url, `/api/rerun/${run}/DEMO-001/android-emu`)
  assert.equal(busy.status, 409)
  assert.match(busy.body, /under way/)
  assert.deepEqual(started, [])
})

test('what the monitor starts for its page says what it says in the log it is given, its directory made where there is none, which the next one there writes over: a command that fails before it writes anything leaves why there', async () => {
  const { cwd } = project()
  /** The log once it has the line, 10 s at most */
  const said = async (line: RegExp) => {
    let text = ''
    for (let waited = 0; waited < 10_000 && !line.test(text); waited += 50) {
      await sleep(50)
      text = existsSync(log) ? readFileSync(log, 'utf8') : ''
    }
    return text
  }
  const log = join(cwd, 'runs', '2026-11-10T08-00-00', 'DEMO-001', 'android-emu', 'explain.log')
  startDetached(['explain', '--case', 'DEMO-001/android-emu'], cwd, log)
  assert.match(
    await said(/^USAGE: /m),
    /^USAGE: turtle explain takes a run directory, or --last, and --case/m,
  )

  writeFileSync(log, 'an older one\n')
  startDetached(['explain', '--last'], cwd, log)
  const again = await said(/^USAGE: /m)
  assert.match(again, /^USAGE: turtle explain takes a run directory, or --last, and --case/m)
  assert.doesNotMatch(again, /an older one/)
})

test('a run of a case again that has not got to its directory stops another for 30 s at most: one that never started stands in no one’s way after', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const run = '2026-11-10T08-00-00'
  const { cwd, runs } = project({ [`${run}/run.json`]: report(TOTALS, 0, [entry('DEMO-001')]) })
  const started: string[][] = []
  const start = (args: string[]) => {
    started.push(args)
  }
  const up = await startMonitor({ cwd, runs, port: 0, kill, start })
  t.after(() => up.close())
  const rerun = () => post(up.url, `/api/rerun/${run}/DEMO-001/android-emu`)

  assert.equal((await rerun()).status, 202)
  assert.equal((await rerun()).status, 409)
  t.mock.timers.tick(29_000)
  assert.equal((await rerun()).status, 409)
  t.mock.timers.tick(1_001)
  assert.equal((await rerun()).status, 202)
  assert.equal(started.length, 2)
})

test('a button whose command the monitor cannot start, its log not to be opened, answers 500 with why: the monitor stays up, and a run it did not start stands in no one’s way', async (t) => {
  const run = '2026-11-10T08-00-00'
  const { cwd, runs } = project({
    [`${run}/run.json`]: report(TOTALS, 1, [
      entry('DEMO-001', { result: 'failed', failure: { step: 2 } }),
    ]),
  })
  let failing = true
  const started: string[][] = []
  const start = (args: string[], _: string, log: string) => {
    if (failing) throw new Error(`EACCES: permission denied, open '${log}'`)
    started.push(args)
  }
  const up = await startMonitor({ cwd, runs, port: 0, kill, explain: true, start })
  t.after(() => up.close())
  const rerun = () => post(up.url, `/api/rerun/${run}/DEMO-001/android-emu`)

  // A case directory, or .turtle/, that cannot be written
  const explained = await post(up.url, `/api/explain/${run}/DEMO-001/android-emu`)
  assert.equal(explained.status, 500)
  assert.match(explained.body, /EACCES: permission denied, open '.*android-emu\/explain\.log'/)
  const refused = await rerun()
  assert.equal(refused.status, 500)
  assert.match(refused.body, /EACCES: permission denied, open '.*run\.log'/)
  assert.equal((await fetch(`${up.url}/api/info`)).status, 200)
  failing = false
  assert.equal((await rerun()).status, 202)
  assert.equal(started.length, 1)
})

test('a monitor of a directory whose config has no judge starts no explanation', async (t) => {
  const run = '2026-11-10T08-00-00'
  const { cwd, runs } = project({
    [`${run}/run.json`]: report(TOTALS, 1, [
      entry('DEMO-001', { result: 'failed', failure: { step: 2 } }),
    ]),
  })
  const started: string[][] = []
  const start = (args: string[]) => {
    started.push(args)
  }
  const up = await startMonitor({ cwd, runs, port: 0, kill, start })
  t.after(() => up.close())
  const info = (await (await fetch(`${up.url}/api/info`)).json()) as { explain: boolean }
  assert.equal(info.explain, false)
  assert.equal((await post(up.url, `/api/explain/${run}/DEMO-001/android-emu`)).status, 409)
  assert.deepEqual(started, [])
})

test("a step's actions are sent in words, an element by the name names.json beside the config gives it, read anew each time; one that is no JSON is said, and stops nothing", async (t) => {
  const run = '2026-11-10T08-00-00'
  const step = `${run}/DEMO-001/android-emu/step-1`
  const { cwd, runs } = project({
    [`${step}/action.log`]:
      "1. Tap Tab One\n  +0.003s    0.800s  ok      screen.getByTestId('tab_one').tap()\nstep 1: 0.812s\n",
  })
  const up = await startMonitor({ cwd, runs, port: 0, kill })
  t.after(() => up.close())
  const get = async () => {
    const { actions, problem } = (await (await fetch(`${up.url}/api/actions/${step}`)).json()) as {
      actions: { said: string }[]
      problem: string | null
    }
    return { said: actions.map(({ said }) => said), problem }
  }

  assert.deepEqual(await get(), { said: ['Tap tab_one'], problem: null })
  writeFileSync(join(cwd, 'names.json'), '{ "tab_one": "Tab One" }')
  assert.deepEqual(await get(), { said: ['Tap Tab One'], problem: null })
  writeFileSync(join(cwd, 'names.json'), '{ "tab_one": "Tab One", }')
  const broken = await get()
  assert.deepEqual(broken.said, ['Tap tab_one'])
  assert.match(broken.problem!, /^names\.json /)
  writeFileSync(join(cwd, 'names.json'), '{ "tab_one": 1 }')
  assert.match((await get()).problem!, /^names\.json /)

  for (const path of [`${run}/DEMO-001/android-emu/step-9`, `${run}/..%2F..%2F`, run]) {
    assert.equal((await fetch(`${up.url}/api/actions/${path}`)).status, 404, path)
  }
})

test("a request a mock answered in a step comes after the step's actions, once its net.jsonl is written, which the answer says", async (t) => {
  const step = '2026-11-10T08-00-00/DEMO-001/android-emu/step-1'
  const { cwd, runs } = project({
    [`${step}/action.log`]:
      "1. Tap Tab One\n  +0.003s    0.800s  ok      screen.getByTestId('tab_one').tap()\nstep 1: 0.812s\n",
  })
  const up = await startMonitor({ cwd, runs, port: 0, kill })
  t.after(() => up.close())
  const get = async () => {
    const answer = await fetch(`${up.url}/api/actions/${step}`)
    const { actions, net } = (await answer.json()) as { actions: { said: string }[]; net: boolean }
    return { said: actions.map(({ said }) => said), net }
  }

  assert.deepEqual(await get(), { said: ['Tap tab_one'], net: false })
  writeFileSync(
    join(runs, step, 'net.jsonl'),
    '{"request":{"method":"POST","host":"api.pond.test","path":"/orders"},"response":{"status":500},"matched_by":"POST:api.pond.test/orders","mode":"json"}\n',
  )
  assert.deepEqual(await get(), {
    said: ['Tap tab_one', 'POST /orders got 500 from a mock'],
    net: true,
  })
})

test("a step's actions, and what is wrong with names.json, are said in English unless the page asks for Chinese", async (t) => {
  const step = '2026-11-10T08-00-00/DEMO-001/android-emu/step-1'
  const { cwd, runs } = project({
    [`${step}/action.log`]:
      "1. Tap Tab One\n  +0.003s    0.800s  ok      screen.getByTestId('tab_one').tap()\nstep 1: 0.812s\n",
  })
  const up = await startMonitor({ cwd, runs, port: 0, kill })
  t.after(() => up.close())
  const get = async (query: string) => {
    const answer = await fetch(`${up.url}/api/actions/${step}${query}`)
    const { actions, problem } = (await answer.json()) as {
      actions: { said: string }[]
      problem: string | null
    }
    return { said: actions.map(({ said }) => said), problem }
  }

  for (const query of ['', '?lang=en', '?lang=fr', '?lang=ZH']) {
    assert.deepEqual(await get(query), { said: ['Tap tab_one'], problem: null }, query)
  }
  assert.deepEqual(await get('?lang=zh'), { said: ['点击 tab_one'], problem: null })
  writeFileSync(join(cwd, 'names.json'), '{ "tab_one": "第一个标签" }')
  assert.deepEqual(await get(''), { said: ['Tap 第一个标签'], problem: null })
  assert.deepEqual(await get('?lang=zh'), { said: ['点击第一个标签'], problem: null })
  writeFileSync(join(cwd, 'names.json'), '{ "tab_one": "第一个标签", }')
  assert.match((await get('')).problem!, /^names\.json is not valid JSON: /)
  assert.match((await get('?lang=zh')).problem!, /^names\.json 不是合法的 JSON：/)
  writeFileSync(join(cwd, 'names.json'), '{ "tab_one": 1 }')
  assert.equal((await get('')).problem, 'names.json must be { "<testID>": "<name>" }')
  assert.equal((await get('?lang=zh')).problem, 'names.json 要写成 { "<testID>": "<名字>" }')
})

test("a case's md is sent whole, with what each of its steps expects: none for a step the md has had changed since the run, by the hashes the run's case.json kept, and the md as it is for a case with no case.json yet", async (t) => {
  const run = '2026-11-10T08-00-00'
  const md = (expect: string) =>
    `---\nid: DEMO-001\n---\n## 步骤\n1. 点 "Tab One"\n   期望：${expect}\n2. 点 "Row A"\n3. 点 "Row B"\n   期望：能看到 "B"\n`
  const { ctxHash, steps } = parseCase(md('标题是 "One"'))
  const lock = { ctx: ctxHash, s1: steps[0]!.hash, s2: steps[1]!.hash, s3: steps[2]!.hash }
  const { cwd, runs } = project({
    [`${run}/DEMO-001/android-emu/case.json`]: JSON.stringify({ lock }),
    [`${run}/DEMO-001/ios-sim/step-1/action.log`]: '1. Tap\n',
  })
  const cases = join(cwd, 'cases')
  mkdirSync(cases)
  writeFileSync(join(cases, 'DEMO-001.md'), md('标题是 "One"'))
  writeFileSync(join(cwd, 'secret.md'), 'no case')
  const up = await startMonitor({ cwd, runs, cases, port: 0, kill })
  t.after(() => up.close())
  const get = async (path: string) => (await fetch(`${up.url}/api/md/${path}`)).json()

  const ran = `DEMO-001/${run}/DEMO-001/android-emu`
  const same = [
    { expect: '标题是 "One"', changed: false },
    { expect: null, changed: false },
    { expect: '能看到 "B"', changed: false },
  ]
  assert.deepEqual(await get(ran), {
    file: 'cases/DEMO-001.md',
    text: md('标题是 "One"'),
    steps: same,
    changed: false,
  })

  writeFileSync(join(cases, 'DEMO-001.md'), md('标题是 "Two"'))
  const changed = [{ expect: null, changed: true }, ...same.slice(1)]
  const after = (await get(ran)) as { steps: object[]; changed: boolean }
  assert.deepEqual([after.steps, after.changed], [changed, true])
  // Under way, or not started: the md it is running from
  for (const path of ['DEMO-001', `DEMO-001/${run}/DEMO-001/ios-sim`]) {
    const now = (await get(path)) as { steps: object[]; changed: boolean }
    assert.deepEqual(now.steps[0], { expect: '标题是 "Two"', changed: false }, path)
    assert.equal(now.changed, false, path)
  }
  for (const path of ['DEMO-009', '..%2Fsecret', '%00']) {
    assert.equal((await fetch(`${up.url}/api/md/${path}`)).status, 404, path)
  }
})

test('a page following a run is sent, on one connection, the runs of the directory, the run whole, then its events, and then each case as it changes, as events are added to events.jsonl, till the run says it is over', async (t) => {
  const run = '2026-11-10T08-00-00'
  const { cwd, runs } = project({
    [`${run}/events.jsonl`]: lines(STARTED(process.pid), BEGIN),
  })
  const events = join(runs, run, 'events.jsonl')
  const up = await startMonitor({ cwd, runs, port: 0, kill })
  t.after(() => up.close())

  const page = await open(`${up.url}/api/runs/${run}/stream`, { following: true })
  t.after(() => page.close())
  assert.equal(page.response.headers.get('content-type'), 'text/event-stream; charset=utf-8')
  await page.until(2)
  // On the same connection, and first: the runs of the directory, which a page has one way to
  const [listed] = page.runs
  assert.ok(listed?.kind === 'runs')
  assert.deepEqual(
    listed.runs.map(({ id, state, batch, n }) => [id, state, batch, n]),
    [[run, 'running', 'all@', 1]],
  )
  appendFileSync(
    events,
    lines(
      { type: 'case-begin', ...of('DEMO-001'), retry: 0, worker: 0 },
      { type: 'step-begin', ...of('DEMO-001'), n: 1 },
    ),
  )
  await page.until(4)
  // Half a line is no event yet, however often the file is read
  appendFileSync(events, '{"at":"2026-11-10T08:00:09.000Z","type":"end",')
  await sleep(600)
  assert.equal(page.all.length, 4)
  appendFileSync(events, `"totals":${JSON.stringify(TOTALS)},"exitCode":1,"durationMs":9000}\n`)
  const all = await page.until(6)

  assert.deepEqual(
    all.map(({ kind }) => kind),
    ['run', 'log', 'case', 'log', 'run', 'log'],
  )
  const [whole, first, changed, second, over, last] = all
  assert.ok(whole?.kind === 'run' && changed?.kind === 'case' && over?.kind === 'run')
  assert.ok(first?.kind === 'log' && second?.kind === 'log' && last?.kind === 'log')
  assert.ok(!Number.isNaN(Date.parse(whole.now)))
  assert.deepEqual(
    [whole.run.id, whole.run.state, whole.run.pid, whole.counts.pending],
    [run, 'running', process.pid, 2],
  )
  assert.deepEqual(
    first.events.map(({ type }) => type),
    ['run-start', 'begin'],
  )
  assert.deepEqual(
    [changed.case.id, changed.case.state, changed.case.steps[0]?.state, changed.counts.running],
    ['DEMO-001', 'running', 'running', 1],
  )
  assert.deepEqual(
    second.events.map(({ type }) => type),
    ['case-begin', 'step-begin'],
  )
  assert.deepEqual(
    [over.run.state, over.run.exitCode, over.run.cases.map(({ state }) => state)],
    ['ended', 1, ['skipped', 'skipped']],
  )
  assert.deepEqual(
    last.events.map(({ type }) => type),
    ['end'],
  )
})

test('a run whose process is gone before it said it was over is aborted, once what it wrote last is read; a run from before turtle kept events is sent as its run.json has it', async (t) => {
  const { cwd, runs } = project({
    '2026-11-10T09-00-00/events.jsonl': lines(STARTED(GONE), BEGIN, {
      type: 'case-begin',
      ...of('DEMO-001'),
      retry: 0,
      worker: 0,
    }),
    '2026-11-10T08-00-00/run.json': report(TOTALS, 1),
  })
  const up = await startMonitor({ cwd, runs, port: 0, kill })
  t.after(() => up.close())

  const page = await open(`${up.url}/api/runs/2026-11-10T09-00-00/stream`, { following: true })
  t.after(() => page.close())
  const gone = await page.until(3)
  const last = gone.at(-1)
  assert.ok(last?.kind === 'run')
  assert.deepEqual(
    [last.run.state, last.run.cases.map(({ state }) => state)],
    ['aborted', ['skipped', 'skipped']],
  )
  assert.deepEqual(
    gone.map(({ kind }) => kind),
    ['run', 'log', 'run'],
  )

  const before = await open(`${up.url}/api/runs/2026-11-10T08-00-00/stream`, { following: true })
  t.after(() => before.close())
  const [old] = await before.until(1)
  assert.ok(old?.kind === 'run')
  assert.deepEqual([old.run.state, old.run.exitCode, old.run.workers], ['ended', 1, 1])
})

test('the list is sent to a page as it is, and again when it changes: a run that starts', async (t) => {
  const { cwd, runs } = project({ '2026-11-10T08-00-00/run.json': report(TOTALS, 1) })
  const up = await startMonitor({ cwd, runs, port: 0, kill })
  t.after(() => up.close())

  const page = await open(`${up.url}/api/runs/stream`)
  t.after(() => page.close())
  await page.until(1)
  mkdirSync(join(runs, '2026-11-10T09-00-00'))
  writeFileSync(join(runs, '2026-11-10T09-00-00', 'events.jsonl'), lines(STARTED(process.pid)))
  const all = (await page.until(2)) as Extract<Message, { kind: 'runs' }>[]

  assert.deepEqual(
    all.map(({ kind, runs: rows }) => [kind, rows.map(({ id, state }) => `${id} ${state}`)]),
    [
      ['runs', ['2026-11-10T08-00-00 ended']],
      ['runs', ['2026-11-10T09-00-00 running', '2026-11-10T08-00-00 ended']],
    ],
  )
})

test('a directory has one monitor: a second one is USAGE, which says where the first is; one that is gone, whose file is still there, or whose port answers nothing, stands in no one’s way', async (t) => {
  const { cwd, runs } = project()
  const claim = join(cwd, '.turtle', 'monitor.json')
  const up = await startMonitor({ cwd, runs, port: 0 })
  t.after(() => up.close())

  assert.deepEqual(JSON.parse(readFileSync(claim, 'utf8')), { pid: process.pid, url: up.url })
  assert.deepEqual(await runningMonitor(cwd), { pid: process.pid, url: up.url })
  await assert.rejects(
    startMonitor({ cwd, runs, port: 0 }),
    (error: TurtleError) =>
      error.code === 'USAGE' &&
      error.message === `a monitor of this directory is running already, at ${up.url}` &&
      (error.data as { url: string }).url === up.url,
  )
  // The one refused takes nothing from the one that is up
  assert.deepEqual(JSON.parse(readFileSync(claim, 'utf8')), { pid: process.pid, url: up.url })
  await up.close()
  assert.ok(!existsSync(claim))
  assert.equal(await runningMonitor(cwd), null)

  // A process that has ended, by its pid
  const { pid } = spawnSync(process.execPath, ['-e', ''])
  writeFileSync(claim, JSON.stringify({ pid, url: 'http://127.0.0.1:8878' }))
  assert.equal(await runningMonitor(cwd), null)
  // A process that is there, and is no monitor: nothing answers where the file says, the port
  // the monitor closed above had
  writeFileSync(claim, JSON.stringify({ pid: process.pid, url: up.url }))
  assert.equal(await runningMonitor(cwd), null)
  const next = await startMonitor({ cwd, runs, port: 0 })
  t.after(() => next.close())
  assert.deepEqual(JSON.parse(readFileSync(claim, 'utf8')), { pid: process.pid, url: next.url })
})

test("a port another directory's monitor has is left to it: this one takes another", async (t) => {
  const one = project()
  const other = project()
  const first = await startMonitor({ ...one, port: 0 })
  t.after(() => first.close())
  const port = Number(new URL(first.url).port)

  const second = await startMonitor({ ...other, port })
  t.after(() => second.close())

  assert.notEqual(new URL(second.url).port, String(port))
  assert.deepEqual(await (await fetch(`${second.url}/api/info`)).json(), {
    turtle: version,
    cwd: other.cwd,
    runs: other.runs,
    explain: false,
  })
})

test('with a time to be idle for, a monitor stops once no run has been under way and no page open for as long, and not before', async (t) => {
  const run = '2026-11-10T08-00-00'
  const { cwd, runs } = project({ [`${run}/events.jsonl`]: lines(STARTED(process.pid), BEGIN) })
  const up = await startMonitor({ cwd, runs, port: 0, idleMs: 100, kill })
  t.after(() => up.close())
  let stopped = false
  void up.closed.then(() => (stopped = true))

  // A run under way keeps it up
  await sleep(400)
  assert.equal(stopped, false)
  // And so does a page, the run over
  const page = await open(`${up.url}/api/runs/stream`)
  writeFileSync(join(runs, run, 'run.json'), report(TOTALS, 1))
  await sleep(400)
  assert.equal(stopped, false)
  await page.close()

  await up.closed
  assert.ok(!existsSync(join(cwd, '.turtle', 'monitor.json')))
})

test('--idle takes minutes: anything else is USAGE, and nothing starts', async () => {
  const { cwd } = project()
  const quiet = new Writable({ write: (_chunk, _encoding, callback) => callback() })

  await assert.rejects(
    monitor({ idle: 'soon' }, { cwd, err: quiet }),
    (error: TurtleError) =>
      error.code === 'USAGE' && /--idle takes a number of minutes/.test(error.message),
  )
  assert.ok(!existsSync(join(cwd, '.turtle', 'monitor.json')))
})

test('turtle run gets the address of the directory’s monitor, which is started where there is none: the turtle command, detached, which is up after the call; the one that is up is the one a second call gets, and it stops when it is told to', async (t) => {
  const { cwd, runs } = project()
  const claim = join(cwd, '.turtle', 'monitor.json')
  t.after(() => {
    const left = existsSync(claim)
      ? (JSON.parse(readFileSync(claim, 'utf8')) as { pid: number })
      : null
    if (left !== null && left.pid !== process.pid) process.kill(left.pid, 'SIGTERM')
  })

  const url = await ensureMonitor(cwd)

  const { pid } = JSON.parse(readFileSync(claim, 'utf8')) as { pid: number }
  assert.notEqual(pid, process.pid)
  assert.deepEqual(await (await fetch(`${url}/api/info`)).json(), {
    turtle: version,
    cwd,
    runs,
    explain: false,
  })
  assert.equal(await ensureMonitor(cwd), url)
  assert.equal((JSON.parse(readFileSync(claim, 'utf8')) as { pid: number }).pid, pid)

  process.kill(pid, 'SIGTERM')
  for (let waited = 0; existsSync(claim) && waited < 5_000; waited += 50) await sleep(50)
  assert.ok(!existsSync(claim))
  await assert.rejects(fetch(`${url}/api/info`))
})
