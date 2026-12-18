// turtle's reporter on a fake Playwright: the results Playwright would hand it, and the evidence a
// run's workers would have left in its directory, all of it synthetic. What it writes: the console,
// run.json and trace.md, which tests/report/trace.test.ts reads closely.
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Writable } from 'node:stream'
import { test } from 'node:test'
import type {
  FullConfig,
  FullResult,
  Suite,
  TestCase,
  TestError,
  TestResult,
  TestStep,
} from '@playwright/test/reporter'
import { parseCase } from '../../src/case/load.ts'
import type { NetConfig } from '../../src/config.ts'
import { expect as playwrightExpect } from '../../src/engine/index.ts'
import { CaseEvidence, type CaseRecord, type StepRecord } from '../../src/evidence.ts'
import type { Tier0Failure } from '../../src/expect.ts'
import type { Logged } from '../../src/report/events.ts'
import setup from '../../src/net-setup.ts'
import { junitXml, prComment } from '../../src/report/outputs.ts'
import TurtleReporter, { type RunRecord } from '../../src/report/reporter.ts'
import type { RunInfo, Selection } from '../../src/run.ts'
import { chineseIn } from '../support/english.ts'

const MDS: Record<string, string> = {
  'DEMO-001': `---
id: DEMO-001
title: 合成用例一
---
## 步骤
1. 点底部导航的 "Home"
   期望：页面标题是 "Home"
2. 点 "Alpha" 这一行
`,
  'DEMO-002': `---
id: DEMO-002
title: 合成用例二
---
## 步骤
1. 冷启动 App
   期望：底部出现 Home 标签
2. 点 "Alpha" 这一行
   期望：详情页标题是 "Alpha"
3. 点左上角的返回按钮
`,
  'DEMO-004': `---
id: DEMO-004
title: 合成用例四
---
## 步骤
1. 冷启动 App
2. 在手机号框里填 "5550101"，点 "Send code"
   期望：页面上显示 "Code sent"
## 网络期望
- POST /auth/code 发出，body 里 phone 是 "5550101"
`,
  'DEMO-003': `---
id: DEMO-003
title: 合成用例三
---
## 步骤
1. 冷启动 App
`,
  'DEMO-005': `---
id: DEMO-005
title: Open a row
---
## Steps
1. Cold-start the App
   Expect: the Home tab is at the bottom
2. Tap the "Alpha" row
   Expect: the title is "Alpha"
`,
}

const TIER0: Tier0Failure = {
  kind: 'mismatch',
  matcher: 'toHaveText',
  expected: 'Alpha',
  actual: 'Beta',
  locator: "getByTestId('title')",
  elapsed: 5_004,
}

const step = (n: number, title: string, more: Partial<StepRecord> = {}): StepRecord => ({
  n,
  title,
  durationMs: 1_000 * n,
  ok: true,
  interrupts: [],
  ...more,
})

const TUNNEL: NetConfig = { adminUrl: 'http://127.0.0.1:8001', session: 'recorded' }

/** A project with the md of every case, and a directory for a run: what turtle run makes before
 *  Playwright starts, sync.json with the states it hands in, android-emu's */
function project(states: Record<string, string> = {}): { root: string; runDir: string } {
  const sync = Object.fromEntries(
    Object.entries(states).map(([id, state]) => [id, { 'android-emu': state }]),
  )
  const root = mkdtempSync(join(tmpdir(), 'turtle-report-'))
  mkdirSync(join(root, 'cases'))
  for (const [id, md] of Object.entries(MDS)) writeFileSync(join(root, 'cases', `${id}.md`), md)
  const runDir = join(root, 'runs', '2026-11-10T08-00-00')
  mkdirSync(runDir, { recursive: true })
  writeFileSync(join(runDir, 'sync.json'), JSON.stringify(sync))
  return { root, runDir }
}

/** case.json, as a case's evidence leaves it once it is over */
function caseJson(
  runDir: string,
  record: Pick<CaseRecord, 'id' | 'result' | 'steps'> & Partial<CaseRecord>,
) {
  const dir = join(runDir, record.id, 'android-emu')
  mkdirSync(dir, { recursive: true })
  const full: CaseRecord = {
    title: null,
    tags: [],
    status: null,
    lock: {},
    project: 'android-emu',
    durationMs: 0,
    ...record,
  }
  writeFileSync(join(dir, 'case.json'), JSON.stringify(full))
}

/** The config Playwright hands a reporter, as far as turtle's reads it */
function fullConfig(root: string, net: NetConfig = TUNNEL): FullConfig {
  return {
    configFile: join(root, 'turtle.config.ts'),
    rootDir: join(root, 'tests'),
    workers: 1,
    projects: [{ name: 'android-emu', timeout: 300_000, use: {} }],
    metadata: {
      turtle: {
        cases: join(root, 'cases'),
        runs: join(root, 'runs'),
        snapshots: join(root, '.turtle', 'snapshots'),
        net,
        projects: { 'android-emu': {} },
      },
    },
  } as unknown as FullConfig
}

/** Where test.case calls Playwright from: turtle's own module */
const TURTLE_TEST = '/project/node_modules/turtle-use/dist/test.js'

/** A test as test.case declares it: titled with the id and the md's title, the id in an
 *  annotation, in the file suite of its ts, which is titled with its path from rootDir. The test's
 *  location is turtle's own module, where test.case called Playwright, and so is its file suite's:
 *  Playwright takes a .js all the tests of a .ts are in for the file it was compiled to */
function declared(id: string): TestCase {
  const project = { name: 'android-emu' }
  const file = {
    type: 'file',
    title: `${id}.test.ts`,
    location: { file: TURTLE_TEST, line: 0, column: 0 },
    parent: { type: 'project', title: 'android-emu', project: () => project },
    project: () => project,
  }
  const title = /^title: (.*)$/m.exec(MDS[id]!)![1]
  return {
    id: `android-emu ${id}`,
    title: `${id} ${title}`,
    annotations: [{ type: 'turtle.case', description: id }],
    location: { file: TURTLE_TEST, line: 74, column: 3 },
    parent: file,
    results: [],
  } as unknown as TestCase
}

/** A result as Playwright hands it to onTestEnd */
function outcome(status: TestResult['status'], more: Partial<TestResult> = {}): TestResult {
  return {
    status,
    duration: 20_000,
    errors: [],
    steps: [],
    annotations: [],
    attachments: [],
    ...more,
  } as unknown as TestResult
}

/** Mobilewright's fixture annotates a test with the device it got */
const DEVICE = [
  { type: 'device.type', description: 'emulator' },
  { type: 'device.platform', description: 'android' },
  { type: 'device.id', description: 'Pixel_8_API_35' },
]

const START = new Date('2026-11-10T08:00:00.000Z')

/** A run through the reporter: Playwright begins, reports `errors` outside every case, ends each
 *  test that has a result, and ends the run. What the console got, and the run's files */
