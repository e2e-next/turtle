// The evidence a case leaves in its run's directory (A§6.9), from what its steps log and what a
// failure gathers, all of it fakes here: a hook's counts and trees, a tunnel's exchanges, a log, a
// screenshot, and a clock that moves only when a test moves it.
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { parseCase } from '../src/case/load.ts'
import type { Exchange, Scene } from '../src/contracts.ts'
import { toText } from '../src/engine/tree.ts'
import type { ViewNode } from '../src/engine/types.ts'
import { TurtleError } from '../src/errors.ts'
import { expect as playwrightExpect } from '../src/engine/index.ts'
import { wrap } from '../src/engine/mobilewright.ts'
import { CaseEvidence, type CaseRecord, type StepSources } from '../src/evidence.ts'
import type { PathInfo } from '../src/report/path.ts'
import type { Tier0Failure } from '../src/expect.ts'
import { redaction } from '../src/redact.ts'
import { fakeDevice, node, screenOf } from './support/fake-driver.ts'

const MD = parseCase(`---
id: DEMO-001
title: 合成用例
tags: [demo, p0]
---
## 前置
- 账号已登录

## 步骤
1. 点底部导航的 "Home"
   期望：页面标题是 "Home"
2. 点 "Alpha" 这一行
   期望：详情页标题是 "Alpha"
3. 点左上角的返回按钮
`)

const HOME = screenOf(node({ identifier: 'com.example:id/title', text: 'Home' }))
const DETAIL = screenOf(node({ identifier: 'com.example:id/title', text: 'Beta' }))

const EXCHANGE: Exchange = {
  seq: 41,
  request: {
    method: 'GET',
    host: 'api.example.test',
    path: '/list_two',
    query: {},
    url: 'https://api.example.test/list_two',
    headers: { authorization: '[REDACTED]' },
    body: null,
    body_encoding: null,
  },
  response: { status: 200, headers: {}, body: { tabs: [] }, body_encoding: 'json' },
  matched_by: 'GET:api.example.test/list_two',
  mode: 'json',
  unmatched: false,
}

const TIER0: Tier0Failure = {
  kind: 'mismatch',
  matcher: 'toHaveText',
  expected: 'Alpha',
  actual: 'Beta',
  locator: "getByTestId('title')",
  elapsed: 5003,
}

/** A matcher's failure, as expect throws it */
const mismatch = () =>
  new TurtleError(
    'ASSERTION_FAILED',
    `expect(screen.getByTestId('title')).toHaveText('Alpha'): got "Beta" after 5000 ms`,
    { data: TIER0 },
  )

/** What Playwright's own matcher throws on a plain value that does not hold: a box's y, say */
function playwrightFailure(): Error {
  try {
    playwrightExpect(242).not.toBeGreaterThanOrEqual(176)
  } catch (error) {
    return error as Error
  }
  throw new Error('it held')
}

/** A case's evidence in a directory of its own, on a clock that starts at 1000 ms */
function setup() {
  const dir = join(mkdtempSync(join(tmpdir(), 'turtle-evidence-')), 'DEMO-001', 'android-emu')
  const clock = { ms: 1000 }
  const evidence = new CaseEvidence({
    dir,
    id: 'DEMO-001',
    project: 'android-emu',
    md: MD,
    now: () => clock.ms,
  })
  return { dir, clock, evidence }
}

/** What a step records from: a hook that has read nothing yet, a tunnel with one exchange, a log
 *  that says since when it was asked for, and a screenshot. `since` has what the log was asked for */
function sources(more: Partial<StepSources> = {}) {
  const since: number[] = []
  const hook = {
    dumps: 7,
    dumpMs: 900,
    firstTree: null as ViewNode[] | null,
    lastTree: null as ViewNode[] | null,
  }
  const given: StepSources = {
    hook,
    net: async () => [EXCHANGE],
    logs: async (from) => {
      since.push(from)
      return '11-09 23:48:55.593 24607 24818 D Tag: liked\n'
    },
    screenshot: async () => Buffer.from('png of now'),
    ...more,
  }
  return { ...given, hook, since }
}

const read = (dir: string, file: string) => readFileSync(join(dir, file), 'utf8')

test('a step that passes leaves its action.log alone: each action and expect with when it started in the step, how long it took and how it went, each interrupt handled, and the reads', async () => {
  const { dir, clock, evidence } = setup()
  const from = sources()

  await evidence.step(1, from, async () => {
    // Logged as each ends: an interrupt's handler acts inside the action it stopped
    evidence.record({ at: 1000, code: 'app.launch()', ms: 18_214 })
    evidence.record({ at: 19_215.4, interrupt: 'popup-a' })
    evidence.record({ at: 19_220, code: "screen.getByTestId('maybe_later').tap()", ms: 402 })
    evidence.record({ at: 19_214.6, code: "screen.getByTestId('tab_home').tap()", ms: 1_301 })
    evidence.record({
      at: 20_516,
      code: "expect(screen.getByTestId('title')).toHaveText('Home')",
      ms: 120,
    })
    from.hook.dumps += 12
    from.hook.dumpMs += 2_301.4
    clock.ms = 20_640
  })

  assert.deepEqual(readdirSync(join(dir, 'step-1')), ['action.log'])
  assert.equal(
    read(dir, 'step-1/action.log'),
    [
      '1. 点底部导航的 "Home"',
      '  +0.000s   18.214s  ok      app.launch()',
      " +18.215s    1.301s  ok      screen.getByTestId('tab_home').tap()",
      ' +18.215s            interrupt popup-a',
      " +18.220s    0.402s  ok      screen.getByTestId('maybe_later').tap()",
      " +19.516s    0.120s  ok      expect(screen.getByTestId('title')).toHaveText('Home')",
      'step 1: 19.640s, 12 reads in 2.301s',
      '',
    ].join('\n'),
  )
  assert.deepEqual(from.since, [])
})

