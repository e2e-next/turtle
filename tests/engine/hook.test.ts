// The hook on a device's reads, driven through the façade over Mobilewright's real Screen on a
// driver that plays synthetic trees back: the last tree and the read counts, and the interrupts,
// which every read checks in the tree it returned.
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { wrap } from '../../src/engine/mobilewright.ts'
import type { Interrupt, ViewNode } from '../../src/engine/types.ts'
import { TurtleError } from '../../src/errors.ts'
import { FakeDriver, fakeDevice, node, screenOf } from '../support/fake-driver.ts'

const LIKE = node({
  identifier: 'com.example:id/button_a',
  type: 'android.widget.Button',
  text: 'Button A',
  bounds: { x: 100, y: 2000, width: 200, height: 80 },
})
const NOT_NOW = node({
  type: 'android.widget.Button',
  text: 'Not now',
  bounds: { x: 400, y: 1800, width: 280, height: 100 },
})
const MAYBE_LATER = node({
  type: 'android.widget.Button',
  text: 'Maybe later',
  bounds: { x: 400, y: 1600, width: 280, height: 100 },
})

const HOME = screenOf(LIKE)
/** A sheet over the home screen */
const SHEET = screenOf(LIKE, node({ text: 'Verify your profile' }), NOT_NOW)

const VERIFY_SHEET: Interrupt = {
  name: 'verify-sheet',
  when: (screen) => screen.getByText('Not now'),
  handle: (locator) => locator.tap(),
}
const FIRST_LIKE: Interrupt = {
  name: 'popup-a',
  when: (screen) => screen.getByText('Maybe later'),
  handle: (locator) => locator.tap(),
}

/** A device that shows the trees, with the interrupts installed in its hook */
async function setup(interrupts: Interrupt[], ...trees: ViewNode[][]) {
  const { driver, device } = await fakeDevice(...trees)
  const { screen, hook } = wrap({ device })
  hook.install(interrupts)
  return { driver, screen, hook }
}

test('the hook keeps the last tree read from the device, and counts the reads', async () => {
  const discover = screenOf(node({ text: 'Screen A' }))
  const { driver, screen, hook } = await setup([], HOME, discover)
  assert.equal(hook.lastTree, null)

  await screen.viewTree()
  await screen.getByText('Screen A').tap()

  assert.equal(hook.lastTree, discover)
  // The tree a strict check hands on to the action is not a second read
  assert.equal(driver.reads, 3)
  assert.equal(hook.dumps, 3)
  assert.ok(hook.dumpMs >= 0)
})

test('an interrupt on screen is handled at once, and the caller gets the tree after it', async () => {
  const { driver, screen, hook } = await setup([VERIFY_SHEET], SHEET)
  driver.onTap = () => driver.show(HOME)

  assert.equal(await screen.viewTree(), HOME)
  assert.deepEqual(driver.calls, [['tap', 540, 1850]])
  assert.deepEqual(hook.handled, ['verify-sheet'])
  assert.equal(hook.lastTree, HOME)
})

test('an interrupt in the way of an action is handled first, and the action goes on', async () => {
  const { driver, screen, hook } = await setup([VERIFY_SHEET], SHEET)
  driver.onTap = () => driver.show(HOME)

  await screen.getByTestId('button_a').tap()

  assert.deepEqual(driver.calls, [
    ['tap', 540, 1850],
    ['tap', 200, 2040],
  ])
  assert.deepEqual(hook.handled, ['verify-sheet'])
})

test('the check costs no read, and only a visible match sets an interrupt off', async () => {
  const hidden = screenOf(LIKE, node({ ...NOT_NOW, isVisible: false }))
  const { driver, screen, hook } = await setup([VERIFY_SHEET], hidden)

  assert.equal(await screen.viewTree(), hidden)
  assert.equal(driver.reads, 1)
  assert.deepEqual(driver.calls, [])
  assert.deepEqual(hook.handled, [])
})

