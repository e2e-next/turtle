// acceptance.md from a session and its transcript (intent-acceptance, step 5)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { acceptanceReport } from '../../src/report/acceptance.ts'
import type { Session } from '../../src/session/state.ts'
import type { Line } from '../../src/session/transcript.ts'

const CWD = '/p'

const SESSION: Session = {
  id: 'abc123',
  project: 'android-emu',
  device: { id: 'Pixel_8_API_35', platform: 'android', type: 'emulator', serial: 'emulator-5554' },
  app: { bundleId: 'com.example.app', launchActivity: '.Login', snapshots: '/p/.turtle/snapshots' },
  interrupts: null,
  network: {
    adminUrl: 'http://127.0.0.1:8001',
    scenario: 'scenarios/reg.json',
    touched: {},
    since: 0,
  },
  startedAt: '2026-11-13T00:00:00.000Z',
  hash: null,
  closedAt: '2026-11-13T00:10:00.000Z',
  intent: {
    file: 'intents/APP-REG-I01.md',
    id: 'APP-REG-I01',
    behaviors: [
      { n: 1, text: '号码格式不对时不能继续' },
      { n: 2, text: '输入正确验证码后进入资料页' },
      { n: 3, text: '资料填完后进入首页' },
    ],
  },
}

let ts = 0
/** A transcript line: ok, unless `failed` gives its error code */
function line(op: string, more: Partial<Line> = {}, failed?: Line['code']): Line {
  ts += 1
  return {
    // A second a line, as many as the tests write
    ts: new Date(Date.UTC(2026, 10, 13, 0, 0, ts)).toISOString(),
    session: 'abc123',
    op,
    args: {},
    ok: failed === undefined,
    code: failed ?? null,
    ms: 10,
    treeHash: null,
    interrupts: [],
    ...more,
  }
}

const act = (code: string, action = 'tap') => line('act', { act: { action, code } })
const check = (code: string, failed?: Line['code'], more: Partial<Line['expect']> = {}) =>
  line('expect', { expect: { code, ...more } }, failed)
const verdict = (n: number, result: 'holds' | 'fails' | 'unchecked', reason: string) =>
  line('verdict', { verdict: { n, result, reason } })