test("each assertion in action.log says what it read, passed or failed: the actual value, the node it matched as the tree it read writes it, with the locator to it, or the request by its seq; a node the tree leaves out has its nearest ancestor's line", async () => {
  const { dir, clock, evidence } = setup()
  const from = sources()
  const title = HOME[0]!.children[0]!
  const row = node({ identifier: 'com.example:id/row', isVisible: true })
  const plain = node({ type: 'android.view.View', isVisible: false })
  const hidden = screenOf(node({ ...row, children: [plain] }))

  await evidence.step(1, from, async () => {
    from.hook.lastTree = HOME
    evidence.record({
      at: 1000,
      code: "expect(screen.getByTestId('title')).toHaveText('Home')",
      ms: 120,
      assertion: {
        matcher: 'toHaveText',
        target: "getByTestId('title')",
        expected: 'Home',
        actual: 'Home',
        node: title,
      },
    })
    evidence.record({
      at: 1200,
      code: "expect(screen.getByTestId('title')).toHaveCount(1)",
      ms: 100,
      assertion: { matcher: 'toHaveCount', target: "getByTestId('title')", expected: 1, actual: 1 },
    })
    evidence.record({
      at: 1300,
      code: "expect(net.request('GET:/list_two')).toHaveStatus(200)",
      ms: 80,
      assertion: {
        matcher: 'toHaveStatus',
        target: "net.request('GET:/list_two')",
        expected: 200,
        actual: 200,
        seq: 41,
      },
    })
    from.hook.lastTree = hidden
    evidence.record({
      at: 1400,
      code: "expect(screen.getByTestId('row').locator()).toBeHidden()",
      ms: 90,
      assertion: {
        matcher: 'toBeVisible',
        target: 'it',
        expected: 'visible',
        actual: 'hidden',
        node: plain,
      },
    })
    clock.ms = 1500
  })

  const lines = read(dir, 'step-1/action.log').split('\n')
  const detail = ' '.repeat(29)
  assert.deepEqual(lines.slice(1, 9), [
    "  +0.000s    0.120s  ok      expect(screen.getByTestId('title')).toHaveText('Home')",
    `${detail}actual "Home", node #n1 textview "Home" id=title (0,0,100,40), getByTestId('title')`,
    "  +0.200s    0.100s  ok      expect(screen.getByTestId('title')).toHaveCount(1)",
    `${detail}actual 1`,
    "  +0.300s    0.080s  ok      expect(net.request('GET:/list_two')).toHaveStatus(200)",
    `${detail}actual 200, request seq 41`,
    "  +0.400s    0.090s  ok      expect(screen.getByTestId('row').locator()).toBeHidden()",
    `${detail}actual "hidden", node in #n1 textview id=row (0,0,100,40), the node itself has no line`,
  ])
})

test("a step a matcher fails leaves the screens as it started and as it was read last, the network and the App's log since it started, and the Scene a judge would get", async () => {
  const { dir, clock, evidence } = setup()
  const from = sources()
  const failure = mismatch()
  const before = Date.now()

  const step = evidence.step(2, from, async () => {
    from.hook.firstTree = HOME
    evidence.record({ at: 1000, code: "screen.getByText('Alpha').tap()", ms: 300 })
    from.hook.lastTree = DETAIL
    evidence.record({
      at: 1300,
      code: "expect(screen.getByTestId('title')).toHaveText('Alpha')",
      ms: 5_004,
      error: failure,
      tier0: TIER0,
    })
    clock.ms = 6_310
    throw failure
  })

  await assert.rejects(step, (error) => error === failure)
  const step2 = join(dir, 'step-2')
  // The screenshot is Mobilewright's, which it takes once the case has failed
  assert.deepEqual(readdirSync(step2), [
    'action.log',
    'logs.txt',
    'net.jsonl',
    'scene.json',
    'tree.after.txt',
    'tree.before.txt',
  ])
  assert.equal(
    read(step2, 'action.log'),
    [
      '2. 点 "Alpha" 这一行',
      "  +0.000s    0.300s  ok      screen.getByText('Alpha').tap()",
      "  +0.300s    5.004s  failed  expect(screen.getByTestId('title')).toHaveText('Alpha')  ASSERTION_FAILED",
      'step 2: 5.310s, 0 reads in 0.000s',
      '',
    ].join('\n'),
  )
  assert.equal(read(step2, 'tree.before.txt'), `${toText(HOME)}\n`)
  assert.equal(read(step2, 'tree.after.txt'), `${toText(DETAIL)}\n`)
  assert.equal(read(step2, 'net.jsonl'), `${JSON.stringify(EXCHANGE)}\n`)
  assert.equal(read(step2, 'logs.txt'), '11-09 23:48:55.593 24607 24818 D Tag: liked\n')
  assert.ok(from.since.length === 1 && before <= from.since[0]! && from.since[0]! <= Date.now())

  const scene = JSON.parse(read(step2, 'scene.json')) as Scene
  assert.deepEqual(scene, {
    case: { id: 'DEMO-001', title: '合成用例' },
    step: {
      n: 2,
      title: '点 "Alpha" 这一行',
      actions: ["  +0.000s    0.300s  ok      screen.getByText('Alpha').tap()"],
    },
    question: '详情页标题是 "Alpha"',
    tree: toText(DETAIL),
    treeBefore: toText(HOME),
    net: [EXCHANGE],
    logs: '11-09 23:48:55.593 24607 24818 D Tag: liked\n',
  })
  assert.equal(scene.net?.[0]?.request.headers.authorization, '[REDACTED]')
})

