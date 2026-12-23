// What a step did, said in a sentence an action: each form of code action.log has, with the names
// of names.json and without, and a log's lines read back. English unless the page asks for Chinese.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Lang } from '../../src/lang.ts'
import { actionsOf, mockedOf, say } from '../../src/monitor/said.ts'

const NAMES = {
  tab_one: 'Tab One',
  row_a: 'Row A',
  switch_a: 'Wi-Fi switch',
  'POST:api.example.test/v1/events': 'Event report',
}

const NAMES_ZH = {
  tab_one: '第一个标签',
  row_a: 'A 行',
  switch_a: 'A 开关',
  'POST:api.example.test/v1/events': '埋点上报',
}

/** Each code with its sentence */
const all = (
  names: Record<string, string>,
  pairs: [code: string, said: string | null][],
  lang?: Lang,
) => {
  for (const [code, said] of pairs) assert.equal(say(code, names, lang), said, code)
}

test('an action is said as what the person would do, on the element as names.json calls it: by its testID where it has no name there, and by its text where the case found it by one', () => {
  all(NAMES, [
    ["screen.getByTestId('tab_one').tap()", 'Tap Tab One'],
    ["screen.getByTestId('tab_one').tap({ timeout: 45000 })", 'Tap Tab One'],
    ["screen.getByTestId('button_b').tap()", 'Tap button_b'],
    ["screen.getByTestId('constructor').tap()", 'Tap constructor'],
    ["screen.getByText('Tab One', { exact: true }).tap()", 'Tap "Tab One"'],
    ["screen.getByRole('button', { name: 'Save' }).tap()", 'Tap the "Save" button'],
    ["screen.getByRole('switch').tap()", 'Tap the switch'],
    ["screen.getByLabel('Close').tap()", 'Tap "Close"'],
    ["screen.getByTestId('tab_one').tap({ times: 2 })", 'Double-tap Tab One'],
    ["screen.getByTestId('tab_one').tap({ times: 5, interval: 50 })", 'Tap Tab One 5 times'],
    [
      "screen.getByTestId('row_a').tap({ position: { x: 0.9, y: 0.5 } })",
      'Tap the right side of Row A',
    ],
    [
      "screen.getByTestId('row_a').tap({ position: { x: 0.1, y: 0.1 } })",
      'Tap the top-left corner of Row A',
    ],
    [
      "screen.getByTestId('row_a').tap({ position: { x: 0.5, y: 0.9 } })",
      'Tap the bottom of Row A',
    ],
    ["screen.getByTestId('row_a').tap({ position: { x: 0.5, y: 0.5 } })", 'Tap Row A'],
    ["screen.getByTestId('row_a').longPress()", 'Long-press Row A'],
    [
      "screen.getByPlaceholder('Search').fill('Ada')",
      'Type "Ada" into the field with placeholder "Search"',
    ],
    ["screen.getByTestId('field_a').clear()", 'Clear field_a'],
    ["screen.getByTestId('row_a').swipe('left', { distance: 0.8 })", 'Swipe left on Row A'],
    ["screen.getByTestId('row_a').scrollIntoView({ direction: 'down' })", 'Scroll to Row A'],
    ["screen.getByTestId('row_a').screenshot()", 'Screenshot Row A'],
    ["screen.swipe('up')", 'Swipe up on the screen'],
    ["screen.pressButton('BACK')", 'Press Back'],
  ])
})

test('an element found within another, by its place, by what it has, or as one of two, is said so', () => {
  all(NAMES, [
    ["screen.getByTestId('row_a').getByTestId('switch_a').tap()", 'Tap Wi-Fi switch in Row A'],
    ["screen.getByTestId('row_a').getByText('Edit').tap()", 'Tap "Edit" in Row A'],
    [
      "screen.getByTestId('list_a').getByTestId('row_a').first().tap()",
      'Tap the first Row A in list_a',
    ],
    [
      "screen.getByTestId('page').getByTestId('list_a').getByTestId('row_a').tap()",
      'Tap Row A in list_a in page',
    ],
    ["screen.getByTestId('row_b').nth(2).tap()", 'Tap the 3rd row_b'],
    ["screen.getByTestId('row_b').nth(10).tap()", 'Tap the 11th row_b'],
    ["screen.getByTestId('row_b').nth(21).tap()", 'Tap the 22nd row_b'],
    ["screen.getByTestId('row_b').last().tap()", 'Tap the last row_b'],
    ["screen.getByRole('switch').last().tap()", 'Tap the last switch'],
    ["screen.getByTestId('row_b').filter({ hasText: 'Ada' }).tap()", 'Tap row_b with "Ada"'],
    [
      "screen.getByTestId('row_b').filter({ has: getByTestId('switch_a') }).tap()",
      'Tap row_b with Wi-Fi switch',
    ],
    ["screen.getByText('OK').or(getByText('Done')).tap()", 'Tap "OK" or "Done"'],
    ['screen.getByText(/^Item \\d+$/).first().tap()', 'Tap the first text matching /^Item \\d+$/'],
  ])
})