async function report(
  root: string,
  runDir: string | undefined,
  tests: [TestCase, TestResult | undefined][],
  {
    errors = [],
    status,
    net,
    info,
    selection,
  }: {
    errors?: TestError[]
    status?: FullResult['status']
    net?: NetConfig
    info?: RunInfo
    selection?: Selection
  } = {},
) {
  let out = ''
  let err = ''
  const sink = (keep: (text: string) => void) =>
    new Writable({
      write(chunk, _encoding, callback) {
        keep(String(chunk))
        callback()
      },
    })
  const reporter = new TurtleReporter({
    runDir,
    info: info === undefined ? undefined : JSON.stringify(info),
    selection: selection === undefined ? undefined : JSON.stringify(selection),
    out: sink((text) => (out += text)),
    err: sink((text) => (err += text)),
  })
  reporter.onBegin(fullConfig(root, net), {
    allTests: () => tests.map(([declared]) => declared),
  } as unknown as Suite)
  for (const error of errors) reporter.onError(error)
  for (const [declared, result] of tests) if (result) reporter.onTestEnd(declared, result)
  const passed = tests.every(
    ([, result]) => result?.status !== 'failed' && result?.status !== 'timedOut',
  )
  await reporter.onEnd({
    status: status ?? (passed && errors.length === 0 ? 'passed' : 'failed'),
    startTime: START,
    duration: 84_210,
  })
  const read = (name: string) =>
    runDir !== undefined && existsSync(join(runDir, name))
      ? readFileSync(join(runDir, name), 'utf8')
      : undefined
  const runJson = read('run.json')
  return {
    out,
    err,
    run: runJson === undefined ? undefined : (JSON.parse(runJson) as RunRecord),
    trace: read('trace.md'),
  }
}

/** DEMO-001 passed, a dialog handled in its first step; DEMO-002 failed a matcher in step 2 */
function mixedRun(runDir: string) {
  caseJson(runDir, {
    id: 'DEMO-001',
    result: 'passed',
    steps: [
      step(1, '点底部导航的 "Home"', { interrupts: ['rate-us'] }),
      step(2, '点 "Alpha" 这一行'),
    ],
  })
  caseJson(runDir, {
    id: 'DEMO-002',
    result: 'failed',
    steps: [step(1, '冷启动 App'), step(2, '点 "Alpha" 这一行', { ok: false })],
    failure: {
      step: 2,
      code: 'ASSERTION_FAILED',
      message:
        "expect(screen.getByTestId('title')).toHaveText('Alpha'): got \"Beta\" after 5000 ms",
      tier0: TIER0,
    },
  })
}

test('run.json: the config in brief, the device, the tunnel; each case with its ts, its result, its steps from case.json, its sync state and its failure; the totals and the exit code; no call of a model', async () => {
  const { root, runDir } = project({ 'DEMO-001': 'synced', 'DEMO-002': 'stale' })
  mixedRun(runDir)

  const { run } = await report(root, runDir, [
    [declared('DEMO-001'), outcome('passed', { duration: 23_810.4, annotations: DEVICE })],
    [declared('DEMO-002'), outcome('failed', { duration: 18_300, annotations: DEVICE })],
  ])

  assert.deepEqual(run, {
    startedAt: '2026-11-10T08:00:00.000Z',
    durationMs: 84_210,
    runDir,
    config: {
      projects: ['android-emu'],
      workers: 1,
      timeouts: { case: 300_000 },
      gate: 'strict',
    },
    devices: { 'android-emu': { type: 'emulator', platform: 'android', id: 'Pixel_8_API_35' } },
    turtle: null,
    apps: {},
    selection: null,
    tunnel: { adminUrl: 'http://127.0.0.1:8001', session: 'recorded' },
    cases: [
      {
        id: 'DEMO-001',
        title: '合成用例一',
        language: 'zh',
        project: 'android-emu',
        device: 'Pixel_8_API_35',
        file: join('tests', 'DEMO-001.test.ts'),
        result: 'passed',
        status: 'passed',
        durationMs: 23_810,
        steps: [
          step(1, '点底部导航的 "Home"', { interrupts: ['rate-us'] }),
          step(2, '点 "Alpha" 这一行'),
        ],
        interrupts: 1,
        sync: 'synced',
        tsBehindMd: false,
        retries: 0,
        quarantined: null,
        failure: null,
        dir: join('DEMO-001', 'android-emu'),
      },
      {
        id: 'DEMO-002',
        title: '合成用例二',
        language: 'zh',
        project: 'android-emu',
        device: 'Pixel_8_API_35',
        file: join('tests', 'DEMO-002.test.ts'),
        result: 'failed',
        status: 'failed',
        durationMs: 18_300,
        steps: [step(1, '冷启动 App'), step(2, '点 "Alpha" 这一行', { ok: false })],
        interrupts: 0,
        sync: 'stale',
        tsBehindMd: true,
        retries: 0,
        quarantined: null,
        failure: {
          step: 2,
          action: '点 "Alpha" 这一行',
          expect: '详情页标题是 "Alpha"',
          code: 'ASSERTION_FAILED',
          message:
            "expect(screen.getByTestId('title')).toHaveText('Alpha'): got \"Beta\" after 5000 ms",
          tier0: TIER0,
          triage: {
            category: 'undecided',
            reason:
              '屏幕上是 "Beta"，md 期望 详情页标题是 "Alpha"（toHaveText 比的是 "Alpha"，见 run.json 的 tier0），是 App 改了还是 md 过时，由作者判断',
            patch: null,
          },
        },
        dir: join('DEMO-002', 'android-emu'),
      },
    ],
    totals: { cases: 2, passed: 1, 'passed-by-ai': 0, failed: 1, skipped: 0 },
    errors: [],
    exitCode: 1,
    ai: { calls: [], verdicts: 0, act: { live: 0, hit: 0, stale: 0 }, ms: 0 },
  })
  // Beside them, what the run hands on, from run.json (stage 2)
  assert.equal(readFileSync(join(runDir, 'pr-comment.md'), 'utf8'), prComment(run!))
  assert.equal(readFileSync(join(runDir, 'junit.xml'), 'utf8'), junitXml(run!))
})

test("run.json has each case's language, by the steps heading of its md, and triage's reason is in it: en under ## Steps, as for a test with no md and an md with no steps heading (report-english)", async () => {
  const { root, runDir } = project()
  mixedRun(runDir)
  caseJson(runDir, {
    id: 'DEMO-005',
    result: 'failed',
    steps: [step(1, 'Cold-start the App'), step(2, 'Tap the "Alpha" row', { ok: false })],
    failure: {
      step: 2,
      code: 'ASSERTION_FAILED',
      message:
        "expect(screen.getByTestId('title')).toHaveText('Alpha'): got \"Beta\" after 5000 ms",
      tier0: TIER0,
    },
  })
  writeFileSync(join(root, 'cases', 'DEMO-003.md'), '---\nid: DEMO-003\n---\n')
  const plain = { ...declared('DEMO-004'), annotations: [], title: 'a plain test' } as TestCase

  const { run } = await report(root, runDir, [
    [declared('DEMO-001'), outcome('passed')],
    [declared('DEMO-002'), outcome('failed')],
    [declared('DEMO-005'), outcome('failed')],
    [declared('DEMO-003'), outcome('passed')],
    [plain, outcome('passed')],
  ])

  assert.deepEqual(
    run!.cases.map(({ language }) => language),
    ['zh', 'zh', 'en', 'en', 'en'],
  )
  assert.match(run!.cases[1]!.failure!.triage.reason, /^屏幕上是 "Beta"/)
  const { reason } = run!.cases[2]!.failure!.triage
  assert.equal(
    reason,
    'On the screen it is "Beta"; the md expects: the title is "Alpha" (toHaveText compared it ' +
      'with "Alpha", see tier0 in run.json). The author decides whether the App changed or the ' +
      'md is out of date',
  )
  assert.deepEqual(chineseIn(reason), [])
})