test('a step expect.soft fails goes on, and leaves its evidence once it ends, with a screenshot of its own', async () => {
  const { dir, evidence } = setup()
  const from = sources()
  const failure = mismatch()

  await evidence.step(2, from, async () => {
    from.hook.firstTree = HOME
    evidence.record({
      at: 1000,
      code: "expect(screen.getByTestId('title')).toHaveText('Alpha')",
      ms: 5_004,
      error: failure,
      tier0: TIER0,
      soft: true,
    })
    evidence.record({ at: 6_004, code: "screen.getByText('Back').tap()", ms: 200 })
    from.hook.lastTree = DETAIL
  })

  const step2 = join(dir, 'step-2')
  assert.deepEqual(readdirSync(step2), [
    'action.log',
    'logs.txt',
    'net.jsonl',
    'scene.json',
    'screenshot.png',
    'tree.after.txt',
    'tree.before.txt',
  ])
  assert.equal(read(step2, 'screenshot.png'), 'png of now')
  const scene = JSON.parse(read(step2, 'scene.json')) as Scene
  // What came before the failed matcher, and nothing after it
  assert.deepEqual(scene.step.actions, [])
})

test("a step that read no screen, failing on a network matcher alone, leaves no tree and an empty one in its Scene: not the step before's", async () => {
  const { dir, evidence } = setup()
  const { device } = await fakeDevice(HOME)
  const { screen, hook } = wrap({ device })
  const from = { ...sources(), hook }
  const failure = new TurtleError(
    'ASSERTION_FAILED',
    "expect(net.request('GET:/v2/feed')).toHaveStatus(200): got 500 after 5000 ms",
  )
  const tier0: Tier0Failure = {
    kind: 'mismatch',
    matcher: 'toHaveStatus',
    expected: 200,
    actual: 500,
    locator: "net.request('GET:/v2/feed')",
    elapsed: 5_002,
  }

  // As createStep() does before each step
  hook.resetStep()
  await evidence.step(1, from, async () => {
    await screen.viewTree()
  })
  hook.resetStep()
  const step = evidence.step(2, from, async () => {
    evidence.record({ at: 1000, code: 'expect(…)', ms: 5_002, error: failure, tier0 })
    throw failure
  })

  await assert.rejects(step, (error) => error === failure)
  const step2 = join(dir, 'step-2')
  assert.deepEqual(readdirSync(step2), ['action.log', 'logs.txt', 'net.jsonl', 'scene.json'])
  const scene = JSON.parse(read(step2, 'scene.json')) as Scene
  assert.deepEqual([scene.tree, 'treeBefore' in scene], ['', false])
})

test("an action that fails leaves the evidence but no Scene, which is a matcher's; without a tunnel, no net.jsonl", async () => {
  const { dir, evidence } = setup()
  const { net: _net, ...offline } = sources()
  const failure = new TurtleError(
    'ASSERTION_FAILED',
    "getByText('Alpha').tap(): no matching element",
  )

  const step = evidence.step(2, offline, async () => {
    offline.hook.firstTree = HOME
    offline.hook.lastTree = HOME
    evidence.record({
      at: 1000,
      code: "screen.getByText('Alpha').tap()",
      ms: 5_001,
      error: failure,
    })
    throw failure
  })

  await assert.rejects(step, (error) => error === failure)
  assert.deepEqual(readdirSync(join(dir, 'step-2')), [
    'action.log',
    'logs.txt',
    'tree.after.txt',
    'tree.before.txt',
  ])
})

test('an action the case catches fails no step: action.log says it failed, and that is all', async () => {
  const { dir, evidence } = setup()
  const from = sources()

  await evidence.step(1, from, async () => {
    const failure = new TurtleError(
      'ASSERTION_FAILED',
      "getByText('Not now').tap(): no matching element",
    )
    evidence.record({
      at: 1000,
      code: "screen.getByText('Not now').tap()",
      ms: 2_000,
      error: failure,
    })
  })
  evidence.end({ passed: true })

  assert.deepEqual(readdirSync(join(dir, 'step-1')), ['action.log'])
  assert.match(read(dir, 'step-1/action.log'), /failed  screen\.getByText\('Not now'\)\.tap\(\)/)
  const { steps } = JSON.parse(read(dir, 'case.json'))
  assert.equal(steps[0].ok, true)
})

test("what a step logs is kept redacted, in action.log and in the Scene: a token in an action's code goes, the value after a sensitive name goes, and what fill() typed goes whole, whatever it was, since nothing says which field is the password's; which field it was stays", async () => {
  const { dir, evidence } = setup()
  const failure = mismatch()
  const jwt = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJl'

  const step = evidence.step(2, sources(), async () => {
    evidence.record({
      at: 1000,
      code: `app.deeplink('app://open?token=${jwt}&tab=list')`,
      ms: 300,
    })
    evidence.record({
      at: 1400,
      code: "screen.getByTestId('email').fill('ada@example.test', { timeout: 500 })",
      ms: 200,
    })
    evidence.record({
      at: 1700,
      code: "expect(net.request('POST:/login')).toHaveHeader('authorization', 'Bearer made-up')",
      ms: 100,
    })
    evidence.record({ at: 1900, code: 'expect(…)', ms: 5_004, error: failure, tier0: TIER0 })
    throw failure
  })

  await assert.rejects(step, (error) => error === failure)
  const log = read(dir, 'step-2/action.log')
  assert.doesNotMatch(log, /eyJ|ada@|made-up/)
  assert.match(log, /ok {6}app\.deeplink\('app:\/\/open\?token=\[REDACTED\]&tab=list'\)/)
  assert.match(
    log,
    /ok {6}screen\.getByTestId\('email'\)\.fill\('\[REDACTED\]', \{ timeout: 500 \}\)/,
  )
  assert.match(log, /toHaveHeader\('authorization', 'Bearer \[REDACTED\]'\)/)
  const scene = JSON.parse(read(dir, 'step-2/scene.json')) as Scene
  assert.equal(scene.step.actions.length, 3)
  assert.doesNotMatch(JSON.stringify(scene.step.actions), /eyJ|ada@|made-up/)
})