test('each behavior has its verdict, its reason and its evidence, the calls since the verdict before, with their numbers in the transcript; each observe by the screen it read, screenshots and verdicts of the judge and requests shown', () => {
  const outline = (hash: string) => `/p/.turtle/sessions/abc123/screens/outline-${hash}.txt`
  const lines = [
    line('open'),
    line('observe', { treeHash: 'aaaaaaaaaaaa', outline: outline('aaaaaaaaaaaa') }),
    act("await screen.getByTestId('phone').fill('12')", 'fill'),
    check("await expect(screen.getByTestId('next')).toBeDisabled()"),
    line('screenshot', { screenshot: '/p/.turtle/sessions/abc123/screenshot-1.png' }),
    verdict(1, 'holds', 'Next stays disabled'),
    line('observe', { treeHash: 'bbbbbbbbbbbb', outline: outline('bbbbbbbbbbbb') }),
    line('observe', { treeHash: 'aaaaaaaaaaaa', outline: outline('aaaaaaaaaaaa') }),
    check(
      "await expect(net.request('POST:/auth/verify')).toHaveJson({ code: '123456' })",
      undefined,
      {
        seqs: [41],
      },
    ),
    check("await expect.ai('the profile page is shown')", undefined, {
      taskDir: '/p/.turtle/sessions/abc123/ai-1',
    }),
    verdict(2, 'holds', 'verified and on the profile page'),
    line('close'),
  ]

  const report = acceptanceReport(SESSION, lines, CWD)!

  assert.match(report, /^# 验收：APP-REG-I01\n/)
  assert.match(report, /\| 1\. 号码格式不对时不能继续 \| 成立 \| Next stays disabled \|/)
  assert.match(report, /\| 3\. 资料填完后进入首页 \| \*\*没有结论\*\* \| {2}\|/)
  assert.match(
    report,
    /## 1\. 号码格式不对时不能继续：成立\n\n理由：Next stays disabled\n\n- #2 \d\d:\d\d:\d\d observe：屏幕 `aaaaaaaaaaaa`；大纲 `\.turtle\/sessions\/abc123\/screens\/outline-aaaaaaaaaaaa\.txt`\n- #3 \d\d:\d\d:\d\d `await screen\.getByTestId\('phone'\)\.fill\('12'\)`\n- #4 \d\d:\d\d:\d\d `await expect\(screen\.getByTestId\('next'\)\)\.toBeDisabled\(\)`：通过\n- #5 \d\d:\d\d:\d\d 截图 `\.turtle\/sessions\/abc123\/screenshot-1\.png`\n\n/,
  )
  assert.match(report, /- #9 \d\d:\d\d:\d\d .*toHaveJson.*：通过；请求 seq 41/)
  assert.match(
    report,
    /- #10 \d\d:\d\d:\d\d .*expect\.ai.*：通过；裁决 `\.turtle\/sessions\/abc123\/ai-1`/,
  )
  // Every observe, by the screen it read: one an observe read before says which (iter-2)
  assert.match(
    report,
    /- #7 \d\d:\d\d:\d\d observe：屏幕 `bbbbbbbbbbbb`；大纲 `[^`]+`\n- #8 \d\d:\d\d:\d\d observe：屏幕 `aaaaaaaaaaaa`（和 #2 相同）；大纲 `[^`]+outline-aaaaaaaaaaaa\.txt`\n/,
  )
  assert.doesNotMatch(report, /读屏/)
  assert.match(report, /## 提醒\n\n- 预期行为 3 没有结论\n$/)
})

test("the session's device by its name and system, then mobilecli's id, where mobilecli listed them: a simulator's udid alone says nothing to a person (ios-ai-triage)", () => {
  const udid = '1A2B3C4D-0000-4000-8000-000000000001'
  const simulator: Session = {
    ...SESSION,
    project: 'ios-sim',
    device: {
      id: udid,
      platform: 'ios',
      type: 'simulator',
      serial: null,
      name: 'iPhone 16',
      osVersion: '18.3',
    },
  }
  const lines = [line('open'), line('close')]
  assert.match(
    acceptanceReport(simulator, lines, CWD)!,
    new RegExp(`- 会话：abc123，ios-sim，设备 iPhone 16，iOS 18\\.3（${udid}）\\n`),
  )
  assert.match(
    acceptanceReport(SESSION, lines, CWD)!,
    /- 会话：abc123，android-emu，设备 Pixel_8_API_35\n/,
  )
})

test('turtle points out holds with no check that passed, and holds after a check failed and a deeplink or launch jumped to an entry; a fails verdict, or holds with a passing check and no detour, it leaves alone', () => {
  const lines = [
    line('open'),
    act("await screen.getByTestId('phone').fill('12')", 'fill'),
    verdict(1, 'holds', 'looked right'),
    check("await expect(screen.getByText('Verify')).toBeVisible()", 'ASSERTION_FAILED'),
    act("await app.deeplink('app://profile')", 'deeplink'),
    check("await expect(screen.getByText('About you')).toBeVisible()"),
    verdict(2, 'holds', 'profile page shown'),
    check("await expect(screen.getByText('Home')).toBeVisible()", 'ASSERTION_FAILED'),
    act("await app.launch({ snapshot: 'in' })", 'launch'),
    verdict(3, 'fails', 'home did not show'),
  ]

  const report = acceptanceReport(SESSION, lines, CWD)!

  assert.match(report, /- 预期行为 1 判了成立，但证据里没有一条通过的检查/)
  assert.match(
    report,
    /- 预期行为 2 判了成立，但证据里先有检查或操作失败，后面又用了 deeplink 或 launch：可能绕路/,
  )
  assert.doesNotMatch(report, /预期行为 3 判了/)
  assert.match(report, /- 入口：#5 `await app\.deeplink\('app:\/\/profile'\)`/)
  assert.match(report, /- #4 \d\d:\d\d:\d\d .*toBeVisible\(\)`：失败（ASSERTION_FAILED）/)
})

test('a verdict given twice counts the last one, and says what came before it; calls after the last verdict are pointed out', () => {
  const lines = [
    line('open'),
    check("await expect(screen.getByText('A')).toBeVisible()", 'ASSERTION_FAILED'),
    verdict(1, 'fails', 'not there'),
    check("await expect(screen.getByText('A')).toBeVisible()"),
    verdict(1, 'holds', 'there after a wait'),
    act("await screen.getByText('B').tap()"),
  ]

  const report = acceptanceReport(SESSION, lines, CWD)!

  assert.match(
    report,
    /## 1\. 号码格式不对时不能继续：成立\n\n理由：there after a wait\n\n之前的结论：不成立（#3）\n/,
  )
  assert.match(report, /- 最后一条结论或发现之后还有 1 个调用，没有归到任何一条/)
})

/** A verdict with the flags of iter-2 */
const verdictOf = (
  n: number,
  result: 'holds' | 'fails' | 'unchecked',
  reason: string,
  more: { again?: true; amend?: true; uncheckedPart?: string } = {},
) => line('verdict', { verdict: { n, result, reason, ...more } })

test('a behavior tried again says each try, and comes to what they come to: a failure that comes and goes is a failure, and says how often; a try that could not be checked counts for nothing while one could (iter-2)', () => {
  const pass = "await screen.getByTestId('pass').tap()"
  const gone = "await expect(screen.getByText('Ada')).toBeHidden()"
  const lines = [
    line('open'),
    act(pass),
    check(gone, 'ASSERTION_FAILED'),
    verdictOf(1, 'fails', 'Ada stayed'),
    act(pass),
    check(gone),
    verdictOf(1, 'holds', 'gone', { again: true }),
    act(pass),
    check(gone),
    verdictOf(1, 'holds', 'gone again', { again: true }),
    line('observe', { app: 'anr' }),
    verdictOf(2, 'unchecked', 'the App froze'),
    check("await expect(screen.getByText('Profile')).toBeVisible()"),
    verdictOf(2, 'holds', 'the profile opened', { again: true }),
    check("await expect(screen.getByText('Home')).toBeVisible()"),
    verdictOf(3, 'holds', 'home', { again: true }),
  ]
  // A third, --again with no first: the report reads it as a first all the same
  const report = acceptanceReport(SESSION, lines, CWD)!

  assert.match(
    report,
    /\| 1\. 号码格式不对时不能继续 \| 不成立（偶发：3 次里 1 次） \| gone again \|/,
  )
  assert.match(
    report,
    /\| 2\. 输入正确验证码后进入资料页 \| 成立，另有 1 次没查到 \| the profile opened \|/,
  )
  assert.match(report, /\| 3\. 资料填完后进入首页 \| 成立 \| home \|/)
  assert.match(
    report,
    /## 1\. 号码格式不对时不能继续：不成立（偶发：3 次里 1 次）\n\n### 第 1 次：不成立\n\n理由：Ada stayed\n\n- #2 \d\d:\d\d:\d\d .*\n- #3 \d\d:\d\d:\d\d .*失败（ASSERTION_FAILED）\n\n### 第 2 次：成立\n\n理由：gone\n\n- #5 \d\d:\d\d:\d\d .*\n- #6 \d\d:\d\d:\d\d .*：通过\n/,
  )
  assert.match(report, /- 预期行为 1 偶发：3 次里 1 次不成立（#4）/)
  // The freeze is the first try's, and the second holds on its own
  assert.match(report, /- 预期行为 2 第 1 次 的证据里，App 没有响应或崩溃了（#11）/)
  assert.doesNotMatch(report, /预期行为 2 第 2 次 的证据里/)
  assert.match(report, /\| 3\. 资料填完后进入首页 \| 成立 \|/)
})

test('a verdict --amend corrects the last, taking on its evidence and saying what it was; a part that could not be checked is said in the table, under the behavior and in the reminders (iter-2)', () => {
  const lines = [
    line('open'),
    check("await expect(screen.getByText('8:00 PM')).toBeVisible()"),
    verdictOf(1, 'fails', 'the time is wrong'),
    verdictOf(1, 'holds', 'the time is right for 12-hour', {
      amend: true,
      uncheckedPart: 'the 24-hour format',
    }),
  ]

  const report = acceptanceReport(SESSION, lines, CWD)!

  assert.match(
    report,
    /\| 1\. 号码格式不对时不能继续 \| 成立，部分没查到 \| the time is right for 12-hour \|/,
  )
  assert.match(
    report,
    /## 1\. 号码格式不对时不能继续：成立，部分没查到\n\n理由：the time is right for 12-hour\n\n没查到的部分：the 24-hour format\n\n改过：原来是 不成立（#3）\n\n- #2 \d\d:\d\d:\d\d .*：通过\n/,
  )
  assert.match(report, /- 预期行为 1 有没查到的部分（#4）：the 24-hour format/)
  assert.doesNotMatch(report, /没有一条通过的检查/)
})

test("each line of evidence has its call's time, by this machine's clock as the head says; a long list of seqs is how many and their range; a dialog the registry closed is said after the call, and gathered in the reminders (iter-2)", () => {
  const seqs = Array.from({ length: 30 }, (_, i) => 1000 + i)
  const tap = act("await screen.getByText('Button B').tap()")
  tap.interrupts = ['popup-a']
  const lines = [
    line('open'),
    line('observe', { treeHash: 'cccccccccccc', interrupts: ['popup-a', 'rate-us'] }),
    tap,
    line('requests', { requests: { seqs } }),
    line('requests', { requests: { seqs: [7, 8, 9] } }),
    check("await expect(net.request('GET:/list_two')).toHaveStatus(200)", undefined, {
      seqs: [1029],
    }),
    verdict(1, 'holds', 'gone'),
  ]

  const report = acceptanceReport(SESSION, lines, CWD)!

  const at = (index: number) => new Date(lines[index]!.ts).toTimeString().slice(0, 8)
  assert.match(report, /的行号，时刻是本机时间（UTC[+-]\d\d:\d\d）\n/)
  assert.ok(
    report.includes(
      `- #3 ${at(2)} \`await screen.getByText('Button B').tap()\`；登记表关掉了 \`popup-a\``,
    ),
  )
  assert.ok(report.includes(`- #4 ${at(3)} 列出请求：30 条，seq 1000–1029\n`))
  assert.ok(report.includes(`- #5 ${at(4)} 列出请求：seq 7、8、9\n`))
  assert.match(
    report,
    /- 登记表在会话里关掉了弹窗：`popup-a`（#2、#3）、`rate-us`（#2）：它们出现在用户的路径上，被关掉的那一屏没有截图/,
  )
})

test('a weak check is marked as such in the evidence, and holds on weak checks alone is pointed out (iter-2)', () => {
  const lines = [
    line('open'),
    check("await expect(screen.getByText('Done')).toHaveText('Done')", undefined, { weak: 'self' }),
    check("await expect(screen.getByText('Ada')).toBeHidden()", undefined, { weak: 'unseen' }),
    verdict(1, 'holds', 'done and gone'),
    check("await expect(screen.getByTestId('title')).toHaveText('Done')"),
    verdict(2, 'holds', 'titled'),
  ]

  const report = acceptanceReport(SESSION, lines, CWD)!

  assert.match(report, /toHaveText\('Done'\)`：通过；弱：按这段文字找到元素，又验同一段文字/)
  assert.match(report, /toBeHidden\(\)`：通过；弱：会话里之前没有调用匹配到过这个定位器/)
  assert.match(report, /- 预期行为 1 判了成立，但通过的检查都是弱的（#2、#3）/)
  assert.doesNotMatch(report, /预期行为 2 判了成立，但通过的检查都是弱的/)
})

test("review: a corrected try keeps the window of the verdict it corrected, its scenarios are its own calls' alone, two corrections read the latest first, a call two verdicts cite is listed once, and the table gives the first sentence of a long reason (iter-2)", () => {
  const s: Session = {
    ...SESSION,
    network: { ...SESSION.network!, initial: 'a.json', scenario: 'b.json' },
  }
  const lines = [
    line('open'),
    check("await expect(screen.getByTestId('save')).toBeVisible()"),
    line('verdict', {
      verdict: { n: 1, result: 'holds', reason: 'saved', cite: [2] },
      window: {
        errors: [{ tag: 'SaveRepo', count: 4, new: true, example: 'insert failed' }],
        errorTotal: 4,
        unmatched: { 'POST:api.x/save': 2 },
      },
    }),
    line('scenario', { scenario: { file: 'b.json', rules: ['GET:api.x/b'] } }),
    check("await expect(screen.getByTestId('b')).toBeVisible()"),
    verdict(2, 'holds', 'on b'),
    verdictOf(1, 'fails', 'not saved after all', { amend: true }),
    line('verdict', {
      verdict: {
        n: 1,
        result: 'fails',
        reason:
          'Not saved: the request went out and the App showed the card gone. Then it came back on a cold start, which the requirement does not allow.',
        cite: [2],
        amend: true,
      },
    }),
  ]

  const report = acceptanceReport(s, lines, CWD)!

  assert.match(report, /- App 的报错：4 次；会话里新出现的：`SaveRepo` ×4（例：insert failed）/)
  assert.match(report, /- 预期行为 1 的窗口里，App 第一次打出这些报错（SaveRepo ×4）/)
  assert.match(report, /- 预期行为 1 的窗口里有 tunnel 第一次答不了的请求（POST:api\.x\/save ×2）/)
  // Behavior 1 ran on a alone: the change at #4 is behavior 2's
  assert.match(report, /理由：Not saved[^\n]*\n\n场景：`a\.json`\n/)
  assert.match(report, /改过：原来是 不成立（#7），再之前是 成立（#3）/)
  assert.equal(report.match(/- 引用：\n {2}- #2 /g)?.length, 1)
  assert.doesNotMatch(report, /- 引用：\n {2}- #2 [^\n]*\n {2}- #2 /)
  assert.match(
    report,
    /\| 1\. 号码格式不对时不能继续 \| 不成立 \| Not saved: the request went out and the App showed the card gone\. \|/,
  )
})

test("review: a session opened with --scenario naming the intent's own file is on the intent's scenario, and says so (iter-2)", () => {
  const own: Session = { ...SESSION, intent: { ...SESSION.intent!, network: 'scenarios/reg.json' } }
  const lines = [
    line('open', { args: { intent: 'intents/APP-REG-I01.md', scenario: 'scenarios/reg.json' } }),
    verdict(1, 'unchecked', 'not reached'),
  ]

  const report = acceptanceReport(own, lines, CWD)!

  assert.match(report, /- 场景：`scenarios\/reg\.json`（意图的）\n/)
})

test('findings come under their own heading with their evidence; a session with neither an intent nor a finding has no report', () => {
  const plain: Session = { ...SESSION, intent: undefined }
  const lines = [
    line('open'),
    act("await screen.getByText('Tab Three').tap()"),
    line('finding', { finding: { title: 'the badge stays after the chat is read' } }),
  ]

  const report = acceptanceReport(plain, lines, CWD)!

  assert.match(report, /^# 验收：会话 abc123\n/)
  assert.match(
    report,
    /## 发现\n\n### F1\. the badge stays after the chat is read\n\n- #2 \d\d:\d\d:\d\d `await screen\.getByText\('Tab Three'\)\.tap\(\)`\n/,
  )
  assert.equal(acceptanceReport(plain, [line('open'), act('await x')], CWD), null)
})

test('review M1: an action that failed before a deeplink is a detour too; holds with a check that passed and no jump is not pointed out; a | or a line break in a reason stays in its cell; an absolute intent path is shown relative; a verdict line that failed is no verdict', () => {
  const absolute: Session = {
    ...SESSION,
    intent: { ...SESSION.intent!, file: '/p/intents/APP-REG-I01.md' },
  }
  const lines = [
    line('open'),
    line(
      'act',
      { act: { action: 'tap', code: "await screen.getByText('Verify').tap()" } },
      'ASSERTION_FAILED',
    ),
    act("await app.deeplink('app://profile')", 'deeplink'),
    check("await expect(screen.getByText('About you')).toBeVisible()"),
    verdict(1, 'holds', 'shown | after a\nwait'),
    check("await expect(screen.getByText('Code')).toBeVisible()"),
    verdict(2, 'holds', 'the code page'),
    line('verdict', { verdict: { n: 3, result: 'holds', reason: 'refused' } }, 'USAGE'),
  ]

  const report = acceptanceReport(absolute, lines, CWD)!

  assert.match(report, /- 预期行为 1 判了成立，但证据里先有检查或操作失败/)
  assert.doesNotMatch(report, /预期行为 2 判了成立/)
  assert.match(report, /\| 成立 \| shown \\\| after a wait \|/)
  assert.match(report, /- 意图：`intents\/APP-REG-I01\.md`/)
  assert.match(report, /\| 3\. 资料填完后进入首页 \| \*\*没有结论\*\* \|/)
})

test('review M2: a stale ref or a wrong command before a launch is no detour; a finding with no calls of its own is pointed out', () => {
  const lines = [
    line('open'),
    line('act', { act: { action: 'tap', code: "await screen.getByText('A').tap()" } }, 'STALE_REF'),
    act("await app.launch({ snapshot: 'in' })", 'launch'),
    check("await expect(screen.getByText('A')).toBeVisible()"),
    verdict(1, 'holds', 'A stays after a restart'),
    line('finding', { finding: { title: 'nothing shown for it' } }),
  ]

  const report = acceptanceReport(SESSION, lines, CWD)!

  assert.doesNotMatch(report, /可能绕路/)
  assert.match(report, /- 发现 F1 没有证据：记发现之前，先用 observe 或检查把它再现一次/)
})

test("a behavior whose evidence had the system's dialog for the App frozen or crashed is pointed out, its calls marked; a crash close found in the App's log too (iter-1)", () => {
  const frozen = line('observe', { app: 'anr', screenshot: '/p/s.png' })
  const lines = [
    line('open'),
    act("await screen.getByText('Button B').tap()"),
    frozen,
    check("await expect(screen.getByText('2 of 3')).toBeVisible()", 'APP_NOT_RESPONDING', {}),
    verdict(1, 'fails', 'the count did not move'),
    check("await expect(screen.getByText('Next')).toBeVisible()"),
    verdict(2, 'holds', 'next shown'),
    verdict(3, 'unchecked', 'not reached'),
    line('close', { app: 'crash' }),
  ]
  lines[3]!.app = 'anr'

  const report = acceptanceReport(SESSION, lines, CWD)!

  assert.match(
    report,
    /- #3 \d\d:\d\d:\d\d observe；截图 `s\.png`；屏幕上是系统报 App 无响应的弹窗/,
  )
  assert.match(report, /#4 .*：失败（APP_NOT_RESPONDING）；屏幕上是系统报 App 无响应的弹窗/)
  assert.match(
    report,
    /- 预期行为 1 的证据里，App 没有响应或崩溃了（#3、#4）：这条结论可能是环境造成的，不是 App 的行为/,
  )
  assert.doesNotMatch(report, /预期行为 2 的证据里，App/)
  assert.match(report, /- 会话里 App 崩溃过：#9 关闭会话时，App 的日志里有崩溃（logs\.txt）/)
})

test("a verdict's cited calls are listed under it, and count as its evidence: holds on a cited check that passed is no warning; holds with a check of its own that failed is pointed out (iter-1)", () => {
  const lines = [
    line('open'),
    act("await screen.getByText('Button B').tap()"),
    check("await expect(net.request('POST:/second_action')).toHaveJson({ source: 'list' })"),
    check("await expect(screen.getByText('2 of 3')).toBeVisible()"),
    verdict(1, 'holds', 'the next card came'),
    check("await expect(screen.getByText('3 of 3')).toBeVisible()", 'ASSERTION_FAILED'),
    check("await expect(screen.getByText('2 of 3')).toBeVisible()"),
    verdict(2, 'holds', 'the count moved; #6 was a guess of mine'),
    line('verdict', { verdict: { n: 3, result: 'holds', reason: 'its request', cite: [3] } }),
  ]

  const report = acceptanceReport(SESSION, lines, CWD)!

  assert.match(
    report,
    /## 3\. 资料填完后进入首页：成立\n\n理由：its request\n\n- 没有调用\n- 引用：\n {2}- #3 \d\d:\d\d:\d\d `await expect\(net\.request\('POST:\/second_action'\)\)\.toHaveJson\(\{ source: 'list' \}\)`：通过\n/,
  )
  assert.doesNotMatch(report, /预期行为 3 判了成立，但证据里没有一条通过的检查/)
  assert.match(
    report,
    /- 预期行为 2 判了成立，但证据里有失败的检查（#6）：理由里要说明它为什么不算/,
  )
  assert.doesNotMatch(report, /预期行为 1 判了成立，但证据里有失败的检查/)
})

test("a cited call that failed, or saw the App frozen, is pointed out as one of the verdict's own would be (review 5)", () => {
  const frozen = check("await expect(screen.getByText('Ken')).toBeHidden()", 'APP_NOT_RESPONDING')
  frozen.app = 'anr'
  const lines = [
    line('open'),
    check("await expect(net.request('POST:/second_action')).toHaveStatus(200)", 'ASSERTION_FAILED'),
    frozen,
    check("await expect(screen.getByText('2 of 3')).toBeVisible()"),
    verdict(1, 'holds', 'moved'),
    line('verdict', { verdict: { n: 2, result: 'holds', reason: 'its request', cite: [2, 3, 4] } }),
  ]

  const report = acceptanceReport(SESSION, lines, CWD)!

  assert.match(report, /- 预期行为 2 判了成立，但证据里有失败的检查（#2）/)
  assert.match(report, /- 预期行为 2 的证据里，App 没有响应或崩溃了（#3）/)
})

test('a launch that resumed the App, after a check failed, is no detour and no entry: it brings the App back as it was, the user going back to it (iter-3, review 8)', () => {
  const lines = [
    line('open'),
    check("await expect(screen.getByText('Home')).toBeVisible()", 'ASSERTION_FAILED'),
    line('act', {
      act: { action: 'launch', resume: true, code: 'await app.launch({ resume: true })' },
    }),
    check("await expect(screen.getByText('Profile')).toBeVisible()"),
    verdict(1, 'holds', 'the profile is still there after the App comes back'),
  ]

  const report = acceptanceReport(SESSION, lines, CWD)!

  assert.doesNotMatch(report, /可能绕路/)
  assert.doesNotMatch(report, /- 入口：/)
})