test('an md gone by the time its case ends costs the report nothing but its sentences: the failure has none, and is said in English (report-english)', async () => {
  const { root, runDir } = project()
  const reporter = new TurtleReporter({
    runDir,
    out: new Writable({ write: (_, __, done) => done() }),
  })
  const test = declared('DEMO-003')
  reporter.onBegin(fullConfig(root), { allTests: () => [test] } as unknown as Suite)
  unlinkSync(join(root, 'cases', 'DEMO-003.md'))
  const steps = [
    { title: '1. 冷启动 App', category: 'test.step', duration: -1, steps: [] },
  ] as unknown as TestResult['steps']
  reporter.onTestEnd(test, outcome('failed', { errors: [{ message: 'Error: boom' }], steps }))
  await reporter.onEnd({ status: 'failed', startTime: START, duration: 1 })

  const [entry] = (JSON.parse(readFileSync(join(runDir, 'run.json'), 'utf8')) as RunRecord).cases
  assert.deepEqual([entry!.language, entry!.failure!.step, entry!.failure!.action], ['en', 1, null])
  assert.deepEqual(chineseIn(entry!.failure!.triage.reason), [])
})

test("a request that fails its matcher is set against the md's network expectations, not the step's expect of the screen: its item where one names the request, the matcher's value alone where none does (triage-net-expect-text)", async () => {
  const { root, runDir } = project()
  const failed = (locator: string) =>
    caseJson(runDir, {
      id: 'DEMO-004',
      result: 'failed',
      steps: [
        step(1, '冷启动 App'),
        step(2, '在手机号框里填 "5550101"，点 "Send code"', { ok: false }),
      ],
      failure: {
        step: 2,
        code: 'ASSERTION_FAILED',
        message: `expect(${locator}).toHaveJson({ phone: '5550101' }): got {"phone":"5550102"} after 5000 ms`,
        tier0: {
          kind: 'mismatch',
          matcher: 'toHaveJson',
          expected: "{ phone: '5550101' }",
          actual: '{"phone":"5550102"}',
          locator,
          elapsed: 5_003,
        },
      },
    })

  failed("net.request('POST:api.example.test/auth/code')")
  const named = await report(root, runDir, [
    [declared('DEMO-004'), outcome('failed', { annotations: DEVICE })],
  ])
  const failure = named.run!.cases[0]!.failure!
  assert.equal(failure.expect, 'POST /auth/code 发出，body 里 phone 是 "5550101"')
  assert.match(failure.triage.reason, /md 期望 POST \/auth\/code 发出/)
  assert.doesNotMatch(failure.triage.reason, /Code sent/)
  assert.match(named.trace!, /- md 期望：POST \/auth\/code 发出/)

  failed("net.request('POST:api.example.test/auth/verify')")
  const unnamed = (
    await report(root, runDir, [[declared('DEMO-004'), outcome('failed', { annotations: DEVICE })]])
  ).run!.cases[0]!.failure!
  assert.equal(unnamed.expect, null)
  assert.match(unnamed.triage.reason, /toHaveJson 期望 "\{ phone: '5550101' \}"/)
  assert.doesNotMatch(unnamed.triage.reason, /md 期望|Code sent/)
})

test('with --affected, the console first says which tags run and which paths no glob matched, and run.json keeps both', async () => {
  const { root, runDir } = project()
  mixedRun(runDir)
  const selection = {
    affected: { tags: ['p0', 'cart'], unmatched: ['build.gradle', 'README.md'] },
  }

  const { out, run } = await report(root, runDir, [[declared('DEMO-001'), outcome('passed')]], {
    selection,
  })

  assert.deepEqual(out.split('\n').slice(0, 2), [
    '--affected runs the cases tagged p0, cart',
    'no glob of affected in turtle.config.ts matches 2 paths: build.gradle, README.md',
  ])
  assert.deepEqual(run!.selection, selection)

  const matched = await report(root, runDir, [[declared('DEMO-001'), outcome('passed')]], {
    selection: { affected: { tags: ['p0'], unmatched: [] } },
  })
  assert.match(matched.out, /^--affected runs the cases tagged p0\nDEMO-001 /)
})

test("run.json says what ran the run, as turtle run hands it on: turtle by its commit, the App of each project, and its device's name, which Mobilewright's annotations do not have (ios-ai-triage)", async () => {
  const { root, runDir } = project()
  caseJson(runDir, { id: 'DEMO-003', result: 'passed', steps: [step(1, '冷启动 App')] })
  const info: RunInfo = {
    turtle: { version: '0.1.0', sha: 'b0a1c2d', dirty: true },
    apps: { 'android-emu': { versionName: '2.12.0', versionCode: 1140 } },
    devices: { Pixel_8_API_35: 'Pixel 8 API 35' },
  }

  const { run } = await report(
    root,
    runDir,
    [[declared('DEMO-003'), outcome('passed', { annotations: DEVICE })]],
    { info },
  )

  assert.deepEqual([run?.turtle, run?.apps], [info.turtle, info.apps])
  assert.deepEqual(run?.devices, {
    'android-emu': {
      type: 'emulator',
      platform: 'android',
      id: 'Pixel_8_API_35',
      name: 'Pixel 8 API 35',
    },
  })
})

test('a case that passed with an expect.ai holding is passed-by-ai in run.json, as its case.json says, and the run passes', async () => {
  const { root, runDir } = project()
  caseJson(runDir, { id: 'DEMO-003', result: 'passed-by-ai', steps: [step(1, '冷启动 App')] })

  const { run } = await report(root, runDir, [[declared('DEMO-003'), outcome('passed')]])

  assert.equal(run?.cases[0]?.result, 'passed-by-ai')
  assert.deepEqual([run?.totals.passed, run?.totals['passed-by-ai'], run?.exitCode], [0, 1, 0])
})

test("run.json's ai sums up the calls of models the cases left in ai-calls.jsonl", async () => {
  const { root, runDir } = project()
  caseJson(runDir, { id: 'DEMO-003', result: 'passed', steps: [step(1, '冷启动 App')] })
  const at = { case: 'DEMO-003', project: 'android-emu', step: 1, k: 1 }
  writeFileSync(
    join(runDir!, 'ai-calls.jsonl'),
    [
      { kind: 'judge', ...at, ms: 14_000, exitCode: 0, outcome: 'holds' },
      { kind: 'act', ...at, cache: 'stale', ms: 50_000, exitCode: 0, outcome: 'done' },
    ]
      .map((call) => `${JSON.stringify(call)}\n`)
      .join(''),
  )

  const { run } = await report(root, runDir, [[declared('DEMO-003'), outcome('passed')]])

  assert.deepEqual(
    { ...run?.ai, calls: run?.ai.calls.length },
    {
      calls: 2,
      verdicts: 1,
      act: { live: 0, hit: 0, stale: 1 },
      ms: 64_000,
    },
  )
})

test('without a tunnel or a device annotation, run.json has none', async () => {
  const { root, runDir } = project()
  caseJson(runDir, { id: 'DEMO-003', result: 'passed', steps: [step(1, '冷启动 App')] })

  const { run } = await report(root, runDir, [[declared('DEMO-003'), outcome('passed')]], {
    net: false,
  })

  assert.deepEqual([run?.tunnel, run?.devices, run?.cases[0]?.sync], [null, {}, null])
})