test('what a failure cannot gather it leaves out, and the step fails with its own error', async () => {
  const { dir, evidence } = setup()
  const from = sources({
    net: async () => {
      throw new TurtleError('TUNNEL_UNREACHABLE', 'no tunnel answers')
    },
    logs: async () => {
      throw new TurtleError('DEVICE_NOT_READY', 'adb: device offline')
    },
  })
  const failure = mismatch()

  const step = evidence.step(2, from, async () => {
    from.hook.lastTree = DETAIL
    evidence.record({ at: 1000, code: 'expect(…)', ms: 5_004, error: failure, tier0: TIER0 })
    throw failure
  })

  await assert.rejects(step, (error) => error === failure)
  assert.deepEqual(readdirSync(join(dir, 'step-2')), ['action.log', 'scene.json', 'tree.after.txt'])
  const scene = JSON.parse(read(join(dir, 'step-2'), 'scene.json')) as Scene
  assert.deepEqual(
    [scene.tree, 'treeBefore' in scene, 'net' in scene, 'logs' in scene],
    [toText(DETAIL), false, false, false],
  )
})

test("the App's log is kept redacted, by the names tunnel redacts as well; with no names to be had, by turtle's own", async () => {
  const log = [
    'D OkHttpClient: Authorization: Bearer made-up-token',
    'D OkHttpClient: X-Signed-Id: made-up',
    'D Net: fine',
    '',
  ].join('\n')
  const failed = async (more: Partial<StepSources>) => {
    const { dir, evidence } = setup()
    const from = sources({ logs: async () => log, ...more })
    const failure = mismatch()
    await assert.rejects(
      evidence.step(2, from, async () => {
        from.hook.lastTree = DETAIL
        evidence.record({ at: 1000, code: 'expect(…)', ms: 5_004, error: failure, tier0: TIER0 })
        throw failure
      }),
    )
    const step2 = join(dir, 'step-2')
    const scene = JSON.parse(read(step2, 'scene.json')) as Scene
    assert.equal(scene.logs, read(step2, 'logs.txt'))
    return read(step2, 'logs.txt')
  }

  assert.equal(
    await failed({ redactor: async () => redaction(['x-signed-id']) }),
    'D OkHttpClient: Authorization: [REDACTED]\nD OkHttpClient: X-Signed-Id: [REDACTED]\nD Net: fine\n',
  )
  const unreachable = async () => {
    throw new TurtleError('TUNNEL_UNREACHABLE', 'no tunnel answers')
  }
  assert.equal(
    await failed({ redactor: unreachable }),
    'D OkHttpClient: Authorization: [REDACTED]\nD OkHttpClient: X-Signed-Id: made-up\nD Net: fine\n',
  )
})

/** What path.md says of DEMO-001 besides its steps */
const INFO: PathInfo = {
  md: 'cases/DEMO-001.md',
  ts: 'tests/DEMO-001.test.ts',
  sync: 'synced',
  app: { versionName: '2.12.0', versionCode: 1140 },
  turtle: { version: '0.1.0', sha: '0123456789abcdef0123', dirty: true },
}

/** A case's evidence that keeps every step, as --evidence all does */
function keepingAll() {
  const dir = join(mkdtempSync(join(tmpdir(), 'turtle-evidence-')), 'DEMO-001', 'android-emu')
  const clock = { ms: 1000 }
  const evidence = new CaseEvidence({
    dir,
    id: 'DEMO-001',
    project: 'android-emu',
    md: MD,
    now: () => clock.ms,
    all: INFO,
  })
  return { dir, clock, evidence }
}

test('with --evidence all, a step that passes leaves its screens, network, log and a screenshot as well, and no Scene; a failed one leaves what it did before', async () => {
  const { dir, clock, evidence } = keepingAll()
  const from = sources()

  await evidence.step(1, from, async () => {
    from.hook.firstTree = HOME
    from.hook.lastTree = HOME
    clock.ms = 2000
  })

  assert.deepEqual(readdirSync(join(dir, 'step-1')).sort(), [
    'action.log',
    'logs.txt',
    'net.jsonl',
    'screenshot.png',
    'tree.after.txt',
    'tree.before.txt',
  ])
  assert.equal(read(dir, 'step-1/screenshot.png'), 'png of now')
  assert.equal(read(dir, 'step-1/tree.after.txt'), `${toText(HOME)}\n`)
  assert.equal(from.since.length, 1)
})