test("the App's and the device's calls, and the AI's, are said", () => {
  all(NAMES, [
    ['app.launch()', 'Cold-start the App'],
    ["app.launch({ snapshot: 'logged-in' })", 'Cold-start the App from snapshot logged-in'],
    ['app.launch({ resume: true })', 'Bring the App back to the foreground'],
    ['app.terminate()', 'Stop the App'],
    ["app.deeplink('example://tab/one')", 'Open link example://tab/one'],
    ["app.snapshot('logged-in')", "Save the App's data as snapshot logged-in"],
    [
      "app.grantPermissions(['android.permission.CAMERA', 'photos'])",
      'Grant the App permissions: CAMERA, photos',
    ],
    ["device.settings({ timeZone: 'Asia/Tokyo' })", 'Change system settings: timeZone=Asia/Tokyo'],
    ["agent.act('Pick the second photo')", 'AI action: Pick the second photo'],
    ["expect.ai('The badge is blue')", 'AI check: The badge is blue'],
  ])
})

test('a matcher on an element is said as what is expected, and its opposite as the opposite', () => {
  const a = "expect(screen.getByTestId('row_a'))"
  const s = "expect(screen.getByTestId('switch_a'))"
  const b = "screen.getByTestId('tab_one')"
  all(NAMES, [
    [`${a}.toBeVisible()`, 'Row A is visible'],
    [`${a}.not.toBeVisible()`, 'Row A is not visible'],
    [`${a}.toBeHidden()`, 'Row A is not visible'],
    [`${a}.toHaveText('Row A')`, 'The text of Row A is "Row A"'],
    [`${a}.not.toHaveText('Row A')`, 'The text of Row A is not "Row A"'],
    [`${a}.toHaveText(/^Row/)`, 'The text of Row A matches /^Row/'],
    [`${a}.not.toHaveText(/^Row/)`, 'The text of Row A does not match /^Row/'],
    [`${a}.toContainText('Row')`, 'The text of Row A contains "Row"'],
    [`${a}.not.toContainText('Row')`, 'The text of Row A does not contain "Row"'],
    [`${a}.toHaveValue('12')`, 'The value of Row A is "12"'],
    [`${a}.toHaveCount(3)`, 'The count of Row A is 3'],
    [`${a}.not.toHaveCount(0)`, 'The count of Row A is not 0'],
    [`${a}.toBeEnabled()`, 'Row A is enabled'],
    [`${a}.not.toBeEnabled()`, 'Row A is disabled'],
    [`${a}.toBeDisabled()`, 'Row A is disabled'],
    [`${s}.toBeChecked()`, 'Wi-Fi switch is on'],
    [`${s}.not.toBeChecked()`, 'Wi-Fi switch is off'],
    ["expect(screen.getByRole('checkbox')).toBeChecked()", 'The checkbox is checked'],
    ["expect(screen.getByRole('checkbox')).not.toBeChecked()", 'The checkbox is not checked'],
    [`${a}.toBeSelected()`, 'Row A is selected'],
    [`${a}.not.toBeFocused()`, 'Focus is not on Row A'],
    [`${a}.toHaveAttribute('hint', 'Name')`, 'The hint attribute of Row A is "Name"'],
    [`${a}.toBeAbove(${b})`, 'Row A is above Tab One'],
    [`${a}.not.toBeBelow(${b})`, 'Row A is not below Tab One'],
    [`${a}.toBeLeftOf(${b})`, 'Row A is left of Tab One'],
    [`${a}.toBeRightOf(${b})`, 'Row A is right of Tab One'],
    [`${a}.toBeInside(${b})`, 'Row A is inside Tab One'],
    [`${a}.toHaveSize({ minWidth: 48, minHeight: 48 })`, 'Row A is at least width 48, height 48'],
    [
      `expect(screen.getByTestId('list_a')).toHaveTexts(['One', 'Two'], { item: ${b} })`,
      'The items in list_a read "One", "Two" in order',
    ],
    ["expect.soft(screen.getByTestId('row_a')).toBeVisible()", 'Row A is visible'],
  ])
})

