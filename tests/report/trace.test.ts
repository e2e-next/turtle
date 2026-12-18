// trace.md from a run as run.json has it, and the evidence its steps left, all of it synthetic: the
// head that pastes into a PR, and a section for each failure in A§6.9's order.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { CaseEntry, RunRecord } from '../../src/report/reporter.ts'
import { screenDiff, traceMd as written } from '../../src/report/trace.ts'
import { chineseIn, textsIn } from '../support/english.ts'

/** trace.md of a run, and of the same run with every case in English, which has no Chinese but what
 *  the cases, their errors and their trees do (report-english) */
function traceMd(run: RunRecord, root: string): string {
  const cases = run.cases.map((entry) => ({ ...entry, language: 'en' as const }))
  const en = written({ ...run, cases }, root)
  assert.deepEqual(chineseIn(en, textsIn([run.cases, run.errors])), [], en)
  return written(run, root)
}

/** The directory of turtle.config.ts, and a run's directory in it */
function project(): { root: string; runDir: string } {
  const root = mkdtempSync(join(tmpdir(), 'turtle-trace-'))
  const runDir = join(root, 'runs', '2026-11-10T08-00-00')
  mkdirSync(runDir, { recursive: true })
  return { root, runDir }
}

/** The files a step left, by name */
function stepFiles(runDir: string, dir: string, files: Record<string, string>): void {
  mkdirSync(join(runDir, dir), { recursive: true })
  for (const [name, content] of Object.entries(files))
    writeFileSync(join(runDir, dir, name), content)
}

const passed = (id: string, title: string): CaseEntry => ({
  id,
  title,
  project: 'android-emu',
  device: 'Pixel_8_API_35',
  file: `tests/${id}.test.ts`,
  result: 'passed',
  status: 'passed',
  durationMs: 23_810,
  steps: [{ n: 1, title: '冷启动 App', durationMs: 15_210, ok: true, interrupts: [] }],
  interrupts: 0,
  sync: 'synced',
  tsBehindMd: false,
  retries: 0,
  quarantined: null,
  failure: null,
  dir: `${id}/android-emu`,
})

/** DEMO-002 failed a matcher in step 2, after a dialog was handled in step 1 */
const FAILED: CaseEntry = {
  ...passed('DEMO-002', '合成用例二'),
  result: 'failed',
  status: 'failed',
  durationMs: 18_300,
  steps: [
    { n: 1, title: '冷启动 App', durationMs: 15_210, ok: true, interrupts: ['rate-us'] },
    { n: 2, title: '点 "Alpha" 这一行', durationMs: 5_430, ok: false, interrupts: [] },
  ],
  interrupts: 1,
  failure: {
    step: 2,
    action: '点 "Alpha" 这一行',
    expect: '详情页标题是 "Alpha"',
    code: 'ASSERTION_FAILED',
    message: "expect(screen.getByTestId('title')).toHaveText('Alpha'): got \"Beta\" after 5000 ms",
    tier0: {
      kind: 'mismatch',
      matcher: 'toHaveText',
      expected: 'Alpha',
      actual: 'Beta',
      locator: "getByTestId('title')",
      elapsed: 5_004,
    },
    triage: { category: 'undecided', reason: '屏幕上是 "Beta"，md 期望别的', patch: null },
  },
}

/** What triage makes of a failure the rules cannot place */
const UNDECIDED = { category: 'undecided' as const, reason: '规则判断不了', patch: null }

function record(runDir: string, cases: CaseEntry[], more: Partial<RunRecord> = {}): RunRecord {
  const totals = { cases: cases.length, passed: 0, 'passed-by-ai': 0, failed: 0, skipped: 0 }
  for (const { result } of cases) totals[result] += 1
  return {
    startedAt: '2026-11-10T08:00:00.000Z',
    durationMs: 84_210,
    runDir,
    config: { projects: ['android-emu'], workers: 1, timeouts: { case: 300_000 }, gate: 'strict' },
    devices: {},
    turtle: null,
    apps: {},
    selection: null,
    tunnel: null,
    cases,
    totals,
    errors: [],
    exitCode: totals.failed > 0 ? 1 : 0,
    ai: { calls: [], verdicts: 0, act: { live: 0, hit: 0, stale: 0 }, ms: 0 },
    ...more,
  }
}

