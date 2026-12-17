// Triage (A§5.7) on evidence a failed step left, all of it synthetic: text trees shaped as toText()
// writes them, and one toText() wrote, from screens shaped as the device reports them; tunnel's
// exchanges; an App's log. Each rule has a case it decides and one it leaves to the next, and they
// are tried in order.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Writable } from 'node:stream'
import { test } from 'node:test'
import { main } from '../../src/cli.ts'
import type { Exchange } from '../../src/contracts.ts'
import { toText } from '../../src/engine/tree.ts'
import type { ViewNode } from '../../src/engine/types.ts'
import type { ErrorCode } from '../../src/errors.ts'
import type { CaseFailure } from '../../src/evidence.ts'
import type { CaseEntry, RunRecord } from '../../src/report/reporter.ts'
import { junitXml, prComment } from '../../src/report/outputs.ts'
import {
  type Category,
  exitCodeOf,
  networkExpect,
  type Platform,
  type Triage,
  triage as triageIn,
} from '../../src/report/triage.ts'
import { chineseIn, textsIn } from '../support/english.ts'

/** A text tree from its lines, each numbered #n in order as toText() does */
const tree = (...lines: string[]) =>
  lines.map((line, i) => line.replace(/^(\s*)/, `$1#n${i + 1} `)).join('\n')

const STATUS_BAR = [
  'framelayout id=status_bar_container (0,0,1080,74)',
  '  textview "9:41" id=clock (42,45,104,29)',
]

/** The App's page: a title, a button, and two tabs whose titles have one id */
const HOME = [
  'linearlayout id=action_bar_root (0,0,1080,2400)',
  '  framelayout id=content (0,0,1080,2400)',
  '    textview "Home" id=title (42,97,338,79)',
  '    button "Button A" id=next_button clickable (240,1000,300,157)',
  '    viewgroup id=tab_home clickable (0,2200,540,128)',
  '      textview "Home" id=tab_title (110,2295,139,33)',
  '    viewgroup id=tab_delta clickable (540,2200,540,128)',
  '      textview "Delta" id=tab_title (650,2295,139,33)',
]

/** A dialog in a window of its own, which floats with a margin on each side: the App's window is
 *  not read while it is up */
const RATE_DIALOG = [
  'framelayout id=content (120,753,840,963)',
  '  linearlayout id=rate_dialog (126,761,828,947)',
  '    textview "Enjoying Demo?" id=dialog_title (168,1055,744,79)',
  '    textview "Tell us what you think." id=dialog_text (168,1155,744,212)',
  '    textview "Rate now" id=positive clickable (168,1409,744,121)',
  '    textview "Not now" id=negative clickable (168,1551,744,115)',
]

/** A system dialog as Compose draws it: floating, and no id inside its window */
const DELETE_DIALOG = [
  'framelayout id=content (81,987,917,494)',
  '  textview "Delete draft?" (144,1050,328,84)',
  '  textview "This cannot be undone." (144,1176,706,53)',
  '  view clickable (565,1293,197,126)',
  '    textview "Cancel" (597,1324,133,63)',
  '  view clickable (783,1293,152,126)',
  '    textview "Delete" (830,1324,58,63)',
]

/** A Compose bottom sheet: the whole screen, the scrim above it a clickable view with no text */
const SHEET = [
  'framelayout id=content (0,0,1080,2400)',
  '  view label="Close sheet" clickable (0,0,1080,1444)',
  '  textview "Turn on notifications" (63,1533,665,158)',
  '  textview "Never miss a match." (63,1759,954,106)',
  '  view clickable (63,1970,954,131)',
  '    textview "Turn on" (420,2009,241,53)',
  '  view clickable (63,2143,954,131)',
  '    textview "Maybe later" (455,2182,171,53)',
]

/** Braze draws its in-app message in the App's own window, over the page */
const BRAZE = [
  'relativelayout id=com_braze_inappmessage_modal clickable focused (0,0,1080,2400)',
  '  textview "Summer sale" id=com_braze_inappmessage_modal_header (100,800,880,80)',
  '  button "Shop now" id=com_braze_inappmessage_modal_button_one clickable (100,1200,880,120)',
  ...HOME,
]

/** Another page of the App, which takes the whole screen: no dialog */
const PROFILE = [
  'linearlayout id=action_bar_root (0,0,1080,2400)',
  '  framelayout id=content (0,0,1080,2400)',
  '    textview "Profile" id=title (42,97,338,79)',
  '    view clickable (0,200,1080,600)',
  '      textview "Edit profile" (42,240,400,60)',
]

/** android.app.AlertDialog, as the App opens one of its own: the framework's ids, which every
 *  AlertDialog has, and a title the App chose */
const ALERT_DIALOG = [
  'framelayout id=content (42,980,996,440)',
  '  linearlayout id=parentPanel (42,980,996,440)',
  '    linearlayout id=topPanel (42,980,996,120)',
  '      textview "Delete draft?" id=alertTitle (108,1020,864,60)',
  '    framelayout id=contentPanel (42,1100,996,160)',
  '      textview "This cannot be undone." id=message (108,1120,864,53)',
  '    scrollview id=buttonPanel (42,1280,996,140)',
  '      button "Cancel" id=button2 clickable (600,1300,180,100)',
  '      button "Delete" id=button1 clickable (800,1300,180,100)',
]

/** The same AlertDialog in a Chinese App, which asks to delete the account */
const ALERT_DIALOG_ZH = [
  'framelayout id=content (42,980,996,440)',
  '  linearlayout id=parentPanel (42,980,996,440)',
  '    linearlayout id=topPanel (42,980,996,120)',
  '      textview "确定要删除账号吗？" id=alertTitle (108,1020,864,60)',
  '    framelayout id=contentPanel (42,1100,996,160)',
  '      textview "此操作无法撤销。" id=message (108,1120,864,53)',
  '    scrollview id=buttonPanel (42,1280,996,140)',
  '      button "取消" id=button2 clickable (600,1300,180,100)',
  '      button "删除" id=button1 clickable (800,1300,180,100)',
]

/** The system's dialog for an App that is not responding, as Android 15 draws it: the buttons have
 *  AOSP's aerr_ ids, which no language changes */
const ANR_DIALOG = [
  'framelayout id=content (70,1023,940,422)',
  '  linearlayout id=parentPanel (70,1023,940,422)',
  '    linearlayout id=topPanel (70,1023,940,110)',
  '      linearlayout id=title_template (70,1023,940,110)',
  '        textview "Demo isn\'t responding" id=alertTitle (133,1070,814,63)',
  '    framelayout id=customPanel (70,1133,940,312)',
  '      framelayout id=custom (70,1133,940,312)',
  '        button "Close app" id=aerr_close clickable (70,1172,940,126)',
  '        button "Wait" id=aerr_wait clickable (70,1298,940,126)',
]

/** A page with a picture across the top of it, clickable, and the page under it: no sheet */
const HERO = [
  'linearlayout id=action_bar_root (0,0,1080,2400)',
  '  framelayout id=content (0,0,1080,2400)',
  '    imageview id=hero clickable (0,0,1080,600)',
  '    textview "Find your match" id=title (42,640,996,79)',
  '    button "Get started" id=get_started clickable (42,2100,996,120)',
]

/** A page whose top is a map, clickable and wordless, with text alone under it: no sheet either */
const MAP = [
  'linearlayout id=action_bar_root (0,0,1080,2400)',
  '  framelayout id=content (0,0,1080,2400)',
  '    view id=map clickable (0,0,1080,1200)',
  '    textview "Nearby" id=title (42,1240,996,79)',
  '    textview "12 people within 5 km" (42,1340,996,53)',
]

/** The files a failed step left, in a directory of their own */
function stepDir(files: {
  before?: string[]
  after?: string[]
  net?: Partial<Exchange>[]
  logs?: string
  actions?: string[]
}): string {
  const dir = join(mkdtempSync(join(tmpdir(), 'turtle-triage-')), 'step-2')
  mkdirSync(dir)
  if (files.before) writeFileSync(join(dir, 'tree.before.txt'), `${tree(...files.before)}\n`)
  if (files.after) writeFileSync(join(dir, 'tree.after.txt'), `${tree(...files.after)}\n`)
  if (files.actions) writeFileSync(join(dir, 'action.log'), `${files.actions.join('\n')}\n`)
  if (files.net) {
    const lines = files.net.map((exchange) => `${JSON.stringify(exchange)}\n`)
    writeFileSync(join(dir, 'net.jsonl'), lines.join(''))
  }
  if (files.logs !== undefined) writeFileSync(join(dir, 'logs.txt'), files.logs)
  return dir
}

type Failure = CaseFailure & { expect: string | null }

/** A screen matcher that found nothing */
const notFound = (locator: string, more: Partial<Failure> = {}): Failure => ({
  step: 2,
  code: 'ASSERTION_FAILED',
  message: `expect(screen.${locator}).toBeVisible(): nothing matched after 5000 ms`,
  tier0: {
    kind: 'not-found',
    matcher: 'toBeVisible',
    expected: 'visible',
    actual: null,
    locator,
    elapsed: 5_003,
  },
  expect: '底部出现 Delta 标签',
  ...more,
})

/** A screen matcher that read other text */
const MISMATCH: Failure = {
  step: 2,
  code: 'ASSERTION_FAILED',
  message: `expect(screen.getByTestId('title')).toHaveText('Alpha'): got "Beta" after 5000 ms`,
  tier0: {
    kind: 'mismatch',
    matcher: 'toHaveText',
    expected: 'Alpha',
    actual: 'Beta',
    locator: "getByTestId('title')",
    elapsed: 5_004,
  },
  expect: '详情页标题是 "Alpha"',
}

/** An exchange in tunnel's log as net.jsonl keeps it */
const exchange = (
  seq: number,
  key: string,
  status: number,
  more: Partial<Exchange> = {},
): Partial<Exchange> => {
  const [method, rest] = key.split(':') as [string, string]
  const host = rest.slice(0, rest.indexOf('/'))
  const path = rest.slice(rest.indexOf('/'))
  return {
    seq,
    request: {
      method,
      host,
      path,
      query: {},
      url: `https://${host}${path}`,
      headers: {},
      body: null,
      body_encoding: null,
    },
    response: { status, headers: {}, body: null, body_encoding: null },
    matched_by: null,
    mode: 'replay',
    unmatched: false,
    ...more,
  }
}