test('path.md, with --evidence all: the case at its head, then each step of the md: what it says and expects, the actions, each assertion with what it read and the node it matched, the dialogs, the failure, the screenshot; a step that did not run says so', async () => {
  const { dir, clock, evidence } = keepingAll()
  const from = sources()
  const title = HOME[0]!.children[0]!

  await evidence.step(1, from, async () => {
    from.hook.firstTree = HOME
    evidence.record({ at: 1000, code: "screen.getByTestId('tab_home').tap()", ms: 300 })
    evidence.record({ at: 1300, interrupt: 'rate-us' })
    from.hook.lastTree = HOME
    evidence.record({
      at: 1400,
      code: "expect(screen.getByTestId('title')).toHaveText('Home')",
      ms: 120,
      assertion: {
        matcher: 'toHaveText',
        target: "getByTestId('title')",
        expected: 'Home',
        actual: 'Home',
        node: title,
      },
    })
    clock.ms = 2000
  })
  const failure = mismatch()
  await evidence
    .step(2, from, async () => {
      from.hook.lastTree = DETAIL
      evidence.record({ at: 2000, code: "screen.getByText('Alpha').tap()", ms: 300 })
      evidence.record({
        at: 2300,
        code: "expect(screen.getByTestId('title')).toHaveText('Alpha')",
        ms: 5003,
        error: failure,
        tier0: TIER0,
        assertion: {
          matcher: 'toHaveText',
          target: "getByTestId('title')",
          expected: 'Alpha',
          actual: 'Beta',
          node: DETAIL[0]!.children[0]!,
        },
      })
      clock.ms = 7400
      throw failure
    })
    .catch(() => undefined)
  evidence.end({ passed: false, screenshot: Buffer.from('png of the failure') })

  assert.equal(
    read(dir, 'path.md'),
    [
      '# DEMO-001 合成用例',
      '',
      '- 结果：失败，用时 6.4 s',
      `- sync：synced；锁 ${['ctx', 's1', 's2', 's3'].map((key, i) => `${key}=${i === 0 ? MD.ctxHash : MD.steps[i - 1]!.hash}`).join(' ')}`,
      '- md：`cases/DEMO-001.md`；ts：`tests/DEMO-001.test.ts`',
      '- App：2.12.0（1140）',
      '- turtle：0.1.0，`0123456789ab`，有未提交的改动',
      '',
      '## 1. 点底部导航的 "Home"：通过，1.0 s',
      '',
      '- 期望：页面标题是 "Home"',
      '- 动作：',
      "  - `await screen.getByTestId('tab_home').tap()`",
      '- 断言：',
      '',
      '  | 断言 | 结果 | 实际 | 匹配到的节点 |',
      '  | --- | --- | --- | --- |',
      `  | \`expect(screen.getByTestId('title')).toHaveText('Home')\` | 通过 | \`"Home"\` | \`#n1 textview "Home" id=title (0,0,100,40), getByTestId('title')\` |`,
      '',
      '- 处理过的弹窗：rate-us',
      '- 截图：[step-1/screenshot.png](step-1/screenshot.png)',
      '',
      '## 2. 点 "Alpha" 这一行：失败，5.4 s',
      '',
      '- 期望：详情页标题是 "Alpha"',
      '- 动作：',
      "  - `await screen.getByText('Alpha').tap()`",
      '- 断言：',
      '',
      '  | 断言 | 结果 | 实际 | 匹配到的节点 |',
      '  | --- | --- | --- | --- |',
      `  | \`expect(screen.getByTestId('title')).toHaveText('Alpha')\` | 失败 | \`"Beta"\` | \`#n1 textview "Beta" id=title (0,0,100,40), getByTestId('title')\` |`,
      '',
      `- 失败：ASSERTION_FAILED：${failure.message}`,
      '- 截图：[step-2/screenshot.png](step-2/screenshot.png)',
      '',
      '## 3. 点左上角的返回按钮：没跑到',
      '',
      '- 期望：无',
      '',
    ].join('\n'),
  )
})

test('an expect.ai that held makes a case that passes passed-by-ai; its verdict goes under it in action.log, and to path.md', async () => {
  const { dir, clock, evidence } = keepingAll()
  await evidence.step(1, sources(), async () => {
    evidence.record({
      at: 1000,
      code: 'expect.ai(\'页面标题是 "Home"\')',
      ms: 14_000,
      ai: {
        question: '页面标题是 "Home"',
        verdict: 'holds',
        confidence: 0.9,
        reason: '标题是 Home',
        evidence: ['shot:after', '#n1'],
        dir: join('step-1', 'ai-1'),
      },
    })
    evidence.heldByAi()
    clock.ms = 15_000
  })
  evidence.end({ passed: true })

  const record = JSON.parse(read(dir, 'case.json')) as CaseRecord
  assert.equal(record.result, 'passed-by-ai')
  assert.equal(
    read(dir, 'step-1/action.log').split('\n')[2],
    `${' '.repeat(29)}holds (0.9): 标题是 Home; evidence shot:after, #n1; ${join('step-1', 'ai-1')}`,
  )
  const path = read(dir, 'path.md')
  assert.match(path, /^- 结果：AI 判定通过/m)
  assert.match(path, /\| holds \| AI 裁决，见下 \|$/m)
  assert.match(
    path,
    /^ {2}- `页面标题是 "Home"`：holds（0\.9），标题是 Home；引用 shot:after、#n1；\[step-1\/ai-1\]\(step-1\/ai-1\/verdict\.json\)$/m,
  )
})