test('a matcher on the requests is said with the request as names.json calls it, else by its method and path', () => {
  const one = "expect(net.request('GET:api.example.test/v1/feed'))"
  const many = "expect(net.requests({ key: 'POST:api.example.test/v1/events' }))"
  all(NAMES, [
    [`${one}.toHaveStatus(200)`, 'The status of GET /v1/feed is 200'],
    [`${one}.not.toHaveStatus(500)`, 'The status of GET /v1/feed is not 500'],
    [
      `${one}.toHaveJson({ tab: 'all', page: { size: 20 } })`,
      'The body of GET /v1/feed has tab=all, page.size=20',
    ],
    [
      `${one}.toHaveQuery({ tab: 'all', cursor: null })`,
      'The query of GET /v1/feed is tab=all, no cursor',
    ],
    [`${one}.toHaveHeader('x-app', 'demo')`, 'The x-app header of GET /v1/feed is "demo"'],
    [`${many}.toHaveCount({ min: 1 })`, '"Event report" was sent at least 1 time'],
    [`${many}.toHaveCount({ max: 2 })`, '"Event report" was sent at most 2 times'],
    [`${many}.toHaveCount({ min: 1, max: 2 })`, '"Event report" was sent 1 to 2 times'],
    [`${many}.toHaveCount({ max: 0 })`, '"Event report" was not sent'],
    [`${many}.toHaveLength(0)`, '"Event report" was not sent'],
    [`${many}.not.toHaveLength(0)`, '"Event report" was sent'],
    [`${many}.toHaveLength(2)`, '"Event report" was sent 2 times'],
    [`${many}.not.toHaveLength(2)`, '"Event report" was not sent 2 times'],
    [
      "expect(net.requests({ key: 'POST:/v1/save', body: { open: true } })).toHaveCount({ min: 1 })",
      'POST /v1/save (body has open=true) was sent at least 1 time',
    ],
    [
      `${many}.toHaveItem({ event: 'tap', extra: { open: 'false' } })`,
      '"Event report" includes one with event=tap, extra.open=false',
    ],
    // What narrows the requests is said: without it the sentence would claim more than the code
    [
      "expect(net.requests({ host: 'api.example.test', unmatched: true })).toHaveLength(0)",
      'Requests (to api.example.test, answered by no rule or recording) were not sent',
    ],
    [
      "expect(net.requests({ key: 'POST:/v1/save', since: 12, query: { tab: 'all' } })).toHaveLength(1)",
      'POST /v1/save (query has tab=all, after request 12) was sent 1 time',
    ],
    ["expect(net.requests({ key: 'POST:/v1/save', other: 1 })).toHaveLength(1)", null],
    [`${one}.toHaveJson([])`, null],
    [`${many}.not.toHaveItem({ event: 'tap' })`, '"Event report" includes none with event=tap'],
  ])
})

test('code this has no sentence for, or that does not parse, has none, and the page shows the code', () => {
  all(NAMES, [
    ['expect(…).toBe(3)', null],
    ['screen.somethingNew()', null],
    ["expect(screen.getByTestId('row_a')).toBeNew()", null],
    ['{ a-b: 1 }', null],
    ["screen.getByTestId('row_a').somethingNew()", null],
  ])
})