/** What replay answers for what nothing was recorded for */
const unmatched = (seq: number, key: string) =>
  exchange(seq, key, 404, {
    response: {
      status: 404,
      headers: { 'x-tunnel-unmatched': '1' },
      body: { detail: `no rule or recording for ${key}`, key },
      body_encoding: 'json',
    },
    unmatched: true,
  })

/** What tunnel answers when it cannot reach the server a request is for */
const unreachable = (seq: number, key: string) => {
  const host = key.slice(key.indexOf(':') + 1, key.indexOf('/'))
  return exchange(seq, key, 502, {
    response: {
      status: 502,
      headers: {},
      body: { detail: `Could not reach https://${host}: connect ECONNREFUSED 127.0.0.1:9` },
      body_encoding: 'json',
    },
    matched_by: `${key.slice(0, key.indexOf(':'))}:${host}/*`,
    mode: 'passthrough',
  })
}

/** The App's poll that replay never has an answer for, in every step */
const POLL = unmatched(7, 'GET:api.example.test/poll/token')

const CRASH = [
  '11-10 01:30:00.100  4242  4242 D Demo: tapped',
  '11-10 01:30:00.200  4242  4242 E AndroidRuntime: FATAL EXCEPTION: main',
  '11-10 01:30:00.200  4242  4242 E AndroidRuntime: Process: com.example.app, PID: 4242',
  '11-10 01:30:00.200  4242  4242 E AndroidRuntime: java.lang.IllegalStateException: synthetic crash',
  '11-10 01:30:00.200  4242  4242 E AndroidRuntime: \tat com.example.app.Main.onCreate(Main.kt:1)',
  '',
].join('\n')

/** A native crash, as bionic logs it from the process that dies */
const NATIVE_CRASH = [
  '11-10 01:30:00.100  4242  4242 D Demo: tapped',
  '11-10 01:30:00.300  4242  4250 F libc    : Fatal signal 11 (SIGSEGV), code 1 (SEGV_MAPERR), fault addr 0x0 in tid 4250 (RenderThread), pid 4242 (com.example.app)',
  '',
].join('\n')

/** Mobilewright's launchApp, as an App that does not come to the foreground fails it */
const NOT_IN_FRONT: Failure = {
  step: 1,
  code: null,
  message: 'launchApp: timed out waiting for "com.example.app" to be in foreground',
  expect: '底部出现 Tab One 标签',
}

/** Triage in Chinese, which these tests read, and of the same failure in English, which says as
 *  much: one category, one code and one patch, its comment aside, with no Chinese but what the
 *  failure and the trees have (report-english) */
function triage(
  failure: Failure,
  stepDir: string | undefined,
  platform: Platform = 'android',
): Triage {
  const zh = triageIn(failure, stepDir, platform, 'zh')
  const en = triageIn(failure, stepDir, platform, 'en')
  const was = (patch: string | null) => patch?.replace(/^\/\/ (原来：|was: )/, '// ') ?? null
  assert.deepEqual([en.category, en.code, was(en.patch)], [zh.category, zh.code, was(zh.patch)])
  const trees = ['tree.before.txt', 'tree.after.txt']
    .map((name) => join(stepDir ?? '', name))
    .flatMap((path) => (stepDir && existsSync(path) ? readFileSync(path, 'utf8') : []))
  const given = [
    ...textsIn(failure),
    ...trees.flatMap((text) => text.match(/"(?:[^"\\]|\\.)*"/g) ?? []),
  ]
  assert.deepEqual(chineseIn(en.reason, given), [], en.reason)
  assert.deepEqual(chineseIn(en.patch ?? '', given), [], en.patch ?? '')
  return zh
}

const category = (result: Triage) => result.category

test('a failure code of the environment is the environment, by run.json', () => {
  for (const code of ['DEVICE_NOT_READY', 'TUNNEL_UNREACHABLE', 'UNMATCHED_REQUEST'] as const) {
    const result = triage(
      { step: 1, code, message: 'RPC call "device.dump" timed out', expect: null },
      undefined,
    )
    assert.equal(result.category, 'environment', code)
    assert.equal(result.code, code)
    assert.match(result.reason, new RegExp(`${code}.*run\\.json`))
  }
  const plain = triage({ step: 1, code: null, message: 'boom', expect: null }, undefined)
  assert.equal(plain.category, 'undecided')
  assert.equal(plain.code, undefined)
})

test("on a real iPhone, the App's process gone is the App's failure, its log's last line says: with a crash report APP_CRASHED, whatever failed with it; with none, killed, the reason says so and not that the App went to the background, nor that the device failed or the App hangs, which an App gone has a call end with as well (ios-real-device, S2 of the review)", () => {
  const behind = { ...MISMATCH, bundleId: 'com.example.app', foreground: 'com.apple.springboard' }
  const lines = (last: string) => `12-17 17:12:14.100 42 42 I Example: cart saved\n${last}\n`
  const by = '12-17 17:12:15.999 42 42 F turtle: com.example.app'
  const crashed = lines(`${by} crashed: crash report Example-2026-12-17-171215.ips`)
  const killed = lines(`${by} is not running, and iOS has no crash report of it`)

  const crash = triage(behind, stepDir({ logs: crashed }), 'ios')
  assert.deepEqual([crash.category, crash.code], ['app', 'APP_CRASHED'])
  assert.match(crash.reason, /崩溃报告 Example-2026-12-17-171215\.ips/)
  const english = (logs: string) => triageIn(behind, stepDir({ logs }), 'ios', 'en').reason
  assert.match(
    english(crashed),
    /^The App crashed: logs\.txt has crash report Example-2026-12-17-171215\.ips/,
  )

  const gone = triage(behind, stepDir({ logs: killed }), 'ios')
  assert.deepEqual([gone.category, gone.code], ['app', undefined])
  assert.match(gone.reason, /^App 的进程没了，iOS 没有留下它的崩溃报告.*logs\.txt$/)
  assert.match(
    english(killed),
    /^The App's process is gone, and iOS left no crash report of it: .*logs\.txt$/,
  )

  // A case whose time was up, which did not wait for a report: not that there is none
  const cut = lines(`${by} is not running: turtle did not wait for a crash report of it`)
  const early = triage(behind, stepDir({ logs: cut }), 'ios')
  assert.equal(early.category, 'app')
  assert.match(early.reason, /^App 的进程没了，用例的时间到了，没有等 iOS 写崩溃报告.*logs\.txt$/)
  assert.match(
    english(cut),
    /^The App's process is gone, and the case's time ran out before iOS wrote a crash report, .*logs\.txt$/,
  )

  const late = 'com.example.app did not come to the foreground in 30 s: com.apple.springboard was'
  for (const [code, message] of [
    ['DEVICE_NOT_READY', late],
    ['APP_NOT_RESPONDING', "mobilecli's agent took the call and did not answer in time"],
    [null, 'RPC call "device.dump" timed out'],
    [null, 'launchApp: timed out waiting for "com.example.app" to be in foreground'],
  ] as const) {
    const said = triage({ ...behind, code, message }, stepDir({ logs: killed }), 'ios')
    assert.deepEqual([said.category, said.code], ['app', undefined], message)
    assert.match(said.reason, /^App 的进程没了/)
  }
})

test('on a real iPhone whose log says that it did not answer, its cable out say, a call the agent did not answer is the device, not an App that hangs, though logs.txt has what was heard till then (S2 and R3 of the review)', () => {
  const logs =
    '12-17 17:12:14.100 42 42 I Example: cart saved\n12-17 17:12:14.100 42 42 W turtle: the iPhone did not answer, so whether com.example.app still runs is not known\n'
  const message = "mobilecli's agent took the call and did not answer in time"
  const said = triage(
    { ...MISMATCH, code: 'APP_NOT_RESPONDING', message },
    stepDir({ logs }),
    'ios',
  )
  assert.deepEqual([said.category, said.code], ['environment', 'DEVICE_NOT_READY'])
  assert.match(said.reason, /iPhone 也没有应答/)
  const english = triageIn(
    { ...MISMATCH, code: 'APP_NOT_RESPONDING', message },
    stepDir({ logs }),
    'ios',
    'en',
  ).reason
  assert.equal(
    english,
    `The device's agent timed out, and logs.txt says the iPhone did not answer either: the device may be offline. APP_NOT_RESPONDING (run.json): ${message}`,
  )
})

test('a request\'s "md 期望" is the one item of the network expectations naming its method and path, a * of the key any one part; none where no item or several do, or the request is named by its seq (triage-net-expect-text)', () => {
  const expectations = [
    '- POST /orders is sent with address.city equal to "Portland" in the body',
    '- PUT /cart/items/{id} is sent with quantity equal to 2',
    '  in the body',
    '- GET /v2/feed is answered with 200',
    '- GET /v2/feed/more is not sent',
  ].join('\n')
  const of = (locator: string) => networkExpect(expectations, locator)

  assert.equal(
    of("net.request('POST:api.example.test/orders')"),
    'POST /orders is sent with address.city equal to "Portland" in the body',
  )
  assert.equal(
    of("net.requests({ body: { quantity: 2 }, key: 'PUT:/cart/items/*' })"),
    'PUT /cart/items/{id} is sent with quantity equal to 2 in the body',
  )
  // /v2/feed is not /v2/feed/more, nor /orders /v2/orders
  assert.equal(of("net.request('GET:/v2/feed')"), 'GET /v2/feed is answered with 200')
  assert.equal(of("net.request('GET:/orders')"), null)
  assert.equal(networkExpect('- GET /v2/orders is sent', "net.request('GET:/orders')"), null)
  assert.equal(of("net.request('DELETE:/v2/profile')"), null)
  assert.equal(of("net.request('GET:/v2/*')"), 'GET /v2/feed is answered with 200')
  assert.equal(
    networkExpect(
      '- GET /v2/feed is sent\n- GET /v2/feed is answered with 200',
      "net.request('GET:/v2/feed')",
    ),
    null,
  )
  assert.equal(of('net.request(12)'), null)
  assert.equal(networkExpect(null, "net.request('POST:/orders')"), null)
})