test('agent.act logs how it was done: under it in action.log, the cache, its status and what it did; in path.md, with a link to its transcript', async () => {
  const { dir, clock, evidence } = keepingAll()
  await evidence.step(1, sources(), async () => {
    evidence.record({
      at: 1000,
      code: "agent.act('turn the switch off')",
      ms: 41_000,
      act: {
        goal: 'turn the switch off',
        cache: 'live',
        actions: ["await screen.getByTestId('switch').tap()"],
        status: 'done',
        summary: 'turned it off',
        dir: join('step-1', 'act-1'),
      },
    })
    clock.ms = 43_000
  })
  evidence.end({ passed: true })

  assert.equal(
    read(dir, 'step-1/action.log').split('\n')[2],
    `${' '.repeat(29)}live done: turned it off; actions await screen.getByTestId('switch').tap(); ${join('step-1', 'act-1')}`,
  )
  assert.match(
    read(dir, 'path.md'),
    /^ {2}- `turn the switch off`：实时，done：turned it off；动作 `await screen\.getByTestId\('switch'\)\.tap\(\)`；\[step-1\/act-1\]\(step-1\/act-1\/transcript\.jsonl\)$/m,
  )
})

test("what an executor typed is redacted in the act's note, as a fill() in a case's code is: action.log and path.md keep the field, not the text", async () => {
  const { dir, clock, evidence } = keepingAll()
  await evidence.step(1, sources(), async () => {
    evidence.record({
      at: 1000,
      code: "agent.act('log in')",
      ms: 9_000,
      act: {
        goal: 'log in',
        cache: 'live',
        actions: ["await screen.getByTestId('password').fill('hunter2')"],
        status: 'done',
        summary: 'logged in',
        dir: join('step-1', 'act-1'),
      },
    })
    clock.ms = 11_000
  })
  evidence.end({ passed: true })
  for (const file of ['step-1/action.log', 'path.md']) {
    const text = read(dir, file)
    assert.match(text, /getByTestId\('password'\)\.fill\('\[REDACTED\]'\)/, file)
    assert.doesNotMatch(text, /hunter2/, file)
  }
})

test('an expect.ai that held in a case that failed leaves it failed', async () => {
  const { dir, evidence } = setup()
  evidence.heldByAi()
  evidence.end({ passed: false })
  assert.equal((JSON.parse(read(dir, 'case.json')) as CaseRecord).result, 'failed')
})

test('with --evidence failures, a case leaves no path.md', async () => {
  const { dir, evidence } = setup()
  await evidence.step(1, sources(), async () => {})
  evidence.end({ passed: true })
  assert.deepEqual(readdirSync(dir).sort(), ['case.json', 'step-1'])
})

test("case.json: the md's metadata and its hashes now, the project, the result, and each step that ran", async () => {
  const { dir, clock, evidence } = setup()
  const from = sources()

  await evidence.step(1, from, async () => {
    evidence.record({ at: 1000, interrupt: 'verify-sheet' })
    clock.ms = 3_500.4
  })
  await evidence.step(2, from, async () => {
    clock.ms = 4_000
  })
  clock.ms = 4_100
  evidence.end({ passed: true })

  assert.deepEqual(JSON.parse(read(dir, 'case.json')), {
    id: 'DEMO-001',
    title: '合成用例',
    tags: ['demo', 'p0'],
    status: null,
    lock: { ctx: MD.ctxHash, s1: MD.steps[0]!.hash, s2: MD.steps[1]!.hash, s3: MD.steps[2]!.hash },
    project: 'android-emu',
    result: 'passed',
    durationMs: 3_100,
    steps: [
      {
        n: 1,
        title: '点底部导航的 "Home"',
        durationMs: 2_500,
        ok: true,
        interrupts: ['verify-sheet'],
      },
      { n: 2, title: '点 "Alpha" 这一行', durationMs: 500, ok: true, interrupts: [] },
    ],
  })
})

test("case.json of a failed case: the first failure, with its step, code, message and Tier0Failure; the step that threw gets Mobilewright's screenshot", async () => {
  const { dir, evidence } = setup()
  const from = sources()
  const failure = mismatch()

  await evidence.step(1, from, async () => {})
  await assert.rejects(
    evidence.step(2, from, async () => {
      evidence.record({ at: 1000, code: 'expect(…)', ms: 5_004, error: failure, tier0: TIER0 })
      throw failure
    }),
  )
  evidence.end({ passed: false, screenshot: Buffer.from('png of the failure') })

  const json = JSON.parse(read(dir, 'case.json'))
  assert.equal(json.result, 'failed')
  assert.deepEqual(
    json.steps.map(({ n, ok }: { n: number; ok: boolean }) => [n, ok]),
    [
      [1, true],
      [2, false],
    ],
  )
  assert.deepEqual(json.failure, {
    step: 2,
    code: 'ASSERTION_FAILED',
    message: failure.message,
    tier0: TIER0,
  })
  assert.equal(read(dir, 'step-2/screenshot.png'), 'png of the failure')
})

test('case.json of a case that failed outside its steps: no step, the code of a TurtleError alone, and the message', async () => {
  const outside = setup()
  outside.evidence.end({ passed: false, error: { message: 'Test timeout of 300000ms exceeded.' } })

  assert.deepEqual(JSON.parse(read(outside.dir, 'case.json')).failure, {
    step: null,
    code: null,
    message: 'Test timeout of 300000ms exceeded.',
  })

  // A failure that is no TurtleError, in a step: its message, and no code
  const { dir, evidence } = setup()
  const crash = new TypeError("Cannot read properties of undefined (reading 'tap')")
  await assert.rejects(
    evidence.step(1, sources(), async () => {
      throw crash
    }),
  )
  evidence.end({ passed: false })
  assert.deepEqual(JSON.parse(read(dir, 'case.json')).failure, {
    step: 1,
    code: null,
    message: crash.message,
  })
})

