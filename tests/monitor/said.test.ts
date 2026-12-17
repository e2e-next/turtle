// What a step did, said in a sentence an action: each form of code action.log has, with the names
// of names.json and without, and a log's lines read back.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actionsOf, say } from '../../src/monitor/said.ts'

const NAMES = {
  tab_one: '第一个标签',
  row_a: 'A 行',
  switch_a: 'A 开关',
  'POST:api.example.test/v1/events': '埋点上报',
}

/** Each code with its sentence */
const all = (names: Record<string, string>, pairs: [code: string, said: string | null][]) => {
  for (const [code, said] of pairs) assert.equal(say(code, names), said, code)
}

test('an action is said as what the person would do, on the element as names.json calls it: by its testID where it has no name there, and by its text where the case found it by one', () => {
  all(NAMES, [
    ["screen.getByTestId('tab_one').tap()", '点击第一个标签'],
    ["screen.getByTestId('tab_one').tap({ timeout: 45000 })", '点击第一个标签'],
    ["screen.getByTestId('button_b').tap()", '点击 button_b'],
    ["screen.getByTestId('constructor').tap()", '点击 constructor'],
    ["screen.getByText('Tab One', { exact: true }).tap()", '点击「Tab One」'],
    ["screen.getByRole('button', { name: 'Save' }).tap()", '点击「Save」按钮'],
    ["screen.getByRole('switch').tap()", '点击开关'],
    ["screen.getByLabel('Close').tap()", '点击「Close」'],
    ["screen.getByTestId('tab_one').tap({ times: 2 })", '双击第一个标签'],
    ["screen.getByTestId('tab_one').tap({ times: 5, interval: 50 })", '连续点击第一个标签 5 次'],
    ["screen.getByTestId('row_a').tap({ position: { x: 0.9, y: 0.5 } })", '点击 A 行的右侧'],
    ["screen.getByTestId('row_a').tap({ position: { x: 0.1, y: 0.1 } })", '点击 A 行的左上角'],
    ["screen.getByTestId('row_a').tap({ position: { x: 0.5, y: 0.9 } })", '点击 A 行的下方'],
    ["screen.getByTestId('row_a').tap({ position: { x: 0.5, y: 0.5 } })", '点击 A 行'],
    ["screen.getByTestId('row_a').longPress()", '长按 A 行'],
    ["screen.getByPlaceholder('Search').fill('Ada')", '在提示为「Search」的输入框里输入「Ada」'],
    ["screen.getByTestId('field_a').clear()", '清空 field_a'],
    ["screen.getByTestId('row_a').swipe('left', { distance: 0.8 })", '在 A 行上向左滑'],
    ["screen.getByTestId('row_a').scrollIntoView({ direction: 'down' })", '滚动到能看到 A 行'],
    ["screen.swipe('up')", '在屏幕上向上滑'],
    ["screen.pressButton('BACK')", '按返回键'],
  ])
})

test('an element found within another, by its place, by what it has, or as one of two, is said so', () => {
  all(NAMES, [
    ["screen.getByTestId('row_a').getByTestId('switch_a').tap()", '点击 A 行里的 A 开关'],
    ["screen.getByTestId('row_a').getByText('Edit').tap()", '点击 A 行里的「Edit」'],
    [
      "screen.getByTestId('list_a').getByTestId('row_a').first().tap()",
      '点击 list_a 里的第 1 个 A 行',
    ],
    ["screen.getByTestId('row_b').nth(2).tap()", '点击第 3 个 row_b'],
    ["screen.getByTestId('row_b').last().tap()", '点击最后一个 row_b'],
    ["screen.getByTestId('row_b').filter({ hasText: 'Ada' }).tap()", '点击含「Ada」的 row_b'],
    [
      "screen.getByTestId('row_b').filter({ has: getByTestId('switch_a') }).tap()",
      '点击含 A 开关的 row_b',
    ],
    ["screen.getByText('OK').or(getByText('Done')).tap()", '点击「OK」或「Done」'],
    ['screen.getByText(/^Item \\d+$/).first().tap()', '点击第 1 个匹配 /^Item \\d+$/ 的文字'],
  ])
})