test("a network matcher whose request nothing answered, no rule and no recording, is the environment; the App's other unmatched requests in the step decide nothing", () => {
  const status: Failure = {
    step: 2,
    code: 'ASSERTION_FAILED',
    message: "expect(net.request('GET:/v2/feed')).toHaveStatus(200): got 404 after 5000 ms",
    tier0: {
      kind: 'mismatch',
      matcher: 'toHaveStatus',
      expected: 200,
      actual: 404,
      locator: "net.request('GET:/v2/feed')",
      elapsed: 5_002,
    },
    expect: '首页的推荐流加载出来',
  }
  const feed = unmatched(12, 'GET:api.example.test/v2/feed')

  const missing = triage(
    status,
    stepDir({ net: [POLL, exchange(11, 'GET:api.example.test/v2/feed', 200), feed] }),
  )
  assert.equal(missing.category, 'environment')
  assert.equal(missing.code, 'UNMATCHED_REQUEST')
  assert.match(missing.reason, /GET api\.example\.test\/v2\/feed（seq 12）/)
  assert.match(missing.reason, /net\.jsonl/)

  // The newest of the requests the key matches is the one read: here it was answered
  const answered = triage(
    status,
    stepDir({ net: [feed, exchange(13, 'GET:api.example.test/v2/feed', 404)] }),
  )
  assert.equal(answered.category, 'undecided')

  // The poll nothing answers is in every step: a screen that failed is not about it
  assert.equal(category(triage(MISMATCH, stepDir({ net: [POLL] }))), 'undecided')
})

test('tunnel failing to reach a server is the environment, whichever rule sent the request on, with the hosts it could not reach; a 502 the server gave is not', () => {
  const result = triage(
    notFound("getByTestId('tab_delta')"),
    stepDir({
      after: [...STATUS_BAR, ...RATE_DIALOG],
      net: [
        POLL,
        unreachable(8, 'GET:api.example.test/v2/feed'),
        unreachable(9, 'POST:api.example.test/v2/events'),
        unreachable(10, 'GET:cdn.example.test/img/1.png'),
        exchange(11, 'GET:sdk.example.test/v1/config', 200),
      ],
    }),
  )
  assert.equal(result.category, 'environment')
  assert.equal(result.code, 'TUNNEL_UNREACHABLE')
  assert.match(result.reason, /api\.example\.test、cdn\.example\.test/)
  assert.match(result.reason, /3 个请求回了 502 "Could not reach"（net\.jsonl）/)

  const gateway = exchange(8, 'GET:api.example.test/v2/feed', 502, {
    response: {
      status: 502,
      headers: {},
      body: '<html>Bad Gateway</html>',
      body_encoding: 'text',
    },
  })
  assert.notEqual(category(triage(MISMATCH, stepDir({ net: [gateway] }))), 'environment')
})

test("a crash in the App's log is the App's, APP_CRASHED, which CI does not retry (A§7.7): with the exception it died of, or a native crash's signal", () => {
  const result = triage(MISMATCH, stepDir({ logs: CRASH }))
  assert.equal(result.category, 'app')
  assert.equal(result.code, 'APP_CRASHED')
  assert.match(result.reason, /logs\.txt/)
  assert.match(result.reason, /java\.lang\.IllegalStateException: synthetic crash/)

  const native = triage(MISMATCH, stepDir({ logs: NATIVE_CRASH }))
  assert.deepEqual([native.category, native.code], ['app', 'APP_CRASHED'])
  assert.match(native.reason, /Fatal signal 11 \(SIGSEGV\), code 1 \(SEGV_MAPERR\)/)

  const quiet = triage(
    MISMATCH,
    stepDir({ logs: '11-10 01:30:00.100  4242  4242 D Demo: tapped\n' }),
  )
  assert.equal(quiet.category, 'undecided')
})

test("another App in the foreground as the step failed is the App's; with a crash in the log, the crash is why", () => {
  const launcher = { ...MISMATCH, bundleId: 'com.example.app', foreground: 'com.example.launcher' }

  const left = triage(launcher, stepDir({}))
  assert.equal(left.category, 'app')
  assert.match(left.reason, /com\.example\.launcher.*com\.example\.app.*run\.json/)

  const crashed = triage(launcher, stepDir({ logs: CRASH }))
  assert.equal(crashed.category, 'app')
  assert.match(crashed.reason, /IllegalStateException/)

  const own = { ...MISMATCH, bundleId: 'com.example.app', foreground: 'com.example.app' }
  assert.equal(category(triage(own, stepDir({}))), 'undecided')
  // A device that did not say which App was in front says nothing of it
  assert.equal(
    category(triage({ ...MISMATCH, bundleId: 'com.example.app' }, stepDir({}))),
    'undecided',
  )
})

/** A node as mobilecli reports it: Android's type and resource id, each with its package */
const view = (
  type: string,
  [x, y, width, height]: [number, number, number, number],
  more: Partial<ViewNode>,
  children: ViewNode[] = [],
): ViewNode => ({
  type: `android.widget.${type}`,
  isVisible: true,
  isEnabled: true,
  bounds: { x, y, width, height },
  children,
  ...more,
})

/** An id of the permission controller's, the package that draws the prompt */
const granter = (id: string) => `com.google.android.permissioncontroller:id/${id}`

/** Android 13's prompt for the permission to notify, which an App asks for as it starts: a window
 *  of the permission controller's, in the App's task, floating in front of the App's */
const PERMISSION_PROMPT: ViewNode[] = [
  view(
    'FrameLayout',
    [0, 0, 1080, 74],
    { identifier: 'com.android.systemui:id/status_bar_container' },
    [
      view('TextView', [42, 45, 104, 29], {
        identifier: 'com.android.systemui:id/clock',
        text: '9:41',
      }),
    ],
  ),
  view('FrameLayout', [63, 875, 954, 650], { identifier: 'android:id/content' }, [
    view('LinearLayout', [63, 875, 954, 650], { identifier: granter('grant_dialog') }, [
      view('ImageView', [498, 938, 84, 84], { identifier: granter('permission_icon') }),
      view('TextView', [126, 1064, 828, 118], {
        identifier: granter('permission_message'),
        text: 'Allow Demo to send you notifications?',
      }),
      view('Button', [126, 1245, 828, 126], {
        identifier: granter('permission_allow_button'),
        text: 'Allow',
        raw: { clickable: true },
      }),
      view('Button', [126, 1392, 828, 126], {
        identifier: granter('permission_deny_button'),
        text: "Don't allow",
        raw: { clickable: true },
      }),
    ]),
  ]),
]

/** action.log's lines, as evidence.ts writes them: the step's md sentence, each call with when it
 *  started in the step, how long it took and how it went, and the reads */
const STEP = '2. 打开 App，点底部的 "Delta"'
const LAUNCH = "  +0.000s    8.215s  ok      app.launch({ snapshot: 'logged-in' })"
const TAP = "  +0.000s    0.402s  ok      screen.getByTestId('tab_home').tap()"
const LIST_TWO =
  "  +8.216s   45.003s  failed  expect(screen.getByTestId('tab_delta')).toBeVisible()  ASSERTION_FAILED"
const READS = 'step 2: 53.221s, 90 reads in 41.002s'

/** A screen of Pond for iOS as captured (tests/fixtures/trees/SOURCES.md), as toText() writes it */
const iosScreen = (name: string): string =>
  `${toText(JSON.parse(readFileSync(new URL(`../fixtures/trees/ios/${name}.json`, import.meta.url), 'utf8')))}\n`

test("on iOS a dialog is an Alert, alone in the tree but for the status bar, its texts its StaticTexts' labels: one that came up in the step is the test's, and its entry taps its one button, as iOS has no BACK; Android's rules, of windows, do not see it (ios-ai-triage)", () => {
  const dir = stepDir({})
  writeFileSync(join(dir, 'tree.before.txt'), iosScreen('onboarding'))
  writeFileSync(join(dir, 'tree.after.txt'), iosScreen('guidelines-dialog'))
  const failure = notFound("getByTestId('onboarding_sign_in')", {
    expect: 'the title is "Sign in with phone"',
  })
  assert.deepEqual(triage(failure, dir, 'ios'), {
    category: 'test',
    reason:
      '这一步结束时屏幕上有一个开始时没有、登记表也没有处理的弹窗（tree.after.txt）：' +
      '标题 "Pond\'s guidelines"，正文 "Be kind in the comments, credit the maker when you share ' +
      'their work, and sell only what you made or own."，按钮 "Got it"',
    patch: [
      '{',
      "  name: 'onboarding-guidelines-dialog',",
      "  when: (s) => s.getByTestId('onboarding_guidelines_dialog'),",
      "  handle: (_, s) => s.getByTestId('onboarding_guidelines_ok').tap(),",
      '},',
    ].join('\n'),
  })
  assert.notEqual(triage(failure, dir).category, 'test')
})

test('on iOS an Alert of more than one button gets an entry that taps the one that says no, and none where none does: which of them it takes is not for triage to say (ios-ai-triage)', () => {
  const alert = (second: string) => [
    'alert id=photo_dialog (20,300,353,220)',
    '  statictext label="Remove this photo?" id=photo_dialog_title (48,330,200,22)',
    '  button label="Remove" id=photo_dialog_remove clickable (48,400,297,48)',
    `  button label="${second}" id=photo_dialog_second clickable (48,460,297,48)`,
  ]
  const failure = notFound("getByTestId('profile_name')")
  const cancel = triage(failure, stepDir({ after: alert('Cancel') }), 'ios')
  assert.equal(cancel.category, 'test')
  assert.match(
    cancel.patch!,
    /handle: \(_, s\) => s\.getByTestId\('photo_dialog_second'\)\.tap\(\)/,
  )
  const keep = triage(failure, stepDir({ after: alert('Keep it') }), 'ios')
  assert.equal(keep.category, 'test')
  assert.equal(keep.patch, null)
  assert.match(keep.reason, /标题 "Remove this photo\?"，按钮 "Remove"、"Keep it"/)
  // Its one button with no id, its label the page's too: found by its place among them
  const anonymous = triage(
    failure,
    stepDir({
      after: [
        'button label="OK" clickable (20,100,100,48)',
        'alert (20,300,353,220)',
        '  statictext label="Saved" (48,330,200,22)',
        '  button label="OK" clickable (48,400,297,48)',
      ],
    }),
    'ios',
  )
  assert.match(
    anonymous.patch!,
    /handle: \(_, s\) => s\.getByRole\('button', \{ name: 'OK' \}\)\.nth\(1\)\.tap\(\)/,
  )
})