test('except() turns interrupts off by name, and leaves the others on', async () => {
  const { driver, screen, hook } = await setup(
    [VERIFY_SHEET, FIRST_LIKE],
    screenOf(LIKE, NOT_NOW, MAYBE_LATER),
  )

  hook.except('verify-sheet')
  await screen.viewTree()

  assert.deepEqual(hook.handled, ['popup-a'])
  assert.deepEqual(driver.calls, [['tap', 540, 1650]])
})

test('one interrupt more than 5 times in a step is INTERRUPT_LOOP, until resetStep()', async () => {
  const stuck: Interrupt = { ...VERIFY_SHEET, handle: async () => {} }
  const { screen, hook } = await setup([stuck], SHEET)

  for (let read = 0; read < 5; read += 1) await screen.viewTree()
  await assert.rejects(screen.viewTree(), (error) => {
    assert.ok(error instanceof TurtleError)
    assert.equal(error.code, 'INTERRUPT_LOOP')
    assert.deepEqual(error.data, { interrupt: 'verify-sheet', handled: 5 })
    return true
  })
  assert.equal(hook.handled.length, 5)

  hook.resetStep()
  await screen.viewTree()
  assert.equal(hook.handled.length, 6)
})

test('reads made while an interrupt is handled do not check the interrupts again', async () => {
  const looking: Interrupt = {
    ...VERIFY_SHEET,
    handle: async (locator, screen) => {
      await screen.viewTree()
      await locator.tap()
    },
  }
  const { driver, screen, hook } = await setup([looking], SHEET)
  driver.onTap = () => driver.show(HOME)

  assert.equal(await screen.viewTree(), HOME)
  assert.deepEqual(hook.handled, ['verify-sheet'])
})

test("an interrupt handled while an action waits: its handler's reads leave the action be, which then goes to its element behind the dialog", async () => {
  const title = (fields: Partial<ViewNode>) =>
    node({
      identifier: 'com.example:id/page_title',
      text: 'Page title',
      bounds: { x: 0, y: 300, width: 600, height: 80 },
      ...fields,
    })
  // The sheet's own title has the id of the page's, which the handler's reads see twice
  const sheet = screenOf(
    title({}),
    title({ text: 'Verify', bounds: { x: 0, y: 1500, width: 600, height: 80 } }),
    NOT_NOW,
  )
  // Behind it, the next page is laid out off screen, ahead of the shown one
  const behind = screenOf(
    title({ text: 'Next', isVisible: false, bounds: { x: 1080, y: 300, width: 600, height: 80 } }),
    title({}),
  )
  const looking: Interrupt = {
    ...VERIFY_SHEET,
    handle: async (locator, screen) => {
      await screen.viewTree()
      await locator.tap()
    },
  }
  const { driver, screen, hook } = await setup([looking], screenOf(title({})), sheet)
  driver.onTap = () => {
    driver.show(behind)
    driver.onTap = undefined
  }

  await screen.getByTestId('page_title').tap()

  assert.deepEqual(driver.calls, [
    ['tap', 540, 1850],
    ['tap', 300, 340],
  ])
  assert.deepEqual(hook.handled, ['verify-sheet'])
})

test('a handler that fails fails the read, and the next read checks again', async () => {
  let attempts = 0
  const failing: Interrupt = {
    ...VERIFY_SHEET,
    handle: async () => {
      attempts += 1
      throw new Error('no button to tap')
    },
  }
  const { screen } = await setup([failing], SHEET)

  await assert.rejects(screen.viewTree(), /no button to tap/)
  await assert.rejects(screen.viewTree(), /no button to tap/)
  assert.equal(attempts, 2)
})

test("the first tree read in a step is kept as the screen the step started on, till the next step; so is the last, which a step that read nothing has none of, rather than the step before's", async () => {
  const discover = screenOf(node({ text: 'Screen A' }))
  const { screen, hook } = await setup([], HOME, discover, SHEET)
  assert.equal(hook.firstTree, null)

  await screen.viewTree()
  await screen.viewTree()
  assert.deepEqual([hook.firstTree, hook.lastTree], [HOME, discover])

  hook.resetStep()
  assert.deepEqual([hook.firstTree, hook.lastTree], [null, null])
  await screen.viewTree()
  assert.deepEqual([hook.firstTree, hook.lastTree], [SHEET, SHEET])
})