test("the App's and the device's calls, and the AI's, are said", () => {
  all(NAMES, [
    ['app.launch()', '冷启动 App'],
    ["app.launch({ snapshot: 'logged-in' })", '用快照 logged-in 冷启动 App'],
    ['app.launch({ resume: true })', '把 App 切回前台'],
    ['app.terminate()', '停止 App'],
    ["app.deeplink('example://tab/one')", '打开链接 example://tab/one'],
    ["app.snapshot('logged-in')", '把 App 的数据存成快照 logged-in'],
    [
      "app.grantPermissions(['android.permission.CAMERA', 'photos'])",
      '授予 App 权限：CAMERA、photos',
    ],
    ["device.settings({ timeZone: 'Asia/Tokyo' })", '改系统设置：timeZone=Asia/Tokyo'],
    ["agent.act('Pick the second photo')", 'AI 操作：Pick the second photo'],
    ["expect.ai('The badge is blue')", 'AI 判断：The badge is blue'],
  ])
})

test('a matcher on an element is said as what is expected, and its opposite as the opposite', () => {
  const a = "expect(screen.getByTestId('row_a'))"
  const s = "expect(screen.getByTestId('switch_a'))"
  const b = "screen.getByTestId('tab_one')"
  all(NAMES, [
    [`${a}.toBeVisible()`, '能看到 A 行'],
    [`${a}.not.toBeVisible()`, '看不到 A 行'],
    [`${a}.toBeHidden()`, '看不到 A 行'],
    [`${a}.toHaveText('Row A')`, 'A 行的文字是「Row A」'],
    [`${a}.not.toHaveText('Row A')`, 'A 行的文字不是「Row A」'],
    [`${a}.toHaveText(/^Row/)`, 'A 行的文字匹配 /^Row/'],
    [`${a}.toContainText('Row')`, 'A 行的文字包含「Row」'],
    [`${a}.not.toContainText('Row')`, 'A 行的文字不包含「Row」'],
    [`${a}.toHaveValue('12')`, 'A 行的值是「12」'],
    [`${a}.toHaveCount(3)`, 'A 行有 3 个'],
    [`${a}.not.toHaveCount(0)`, 'A 行的个数不是 0'],
    [`${a}.toBeEnabled()`, 'A 行可用'],
    [`${a}.not.toBeEnabled()`, 'A 行不可用'],
    [`${a}.toBeDisabled()`, 'A 行不可用'],
    [`${s}.toBeChecked()`, 'A 开关是开的'],
    [`${s}.not.toBeChecked()`, 'A 开关是关的'],
    ["expect(screen.getByRole('checkbox')).toBeChecked()", '复选框是勾上的'],
    ["expect(screen.getByRole('checkbox')).not.toBeChecked()", '复选框没有勾上'],
    [`${a}.toBeSelected()`, 'A 行是选中的'],
    [`${a}.not.toBeFocused()`, '焦点不在 A 行上'],
    [`${a}.toHaveAttribute('hint', 'Name')`, 'A 行的 hint 属性是「Name」'],
    [`${a}.toBeAbove(${b})`, 'A 行在第一个标签上面'],
    [`${a}.not.toBeBelow(${b})`, 'A 行不在第一个标签下面'],
    [`${a}.toBeLeftOf(${b})`, 'A 行在第一个标签左边'],
    [`${a}.toBeRightOf(${b})`, 'A 行在第一个标签右边'],
    [`${a}.toBeInside(${b})`, 'A 行在第一个标签里面'],
    [`${a}.toHaveSize({ minWidth: 48, minHeight: 48 })`, 'A 行至少宽 48、高 48'],
    [
      `expect(screen.getByTestId('list_a')).toHaveTexts(['One', 'Two'], { item: ${b} })`,
      'list_a 里各项的文字依次是「One」「Two」',
    ],
    ["expect.soft(screen.getByTestId('row_a')).toBeVisible()", '能看到 A 行'],
  ])
})