test("on iOS the system's permission alert, alone in the tree, is a dialog the registry does not know, and its entry refuses: Don’t Allow, its apostrophe U+2019; it has no id, and is found by its title (camera-permission.json, over Edit profile)", () => {
  const dir = stepDir({})
  writeFileSync(join(dir, 'tree.before.txt'), iosScreen('me-menu'))
  writeFileSync(join(dir, 'tree.after.txt'), iosScreen('camera-permission'))
  const verdict = triage(notFound("getByTestId('edit_profile_photo')"), dir, 'ios')

  assert.equal(verdict.category, 'test')
  assert.match(verdict.reason, /标题 "“Pond” Would Like to Access the Camera"/)
  assert.equal(
    verdict.patch,
    [
      '{',
      "  name: 'pond-would-like-to-access-the-camera',",
      "  when: (s) => s.getByText('“Pond” Would Like to Access the Camera', { exact: true }),",
      "  handle: (_, s) => s.getByRole('button', { name: 'Don’t Allow' }).tap(),",
      '},',
    ].join('\n'),
  )
})

test("a permission prompt in front is a dialog, not the App gone, though its package is in front: the dialog rules decide, one that came up in the step being a dialog the registry does not know, as is one on the first screen a step read after it launched the App first; with no dialog on the screen, another App in front is the App's", () => {
  const prompted = {
    ...notFound("getByTestId('tab_delta')"),
    bundleId: 'com.example.app',
    foreground: 'com.google.android.permissioncontroller',
  }
  // The tree as the evidence writes it, by toText()
  const prompt = `${toText(PERMISSION_PROMPT)}\n`
  const unregistered = {
    category: 'test',
    reason:
      '这一步结束时屏幕上有一个开始时没有、登记表也没有处理的弹窗（tree.after.txt）：' +
      '标题 "Allow Demo to send you notifications?"，按钮 "Allow"、"Don\'t allow"',
    patch: [
      '{',
      "  name: 'grant-dialog',",
      "  when: (s) => s.getByTestId('grant_dialog'),",
      // Its Don't allow, which refuses as BACK did (ios-fixtures-pages)
      "  handle: (_, s) => s.getByTestId('permission_deny_button').tap(),",
      '},',
    ].join('\n'),
  }
  const dir = stepDir({ before: [...STATUS_BAR, ...HOME] })
  writeFileSync(join(dir, 'tree.after.txt'), prompt)
  assert.deepEqual(triage(prompted, dir), unregistered)

  /** A step whose first screen, and last, has the prompt on it */
  const prompts = (actions: string[]) => {
    const both = stepDir({ actions })
    writeFileSync(join(both, 'tree.before.txt'), prompt)
    writeFileSync(join(both, 'tree.after.txt'), prompt)
    return both
  }
  // A step that launched the App first read no screen before the launch, which replaced the one
  // the step started on: the prompt was up by its first read, and came up in the step
  assert.deepEqual(triage(prompted, prompts([STEP, LAUNCH, LIST_TWO, READS])), unregistered)
  // A step that read the screen before it launched the App, or did not launch it, started on it
  for (const actions of [
    [STEP, TAP, LIST_TWO, READS],
    [STEP, TAP, LAUNCH.replace('+0.000s', '+0.403s'), LIST_TWO, READS],
  ]) {
    assert.deepEqual(triage(prompted, prompts(actions)), {
      category: 'undecided',
      reason:
        "getByTestId('tab_delta') 没找到，tree.after.txt 里也没有相似的节点：可能是 App 删了它，也可能是 md 过时，由作者判断",
      patch: null,
    })
  }

  const left = triage(prompted, stepDir({ after: [...STATUS_BAR, ...HOME] }))
  assert.equal(left.category, 'app')
  assert.match(left.reason, /App 退到了后台/)
})

test("the system's dialog for an App that is not responding is APP_NOT_RESPONDING, which CI retries, and the one for an App that keeps stopping is APP_CRASHED, which it does not: both the App's, whatever failed with them, and never an entry for the registry, which would close every freeze and crash to come. The ANR dialog's own button, aerr_wait, tells it in any language, its English title without ids; a crash in the log is why before either", () => {
  const anr = (after: string[], failure: Failure = notFound("getByTestId('tab_delta')")) =>
    triage(failure, stepDir({ before: [...STATUS_BAR, ...HOME], after: [...STATUS_BAR, ...after] }))

  assert.deepEqual(anr(ANR_DIALOG), {
    category: 'app',
    reason:
      '这一步结束时屏幕上是系统报 App 无响应的弹窗（tree.after.txt）：' +
      '标题 "Demo isn\'t responding"，按钮 "Close app"、"Wait"；' +
      '可能是 App 卡住了，也可能是设备太慢，不要登记它：登记表关掉它，以后的卡死就都被藏起来了',
    patch: null,
    code: 'APP_NOT_RESPONDING',
  })
  const stopping = ANR_DIALOG.map((line) =>
    line
      .replace("isn't responding", 'keeps stopping')
      .replace('"Wait" id=aerr_wait', '"App info" id=aerr_app_info'),
  )
  assert.deepEqual(anr(stopping), {
    category: 'app',
    reason:
      '这一步结束时屏幕上是系统报 App 屡次停止运行的弹窗（tree.after.txt）：' +
      '标题 "Demo keeps stopping"，按钮 "Close app"、"App info"；' +
      'App 崩溃了，不要登记它：登记表关掉它，以后的崩溃就都被藏起来了',
    patch: null,
    code: 'APP_CRASHED',
  })
  const chinese = ANR_DIALOG.map((line) =>
    line
      .replace('"Demo isn\'t responding"', '"Demo 没有响应"')
      .replace('"Close app"', '"关闭应用"')
      .replace('"Wait"', '"等待"'),
  )
  const titled = ANR_DIALOG.map((line) => line.replace(/ id=aerr_\w+/, ''))
  const stoppingTitled = stopping.map((line) => line.replace(/ id=aerr_\w+/, ''))
  for (const [name, verdict, code] of [
    ['chinese', anr(chinese), 'APP_NOT_RESPONDING'],
    ['titled', anr(titled), 'APP_NOT_RESPONDING'],
    ['mismatch', anr(ANR_DIALOG, MISMATCH), 'APP_NOT_RESPONDING'],
    ['stopping, titled', anr(stoppingTitled), 'APP_CRASHED'],
    ['stopping, mismatch', anr(stopping, MISMATCH), 'APP_CRASHED'],
  ] as const) {
    assert.deepEqual([verdict.category, verdict.code, verdict.patch], ['app', code, null], name)
  }

  const crashed = triage(
    notFound("getByTestId('tab_delta')"),
    stepDir({ after: [...STATUS_BAR, ...ANR_DIALOG], logs: CRASH }),
  )
  assert.equal(crashed.code, 'APP_CRASHED')
  assert.match(crashed.reason, /logs\.txt 里有 FATAL EXCEPTION/)
})

test("a 5xx the real backend answered is the App's; one a scenario's rule answered is the case's own doing, and one replay took from a recording was there before the case ran", () => {
  const backend = triage(
    MISMATCH,
    stepDir({
      net: [POLL, exchange(9, 'GET:api.example.test/v2/feed', 503, { mode: 'passthrough' })],
    }),
  )
  assert.equal(backend.category, 'app')
  assert.match(backend.reason, /GET api\.example\.test\/v2\/feed 回了 503/)
  assert.match(backend.reason, /seq 9/)

  const scenario = exchange(9, 'GET:api.example.test/v2/feed', 500, {
    matched_by: 'GET:api.example.test/v2/feed',
    mode: 'json',
  })
  assert.equal(category(triage(MISMATCH, stepDir({ net: [scenario] }))), 'undecided')
  // No rule, and the global mode is replay: the recording had the 503
  const recorded = exchange(9, 'GET:api.example.test/v2/feed', 503)
  assert.equal(category(triage(MISMATCH, stepDir({ net: [recorded] }))), 'undecided')
})

test("a dialog that is on the screen as the step ends and was not as it started is the test's: its title, body and buttons, and an entry for the registry that gets rid of it", () => {
  const result = triage(
    notFound("getByTestId('tab_delta')"),
    stepDir({ before: [...STATUS_BAR, ...HOME], after: [...STATUS_BAR, ...RATE_DIALOG] }),
  )

  assert.deepEqual(result, {
    category: 'test',
    reason:
      '这一步结束时屏幕上有一个开始时没有、登记表也没有处理的弹窗（tree.after.txt）：' +
      '标题 "Enjoying Demo?"，正文 "Tell us what you think."，按钮 "Rate now"、"Not now"',
    patch: [
      '{',
      "  name: 'rate-dialog',",
      "  when: (s) => s.getByTestId('rate_dialog'),",
      "  handle: (_, s) => s.getByTestId('negative').tap(),",
      '},',
    ].join('\n'),
  })
})

test("a floating window whose numbers change, an App's live counter, is the one the step started with, not a dialog that came up in it: digits do not tell one dialog from another", () => {
  /** A floating counter, its own window, as a debug build of an App may keep over every page */
  const counter = (requests: number, uptime: number) => [
    'framelayout id=dev_counter clickable (300,200,170,220)',
    `  textview "Requests ${requests}" (305,205,160,42)`,
    `  textview "Uptime ${uptime}s" (305,247,160,42)`,
  ]
  const failure = notFound("getByTestId('tab_delta')")
  const ticked = triage(
    failure,
    stepDir({
      before: [...STATUS_BAR, ...HOME, ...counter(14, 92)],
      after: [...STATUS_BAR, ...HOME, ...counter(15, 121)],
    }),
  )
  assert.doesNotMatch(ticked.reason, /开始时没有/)
  assert.equal(ticked.patch?.includes('dev-counter') ?? false, false)
  // One that was not there as the step started came up in it, whatever its numbers
  const came = triage(
    failure,
    stepDir({
      before: [...STATUS_BAR, ...HOME],
      after: [...STATUS_BAR, ...HOME, ...counter(15, 121)],
    }),
  )
  assert.match(came.reason, /开始时没有.*"Requests 15"/)
})

test('a dialog without ids is found by its window, which floats or holds a sheet under its scrim: the registry finds it by its title, and taps the button that turns it down by its role and name', () => {
  const system = triage(
    notFound("getByTestId('tab_delta')"),
    stepDir({ before: [...STATUS_BAR, ...HOME], after: [...STATUS_BAR, ...DELETE_DIALOG] }),
  )
  assert.equal(system.category, 'test')
  assert.match(
    system.reason,
    /标题 "Delete draft\?"，正文 "This cannot be undone\."，按钮 "Cancel"、"Delete"$/,
  )
  assert.equal(
    system.patch,
    [
      '{',
      "  name: 'delete-draft',",
      "  when: (s) => s.getByText('Delete draft?', { exact: true }),",
      "  handle: (_, s) => s.getByRole('button', { name: 'Cancel' }).tap(),",
      '},',
    ].join('\n'),
  )

  const sheet = triage(
    notFound("getByTestId('tab_delta')"),
    stepDir({ before: [...STATUS_BAR, ...HOME], after: [...STATUS_BAR, ...SHEET] }),
  )
  assert.equal(sheet.category, 'test')
  assert.match(
    sheet.reason,
    /标题 "Turn on notifications"，正文 "Never miss a match\."，按钮 "Turn on"、"Maybe later"$/,
  )
  assert.equal(
    sheet.patch,
    [
      '{',
      "  name: 'turn-on-notifications',",
      "  when: (s) => s.getByText('Turn on notifications', { exact: true }),",
      "  handle: (_, s) => s.getByRole('button', { name: 'Maybe later' }).tap(),",
      '},',
    ].join('\n'),
  )
})