test('a case that left no case.json, as one that fails before turtle has its evidence, is filled in from Playwright', async () => {
  const { root, runDir } = project()
  const error = { message: 'Error: the registry did not load\n    at interrupts.ts:3:9' }

  const { run } = await report(root, runDir, [
    [declared('DEMO-003'), outcome('failed', { errors: [error] })],
  ])

  assert.deepEqual(run?.cases[0], {
    id: 'DEMO-003',
    title: '合成用例三',
    language: 'zh',
    project: 'android-emu',
    // No device annotation: it got none
    device: null,
    file: join('tests', 'DEMO-003.test.ts'),
    result: 'failed',
    status: 'failed',
    durationMs: 20_000,
    steps: [],
    interrupts: 0,
    sync: null,
    tsBehindMd: false,
    retries: 0,
    quarantined: null,
    failure: {
      step: null,
      action: null,
      expect: null,
      code: null,
      message: error.message,
      triage: {
        category: 'undecided',
        reason:
          '规则判断不了：没有失败码，Error: the registry did not load（run.json），由作者看证据',
        patch: null,
      },
    },
    dir: join('DEMO-003', 'android-emu'),
  })
})

test('after --stop-at-failure stops the run, the cases it did not get to are skipped, and Playwright saying so is an error outside the cases', async () => {
  const { root, runDir } = project()
  caseJson(runDir, {
    id: 'DEMO-001',
    result: 'failed',
    steps: [step(1, '点底部导航的 "Home"', { ok: false })],
    failure: { step: 1, code: 'ASSERTION_FAILED', message: 'nothing matched after 5000 ms' },
  })
  const stopped = {
    message: '\u001b[31mTesting stopped early after 1 maximum allowed failures.\u001b[39m',
  }

  const { run } = await report(
    root,
    runDir,
    [
      [declared('DEMO-001'), outcome('failed')],
      // Playwright gives a test it did not run no result at all
      [declared('DEMO-002'), undefined],
      [declared('DEMO-003'), undefined],
    ],
    { errors: [stopped] },
  )

  assert.deepEqual(
    run?.cases.map(({ id, result, status, durationMs, failure }) => [
      id,
      result,
      status,
      durationMs,
      failure?.step,
    ]),
    [
      ['DEMO-001', 'failed', 'failed', 20_000, 1],
      ['DEMO-002', 'skipped', 'skipped', 0, undefined],
      ['DEMO-003', 'skipped', 'skipped', 0, undefined],
    ],
  )
  assert.deepEqual(run?.totals, { cases: 3, passed: 0, 'passed-by-ai': 0, failed: 1, skipped: 2 })
  assert.deepEqual(run?.errors, [
    { code: null, message: 'Testing stopped early after 1 maximum allowed failures.' },
  ])
  assert.equal(run?.exitCode, 1)
})

test('a case Playwright stopped as the run stopped, the one another worker ran as --stop-at-failure stopped the run, is skipped: the failure that stopped the run alone sets the exit code, 0 for one in quarantine (final review)', async () => {
  const { root, runDir } = project()
  caseJson(runDir, {
    id: 'DEMO-001',
    result: 'failed',
    steps: [step(1, '点底部导航的 "Home"', { ok: false })],
    failure: { step: 1, code: 'ASSERTION_FAILED', message: 'nothing matched after 5000 ms' },
  })
  writeFileSync(
    join(root, 'quarantine.json'),
    JSON.stringify({ 'DEMO-001': { reason: 'redone', since: '2026-11-19' } }),
  )

  const { run } = await report(
    root,
    runDir,
    [
      [declared('DEMO-001'), outcome('failed')],
      // The other worker's test, which Playwright ends with no error of its own
      [declared('DEMO-002'), outcome('interrupted')],
    ],
    { errors: [{ message: 'Testing stopped early after 1 maximum allowed failures.' }] },
  )

  assert.deepEqual(
    run?.cases.map(({ id, result, status }) => [id, result, status]),
    [
      ['DEMO-001', 'failed', 'failed'],
      ['DEMO-002', 'skipped', 'interrupted'],
    ],
  )
  assert.equal(run?.exitCode, 0)
})

test('the console: each case as it ends, a line for each step in its md sentence, the error under the step that failed, a ts behind its md marked; then a summary in English', async () => {
  const { root, runDir } = project({ 'DEMO-001': 'synced', 'DEMO-002': 'stale' })
  mixedRun(runDir)

  const { out } = await report(root, runDir, [
    [declared('DEMO-001'), outcome('passed', { duration: 23_810 })],
    [declared('DEMO-002'), outcome('failed', { duration: 18_300 })],
  ])

  assert.equal(
    out,
    [
      'DEMO-001 合成用例一  android-emu  23.8 s',
      '  ✓ 1. 点底部导航的 "Home"  1.0 s',
      '  ✓ 2. 点 "Alpha" 这一行  2.0 s',
      'DEMO-002 合成用例二  android-emu  18.3 s  ts behind its md',
      '  ✓ 1. 冷启动 App  1.0 s',
      '  ✗ 2. 点 "Alpha" 这一行  2.0 s',
      "      ASSERTION_FAILED: expect(screen.getByTestId('title')).toHaveText('Alpha'): got \"Beta\" after 5000 ms",
      `2 cases, 1 passed, 1 failed, 84.2 s, ${join('runs', '2026-11-10T08-00-00')}, trace.md: ${join('runs', '2026-11-10T08-00-00', 'trace.md')}`,
      '',
    ].join('\n'),
  )
})

test('a run that passed: no trace.md path in the summary, and the counts of the other results only when there are some', async () => {
  const { root, runDir } = project()
  caseJson(runDir, { id: 'DEMO-003', result: 'passed', steps: [step(1, '冷启动 App')] })

  const { out, run } = await report(root, runDir, [
    [declared('DEMO-003'), outcome('passed')],
    [declared('DEMO-001'), outcome('skipped', { duration: 0 })],
  ])

  assert.equal(
    out.split('\n').at(-2),
    `2 cases, 1 passed, 0 failed, 1 skipped, 84.2 s, ${join('runs', '2026-11-10T08-00-00')}`,
  )
  assert.equal(run?.exitCode, 0)
})

test('a case its timeout stopped failed of that, in the step it was in, whatever its steps left as they were torn down: exit code 3', async () => {
  const { root, runDir } = project()
  // The device went as the fixtures were torn down, under the step the timeout cut short: that is
  // not why the case failed
  caseJson(runDir, {
    id: 'DEMO-002',
    result: 'failed',
    steps: [step(1, '冷启动 App', { ok: false })],
    failure: { step: 1, code: null, message: 'WebSocket is not connected' },
  })
  const timedOut = outcome('timedOut', {
    errors: [{ message: '\u001b[31mTest timeout of 5000ms exceeded.\u001b[39m' }],
    steps: [
      { title: 'Before Hooks', category: 'hook', duration: 30, steps: [] },
      { title: '1. 冷启动 App', category: 'test.step', duration: -1, steps: [] },
      { title: 'After Hooks', category: 'hook', duration: 900, steps: [] },
    ] as unknown as TestResult['steps'],
  })

  const { run, out } = await report(root, runDir, [[declared('DEMO-002'), timedOut]])

  assert.deepEqual(run?.cases[0]?.failure, {
    step: 1,
    action: '冷启动 App',
    expect: '底部出现 Home 标签',
    code: null,
    message: 'Test timeout of 5000ms exceeded.',
    triage: {
      category: 'undecided',
      reason:
        '规则判断不了：没有失败码，Test timeout of 5000ms exceeded.（run.json），由作者看证据',
      patch: null,
    },
  })
  assert.equal(run?.cases[0]?.status, 'timedOut')
  assert.equal(run?.exitCode, 3)
  assert.match(out, /^ {2}✗ 1\. 冷启动 App {2}1\.0 s\n {6}Test timeout of 5000ms exceeded\.\n/m)
})

