// path.md of a case in English (report-english), written from what its evidence keeps, all of it
// synthetic, with each thing a step can have. What it is made from, and its Chinese, are in
// tests/evidence.test.ts.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { parseCase } from '../../src/case/load.ts'
import type { ActNote, CaseRecord, StepPath } from '../../src/evidence.ts'
import { type PathInfo, pathMd } from '../../src/report/path.ts'

const MD = parseCase(`---
id: DEMO-001
title: Open a row
---
## Steps
1. Tap "Home" in the bottom bar
   Expect: the title is "Home"
2. Turn the switch off
3. Tap the "Alpha" row
   Expect: the title is "Alpha"
4. Tap Back
`)

const INFO: PathInfo = {
  md: 'cases/DEMO-001.md',
  ts: 'tests/DEMO-001.test.ts',
  sync: 'synced',
  app: { versionName: '2.12.0', versionCode: 1140 },
  turtle: { version: '0.1.0', sha: '0123456789abcdef0123', dirty: true },
}

const act = (goal: string, cache: ActNote['cache'], more: Partial<ActNote> = {}): ActNote => ({
  goal,
  cache,
  actions: ["await screen.getByTestId('switch').tap()"],
  ...more,
})

const STEPS: StepPath[] = [
  {
    n: 1,
    entries: [
      { at: 0, code: "screen.getByTestId('tab_home').tap()", ms: 300 },
      { at: 300, interrupt: 'rate-us' },
      {
        at: 400,
        code: "expect(screen.getByTestId('title')).toHaveText('Home')",
        ms: 120,
        read: { actual: '"Home"', node: '#n1 text "Home" id=title (0,0,100,40)' },
      },
      {
        at: 520,
        code: "expect(net.request('GET:/v1/feed')).toHaveStatus(200)",
        ms: 10,
        read: { actual: '200', seq: 7 },
      },
      {
        at: 530,
        code: "expect.ai('the list is in order')",
        ms: 14_000,
        ai: {
          question: 'the list is in order',
          verdict: 'holds',
          confidence: 0.9,
          reason: 'The rows go from A to Z.',
          evidence: ['shot:after', '#n1'],
          dir: 'step-1/ai-1',
        },
      },
    ],
  },
  {
    n: 2,
    entries: [
      {
        at: 0,
        code: "agent.act('turn the switch off')",
        ms: 41_000,
        act: act('turn the switch off', 'live', {
          status: 'done',
          summary: 'Turned it off.',
          dir: 'step-2/act-1',
        }),
      },
      { at: 1, code: "agent.act('go back')", ms: 400, act: act('go back', 'hit') },
      {
        at: 2,
        code: "agent.act('open it')",
        ms: 9_000,
        act: act('open it', 'stale', { actions: [], status: 'blocked' }),
      },
    ],
  },
  {
    n: 3,
    entries: [
      { at: 0, code: "screen.getByText('Alpha').tap()", ms: 300, error: new Error('no match') },
    ],
  },
]

const RECORD: CaseRecord = {
  id: 'DEMO-001',
  title: 'Open a row',
  tags: [],
  status: null,
  lock: { ctx: 'aaaaaa', s1: 'bbbbbb' },
  project: 'android-emu',
  result: 'failed',
  durationMs: 6_400,
  steps: [
    { n: 1, title: MD.steps[0]!.action, durationMs: 1_000, ok: true, interrupts: ['rate-us'] },
    { n: 2, title: MD.steps[1]!.action, durationMs: 50_400, ok: true, interrupts: [] },
    { n: 3, title: MD.steps[2]!.action, durationMs: 5_400, ok: false, interrupts: [] },
  ],
  failure: { step: 3, code: null, message: 'no match' },
}