test('a matcher on the requests is said with the request as names.json calls it, else by its method and path', () => {
  const one = "expect(net.request('GET:api.example.test/v1/feed'))"
  const many = "expect(net.requests({ key: 'POST:api.example.test/v1/events' }))"
  all(NAMES, [
    [`${one}.toHaveStatus(200)`, '请求 GET /v1/feed 的返回状态是 200'],
    [`${one}.not.toHaveStatus(500)`, '请求 GET /v1/feed 的返回状态不是 500'],
    [
      `${one}.toHaveJson({ tab: 'all', page: { size: 20 } })`,
      '请求 GET /v1/feed 的内容有 tab=all、page.size=20',
    ],
    [
      `${one}.toHaveQuery({ tab: 'all', cursor: null })`,
      '请求 GET /v1/feed 的参数是 tab=all、没有 cursor',
    ],
    [`${one}.toHaveHeader('x-app', 'demo')`, '请求 GET /v1/feed 的 x-app 头是「demo」'],
    [`${many}.toHaveCount({ min: 1 })`, '「埋点上报」至少发了 1 次'],
    [`${many}.toHaveCount({ max: 2 })`, '「埋点上报」最多发了 2 次'],
    [`${many}.toHaveCount({ min: 1, max: 2 })`, '「埋点上报」发了 1 到 2 次'],
    [`${many}.toHaveCount({ max: 0 })`, '「埋点上报」没有发'],
    [`${many}.toHaveLength(0)`, '「埋点上报」没有发'],
    [`${many}.toHaveLength(2)`, '「埋点上报」发了 2 次'],
    [
      "expect(net.requests({ key: 'POST:/v1/save', body: { open: true } })).toHaveCount({ min: 1 })",
      '请求 POST /v1/save（内容有 open=true）至少发了 1 次',
    ],
    [
      `${many}.toHaveItem({ event: 'tap', extra: { open: 'false' } })`,
      '「埋点上报」里有一条 event=tap、extra.open=false',
    ],
    // What narrows the requests is said: without it the sentence would claim more than the code
    [
      "expect(net.requests({ host: 'api.example.test', unmatched: true })).toHaveLength(0)",
      '请求（发往 api.example.test，没有规则和录制应答）没有发',
    ],
    [
      "expect(net.requests({ key: 'POST:/v1/save', since: 12, query: { tab: 'all' } })).toHaveLength(1)",
      '请求 POST /v1/save（参数有 tab=all，在第 12 个请求之后）发了 1 次',
    ],
    ["expect(net.requests({ key: 'POST:/v1/save', other: 1 })).toHaveLength(1)", null],
    [`${one}.toHaveJson([])`, null],
    [`${many}.not.toHaveItem({ event: 'tap' })`, '「埋点上报」里没有 event=tap'],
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
      said: '点击 A 行',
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
      said: 'A 行的文字是「a  b」',
      code: "expect(screen.getByTestId('row_a')).toHaveText('a  b')",
      ms: 5_001,
      error: 'ASSERTION_FAILED',
      instead: '「c」',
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
  assert.equal(actionsOf(log('switch "OFF"'), {})[0]!.said, 'thing 是关的')
  assert.equal(actionsOf(log('checkbox'), {})[0]!.said, 'thing 没有勾上')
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
  assert.equal(one('failed', `${row}.toBeVisible()`, 'actual null'), '没有找到')
  assert.equal(one('failed', `${row}.toBeHidden()`, 'actual "visible"'), '看得到')
  assert.equal(one('failed', `${row}.not.toBeChecked()`, `actual "checked", ${node}`), '是开的')
  assert.equal(one('failed', `${row}.toBeChecked()`, 'actual "unchecked"'), '没有勾上')
  assert.equal(one('failed', `${row}.toHaveCount(2)`, 'actual 1'), '1')
  // A text that reads as a state is a text
  assert.equal(one('failed', `${row}.toHaveText('a')`, 'actual "visible"'), '「visible」')
  assert.equal(
    one('failed', `${row}.toHaveText('a')`, `actual "say \\"b\\", node #1", ${node}`),
    '「say "b", node #1」',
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