test('a failure in a step whose sentence is not known, as a test test.case did not declare, shows the step alone', async () => {
  const { root } = project()
  const plain = { ...declared('DEMO-001'), annotations: [], title: 'a plain test' }
  const failedIn2 = outcome('failed', {
    errors: [{ message: 'Error: boom' }],
    steps: [
      { title: '2. two', category: 'test.step', duration: 5, error: { message: 'Error: boom' } },
    ] as unknown as TestResult['steps'],
  })

  const { out } = await report(root, undefined, [[plain as TestCase, failedIn2]])

  assert.match(out, /^ {2}✗ 2\.\n {6}Error: boom$/m)
})

test('a step its timeout cut short before it ended, with nothing in case.json of it, shows under its md sentence', async () => {
  const { root, runDir } = project()
  caseJson(runDir, { id: 'DEMO-002', result: 'failed', steps: [step(1, '冷启动 App')] })
  const timedOut = outcome('timedOut', {
    errors: [{ message: 'Test timeout of 5000ms exceeded.' }],
    steps: [
      { title: '1. 冷启动 App', category: 'test.step', duration: 1_000, steps: [] },
      { title: '2. 点 "Alpha" 这一行', category: 'test.step', duration: -1, steps: [] },
    ] as unknown as TestResult['steps'],
  })

  const { run, out } = await report(root, runDir, [[declared('DEMO-002'), timedOut]])

  assert.equal(run?.cases[0]?.failure?.step, 2)
  assert.match(
    out,
    /^ {2}✓ 1\. 冷启动 App {2}1\.0 s\n {2}✗ 2\. 点 "Alpha" 这一行\n {6}Test timeout of 5000ms exceeded\.\n/m,
  )
})

test('a failure of the environment is exit code 4, before a timeout: its own code, or the plain error Mobilewright gives when no device answers', async () => {
  const { root, runDir } = project()
  caseJson(runDir, {
    id: 'DEMO-001',
    result: 'failed',
    steps: [step(1, '点底部导航的 "Home"', { ok: false })],
    failure: { step: 1, code: null, message: 'RPC call "device.dump" timed out after 30000ms' },
  })
  caseJson(runDir, { id: 'DEMO-002', result: 'failed', steps: [] })

  const { run } = await report(root, runDir, [
    [declared('DEMO-001'), outcome('failed')],
    [
      declared('DEMO-002'),
      outcome('timedOut', { errors: [{ message: 'Test timeout of 5000ms exceeded.' }] }),
    ],
  ])

  assert.equal(run?.cases[0]?.failure?.code, 'DEVICE_NOT_READY')
  assert.equal(run?.cases[0]?.failure?.message, 'RPC call "device.dump" timed out after 30000ms')
  assert.equal(run?.exitCode, 4)

  // Outside every step, Playwright writes the error with its name first
  const other = project()
  const { run: outside } = await report(other.root, other.runDir, [
    [
      declared('DEMO-003'),
      outcome('failed', { errors: [{ message: 'Error: WebSocket is not connected' }] }),
    ],
  ])
  assert.deepEqual([outside?.cases[0]?.failure?.code, outside?.exitCode], ['DEVICE_NOT_READY', 4])

  // mobilecli's agent timing out on a frozen App, as Mobilewright's RpcError gives it
  const frozen = project()
  const { run: froze } = await report(frozen.root, frozen.runDir, [
    [
      declared('DEMO-003'),
      outcome('failed', {
        errors: [
          {
            message:
              'RpcError: failed to tap on device emulator-5554: agent timed out on port 52821 after 10s',
          },
        ],
      }),
    ],
  ])
  // No step's evidence says adb still answered: the device's, as triage has it, CI's to retry
  assert.deepEqual(
    [froze?.cases[0]?.failure?.code, froze?.cases[0]?.failure?.triage.code, froze?.exitCode],
    [null, 'DEVICE_NOT_READY', 4],
  )

  // A code of its own
  const own = project()
  caseJson(own.runDir, {
    id: 'DEMO-003',
    result: 'failed',
    steps: [step(1, '冷启动 App', { ok: false })],
    failure: {
      step: 1,
      code: 'TUNNEL_UNREACHABLE',
      message: 'no tunnel answers at http://127.0.0.1:9',
    },
  })
  const { run: tunnel } = await report(own.root, own.runDir, [
    [declared('DEMO-003'), outcome('failed')],
  ])
  assert.equal(tunnel?.exitCode, 4)
})

test("mobilecli's dump of the screen that came back empty fails a case as the device's: DEVICE_NOT_READY in run.json, triaged as the environment, exit code 4", async () => {
  const { root, runDir } = project()
  const said =
    'failed to dump UI from device Pixel_8_API_35: failed to get view tree dump: no XML content found in uiautomator dump'
  caseJson(runDir, {
    id: 'DEMO-002',
    result: 'failed',
    steps: [step(1, '冷启动 App', { ok: false })],
    failure: { step: 1, code: null, message: said },
  })

  const { run } = await report(root, runDir, [[declared('DEMO-002'), outcome('failed')]])

  const failure = run?.cases[0]?.failure
  assert.deepEqual(
    [failure?.code, failure?.message, failure?.triage.category, failure?.triage.code],
    ['DEVICE_NOT_READY', said, 'environment', 'DEVICE_NOT_READY'],
  )
  assert.equal(run?.exitCode, 4)
})

test("the device refusing the touch mobilecli injected fails a case as the device's: DEVICE_NOT_READY in run.json, triaged as the environment, exit code 4 (device-refused-event)", async () => {
  const { root, runDir } = project()
  const said =
    'failed to tap on device R58M41ABCDE: agent error -32603: device refused ' +
    'MotionEvent { action=ACTION_UP, actionButton=0, id[0]=0, x[0]=540.0, y[0]=1200.0 }'
  caseJson(runDir, {
    id: 'DEMO-002',
    result: 'failed',
    steps: [step(1, '冷启动 App', { ok: false })],
    failure: { step: 1, code: null, message: said },
  })

  const { run } = await report(root, runDir, [[declared('DEMO-002'), outcome('failed')]])

  const failure = run?.cases[0]?.failure
  assert.deepEqual(
    [failure?.code, failure?.triage.category, failure?.triage.code],
    ['DEVICE_NOT_READY', 'environment', 'DEVICE_NOT_READY'],
  )
  assert.equal(run?.exitCode, 4)
})

