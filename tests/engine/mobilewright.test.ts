// The façade over Mobilewright's real Device, Screen and Locator, on a driver that plays synthetic
// trees back. Where Mobilewright does the work, the façade is held to what the same call does
// without it: the same driver calls, and no more reads of the device.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Device, type Locator as MwLocator } from '@mobilewright/core'
import { MobilecliDriver, RpcClient } from '@mobilewright/driver-mobilecli'
import type { MobilewrightDriver } from '@mobilewright/protocol'
import { type Adb, KEYBOARD_READ } from '../../src/engine/android.ts'
import type { Done, Handled, Hook } from '../../src/engine/hook.ts'
import type { RunSync } from '../../src/engine/ios.ts'
import { type Exec, iosSnapshotFiles, localeArguments } from '../../src/engine/ios-app.ts'
import { saveSnapshot as saveOffPhone } from '../../src/engine/ios-device.ts'
import {
  type AppTarget,
  connect,
  appNotResponding,
  deviceNotReady,
  type Driver,
  listDevices,
  literal,
  mobilecliDriver,
  onAgentCheckFailure,
  unwrap,
  wrap as realWrap,
  wrapApp,
} from '../../src/engine/mobilewright.ts'
import type { Locator, ViewNode } from '../../src/engine/types.ts'
import { TurtleError } from '../../src/errors.ts'
import { alive, freePort } from '../../src/session/mobilecli.ts'
import {
  avdName,
  devices,
  dumpsys,
  fakeAdb,
  SCREEN_READ,
  screenState,
  tarBytes,
  topResumed,
} from '../support/fake-adb.ts'
import { FakeDriver, fakeDevice, fakeDeviceOn, node, screenOf } from '../support/fake-driver.ts'
import { fakeMobilecli } from '../support/fake-mobilecli.ts'
import {
  buildOf,
  DEVICECTL,
  type Iphone,
  iphone,
  PHONE,
  phoneExec,
} from '../support/fake-iphone.ts'
import { APP, fakeExec, simulator, UDID } from '../support/fake-simulator.ts'
import { tempDir } from '../support/temp.ts'

/** wrap() with an adb that has no device online, as on a machine with none, and an iOS agent that
 *  is never busy: the tests reach no real device, whatever is plugged in (engine-tests-real-adb).
 *  A test that reads adb, or asks the agent, passes its own */
const wrap = (options: Parameters<typeof realWrap>[0]) =>
  realWrap({ adb: fakeAdb().adb, busy: async () => false, ...options })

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

test('literal() writes what nobody can see as an escape, and is still a literal of the same string', () => {
  const values = [
    'Tap me\uFE0F',
    'zero\u200Bwidth',
    'joiner\u200D',
    '\uFEFFmark',
    'soft\u00ADhyphen',
    'variant\u{E0100}',
    'next line\u0085',
    'line\u2028separator',
    `it's "new"\n\\`,
  ]

  assert.deepEqual(values.map(literal), [
    "'Tap me\\uFE0F'",
    "'zero\\u200Bwidth'",
    "'joiner\\u200D'",
    "'\\uFEFFmark'",
    "'soft\\u00ADhyphen'",
    "'variant\\u{E0100}'",
    "'next line\\u0085'",
    "'line\\u2028separator'",
    `'it\\'s "new"\\n\\\\'`,
  ])
  for (const value of values) assert.equal(new Function(`return ${literal(value)}`)(), value)
  // What one sees stays as it is: an accent that combines, an emoji, Chinese
  for (const value of ['Cafe\u0301', 'Delta 🙂', '中文字']) {
    assert.equal(literal(value), `'${value}'`)
  }
})