test("path.md of an English md is in English: its head, each step's result, actions, assertions, verdicts, acts, dialogs, failure and screenshot, and a step that did not run", () => {
  const dir = mkdtempSync(join(tmpdir(), 'turtle-path-'))
  mkdirSync(join(dir, 'step-1'))
  writeFileSync(join(dir, 'step-1', 'screenshot.png'), 'png')

  assert.equal(
    pathMd({ record: RECORD, md: MD, info: INFO, steps: STEPS, dir }),
    [
      '# DEMO-001 Open a row',
      '',
      '- Result: Failed, took 6.4 s',
      '- sync: synced; lock ctx=aaaaaa s1=bbbbbb',
      '- md: `cases/DEMO-001.md`; ts: `tests/DEMO-001.test.ts`',
      '- App: 2.12.0 (1140)',
      '- turtle: 0.1.0, `0123456789ab`, uncommitted changes',
      '',
      '## 1. Tap "Home" in the bottom bar: Passed, 1.0 s',
      '',
      '- Expect: the title is "Home"',
      '- Actions:',
      "  - `await screen.getByTestId('tab_home').tap()`",
      '- Assertions:',
      '',
      '  | Assertion | Result | Actual | Matched node |',
      '  | --- | --- | --- | --- |',
      `  | \`expect(screen.getByTestId('title')).toHaveText('Home')\` | Passed | \`"Home"\` | \`#n1 text "Home" id=title (0,0,100,40)\` |`,
      "  | `expect(net.request('GET:/v1/feed')).toHaveStatus(200)` | Passed | `200` | request seq 7 |",
      "  | `expect.ai('the list is in order')` | Passed | holds | AI verdict, see below |",
      '',
      '- AI verdicts:',
      '  - `the list is in order`: holds (0.9), cites shot:after, #n1, [step-1/ai-1](step-1/ai-1/verdict.json): The rows go from A to Z.',
      '- Dialogs handled: rate-us',
      '- Screenshot: [step-1/screenshot.png](step-1/screenshot.png)',
      '',
      '## 2. Turn the switch off: Passed, 50.4 s',
      '',
      '- Expect: none',
      '- Actions:',
      "  - `await agent.act('turn the switch off')`",
      "  - `await agent.act('go back')`",
      "  - `await agent.act('open it')`",
      '- Assertions: none',
      '- agent.act:',
      "  - `turn the switch off`: live, done; actions `await screen.getByTestId('switch').tap()`; [step-2/act-1](step-2/act-1/transcript.jsonl): Turned it off.",
      "  - `go back`: replayed from the cache; actions `await screen.getByTestId('switch').tap()`",
      '  - `open it`: live after a stale cache, blocked; actions none',
      '- Screenshot: none',
      '',
      '## 3. Tap the "Alpha" row: Failed, 5.4 s',
      '',
      '- Expect: the title is "Alpha"',
      '- Actions:',
      "  - `await screen.getByText('Alpha').tap()`: failed",
      '- Assertions: none',
      '- Failure (no code): no match',
      '- Screenshot: none',
      '',
      '## 4. Tap Back: not reached',
      '',
      '- Expect: none',
      '',
    ].join('\n'),
  )
})

test("path.md's failure with a code in English has the code in parentheses, as one with no code has 'no code'", () => {
  const failure: CaseRecord['failure'] = {
    step: 3,
    code: 'ASSERTION_FAILED',
    message: 'expected "Alpha"',
  }
  const lines = pathMd({
    record: { ...RECORD, failure },
    md: MD,
    info: INFO,
    steps: STEPS,
    dir: 'none',
  }).split('\n')

  assert.ok(lines.includes('- Failure (ASSERTION_FAILED): expected "Alpha"'), lines.join('\n'))
})

test("path.md's head in English where turtle run left nothing to say: no sync state, no ts, no App version, no turtle, or one outside git", () => {
  const head = (info: Partial<PathInfo>) =>
    pathMd({
      record: { ...RECORD, steps: [], lock: { ctx: 'aaaaaa' } },
      md: MD,
      info: { ...INFO, ...info },
      steps: [],
      dir: 'none',
    }).split('\n')

  assert.deepEqual(head({ sync: null, ts: null, app: null, turtle: null }).slice(3, 7), [
    '- sync: outside turtle run; lock ctx=aaaaaa',
    '- md: `cases/DEMO-001.md`; ts: none',
    '- App: unknown',
    '- turtle: unknown',
  ])
  const turtle = { version: '0.1.0', sha: null, dirty: false }
  assert.equal(head({ turtle })[6], '- turtle: 0.1.0, not in git')
})