test("case.json of an action that failed has the TurtleError's data as it is: the kind, the action, the locator, why and how long; a matcher's has its Tier0Failure alone", async () => {
  const { dir, evidence } = setup()
  const data = {
    kind: 'not-found',
    action: 'tap',
    locator: "getByText('Alpha')",
    reason: 'Locator: no matching element found after 5000ms',
    elapsed: 5_001,
  }
  const failure = new TurtleError(
    'ASSERTION_FAILED',
    "getByText('Alpha').tap(): no matching element after 5000 ms",
    { data },
  )

  await assert.rejects(
    evidence.step(2, sources(), async () => {
      evidence.record({
        at: 1000,
        code: "screen.getByText('Alpha').tap()",
        ms: 5_001,
        error: failure,
      })
      throw failure
    }),
  )
  evidence.end({ passed: false })

  assert.deepEqual(JSON.parse(read(dir, 'case.json')).failure, {
    step: 2,
    code: 'ASSERTION_FAILED',
    message: failure.message,
    data,
  })
})

test("a matcher of Playwright's expect that failed a step, on a plain value, is ASSERTION_FAILED in case.json, with Playwright's message; told by the error it throws, not by its text", async () => {
  const failed = async (failure: Error) => {
    const { dir, evidence } = setup()
    await assert.rejects(
      evidence.step(2, sources(), async () => {
        throw failure
      }),
    )
    evidence.end({ passed: false })
    return JSON.parse(read(dir, 'case.json')).failure
  }
  const playwrights = playwrightFailure()

  assert.deepEqual(await failed(playwrights), {
    step: 2,
    code: 'ASSERTION_FAILED',
    message: playwrights.message,
  })
  assert.equal((await failed(new Error(playwrights.message))).code, null)
})

test('expect.soft on a plain value, whose failure goes to the step as soft, fails it as ASSERTION_FAILED in action.log as in case.json', async () => {
  const { dir, evidence } = setup()
  const playwrights = playwrightFailure()

  await evidence.step(1, sources(), async () => {
    const code = 'expect(…).not.toBeGreaterThanOrEqual(176)'
    evidence.record({ at: 1000, code, ms: 1, error: playwrights, soft: true })
  })
  evidence.end({ passed: false })

  assert.match(
    read(dir, 'step-1/action.log'),
    /failed {2}expect\(…\)\.not\.toBeGreaterThanOrEqual\(176\) {2}ASSERTION_FAILED\n/,
  )
  assert.deepEqual(JSON.parse(read(dir, 'case.json')).failure, {
    step: 1,
    code: 'ASSERTION_FAILED',
    message: playwrights.message,
  })
})

test("a failed step asks the device once which App is in the foreground: case.json's failure has it, with the project's bundleId; a device that does not say leaves it out, and the rest of the evidence is there", async () => {
  const failed = async (foreground: () => Promise<string>) => {
    const { dir, evidence } = setup()
    const from = sources({ bundleId: 'com.example.app', foreground })
    const failure = mismatch()
    await evidence.step(1, from, async () => {})
    await assert.rejects(
      evidence.step(2, from, async () => {
        from.hook.lastTree = DETAIL
        evidence.record({ at: 1000, code: 'expect(…)', ms: 5_004, error: failure, tier0: TIER0 })
        throw failure
      }),
    )
    evidence.end({ passed: false })
    return { dir, failure: JSON.parse(read(dir, 'case.json')).failure }
  }

  let asked = 0
  const launcher = await failed(async () => {
    asked += 1
    return 'com.example.launcher'
  })
  assert.equal(asked, 1)
  assert.deepEqual(
    [launcher.failure.bundleId, launcher.failure.foreground],
    ['com.example.app', 'com.example.launcher'],
  )

  const silent = await failed(async () => {
    throw new Error('could not determine foreground app')
  })
  assert.equal(silent.failure.bundleId, 'com.example.app')
  assert.ok(!('foreground' in silent.failure))
  assert.deepEqual(readdirSync(join(silent.dir, 'step-2')), [
    'action.log',
    'logs.txt',
    'net.jsonl',
    'scene.json',
    'tree.after.txt',
  ])
})

test("a failure's message is kept redacted in case.json, as the code in action.log is: the token of a deeplink that failed goes, in a step, from a TurtleError outside every step, and from the text Playwright hands end()", async () => {
  const said = (dir: string) => JSON.parse(read(dir, 'case.json')).failure.message
  const opened = 'cannot open app://login?token=made-up-token in the App'
  const redacted = 'cannot open app://login?token=[REDACTED] in the App'

  const inStep = setup()
  await assert.rejects(
    inStep.evidence.step(1, sources(), async () => {
      throw new Error(opened)
    }),
  )
  inStep.evidence.end({ passed: false })
  assert.equal(said(inStep.dir), redacted)

  const fixture = setup()
  fixture.evidence.failed(new TurtleError('USAGE', opened))
  fixture.evidence.end({ passed: false, error: { message: `TurtleError: ${opened}` } })
  assert.equal(said(fixture.dir), redacted)

  const outside = setup()
  outside.evidence.end({ passed: false, error: { message: `Error: ${opened}` } })
  assert.equal(said(outside.dir), `Error: ${redacted}`)
})