test("Braze's in-app message is in the App's own window, found by its id; with no button that turns it down, BACK does", () => {
  const result = triage(
    notFound("getByTestId('tab_delta')"),
    stepDir({ before: [...STATUS_BAR, ...HOME], after: [...STATUS_BAR, ...BRAZE] }),
  )
  assert.equal(result.category, 'test')
  assert.match(result.reason, /标题 "Summer sale"，按钮 "Shop now"$/)
  assert.equal(
    result.patch,
    [
      '{',
      "  name: 'com-braze-inappmessage-modal',",
      "  when: (s) => s.getByTestId('com_braze_inappmessage_modal'),",
      "  handle: (_, s) => s.pressButton('BACK'),",
      '},',
    ].join('\n'),
  )
})

test('a dialog that was there as the step started, or a new page that takes the whole screen, is no dialog that came up', () => {
  const stayed = triage(
    notFound("getByTestId('tab_delta')"),
    stepDir({
      before: [...STATUS_BAR, ...RATE_DIALOG],
      after: [...STATUS_BAR, ...RATE_DIALOG],
    }),
  )
  assert.equal(stayed.category, 'undecided')

  const page = triage(
    notFound("getByTestId('tab_delta')"),
    stepDir({ before: [...STATUS_BAR, ...HOME], after: [...STATUS_BAR, ...PROFILE] }),
  )
  assert.equal(page.category, 'undecided')
})

test("a dialog the step opened itself, whose title is not what the locator looks for, is no interrupt to register: undecided, with the dialog's title and what the md expects; nor does a dialog decide a locator that found its element", () => {
  const dialog = { before: [...STATUS_BAR, ...HOME], after: [...STATUS_BAR, ...ALERT_DIALOG] }
  const reworded = triage(
    notFound("getByText('Delete this draft?')", { expect: '弹出 "Delete this draft?" 的确认框' }),
    stepDir(dialog),
  )
  assert.equal(reworded.category, 'undecided')
  assert.equal(reworded.patch, null)
  assert.match(reworded.reason, /getByText\('Delete this draft\?'\) 没找到/)
  assert.match(
    reworded.reason,
    /标题 "Delete draft\?"，正文 "This cannot be undone\."，按钮 "Cancel"、"Delete"/,
  )
  assert.match(reworded.reason, /md 期望 弹出 "Delete this draft\?" 的确认框/)
  assert.match(reworded.reason, /tree\.after\.txt/)

  // The id of a node in it, misspelt, is in it as well
  const misspelt = triage(notFound("getByTestId('alert_title')"), stepDir(dialog))
  assert.equal(misspelt.category, 'undecided')
  assert.equal(misspelt.patch, null)
  assert.match(misspelt.reason, /标题 "Delete draft\?"/)

  // A tap behind it, on the page it covers, is what a dialog gets in the way of
  const behind = triage(notFound("getByTestId('tab_delta')"), stepDir(dialog))
  assert.equal(behind.category, 'test')
  assert.match(behind.patch ?? '', /when: \(s\) => s\.getByTestId\('parentPanel'\)/)

  // An element found, with other text than expected, is in the dialog's window: not behind it
  const found = triage(MISMATCH, stepDir(dialog))
  assert.equal(found.category, 'undecided')
  assert.equal(found.patch, null)
  assert.match(found.reason, /屏幕上是 "Beta"/)
})

test('Chinese, with no spaces between its words, says the same thing as another text when the two have two characters in a row in common: a title the App reworded is undecided, and a dialog in front of what the step looks for is still the test', () => {
  const dialog = { before: [...STATUS_BAR, ...HOME], after: [...STATUS_BAR, ...ALERT_DIALOG_ZH] }

  const reworded = triage(
    notFound("getByText('删除这个账号？')", { expect: '弹出 "删除这个账号？" 的确认框' }),
    stepDir(dialog),
  )
  assert.deepEqual([reworded.category, reworded.patch], ['undecided', null])
  assert.match(reworded.reason, /标题 "确定要删除账号吗？"/)

  const behind = triage(notFound("getByText('第二页')"), stepDir(dialog))
  assert.equal(behind.category, 'test')
  assert.match(behind.patch ?? '', /when: \(s\) => s\.getByTestId\('parentPanel'\)/)
})

test("the commonest English words are no words in common: a locator's text that has only 'the' in common with a dialog looks for what is behind it, the test's, with the dialog's entry", () => {
  const rate = RATE_DIALOG.map((line) => line.replace('"Enjoying Demo?"', '"Rate the app"'))

  const result = triage(
    notFound("getByText('Show all of the results')"),
    stepDir({ before: [...STATUS_BAR, ...HOME], after: [...STATUS_BAR, ...rate] }),
  )

  assert.equal(result.category, 'test')
  assert.equal(
    result.patch,
    [
      '{',
      "  name: 'rate-dialog',",
      "  when: (s) => s.getByTestId('rate_dialog'),",
      "  handle: (_, s) => s.getByTestId('negative').tap(),",
      '},',
    ].join('\n'),
  )
})

test('a clickable picture across the top of a page, or a wordless clickable top with text alone under it, is no scrim: a scrim is no image, and what follows it has a button or a field', () => {
  const failure = notFound("getByTestId('tab_delta')")
  const hero = triage(
    failure,
    stepDir({ before: [...STATUS_BAR, ...HOME], after: [...STATUS_BAR, ...HERO] }),
  )
  assert.deepEqual([hero.category, hero.patch], ['undecided', null])

  const map = triage(
    failure,
    stepDir({ before: [...STATUS_BAR, ...HOME], after: [...STATUS_BAR, ...MAP] }),
  )
  assert.deepEqual([map.category, map.patch], ['undecided', null])

  // A sheet with a field and no button is a sheet all the same
  const field = triage(
    failure,
    stepDir({
      before: [...STATUS_BAR, ...HOME],
      after: [
        ...STATUS_BAR,
        'framelayout id=content (0,0,1080,2400)',
        '  view clickable (0,0,1080,1444)',
        '  textview "Enter the code" (63,1533,665,158)',
        '  edittext placeholder="Code" id=code clickable (63,1759,954,131)',
      ],
    }),
  )
  assert.equal(field.category, 'test')
  assert.match(field.patch ?? '', /name: 'code'/)
})

test("a step that read no screen, failing on a network matcher alone, has no tree to find a dialog in: the reason says so, and no entry comes of the step before's screen", () => {
  const status: Failure = {
    step: 2,
    code: 'ASSERTION_FAILED',
    message: "expect(net.request('GET:/v2/feed')).toHaveStatus(200): got 500 after 5000 ms",
    tier0: {
      kind: 'mismatch',
      matcher: 'toHaveStatus',
      expected: 200,
      actual: 500,
      locator: "net.request('GET:/v2/feed')",
      elapsed: 5_002,
    },
    expect: '首页的推荐流加载出来',
  }
  const scenario = exchange(9, 'GET:api.example.test/v2/feed', 500, {
    matched_by: 'GET:api.example.test/v2/feed',
    mode: 'json',
  })

  const result = triage(status, stepDir({ net: [POLL, scenario] }))

  assert.equal(result.category, 'undecided')
  assert.equal(result.patch, null)
  assert.match(result.reason, /请求 net\.request\('GET:\/v2\/feed'\) 实际是 500/)
  assert.match(result.reason, /这一步没有读过屏幕/)
})

test("a value in a reason has what nobody sees escaped, as the matcher's message has it: a mismatch that is only a U+FE0F says so", () => {
  const emoji: Failure = {
    ...MISMATCH,
    tier0: { ...MISMATCH.tier0!, expected: 'Button A', actual: 'Button A\uFE0F' },
  }
  const result = triage(emoji, undefined)
  assert.match(result.reason, /屏幕上是 "Button A\\uFE0F"/)
  assert.doesNotMatch(result.reason, /\uFE0F/)

  const dialog = triage(
    notFound("getByTestId('tab_delta')"),
    stepDir({
      before: [...STATUS_BAR, ...HOME],
      after: [
        ...STATUS_BAR,
        ...RATE_DIALOG.map((line) => line.replace('"Enjoying Demo?"', '"Enjoying Demo?\\u200B"')),
      ],
    }),
  )
  assert.match(dialog.reason, /标题 "Enjoying Demo\?\\u200B"/)
  assert.doesNotMatch(dialog.reason, /\u200B/)
})

test("STEP_MISMATCH and AMBIGUOUS_LOCATOR are the test's, by run.json", () => {
  for (const code of ['STEP_MISMATCH', 'AMBIGUOUS_LOCATOR'] as const) {
    const result = triage({ step: 2, code, message: 'synthetic', expect: null }, undefined)
    assert.equal(result.category, 'test', code)
    assert.match(result.reason, new RegExp(`${code}.*run\\.json`))
  }
})

test("a locator that found nothing, with a node on the screen that differs from what it looks for in case or space alone, is the test's: the locator for that node, in tree.ts's order", () => {
  const result = triage(
    notFound("getByText('delta')"),
    stepDir({ before: [...STATUS_BAR, ...HOME], after: [...STATUS_BAR, ...HOME] }),
  )

  assert.equal(result.category, 'test')
  assert.match(
    result.reason,
    /^getByText\('delta'\) 没找到，tree\.after\.txt 里有相似的节点 textview "Delta" id=tab_title（文字只差大小写或空白）$/,
  )
  // tab_title is on both tabs: the tab's id finds it
  assert.equal(
    result.patch,
    [
      "// 原来：screen.getByText('delta')",
      "screen.getByTestId('tab_delta').getByTestId('tab_title')",
    ].join('\n'),
  )
})

