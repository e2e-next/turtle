// The façade over Mobilewright's real Device, Screen and Locator, on a driver that plays synthetic
// trees back. Where Mobilewright does the work, the façade is held to what the same call does
// without it: the same driver calls, and no more reads of the device.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import type { Locator as MwLocator } from '@mobilewright/core'
import { wrap, wrapApp } from '../../src/engine/mobilewright.ts'
import type { Locator } from '../../src/engine/types.ts'
import { TurtleError } from '../../src/errors.ts'
import { fakeDevice, node, screenOf } from '../support/fake-driver.ts'

const LIKE = node({
  identifier: 'com.example:id/button_a',
  type: 'android.widget.Button',
  text: 'Button A',
  bounds: { x: 100, y: 2000, width: 200, height: 80 },
})
const NAME = node({
  identifier: 'com.example:id/name',
  type: 'android.widget.EditText',
  value: 'Ada',
  isFocused: true,
  bounds: { x: 0, y: 200, width: 1080, height: 120 },
  raw: { clickable: true, hint: 'Your name' },
})
const NOTIFY = node({
  identifier: 'com.example:id/notify',
  type: 'android.widget.Switch',
  isChecked: true,
})
const SAVE = node({
  identifier: 'com.example:id/save',
  type: 'android.widget.Button',
  text: 'Save',
  isEnabled: false,
})
const DELTA_TAB = node({ identifier: 'com.example:id/tab_delta', label: 'Delta', isSelected: true })
const BANNER = node({ identifier: 'com.example:id/banner', text: 'Hidden', isVisible: false })
const OLD_TITLE = node({ identifier: 'com.example:id/title', text: 'Old', isVisible: false })
const TITLE = node({ identifier: 'com.example:id/title', text: 'Screen A' })
// Rows apart, with their children inside them: a chain falls back on bounds when the children do
// not match, and with every node at the origin, everything would be inside everything
const MUTE = node({
  identifier: 'com.example:id/mute',
  type: 'android.widget.Switch',
  bounds: { x: 900, y: 720, width: 120, height: 60 },
})
const ADA = node({
  identifier: 'com.example:id/row',
  bounds: { x: 0, y: 600, width: 1080, height: 100 },
  children: [node({ text: 'Ada', bounds: { x: 40, y: 620, width: 300, height: 60 } })],
})
const GRACE = node({
  identifier: 'com.example:id/row',
  bounds: { x: 0, y: 700, width: 1080, height: 100 },
  children: [node({ text: 'Grace', bounds: { x: 40, y: 720, width: 300, height: 60 } }), MUTE],
})

const SETTINGS = screenOf(OLD_TITLE, TITLE, NAME, NOTIFY, SAVE, DELTA_TAB, BANNER, ADA, GRACE, LIKE)

test('describe() is the code that built the locator', async () => {
  const { device } = await fakeDevice(SETTINGS)
  const { screen } = wrap({ device })
  const expected: [Locator, string][] = [
    [screen.getByTestId('button_a'), "getByTestId('button_a')"],
    [
      screen.getByTestId('list').getByText('Ada', { exact: true }).nth(1),
      "getByTestId('list').getByText('Ada', { exact: true }).nth(1)",
    ],
    [
      screen.getByRole('button', { name: /button/i }).first(),
      "getByRole('button', { name: /button/i }).first()",
    ],
    [screen.getByLabel('Delta').last(), "getByLabel('Delta').last()"],
    [
      screen.getByPlaceholder('Search', { exact: false }),
      "getByPlaceholder('Search', { exact: false })",
    ],
    [
      screen.getByTestId('row').filter({ hasText: 'Ada', has: screen.getByRole('switch') }),
      "getByTestId('row').filter({ hasText: 'Ada', has: getByRole('switch') })",
    ],
    [
      screen.getByText('Button A').or(screen.getByTestId('save').getByText('Save')),
      "getByText('Button A').or(getByTestId('save').getByText('Save'))",
    ],
    [screen.getByText(`it's "new"\n`), `getByText('it\\'s "new"\\n')`],
    [screen.getByText('Button A', {}), "getByText('Button A')"],
  ]

  for (const [locator, code] of expected) assert.equal(locator.describe(), code)
})

test('a composed locator matches what the same Mobilewright locator matches', async () => {
  const { device } = await fakeDevice(SETTINGS)
  const { screen } = wrap({ device })
  const rows = screen.getByTestId('row')

  assert.deepEqual(await screen.getByText('Button A').or(screen.getByText('Save')).nodes(), [
    SAVE,
    LIKE,
  ])
  assert.deepEqual(await rows.filter({ hasText: 'Ada' }).nodes(), [ADA])
  assert.deepEqual(await rows.filter({ has: screen.getByTestId('mute') }).nodes(), [GRACE])
  assert.deepEqual(await rows.first().nodes(), [ADA])
  assert.deepEqual(await rows.last().nodes(), [GRACE])
  assert.deepEqual(await rows.nth(1).getByRole('switch').nodes(), [MUTE])
  assert.deepEqual(await screen.getByRole('button', { name: 'Button A' }).nodes(), [LIKE])
  assert.deepEqual(await screen.getByLabel('Delta').nodes(), [DELTA_TAB])
})