test("a step's action.log is read back a line an action: with its sentence, how it went, and what a matcher read; the step's own sentence and its totals are no action", () => {
  const log = [
    '2. Tap Row A',
    "  +0.003s    1.665s  ok      screen.getByTestId('row_a').tap()",
    '  +1.700s             interrupt rate-dialog',
    "  +1.800s    5.001s  failed  expect(screen.getByTestId('row_a')).toHaveText('a  b')  ASSERTION_FAILED",
    `${' '.repeat(29)}actual "c", node #n5 textview "c" id=row_a (0,0,1,1)`,
    'step 2: 6.812s, 3 reads in 2.300s',
    '',
  ].join('\n')
  assert.deepEqual(actionsOf(log, NAMES), [
    {
      kind: 'act',
      said: 'Tap Row A',
      code: "screen.getByTestId('row_a').tap()",
      ms: 1_665,
      error: null,
      instead: null,
      detail: null,
    },
    {
      kind: 'interrupt',
      said: 'rate-dialog',
      code: null,
      ms: null,
      error: null,
      instead: null,
      detail: null,
    },
    {
      kind: 'expect',
      said: 'The text of Row A is "a  b"',
      code: "expect(screen.getByTestId('row_a')).toHaveText('a  b')",
      ms: 5_001,
      error: 'ASSERTION_FAILED',
      instead: '"c"',
      detail: 'actual "c", node #n5 textview "c" id=row_a (0,0,1,1)',
    },
  ])
})

test('a matcher that read a switch is said of one, whatever it is called', () => {
  const log = (type: string) =>
    [
      '1. Look',
      "  +0.003s    0.100s  ok      expect(screen.getByTestId('thing')).not.toBeChecked()",
      `${' '.repeat(29)}actual "unchecked", node #n5 ${type} id=thing (0,0,1,1), getByTestId('thing')`,
    ].join('\n')
  assert.equal(actionsOf(log('switch "OFF"'), {})[0]!.said, 'thing is off')
  assert.equal(actionsOf(log('checkbox'), {})[0]!.said, 'thing is not checked')
  // A name in another language than the page's still says it is a switch
  assert.equal(actionsOf(log('checkbox'), { thing: 'A 开关' })[0]!.said, 'A 开关 is off')
})

test('an expectation that failed says what was there instead: in words for a state, the text for a text, and that nothing was found where nothing was; one that held, and an action, say none', () => {
  const one = (how: string, code: string, detail?: string) =>
    actionsOf(
      [
        '1. Look',
        `  +0.003s    0.100s  ${how}  ${code}${how === 'failed' ? '  ASSERTION_FAILED' : ''}`,
        ...(detail === undefined ? [] : [`${' '.repeat(29)}${detail}`]),
      ].join('\n'),
      NAMES,
    )[0]!.instead
  const row = "expect(screen.getByTestId('row_a'))"
  const node = 'node #n5 switch "ON" id=row_a (0,0,1,1)'
  assert.equal(one('failed', `${row}.toBeVisible()`, 'actual null'), 'not found')
  assert.equal(one('failed', `${row}.toBeHidden()`, 'actual "visible"'), 'visible')
  assert.equal(one('failed', `${row}.not.toBeChecked()`, `actual "checked", ${node}`), 'on')
  assert.equal(one('failed', `${row}.toBeChecked()`, 'actual "unchecked"'), 'not checked')
  assert.equal(one('failed', `${row}.toHaveCount(2)`, 'actual 1'), '1')
  // A text that reads as a state is a text
  assert.equal(one('failed', `${row}.toHaveText('a')`, 'actual "visible"'), '"visible"')
  assert.equal(
    one('failed', `${row}.toHaveText('a')`, `actual "say \\"b\\", node #1", ${node}`),
    '"say "b", node #1"',
  )
  assert.equal(
    one(
      'failed',
      "expect(net.request('GET:/v1/feed')).toHaveStatus(200)",
      'actual 500, request seq 7',
    ),
    '500',
  )
  assert.equal(one('ok    ', `${row}.toBeVisible()`, `actual "visible", ${node}`), null)
  assert.equal(one('failed', "screen.getByTestId('row_a').tap()"), null)
  assert.equal(
    one('failed', "expect.ai('Is it blue')", 'fails (0.9): it is red; evidence a1; step-1/ai-1'),
    'it is red',
  )
})