test("a step a matcher of Playwright's expect failed, on a plain value, is ASSERTION_FAILED from its evidence on: case.json, run.json and triage's reason agree; exit code 1", async () => {
  const { root, runDir } = project()
  const evidence = new CaseEvidence({
    dir: join(runDir, 'DEMO-002', 'android-emu'),
    id: 'DEMO-002',
    project: 'android-emu',
    md: parseCase(MDS['DEMO-002']!),
  })
  const sources = {
    hook: { dumps: 0, dumpMs: 0, firstTree: null, lastTree: null },
    logs: async () => '',
    screenshot: async () => Buffer.from('png'),
  }
  await assert.rejects(
    evidence.step(1, sources, async () => {
      // A box's y, which the case compares with Playwright's own matcher
      playwrightExpect(242).not.toBeGreaterThanOrEqual(176)
    }),
  )
  evidence.end({ passed: false })

  const { run } = await report(root, runDir, [[declared('DEMO-002'), outcome('failed')]])

  const recorded = JSON.parse(
    readFileSync(join(runDir, 'DEMO-002', 'android-emu', 'case.json'), 'utf8'),
  )
  const failure = run?.cases[0]?.failure
  assert.deepEqual([recorded.failure.code, failure?.code], ['ASSERTION_FAILED', 'ASSERTION_FAILED'])
  assert.match(
    failure?.triage.reason ?? '',
    /^规则判断不了：ASSERTION_FAILED，expect\(received\)\.not\.toBeGreaterThanOrEqual\(expected\)（run\.json）/,
  )
  assert.equal(run?.exitCode, 1)
})

test("a failure's message is redacted where turtle first keeps it, and run.json, trace.md and the console have it so: case.json's, from its evidence; Playwright's, for a case that left none there and outside every case", async () => {
  const { root, runDir } = project()
  const opened = 'cannot open app://login?token=made-up-token in the App'
  const evidence = new CaseEvidence({
    dir: join(runDir, 'DEMO-002', 'android-emu'),
    id: 'DEMO-002',
    project: 'android-emu',
    md: parseCase(MDS['DEMO-002']!),
  })
  const sources = {
    hook: { dumps: 0, dumpMs: 0, firstTree: null, lastTree: null },
    logs: async () => '',
    screenshot: async () => Buffer.from('png'),
  }
  await assert.rejects(
    evidence.step(1, sources, async () => {
      throw new Error(opened)
    }),
  )
  evidence.end({ passed: false })

  const { run, trace, out } = await report(
    root,
    runDir,
    [
      [declared('DEMO-002'), outcome('failed')],
      [declared('DEMO-003'), outcome('failed', { errors: [{ message: `Error: ${opened}` }] })],
    ],
    { errors: [{ message: `Error: ${opened}` }] },
  )

  const redacted = 'cannot open app://login?token=[REDACTED] in the App'
  assert.deepEqual(
    [...(run?.cases ?? []).map(({ failure }) => failure?.message), run?.errors[0]?.message],
    [redacted, `Error: ${redacted}`, `Error: ${redacted}`],
  )
  for (const written of [JSON.stringify(run), trace, out]) {
    assert.doesNotMatch(written ?? '', /made-up/)
  }
})

test("the run's setup that finds no tunnel is exit code 4: Playwright hands its error on as text, and its code and hint come from net-setup", async () => {
  const { root, runDir } = project()
  const nowhere = 'http://127.0.0.1:9'
  let thrown: Error | undefined
  try {
    await setup({ metadata: { turtle: { net: { adminUrl: nowhere } } } })
  } catch (error) {
    thrown = error as Error
  }
  // What Playwright makes of an error a globalSetup throws
  const serialized = { message: `${thrown?.name}: ${thrown?.message}`, stack: thrown?.stack }

  try {
    const { run, out } = await report(root, runDir, [], { errors: [serialized] })

    assert.deepEqual(
      run?.errors.map(({ code, message }) => [code, message]),
      [['TUNNEL_UNREACHABLE', `no tunnel answers at ${nowhere}`]],
    )
    assert.match(run?.errors[0]?.hint ?? '', /never starts one/)
    assert.deepEqual([run?.cases, run?.exitCode], [[], 4])
    assert.match(out, /^TUNNEL_UNREACHABLE: no tunnel answers at http:\/\/127\.0\.0\.1:9$/m)
  } finally {
    delete process.env.TURTLE_SETUP_FAILURE
  }
})

test('a flaky case that passes when it runs again: the console says it runs again, then which retry passed; run.json has the last try, its evidence in retry-1/, and how often it ran again; trace.md marks it; the run passes (stage 2)', async () => {
  const { root, runDir } = project()
  // The first try's evidence, which failed, and the second's, beside it
  caseJson(runDir, {
    id: 'DEMO-001',
    result: 'failed',
    steps: [step(1, '点底部导航的 "Home"', { ok: false })],
    failure: { step: 1, code: 'ASSERTION_FAILED', message: 'got "Away" after 5000 ms' },
  })
  const second = join(runDir, 'DEMO-001', 'android-emu', 'retry-1')
  mkdirSync(second, { recursive: true })
  const passedRecord: CaseRecord = {
    id: 'DEMO-001',
    title: null,
    tags: [],
    status: null,
    lock: {},
    project: 'android-emu',
    durationMs: 0,
    result: 'passed',
    steps: [step(1, '点底部导航的 "Home"'), step(2, '点 "Alpha" 这一行')],
  }
  writeFileSync(join(second, 'case.json'), JSON.stringify(passedRecord))
  let out = ''
  const reporter = new TurtleReporter({
    runDir,
    out: new Writable({
      write(chunk, _encoding, callback) {
        out += String(chunk)
        callback()
      },
    }),
    err: new Writable({ write: (_chunk, _encoding, callback) => callback() }),
  })
  const flaky = { ...declared('DEMO-001'), retries: 1 } as TestCase
  reporter.onBegin(fullConfig(root), { allTests: () => [flaky] } as unknown as Suite)

  reporter.onTestEnd(flaky, outcome('failed', { retry: 0 }))
  reporter.onTestEnd(flaky, outcome('passed', { retry: 1 }))
  await reporter.onEnd({ status: 'passed', startTime: START, duration: 84_210 })

  const lines = out.split('\n')
  assert.match(lines[0]!, /^DEMO-001 合成用例一 {2}android-emu {2}20\.0 s {2}runs again$/)
  assert.match(out, /^DEMO-001 合成用例一 {2}android-emu {2}20\.0 s {2}retry 1$/m)
  const run = JSON.parse(readFileSync(join(runDir, 'run.json'), 'utf8')) as RunRecord
  const [entry] = run.cases
  assert.deepEqual(
    [entry?.result, entry?.retries, entry?.dir],
    ['passed', 1, join('DEMO-001', 'android-emu', 'retry-1')],
  )
  assert.equal(entry?.steps.length, 2)
  assert.equal(run.exitCode, 0)
  assert.match(
    readFileSync(join(runDir, 'trace.md'), 'utf8'),
    /\| 通过 \| 20\.0 s \| 重试 1 次后通过 \|/,
  )
})

test('a case quarantine.json has, as the run starts, is marked so: on the console, in run.json and in trace.md; its failure alone fails no run, and the summary counts it (stage 2)', async () => {
  const { root, runDir } = project()
  mixedRun(runDir)
  const reason = { reason: 'the detail page is redone', since: '2026-11-19' }
  writeFileSync(join(root, 'quarantine.json'), JSON.stringify({ 'DEMO-002': reason }))

  const { out, run, trace } = await report(root, runDir, [
    [declared('DEMO-001'), outcome('passed')],
    [declared('DEMO-002'), outcome('failed')],
  ])

  assert.deepEqual(
    run?.cases.map(({ id, quarantined }) => [id, quarantined]),
    [
      ['DEMO-001', null],
      ['DEMO-002', reason],
    ],
  )
  assert.equal(run?.exitCode, 0)
  assert.match(out, /^DEMO-002 合成用例二 {2}android-emu {2}20\.0 s {2}quarantined$/m)
  assert.match(out, /^2 cases, 1 passed, 1 failed \(1 quarantined\), /m)
  assert.match(
    trace ?? '',
    /\| DEMO-002 \| 合成用例二 \| android-emu \| 失败 \| 20\.0 s \| 隔离中 \|/,
  )
  assert.match(
    trace ?? '',
    /\*\*隔离中\*\*（2026-11-19 起）：the detail page is redone。这条失败不算进退出码/,
  )
})