test('the screen a step started on is the one read, an interrupt on it and all', async () => {
  const { driver, screen, hook } = await setup([VERIFY_SHEET], SHEET)
  driver.onTap = () => driver.show(HOME)

  hook.resetStep()
  await screen.viewTree()

  assert.deepEqual([hook.firstTree, hook.lastTree], [SHEET, HOME])
})

test('each interrupt handled is logged to the step under way, as it is handled, a handler that fails too', async () => {
  const failing: Interrupt = {
    ...FIRST_LIKE,
    handle: async () => {
      throw new Error('no button to tap')
    },
  }
  const { driver, screen, hook } = await setup([VERIFY_SHEET, failing], SHEET)
  driver.onTap = () => driver.show(screenOf(LIKE, MAYBE_LATER))
  const logged: unknown[] = []
  hook.log = (entry) => logged.push(entry)

  const before = performance.now()
  await screen.viewTree()
  await assert.rejects(screen.viewTree(), /no button to tap/)

  // With the tap verify-sheet's handler makes, which the façade logs
  const handled = logged.filter((entry) => Object.hasOwn(entry as object, 'interrupt'))
  assert.deepEqual(
    handled.map((entry) => (entry as { interrupt: string }).interrupt),
    ['verify-sheet', 'popup-a'],
  )
  const [first, second] = handled as { at: number }[]
  assert.ok(before <= first!.at && first!.at <= second!.at && second!.at <= performance.now())
})

test('logged() logs what it does to the step under way: when it started, how long it took, and why it failed', async () => {
  const { hook } = await setup([], HOME)
  const logged: { at: number; code: string; ms: number; error?: unknown }[] = []

  // Nowhere to log to, as in a session: it does its work all the same
  assert.equal(await hook.logged('app.terminate()', async () => 'done'), 'done')
  hook.log = (entry) => void logged.push(entry as (typeof logged)[number])
  const before = performance.now()
  await hook.logged("app.deeplink('example://list')", () => sleep(20))
  const lost = new Error('device gone')
  await assert.rejects(
    hook.logged('app.launch()', async () => {
      throw lost
    }),
    (error) => error === lost,
  )

  assert.deepEqual(
    logged.map(({ code, error }) => [code, error]),
    [
      ["app.deeplink('example://list')", undefined],
      ['app.launch()', lost],
    ],
  )
  assert.equal('error' in logged[0]!, false)
  assert.ok(logged[0]!.at >= before && logged[0]!.ms >= 19 && logged[1]!.at >= logged[0]!.at)
})

test("stop() fails every read from then on with the error given, one under way as well, and keeps what was read: a step the case's timeout cut short stops polling the device while the fixtures are torn down", async () => {
  // The device answers a read once the test lets it: the hook keeps the driver's read as it finds it
  const original = FakeDriver.prototype.getViewHierarchy
  let gate = Promise.resolve()
  FakeDriver.prototype.getViewHierarchy = async function (this: FakeDriver) {
    await gate
    return original.call(this)
  }
  try {
    const { driver, screen, hook } = await setup([], HOME, HOME, HOME)
    await screen.viewTree()
    const stopped = new Error("the case's timeout cut this step short")
    let answer!: () => void
    gate = new Promise<void>((resolve) => (answer = resolve))
    const underWay = screen.viewTree()
    await sleep(10)

    hook.stop(stopped)
    answer()

    await assert.rejects(underWay, (error) => error === stopped)
    await assert.rejects(screen.viewTree(), (error) => error === stopped)
    await assert.rejects(screen.getByText('Button A').tap(), (error) => error === stopped)
    assert.deepEqual([hook.lastTree, driver.reads], [HOME, 2])
    assert.equal(hook.stopped, stopped)
  } finally {
    FakeDriver.prototype.getViewHierarchy = original
  }
})