const TREE_BEFORE = [
  '#n1 group (0,0,1080,2400)',
  '  #n2 text "Home" id=title (0,100,1080,80)',
  '  #n3 text "Alpha" (0,300,1080,80)',
  '  #n4 text "Beta" (0,400,1080,80)',
].join('\n')

const TREE_AFTER = [
  '#n1 group (0,0,1080,2400)',
  '  #n2 button "Back" id=back (0,100,120,80)',
  '  #n3 text "Beta" id=title (0,100,1080,80)',
  '  #n4 text "Alpha" (0,300,1080,80)',
  '  #n5 text "Beta" (0,400,1080,80)',
].join('\n')

test('the head pastes into a PR: when the run started and how long it took, where its evidence is, how many cases of each result, and every case in a table, linked to its path.md where --evidence all left one', () => {
  const { root, runDir } = project()
  mkdirSync(join(runDir, 'DEMO-001', 'android-emu'), { recursive: true })
  writeFileSync(join(runDir, 'DEMO-001', 'android-emu', 'path.md'), '# DEMO-001\n')
  const skipped: CaseEntry = {
    ...passed('DEMO-003', 'a | b'),
    result: 'skipped',
    status: 'skipped',
    durationMs: 0,
    steps: [],
  }
  const behind: CaseEntry = { ...passed('DEMO-004', '合成用例四'), sync: 'stale', tsBehindMd: true }
  const timedOut: CaseEntry = { ...FAILED, id: 'DEMO-005', status: 'timedOut' }

  const trace = traceMd(
    record(runDir, [passed('DEMO-001', '合成用例一'), FAILED, skipped, behind, timedOut]),
    root,
  )

  assert.equal(
    trace.slice(0, trace.indexOf('\n## ')),
    [
      '# turtle run',
      '',
      '- 时间：2026-11-10T08:00:00.000Z 开始，用时 84.2 s',
      `- 目录：\`${join('runs', '2026-11-10T08-00-00')}\``,
      '- 结果：5 条用例，通过 2，失败 2，没跑 1',
      '',
      '| 用例 | 标题 | project | 结果 | 耗时 | 标记 | 执行路径 |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      '| DEMO-001 | 合成用例一 | android-emu | 通过 | 23.8 s |  | [path.md](DEMO-001/android-emu/path.md) |',
      '| DEMO-002 | 合成用例二 | android-emu | 失败 | 18.3 s |  |  |',
      '| DEMO-003 | a \\| b | android-emu | 没跑 | 0.0 s |  |  |',
      '| DEMO-004 | 合成用例四 | android-emu | 通过 | 23.8 s | ts 落后于 md |  |',
      '| DEMO-005 | 合成用例二 | android-emu | 失败（超时） | 18.3 s |  |  |',
      '',
    ].join('\n'),
  )
})

test("the head names each project's device by its name and system, then mobilecli's id: a simulator's udid says nothing to a person; one with no name by its model (ios-ai-triage)", () => {
  const root = mkdtempSync(join(tmpdir(), 'turtle-trace-'))
  const udid = '1A2B3C4D-0000-4000-8000-000000000001'
  const trace = traceMd(
    record(join(root, 'runs', 'r'), [passed('DEMO-001', '合成用例一')], {
      devices: {
        'android-emu': {
          platform: 'android',
          osVersion: '15',
          model: 'Pixel 8',
          id: 'Pixel_8_API_35',
        },
        'ios-sim': { platform: 'ios', osVersion: '18.3', id: udid, name: 'iPhone 16' },
      },
    }),
    root,
  )
  assert.match(
    trace,
    new RegExp(
      `\\n- 设备：android-emu Pixel 8，Android 15（Pixel_8_API_35）；ios-sim iPhone 16，iOS 18\\.3（${udid}）\\n`,
    ),
  )
})