test('outside turtle run, with no run directory, the console alone', async () => {
  const { root } = project()

  const { out, run, trace } = await report(root, undefined, [
    [declared('DEMO-003'), outcome('passed')],
  ])

  assert.deepEqual([run, trace], [undefined, undefined])
  assert.equal(
    out,
    ['DEMO-003 合成用例三  android-emu  20.0 s', '1 case, 1 passed, 0 failed, 84.2 s', ''].join(
      '\n',
    ),
  )
})

test('what a case writes to stdout and stderr goes on to the console, as Playwright shows it: turtle warns there of a snapshot of another App version', async () => {
  const { root, runDir } = project()
  let out = ''
  let err = ''
  const sink = (keep: (text: string) => void) =>
    new Writable({
      write(chunk, _encoding, callback) {
        keep(String(chunk))
        callback()
      },
    })
  const reporter = new TurtleReporter({
    runDir,
    out: sink((text) => (out += text)),
    err: sink((text) => (err += text)),
  })
  reporter.onBegin(fullConfig(root), { allTests: () => [] } as unknown as Suite)

  reporter.onStdOut('a line\n')
  reporter.onStdErr(Buffer.from('snapshot logged-in is of 2.10.0\n'))

  assert.deepEqual([out, err], ['a line\n', 'snapshot logged-in is of 2.10.0\n'])
})

