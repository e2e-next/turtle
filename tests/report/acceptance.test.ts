// acceptance.md from a session and its transcript (intent-acceptance, step 5)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { acceptanceReport as written } from '../../src/report/acceptance.ts'
import type { Session } from '../../src/session/state.ts'
import type { Line } from '../../src/session/transcript.ts'
import { chineseIn, textsIn } from '../support/english.ts'

const CWD = '/p'

/** acceptance.md of a session, and where it verified an intent, of the same one with the intent in
 *  English, which has no Chinese but what the intent and the transcript do (report-english) */
function acceptanceReport(session: Session, lines: readonly Line[], cwd: string): string | null {
  const { intent } = session
  if (intent !== undefined) {
    const en = written({ ...session, intent: { ...intent, language: 'en' } }, lines, cwd)!
    assert.deepEqual(chineseIn(en, textsIn([session, lines])), [], en)
  }
  return written(session, lines, cwd)
}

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

test("the App's version, with when it was installed where the device says it, which a real iPhone does not, in Chinese and in English (ios-real-device)", () => {
  const report = (installedAt: string, language?: 'en') =>
    acceptanceReport(
      {
        ...SESSION,
        appVersion: { versionName: '2.11.0', versionCode: '1130', installedAt },
        ...(language && { intent: { ...SESSION.intent!, language } }),
      },
      [line('open'), line('close')],
      CWD,
    )!
  assert.match(
    report('2026-11-16 16:32:54'),
    /^- App：.* 2\.11\.0（1130），安装于 2026-11-16 16:32:54$/m,
  )
  assert.match(report(''), /^- App：.* 2\.11\.0（1130）$/m)
  assert.match(
    report('2026-11-16 16:32:54', 'en'),
    /^- App: .* 2\.11\.0 \(1130\), installed 2026-11-16 16:32:54$/m,
  )
  assert.match(report('', 'en'), /^- App: .* 2\.11\.0 \(1130\)$/m)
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
    line('finding', { finding: { title: '红点还在' } }),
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

/** The report with each call's time, and this machine's time zone, as 00:00:00 and UTC+00:00 */
const timeless = (report: string | null) =>
  report!
    .replace(/(- #\d+) \d\d:\d\d:\d\d /g, '$1 00:00:00 ')
    .replace(/UTC[+-]\d\d:\d\d/, 'UTC+00:00')

test('the report of a session on an intent in English is in English: its head, the table, each behavior with its tries and evidence, the findings and the reminders (report-english)', () => {
  const session: Session = {
    ...SESSION,
    network: { ...SESSION.network!, initial: 'a.json', scenario: 'b.json' },
    appVersion: { versionName: '2.12.0', versionCode: 1140, installedAt: '2026-11-12T08:00:00Z' },
    deviceTime: { timeZone: 'Europe/Paris', hours: '24', behindMs: 2000 },
    intent: {
      ...SESSION.intent!,
      language: 'en',
      status: 'draft',
      network: 'a.json',
      questions: [{ from: 'coverage', text: 'Q1: how long is a code valid?' }],
      moreQuestions: 1,
      behaviors: [
        { n: 1, text: 'A phone number that is not valid goes no further' },
        { n: 2, text: 'The right code opens the profile' },
        { n: 3, text: 'A complete profile opens Home' },
      ],
    },
  }
  const frozen = line('observe', { app: 'anr', log: '/p/.turtle/sessions/abc123/logs-anr-1.txt' })
  const tap = act("await screen.getByTestId('next').tap()")
  tap.interrupts = ['rate-us']
  const lines = [
    line('open'),
    line('observe', { treeHash: 'aaaaaaaaaaaa', outline: '/p/o.txt', screenshot: '/p/s.png' }),
    check("await expect(screen.getByTestId('next')).toBeDisabled()", 'ASSERTION_FAILED'),
    verdictOf(1, 'fails', 'Next can be tapped.'),
    check("await expect(screen.getByTestId('next')).toBeDisabled()"),
    verdictOf(1, 'holds', 'Next stays disabled. It did so twice.', {
      again: true,
      uncheckedPart: 'a number from another country',
    }),
    tap,
    line('scenario', { scenario: { file: 'b.json', rules: ['GET:api.x/b'] } }),
    line('requests', { requests: { seqs: [7, 8] } }),
    check("await expect(screen.getByText('Profile')).toHaveText('Profile')", undefined, {
      weak: 'self',
    }),
    line('verdict', {
      verdict: { n: 2, result: 'holds', reason: 'The profile opened.', cite: [5] },
      window: {
        errors: [
          { tag: 'ProfileRepo', count: 2, new: true, example: 'no photo' },
          { tag: 'Net', count: 1 },
        ],
        errorTotal: 3,
        unmatched: { 'GET:api.x/photo': 2 },
      },
    }),
    line('note', { args: { behavior: 2 }, note: { text: 'The design says so too.', behavior: 2 } }),
    frozen,
    line('finding', { finding: { title: 'the App froze on Profile', reason: 'It came back.' } }),
    line('finding', { finding: { title: 'the badge stays' } }),
    act("await app.deeplink('app://home')", 'deeplink'),
  ]

  assert.equal(
    timeless(written(session, lines, CWD)),
    [
      '# Acceptance: APP-REG-I01',
      '',
      '- Session: abc123, android-emu, device Pixel_8_API_35',
      '- App: com.example.app 2.12.0 (1140), installed 2026-11-12T08:00:00Z',
      "- Device time: Europe/Paris, 24-hour, its clock 2.0 s behind this machine's",
      '- Started: 2026-11-13T00:00:00.000Z, closed 2026-11-13T00:10:00.000Z',
      '- Intent: `intents/APP-REG-I01.md`, draft',
      '- Open questions as the session opened:',
      '  - coverage.md: Q1: how long is a code valid?',
      '  - coverage.md: 1 more open question, which no behavior of this intent waits on',
      "- Scenario: `a.json` (the intent's); from #8 `b.json`",
      "- `#n` is line n of `.turtle/sessions/abc123/transcript.jsonl`; times are this machine's (UTC+00:00)",
      '',
      '## Verdicts',
      '',
      '| Expected behavior | Verdict | Reason |',
      '| --- | --- | --- |',
      '| 1. A phone number that is not valid goes no further | fails (intermittent: 1 of 2 tries), partly unchecked | Next stays disabled. |',
      '| 2. The right code opens the profile | holds | The profile opened. |',
      '| 3. A complete profile opens Home | **no verdict** |  |',
      '',
      '## 1. A phone number that is not valid goes no further: fails (intermittent: 1 of 2 tries), partly unchecked',
      '',
      '### Try 1: fails',
      '',
      'Reason: Next can be tapped.',
      '',
      'Scenario: `a.json`',
      '',
      '- #2 00:00:00 observe: screen `aaaaaaaaaaaa`; outline `o.txt`; screenshot `s.png`',
      "- #3 00:00:00 `await expect(screen.getByTestId('next')).toBeDisabled()`: failed (ASSERTION_FAILED)",
      '',
      '### Try 2: holds, partly unchecked',
      '',
      'Reason: Next stays disabled. It did so twice.',
      '',
      'Not checked: a number from another country',
      '',
      'Scenario: `a.json`',
      '',
      "- #5 00:00:00 `await expect(screen.getByTestId('next')).toBeDisabled()`: passed",
      '',
      '## 2. The right code opens the profile: holds',
      '',
      'Reason: The profile opened.',
      '',
      'Scenario: `a.json`, from #8 `b.json`',
      '',
      "- #7 00:00:00 `await screen.getByTestId('next').tap()`; the registry closed `rate-us`",
      "- #8 00:00:00 switched to the scenario `b.json`: 1 rule, tunnel's state started over",
      '- #9 00:00:00 listed requests: seq 7, 8',
      "- #10 00:00:00 `await expect(screen.getByText('Profile')).toHaveText('Profile')`: passed; weak: it finds the element by the text it checks, so it holds wherever that text is on the screen",
      '- Cited:',
      "  - #5 00:00:00 `await expect(screen.getByTestId('next')).toBeDisabled()`: passed",
      '- App errors: 3; new in this session: `ProfileRepo` ×2 (e.g. no photo); seen before: `Net` ×1',
      '- Requests tunnel answered with 404, having no rule or recording for them: `GET:api.x/photo` ×2',
      '',
      'Notes:',
      '- #12 The design says so too.',
      '',
      '## Findings',
      '',
      '### F1. the App froze on Profile',
      '',
      'It came back.',
      '',
      "- #13 00:00:00 observe; the system's dialog says the App is not responding, log `.turtle/sessions/abc123/logs-anr-1.txt`",
      '',
      '### F2. the badge stays',
      '',
      '- No calls',
      '',
      '## Reminders',
      '',
      '- Behavior 1 is intermittent: it fails in 1 of 2 tries (#4)',
      '- Behavior 1, try 2 has a part that was not checked (#6): a number from another country',
      '- Behavior 2: the App logged these errors for the first time in the session (ProfileRepo ×2): see whether they have to do with this behavior',
      '- Behavior 2: tunnel could not answer these requests, for the first time in the session (GET:api.x/photo ×2): the App may have behaved differently because of them',
      '- Behavior 3 has no verdict',
      '- Finding F2 has no evidence: reproduce it with an observe or a check before you record it, or cite the earlier calls with --cite',
      "- The registry closed dialogs during the session: `rate-us` (#7). They appeared on the user's path, and no screenshot shows the screens they were closed on",
      '- The last verdict or finding is followed by 1 call that belongs to no verdict or finding',
      '',
    ].join('\n'),
  )
})

test("the report's other lines in English: a scenario from the command line, a verdict corrected or given twice, every kind of call, a key that matched several requests, a crash, and each thing turtle points out about a holds (report-english)", () => {
  const on = (more: Partial<Session>, lines: Line[]) =>
    timeless(
      written({ ...SESSION, ...more, intent: { ...SESSION.intent!, language: 'en' } }, lines, CWD),
    )
  const says = (report: string, ...said: string[]) => {
    for (const each of said) assert.ok(report.includes(each), `${each}\n\n${report}`)
  }
  const many = Array.from({ length: 30 }, (_, i) => 1000 + i)

  says(
    on(
      {
        appVersion: null,
        deviceTime: { timeZone: null, hours: null, behindMs: null },
        closedAt: null,
      },
      [
        line('open', { args: { scenario: 'scenarios/reg.json' } }),
        verdict(1, 'fails', 'no'),
        line('observe', { treeHash: 'a', popup: { x: 10, y: 20, width: 400, height: 300 } }),
        line('observe', { treeHash: 'a' }),
        line('screenshot'),
        line('requests', { requests: { seqs: [] } }),
        line('requests', { requests: { seqs: many } }),
        line('requests', { requests: { seqs: [7], saved: '/p/r.json' } }),
        line('requests', { requests: { seqs: [7], saved: '/p/v.json', path: 'a.b' } }),
        line('fault', { fault: { key: 'GET:/x', kind: 'drop', code: 'await net.fault()' } }),
        line('fault', { fault: { key: 'GET:/x', kind: 'clear' } }),
        line('settings', {
          settings: { applied: {}, code: "await device.setting('fontScale', 1.3)" },
        }),
        line('logs', { logs: { saved: '/p/l.txt', lines: 2, grep: 'err', waited: 500 } }),
        line('logs', { logs: { saved: '/p/l.txt', lines: 1 } }),
        line('note', { note: { text: 'The server was slow.', file: '/p/n.txt' } }),
        line('interrupts'),
        line('interrupts', { registry: { action: 'off', name: 'rate-us' } }),
        line('interrupts', { registry: { action: 'on', name: 'rate-us' } }),
        line('run', { runDir: '/p/runs/1' }),
        check("await expect.ai('the list is in order')", undefined, { taskDir: '/p/ai-1' }),
        check("await expect(net.request('GET:/x')).toHaveStatus(200)", undefined, {
          seqs: [9],
          matched: [7, 8, 9],
        }),
        verdict(1, 'unchecked', 'not reached'),
      ],
    ),
    '- App: com.example.app (version unknown)\n',
    '- Device time: time zone unknown, 12- or 24-hour by its language, its clock unknown\n',
    '- Started: 2026-11-13T00:00:00.000Z, still open\n',
    '- Scenario: `scenarios/reg.json` (from the command line)\n',
    '- #3 00:00:00 observe: screen `a`; only a popup could be read (400×300 at (10,20)): the screen behind it is not in the tree\n',
    '- #4 00:00:00 observe: screen `a` (the same as #3)\n',
    '- #5 00:00:00 screenshot (none)\n',
    '- #6 00:00:00 listed requests: none\n',
    '- #7 00:00:00 listed requests: 30, seq 1000–1029\n',
    '- #8 00:00:00 request seq 7: `r.json`\n',
    '- #9 00:00:00 `a.b` of request seq 7: `v.json`\n',
    '- #10 00:00:00 fault `await net.fault()`\n',
    '- #11 00:00:00 cleared the fault on `GET:/x`\n',
    "- #12 00:00:00 settings `await device.setting('fontScale', 1.3)`\n",
    '- #13 00:00:00 App log (--grep `err`, waited up to 500 ms): 2 lines `l.txt`\n',
    '- #14 00:00:00 App log: 1 line `l.txt`\n',
    '- #15 00:00:00 note (file `n.txt`): The server was slow.\n',
    "- #16 00:00:00 listed the registry's entries\n",
    '- #17 00:00:00 turned off `rate-us` in the registry: later calls do not handle it\n',
    '- #18 00:00:00 turned on `rate-us` in the registry again\n',
    '- #19 00:00:00 run `runs/1`\n',
    '`: passed; AI verdict `ai-1`\n',
    '`: passed; requests: seq 9\n',
    '\nEarlier verdicts: fails (#2)\n',
    '- The key of #21 matched 3 requests (seq 7, 8, 9), and the newest, seq 9, was read: if you meant another, check that one by its seq\n',
  )

  const weak = { weak: 'unseen' as const }
  says(
    on({}, [
      line('open', { args: { scenario: 'other.json' } }),
      verdict(1, 'holds', 'looked right'),
      check("await expect(screen.getByText('Ada')).toBeHidden()", undefined, weak),
      check("await expect(screen.getByText('Bo')).toBeVisible()", 'ASSERTION_FAILED'),
      act("await app.deeplink('app://profile')", 'deeplink'),
      line('observe', { app: 'crash' }),
      verdict(2, 'fails', 'no'),
      verdictOf(2, 'unchecked', 'not reached', { amend: true }),
      verdictOf(2, 'holds', 'shown', { amend: true }),
      verdict(3, 'holds', 'home'),
      verdictOf(3, 'holds', 'home', { again: true }),
      verdictOf(3, 'unchecked', 'no data', { again: true }),
      line('close', { app: 'crash' }),
    ]),
    '\nCorrected from unchecked (#8), and before that from fails (#7)\n',
    'passed; weak: no call of this session matched this locator before, and toBeHidden passes for a locator that matches nothing\n',
    "- #6 00:00:00 observe; the system's dialog says the App keeps stopping\n",
    '- Entry: #5 `await app.deeplink(',
    ': holds (2 tries), 1 more unchecked\n',
    '- Behavior 1 holds, but no check in its evidence passed\n',
    '- Behavior 2 holds, but every check that passed is weak (#3): weak checks do not prove the behavior, so the reason has to say what the verdict rests on\n',
    '- Behavior 2 holds, but a check in its evidence failed (#4): the reason has to say why it does not count\n',
    "- Behavior 2: in its evidence the App was not responding or had crashed (#6), so the verdict may be about the environment rather than the App's behavior\n",
    '- Behavior 2 holds, but a deeplink or a launch came after a check or an action that failed: this may be a detour\n',
    "- The App crashed during the session: when #13 closed it, the App's log had a crash (logs.txt)\n",
  )
})

test('a session from before turtle kept the language of its intent has its report in Chinese; one with no intent has it in the language of its findings: Chinese where one has Chinese in it, English otherwise (report-english)', () => {
  const lines = [line('open'), verdict(1, 'holds', 'Next stays disabled')]
  const { intent } = SESSION
  const zh: Session = { ...SESSION, intent: { ...intent!, language: 'zh' } }
  assert.equal(written(SESSION, lines, CWD), written(zh, lines, CWD))
  assert.match(written(SESSION, lines, CWD)!, /^# 验收：APP-REG-I01\n/)

  const plain: Session = { ...SESSION, intent: undefined }
  const found = (title: string, reason?: string) =>
    line('finding', { finding: { title, ...(reason !== undefined && { reason }) } })
  const english = written(plain, [line('open'), act('await x'), found('the badge stays')], CWD)!
  assert.match(english, /^# Acceptance: session abc123\n/)
  assert.match(english, /\n- Scenario: `scenarios\/reg\.json`\n/)
  assert.match(
    english,
    /\n## Findings\n\n### F1\. the badge stays\n\n- #2 \d\d:\d\d:\d\d `await x`\n/,
  )
  assert.match(english, /\n## Reminders\n\nNone\n$/)
  assert.deepEqual(chineseIn(english), [])
  for (const one of [found('红点还在'), found('the badge stays', '聊天读完后还在')]) {
    const report = written(plain, [line('open'), found('a crash'), one], CWD)!
    assert.match(report, /^# 验收：会话 abc123\n/)
  }
})