test('a run that passed is the head alone', () => {
  const { root, runDir } = project()

  const trace = traceMd(record(runDir, [passed('DEMO-001', '合成用例一')]), root)

  assert.doesNotMatch(trace, /^## /m)
  assert.match(trace, /^- 结果：1 条用例，通过 1，失败 0$/m)
})

test("a failure's section, in A§6.9's order: the case, the step and its md sentence, what the md expects, the category, what happened, the screen, the evidence, the verdicts, a patch, the command that runs it again", () => {
  const { root, runDir } = project()
  stepFiles(runDir, 'DEMO-002/android-emu/step-2', {
    'action.log': '2. 点 "Alpha" 这一行\n',
    'tree.before.txt': `${TREE_BEFORE}\n`,
    'tree.after.txt': `${TREE_AFTER}\n`,
    'screenshot.png': 'png',
    'net.jsonl': '{}\n',
  })

  const trace = traceMd(record(runDir, [FAILED]), root)

  assert.equal(
    trace.slice(trace.indexOf('## DEMO-002')),
    [
      '## DEMO-002 合成用例二',
      '',
      'project：android-emu，ts：`tests/DEMO-002.test.ts`',
      '',
      '- 步骤：2. 点 "Alpha" 这一行',
      '- md 期望：详情页标题是 "Alpha"',
      '- 分类：待定。屏幕上是 "Beta"，md 期望别的',
      '',
      '### 发生了什么',
      '',
      '1. ✓ 冷启动 App（15.2 s，处理了弹窗 rate-us）',
      '2. ✗ 点 "Alpha" 这一行（5.4 s）',
      '',
      '- 码：`ASSERTION_FAILED`',
      '- 类型：`mismatch`',
      '- 匹配器：`toHaveText`',
      "- 定位器：`getByTestId('title')`",
      '- 期望：`"Alpha"`',
      '- 实际：`"Beta"`',
      '- 用时：5.0 s',
      '',
      '### 屏幕差异',
      '',
      '这一步开始时（`tree.before.txt`）和最后一次读到（`tree.after.txt`）的屏幕，只在一边出现的行，不计 `#n` 编号：',
      '',
      '```diff',
      '-   #n2 text "Home" id=title (0,100,1080,80)',
      '+   #n2 button "Back" id=back (0,100,120,80)',
      '+   #n3 text "Beta" id=title (0,100,1080,80)',
      '```',
      '',
      '### 证据',
      '',
      '- [action.log](DEMO-002/android-emu/step-2/action.log)',
      '- [net.jsonl](DEMO-002/android-emu/step-2/net.jsonl)',
      '- ![screenshot.png](DEMO-002/android-emu/step-2/screenshot.png)',
      '- [tree.after.txt](DEMO-002/android-emu/step-2/tree.after.txt)',
      '- [tree.before.txt](DEMO-002/android-emu/step-2/tree.before.txt)',
      '',
      '### 裁决链',
      '',
      '无',
      '',
      '### 建议补丁',
      '',
      '无',
      '',
      '### 复现',
      '',
      '```sh',
      'turtle run --case DEMO-002 --to-step 2 --stop-at-failure',
      '```',
      '',
    ].join('\n'),
  )
})

test('a failure that is no matcher says what happened with its code and message', () => {
  const { root, runDir } = project()
  const failure = {
    step: 1,
    action: '冷启动 App',
    expect: null,
    code: 'DEVICE_NOT_READY' as const,
    message: 'RPC call "device.dump" timed out after 30000ms',
    triage: UNDECIDED,
  }

  const trace = traceMd(record(runDir, [{ ...FAILED, failure }]), root)

  assert.match(trace, /^- md 期望：无$/m)
  assert.ok(
    trace.includes(
      [
        '- 码：`DEVICE_NOT_READY`',
        '',
        '```text',
        'RPC call "device.dump" timed out after 30000ms',
        '```',
      ].join('\n'),
    ),
    trace,
  )
})

test('a failure outside every step has no step, no screen and no evidence, and runs again without --to-step', () => {
  const { root, runDir } = project()
  const failure = {
    step: null,
    action: null,
    expect: null,
    code: null,
    message: 'Error: the registry did not load',
    triage: UNDECIDED,
  }

  const trace = traceMd(record(runDir, [{ ...FAILED, steps: [], failure }]), root)

  for (const line of [
    '- 步骤：不在任何一步里',
    '- 码：无',
    '一步也没有跑完',
    '没有这一步的树',
    'turtle run --case DEMO-002 --stop-at-failure',
  ]) {
    assert.match(trace, new RegExp(`^${line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'), line)
  }
  assert.match(trace, /### 证据\n\n无\n/)
})

test('a step its timeout cut short is in the list of steps, unfinished', () => {
  const { root, runDir } = project()
  const failure = {
    step: 2,
    action: '点 "Alpha" 这一行',
    expect: null,
    code: null,
    message: 'Test timeout of 5000ms exceeded.',
    triage: UNDECIDED,
  }
  const steps = FAILED.steps.slice(0, 1)

  const trace = traceMd(record(runDir, [{ ...FAILED, status: 'timedOut', steps, failure }]), root)

  assert.match(
    trace,
    /^1\. ✓ 冷启动 App（15\.2 s，处理了弹窗 rate-us）\n2\. ✗ 点 "Alpha" 这一行（没有跑完）$/m,
  )
})

test('a ts behind its md says so in its section as well as in the table (AC 11)', () => {
  const { root, runDir } = project()

  const trace = traceMd(record(runDir, [{ ...FAILED, sync: 'stale', tsBehindMd: true }]), root)

  assert.match(trace, /^\| DEMO-002 \|.*\| ts 落后于 md \| .*\|$/m)
  assert.match(
    trace,
    /^project：android-emu，ts：`tests\/DEMO-002\.test\.ts`\n\n\*\*ts 落后于 md\*\*：.*`turtle sync --check`/m,
  )
})

test('errors outside the cases have a section of their own, with their code and hint', () => {
  const { root, runDir } = project()
  const errors = [
    {
      code: 'TUNNEL_UNREACHABLE' as const,
      message: 'no tunnel answers at http://127.0.0.1:9',
      hint: 'start it (npx tunnel serve --background)',
    },
  ]

  const run = record(runDir, [passed('DEMO-001', '合成用例一')], { errors, exitCode: 4 })
  const trace = traceMd(run, root)

  assert.ok(
    trace.includes(
      [
        '## 用例之外的错误',
        '',
        '- 码：`TUNNEL_UNREACHABLE`',
        '- 提示：start it (npx tunnel serve --background)',
        '',
        '```text',
        'no tunnel answers at http://127.0.0.1:9',
        '```',
      ].join('\n'),
    ),
    trace,
  )
})

test('the screen diff: the lines only one tree has, by what they say of their node and not by its number, each line once for each time it is there', () => {
  assert.deepEqual(screenDiff(TREE_BEFORE, TREE_AFTER), {
    removed: ['  #n2 text "Home" id=title (0,100,1080,80)'],
    added: [
      '  #n2 button "Back" id=back (0,100,120,80)',
      '  #n3 text "Beta" id=title (0,100,1080,80)',
    ],
  })
  // A line twice on one side and once on the other is there once more
  assert.deepEqual(screenDiff('#n1 text "A"\n#n2 text "A"', '#n7 text "A"'), {
    removed: ['#n2 text "A"'],
    added: [],
  })
  assert.deepEqual(screenDiff(TREE_BEFORE, TREE_BEFORE), { removed: [], added: [] })
})

test('the screen diff shows 20 lines a side at most, and says how many more there are', () => {
  const { root, runDir } = project()
  const tree = (text: string) =>
    Array.from({ length: 30 }, (_, i) => `#n${i + 1} text "${text} ${i}" (0,0,1,1)`).join('\n')
  stepFiles(runDir, 'DEMO-002/android-emu/step-2', {
    'tree.before.txt': tree('old'),
    'tree.after.txt': tree('new'),
  })

  const trace = traceMd(record(runDir, [FAILED]), root)
  const diff = trace.slice(
    trace.indexOf('```diff\n') + 8,
    trace.indexOf('\n```', trace.indexOf('```diff')),
  )

  assert.deepEqual(
    [
      diff.split('\n').filter((line) => line.startsWith('-')).length,
      diff.split('\n').filter((line) => line.startsWith('+')).length,
    ],
    [20, 20],
  )
  assert.match(trace, /^另有 20 行只在一边，见 tree\.before\.txt 和 tree\.after\.txt$/m)
})

test('trees that are the same say so', () => {
  const { root, runDir } = project()
  stepFiles(runDir, 'DEMO-002/android-emu/step-2', {
    'tree.before.txt': TREE_BEFORE,
    'tree.after.txt': TREE_BEFORE,
  })

  assert.match(traceMd(record(runDir, [FAILED]), root), /### 屏幕差异\n\n前后两棵树一样\n/)
})

test("a failure's category by its name in A§6.9, then why; its patch as code to copy", () => {
  const { root, runDir } = project()
  const names = {
    environment: '环境',
    app: 'App',
    test: '测试',
    undecided: '待定',
  } as const
  for (const [category, name] of Object.entries(names)) {
    const failure = { ...FAILED.failure!, triage: { category, reason: '因为。', patch: null } }
    const trace = traceMd(record(runDir, [{ ...FAILED, failure } as CaseEntry]), root)
    assert.match(trace, new RegExp(`^- 分类：${name}。因为。$`, 'm'), category)
  }

  const patch = "// 原来：screen.getByText('delta')\nscreen.getByText('Delta', { exact: true })"
  const failure = { ...FAILED.failure!, triage: { category: 'test' as const, reason: 'r', patch } }
  const trace = traceMd(record(runDir, [{ ...FAILED, failure }]), root)
  assert.ok(trace.includes(`### 建议补丁\n\n\`\`\`ts\n${patch}\n\`\`\`\n\n### 复现`), trace)
})

/** A case in English, for what turtle writes of it */
const english = (entry: CaseEntry, title: string): CaseEntry => ({
  ...entry,
  title,
  language: 'en',
  steps: entry.steps.map((step, i) => ({
    ...step,
    title: ['Cold-start the App', 'Tap the "Alpha" row'][i]!,
  })),
  failure: entry.failure && {
    ...entry.failure,
    action: 'Tap the "Alpha" row',
    expect: 'the title is "Alpha"',
    triage: { category: 'undecided', reason: 'The author decides', patch: null },
  },
})

test('the head of a run whose cases are in English is in English (report-english)', () => {
  const { root, runDir } = project()
  const open = english(passed('DEMO-001', ''), 'Open the App')
  const row = english(FAILED, 'Open a row')
  const trace = written(
    record(
      runDir,
      [
        open,
        row,
        { ...open, id: 'DEMO-003', result: 'skipped', status: 'skipped', durationMs: 0 },
        { ...open, id: 'DEMO-004', result: 'passed-by-ai', tsBehindMd: true, retries: 1 },
        {
          ...row,
          id: 'DEMO-005',
          status: 'timedOut',
          retries: 2,
          quarantined: { reason: 'the list is redone', since: '2026-11-19' },
        },
      ],
      {
        devices: {
          'android-emu': {
            platform: 'android',
            osVersion: '15',
            model: 'Pixel 8',
            id: 'Pixel_8_API_35',
          },
          'ios-sim': { platform: 'ios', osVersion: '18.3', id: '1A2B', name: 'iPhone 16' },
        },
      },
    ),
    root,
  )

  assert.equal(
    trace.slice(0, trace.indexOf('\n## ')),
    [
      '# turtle run',
      '',
      '- Started: 2026-11-10T08:00:00.000Z, took 84.2 s',
      `- Directory: \`${join('runs', '2026-11-10T08-00-00')}\``,
      '- Result: 5 cases, 1 passed, 2 failed, 1 skipped, 1 passed by AI',
      '- Devices: android-emu Pixel 8, Android 15 (Pixel_8_API_35); ios-sim iPhone 16, iOS 18.3 (1A2B)',
      '',
      '| Case | Title | Project | Result | Duration | Notes | Execution path |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      '| DEMO-001 | Open the App | android-emu | Passed | 23.8 s |  |  |',
      '| DEMO-002 | Open a row | android-emu | Failed | 18.3 s |  |  |',
      '| DEMO-003 | Open the App | android-emu | Skipped | 0.0 s |  |  |',
      '| DEMO-004 | Open the App | android-emu | Passed by AI | 23.8 s | ts behind its md, passed after 1 retry |  |',
      '| DEMO-005 | Open a row | android-emu | Failed (timed out) | 18.3 s | still failing after 2 retries, quarantined |  |',
      '',
    ].join('\n'),
  )
  assert.match(
    trace,
    /^\*\*Quarantined\*\* since 2026-11-19, so this failure does not count in the exit code: the list is redone$/m,
  )
})

test("a failure's section of a case in English is in English (report-english)", () => {
  const { root, runDir } = project()
  stepFiles(runDir, 'DEMO-002/android-emu/step-2', {
    'tree.before.txt': `${TREE_BEFORE}\n`,
    'tree.after.txt': `${TREE_AFTER}\n`,
  })

  const trace = written(record(runDir, [english(FAILED, 'Open a row')]), root)

  assert.equal(
    trace.slice(trace.indexOf('## DEMO-002')),
    [
      '## DEMO-002 Open a row',
      '',
      'Project: android-emu, ts: `tests/DEMO-002.test.ts`',
      '',
      '- Step: 2. Tap the "Alpha" row',
      '- md expectation: the title is "Alpha"',
      '- Classification: Undecided. The author decides',
      '',
      '### What happened',
      '',
      '1. ✓ Cold-start the App (15.2 s, handled the dialog rate-us)',
      '2. ✗ Tap the "Alpha" row (5.4 s)',
      '',
      '- Code: `ASSERTION_FAILED`',
      '- Kind: `mismatch`',
      '- Matcher: `toHaveText`',
      "- Locator: `getByTestId('title')`",
      '- Expected: `"Alpha"`',
      '- Actual: `"Beta"`',
      '- Took: 5.0 s',
      '',
      '### Screen difference',
      '',
      'Lines on one side only: `-` from the screen as the step started (`tree.before.txt`), `+` from the last one read (`tree.after.txt`). The `#n` numbers are not compared:',
      '',
      '```diff',
      '-   #n2 text "Home" id=title (0,100,1080,80)',
      '+   #n2 button "Back" id=back (0,100,120,80)',
      '+   #n3 text "Beta" id=title (0,100,1080,80)',
      '```',
      '',
      '### Evidence',
      '',
      '- [tree.after.txt](DEMO-002/android-emu/step-2/tree.after.txt)',
      '- [tree.before.txt](DEMO-002/android-emu/step-2/tree.before.txt)',
      '',
      '### Verdicts',
      '',
      'None',
      '',
      '### Suggested patch',
      '',
      'None',
      '',
      '### Reproduce',
      '',
      '```sh',
      'turtle run --case DEMO-002 --to-step 2 --stop-at-failure',
      '```',
      '',
    ].join('\n'),
  )
})

test("a run of cases in both languages: the head and the errors outside the cases are in English, and each failure's section in its own case's; with no case at all it is in English; all in Chinese, it is in Chinese, as is a run.json from before turtle kept the language (report-english)", () => {
  const { root, runDir } = project()
  const errors = [{ code: null, message: 'a teardown', hint: 'read the log' }]
  const zh: CaseEntry = { ...FAILED, language: 'zh' }
  const en = english({ ...FAILED, id: 'DEMO-006' }, 'Open a row')

  const mixed = written(record(runDir, [zh, en], { errors }), root)
  const [head, outside, first, second] = mixed.split('\n## ')
  assert.match(head!, /^- Result: 2 cases, 0 passed, 2 failed$/m)
  assert.match(head!, /^\| DEMO-002 \| 合成用例二 \| android-emu \| Failed \|/m)
  assert.deepEqual(chineseIn(head!, ['合成用例二']), [])
  assert.match(outside!, /^Errors outside the cases\n\n- Code: none\n- Hint: read the log\n/)
  assert.match(first!, /^DEMO-002 合成用例二\n/)
  assert.match(first!, /^- 分类：待定。/m)
  assert.match(second!, /^DEMO-006 Open a row\n/)
  assert.deepEqual(chineseIn(second!), [])

  const none = written(record(runDir, [], { errors }), root)
  assert.match(none, /^- Result: 0 cases, 0 passed, 0 failed$/m)
  assert.match(none, /^## Errors outside the cases$/m)

  const all = written(record(runDir, [zh], { errors }), root)
  assert.equal(written(record(runDir, [FAILED], { errors }), root), all)
  assert.match(all, /^- 结果：1 条用例，通过 0，失败 1$/m)
  assert.match(all, /^## 用例之外的错误$/m)
})