test("an id a few letters off is close, and so is text a letter or two off; an action that found nothing says what it looked for in case.json's data", () => {
  const id = triage(
    notFound("getByTestId('next_btn')"),
    stepDir({ after: [...STATUS_BAR, ...HOME] }),
  )
  assert.equal(id.category, 'test')
  assert.match(id.reason, /button "Button A" id=next_button clickable（id 的编辑距离是 3）$/)
  assert.equal(
    id.patch,
    "// 原来：screen.getByTestId('next_btn')\nscreen.getByTestId('next_button')",
  )

  const tap: Failure = {
    step: 2,
    code: 'ASSERTION_FAILED',
    message: "getByText('Hmoe').tap(): no matching element after 5000 ms",
    data: {
      kind: 'not-found',
      action: 'tap',
      locator: "getByText('Hmoe')",
      reason: 'Locator: no matching element found after 5000ms',
      elapsed: 5_001,
    },
    expect: null,
  }
  const text = triage(
    tap,
    stepDir({ after: [...STATUS_BAR, ...PROFILE, '    textview "Home page" (42,900,400,60)'] }),
  )
  assert.equal(text.category, 'undecided')
  const typo = triage(
    { ...tap, data: { ...tap.data, locator: "getByText('Prfile')" } },
    stepDir({ after: [...STATUS_BAR, ...PROFILE] }),
  )
  assert.equal(typo.category, 'test')
  assert.match(typo.reason, /textview "Profile" id=title（文字的编辑距离是 1）$/)
})

test('of the nodes alike, one of the role the locator asks for comes first', () => {
  const after = [
    ...STATUS_BAR,
    'linearlayout id=action_bar_root (0,0,1080,2400)',
    '  textview "Sign in" id=sign_in_hint (42,300,400,60)',
    '  button "sign in" id=sign_in clickable (42,600,400,120)',
  ]
  const result = triage(notFound("getByRole('button', { name: 'Sign In' })"), stepDir({ after }))
  assert.equal(result.category, 'test')
  assert.match(result.reason, /button "sign in" id=sign_in clickable/)
})

/** A settings page as Compose draws it: a label, and beside it the switch it names, a clickable
 *  view with no text, no name and no id. The tree says checked only when it is on, so this one,
 *  off, is a view like any other */
const SETTINGS = [
  'linearlayout id=action_bar_root (0,0,1080,2400)',
  '  framelayout id=content (0,0,1080,2400)',
  '    textview "Privacy" id=title (42,97,338,79)',
  '    textview "Show notices" id=notices_title (42,420,600,53)',
  '    view clickable (901,400,137,93)',
]

/** A matcher of the checked state that found nothing */
const notFoundChecked = (locator: string, matcher = 'toBeChecked'): Failure =>
  notFound(locator, {
    message: `expect(screen.${locator}).${matcher}(): nothing matched after 5000 ms`,
    tier0: {
      kind: 'not-found',
      matcher,
      expected: 'checked',
      actual: null,
      locator,
      elapsed: 5_003,
    },
    expect: '"Show notices" 的开关是开启状态',
  })

test('a locator for a role whose like on the screen is of another role gets no patch: undecided, with the node and why, since the control may have no name or id to find it by', () => {
  const result = triage(
    notFound("getByRole('switch', { name: 'Show notices' })"),
    stepDir({ after: [...STATUS_BAR, ...SETTINGS] }),
  )
  assert.deepEqual(result, {
    category: 'undecided',
    reason:
      "getByRole('switch', { name: 'Show notices' }) 没找到，tree.after.txt 里相似的节点 " +
      'textview "Show notices" id=notices_title（文字相同）不是 switch，不拿它当补丁：' +
      '要找的控件可能没有名字或 id，得 App 加 testID 才找得到，也可能是 App 删了它，由作者判断',
    patch: null,
  })
})

test('a matcher of the checked state, with or without .not, gets no patch for a node that cannot be told to be checkable: a label is no switch', () => {
  for (const matcher of ['toBeChecked', 'not.toBeChecked']) {
    const result = triage(
      notFoundChecked("getByTestId('notices_toggle')", matcher),
      stepDir({ after: [...STATUS_BAR, ...SETTINGS] }),
    )
    assert.equal(result.category, 'undecided', matcher)
    assert.equal(result.patch, null, matcher)
    assert.match(
      result.reason,
      /相似的节点 textview "Show notices" id=notices_title（id 的编辑距离是 3）看不出能勾选/,
    )
    assert.match(result.reason, new RegExp(`${matcher.replace('.', '\\.')} 读的是勾选状态`))
    assert.match(result.reason, /要找的控件可能没有名字或 id/)
  }
})

test('a node of the role the locator asks for still gets its patch, and a checkable role is checkable to a matcher of the checked state, on or off', () => {
  for (const state of ['', ' checked']) {
    const after = [
      ...STATUS_BAR,
      'linearlayout id=action_bar_root (0,0,1080,2400)',
      '  textview "Show notices" id=notices_title (42,420,600,53)',
      `  switch label="Show notices" id=notices_switch clickable${state} (901,400,137,93)`,
    ]
    const locator = "getByRole('switch', { name: 'Show Notices' })"
    const result = triage(notFoundChecked(locator), stepDir({ after }))
    assert.equal(result.category, 'test', state)
    assert.match(result.reason, /相似的节点 switch label="Show notices" id=notices_switch/)
    assert.equal(
      result.patch,
      `// 原来：screen.${locator}\nscreen.getByTestId('notices_switch')`,
      state,
    )
  }
})

test('a node the tree shows checked is checkable, whatever its role; off, a switch Compose draws is a plain view, and gets no patch', () => {
  const settings = (state: string) => [
    ...STATUS_BAR,
    ...SETTINGS.slice(0, -1),
    `    view id=notice_toggle clickable${state} (901,400,137,93)`,
  ]
  const failure = notFoundChecked("getByTestId('notices_toggle')")

  const on = triage(failure, stepDir({ after: settings(' checked') }))
  assert.equal(on.category, 'test')
  assert.equal(
    on.patch,
    "// 原来：screen.getByTestId('notices_toggle')\nscreen.getByTestId('notice_toggle')",
  )

  const off = triage(failure, stepDir({ after: settings('') }))
  assert.deepEqual([off.category, off.patch], ['undecided', null])
  assert.match(
    off.reason,
    /相似的节点 view id=notice_toggle clickable（id 的编辑距离是 1）看不出能勾选/,
  )
})

/** An action that found nothing, as case.json's data has it */
const actionNotFound = (locator: string, action: string): Failure => ({
  step: 2,
  code: 'ASSERTION_FAILED',
  message: `${locator}.${action}(): no matching element after 5000 ms`,
  data: {
    kind: 'not-found',
    action,
    locator,
    reason: 'Locator: no matching element found after 5000ms',
    elapsed: 5_001,
  },
  expect: null,
})

test("a role's name is what getByRole compares: a Compose button's is the text inside it, which makes the button like the target, and its patch taps the button", () => {
  const after = [
    ...STATUS_BAR,
    'linearlayout id=action_bar_root (0,0,1080,2400)',
    '  framelayout id=content (0,0,1080,2400)',
    '    view clickable (42,2032,996,126)',
    '      textview "Sign In" (457,2069,166,53)',
  ]
  const locator = "getByRole('button', { name: 'Sign in' })"
  const result = triage(actionNotFound(locator, 'tap'), stepDir({ after }))
  assert.deepEqual(result, {
    category: 'test',
    reason: `${locator} 没找到，tree.after.txt 里有相似的节点 view clickable（里面的文字只差大小写或空白）`,
    patch: `// 原来：screen.${locator}\nscreen.getByRole('button', { name: 'Sign In' })`,
  })
})

/** A form: a label above the field it names, whose hint is an example */
const SIGN_IN = [
  'linearlayout id=action_bar_root (0,0,1080,2400)',
  '  framelayout id=content (0,0,1080,2400)',
  '    textview "Email address" (42,300,600,53)',
  '    edittext placeholder="you@example.com" id=email clickable (42,360,996,131)',
]

test('fill and clear on a locator that found nothing get no patch for a node like it that is no text field: undecided, with why', () => {
  for (const action of ['fill', 'clear']) {
    const result = triage(
      actionNotFound("getByPlaceholder('Email address')", action),
      stepDir({ after: [...STATUS_BAR, ...SIGN_IN] }),
    )
    assert.deepEqual([result.category, result.patch], ['undecided', null], action)
    assert.match(
      result.reason,
      new RegExp(
        `相似的节点 textview "Email address"（文字相同）不是 textfield，而 ${action}\\(\\)`,
      ),
    )
  }
})

test('fill on a locator that found nothing gets a patch for a text field like it', () => {
  const locator = "getByPlaceholder('You@example.com')"
  const result = triage(
    actionNotFound(locator, 'fill'),
    stepDir({ after: [...STATUS_BAR, ...SIGN_IN] }),
  )
  assert.equal(result.category, 'test')
  assert.equal(result.patch, `// 原来：screen.${locator}\nscreen.getByTestId('email')`)
})

test('a locator that found nothing, and nothing like it on the screen, is undecided: the element may be gone from the App, or the md may be out of date', () => {
  const result = triage(
    notFound("getByTestId('settings_gear')"),
    stepDir({ after: [...STATUS_BAR, ...HOME] }),
  )
  assert.deepEqual(result, {
    category: 'undecided',
    reason:
      "getByTestId('settings_gear') 没找到，tree.after.txt 里也没有相似的节点：可能是 App 删了它，也可能是 md 过时，由作者判断",
    patch: null,
  })
})

test('an element that is there with other text than the md expects is undecided: what the screen shows, what the md expects, and the author decides', () => {
  const result = triage(MISMATCH, stepDir({ after: [...STATUS_BAR, ...HOME] }))
  assert.deepEqual(result, {
    category: 'undecided',
    reason:
      '屏幕上是 "Beta"，md 期望 详情页标题是 "Alpha"（toHaveText 比的是 "Alpha"，见 run.json 的 tier0），是 App 改了还是 md 过时，由作者判断',
    patch: null,
  })
})