test('trace.md: the run, every case in a table, and a section for each failure', async () => {
  const { root, runDir } = project({ 'DEMO-002': 'stale' })
  mixedRun(runDir)

  const { trace } = await report(root, runDir, [
    [declared('DEMO-001'), outcome('passed')],
    [declared('DEMO-002'), outcome('failed')],
  ])

  assert.match(trace ?? '', /^# turtle run\n/)
  assert.match(trace ?? '', /^\| DEMO-001 \| 合成用例一 \| android-emu \| 通过 \|/m)
  assert.match(trace ?? '', /^## DEMO-002 合成用例二$/m)
  assert.doesNotMatch(trace ?? '', /^## DEMO-001/m)
})

test('each failure is triaged on the evidence its step left in the run: one the environment caused is exit code 4 whatever its code, and trace.md says what it is', async () => {
  const { root, runDir } = project()
  caseJson(runDir, {
    id: 'DEMO-002',
    result: 'failed',
    steps: [step(1, '冷启动 App'), step(2, '点 "Alpha" 这一行', { ok: false })],
    failure: {
      step: 2,
      code: 'ASSERTION_FAILED',
      message: "expect(screen.getByTestId('title')).toBeVisible(): nothing matched after 5000 ms",
      tier0: { ...TIER0, kind: 'not-found', actual: null },
    },
  })
  // What tunnel answered as it could not reach the server
  const step2 = join(runDir, 'DEMO-002', 'android-emu', 'step-2')
  mkdirSync(step2, { recursive: true })
  const unreachable = {
    seq: 9,
    request: { method: 'GET', host: 'api.example.test', path: '/v2/feed', query: {}, headers: {} },
    response: {
      status: 502,
      headers: {},
      body: {
        detail: 'Could not reach https://api.example.test: connect ECONNREFUSED 127.0.0.1:9',
      },
      body_encoding: 'json',
    },
    matched_by: 'GET:api.example.test/*',
    mode: 'passthrough',
    unmatched: false,
  }
  writeFileSync(join(step2, 'net.jsonl'), `${JSON.stringify(unreachable)}\n`)

  const { run, trace } = await report(root, runDir, [[declared('DEMO-002'), outcome('failed')]])

  assert.equal(run?.cases[0]?.failure?.code, 'ASSERTION_FAILED')
  assert.equal(run?.cases[0]?.failure?.triage.category, 'environment')
  assert.equal(run?.exitCode, 4)
  assert.match(trace ?? '', /^- 分类：环境。tunnel 连不上上游 api\.example\.test：/m)
})

test("Mobilewright's test fixture finding no device the project names, or none in time, fails the case outside its steps: DEVICE_NOT_READY, exit code 4", async () => {
  for (const said of [
    'Error: no device matches criteria {"platform":"android","deviceNamePattern":"NoSuchDevice","deviceType":"emulator"}.\nAvailable: Pixel 8 API 35 (Pixel_8_API_35, online)',
    'Error: device allocation timed out after 30000ms (use.allocationTimeout)',
  ]) {
    const { root, runDir } = project()
    caseJson(runDir, {
      id: 'DEMO-003',
      result: 'failed',
      steps: [],
      failure: { step: null, code: null, message: said },
    })

    const { run } = await report(root, runDir, [
      [declared('DEMO-003'), outcome('failed', { errors: [{ message: said }] })],
    ])

    assert.deepEqual(
      [run?.cases[0]?.failure?.code, run?.cases[0]?.failure?.triage.code, run?.exitCode],
      ['DEVICE_NOT_READY', 'DEVICE_NOT_READY', 4],
      said,
    )
  }
})

test("an App that did not come to the foreground is left to triage: with a crash in its log it is APP_CRASHED, the App's, exit code 1, and without one DEVICE_NOT_READY, exit code 4", async () => {
  const launched = (logs: string) => {
    const { root, runDir } = project()
    caseJson(runDir, {
      id: 'DEMO-002',
      result: 'failed',
      steps: [step(1, '冷启动 App', { ok: false })],
      failure: {
        step: 1,
        code: null,
        message: 'launchApp: timed out waiting for "com.example.app" to be in foreground',
      },
    })
    const step1 = join(runDir, 'DEMO-002', 'android-emu', 'step-1')
    mkdirSync(step1, { recursive: true })
    writeFileSync(join(step1, 'logs.txt'), logs)
    return report(root, runDir, [[declared('DEMO-002'), outcome('failed')]])
  }

  const crashed = await launched(
    [
      '11-10 01:30:00.200  4242  4242 E AndroidRuntime: FATAL EXCEPTION: main',
      '11-10 01:30:00.200  4242  4242 E AndroidRuntime: Process: com.example.app, PID: 4242',
      '11-10 01:30:00.200  4242  4242 E AndroidRuntime: java.lang.RuntimeException: Unable to start activity',
      '',
    ].join('\n'),
  )
  const failure = crashed.run?.cases[0]?.failure
  assert.deepEqual(
    [failure?.code, failure?.triage.category, failure?.triage.code, crashed.run?.exitCode],
    [null, 'app', 'APP_CRASHED', 1],
  )

  const quiet = await launched('11-10 01:30:00.100  4242  4242 D Demo: started\n')
  const still = quiet.run?.cases[0]?.failure
  assert.deepEqual(
    [still?.code, still?.triage.category, still?.triage.code, quiet.run?.exitCode],
    [null, 'environment', 'DEVICE_NOT_READY', 4],
  )
})

/** A step of Playwright's, as it hands one to onStepBegin and onStepEnd: step() titles its own
 *  `n. …`, in the category of test.step */
const pwStep = (title: string, more: Partial<TestStep> = {}): TestStep =>
  ({ category: 'test.step', title, duration: 1_200.4, ...more }) as unknown as TestStep

/** The run's events.jsonl, each event without when it was written, which each has */
function eventsOf(runDir: string) {
  const events = readFileSync(join(runDir, 'events.jsonl'), 'utf8')
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line) as Logged)
  assert.ok(events.every(({ at }) => !Number.isNaN(Date.parse(at))))
  return events.map(({ at: _at, ...event }) => event)
}

test("events.jsonl has the run as it goes, for the monitor: the cases Playwright will run, each with its md's sentences; each case and each step of the md as it starts and ends, and no hook's or fixture's step; each case's end as run.json has it; an error outside the cases; and the run's end, written after run.json (run-monitor)", async () => {
  const { root, runDir } = project()
  mixedRun(runDir)
  const quiet = new Writable({ write: (_chunk, _encoding, callback) => callback() })
  const reporter = new TurtleReporter({ runDir, out: quiet, err: quiet })
  const [one, two, three] = [declared('DEMO-001'), declared('DEMO-002'), declared('DEMO-003')]

  reporter.onBegin(fullConfig(root), { allTests: () => [one, two, three] } as unknown as Suite)
  const first = outcome('passed', { retry: 0, parallelIndex: 0 })
  reporter.onTestBegin(one, first)
  reporter.onStepBegin(one, first, pwStep('Before Hooks', { category: 'hook' }))
  reporter.onStepBegin(one, first, pwStep('1. 点底部导航的 "Home"'))
  reporter.onStepEnd(one, first, pwStep('1. 点底部导航的 "Home"'))
  reporter.onStepEnd(one, first, pwStep('1. a fixture, not a step', { category: 'fixture' }))
  reporter.onTestEnd(one, outcome('passed', { duration: 23_810.4, annotations: DEVICE }))
  const second = outcome('failed', { retry: 0, parallelIndex: 1 })
  reporter.onTestBegin(two, second)
  reporter.onStepBegin(two, second, pwStep('2. 点 "Alpha" 这一行'))
  reporter.onStepEnd(
    two,
    second,
    pwStep('2. 点 "Alpha" 这一行', { duration: 5_004, error: { message: 'got "Beta"' } }),
  )
  reporter.onTestEnd(two, outcome('failed', { duration: 18_300, annotations: DEVICE }))
  reporter.onError({ message: 'Error: the teardown failed' })
  // run.json is there by the time the last event is: the monitor reads it for a run that is over
  assert.ok(!existsSync(join(runDir, 'run.json')))
  await reporter.onEnd({ status: 'failed', startTime: START, duration: 84_210 })

  const run = JSON.parse(readFileSync(join(runDir, 'run.json'), 'utf8')) as RunRecord
  const failure = run.cases[1]!.failure!
  const of = (id: string) => ({ id, project: 'android-emu' })
  assert.deepEqual(eventsOf(runDir), [
    {
      type: 'begin',
      workers: 1,
      cases: [
        {
          ...of('DEMO-001'),
          title: '合成用例一',
          steps: ['点底部导航的 "Home"', '点 "Alpha" 这一行'],
        },
        {
          ...of('DEMO-002'),
          title: '合成用例二',
          steps: ['冷启动 App', '点 "Alpha" 这一行', '点左上角的返回按钮'],
        },
        { ...of('DEMO-003'), title: '合成用例三', steps: ['冷启动 App'] },
      ],
    },
    { type: 'case-begin', ...of('DEMO-001'), retry: 0, worker: 0 },
    { type: 'step-begin', ...of('DEMO-001'), n: 1 },
    { type: 'step-end', ...of('DEMO-001'), n: 1, ok: true, durationMs: 1_200 },
    {
      type: 'case-end',
      ...of('DEMO-001'),
      result: 'passed',
      timedOut: false,
      durationMs: 23_810,
      retry: 0,
      again: false,
      device: 'Pixel_8_API_35',
      dir: join('DEMO-001', 'android-emu'),
      steps: [
        { n: 1, ok: true, durationMs: 1_000 },
        { n: 2, ok: true, durationMs: 2_000 },
      ],
      failure: null,
      quarantined: false,
    },
    { type: 'case-begin', ...of('DEMO-002'), retry: 0, worker: 1 },
    { type: 'step-begin', ...of('DEMO-002'), n: 2 },
    { type: 'step-end', ...of('DEMO-002'), n: 2, ok: false, durationMs: 5_004 },
    {
      type: 'case-end',
      ...of('DEMO-002'),
      result: 'failed',
      timedOut: false,
      durationMs: 18_300,
      retry: 0,
      again: false,
      device: 'Pixel_8_API_35',
      dir: join('DEMO-002', 'android-emu'),
      steps: [
        { n: 1, ok: true, durationMs: 1_000 },
        { n: 2, ok: false, durationMs: 2_000 },
      ],
      failure: {
        step: 2,
        code: 'ASSERTION_FAILED',
        category: failure.triage.category,
        message: failure.message,
      },
      quarantined: false,
    },
    { type: 'error', code: null, message: 'Error: the teardown failed' },
    { type: 'end', totals: run.totals, exitCode: run.exitCode, durationMs: 84_210 },
  ])
  assert.deepEqual(run.totals, { cases: 3, passed: 1, 'passed-by-ai': 0, failed: 1, skipped: 1 })
})

test('a flaky case that failed and runs again says so as it ends, and its retry starts as a case of its own try; outside turtle run, with no run directory, no event is kept (run-monitor)', async () => {
  const { root, runDir } = project()
  const quiet = new Writable({ write: (_chunk, _encoding, callback) => callback() })
  const reporter = new TurtleReporter({ runDir, out: quiet, err: quiet })
  const flaky = { ...declared('DEMO-003'), retries: 1 } as unknown as TestCase

  reporter.onBegin(fullConfig(root), { allTests: () => [flaky] } as unknown as Suite)
  reporter.onTestBegin(flaky, outcome('failed', { retry: 0, parallelIndex: 0 }))
  reporter.onTestEnd(flaky, outcome('failed', { retry: 0, errors: [{ message: 'Error: once' }] }))
  reporter.onTestBegin(flaky, outcome('passed', { retry: 1, parallelIndex: 0 }))
  reporter.onTestEnd(flaky, outcome('passed', { retry: 1 }))

  const ends = eventsOf(runDir).flatMap((event) =>
    event.type === 'case-begin'
      ? [[event.type, event.retry]]
      : event.type === 'case-end'
        ? [[event.type, event.retry, event.result, event.again, event.dir]]
        : [],
  )
  assert.deepEqual(ends, [
    ['case-begin', 0],
    ['case-end', 0, 'failed', true, join('DEMO-003', 'android-emu')],
    ['case-begin', 1],
    ['case-end', 1, 'passed', false, join('DEMO-003', 'android-emu', 'retry-1')],
  ])

  const outside = project()
  const alone = new TurtleReporter({ runDir: undefined, out: quiet, err: quiet })
  alone.onBegin(fullConfig(outside.root), { allTests: () => [flaky] } as unknown as Suite)
  alone.onTestBegin(flaky, outcome('passed', { retry: 0, parallelIndex: 0 }))
  alone.onStepBegin(flaky, outcome('passed'), pwStep('1. 冷启动 App'))
  alone.onStepEnd(flaky, outcome('passed'), pwStep('1. 冷启动 App'))
  alone.onTestEnd(flaky, outcome('passed'))
  await alone.onEnd({ status: 'passed', startTime: START, duration: 1_000 })
  assert.ok(!existsSync(join(outside.runDir, 'events.jsonl')))
})