test('nodes() is every match, visible or not, from one read; count() is how many', async () => {
  const { driver, device } = await fakeDevice(SETTINGS)
  const { screen } = wrap({ device })

  assert.deepEqual(await screen.getByTestId('row').nodes(), [ADA, GRACE])
  assert.deepEqual(await screen.getByTestId('banner').nodes(), [BANNER])
  assert.deepEqual(await screen.getByTestId('nope').nodes(), [])
  assert.equal(await screen.getByTestId('row').count(), 2)
  assert.equal(await screen.getByTestId('nope').count(), 0)
  assert.equal(driver.reads, 5)
})

test('each query answers for the one element from one read', async () => {
  const { driver, device } = await fakeDevice(SETTINGS)
  const { screen } = wrap({ device })
  const name = screen.getByTestId('name')
  const answers = [
    await name.isVisible(),
    await name.isEnabled(),
    await name.isChecked(),
    await name.isSelected(),
    await name.isFocused(),
    await name.getText(),
    await name.getValue(),
    await name.getAttribute('hint'),
    await name.getAttribute('clickable'),
    await name.boundingBox(),
  ]

  assert.deepEqual(answers, [
    true,
    true,
    false,
    false,
    true,
    'Ada',
    'Ada',
    'Your name',
    'true',
    { x: 0, y: 200, width: 1080, height: 120 },
  ])
  assert.equal(driver.reads, answers.length)
  assert.equal(await screen.getByTestId('notify').isChecked(), true)
  assert.equal(await screen.getByTestId('save').isEnabled(), false)
  assert.equal(await screen.getByTestId('tab_delta').isSelected(), true)
  // The text falls back on the label, as Mobilewright's getText() does
  assert.equal(await screen.getByTestId('tab_delta').getText(), 'Delta')
  assert.equal(await screen.getByTestId('button_a').getValue(), '')
  assert.equal(await screen.getByTestId('button_a').getAttribute('hint'), null)
})

test('with nothing matching, the queries answer false or null, without waiting', async () => {
  const { driver, device } = await fakeDevice(SETTINGS)
  const missing = wrap({ device }).screen.getByTestId('nope')
  const answers = [
    await missing.isVisible(),
    await missing.isEnabled(),
    await missing.isChecked(),
    await missing.isSelected(),
    await missing.isFocused(),
    await missing.getText(),
    await missing.getValue(),
    await missing.getAttribute('hint'),
    await missing.boundingBox(),
  ]

  assert.deepEqual(answers, [false, false, false, false, false, null, null, null, null])
  assert.equal(driver.reads, answers.length)
})

test('a query reads the visible match; matches nobody can see do not make it ambiguous', async () => {
  const { device } = await fakeDevice(SETTINGS)
  const { screen } = wrap({ device })

  assert.equal(await screen.getByTestId('title').isVisible(), true)
  assert.equal(await screen.getByTestId('title').getText(), 'Screen A')
  // With none visible, the first match is the one read
  assert.equal(await screen.getByTestId('banner').isVisible(), false)
  assert.equal(await screen.getByTestId('banner').getText(), 'Hidden')
})

test('two visible matches fail at once with AMBIGUOUS_LOCATOR, actions and queries alike', async () => {
  const { driver, device } = await fakeDevice(SETTINGS)
  const rows = wrap({ device }).screen.getByTestId('row')
  const calls: (() => Promise<unknown>)[] = [
    () => rows.tap(),
    () => rows.longPress(),
    () => rows.fill('Ada'),
    () => rows.clear(),
    () => rows.swipe('left'),
    () => rows.scrollIntoView(),
    () => rows.screenshot(),
    () => rows.isVisible(),
    () => rows.isEnabled(),
    () => rows.isChecked(),
    () => rows.isSelected(),
    () => rows.isFocused(),
    () => rows.getText(),
    () => rows.getValue(),
    () => rows.getAttribute('hint'),
    () => rows.boundingBox(),
  ]

  for (const call of calls) {
    await assert.rejects(call(), (error) => {
      assert.ok(error instanceof TurtleError)
      assert.equal(error.code, 'AMBIGUOUS_LOCATOR')
      assert.match(error.message, /^getByTestId\('row'\) matches 2 visible elements/)
      assert.deepEqual(error.data, { locator: "getByTestId('row')", count: 2 })
      return true
    })
  }
  // Each one on its first read, and no action reached the device
  assert.equal(driver.reads, calls.length)
  assert.deepEqual(driver.calls, [])
})

test("AMBIGUOUS_LOCATOR's first frame is the caller's line, not one of turtle's", async () => {
  const { device } = await fakeDevice(SETTINGS)
  const rows = wrap({ device }).screen.getByTestId('row')

  for (const call of [() => rows.tap(), () => rows.getText()]) {
    const error = await call().then(
      () => assert.fail('it was not ambiguous'),
      (error: unknown) => error as Error,
    )
    const first = error.stack?.split('\n').find((line) => line.trimStart().startsWith('at '))
    assert.ok(first?.includes(fileURLToPath(import.meta.url)), error.stack)
  }
})