test('the first rule that holds decides: a crash before the environment, the environment before the rest of the App, the App before the test', () => {
  const dialog = { before: [...STATUS_BAR, ...HOME], after: [...STATUS_BAR, ...RATE_DIALOG] }
  const down = [unreachable(8, 'GET:api.example.test/v2/feed')]
  const launcher = { ...MISMATCH, bundleId: 'com.example.app', foreground: 'com.example.launcher' }
  assert.equal(triage(MISMATCH, stepDir({ ...dialog, net: down, logs: CRASH })).code, 'APP_CRASHED')
  assert.equal(category(triage(launcher, stepDir({ ...dialog, net: down }))), 'environment')
  // A node like the one not found is the test's, on a screen with no dialog
  const like = { ...notFound("getByText('delta')"), bundleId: 'com.example.app' }
  const home = stepDir({ after: [...STATUS_BAR, ...HOME] })
  assert.equal(category(triage({ ...like, foreground: 'com.example.launcher' }, home)), 'app')
  assert.equal(category(triage({ ...like, foreground: 'com.example.app' }, home)), 'test')
})

test("an App that crashed is APP_CRASHED, however the device or the tunnel failed with it: the crash is why. One that did not come to the foreground without crashing is the device's, DEVICE_NOT_READY", () => {
  const device = {
    ...MISMATCH,
    code: 'DEVICE_NOT_READY' as const,
    message: 'WebSocket is not connected',
  }
  for (const failure of [device, NOT_IN_FRONT]) {
    const crashed = triage(failure, stepDir({ logs: CRASH }))
    assert.deepEqual([crashed.category, crashed.code], ['app', 'APP_CRASHED'], failure.message)
    assert.match(crashed.reason, /IllegalStateException/)
  }
  const down = [unreachable(8, 'GET:api.example.test/v2/feed')]
  assert.equal(triage(MISMATCH, stepDir({ net: down, logs: NATIVE_CRASH })).code, 'APP_CRASHED')

  const front = triage(
    NOT_IN_FRONT,
    stepDir({ logs: '11-10 01:30:00.100  4242  4242 D Demo: started\n' }),
  )
  assert.deepEqual([front.category, front.code], ['environment', 'DEVICE_NOT_READY'])
  assert.match(front.reason, /foreground/)
  assert.match(front.reason, /logs\.txt/)
  // A launch outside every step, which Playwright writes with the error's name first
  const outside = { ...NOT_IN_FRONT, step: null, message: `Error: ${NOT_IN_FRONT.message}` }
  assert.equal(triage(outside, undefined).code, 'DEVICE_NOT_READY')
})

test("mobilecli's agent timing out is the App's, APP_NOT_RESPONDING, where adb still read its log at the step's end: the device answered; with no log read it is the device's, DEVICE_NOT_READY; a crash in the log is APP_CRASHED", () => {
  const frozen: Failure = {
    step: 2,
    code: null,
    message:
      'RpcError: failed to tap on device emulator-5554: agent timed out on port 52821 after 10s',
    expect: null,
  }

  const app = triage(frozen, stepDir({ logs: '11-10 01:30:00.100  4242  4242 D Demo: started\n' }))
  const device = triage(frozen, stepDir({}))
  const outside = triage({ ...frozen, step: null }, undefined)

  assert.deepEqual([app.category, app.code], ['app', 'APP_NOT_RESPONDING'])
  assert.match(app.reason, /logs\.txt/)
  assert.deepEqual([device.category, device.code], ['environment', 'DEVICE_NOT_READY'])
  assert.equal(outside.code, 'DEVICE_NOT_READY')
  assert.equal(triage(frozen, stepDir({ logs: CRASH })).code, 'APP_CRASHED')
})

test("APP_NOT_RESPONDING in run.json, which turtle gives on iOS where the agent took a call and did not answer it in time, is the App's (ios-engine-tree)", () => {
  const frozen = triage(
    {
      step: 2,
      code: 'APP_NOT_RESPONDING',
      message:
        "the device's agent did not answer device.dump.ui in time, waiting on the App: the App is not responding, or the device is too slow for it",
      expect: null,
    },
    stepDir({}),
  )

  assert.deepEqual([frozen.category, frozen.code], ['app', 'APP_NOT_RESPONDING'])
  assert.match(frozen.reason, /APP_NOT_RESPONDING.*run\.json/)
})

test("a step that ended with the system's bars alone in its tree, a page that is loading say, is not put down to the App's having removed what was looked for: the triage says the tree has no node of the App's, that it may be loading or not the App, and to look at the screenshot; so does a failure no rule decides (stage 2, G3)", () => {
  const NAV_BAR = ['framelayout id=navigation_bar_frame (0,2274,1080,126)']
  const bare = stepDir({ before: [...STATUS_BAR, ...HOME], after: [...STATUS_BAR, ...NAV_BAR] })
  const said =
    '树里没有 App 的节点（tree.after.txt 只有系统栏）：App 可能还在加载，也可能屏幕上不是 App，看 screenshot.png'

  const found = triage(notFound("getByTestId('tab_delta')"), bare)
  assert.equal(found.category, 'undecided')
  assert.equal(found.reason, `getByTestId('tab_delta') 没找到，${said}`)
  assert.doesNotMatch(found.reason, /删了/)

  const other = triage(
    { step: 2, code: null, message: 'Error: something else', expect: null },
    stepDir({ after: STATUS_BAR }),
  )
  assert.equal(other.category, 'undecided')
  assert.ok(other.reason.endsWith(`由作者看证据；${said}`), other.reason)

  // An App's window, however short of the screen, is no bar: the rules go on as ever
  const page = triage(
    notFound("getByTestId('tab_delta')"),
    stepDir({ after: [...STATUS_BAR, 'framelayout id=content (0,74,1080,600)'] }),
  )
  assert.doesNotMatch(page.reason, /只有系统栏/)
})

// turtle triage: a run again, offline

/** A run's directory in `runs`, with run.json and its exit code, and a failure's evidence */
function runDirectory(
  runs: string,
  name: string,
  failure: NonNullable<CaseEntry['failure']>,
  exitCode = 1,
) {
  const runDir = join(runs, name)
  const dir = join('DEMO-002', 'android-emu')
  mkdirSync(join(runDir, dir, 'step-2'), { recursive: true })
  writeFileSync(join(runDir, dir, 'step-2', 'tree.before.txt'), tree(...STATUS_BAR, ...HOME))
  writeFileSync(join(runDir, dir, 'step-2', 'tree.after.txt'), tree(...STATUS_BAR, ...RATE_DIALOG))
  const entry: CaseEntry = {
    id: 'DEMO-002',
    title: '合成用例二',
    project: 'android-emu',
    device: 'Pixel_8_API_35',
    file: 'tests/DEMO-002.test.ts',
    result: 'failed',
    status: 'failed',
    durationMs: 18_300,
    steps: [{ n: 2, title: '点 "Alpha" 这一行', durationMs: 5_430, ok: false, interrupts: [] }],
    interrupts: 0,
    sync: 'synced',
    tsBehindMd: false,
    retries: 0,
    quarantined: null,
    failure,
    dir,
  }
  const run: RunRecord = {
    startedAt: '2026-11-10T08:00:00.000Z',
    durationMs: 84_210,
    runDir,
    config: { projects: ['android-emu'], workers: 1, timeouts: { case: 300_000 }, gate: 'strict' },
    devices: {},
    turtle: null,
    apps: {},
    selection: null,
    tunnel: null,
    cases: [entry],
    totals: { cases: 1, passed: 0, 'passed-by-ai': 0, failed: 1, skipped: 0 },
    errors: [],
    exitCode,
    ai: { calls: [], verdicts: 0, act: { live: 0, hit: 0, stale: 0 }, ms: 0 },
  }
  writeFileSync(join(runDir, 'run.json'), `${JSON.stringify(run, null, 2)}\n`)
  return runDir
}

/** A failure as an older turtle triaged it */
const STALE: NonNullable<CaseEntry['failure']> = {
  ...notFound("getByTestId('tab_delta')"),
  action: '点 "Alpha" 这一行',
  triage: { category: 'undecided', reason: 'an older rule', patch: null },
}

async function cli(argv: string[], cwd: string) {
  let out = ''
  let err = ''
  const sink = (keep: (text: string) => void) =>
    new Writable({
      write(chunk, _encoding, callback) {
        keep(String(chunk))
        callback()
      },
    })
  const code = await main(
    argv,
    { stdout: sink((t) => (out += t)), stderr: sink((t) => (err += t)) },
    { cwd },
  )
  return { code, out, err }
}

/** A project: turtle.config.ts as defineConfig returns it, as far as turtle triage reads it, with
 *  its runs in `runs` */
function project(runs = 'runs'): string {
  const root = mkdtempSync(join(tmpdir(), 'turtle-triage-run-'))
  writeFileSync(join(root, 'package.json'), '{ "type": "module" }\n')
  const config = { metadata: { turtle: { runs: join(root, runs) } } }
  writeFileSync(join(root, 'turtle.config.ts'), `export default ${JSON.stringify(config)}\n`)
  return root
}

const runJson = (runDir: string) =>
  JSON.parse(readFileSync(join(runDir, 'run.json'), 'utf8')) as RunRecord