test("a TurtleError outside every step keeps its code in case.json: a fixture's, or one for a step the md does not have, which is that step's failure. Playwright hands end() the error's text alone", async () => {
  const { dir, evidence } = setup()
  const gone = new TurtleError('TUNNEL_UNREACHABLE', 'no tunnel answers at http://127.0.0.1:9', {
    data: { adminUrl: 'http://127.0.0.1:9' },
  })

  evidence.failed(gone)
  // The first failure is the case's
  evidence.failed(new TurtleError('CONFIG_INVALID', 'a failure after it'))
  evidence.end({ passed: false, error: { message: `TurtleError: ${gone.message}` } })

  assert.deepEqual(JSON.parse(read(dir, 'case.json')).failure, {
    step: null,
    code: 'TUNNEL_UNREACHABLE',
    message: gone.message,
    data: { adminUrl: 'http://127.0.0.1:9' },
  })

  const other = setup()
  const mismatch = new TurtleError('STEP_MISMATCH', 'DEMO-001.md has no step 4', {
    data: { case: 'DEMO-001', step: 4, steps: 3 },
  })
  await other.evidence.step(1, sources(), async () => {})
  other.evidence.failed(mismatch, 4)
  other.evidence.end({ passed: false, error: { message: `TurtleError: ${mismatch.message}` } })

  assert.deepEqual(JSON.parse(read(other.dir, 'case.json')).failure, {
    step: 4,
    code: 'STEP_MISMATCH',
    message: mismatch.message,
    data: { case: 'DEMO-001', step: 4, steps: 3 },
  })

  // Any other error has no code to keep: end() has its text
  const plain = setup()
  plain.evidence.failed(new Error('boom'))
  plain.evidence.end({ passed: false, error: { message: 'Error: boom' } })
  assert.deepEqual(JSON.parse(read(plain.dir, 'case.json')).failure, {
    step: null,
    code: null,
    message: 'Error: boom',
  })
})

test("a step the case's timeout cut short, which Playwright leaves running as it tears the fixtures down: cut() records it then, its action.log saying so, with the screens the hook kept, the network and the App's log; case.json has the step, and Mobilewright's screenshot goes in its directory", async () => {
  const { dir, clock, evidence } = setup()
  const from = sources()
  await evidence.step(1, from, async () => {})
  let release!: (error: unknown) => void
  const stuck = evidence.step(
    2,
    from,
    () =>
      new Promise((_resolve, reject) => {
        release = reject
      }),
  )
  from.hook.firstTree = HOME
  evidence.record({ at: 1000, code: "screen.getByText('Alpha').tap()", ms: 300 })
  evidence.record({
    at: 1300,
    code: "expect(screen.getByTestId('title')).toHaveText('Alpha')",
    ms: 0,
  })
  from.hook.lastTree = DETAIL
  from.hook.dumps += 3
  from.hook.dumpMs += 1_200
  clock.ms = 5_000

  await evidence.cut()
  // In case Playwright's time for the teardown runs out before end(): case.json already
  const early = JSON.parse(read(dir, 'case.json'))
  assert.deepEqual(
    [early.result, early.steps.length, early.failure.step, early.failure.message],
    ['failed', 2, 2, "cut short by the case's timeout"],
  )
  evidence.end({
    passed: false,
    error: { message: 'Test timeout of 5000ms exceeded.' },
    screenshot: Buffer.from('png of the timeout'),
  })

  const step2 = join(dir, 'step-2')
  assert.deepEqual(readdirSync(step2), [
    'action.log',
    'logs.txt',
    'net.jsonl',
    'screenshot.png',
    'tree.after.txt',
    'tree.before.txt',
  ])
  const log = [
    '2. 点 "Alpha" 这一行',
    "  +0.000s    0.300s  ok      screen.getByText('Alpha').tap()",
    "  +0.300s    0.000s  ok      expect(screen.getByTestId('title')).toHaveText('Alpha')",
    "step 2: 4.000s, 3 reads in 1.200s, cut short by the case's timeout",
    '',
  ].join('\n')
  assert.equal(read(step2, 'action.log'), log)
  assert.equal(read(step2, 'tree.before.txt'), `${toText(HOME)}\n`)
  assert.equal(read(step2, 'tree.after.txt'), `${toText(DETAIL)}\n`)
  assert.equal(read(step2, 'net.jsonl'), `${JSON.stringify(EXCHANGE)}\n`)
  assert.equal(read(step2, 'screenshot.png'), 'png of the timeout')
  const json = JSON.parse(read(dir, 'case.json'))
  assert.deepEqual(
    json.steps.map(({ n, ok, durationMs }: { n: number; ok: boolean; durationMs: number }) => [
      n,
      ok,
      durationMs,
    ]),
    [
      [1, true, 0],
      [2, false, 4_000],
    ],
  )
  assert.deepEqual(json.failure, {
    step: 2,
    code: null,
    message: "cut short by the case's timeout",
  })

  // The step's body, which ends after all as the device goes, changes nothing of it
  release(new Error('WebSocket is not connected'))
  await assert.rejects(stuck, /WebSocket is not connected/)
  assert.equal(read(step2, 'action.log'), log)
  assert.deepEqual(JSON.parse(read(dir, 'case.json')), json)
})

test("a step cut short writes what the hook kept first, then waits a short while for the network and the App's log, which a tunnel or a device that hangs would not give: it leaves them out; with no step under way, cut() does nothing", async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { dir, evidence } = setup()
  const never = () => new Promise<never>(() => {})
  const from = sources({ net: never, logs: never, redactor: never, foreground: never })

  await evidence.cut()
  void evidence.step(2, from, never)
  from.hook.lastTree = DETAIL
  const cut = evidence.cut()
  assert.deepEqual(readdirSync(join(dir, 'step-2')), ['action.log', 'tree.after.txt'])
  t.mock.timers.tick(2_000)
  await cut

  assert.deepEqual(readdirSync(join(dir, 'step-2')), ['action.log', 'tree.after.txt'])
})
