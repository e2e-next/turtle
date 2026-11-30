// turtle monitor on runs' directories made by hand: the list of the runs, a run followed as events
// are added to it, the evidence it serves and what it refuses, and one monitor a directory. The
// servers are real ones, on ports the system gives; the last test starts one as turtle run does.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Writable } from 'node:stream'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { TurtleError } from '../../src/errors.ts'
import {
  ensureMonitor,
  type Message,
  monitor,
  runningMonitor,
  runsLister,
  startMonitor,
} from '../../src/monitor/server.ts'
import type { RunEvent } from '../../src/report/events.ts'
import { version } from '../../src/version.ts'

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
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'turtle-monitor-')))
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

/** run.json, as far as the monitor reads one */
const report = (totals: object, exitCode: number): string =>
  JSON.stringify({
    startedAt: '2026-11-10T08:00:00.000Z',
    durationMs: 5_000,
    config: { workers: 1 },
    cases: [],
    totals,
    errors: [],
    exitCode,
  })

const TOTALS = { cases: 2, passed: 1, 'passed-by-ai': 0, failed: 1, skipped: 0 }

/** A page at the address: what it has been sent so far, `until` it is as many messages, 5 s at
 *  most, and what closes it */
async function open(url: string) {
  const control = new AbortController()
  const response = await fetch(url, { signal: control.signal })
  const all: Message[] = []
  const reading = (async () => {
    const decoder = new TextDecoder()
    let text = ''
    for await (const chunk of response.body!) {
      text += decoder.decode(chunk, { stream: true })
      for (let end = text.indexOf('\n\n'); end !== -1; end = text.indexOf('\n\n')) {
        all.push(JSON.parse(text.slice('data: '.length, end)) as Message)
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
  return { response, all, until, close }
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

test('the list has the runs of the directory, the newest first, and nothing else that is there: one that is over with its totals, as its run.json has them now; one whose process is there, running; one whose process is gone, aborted; one made a moment ago, before its first event, running', () => {
  const { runs } = project({
    '2026-11-10T08-00-00/run.json': report(TOTALS, 1),
    '2026-11-10T09-00-00/events.jsonl': lines(STARTED(process.pid), BEGIN),
    '2026-11-10T10-00-00/events.jsonl': lines(STARTED(GONE), BEGIN),
    '2026-11-10T10-00-00-2/sync.json': '{}',
    'test-results/.last-run.json': '{}',
    'stats.json': '{}',
  })
  const list = runsLister(runs, kill)

  const none = { totals: null, exitCode: null }
  assert.deepEqual(list(), [
    { id: '2026-11-10T10-00-00-2', state: 'running', startedAt: '2026-11-10T10:00:00Z', ...none },
    { id: '2026-11-10T10-00-00', state: 'aborted', startedAt: '2026-11-10T10:00:00Z', ...none },
    { id: '2026-11-10T09-00-00', state: 'running', startedAt: '2026-11-10T09:00:00Z', ...none },
    {
      id: '2026-11-10T08-00-00',
      state: 'ended',
      startedAt: '2026-11-10T08:00:00Z',
      totals: TOTALS,
      exitCode: 1,
    },
  ])

  // turtle triage writes a run's run.json again
  const again = join(runs, '2026-11-10T08-00-00', 'run.json')
  writeFileSync(again, report({ ...TOTALS, passed: 2, failed: 0 }, 0))
  utimesSync(again, new Date(), new Date(Date.now() + 5_000))
  assert.deepEqual(list().at(-1)?.totals, { ...TOTALS, passed: 2, failed: 0 })
  assert.equal(list().at(-1)?.exitCode, 0)

  assert.deepEqual(runsLister(join(runs, 'none'), kill)(), [])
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
  assert.deepEqual(await (await fetch(`${up.url}/api/info`)).json(), { turtle: version, cwd, runs })
  assert.deepEqual(await (await fetch(`${up.url}/api/runs`)).json(), [
    { id: run, state: 'ended', startedAt: '2026-11-10T08:00:00Z', totals: TOTALS, exitCode: 1 },
  ])
  const page = await fetch(up.url)
  assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8')
  assert.match(await page.text(), /<title>turtle monitor<\/title>/)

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

test('a page following a run is sent the run whole, then its events, and then each case as it changes, as events are added to events.jsonl, till the run says it is over', async (t) => {
  const run = '2026-11-10T08-00-00'
  const { cwd, runs } = project({
    [`${run}/events.jsonl`]: lines(STARTED(process.pid), BEGIN),
  })
  const events = join(runs, run, 'events.jsonl')
  const up = await startMonitor({ cwd, runs, port: 0, kill })
  t.after(() => up.close())

  const page = await open(`${up.url}/api/runs/${run}/stream`)
  t.after(() => page.close())
  assert.equal(page.response.headers.get('content-type'), 'text/event-stream; charset=utf-8')
  await page.until(2)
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

  const page = await open(`${up.url}/api/runs/2026-11-10T09-00-00/stream`)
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

  const before = await open(`${up.url}/api/runs/2026-11-10T08-00-00/stream`)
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
  const all = (await page.until(2)) as unknown as {
    kind: string
    runs: { id: string; state: string }[]
  }[]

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
  assert.deepEqual(await (await fetch(`${url}/api/info`)).json(), { turtle: version, cwd, runs })
  assert.equal(await ensureMonitor(cwd), url)
  assert.equal((JSON.parse(readFileSync(claim, 'utf8')) as { pid: number }).pid, pid)

  process.kill(pid, 'SIGTERM')
  for (let waited = 0; existsSync(claim) && waited < 5_000; waited += 50) await sleep(50)
  assert.ok(!existsSync(claim))
  await assert.rejects(fetch(`${url}/api/info`))
})