test('literal() writes an array as one, in an object too, as a network matcher shows the JSON it expects', () => {
  assert.equal(literal([]), '[]')
  assert.equal(
    literal({ rows: [{ id: 'a' }, { id: 'b' }], ids: [1, 'x'] }),
    "{ rows: [{ id: 'a' }, { id: 'b' }], ids: [1, 'x'] }",
  )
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

test("an iOS text field's text is what was typed into it, its value, not its label", async () => {
  const { device } = await fakeDevice(
    screenOf(node({ identifier: 'name', type: 'TextField', label: 'Name', value: 'Ada' })),
  )

  assert.equal(await wrap({ device }).screen.getByTestId('name').getText(), 'Ada')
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

test('an action whose element has gone is ASSERTION_FAILED, not-found, with what Mobilewright said', async () => {
  const { driver, device } = await fakeDevice(SETTINGS)
  const { screen } = wrap({ device })
  // The screen changed since the locator was written
  driver.show(screenOf(TITLE))

  await assert.rejects(screen.getByTestId('button_a').tap({ timeout: 50 }), (error) => {
    assert.ok(error instanceof TurtleError)
    assert.equal(error.code, 'ASSERTION_FAILED')
    assert.equal(error.message, "getByTestId('button_a').tap(): no matching element after 50 ms")
    assert.match(error.hint ?? '', /observe again/)
    const { elapsed, ...data } = error.data as { elapsed: number }
    assert.deepEqual(data, {
      kind: 'not-found',
      action: 'tap',
      locator: "getByTestId('button_a')",
      reason: 'Locator: no matching element found after 50ms',
    })
    // Mobilewright's deadline counts whole ms of Date.now(), so its wait can end a little short of
    // the 50 ms performance.now() measures: 49, once rounded
    assert.ok(elapsed >= 45, String(elapsed))
    return true
  })

  // A failure other than the wait for an element to act on is in Mobilewright's words
  const scroll = screen.getByTestId('button_a').scrollIntoView({ maxSwipes: 1 })
  await assert.rejects(scroll, (error) => {
    assert.ok(error instanceof TurtleError)
    assert.equal(
      error.message,
      "getByTestId('button_a').scrollIntoView(): Element not scrolled into view after 1 swipes",
    )
    assert.equal((error.data as { kind: string }).kind, 'not-found')
    return true
  })
})

test('an element there that cannot take the action is a mismatch, whatever the action', async () => {
  const { device } = await fakeDevice(SETTINGS)
  const { screen } = wrap({ device })
  const failures: [string, () => Promise<unknown>, string][] = [
    ['tap', () => screen.getByTestId('banner').tap({ timeout: 50 }), 'not visible'],
    ['longPress', () => screen.getByTestId('save').longPress({ timeout: 50 }), 'not enabled'],
    ['fill', () => screen.getByTestId('save').fill('x', { timeout: 50 }), 'not enabled'],
    ['swipe', () => screen.getByTestId('banner').swipe('up', { timeout: 50 }), 'not visible'],
  ]

  for (const [action, call, state] of failures) {
    await assert.rejects(call(), (error) => {
      assert.ok(error instanceof TurtleError)
      assert.equal(error.code, 'ASSERTION_FAILED')
      assert.match(
        error.message,
        new RegExp(`\\.${action}\\(\\): the element is ${state} after 50 ms$`),
      )
      const data = error.data as Record<string, unknown>
      assert.deepEqual(
        [data.kind, data.action, data.reason],
        ['mismatch', action, `Locator: element found but ${state} after 50ms`],
      )
      return true
    })
  }
})

test("the failure's first frame is the caller's line, and any other failure of an action is thrown as it is", async () => {
  const { driver, device } = await fakeDevice(SETTINGS)
  const { screen } = wrap({ device })

  const gone = await screen
    .getByTestId('gone')
    .tap({ timeout: 10 })
    .then(
      () => assert.fail('it tapped'),
      (error: unknown) => error as Error,
    )
  const first = gone.stack?.split('\n').find((line) => line.trimStart().startsWith('at '))
  assert.ok(first?.includes(fileURLToPath(import.meta.url)), gone.stack)

  const lost = new Error('the device went away')
  driver.onTap = () => {
    throw lost
  }
  await assert.rejects(screen.getByTestId('button_a').tap(), (error) => error === lost)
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
  // Up, which ends on the screen: one that would not ends inside it (iter-2), as a test below has
  { name: 'swipe', ours: (l) => l.swipe('up'), theirs: (l) => l.swipe({ direction: 'up' }) },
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

test('a swipe that would end off the screen ends inside it, short of the edge; one that ends on it goes as it would have (iter-2)', async () => {
  // A card in the upper half, as the one whose swipe up the device refused with negative coordinates
  const CARD = node({ identifier: 'card', bounds: { x: 42, y: 700, width: 996, height: 609 } })
  const { device, driver } = await fakeDevice(screenOf(CARD, LIKE))
  const { screen } = wrap({ device })
  const swipes = () => driver.calls.filter(([method]) => method === 'swipe')

  await screen.getByTestId('card').swipe('up')
  await screen.getByTestId('card').swipe('down')
  await screen.getByTestId('button_a').swipe('left')
  await screen.getByTestId('button_a').swipe('right')
  await screen.swipe('up')
  await screen.swipe('down', { distance: 3000 })

  // The card's center, as Mobilewright rounds it, is at y 1005 of 2400: up, 1005 less 5% of 2400;
  // down, half the screen as ever. Button A's at x 200 of 1080: left, 200 less 54; right, half the
  // screen as ever
  assert.deepEqual(swipes(), [
    ['swipe', 'up', { startX: 540, startY: 1005, distance: 885 }],
    ['swipe', 'down', { startX: 540, startY: 1005 }],
    ['swipe', 'left', { startX: 200, startY: 2040, distance: 146 }],
    ['swipe', 'right', { startX: 200, startY: 2040 }],
    ['swipe', 'up', undefined],
    ['swipe', 'down', { distance: 1080 }],
  ])
})

/** What the hook logs to the step under way, as [code, error] for an action and the interrupt's
 *  name for an interrupt; `entries` the entries as they are */
function logOf(hook: Hook) {
  const entries: (Done | Handled)[] = []
  hook.log = (entry) => void entries.push(entry)
  const lines = () =>
    entries.map((entry) => ('interrupt' in entry ? entry.interrupt : [entry.code, entry.error]))
  return { entries, lines }
}

test('tap({ position }) taps that place on the element, shares of its width and height, after the wait a tap has; a share outside 0 to 1 is USAGE (iter-3)', async () => {
  const { device, driver } = await fakeDevice(screenOf(LIKE, SAVE))
  const { screen } = wrap({ device })

  await screen.getByText('Button A').tap({ position: { x: 0.1, y: 0.5 } })

  // LIKE is at (100,2000), 200 by 80; a share of 1 is its last pixel (review 3)
  await screen.getByText('Button A').tap({ position: { x: 1, y: 1 } })
  assert.deepEqual(driver.calls, [
    ['tap', 120, 2040],
    ['tap', 299, 2079],
  ])
  await assert.rejects(screen.getByText('Button A').tap({ position: { x: 1.5, y: 0 } }), {
    code: 'USAGE',
  })
  // A disabled one is not tapped, at a place or at its center
  await assert.rejects(
    screen.getByText('Save').tap({ position: { x: 0.5, y: 0.5 }, timeout: 50 }),
    {
      code: 'ASSERTION_FAILED',
    },
  )
  assert.equal(driver.calls.length, 2)
})

test('swipe(direction, { distance, duration }) swipes that share of the element, centered on it, that fast; one that would still end off the screen ends inside it; with neither, as Mobilewright does; a distance outside above 0 to 1 is USAGE (iter-3)', async () => {
  const CAROUSEL = node({
    identifier: 'com.example:id/carousel',
    bounds: { x: 84, y: 800, width: 912, height: 600 },
  })
  // Half off the screen to its left, 1080 wide
  const SLID = node({
    identifier: 'com.example:id/slid',
    bounds: { x: -540, y: 1500, width: 1080, height: 300 },
  })
  const { device, driver } = await fakeDevice(screenOf(CAROUSEL, SLID))
  const { screen } = wrap({ device })

  await screen.getByTestId('carousel').swipe('left', { distance: 0.8, duration: 150 })
  await screen.getByTestId('carousel').swipe('down', { distance: 0.5 })
  await screen.getByTestId('slid').swipe('left', { distance: 1 })

  assert.deepEqual(driver.calls, [
    ['swipe', 'left', { startX: 905, startY: 1100, distance: 730, duration: 150 }],
    // 0.5 of 600 is 300, from 150 above the center to 150 below it
    ['swipe', 'down', { startX: 540, startY: 950, distance: 300 }],
    // From its last pixel, 539, to its first: the screen leaves room for 539 less a margin of 54
    ['swipe', 'left', { startX: 539, startY: 1650, distance: 485 }],
  ])
  driver.calls.length = 0
  // Its whole width, from its last pixel to its first, both within it and on the screen (review 3)
  const { device: wide, driver: wideDriver } = await fakeDevice(
    screenOf(
      node({
        identifier: 'com.example:id/pager',
        bounds: { x: 0, y: 800, width: 1080, height: 600 },
      }),
    ),
  )
  await wrap({ device: wide }).screen.getByTestId('pager').swipe('left', { distance: 1 })
  // A duration alone: from the center, as far as Mobilewright goes by default
  await wrap({ device: wide }).screen.getByTestId('pager').swipe('right', { duration: 80 })
  assert.deepEqual(wideDriver.calls, [
    ['swipe', 'left', { startX: 1079, startY: 1100, distance: 1079 }],
    ['swipe', 'right', { startX: 540, startY: 1100, duration: 80 }],
  ])
  await assert.rejects(screen.getByTestId('carousel').swipe('left', { distance: 1.5 }), {
    code: 'USAGE',
  })
  await assert.rejects(screen.getByTestId('carousel').swipe('left', { duration: 0 }), {
    code: 'USAGE',
  })

  // With neither, the same driver calls as Mobilewright's own swipe
  const bare = await fakeDevice(screenOf(CAROUSEL))
  const wrapped = await fakeDevice(screenOf(CAROUSEL))
  await bare.device.screen.getByTestId('carousel').swipe({ direction: 'left' })
  await wrap({ device: wrapped.device }).screen.getByTestId('carousel').swipe('left')
  assert.deepEqual(wrapped.driver.calls, bare.driver.calls)
})

test('tap({ times, interval }) taps the one place that many times, the element found once, the interval waited between two; a count that is not a whole number from 1, or an interval without one, is USAGE (iter-3)', async () => {
  const { device, driver } = await fakeDevice(screenOf(LIKE))
  const { screen } = wrap({ device })
  const at: number[] = []
  const tap = driver.tap.bind(driver)
  driver.tap = async (x, y) => {
    at.push(performance.now())
    return tap(x, y)
  }

  // As many reads as one tap, which Mobilewright makes
  const once = await fakeDevice(screenOf(LIKE))
  await once.device.screen.getByText('Button A').tap()
  await screen.getByText('Button A').tap({ times: 3, interval: 100 })

  // LIKE's center, (200,2040), three times
  assert.deepEqual(driver.calls, [
    ['tap', 200, 2040],
    ['tap', 200, 2040],
    ['tap', 200, 2040],
  ])
  assert.equal(driver.reads, once.driver.reads)
  assert.ok(at[1]! - at[0]! >= 99 && at[2]! - at[1]! >= 99, `${at}`)
  for (const opts of [
    { times: 0 },
    { times: 1.5 },
    { interval: 100 },
    { times: 2, interval: -1 },
  ]) {
    await assert.rejects(
      screen.getByText('Button A').tap(opts),
      { code: 'USAGE' },
      JSON.stringify(opts),
    )
  }
  assert.equal(driver.calls.length, 3)
})

test('tap({ times }) whose first tap fails rejects with that failure, after the taps sent, and leaves no rejection unhandled to end the process', async () => {
  const { device, driver } = await fakeDevice(screenOf(LIKE))
  const { screen } = wrap({ device })
  const loose: unknown[] = []
  const note = (reason: unknown) => void loose.push(reason)
  process.on('unhandledRejection', note)
  let taps = 0
  driver.tap = async () => {
    taps += 1
    if (taps === 1) throw new Error('agent timed out on port 1 after 10s')
  }

  await assert.rejects(screen.getByText('Button A').tap({ times: 2 }), /agent timed out/)
  await new Promise((resolve) => setTimeout(resolve, 50))
  process.off('unhandledRejection', note)

  assert.deepEqual(loose, [])
  assert.equal(taps, 2)
})

test('tap({ times }) sends each tap 100 ms after the one before by default, not once that one is done: on a device whose tap takes 300 ms, two taps 100 ms apart are a double tap, where two 300 ms apart are two single ones', async () => {
  const { device, driver } = await fakeDevice(screenOf(LIKE))
  const { screen } = wrap({ device })
  const sent: number[] = []
  const done: number[] = []
  const tap = driver.tap.bind(driver)
  driver.tap = async (x, y) => {
    sent.push(performance.now())
    await new Promise((resolve) => setTimeout(resolve, 300))
    await tap(x, y)
    done.push(performance.now())
  }

  const started = performance.now()
  await screen.getByText('Button A').tap({ times: 2 })

  const gap = sent[1]! - sent[0]!
  assert.ok(gap >= 95 && gap < 200, `${gap} ms`)
  // Every tap done before tap() resolves
  assert.equal(done.length, 2)
  assert.ok(performance.now() - started >= 395)
})

test("on iOS, tap({ times: 2 }) is mobilecli's double tap, sent once, where a tap would go: the element's center, or the position given, the element found once (mobilewright-upgrade)", async () => {
  const once = await fakeDeviceOn('ios', screenOf(LIKE))
  await wrap({ device: once.device }).screen.getByText('Button A').tap()
  const { device, driver } = await fakeDeviceOn('ios', screenOf(LIKE))
  const { screen, hook } = wrap({ device })

  await screen.getByText('Button A').tap({ times: 2 })

  assert.deepEqual(once.driver.calls, [['tap', 200, 2040]])
  assert.deepEqual(driver.calls, [['device.io.doubletap', { x: 200, y: 2040 }]])
  assert.equal(driver.reads, once.driver.reads)

  await screen.getByText('Button A').tap({ times: 2, position: { x: 0.25, y: 0.5 } })

  assert.deepEqual(driver.calls[1], ['device.io.doubletap', { x: 150, y: 2040 }])
  assert.equal(hook.tapping, undefined)
})

test('on iOS, tap({ times }) of more than two, or with an interval, is USAGE that says what there is, with no tap sent and the screen not read: mobilecli drops some of three taps or more, and has its own time between two. times: 1 at a place taps once (ios-double-tap, mobilewright-upgrade)', async () => {
  const { device, driver } = await fakeDeviceOn('ios', screenOf(LIKE))
  const { screen } = wrap({ device })

  for (const [opts, said] of [
    [{ times: 3 }, 'tap({ times: 3 })'],
    [{ times: 2, interval: 100 }, 'tap({ times: 2, interval: 100 })'],
    [
      { times: 3, interval: 1000, position: { x: 0.5, y: 0.2 } },
      'tap({ times: 3, interval: 1000 })',
    ],
  ] as const) {
    const error = await screen
      .getByText('Button A')
      .tap(opts)
      .then(
        () => assert.fail('it tapped'),
        (error: unknown) => error,
      )

    assert.ok(error instanceof TurtleError, `${error}`)
    assert.equal(error.code, 'USAGE')
    assert.equal(error.message, `${said} cannot be sent on iOS`)
    assert.match(error.hint ?? '', /a double tap, tap\(\{ times: 2 \}\) with no interval/)
    assert.match(error.hint ?? '', /not checked/)
  }
  assert.deepEqual(driver.calls, [])
  assert.equal(driver.reads, 0)

  await screen.getByText('Button A').tap({ times: 1, position: { x: 0.5, y: 0.2 } })

  assert.equal(driver.calls.length, 1)
  assert.equal(driver.calls[0]![0], 'tap')
  // A times no platform takes is said as on Android
  await assert.rejects(screen.getByText('Button A').tap({ times: 1.5 }), /a whole number from 1/)
})

test("a tap at a place, a tap repeated and an element's swipe with a distance are each a step of Mobilewright's to a runner that reports them, as a plain tap is (iter-3, review 5)", async () => {
  const { device } = await fakeDevice(screenOf(LIKE))
  const titles: string[] = []
  device.setStepFn((title: string, body: () => Promise<unknown>) => {
    titles.push(title)
    return body()
  })
  const { screen } = wrap({ device })

  await screen.getByText('Button A').tap()
  await screen.getByText('Button A').tap({ position: { x: 0.1, y: 0.5 } })
  await screen.getByText('Button A').tap({ times: 2 })
  await screen.getByText('Button A').swipe('left', { distance: 0.5 })

  assert.deepEqual(titles, [
    'locator.tap()',
    'locator.tap()',
    'locator.tap()',
    'locator.swipe(left)',
  ])
})

test("the screen's size, which the hook reads once, is 0 by 0 where the read fails, and read again the next time (iter-3, review 2)", async () => {
  const { device, driver } = await fakeDevice(screenOf(LIKE))
  let reads = 0
  driver.getScreenSize = async () => {
    reads += 1
    if (reads === 1) throw new Error('RPC call "device.info" timed out after 30000ms')
    return { width: 1080, height: 2400, scale: 1 }
  }
  const { hook } = wrap({ device })

  assert.deepEqual(await hook.screenSize(), { width: 0, height: 0 })
  assert.deepEqual(await hook.screenSize(), { width: 1080, height: 2400, scale: 1 })
  assert.deepEqual(await hook.screenSize(), { width: 1080, height: 2400, scale: 1 })
  assert.equal(reads, 2)
})

test('each action logs itself to the step under way as the case writes it, with when it started and how long it took', async () => {
  const { device } = await fakeDevice(SETTINGS)
  const { screen, hook } = wrap({ device })
  const { entries, lines } = logOf(hook)
  const button = screen.getByTestId('button_a')

  const before = performance.now()
  await button.tap()
  await button.tap({ timeout: 1000 })
  await button.longPress()
  await button.fill("it's me")
  await button.clear()
  await button.swipe('left')
  await button.scrollIntoView({ maxSwipes: 2 })
  await screen.getByText('Ada').nth(0).screenshot()

  assert.deepEqual(lines(), [
    ["screen.getByTestId('button_a').tap()", undefined],
    ["screen.getByTestId('button_a').tap({ timeout: 1000 })", undefined],
    ["screen.getByTestId('button_a').longPress()", undefined],
    ["screen.getByTestId('button_a').fill('it\\'s me')", undefined],
    ["screen.getByTestId('button_a').clear()", undefined],
    ["screen.getByTestId('button_a').swipe('left')", undefined],
    ["screen.getByTestId('button_a').scrollIntoView({ maxSwipes: 2 })", undefined],
    ["screen.getByText('Ada').nth(0).screenshot()", undefined],
  ])
  const done = entries as Done[]
  assert.ok(done[0]!.at >= before && done.every(({ ms }) => ms >= 0))
  assert.ok(done.every((entry, i) => i === 0 || entry.at >= done[i - 1]!.at + done[i - 1]!.ms))
})

test('an action that fails is logged with the failure the case gets', async () => {
  const { device } = await fakeDevice(SETTINGS)
  const { screen, hook } = wrap({ device })
  const { lines } = logOf(hook)

  const failure = await screen
    .getByTestId('gone')
    .tap({ timeout: 10 })
    .then(
      () => assert.fail('it tapped'),
      (error: unknown) => error,
    )

  assert.deepEqual(lines(), [["screen.getByTestId('gone').tap({ timeout: 10 })", failure]])
})

test("an interrupt's handler logs its actions after the interrupt, in the action they stopped", async () => {
  const { driver, device } = await fakeDevice(
    screenOf(LIKE, node({ text: 'Not now', bounds: { x: 400, y: 1800, width: 280, height: 100 } })),
  )
  const { screen, hook } = wrap({ device })
  hook.install([
    { name: 'verify-sheet', when: (s) => s.getByText('Not now'), handle: (l) => l.tap() },
  ])
  driver.onTap = () => {
    driver.show(SETTINGS)
    driver.onTap = undefined
  }
  const { entries, lines } = logOf(hook)

  await screen.getByTestId('button_a').tap()

  assert.deepEqual(lines(), [
    'verify-sheet',
    ["screen.getByText('Not now').tap()", undefined],
    ["screen.getByTestId('button_a').tap()", undefined],
  ])
  const [handled, handler, tap] = entries as [Handled, Done, Done]
  assert.ok(tap.at <= handled.at && handled.at <= handler.at)
})

test("the screen's swipe and pressButton are logged as actions; its reads are not", async () => {
  const { device } = await fakeDevice(SETTINGS)
  const { screen, hook } = wrap({ device })
  const { lines } = logOf(hook)

  await screen.viewTree()
  await screen.screenshot()
  await screen.swipe('up', { distance: 300 })
  await screen.pressButton('BACK')
  await screen.getByTestId('button_a').count()

  assert.deepEqual(lines(), [
    ["screen.swipe('up', { distance: 300 })", undefined],
    ["screen.pressButton('BACK')", undefined],
  ])
})

test('with nothing matching yet, an action waits for it as Mobilewright does', async () => {
  const { driver, device } = await fakeDevice(screenOf(), screenOf(), SETTINGS)

  await wrap({ device }).screen.getByTestId('button_a').tap()

  assert.deepEqual(driver.calls, [['tap', 200, 2040]])
})

const SHOWN_PAGE = node({
  identifier: 'com.example:id/page_title',
  text: 'This one',
  bounds: { x: 0, y: 300, width: 600, height: 80 },
})
const NEXT_PAGE = node({
  identifier: 'com.example:id/page_title',
  text: 'Next',
  isVisible: false,
  bounds: { x: 1080, y: 300, width: 600, height: 80 },
})
// A ViewPager keeps the next page laid out off screen, ahead of the shown one in the tree
const PAGER = screenOf(NEXT_PAGE, SHOWN_PAGE)

test('with an invisible match ahead of the visible one, an action goes to the visible one', async () => {
  const bare = await fakeDevice(PAGER)
  const wrapped = await fakeDevice(PAGER)

  await bare.device.screen.getByTestId('page_title').nth(1).tap()
  await wrap({ device: wrapped.device }).screen.getByTestId('page_title').tap()

  assert.deepEqual(wrapped.driver.calls, [['tap', 300, 340]])
  assert.equal(wrapped.driver.reads, bare.driver.reads)
})

test('right after a navigation, an action waits for the visible match the page shows once it loads, reading no more often', async () => {
  const loading = screenOf(node({ type: 'android.widget.ProgressBar' }))
  const bare = await fakeDevice(loading, PAGER)
  const wrapped = await fakeDevice(loading, PAGER)

  await bare.device.screen.getByTestId('page_title').nth(1).tap()
  await wrap({ device: wrapped.device }).screen.getByTestId('page_title').tap()

  assert.deepEqual(wrapped.driver.calls, [['tap', 300, 340]])
  assert.equal(wrapped.driver.reads, bare.driver.reads)
})

test('a match that comes in ahead of the visible one while the action waits leaves it on its element', async () => {
  // The next page is laid out between the strict check and Mobilewright's check that the element
  // stays put
  const { driver, device } = await fakeDevice(screenOf(SHOWN_PAGE), PAGER)

  await wrap({ device }).screen.getByTestId('page_title').tap()

  assert.deepEqual(driver.calls, [['tap', 300, 340]])
})

/** A field low on the screen, and a clickable bar over its lower part, as a form's submit bar */
const FIELD_B = node({
  type: 'android.widget.EditText',
  identifier: 'com.example:id/field_b',
  bounds: { x: 0, y: 1800, width: 1080, height: 126 },
})
const BAR = node({
  type: 'android.view.View',
  identifier: 'com.example:id/bar_a',
  bounds: { x: 0, y: 1750, width: 1080, height: 300 },
  raw: { clickable: true },
})

test("a fill or a clear whose point a clickable node drawn over the field holds fails as covered, naming it, before it taps; one drawn under it, or the field's own child, is no cover; a tap or a long press goes as before, as the tree does not say what an elevation lifts", async () => {
  const { driver, device } = await fakeDevice(screenOf(FIELD_B, BAR))
  const { screen } = wrap({ device })

  for (const act of [
    () => screen.getByTestId('field_b').fill('29928'),
    () => screen.getByTestId('field_b').clear(),
  ]) {
    const error = await act().then(
      () => assert.fail('it acted'),
      (error: unknown) => error as TurtleError,
    )
    assert.equal(error.code, 'ASSERTION_FAILED')
    assert.match(
      error.message,
      /^getByTestId\('field_b'\)\.(?:fill|clear)\(\): covered: the point it taps, \(540,1863\), is on id=bar_a \(0,1750,1080,300\), drawn over it, which would take the tap$/,
    )
    assert.match(error.hint ?? '', /scroll/)
  }
  assert.deepEqual(driver.calls, [])
  // A toolbar raised by its elevation over a later clickable view reads the same in the tree
  await screen.getByTestId('field_b').tap()
  await screen.getByTestId('field_b').longPress()
  assert.deepEqual(
    (driver.calls as unknown[][]).map(([call]) => call),
    ['tap', 'longPress'],
  )

  const under = await fakeDevice(screenOf(BAR, FIELD_B))
  await wrap({ device: under.device }).screen.getByTestId('field_b').fill('29928')
  assert.deepEqual(under.driver.calls[0], ['tap', 540, 1863])
  const inside = await fakeDevice(screenOf({ ...FIELD_B, children: [{ ...BAR, children: [] }] }))
  await wrap({ device: inside.device }).screen.getByTestId('field_b').fill('29928')
  assert.deepEqual(inside.driver.calls[0], ['tap', 540, 1863])
})

test('a fill whose field is covered while the page has yet to scroll it into the open waits for it to come out, and taps it where it is then, as Playwright waits while another element would take a click', async () => {
  // The page brings the field up over the bar a frame or more after the focus moved, as Pond's
  // checkout does on an emulator slow to draw: the first reads find the field still and covered
  const up = { ...FIELD_B, bounds: { ...FIELD_B.bounds, y: 1500 } }
  const covered = screenOf(FIELD_B, BAR)
  const { driver, device } = await fakeDevice(covered, covered, covered, screenOf(up, BAR))

  await wrap({ device }).screen.getByTestId('field_b').fill('29928')

  assert.deepEqual(driver.calls, [
    ['tap', 540, 1563],
    ['fill', '29928'],
  ])
})

test('a tap, a long press or a fill whose point the keyboard holds, with a text field focused, fails as covered by it, by its frame the window manager gives; with the keyboard down, or the point above it, it taps', async () => {
  const focused = { ...FIELD_B, isFocused: true }
  const high = node({
    ...FIELD_B,
    identifier: 'com.example:id/field_a',
    bounds: { x: 0, y: 600, width: 1080, height: 126 },
  })
  const ime = (visible: boolean) =>
    `        InsetsSource id=3 type=ime frame=[0,1394][1080,2400] visibleFrame=[0,1394][1080,2400] visible=${visible} flags= sideHint=NONE boundingRects=null\n`
  let shown = true
  const { adb } = fakeAdb({ devices: devices('emulator-5554 device') })
  const keyboard: Adb = async (args) =>
    args.join(' ') === `-s emulator-5554 shell ${KEYBOARD_READ}`
      ? Buffer.from(ime(shown))
      : adb(args)
  const { driver, device } = await fakeDevice(screenOf(high, focused))
  const { screen } = wrap({ device, adb: keyboard })

  const error = await screen
    .getByTestId('field_b')
    .fill('29928')
    .then(
      () => assert.fail('it filled'),
      (error: unknown) => error as TurtleError,
    )
  // The keyboard is over everything: a tap and a long press under it fail too
  const others: string[] = []
  for (const act of [
    () => screen.getByTestId('field_b').tap(),
    () => screen.getByTestId('field_b').longPress(),
  ]) {
    others.push(
      await act().then(
        () => 'acted',
        (error: unknown) => (error as TurtleError).message,
      ),
    )
  }
  await screen.getByTestId('field_a').fill('Portland')
  shown = false
  await screen.getByTestId('field_b').fill('29928')

  assert.equal(error.code, 'ASSERTION_FAILED')
  assert.match(
    error.message,
    /^getByTestId\('field_b'\)\.fill\(\): covered: the point it taps, \(540,1863\), is under the keyboard \(0,1394,1080,1006\), which the screen's tree does not show$/,
  )
  // The hint names the call a case has, on screen
  assert.match(
    error.hint ?? '',
    /screen\.pressButton\('BACK'\) in a case, act press BACK in a session/,
  )
  assert.match(others[0]!, /\.tap\(\): covered: .* under the keyboard/)
  assert.match(others[1]!, /\.longPress\(\): covered: .* under the keyboard/)
  assert.deepEqual(
    driver.calls.filter(([call]) => call === 'tap' || call === 'longPress'),
    [
      ['tap', 540, 663],
      ['tap', 540, 1863],
    ],
  )
})

test("a second visible match while the action waits is AMBIGUOUS_LOCATOR from the caller's line, and nothing is tapped", async () => {
  const other = node({ ...NEXT_PAGE, text: 'Other', isVisible: true, bounds: SHOWN_PAGE.bounds })
  const shifted = { ...SHOWN_PAGE, bounds: { x: 0, y: 400, width: 600, height: 80 } }
  const { driver, device } = await fakeDevice(screenOf(SHOWN_PAGE), screenOf(other, shifted))

  const error = await wrap({ device })
    .screen.getByTestId('page_title')
    .tap()
    .then(
      () => assert.fail('it tapped'),
      (error: unknown) => error as TurtleError,
    )

  assert.equal(error.code, 'AMBIGUOUS_LOCATOR')
  assert.equal(error.message, "getByTestId('page_title') matches 2 visible elements")
  const first = error.stack?.split('\n').find((line) => line.trimStart().startsWith('at '))
  assert.ok(first?.includes(fileURLToPath(import.meta.url)), error.stack)
  assert.deepEqual(driver.calls, [])
})

test('two actions that overlap without nesting, as when a case leaves out an await, each re-aim while both wait, and each takes its own aim back: none is left once both are done', async () => {
  const SHOWN_ROW = node({
    identifier: 'com.example:id/row_title',
    text: 'This row',
    bounds: { x: 0, y: 500, width: 600, height: 80 },
  })
  const NEXT_ROW = node({
    ...SHOWN_ROW,
    text: 'Next row',
    isVisible: false,
    bounds: { x: 1080, y: 500, width: 600, height: 80 },
  })
  const loading = screenOf(node({ type: 'android.widget.ProgressBar' }))
  const { driver, device } = await fakeDevice(
    loading,
    loading,
    screenOf(NEXT_PAGE, SHOWN_PAGE, NEXT_ROW, SHOWN_ROW),
  )
  const { screen, hook } = wrap({ device })

  const first = screen.getByTestId('page_title').tap()
  const second = screen.getByTestId('row_title').tap()
  await Promise.all([first, second])

  // The first ended first, and each tapped its visible match, not the first match in the tree
  assert.deepEqual(driver.calls, [
    ['tap', 300, 340],
    ['tap', 300, 540],
  ])
  assert.equal(hook.aims.size, 0)
  // No aim of a finished action is left to fail a read of anyone else's: two visible matches of
  // the first's locator are no concern of a plain read
  driver.show(
    screenOf(SHOWN_PAGE, { ...SHOWN_PAGE, bounds: { x: 0, y: 400, width: 600, height: 80 } }),
  )
  await screen.viewTree()
})

const CONVERSATIONS: ViewNode[] = JSON.parse(
  readFileSync(new URL('../fixtures/trees/conversations.json', import.meta.url), 'utf8'),
)

test("a chain matches a node once, however many of its ancestors the chain's parent matches", async () => {
  // listitem is any LinearLayout: the All tab, the Messages page, and the root of the screen, which
  // each hold the tab's text
  const { driver, device } = await fakeDevice(CONVERSATIONS)
  const all = wrap({ device }).screen.getByRole('listitem').getByText('All')

  assert.deepEqual(
    (await all.nodes()).map(({ text }) => text),
    ['All'],
  )
  assert.equal(await all.count(), 1)
  assert.equal(await all.getText(), 'All')
  await all.tap()
  assert.deepEqual(driver.calls, [['tap', 186, 578]])
})

/** A row with the id of the rows in it, which holds Ada: a list item whose view is a row too */
const ROW_IN_ROW = node({
  identifier: 'com.example:id/row',
  bounds: { x: 0, y: 600, width: 1080, height: 200 },
  children: [
    node({
      identifier: 'com.example:id/row',
      bounds: { x: 0, y: 600, width: 1080, height: 100 },
      children: [node({ text: 'Ada', bounds: { x: 40, y: 620, width: 300, height: 60 } })],
    }),
  ],
})
/** Another row, its Ada after the first in the tree */
const ROW_AFTER = node({
  identifier: 'com.example:id/row',
  bounds: { x: 0, y: 800, width: 1080, height: 100 },
  children: [node({ text: 'Ada', bounds: { x: 40, y: 820, width: 300, height: 60 } })],
})

test('so does a chain from rows that have one id, one in the other', async () => {
  const { driver, device } = await fakeDevice(screenOf(ROW_IN_ROW))
  const ada = wrap({ device }).screen.getByTestId('row').getByText('Ada')

  assert.equal((await ada.nodes()).length, 1)
  assert.equal(await ada.count(), 1)
  assert.equal(await ada.isVisible(), true)
  await ada.tap()
  assert.deepEqual(driver.calls, [['tap', 190, 650]])
})

test("nth() counts each node once, and Mobilewright acts on that node's first place in its own list", async () => {
  const tree = screenOf(ROW_IN_ROW, ROW_AFTER)
  const { driver, device } = await fakeDevice(tree)
  const adas = wrap({ device }).screen.getByTestId('row').getByText('Ada')
  // Mobilewright's own list has the first Ada twice, once for each row it is in
  const bare = await fakeDevice(tree)
  const theirs = bare.device.screen.getByTestId('row').getByText('Ada')
  assert.equal(await theirs.count(), 3)
  assert.equal((await theirs.nth(1).boundingBox()).y, 620)

  assert.equal(await adas.count(), 2)
  await assert.rejects(adas.tap(), /matches 2 visible elements/)
  assert.deepEqual(
    (await adas.nth(1).nodes()).map(({ bounds }) => bounds.y),
    [820],
  )
  assert.deepEqual(
    (await adas.last().nodes()).map(({ bounds }) => bounds.y),
    [820],
  )
  await adas.nth(1).tap()
  await adas.first().tap()
  assert.deepEqual(driver.calls, [
    ['tap', 190, 850],
    ['tap', 190, 650],
  ])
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

test("on iOS, screen.pressButton('BACK') is USAGE that says how a person goes back, and nothing reaches the device: iOS has no back button, and mobilecli's answer is an RpcError. Its other buttons go to the device (ios-driver-errors)", async () => {
  const { driver, device } = await fakeDeviceOn('ios', SETTINGS)
  const { screen } = wrap({ device })

  const error = await screen.pressButton('BACK').then(
    () => assert.fail('it pressed'),
    (error: unknown) => error,
  )
  await screen.pressButton('HOME')

  assert.ok(error instanceof TurtleError)
  assert.equal(error.code, 'USAGE')
  assert.equal(error.message, "screen.pressButton('BACK') has no button to press on iOS")
  assert.match(error.hint ?? '', /tap the page's back button, by its testID/)
  assert.match(error.hint ?? '', /screen\.swipe\('right', \{ startX: 1 \}\)/)
  assert.deepEqual(driver.calls, [['pressButton', 'HOME']])
  unwrap(device.driver)
  assert.equal(Object.hasOwn(driver, 'pressButton'), false)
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

test("unwrap() takes the façade off the driver, the methods it replaced as they were: a driver kept from one case to the next, as a run's is, gets a new façade, whose hook alone reads the screen", async () => {
  const { device, driver } = await fakeDevice(SETTINGS)
  // One of the driver's own, which unwrap() puts back as it was; the others are its class's
  const longPress = async () => {}
  driver.longPress = longPress
  const first = wrap({ device })
  await driver.getViewHierarchy()

  unwrap(device.driver)

  for (const name of ['getViewHierarchy', 'swipe', 'tap'] as const) {
    assert.equal(Object.hasOwn(driver, name), false, name)
  }
  assert.equal(driver.longPress, longPress)
  const second = wrap({ device })
  await driver.getViewHierarchy()
  assert.notEqual(second, first)
  assert.notEqual(second.hook, first.hook)
  // A hook over the first would have read through it
  assert.deepEqual([first.hook.dumps, second.hook.dumps, driver.reads], [1, 1, 2])
})

const PKG = 'com.example.app'
/** The read of the activity in front, which the wait for the App launched makes on Android */
const FRONT =
  '-s emulator-5554 shell dumpsys activity activities | grep -e topResumedActivity= -e mResumedActivity:'
/** The read of the screen, which a launch on Android makes first */
const SCREEN = `-s emulator-5554 shell ${SCREEN_READ}`

/** The App on a fake device of the platform, with a fake adb whose calls land in the driver's
 *  calls, so that their order with the driver's shows. The App is in front, once launched. The
 *  snapshots directory starts empty */
async function appOn(
  platform: 'android' | 'ios',
  answers: Record<string, string | Buffer> = {},
  deviceType?: 'emulator' | 'simulator' | 'real',
) {
  const driver = new FakeDriver(SETTINGS)
  const device = new Device(driver as unknown as MobilewrightDriver)
  await device.connect({ platform, deviceType } as Parameters<Device['connect']>[0])
  const fake = fakeAdb({
    devices: devices('emulator-5554 device'),
    [FRONT]: topResumed(`${PKG}/.Login`),
    [SCREEN]: screenState(),
    ...answers,
  })
  const adb: Adb = (args) => {
    driver.calls.push(['adb', args.join(' ')])
    return fake.adb(args)
  }
  const snapshots = tempDir('turtle-snapshots-')
  const app = wrapApp(device, { bundleId: PKG, launchActivity: '.Login', snapshots }, adb)
  return { driver, app, snapshots, device }
}

test("app.launch() stops the App first, then starts it with its launch activity; on Android it waits for the App in front itself, by adb, rather than with Mobilewright's wait: a read, with the App in front", async () => {
  const { driver, app } = await appOn('android')

  await app.launch()

  assert.deepEqual(driver.calls, [
    ['adb', 'devices'],
    ['adb', SCREEN],
    ['terminateApp', PKG],
    ['launchApp', PKG, { activity: '.Login', noWaitAfter: true }],
    ['adb', FRONT],
  ])
})

test("the façade wrapApp() makes reads the device with the App's adb: before a tap on a field in focus, the keyboard by the adb it was given, not by adb on the PATH (engine-tests-real-adb)", async () => {
  const { driver, device } = await appOn('android')

  await wrap({ device }).screen.getByTestId('name').tap()

  assert.deepEqual(
    driver.calls.filter(([call]) => call === 'adb'),
    [
      ['adb', 'devices'],
      ['adb', `-s emulator-5554 shell ${KEYBOARD_READ}`],
    ],
  )
})

test('app.launch({ resume: true }) does not stop the App: it brings it back to the front where it was left, and waits for it there; with a snapshot it is USAGE, and does nothing (iter-3)', async () => {
  const { driver, app } = await appOn('android')

  await app.launch({ resume: true })
  const both = await app.launch({ resume: true, snapshot: 'logged-in' }).then(
    () => assert.fail('it launched'),
    (error: unknown) => error,
  )

  assert.deepEqual(driver.calls, [
    ['adb', 'devices'],
    ['adb', SCREEN],
    ['launchApp', PKG, { activity: '.Login', noWaitAfter: true }],
    ['adb', FRONT],
  ])
  assert.ok(both instanceof TurtleError)
  assert.equal(both.code, 'USAGE')
  assert.match(both.message, /not both: a snapshot is put back with the App stopped$/)
})

test('app.launch() on a screen off or locked is DEVICE_NOT_READY, which says so, at once: it puts back no snapshot, and stops and starts nothing; one it cannot read stops nothing', async () => {
  for (const [said, what] of [
    [screenState('Dozing', true), 'off and locked'],
    [screenState('Asleep'), 'off'],
    [screenState('Awake', true), 'locked'],
  ] as const) {
    const { driver, app, snapshots } = await appOn('android', { [SCREEN]: said })
    writeFileSync(join(snapshots, 'logged-in.tar'), tarBytes())

    const error = await app.launch({ snapshot: 'logged-in' }).then(
      () => assert.fail('it launched'),
      (error: unknown) => error,
    )

    assert.ok(error instanceof TurtleError)
    assert.equal(error.code, 'DEVICE_NOT_READY')
    assert.match(error.message, new RegExp(`^emulator-5554's screen is ${what} \\(`))
    assert.match(error.hint ?? '', /power button and unlock it: turtle neither wakes nor unlocks/)
    assert.deepEqual(driver.calls, [
      ['adb', 'devices'],
      ['adb', SCREEN],
    ])
  }

  const { driver, app } = await appOn('android', { [SCREEN]: '' })
  await app.launch()
  assert.deepEqual(driver.calls.at(-1), ['adb', FRONT])
})

test("app.launch() with an option it does not know, clearState or env, is USAGE that names it, and does nothing: the App's data is put back by a snapshot", async () => {
  const { driver, app } = await appOn('android')

  for (const [opts, named] of [
    [{ clearState: true }, 'clearState'],
    [{ env: { DEBUG: '1' }, snapshot: 'logged-in' }, 'env'],
  ] as const) {
    const error = await app.launch(opts as never).then(
      () => assert.fail('it launched'),
      (error: unknown) => error,
    )
    assert.ok(error instanceof TurtleError)
    assert.equal(error.code, 'USAGE')
    assert.match(error.message, new RegExp(`\\b${named}\\b`))
    assert.match(error.hint ?? '', /snapshot/)
  }
  assert.deepEqual(driver.calls, [])
})

test('app.terminate() stops the App, and app.deeplink() opens the URL', async () => {
  const { driver, app } = await appOn('android')

  await app.terminate()
  await app.deeplink('example://list')

  assert.deepEqual(driver.calls, [
    ['terminateApp', PKG],
    ['openUrl', 'example://list'],
  ])
})

test('app.deeplink() of a URL the device opens nothing for is USAGE, with the URL and what mobilecli said; any other failure is thrown as it is (ios-driver-errors)', async () => {
  const { driver, app } = await appOn('ios')
  // As mobilecli says it on an iOS simulator, through Mobilewright's RpcError
  const said = 'failed to open URL on device 1A2B3C4D-0000-4000-8000-000000000001: exit status 194'
  driver.openUrl = async () => {
    throw new Error(said)
  }

  const error = await app.deeplink('nosuch://list').then(
    () => assert.fail('it opened'),
    (error: unknown) => error,
  )

  assert.ok(error instanceof TurtleError)
  assert.equal(error.code, 'USAGE')
  assert.equal(error.message, 'the device opened nothing for nosuch://list')
  assert.deepEqual(error.data, { url: 'nosuch://list', error: said })
  assert.match(error.hint ?? '', /No App on the device takes the URL/)
  const other = new Error('WebSocket is not connected')
  driver.openUrl = async () => {
    throw other
  }
  assert.equal(await app.deeplink('example://list').catch((error: unknown) => error), other)
})

test('app.deeplink() of a URL no App takes is USAGE on Android too, whose mobilecli says since 1.0.27 what am start said where am exits 0 on it as well (mobilewright-upgrade)', async () => {
  const { driver, app } = await appOn('android')
  const said =
    'failed to open URL on device emulator-5554: failed to open URL nosuch://list: Activity not ' +
    'started, unable to resolve Intent { act=android.intent.action.VIEW dat=nosuch://list flg=0x10000000 }'
  driver.openUrl = async () => {
    throw new Error(said)
  }

  await assert.rejects(app.deeplink('nosuch://list'), {
    code: 'USAGE',
    message: 'the device opened nothing for nosuch://list',
    data: { url: 'nosuch://list', error: said },
  })
})

test('app.launch({ snapshot }) puts the snapshot in place of the App data on the device, then starts the App cold', async () => {
  const { driver, app, snapshots } = await appOn('android')
  const tar = join(snapshots, 'logged-in.tar')
  writeFileSync(tar, tarBytes())

  await app.launch({ snapshot: 'logged-in' })

  assert.deepEqual(driver.calls, [
    ['adb', 'devices'],
    ['adb', SCREEN],
    ['adb', `-s emulator-5554 push ${tar} /data/local/tmp/turtle-snapshot.tar`],
    ['adb', `-s emulator-5554 shell am force-stop ${PKG}`],
    [
      'adb',
      `-s emulator-5554 shell run-as ${PKG} find /data/data/${PKG} -mindepth 1 -maxdepth 1 ! -name lib -exec rm -rf {} +`,
    ],
    [
      'adb',
      `-s emulator-5554 shell run-as ${PKG} tar -x -f /data/local/tmp/turtle-snapshot.tar -C /data/data/${PKG}`,
    ],
    ['adb', '-s emulator-5554 shell rm /data/local/tmp/turtle-snapshot.tar'],
    ['terminateApp', PKG],
    ['launchApp', PKG, { activity: '.Login', noWaitAfter: true }],
    ['adb', FRONT],
  ])
})

test('app.launch({ snapshot }) of another version of the App says so, and starts the App all the same', async (t) => {
  const { driver, app, snapshots } = await appOn('android', {
    [`-s emulator-5554 shell dumpsys package ${PKG}`]: dumpsys('2.11.0', 1130),
  })
  writeFileSync(join(snapshots, 'logged-in.tar'), tarBytes())
  writeFileSync(
    join(snapshots, 'logged-in.json'),
    JSON.stringify({ versionName: '2.10.0', versionCode: 1000, savedAt: '2026-11-01T05:00:00Z' }),
  )
  const warn = t.mock.method(console, 'warn', () => {})

  await app.launch({ snapshot: 'logged-in' })

  assert.equal(warn.mock.callCount(), 1)
  assert.match(String(warn.mock.calls[0]?.arguments[0]), /2\.10\.0 \(1000\).*2\.11\.0 \(1130\)/)
  assert.deepEqual(driver.calls.slice(-3), [
    ['terminateApp', PKG],
    ['launchApp', PKG, { activity: '.Login', noWaitAfter: true }],
    ['adb', FRONT],
  ])
})

test('app.snapshot(name) saves the App data, as it is now, to the snapshots directory', async () => {
  const tarC = `-s emulator-5554 exec-out run-as ${PKG} tar -c -C /data/data/${PKG} .`
  const { driver, app, snapshots } = await appOn('android', {
    [tarC]: tarBytes(),
    [`-s emulator-5554 shell dumpsys package ${PKG}`]: dumpsys('2.11.0', 1130),
  })

  await app.snapshot('fresh')

  assert.deepEqual(driver.calls, [
    ['adb', 'devices'],
    ['adb', tarC],
    ['adb', `-s emulator-5554 shell dumpsys package ${PKG}`],
  ])
  assert.ok(existsSync(join(snapshots, 'fresh.tar')))
  assert.ok(existsSync(join(snapshots, 'fresh.json')))
})

test('app.snapshot(name) does not overwrite a snapshot, unless given { force: true }', async () => {
  const tarC = `-s emulator-5554 exec-out run-as ${PKG} tar -c -C /data/data/${PKG} .`
  const fresh = Buffer.concat([tarBytes(), Buffer.from('fresh')])
  const { app, snapshots } = await appOn('android', {
    [tarC]: fresh,
    [`-s emulator-5554 shell dumpsys package ${PKG}`]: dumpsys('2.11.0', 1130),
  })
  const tar = join(snapshots, 'logged-in.tar')
  writeFileSync(tar, tarBytes())

  await assert.rejects(app.snapshot('logged-in'), { name: 'TurtleError', code: 'USAGE' })
  assert.deepEqual(readFileSync(tar), tarBytes())

  await app.snapshot('logged-in', { force: true })
  assert.deepEqual(readFileSync(tar), fresh)
})

test('app.grantPermissions() grants them to the App', async () => {
  const { driver, app } = await appOn('android')

  await app.grantPermissions(['android.permission.POST_NOTIFICATIONS'])

  assert.deepEqual(driver.calls, [
    ['adb', 'devices'],
    ['adb', `-s emulator-5554 shell pm grant ${PKG} android.permission.POST_NOTIFICATIONS`],
  ])
})

test("the App's calls are logged to the step under way as the case writes them, a failure with it", async () => {
  const { app, device } = await appOn('android')
  const { lines } = logOf(wrap({ device }).hook)

  await app.launch()
  await app.terminate()
  await app.deeplink('example://list')
  await app.grantPermissions(['android.permission.POST_NOTIFICATIONS'])
  const missing = await app.launch({ snapshot: 'logged-in' }).then(
    () => assert.fail('it launched'),
    (error: unknown) => error,
  )

  assert.deepEqual(lines(), [
    ['app.launch()', undefined],
    ['app.terminate()', undefined],
    ["app.deeplink('example://list')", undefined],
    ["app.grantPermissions(['android.permission.POST_NOTIFICATIONS'])", undefined],
    ["app.launch({ snapshot: 'logged-in' })", missing],
  ])
})

/** The App on a fake iOS simulator, booted unless `state` says otherwise: the driver's calls, the
 *  simctl lines run and the reads of the App in front, in order, in `calls`. simctl launch brings
 *  the App to the front, unless `stays` */
async function appOnSimulator({
  state = 'Booted',
  stays = false,
  answers = {} as Record<string, string>,
  target = {} as Partial<AppTarget>,
  envs = [] as (Record<string, string> | undefined)[],
} = {}) {
  const sim = simulator()
  const driver = new FakeDriver(SETTINGS)
  const device = new Device(driver as unknown as MobilewrightDriver)
  await device.connect({ platform: 'ios', deviceId: UDID, deviceType: 'simulator' } as Parameters<
    Device['connect']
  >[0])
  const calls = driver.calls
  // Both reads of the front: Mobilewright's, and the raw one turtle's wait makes
  const front = driver.getForegroundApp.bind(driver)
  driver.getForegroundApp = async () => {
    calls.push(['front'])
    return front()
  }
  const raw = driver.call.bind(driver)
  driver.call = async (method: string) => {
    calls.push(['front'])
    return raw(method)
  }
  const faked = fakeExec(sim, answers)
  const exec: Exec = async (file, args, input, env) => {
    const line = [file, ...args].join(' ')
    if (file === 'xcrun') calls.push(['exec', line])
    const said = await faked.exec(file, args, input)
    if (line.startsWith('xcrun simctl launch ')) envs.push(env)
    if (!stays && line.startsWith(`xcrun simctl launch ${UDID} ${APP}`)) driver.bringToFront(APP)
    return said
  }
  const run: RunSync = (file, args) => {
    calls.push(['run', [file, ...args].join(' ')])
    const devices = { 'iOS-18-3': [{ udid: UDID, state, name: 'iPhone 16' }] }
    return { status: 0, stdout: JSON.stringify({ devices }) }
  }
  const snapshots = tempDir('turtle-snapshots-')
  const app = wrapApp(device, { bundleId: APP, snapshots, ...target }, fakeAdb().adb, { exec, run })
  return { driver, device, calls, app, snapshots, sim }
}

const SIMCTL_LIST = ['run', 'xcrun simctl list devices --json']
const SIMCTL_LAUNCH = ['exec', `xcrun simctl launch ${UDID} ${APP}`]

test("on an iOS simulator, app.launch() finds the simulator booted, reads the front first, which starts mobilecli's agent, stops the App, launches it with simctl, and waits for it in front itself; resumed, it does not stop it (ios-app-snapshot)", async () => {
  const { calls, app } = await appOnSimulator()

  await app.launch()

  assert.deepEqual(calls, [SIMCTL_LIST, ['front'], ['terminateApp', APP], SIMCTL_LAUNCH, ['front']])

  calls.length = 0
  await app.launch({ resume: true })
  assert.deepEqual(calls, [SIMCTL_LIST, ['front'], SIMCTL_LAUNCH, ['front']])
})

test("on an iOS simulator, app.launch() launches the App with the target's launch arguments and environment, the project's language and the case's time zone, each launch (ios-logs-locale-settings)", async () => {
  const envs: (Record<string, string> | undefined)[] = []
  const { calls, app } = await appOnSimulator({
    envs,
    target: {
      launchArguments: ['-AppleLanguages', '(fr)', '-AppleLocale', 'fr'],
      launchEnvironment: { TZ: 'Asia/Tokyo' },
    },
  })

  await app.launch()
  await app.launch({ resume: true })

  const launched = [
    'exec',
    `xcrun simctl launch ${UDID} ${APP} -AppleLanguages (fr) -AppleLocale fr`,
  ]
  assert.deepEqual(
    calls.filter(([kind, line]) => kind === 'exec' && String(line).includes(' launch ')),
    [launched, launched],
  )
  assert.deepEqual(envs, [{ SIMCTL_CHILD_TZ: 'Asia/Tokyo' }, { SIMCTL_CHILD_TZ: 'Asia/Tokyo' }])
})

test('on an iOS simulator, app.launch() launches the App in the time zone a step set last, over the one the target has, whose other environment stays (settings-mid-case)', async () => {
  const envs: (Record<string, string> | undefined)[] = []
  const { device, app } = await appOnSimulator({
    envs,
    target: { launchEnvironment: { TZ: 'Asia/Tokyo', POND: 'on' } },
  })

  await app.launch()
  wrap({ device }).hook.launchEnvironment = { TZ: 'Europe/Paris' }
  await app.launch()

  assert.deepEqual(envs, [
    { SIMCTL_CHILD_TZ: 'Asia/Tokyo', SIMCTL_CHILD_POND: 'on' },
    { SIMCTL_CHILD_TZ: 'Europe/Paris', SIMCTL_CHILD_POND: 'on' },
  ])
})

test('device.settings() hands the settings to what the case set up for them, and is logged to the step as the case writes it, a failure with it (settings-mid-case)', async () => {
  const { device: raw } = await fakeDevice(screenOf(LIKE))
  const { device, hook } = wrap({ device: raw })
  const { lines } = logOf(hook)
  const failure = new TurtleError('DEVICE_NOT_READY', 'another run holds them')
  const given: object[] = []
  hook.settings = async (settings) => {
    given.push(settings)
    if (given.length > 1) throw failure
  }

  await device.settings({ timeZone: 'Asia/Tokyo' })
  await assert.rejects(device.settings({ animations: 'off', timeFormat: '24h' }), failure)

  assert.deepEqual(given, [{ timeZone: 'Asia/Tokyo' }, { animations: 'off', timeFormat: '24h' }])
  assert.deepEqual(lines(), [
    ["device.settings({ timeZone: 'Asia/Tokyo' })", undefined],
    ["device.settings({ animations: 'off', timeFormat: '24h' })", failure],
  ])
})

test("device.settings() of a name or a value settings: does not take, of one where no case is set up for it, or of one past the case's timeout, sets nothing: the first two are USAGE (settings-mid-case)", async () => {
  const { device: raw } = await fakeDevice(screenOf(LIKE))
  const { device, hook } = wrap({ device: raw })

  await assert.rejects(device.settings({ timeZone: 'Asia/Tokyo' }), (error: TurtleError) => {
    assert.equal(error.code, 'USAGE')
    assert.match(error.message, /^device\.settings\(\) works in a case/)
    return true
  })
  let called = 0
  hook.settings = async () => void (called += 1)
  await assert.rejects(
    device.settings({ timeZone: 'Asia/Tokyo', fontScale: '2', timeFormat: '13h' }),
    (error: TurtleError) =>
      error.code === 'USAGE' &&
      error.message ===
        'device.settings(): no setting fontScale: turtle knows animations, timeFormat, timeZone; timeFormat takes 12h or 24h, not 13h',
  )
  const cut = new Error("the case's timeout cut this step short")
  hook.stop(cut)
  await assert.rejects(device.settings({ timeZone: 'Asia/Tokyo' }), cut)
  assert.equal(called, 0)
})

test("on an iOS simulator, app.launch() takes SpringBoard's alert in front, with the App's process running, for the App in front: the permission's alert it asked for before it was stopped stays up over it, and an interrupt closes it", async () => {
  const launchctl = `xcrun simctl spawn ${UDID} launchctl list`
  const { driver, calls, app } = await appOnSimulator({
    stays: true,
    answers: { [launchctl]: `88296\t0\tUIKitApplication:${APP}[d4b8][rb-legacy]\n` },
  })
  driver.bringToFront('com.apple.springboard', '_SBAlertController')

  await app.launch()

  assert.deepEqual(calls.slice(-3), [SIMCTL_LAUNCH, ['front'], ['exec', launchctl]])
})

test('on an iOS simulator shut down, app.launch() is DEVICE_NOT_READY that says so at once, and stops and starts nothing', async () => {
  const { calls, app } = await appOnSimulator({ state: 'Shutdown' })

  await assert.rejects(app.launch(), (error) => {
    assert.ok(error instanceof TurtleError)
    assert.equal(error.code, 'DEVICE_NOT_READY')
    assert.equal(error.message, `simulator ${UDID} is not booted: Shutdown`)
    return true
  })
  assert.deepEqual(calls, [SIMCTL_LIST])
})

test("on an iOS simulator, app.snapshot() saves the App's data under ios/, and app.launch({ snapshot }) puts it back with the App stopped, then launches it", async () => {
  const { calls, app, snapshots, sim } = await appOnSimulator()

  await app.snapshot('logged-in')
  writeFileSync(join(sim.data, 'Documents', 'token.txt'), 'logged-out')
  calls.length = 0
  await app.launch({ snapshot: 'logged-in' })

  assert.ok(existsSync(join(snapshots, 'ios', 'logged-in.tar')))
  assert.equal(existsSync(join(snapshots, 'logged-in.tar')), false)
  assert.equal(readFileSync(join(sim.data, 'Documents', 'token.txt'), 'utf8'), 'logged-in')
  const order = calls.map(([what, line]) =>
    what === 'exec' ? String(line).split(' ').slice(0, 3).join(' ') : what,
  )
  assert.deepEqual(order.slice(0, 4), [
    'run',
    'front',
    'terminateApp',
    'xcrun simctl get_app_container',
  ])
  assert.deepEqual(calls.slice(-2), [SIMCTL_LAUNCH, ['front']])
})

test("a snapshot of the name that this platform has none of, and the other platform has, is USAGE that says it is the other's: one saved on Android is not put back on an iOS simulator, nor one saved on iOS on Android", async () => {
  const ios = await appOnSimulator()
  writeFileSync(join(ios.snapshots, 'logged-in.tar'), tarBytes())
  const android = await appOn('android')
  mkdirSync(join(android.snapshots, 'ios'))
  writeFileSync(join(android.snapshots, 'ios', 'logged-in.tar'), 'tar')

  for (const [{ app }, other, here] of [
    [ios, 'Android', 'iOS'],
    [android, 'iOS', 'Android'],
  ] as const) {
    await assert.rejects(app.launch({ snapshot: 'logged-in' }), (error) => {
      assert.ok(error instanceof TurtleError)
      assert.equal(error.code, 'USAGE')
      assert.equal(
        error.message,
        `snapshot logged-in was saved on ${other}, and is not put back on ${here}`,
      )
      assert.match(error.hint ?? '', /Each platform keeps snapshots of its own/)
      return true
    })
  }
  assert.deepEqual(ios.calls, [SIMCTL_LIST])
  assert.ok(!android.driver.calls.some(([what]) => what === 'terminateApp' || what === 'launchApp'))
})

test("on an iOS simulator, app.grantPermissions() takes the short names, and grants each with simctl privacy; Android's full name is USAGE, and nothing runs", async () => {
  const { calls, app } = await appOnSimulator()

  await app.grantPermissions(['location', 'photos'])
  const full = await app.grantPermissions(['android.permission.CAMERA']).then(
    () => assert.fail('it granted'),
    (error: unknown) => error,
  )

  assert.deepEqual(calls, [
    ['exec', `xcrun simctl get_app_container ${UDID} ${APP} app`],
    ['exec', `xcrun simctl privacy ${UDID} grant location ${APP}`],
    ['exec', `xcrun simctl privacy ${UDID} grant photos ${APP}`],
  ])
  assert.ok(full instanceof TurtleError)
  assert.equal(full.code, 'USAGE')
})

/** The App on a fake iPhone, as appOnSimulator() has it on a simulator: the driver's calls, the
 *  devicectl lines run and the reads of the App in front, in order, in `calls` (ios-real-device) */
async function appOnPhone(
  phone: Iphone = iphone(),
  {
    target = {} as Partial<AppTarget>,
    stays = false,
    proxy = undefined as (() => Promise<string[]>) | undefined,
  } = {},
) {
  const driver = new FakeDriver(SETTINGS)
  const device = new Device(driver as unknown as MobilewrightDriver)
  await device.connect({ platform: 'ios', deviceId: PHONE, deviceType: 'real' } as Parameters<
    Device['connect']
  >[0])
  const calls = driver.calls
  const front = driver.getForegroundApp.bind(driver)
  driver.getForegroundApp = async () => {
    calls.push(['front'])
    return front()
  }
  const raw = driver.call.bind(driver)
  driver.call = async (method: string) => {
    calls.push(['front'])
    return raw(method)
  }
  const faked = phoneExec(phone)
  const exec: Exec = async (file, args, input) => {
    const line = [file, ...args].join(' ')
    if (DEVICECTL.test(line)) calls.push(['exec', line.replace(DEVICECTL, '')])
    const said = await faked.exec(file, args, input)
    if (!stays && line.includes(' device process launch ')) driver.bringToFront(APP)
    return said
  }
  const run: RunSync = () => assert.fail('it asked simctl')
  const snapshots = tempDir('turtle-snapshots-')
  const app = wrapApp(device, { bundleId: APP, snapshots, ...target }, fakeAdb().adb, {
    exec,
    run,
    proxy,
  })
  return { driver, device, calls, app, snapshots, phone }
}

/** What is done to the phone and the App: the calls without what only looks */
const done = (calls: unknown[][]) =>
  calls
    .filter(([what, line]) => what !== 'exec' || !String(line).startsWith('device info '))
    .map(([what, line]) => (what === 'exec' ? String(line) : what))

test("a screen mobilecli answers of with no elements, a dialog's window just up, is read again, and does not pass for one an element has left; one that stays so is empty, on Android and iOS (empty-screen-read)", async () => {
  const button = {
    type: 'Button',
    label: 'Place order',
    rect: { x: 0, y: 0, width: 100, height: 40 },
  }
  for (const platform of ['android', 'ios'] as const) {
    const { driver, device } = await fakeDeviceOn(platform)
    const answers: object[] = []
    let reads = 0
    // Mobilewright's own read, on what mobilecli answers
    driver.getViewHierarchy = MobilecliDriver.prototype.getViewHierarchy
    driver.call = async (_method: string, params?: { format?: string }) => {
      if (params?.format !== undefined) return {} as never
      reads += 1
      return ((answers.length > 1 ? answers.shift() : answers[0]) ?? {}) as never
    }
    const { screen } = wrap({ device })

    answers.push({}, {}, { elements: [button] })
    const tree = await screen.viewTree()
    assert.deepEqual([tree.map(({ label }) => label), reads], [['Place order'], 3], platform)

    answers.splice(0, answers.length, {})
    assert.deepEqual(await screen.viewTree(), [], platform)
  }
})

test('on a real iPhone, a call whose agent did not come up or gave no answer fails with what is in the way, where turtle finds it; else an agent that did not come up is DEVICE_NOT_READY with the switch of UI Automation, and any other failure as it was; a failure of another kind, and one on a simulator, asks nothing (ios-real-device)', async () => {
  // One way mobilecli says its agent did not come up: that it did not get ready has a test of its own
  const down = `error starting agent: failed to launch the runner on device ${PHONE}`
  const silent = 'RPC call "device.dump.ui" timed out after 30000ms'
  const locked = new TurtleError('DEVICE_NOT_READY', 'it is locked')
  const failing = async (said: string, found?: TurtleError, deviceType = 'real') => {
    const driver = new FakeDriver(SETTINGS)
    const device = new Device(driver as unknown as MobilewrightDriver)
    await device.connect({ platform: 'ios', deviceId: PHONE, deviceType } as Parameters<
      Device['connect']
    >[0])
    driver.call = async () => {
      throw new Error(said)
    }
    const asked: string[] = []
    const trouble = async (id: string) => {
      asked.push(id)
      return found
    }
    wrap({ device, trouble, restart: async () => assert.fail('it ended the agent') })
    const error = await driver.call('device.dump.ui').then(
      () => assert.fail('it did not fail'),
      (thrown: unknown) => thrown as TurtleError,
    )
    return { error, asked: asked.length }
  }

  assert.deepEqual(await failing(down, locked), { error: locked, asked: 1 })
  assert.deepEqual(await failing(silent, locked), { error: locked, asked: 1 })
  const { error } = await failing(down)
  assert.equal(error.code, 'DEVICE_NOT_READY')
  assert.match(error.hint!, /Settings > Developer > Enable UI Automation/)
  assert.deepEqual(error.data, { error: down })
  assert.equal((await failing(silent)).error.message, silent)
  for (const other of [
    await failing('failed to tap: no element', locked),
    await failing(down, locked, 'simulator'),
  ]) {
    assert.equal(other.asked, 0)
    assert.notEqual(other.error, locked)
  }
})

test("on a real iPhone, a call that mobilecli's agent did not get ready for, nothing else in the way, ends the agent on the phone, says so, and is made once more: once a step. The fresh one not ready either is DEVICE_NOT_READY in mobilecli's words, with the passcode iOS may ask for; the next step may end it again (ios-real-device)", async (t) => {
  // As mobilecli 1.0.27 said it on "Code" of a runner that ran and never got ready
  const notReady =
    `failed to start agent on device ${PHONE}: failed to wait for agent: timed out waiting for ` +
    'DeviceKit agent to be ready'
  const driver = new FakeDriver(SETTINGS)
  const device = new Device(driver as unknown as MobilewrightDriver)
  await device.connect({ platform: 'ios', deviceId: PHONE, deviceType: 'real' } as Parameters<
    Device['connect']
  >[0])
  let ready = false
  const calls: string[] = []
  driver.call = async (method: string) => {
    calls.push(method)
    if (!ready) throw new Error(notReady)
    return { packageName: APP, activity: undefined }
  }
  const ended: string[] = []
  let fresh = true
  const restart = async (id: string) => {
    ended.push(id)
    ready = fresh
  }
  const { hook } = wrap({ device, trouble: async () => undefined, restart })
  hook.log = () => {}
  const warned = t.mock.method(console, 'warn', () => {})

  assert.deepEqual(await driver.call('device.apps.foreground'), {
    packageName: APP,
    activity: undefined,
  })
  assert.deepEqual(ended, [PHONE])
  assert.deepEqual(calls, ['device.apps.foreground', 'device.apps.foreground'])
  assert.equal(hook.agentRestarts.length, 1)
  assert.deepEqual(
    warned.mock.calls.map(({ arguments: [said] }) => said),
    [
      "turtle: mobilecli's agent on the iPhone did not get ready; turtle ended it and started it again",
    ],
  )

  // In the same step, no second time
  ready = false
  const again = await driver.call('device.dump.ui').then(
    () => assert.fail('it did not fail'),
    (thrown: unknown) => thrown as TurtleError,
  )
  assert.equal(again.code, 'DEVICE_NOT_READY')
  assert.match(again.message, /timed out waiting for DeviceKit agent to be ready$/)
  assert.match(again.hint!, /passcode/)
  assert.match(again.hint!, /turtle device prepare/)
  assert.deepEqual(again.data, { error: notReady })
  assert.deepEqual(ended, [PHONE])

  // The next step may, and a fresh one that does not get ready either fails so at once
  hook.resetStep()
  fresh = false
  calls.length = 0
  const fails = await driver.call('device.apps.foreground').then(
    () => assert.fail('it did not fail'),
    (thrown: unknown) => thrown as TurtleError,
  )
  assert.deepEqual(ended, [PHONE, PHONE])
  assert.deepEqual(calls, ['device.apps.foreground', 'device.apps.foreground'])
  assert.equal(fails.code, 'DEVICE_NOT_READY')
  assert.match(fails.message, /timed out waiting for DeviceKit agent to be ready$/)
  assert.doesNotMatch(fails.message, /in front/)
  assert.equal(hook.agentRestarts.length, 2)
})

test("on a real iPhone, a call that mobilecli's agent did not get ready for, where turtle finds something else in the way, the iPhone locked say, fails with that, and turtle does not end the agent (ios-real-device, fourth review)", async () => {
  const notReady =
    `failed to start agent on device ${PHONE}: failed to wait for agent: timed out waiting for ` +
    'DeviceKit agent to be ready'
  const driver = new FakeDriver(SETTINGS)
  const device = new Device(driver as unknown as MobilewrightDriver)
  await device.connect({ platform: 'ios', deviceId: PHONE, deviceType: 'real' } as Parameters<
    Device['connect']
  >[0])
  driver.call = async () => {
    throw new Error(notReady)
  }
  const locked = new TurtleError(
    'DEVICE_NOT_READY',
    `device ${PHONE} is locked: an App can start behind the lock, but turtle cannot drive it`,
  )
  const ended: string[] = []
  const { hook } = wrap({
    device,
    trouble: async () => locked,
    restart: async (id) => {
      ended.push(id)
    },
  })
  hook.log = () => {}

  const error = await driver.call('device.dump.ui').then(
    () => assert.fail('it did not fail'),
    (thrown: unknown) => thrown,
  )

  assert.equal(error, locked)
  assert.deepEqual(ended, [])
  assert.deepEqual(hook.agentRestarts, [])
})

const PHONE_LAUNCH = `device process launch --device ${PHONE} -- ${APP}`
const PHONE_STOP = `device process terminate --device ${PHONE} --pid 4321 --kill --wait-timeout 10`

test("on a real iPhone, app.launch() reads the front first, which starts mobilecli's agent, stops the App, launches it with devicectl, with the target's launch arguments and environment, the time zone a step set over it, and waits for it in front itself; resumed, it does not stop it; app.terminate() stops it (ios-real-device)", async () => {
  const { calls, app } = await appOnPhone()

  await app.launch()
  assert.deepEqual(done(calls), ['front', PHONE_STOP, PHONE_LAUNCH, 'front'])

  calls.length = 0
  await app.launch({ resume: true })
  assert.deepEqual(done(calls), ['front', PHONE_LAUNCH, 'front'])

  calls.length = 0
  await app.terminate()
  assert.deepEqual(done(calls), [PHONE_STOP.replace('4321', '4322')])

  const abroad = await appOnPhone(iphone({ running: false }), {
    target: {
      launchArguments: ['-AppleLanguages', '(fr)'],
      launchEnvironment: { TZ: 'Asia/Tokyo' },
    },
  })
  await abroad.app.launch()
  wrap({ device: abroad.device }).hook.launchEnvironment = { TZ: 'Europe/Paris' }
  await abroad.app.launch({ resume: true })
  const launched = (zone: string) =>
    `device process launch --device ${PHONE} --environment-variables {"TZ":"${zone}"} -- ${APP} -AppleLanguages (fr)`
  assert.deepEqual(done(abroad.calls), [
    'front',
    launched('Asia/Tokyo'),
    'front',
    'front',
    launched('Europe/Paris'),
    'front',
  ])
})

test("on a real iPhone, each app.launch() asks anew for what sends the App's requests through tunnel, after its language; where there is no way to it, the App is left as it is (ios-real-device)", async () => {
  const ways = ['fd00::2:50001', 'fd00::2:50001', 'fd01::2:50002']
  const { calls, app } = await appOnPhone(iphone(), {
    target: { launchArguments: ['-AppleLanguages', '(fr)'] },
    proxy: async () => {
      const way = ways.shift()
      if (way === undefined) throw new TurtleError('DEVICE_NOT_READY', 'no way')
      return ['-TurtleProxy', way]
    },
  })
  const launched = (way: string) =>
    `device process launch --device ${PHONE} -- ${APP} -AppleLanguages (fr) -TurtleProxy ${way}`

  await app.launch()
  await app.launch({ resume: true })
  await app.launch()
  assert.deepEqual(
    done(calls).filter((line) => String(line).includes(' launch ')),
    [launched('fd00::2:50001'), launched('fd00::2:50001'), launched('fd01::2:50002')],
  )

  calls.length = 0
  await assert.rejects(app.launch(), { message: 'no way' })
  assert.deepEqual(calls, [])
})

test('on a real iPhone, app.launch() launches the App with the hours a step set last, in its AppleLocale (ios-real-device)', async () => {
  const { calls, app, device } = await appOnPhone(iphone(), {
    target: { launchArguments: localeArguments('fr') },
  })
  const { hook } = wrap({ device })

  await app.launch()
  hook.timeFormat = '24h'
  await app.launch()
  hook.timeFormat = '12h'
  await app.launch()

  assert.deepEqual(
    done(calls).flatMap((line) => / -AppleLocale (\S+)/.exec(String(line))?.[1] ?? []),
    ['fr', 'fr@hours=h23', 'fr@hours=h12'],
  )
})

test("on a real iPhone, app.launch() takes SpringBoard's alert in front, with the App's process running, for the App in front, as on a simulator (ios-real-device)", async () => {
  const { driver, calls, app } = await appOnPhone(iphone(), { stays: true })
  driver.bringToFront('com.apple.springboard', '_SBAlertController')

  await app.launch()

  assert.match(String(calls.at(-1)?.[1]), /^device info processes /)
})

test('on a real iPhone, app.launch({ snapshot }) puts back with the App stopped what was saved, then launches it; one there is none of, and one saved on Android, are USAGE with the App left as it is; app.snapshot() goes to the phone (ios-real-device)', async () => {
  const appPath = buildOf()
  const { calls, app, snapshots, phone } = await appOnPhone(iphone(), { target: { appPath } })
  const files = iosSnapshotFiles(snapshots, 'logged-in')
  await saveOffPhone(phoneExec(phone).exec, PHONE, APP, files, { settle: 0 })
  writeFileSync(join(phone.data, 'Documents', 'token.txt'), 'logged-out')

  await app.launch({ snapshot: 'logged-in' })

  assert.equal(readFileSync(join(phone.data, 'Documents', 'token.txt'), 'utf8'), 'logged-in')
  const [front, stop, install, put, start, ...rest] = done(calls)
  assert.deepEqual([front, stop, start, rest], ['front', PHONE_STOP, PHONE_LAUNCH, ['front']])
  assert.equal(install, `device install app --device ${PHONE} ${appPath}`)
  assert.match(String(put), /^device copy to /)

  calls.length = 0
  await assert.rejects(app.launch({ snapshot: 'none' }), { code: 'USAGE' })
  writeFileSync(join(snapshots, 'other.tar'), tarBytes())
  await assert.rejects(app.launch({ snapshot: 'other' }), {
    code: 'USAGE',
    message: 'snapshot other was saved on Android, and is not put back on iOS',
  })
  assert.deepEqual(calls, [])

  // Without the App's build, or with one that is not it, the App is left running as it is
  for (const [target, code] of [
    [{}, 'USAGE'],
    [{ appPath: buildOf({ platform: 'iPhoneSimulator' }) }, 'CONFIG_INVALID'],
  ] as const) {
    const without = await appOnPhone(phone, { target: { ...target, snapshots } })
    await assert.rejects(without.app.launch({ snapshot: 'logged-in' }), { code })
    assert.deepEqual(done(without.calls), [])
  }

  const released = await appOnPhone(iphone({ accessible: false }))
  await assert.rejects(released.app.snapshot('fresh'), {
    code: 'DEVICE_NOT_READY',
    message: `the data of ${APP} on device ${PHONE} cannot be reached from this Mac`,
  })
})

test('on a real iPhone, app.grantPermissions() is USAGE, as iOS has only a person, or the interrupts, answer its dialog, and nothing runs (ios-real-device)', async () => {
  const { calls, app } = await appOnPhone()

  await assert.rejects(app.grantPermissions(['camera']), (error) => {
    assert.ok(error instanceof TurtleError)
    assert.equal(error.code, 'USAGE')
    assert.match(
      error.message,
      /^app\.grantPermissions\(\) works on Android and on an iOS simulator/,
    )
    assert.match(error.hint ?? '', /interrupts/)
    return true
  })
  assert.deepEqual(calls, [])
})

test("on Android, app.grantPermissions() of a short name grants the permissions of it that the App's manifest asks for", async () => {
  const dump = [
    'Packages:',
    `  Package [${PKG}] (6c1e2f0):`,
    '    requested permissions:',
    '      android.permission.ACCESS_FINE_LOCATION',
    '      android.permission.ACCESS_COARSE_LOCATION',
    '    install permissions:',
    '',
  ].join('\n')
  const { driver, app } = await appOn('android', {
    [`-s emulator-5554 shell dumpsys package ${PKG}`]: dump,
  })

  await app.grantPermissions(['location'])

  assert.deepEqual(driver.calls, [
    ['adb', 'devices'],
    ['adb', `-s emulator-5554 shell dumpsys package ${PKG}`],
    ['adb', `-s emulator-5554 shell pm grant ${PKG} android.permission.ACCESS_FINE_LOCATION`],
    ['adb', `-s emulator-5554 shell pm grant ${PKG} android.permission.ACCESS_COARSE_LOCATION`],
  ])
})

test('connect() reaches the device by its mobilecli id and type, and hands on the façade, its hook and the App', async () => {
  const driver = new FakeDriver(SETTINGS)
  const snapshots = tempDir('turtle-snapshots-')
  const { adb, calls } = fakeAdb({
    devices: devices('emulator-5554 device'),
    '-s emulator-5554 emu avd name': avdName('Pixel_8_API_35'),
    [FRONT]: topResumed(`${PKG}/.Login`),
    [SCREEN]: screenState(),
  })

  const { screen, device, hook, app, disconnect } = await connect(
    { id: 'Pixel_8_API_35', platform: 'android', type: 'emulator' },
    { bundleId: PKG, launchActivity: '.Login', snapshots },
    { adb, driver: driver as unknown as Driver },
  )

  // With the type given, Mobilewright connects without listing the devices first
  const { platform, deviceId, deviceType } = driver.connected ?? {}
  assert.deepEqual([platform, deviceId, deviceType], ['android', 'Pixel_8_API_35', 'emulator'])
  assert.deepEqual(device.info(), { id: 'Pixel_8_API_35', platform: 'android' })
  // Reads go through the hook
  assert.equal(await screen.getByTestId('button_a').count(), 1)
  assert.equal(hook.dumps, 1)
  await app.launch()
  await disconnect()
  assert.deepEqual(driver.calls, [
    ['terminateApp', PKG],
    ['launchApp', PKG, { activity: '.Login', noWaitAfter: true }],
    ['disconnect'],
  ])
  // The screen and the App's wait, through the adb given: an emulator, which adb knows by its serial
  assert.deepEqual(calls, ['devices', '-s emulator-5554 emu avd name', SCREEN, FRONT])
})

test('listDevices() is what the driver lists for the platform', async () => {
  const driver = new FakeDriver()
  const pixel = {
    id: 'Pixel_8_API_35',
    name: 'Pixel 8 API 35',
    platform: 'android',
    type: 'emulator',
    state: 'online',
  } as const
  driver.devices = [pixel, { ...pixel, id: 'iPhone', name: 'iPhone', platform: 'ios' }]

  assert.deepEqual(await listDevices('android', driver as unknown as Driver), [pixel])
})

test("mobilecliDriver() is Mobilewright's driver for the mobilecli server on the port of localhost; with none, on Mobilewright's default", () => {
  // Mobilewright's own field: turtle's sessions and runs reach their servers by it (spec, Risks)
  const url = (driver: Driver) => (driver as unknown as { serverUrl: string }).serverUrl

  assert.equal(url(mobilecliDriver(50_123)), 'ws://localhost:50123/ws')
  assert.equal(url(mobilecliDriver()), 'ws://localhost:12000/ws')
})

test("on iOS, mobilecliDriver()'s check of mobilecli's agent as it connects is turtle's, once a process for each device, and none at all where the caller checked it, a session's call after the open: on Android it is Mobilewright's own (ios-driver-errors, mobilewright-upgrade)", async () => {
  const { binary, ran } = fakeMobilecli(tempDir('turtle-mobilecli-'))
  const port = await freePort()
  const lines: string[] = []
  const run = (file: string, args: string[]) => {
    lines.push([file === binary ? 'mobilecli' : file, ...args].join(' '))
    return { status: 0, stdout: file === 'pgrep' ? '' : '{"status":"ok"}' }
  }
  const id = `${process.pid}-agent-once`
  const ios = { deviceId: id, platform: 'ios', deviceType: 'simulator' } as const
  const pixel = {
    deviceId: 'Pixel_8_API_35',
    platform: 'android',
    deviceType: 'emulator',
  } as const
  // The first starts the server, which the others find there
  const first = mobilecliDriver(port, { binary, run, agentChecked: true })
  assert.deepEqual(await first.connect(ios), { deviceId: id, platform: 'ios' })
  try {
    assert.deepEqual(lines, [])
    for (const config of [ios, ios, pixel]) {
      const driver = mobilecliDriver(port, { binary, run })
      const { deviceId, platform, deviceType } = config
      assert.deepEqual(await driver.connect(config), { deviceId, platform })
      // What a run reads the device's type off (deviceType())
      const { session } = driver as unknown as { session: { deviceType: string } }
      assert.equal(session.deviceType, deviceType)
      await driver.disconnect()
    }
  } finally {
    await first.disconnect()
  }
  assert.deepEqual(lines, [
    `mobilecli agent status --device ${id}`,
    'pgrep -f devicekit-iosUITests-Runner',
  ])
  assert.deepEqual(
    ran().map(({ args }) => args.join(' ')),
    [
      `server start --listen localhost:${port}`,
      // Mobilewright's own, which turtle's does not go through
      'agent status --device Pixel_8_API_35',
    ],
  )
})

test('on iOS, the mobilecli server a connection starts, finding none, stops with it, and one it finds there runs on (mobilewright-upgrade)', async () => {
  const { binary, ran } = fakeMobilecli(tempDir('turtle-mobilecli-'))
  const port = await freePort()
  const ios = { deviceId: 'sim', platform: 'ios', deviceType: 'simulator' } as const
  const connected = async () => {
    const driver = mobilecliDriver(port, { binary, agentChecked: true })
    await driver.connect(ios)
    return driver
  }

  const first = await connected()
  const [server] = ran()
  await (await connected()).disconnect()
  assert.equal(alive(server!.pid, process.kill), true)
  await first.disconnect()

  assert.equal(alive(server!.pid, process.kill), false)
  assert.equal(ran().length, 1)
})

test("on iOS, the connection to mobilecli's server has the timeout of the config, which its calls keep to (mobilewright-upgrade)", async () => {
  const { binary } = fakeMobilecli(tempDir('turtle-mobilecli-'))
  const driver = mobilecliDriver(await freePort(), { binary, agentChecked: true })
  await driver.connect({ deviceId: 'sim', platform: 'ios', deviceType: 'simulator', timeout: 200 })

  // The server answers no call
  try {
    await assert.rejects(driver.getViewHierarchy(), /timed out after 200ms/)
  } finally {
    await driver.disconnect()
  }
})

test("what turtle's check of mobilecli's agent throws as Mobilewright connects, a simulator shut down say, the listener hears, with its code, which Playwright drops as it hands the error on: a run's case evidence (ios-ai-triage); and the server the connection started stops, with no connection made to it (mobilewright-upgrade)", async (t) => {
  const id = `${process.pid}-agent-down`
  const { binary, ran } = fakeMobilecli(tempDir('turtle-mobilecli-'))
  const run = (file: string) =>
    file === 'xcrun'
      ? {
          status: 0,
          stdout: JSON.stringify({ devices: { 'iOS 18.3': [{ udid: id, state: 'Shutdown' }] } }),
        }
      : { status: 1, stdout: '{"status":"error","error":"Agent is not installed on the device"}' }
  const heard: unknown[] = []
  const driver = mobilecliDriver(await freePort(), { binary, run })
  const connecting = t.mock.method(RpcClient.prototype, 'connect')
  onAgentCheckFailure((error) => heard.push(error))
  try {
    await assert.rejects(
      driver.connect({ deviceId: id, platform: 'ios', deviceType: 'simulator' }),
      (error: unknown) => error instanceof TurtleError && error.code === 'DEVICE_NOT_READY',
    )
  } finally {
    onAgentCheckFailure(undefined)
  }
  assert.equal(heard.length, 1)
  assert.ok(heard[0] instanceof TurtleError)
  assert.equal(heard[0].code, 'DEVICE_NOT_READY')
  assert.match(heard[0].message, new RegExp(`^simulator ${id} is not booted: Shutdown$`))
  // The check comes first, so that no connection is left open
  assert.equal(connecting.mock.callCount(), 0)
  const [server] = ran()
  assert.equal(alive(server!.pid, process.kill), false)
})

test("mobilecli keeps its daemon in a directory of its version's under ~/.mobilecli, so that two turtles on two versions of it do not restart each other's: the same for the server a run's device pool starts, a session's, and turtle's own calls, and in the processes turtle starts; a MOBILECLI_HOME the user set stays (mobilewright-upgrade)", async () => {
  const home = tempDir('turtle-home-')
  const { binary, ran } = fakeMobilecli(home)
  const src = (file: string) => JSON.stringify(new URL(`../../src/${file}`, import.meta.url).href)
  const ports = [await freePort(), await freePort()]
  // A process of its own: the engine sets it as it loads
  const script = `
    const { mobilecliDriver } = await import(${src('engine/mobilewright.ts')})
    const { ensureServer, stopServer } = await import(${src('session/mobilecli.ts')})
    const { execFileSync } = await import('node:child_process')
    const binary = ${JSON.stringify(binary)}
    // As a run's device pool starts the server, on the driver of the config
    const pool = mobilecliDriver(${ports[0]}, { binary })
    await pool.prepare()
    await pool.dispose()
    const dir = ${JSON.stringify(join(home, 'project', '.turtle'))}
    const { mkdirSync, readFileSync } = await import('node:fs')
    mkdirSync(dir, { recursive: true })
    await ensureServer(dir, binary)
    process.kill(JSON.parse(readFileSync(dir + '/mobilecli.json', 'utf8')).pid)
    // turtle's own call, the check of the agent, in a process turtle started: a run's worker
    execFileSync(process.execPath, ['--input-type=module', '-e',
      'await import(' + JSON.stringify(${src('engine/mobilewright.ts')}) + ');' +
      'const { runSync } = await import(' + JSON.stringify(${src('engine/ios.ts')}) + ');' +
      'runSync(' + JSON.stringify(binary) + ', ["agent", "status"])'])
    console.log(process.env.MOBILECLI_HOME ?? '')
  `
  const told = (given?: string) => {
    const { MOBILECLI_HOME: _, ...env } = process.env
    const { stdout, stderr, status } = spawnSync(
      process.execPath,
      ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', script],
      {
        encoding: 'utf8',
        env: { ...env, HOME: home, ...(given !== undefined && { MOBILECLI_HOME: given }) },
      },
    )
    assert.equal(status, 0, stderr)
    return stdout.trim()
  }

  // Set to nothing, mobilecli takes it for not set
  for (const [given, kept] of [
    [undefined, join(home, '.mobilecli', '1.0.27')],
    ['', join(home, '.mobilecli', '1.0.27')],
    [join(home, 'mine'), join(home, 'mine')],
  ]) {
    const before = ran().length
    assert.equal(told(given), kept)
    const calls = ran().slice(before)
    assert.deepEqual(
      calls.map(({ args, home }) => [args[0], home]),
      [
        ['server', kept],
        ['server', kept],
        ['agent', kept],
      ],
    )
  }
})

test("where the socket of mobilecli's daemon would be too long a path in its version's directory, MOBILECLI_HOME is not set, and the daemon stays in ~/.mobilecli, where a shorter one fits (mobilewright-upgrade)", () => {
  // mobilecli's own limit, in bytes: sizeof(sun_path) without its end
  const most = process.platform === 'darwin' ? 103 : 107
  const { MOBILECLI_HOME: _, ...env } = process.env
  const kept = (over: number) => {
    const room = most - Buffer.byteLength('/é/.mobilecli/1.0.27/daemon.sock') + over
    const home = `/é${'h'.repeat(room)}`
    const { stdout, stderr, status } = spawnSync(
      process.execPath,
      [
        '--disable-warning=ExperimentalWarning',
        '--input-type=module',
        '-e',
        `await import(${JSON.stringify(new URL('../../src/engine/mobilewright.ts', import.meta.url).href)})
        console.log(process.env.MOBILECLI_HOME)`,
      ],
      { encoding: 'utf8', env: { ...env, HOME: home } },
    )
    assert.equal(status, 0, stderr)
    return { home, set: stdout.trim() }
  }

  const fits = kept(0)
  assert.equal(fits.set, join(fits.home, '.mobilecli', '1.0.27'))
  assert.equal(kept(1).set, 'undefined')
})

test("mobilecli saying the App is not on the device, as it stops or starts it, is DEVICE_NOT_READY that names the App and the device, and says to install it, not mobilecli's RpcError (ios-driver-errors)", () => {
  const udid = '1A2B3C4D-0000-4000-8000-000000000001'
  const said = `failed to terminate app on device ${udid}: com.example.app not installed`

  const error = deviceNotReady(new Error(said), 'Open the session again')

  assert.ok(error instanceof TurtleError)
  assert.equal(error.code, 'DEVICE_NOT_READY')
  assert.equal(error.message, `the App com.example.app is not installed on device ${udid}`)
  assert.match(error.hint ?? '', new RegExp(`xcrun simctl install ${udid} <the \\.app>`))
  assert.match(error.hint ?? '', /\. Open the session again$/)
  assert.deepEqual(error.data, { error: said })
  assert.doesNotMatch(deviceNotReady(new Error(said), '')?.hint ?? '', /\. $/)
})

test("the driver's ways of saying it cannot reach the device are DEVICE_NOT_READY, with what it said; nothing else is", () => {
  const hint = 'Open the session again'
  for (const said of [
    'RPC call "device.dump.ui" timed out after 30000ms',
    'Connection to ws://localhost:12000/ws timed out',
    'Failed to connect to ws://localhost:12000/ws: connect ECONNREFUSED 127.0.0.1:12000',
    'WebSocket connection closed (code=1006, reason=no reason)',
    'WebSocket is not connected',
  ]) {
    const error = deviceNotReady(new Error(said), hint)

    assert.ok(error instanceof TurtleError, said)
    assert.deepEqual(
      [error.code, error.hint, error.data],
      ['DEVICE_NOT_READY', hint, { error: said }],
    )
  }
  for (const failure of [
    new TypeError("Cannot read properties of undefined (reading 'children')"),
    new Error('RPC call "device.dump.ui" failed'),
    new Error('device server dump.ui: agent error -32000: no window'),
    new Error('Locator: no matching element found after 5000ms'),
    new TurtleError('STALE_REF', 'e3 is not a ref of the last observe'),
    'RPC call "device.dump.ui" timed out after 30000ms',
  ]) {
    assert.equal(deviceNotReady(failure, hint), undefined, String(failure))
  }
})

test("mobilecli's agent timing out is APP_NOT_RESPONDING: the App frozen on its main thread, or a device too slow for it; nothing else is", () => {
  const said =
    'failed to tap on device emulator-5554: agent timed out on port 52821 after 10s: Post ' +
    '"http://127.0.0.1:52821/rpc": context deadline exceeded'
  const error = appNotResponding(new Error(said), 'Start it again')

  assert.ok(error instanceof TurtleError)
  assert.deepEqual(
    [error.code, error.hint, error.data],
    ['APP_NOT_RESPONDING', 'Start it again', { error: said }],
  )
  for (const failure of [
    new Error('RPC call "device.dump.ui" timed out after 30000ms'),
    new Error('device server dump.ui: agent unreachable on port 52821: connection refused'),
    new TurtleError('STALE_REF', 'agent timed out on port 1 after 1s'),
    said,
  ]) {
    assert.equal(appNotResponding(failure, ''), undefined, String(failure))
  }
})

test("a mobilecli server Mobilewright cannot start, and an App that does not come to the foreground, are DEVICE_NOT_READY as well, with the caller's hint", () => {
  const hint = 'Open the session again'
  for (const [said, message] of [
    // server.js of @mobilewright/driver-mobilecli, which starts one when none answers
    [
      'mobilecli server did not become ready within 10s.\n' +
        'Try starting it manually with: /m/mobilecli-darwin-arm64 server start',
      /mobilecli server did not start/,
    ],
    // device.js of @mobilewright/core, after launchApp
    ['launchApp: timed out waiting for "com.example.app" to be in foreground', /foreground/],
  ] as const) {
    const error = deviceNotReady(new Error(said), hint)

    assert.ok(error instanceof TurtleError, said)
    assert.deepEqual(
      [error.code, error.hint, error.data],
      ['DEVICE_NOT_READY', hint, { error: said }],
    )
    assert.match(error.message, message)
  }
})

test("Mobilewright's test fixture finding no device the project names online, or none in time, and a simulator shut down under a case, is DEVICE_NOT_READY", () => {
  const hint = 'Start the device'
  for (const said of [
    // driver.js of @mobilewright/driver-mobilecli
    'no device matches criteria {"platform":"android","deviceNamePattern":"NoSuchDevice","deviceType":"emulator"}.\n' +
      'Available: Pixel 8 API 35 (Pixel_8_API_35, online)',
    // The same, as a run's worker gets it from the device pool over HTTP (ios-driver-errors)
    'HTTP 503: {"error":"no device matches criteria {\\"platform\\":\\"ios\\",\\"deviceId\\":\\"1A2B3C4D-0000-4000-8000-000000000001\\",\\"deviceType\\":\\"simulator\\"}.\\nNo devices found."}',
    // fixtures.js of @mobilewright/test, and device-pool.js of mobilewright
    'device allocation timed out after 30000ms (use.allocationTimeout)',
    'device allocation timed out after 30000ms',
    // mobilecli, for a call to a simulator shut down since the case took it (ios-ai-triage)
    "failed to start agent on device 1A2B3C4D-0000-4000-8000-000000000001: simulator is offline, use 'mobilecli device boot --device 1A2B3C4D-0000-4000-8000-000000000001' to start the simulator",
  ]) {
    const error = deviceNotReady(new Error(said), hint)

    assert.ok(error instanceof TurtleError, said)
    assert.deepEqual(
      [error.code, error.hint, error.data],
      ['DEVICE_NOT_READY', hint, { error: said }],
    )
  }
})

test('mobilecli kept out of its state directory, as a sandbox keeps it, is DEVICE_NOT_READY that says what it needs, as doctor does: for Codex, the permission profile init --codex writes, not danger-full-access', () => {
  const said = [
    'Command failed: /p/node_modules/@mobilenext/mobilecli-darwin-arm64/mobilecli-darwin-arm64 devices',
    'claim spawn lock: mkdir /Users/ada/.mobilecli/spawn.lock: operation not permitted',
    '',
  ].join('\n')

  const error = deviceNotReady(new Error(said), 'Open the session again')

  assert.ok(error instanceof TurtleError)
  assert.equal(error.code, 'DEVICE_NOT_READY')
  assert.deepEqual(error.data, { error: said })
  assert.match(error.hint ?? '', /~\/\.mobilecli: let it write there/)
  assert.match(error.hint ?? '', /Codex lets it with a permission profile: turtle init --codex/)
  assert.doesNotMatch(error.hint ?? '', /danger-full-access/)
  // Before mobilecli has ever run, its directory is not there to put the lock in
  const first = 'create daemon dir: mkdir /Users/ada/.mobilecli: operation not permitted'
  assert.equal(deviceNotReady(new Error(first), 'Open the session again')?.hint, error.hint)
})

test("mobilecli's agent saying the device refused the touch it injected, on a tap or a swipe, is DEVICE_NOT_READY that says so, with what it said; an agent error of another kind is not (device-refused-event)", () => {
  for (const verb of ['tap', 'swipe']) {
    // As mobilecli says it, through Mobilewright's RpcError
    const said =
      `failed to ${verb} on device R58M41ABCDE: agent error -32603: device refused ` +
      'MotionEvent { action=ACTION_UP, actionButton=0, id[0]=0, x[0]=540.0, y[0]=1200.0 }'

    const error = deviceNotReady(new Error(said), 'Open the session again')

    assert.ok(error instanceof TurtleError, verb)
    assert.equal(error.code, 'DEVICE_NOT_READY')
    assert.equal(error.message, 'the device refused the touch mobilecli injected')
    assert.deepEqual(error.data, { error: said })
    assert.match(error.hint ?? '', /the device's doing, not the App's or the case's/)
  }
  const other = 'failed to tap on device R58M41ABCDE: agent error -32603: element not found'
  assert.equal(deviceNotReady(new Error(other), 'Open the session again'), undefined)
})

test("mobilecli's dump of the screen that came back empty, as uiautomator's does now and then, is DEVICE_NOT_READY on any device; a dump that failed some other way is not", () => {
  const hint = 'Open the session again'
  for (const id of ['Pixel_8_API_35', 'R58M41ABCDE']) {
    // mobilecli's error, as Mobilewright's driver hands it on (rpc-client.js)
    const said = `failed to dump UI from device ${id}: failed to get view tree dump: no XML content found in uiautomator dump`
    const error = deviceNotReady(new Error(said), hint)

    assert.ok(error instanceof TurtleError, said)
    assert.deepEqual(
      [error.code, error.message, error.hint, error.data],
      [
        'DEVICE_NOT_READY',
        "the device's dump of the screen came back empty",
        hint,
        { error: said },
      ],
    )
  }
  // Not seen yet, and for all turtle knows the App's doing
  const other =
    'failed to dump UI from device Pixel_8_API_35: failed to get view tree dump: no hierarchy found in device server dump'
  assert.equal(deviceNotReady(new Error(other), hint), undefined)
})