const ACTIONS: {
  name: string
  ours: (locator: Locator) => Promise<unknown>
  theirs: (locator: MwLocator) => Promise<unknown>
}[] = [
  { name: 'tap', ours: (l) => l.tap(), theirs: (l) => l.tap() },
  { name: 'longPress', ours: (l) => l.longPress(), theirs: (l) => l.longPress() },
  { name: 'fill', ours: (l) => l.fill('Grace'), theirs: (l) => l.fill('Grace') },
  { name: 'clear', ours: (l) => l.clear(), theirs: (l) => l.clear() },
  { name: 'swipe', ours: (l) => l.swipe('left'), theirs: (l) => l.swipe({ direction: 'left' }) },
  {
    name: 'scrollIntoView',
    ours: (l) => l.scrollIntoView(),
    theirs: (l) => l.scrollIntoViewIfNeeded(),
  },
  { name: 'screenshot', ours: (l) => l.screenshot(), theirs: (l) => l.screenshot() },
]

for (const { name, ours, theirs } of ACTIONS) {
  test(`${name} does what Mobilewright's does, reading the device no more often`, async () => {
    const bare = await fakeDevice(SETTINGS)
    const wrapped = await fakeDevice(SETTINGS)

    const expected = await theirs(bare.device.screen.getByTestId('button_a'))
    const actual = await ours(wrap({ device: wrapped.device }).screen.getByTestId('button_a'))

    assert.deepEqual(actual, expected)
    assert.deepEqual(wrapped.driver.calls, bare.driver.calls)
    assert.equal(wrapped.driver.reads, bare.driver.reads)
  })
}

test('with nothing matching yet, an action waits for it as Mobilewright does', async () => {
  const { driver, device } = await fakeDevice(screenOf(), screenOf(), SETTINGS)

  await wrap({ device }).screen.getByTestId('button_a').tap()

  assert.deepEqual(driver.calls, [['tap', 200, 2040]])
})

test('with an invisible match ahead of the visible one, an action goes to the visible one', async () => {
  // A ViewPager keeps the next page laid out off screen, ahead of the shown one in the tree
  const pager = screenOf(
    node({
      identifier: 'com.example:id/page_title',
      text: 'Next',
      isVisible: false,
      bounds: { x: 1080, y: 300, width: 600, height: 80 },
    }),
    node({
      identifier: 'com.example:id/page_title',
      text: 'This one',
      bounds: { x: 0, y: 300, width: 600, height: 80 },
    }),
  )
  const bare = await fakeDevice(pager)
  const wrapped = await fakeDevice(pager)

  await bare.device.screen.getByTestId('page_title').nth(1).tap()
  await wrap({ device: wrapped.device }).screen.getByTestId('page_title').tap()

  assert.deepEqual(wrapped.driver.calls, [['tap', 300, 340]])
  assert.equal(wrapped.driver.reads, bare.driver.reads)
})

test("the screen's own calls go to the device", async () => {
  const { driver, device } = await fakeDevice(SETTINGS)
  const { screen } = wrap({ device })

  assert.equal(await screen.viewTree(), SETTINGS)
  assert.deepEqual(await screen.screenshot({ scale: 0.5 }), Buffer.from('png'))
  await screen.swipe('up', { distance: 300 })
  await screen.pressButton('BACK')

  assert.deepEqual(driver.calls, [
    ['screenshot', { scale: 0.5 }],
    ['swipe', 'up', { distance: 300 }],
    ['pressButton', 'BACK'],
  ])
})

test('device.info() names the device Mobilewright connected', async () => {
  const { device } = await fakeDevice(SETTINGS)

  assert.deepEqual(wrap({ device }).device.info(), { id: 'emulator-5554', platform: 'android' })
})

test('a device gets one façade, and one hook, however often it is wrapped', async () => {
  const { device } = await fakeDevice(SETTINGS)

  assert.equal(wrap({ device }), wrap({ device }))
})

test('so does a stand-in that hands on to the device: the hook is one per driver', async () => {
  const { device } = await fakeDevice(SETTINGS)

  assert.equal(wrap({ device: new Proxy(device, {}) }), wrap({ device }))
})

test('app.launch() stops the App first, then starts it with its launch activity', async () => {
  const { driver, device } = await fakeDevice(SETTINGS)

  await wrapApp(device, { bundleId: 'com.example.app', launchActivity: '.Login' }).launch()

  assert.deepEqual(driver.calls, [
    ['terminateApp', 'com.example.app'],
    ['launchApp', 'com.example.app', { activity: '.Login' }],
  ])
})

test('app.terminate() stops the App, and app.deeplink() opens the URL', async () => {
  const { driver, device } = await fakeDevice(SETTINGS)
  const app = wrapApp(device, { bundleId: 'com.example.app' })

  await app.terminate()
  await app.deeplink('example://list')

  assert.deepEqual(driver.calls, [
    ['terminateApp', 'com.example.app'],
    ['openUrl', 'example://list'],
  ])
})