test('in Chinese, where the page asks for it, the sentences and what was there instead are as they were', () => {
  const a = "expect(screen.getByTestId('row_a'))"
  const many = "expect(net.requests({ key: 'POST:api.example.test/v1/events' }))"
  all(
    NAMES_ZH,
    [
      ["screen.getByTestId('tab_one').tap()", '点击第一个标签'],
      ["screen.getByTestId('button_b').tap()", '点击 button_b'],
      ["screen.getByTestId('row_a').tap({ position: { x: 0.1, y: 0.1 } })", '点击 A 行的左上角'],
      [
        "screen.getByTestId('list_a').getByTestId('row_a').first().tap()",
        '点击 list_a 里的第 1 个 A 行',
      ],
      ["screen.getByText('OK').or(getByText('Done')).tap()", '点击「OK」或「Done」'],
      ["screen.pressButton('BACK')", '按返回键'],
      ["app.launch({ snapshot: 'logged-in' })", '用快照 logged-in 冷启动 App'],
      ["agent.act('Pick the second photo')", 'AI 操作：Pick the second photo'],
      ["expect.ai('The badge is blue')", 'AI 判断：The badge is blue'],
      [`${a}.toBeVisible()`, '能看到 A 行'],
      [`${a}.toHaveText('Row A')`, 'A 行的文字是「Row A」'],
      ["expect(screen.getByTestId('switch_a')).not.toBeChecked()", 'A 开关是关的'],
      ["expect(screen.getByRole('checkbox')).toBeChecked()", '复选框是勾上的'],
      [`${many}.toHaveCount({ min: 1 })`, '「埋点上报」至少发了 1 次'],
      [
        "expect(net.requests({ host: 'api.example.test', unmatched: true })).toHaveLength(0)",
        '请求（发往 api.example.test，没有规则和录制应答）没有发',
      ],
    ],
    'zh',
  )
  const log = [
    '1. Look',
    "  +0.003s    5.001s  failed  expect(screen.getByTestId('row_a')).toBeVisible()  ASSERTION_FAILED",
    `${' '.repeat(29)}actual null`,
    "  +5.100s    5.001s  failed  expect(screen.getByTestId('switch_a')).not.toBeChecked()  ASSERTION_FAILED",
    `${' '.repeat(29)}actual "checked", node #n5 switch "ON" id=switch_a (0,0,1,1)`,
    "  +10.20s    5.001s  failed  expect(screen.getByTestId('row_a')).toBeHidden()  ASSERTION_FAILED",
    `${' '.repeat(29)}actual "visible"`,
  ].join('\n')
  assert.deepEqual(
    actionsOf(log, NAMES_ZH, 'zh').map(({ said, instead }) => [said, instead]),
    [
      ['能看到 A 行', '没有找到'],
      ['A 开关是关的', '是开的'],
      ['看不到 A 行', '看得到'],
    ],
  )
})

test('a request a mock answered is said with the status it got, those of one endpoint in one line; one the server or a recording answered, or that no rule did, is not', () => {
  const exchange = (key: string | null, mode: string, path: string, status = 200) =>
    JSON.stringify({
      request: { method: key?.split(':')[0] ?? 'GET', host: 'api.pond.test', path },
      response: { status },
      matched_by: key,
      mode,
    })
  const net = [
    exchange('GET:api.pond.test/*', 'passthrough', '/cart'),
    exchange('POST:api.pond.test/orders', 'json', '/orders', 500),
    exchange('GET:api.pond.test/chats/*', 'script', '/chats/c01'),
    exchange('GET:api.pond.test/chats/*', 'script', '/chats/c01'),
    exchange('GET:api.pond.test/works', 'replay', '/works'),
    exchange(null, 'replay', '/users'),
    '',
  ].join('\n')

  const said = (names: Record<string, string>, lang?: 'zh') =>
    mockedOf(net, names, lang).map(({ kind, said, code }) => [kind, said, code])
  assert.deepEqual(said({}), [
    ['mock', 'POST /orders got 500 from a mock', 'POST:api.pond.test/orders'],
    ['mock', 'GET /chats/c01 got 200 from a mock, 2 times', 'GET:api.pond.test/chats/*'],
  ])
  assert.deepEqual(said({ 'POST:api.pond.test/orders': '下单' }, 'zh'), [
    ['mock', '「下单」由模拟应答，返回 500', 'POST:api.pond.test/orders'],
    ['mock', '请求 GET /chats/c01 由模拟应答，返回 200，共 2 次', 'GET:api.pond.test/chats/*'],
  ])
  assert.deepEqual(mockedOf('', {}), [])
})