test("turtle triage <run> triages each failure again from the evidence alone: run.json's failures get it, and trace.md is written again with it", async () => {
  const root = project()
  const runDir = runDirectory(join(root, 'runs'), '2026-11-10T08-00-00', STALE)

  const { code, out } = await cli(['triage', join('runs', '2026-11-10T08-00-00')], root)

  assert.equal(code, 0)
  const run = JSON.parse(readFileSync(join(runDir, 'run.json'), 'utf8')) as RunRecord
  assert.equal(run.cases[0]?.failure?.triage.category, 'test')
  assert.match(run.cases[0]?.failure?.triage.patch ?? '', /name: 'rate-dialog'/)
  // Triage does not run it again, and its exit code follows what triage now makes of it: its one
  // failure the case's own, 6 (stage 2)
  assert.equal(run.exitCode, 6)
  const trace = readFileSync(join(runDir, 'trace.md'), 'utf8')
  assert.match(trace, /^- 分类：测试。这一步结束时屏幕上有一个开始时没有/m)
  assert.match(trace, /### 建议补丁\n\n```ts\n\{\n {2}name: 'rate-dialog',/)
  assert.match(out, /^DEMO-002 android-emu step 2: test$/m)
  assert.match(out, /trace\.md: runs\/2026-11-10T08-00-00\/trace\.md$/m)
  // And what the run hands on, from the new run.json (stage 2)
  assert.equal(readFileSync(join(runDir, 'pr-comment.md'), 'utf8'), prComment(run))
  assert.equal(readFileSync(join(runDir, 'junit.xml'), 'utf8'), junitXml(run))
})

test("turtle triage writes each failure in its case's language, which run.json has: English for en, in run.json and on the console; Chinese for a run.json from before turtle kept one, as it was written then (report-english)", async () => {
  const root = project()
  const failure = { ...STALE, expect: 'the Delta tab is shown at the bottom' }
  const runDir = runDirectory(join(root, 'runs'), 'a', failure)
  const old = await cli(['triage', join('runs', 'a')], root)
  assert.match(old.out, /这一步结束时屏幕上有一个开始时没有/)
  assert.equal('language' in runJson(runDir).cases[0]!, false)

  const run = runJson(runDir)
  run.cases[0]!.language = 'en'
  writeFileSync(join(runDir, 'run.json'), JSON.stringify(run))
  const { out } = await cli(['triage', join('runs', 'a')], root)

  const { reason } = runJson(runDir).cases[0]!.failure!.triage
  assert.equal(
    reason,
    'The step ended with a dialog that was not there at its start and that the registry did not ' +
      'handle (tree.after.txt): title "Enjoying Demo?", body "Tell us what you think.", ' +
      'buttons "Rate now", "Not now"',
  )
  assert.ok(out.includes(reason), out)
  assert.deepEqual(chineseIn(out), [])
})

test('turtle triage --last takes the newest run that has a run.json; --json is each failure in brief', async () => {
  const root = project()
  runDirectory(join(root, 'runs'), '2026-11-10T08-00-00', STALE)
  const newest = runDirectory(join(root, 'runs'), '2026-11-10T08-00-00-2', STALE)
  // Playwright's own output, and a run that never got to its report
  mkdirSync(join(root, 'runs', 'test-results'))
  mkdirSync(join(root, 'runs', '2026-11-10T09-00-00'))

  const { code, out } = await cli(['triage', '--last', '--json'], root)

  assert.equal(code, 0)
  const { ok, data } = JSON.parse(out)
  assert.equal(ok, true)
  assert.deepEqual(
    {
      ...data,
      failures: data.failures.map(
        ({ reason: _, patch: __, ...rest }: object & { reason: string; patch: string }) => rest,
      ),
    },
    {
      runDir: newest,
      trace: join(newest, 'trace.md'),
      failures: [{ id: 'DEMO-002', project: 'android-emu', step: 2, category: 'test' }],
    },
  )
  assert.match(data.failures[0].reason, /标题 "Enjoying Demo\?"/)
  assert.match(data.failures[0].patch, /handle: \(_, s\) => s\.getByTestId\('negative'\)\.tap\(\)/)
})

test('turtle triage --last finds the newest run where turtle.config.ts keeps the runs', async () => {
  const root = project(join('out', 'runs'))
  const runDir = runDirectory(join(root, 'out', 'runs'), '2026-11-10T08-00-00', STALE)

  const { code, out } = await cli(['triage', '--last', '--json'], root)

  assert.equal(code, 0)
  assert.equal(JSON.parse(out).data.runDir, runDir)
})

test("turtle triage gives run.json the exit code its triage makes: a failure it now finds is the environment's makes it 4, and one it no longer finds so takes the 4 back", async () => {
  const root = project()
  const down = runDirectory(join(root, 'runs'), 'a', { ...STALE, code: 'TUNNEL_UNREACHABLE' })
  const was = {
    ...STALE,
    triage: { category: 'environment', reason: 'an older rule', patch: null },
  } as const
  const back = runDirectory(join(root, 'runs'), 'b', was, 4)

  await cli(['triage', join('runs', 'a')], root)
  await cli(['triage', join('runs', 'b')], root)

  assert.equal(runJson(down).exitCode, 4)
  // Now the case's own, the one failure: 6 (stage 2)
  assert.equal(runJson(back).exitCode, 6)
})

test('turtle triage takes a run, or --last, and not both; a run without run.json, or no run at all, is USAGE', async () => {
  const root = project()
  for (const argv of [['triage'], ['triage', 'runs/a', '--last'], ['triage', 'runs/a', 'runs/b']]) {
    const { code, err } = await cli(argv, root)
    assert.equal(code, 2, argv.join(' '))
    assert.match(err, /^USAGE: /m)
  }
  const none = await cli(['triage', '--last'], root)
  assert.equal(none.code, 2)
  assert.match(none.err, /runs/)
  mkdirSync(join(root, 'runs', 'empty'), { recursive: true })
  const empty = await cli(['triage', 'runs/empty'], root)
  assert.equal(empty.code, 2)
  assert.match(empty.err, /run\.json/)
})

test("exit code 6 where every failure is the case's own, triage's test: with the App's or an undecided one it is 1, the environment's 4, a timeout 3; an error outside the cases, or a run Playwright failed with no case failed, is 1 (stage 2)", () => {
  const as = (category: Category, more: Partial<CaseEntry> = {}): CaseEntry =>
    ({
      status: 'failed',
      failure: { code: 'ASSERTION_FAILED', triage: { category, reason: '', patch: null } },
      ...more,
    }) as CaseEntry
  const passed = { status: 'passed', failure: null } as CaseEntry
  const environment = as('environment', {
    failure: {
      code: 'DEVICE_NOT_READY',
      triage: { category: 'environment', reason: '', patch: null, code: 'DEVICE_NOT_READY' },
    } as CaseEntry['failure'],
  })

  assert.equal(exitCodeOf([as('test'), passed, as('test')], [], 'failed'), 6)
  assert.equal(exitCodeOf([as('test'), as('undecided')], [], 'failed'), 1)
  assert.equal(exitCodeOf([as('app'), as('test')], [], 'failed'), 1)
  assert.equal(exitCodeOf([as('test'), environment], [], 'failed'), 4)
  assert.equal(exitCodeOf([as('test'), as('test', { status: 'timedOut' })], [], 'failed'), 3)
  assert.equal(exitCodeOf([as('test')], [{ code: null, message: 'a teardown' }], 'failed'), 1)
  assert.equal(exitCodeOf([passed], [], 'failed'), 1)
  assert.equal(exitCodeOf([passed], [], 'passed'), 0)
})

test("a case in quarantine counts in no exit code: failures all in quarantine are 0, whatever Playwright's status, and the others are as ever; an error outside every case counts still; a run.json from before stage 2 has none in quarantine (stage 2)", () => {
  const as = (category: Category, more: Partial<CaseEntry> = {}): CaseEntry =>
    ({
      status: 'failed',
      quarantined: null,
      failure: { code: 'ASSERTION_FAILED', triage: { category, reason: '', patch: null } },
      ...more,
    }) as CaseEntry
  const held = { quarantined: { reason: 'redone', since: '2026-11-19' } }
  const passed = { status: 'passed', failure: null, quarantined: null } as unknown as CaseEntry
  const environment = as('environment', {
    ...held,
    failure: {
      code: 'DEVICE_NOT_READY',
      triage: { category: 'environment', reason: '', patch: null, code: 'DEVICE_NOT_READY' },
    } as CaseEntry['failure'],
  })

  assert.equal(exitCodeOf([as('app', held), passed], [], 'failed'), 0)
  assert.equal(
    exitCodeOf([environment, as('app', { ...held, status: 'timedOut' })], [], 'failed'),
    0,
  )
  assert.equal(exitCodeOf([as('app', held), as('test')], [], 'failed'), 6)
  assert.equal(exitCodeOf([as('test', held), as('undecided')], [], 'failed'), 1)
  const outside = { code: 'TUNNEL_UNREACHABLE' as const, message: 'no tunnel' }
  assert.equal(exitCodeOf([as('app', held)], [outside], 'failed'), 4)
  assert.equal(exitCodeOf([as('app', held)], [{ code: null, message: 'a teardown' }], 'failed'), 1)
  assert.equal(exitCodeOf([as('app', held)], [], 'interrupted'), 1)
  const old = { ...as('app'), quarantined: undefined } as unknown as CaseEntry
  assert.equal(exitCodeOf([old], [], 'failed'), 1)
})

test("--stop-at-failure: what Playwright says as it stops the run is no error of the run's own, as the failure that stopped it counts already: a test one alone is 6, one in quarantine alone 0; any other error outside the cases counts as ever (review I1)", () => {
  const as = (category: Category, more: Partial<CaseEntry> = {}): CaseEntry =>
    ({
      status: 'failed',
      quarantined: null,
      failure: { code: 'ASSERTION_FAILED', triage: { category, reason: '', patch: null } },
      ...more,
    }) as CaseEntry
  const stopped = { code: null, message: 'Testing stopped early after 1 maximum allowed failures.' }
  const skipped = { status: 'skipped', failure: null, quarantined: null } as unknown as CaseEntry
  const held = { quarantined: { reason: 'redone', since: '2026-11-19' } }

  assert.equal(exitCodeOf([as('test'), skipped], [stopped], 'failed'), 6)
  assert.equal(exitCodeOf([as('app', held), skipped], [stopped], 'failed'), 0)
  assert.equal(exitCodeOf([as('undecided'), skipped], [stopped], 'failed'), 1)
  assert.equal(exitCodeOf([as('test')], [stopped, { code: null, message: 'x' }], 'failed'), 1)
})

test("exit code 2 for a case that failed as a judge or an executor could not run, which is the call's: JUDGE_UNAVAILABLE, JUDGE_BUDGET_EXCEEDED, NO_EXECUTOR; 4 comes before it, and it before 3", () => {
  const failed = (code: ErrorCode | null, more: Partial<CaseEntry> = {}): CaseEntry =>
    ({
      status: 'failed',
      failure: { code, triage: { category: 'undecided', reason: '', patch: null } },
      ...more,
    }) as CaseEntry
  for (const code of ['JUDGE_UNAVAILABLE', 'JUDGE_BUDGET_EXCEEDED', 'NO_EXECUTOR'] as const) {
    assert.equal(exitCodeOf([failed(code)], [], 'failed'), 2, code)
  }
  assert.equal(exitCodeOf([failed('AI_ASSERTION_FAILED'), failed('ACT_FAILED')], [], 'failed'), 1)
  // So is any other code of exit 2 a case fails with: app.launch({ clearState }) is USAGE
  assert.equal(exitCodeOf([failed('USAGE')], [], 'failed'), 2)
  assert.equal(
    exitCodeOf([failed('NO_EXECUTOR'), failed(null, { status: 'timedOut' })], [], 'failed'),
    2,
  )
  const anr = failed('ASSERTION_FAILED', {
    failure: {
      code: 'ASSERTION_FAILED',
      triage: { category: 'app', reason: '', patch: null, code: 'APP_NOT_RESPONDING' },
    } as CaseEntry['failure'],
  })
  assert.equal(exitCodeOf([failed('NO_EXECUTOR'), anr], [], 'failed'), 4)
})
