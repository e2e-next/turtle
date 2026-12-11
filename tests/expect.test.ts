// tier 0 on the façade over Mobilewright's real Screen, on a driver that plays synthetic trees back:
// what each matcher makes of nodes(), how often and how long it reads, what a failure says, and
// expect.soft, expect.ai and plain values. The runner, Playwright's in a case, is a fake here.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { expect as playwrightExpect } from '../src/engine/index.ts'
import { wrap } from '../src/engine/mobilewright.ts'
import type { Interrupt, ViewNode } from '../src/engine/types.ts'
import { TurtleError } from '../src/errors.ts'
import {
  type Checked,
  createExpect,
  type LocatorAssertions,
  type Tier0Failure,
} from '../src/expect.ts'
import { expect as turtleExpect } from '../src/index.ts'
import { devices, fakeAdb } from './support/fake-adb.ts'
import { fakeDevice, node, screenOf } from './support/fake-driver.ts'

/** The runner's timeout here, in ms: a matcher that never holds reads at 0 and at 20 ms */
const TIMEOUT = 20
const LOCATOR = "getByTestId('it')"

/** A node getByTestId('it') matches */
const item = (fields: Partial<ViewNode> = {}) =>
  node({ identifier: 'com.example:id/it', ...fields })

/** expect on a device that shows the trees, through the façade a case gets. expect.soft's
 *  failures land in `soft`, and what the matchers log to the step in `logged` */
async function setup(...trees: ViewNode[][]) {
  const { driver, device } = await fakeDevice(...trees)
  const { screen, hook } = wrap({ device })
  const soft: TurtleError[] = []
  const logged: Checked[] = []
  const expect = createExpect({
    timeout: () => TIMEOUT,
    failSoftly: (error) => void soft.push(error as TurtleError),
    expect: playwrightExpect,
    log: (checked) => void logged.push(checked),
  })
  return { driver, screen, hook, expect, soft, logged, it: screen.getByTestId('it') }
}

/** A failure with this code and this Tier0Failure, its elapsed aside, for assert.rejects */
function failsWith(code: string, failure: Omit<Tier0Failure, 'elapsed'>) {
  return (error: unknown) => {
    assert.ok(error instanceof TurtleError)
    assert.equal(error.code, code)
    const { elapsed, ...rest } = error.data as Tier0Failure
    assert.deepEqual(rest, failure)
    assert.equal(typeof elapsed, 'number')
    return true
  }
}

interface MatcherCase {
  matcher: string
  call: (assertions: LocatorAssertions) => Promise<void>
  expected: string | number
  /** A screen the matcher holds on, and what it reads there */
  holds: [ViewNode[], string | number]
  /** A screen it does not hold on, and what it reads there */
  fails: [ViewNode[], string | number]
}

const MATCHERS: MatcherCase[] = [
  {
    matcher: 'toBeVisible',
    call: (a) => a.toBeVisible(),
    expected: 'visible',
    holds: [screenOf(item()), 'visible'],
    fails: [screenOf(item({ isVisible: false })), 'hidden'],
  },
  {
    matcher: 'toBeHidden',
    call: (a) => a.toBeHidden(),
    expected: 'hidden',
    holds: [screenOf(item({ isVisible: false })), 'hidden'],
    fails: [screenOf(item()), 'visible'],
  },
  {
    matcher: 'toHaveText',
    call: (a) => a.toHaveText('Tab Two'),
    expected: 'Tab Two',
    holds: [screenOf(item({ text: 'Tab Two' })), 'Tab Two'],
    fails: [screenOf(item({ text: 'Tab two' })), 'Tab two'],
  },
  {
    matcher: 'toContainText',
    call: (a) => a.toContainText('Tab'),
    expected: 'Tab',
    holds: [screenOf(item({ text: 'Tab Two' })), 'Tab Two'],
    fails: [screenOf(item({ text: 'Screen A' })), 'Screen A'],
  },
  {
    matcher: 'toHaveValue',
    call: (a) => a.toHaveValue('Ada'),
    expected: 'Ada',
    holds: [screenOf(item({ value: 'Ada' })), 'Ada'],
    fails: [screenOf(item({ value: 'Grace' })), 'Grace'],
  },
  {
    matcher: 'toHaveCount',
    call: (a) => a.toHaveCount(2),
    expected: 2,
    // Every match counts, visible or not
    holds: [screenOf(item(), item({ isVisible: false })), 2],
    fails: [screenOf(item()), 1],
  },
  {
    matcher: 'toBeEnabled',
    call: (a) => a.toBeEnabled(),
    expected: 'enabled',
    holds: [screenOf(item()), 'enabled'],
    fails: [screenOf(item({ isEnabled: false })), 'disabled'],
  },
  {
    matcher: 'toBeDisabled',
    call: (a) => a.toBeDisabled(),
    expected: 'disabled',
    holds: [screenOf(item({ isEnabled: false })), 'disabled'],
    fails: [screenOf(item()), 'enabled'],
  },
  {
    matcher: 'toBeChecked',
    call: (a) => a.toBeChecked(),
    expected: 'checked',
    holds: [screenOf(item({ isChecked: true })), 'checked'],
    fails: [screenOf(item()), 'unchecked'],
  },
  {
    matcher: 'toBeSelected',
    call: (a) => a.toBeSelected(),
    expected: 'selected',
    holds: [screenOf(item({ isSelected: true })), 'selected'],
    fails: [screenOf(item()), 'unselected'],
  },
  {
    matcher: 'toBeFocused',
    call: (a) => a.toBeFocused(),
    expected: 'focused',
    holds: [screenOf(item({ isFocused: true })), 'focused'],
    fails: [screenOf(item()), 'unfocused'],
  },
  {
    matcher: 'toHaveAttribute',
    call: (a) => a.toHaveAttribute('hint', 'Your name'),
    expected: 'Your name',
    holds: [screenOf(item({ raw: { hint: 'Your name' } })), 'Your name'],
    fails: [screenOf(item({ raw: { hint: 'Name' } })), 'Name'],
  },
]

/** The ones that answer for one element: all but these two, which take every match */
const ONE_ELEMENT = MATCHERS.filter(
  ({ matcher }) => !['toBeHidden', 'toHaveCount'].includes(matcher),
)

for (const { matcher, call, expected, holds, fails } of MATCHERS) {
  test(`${matcher} holds at once, from one read, on a screen that shows it`, async () => {
    const { driver, expect, it } = await setup(holds[0])

    await call(expect(it))

    assert.equal(driver.reads, 1)
  })

  test(`${matcher} fails with what it read last once its time is up, having read till then`, async () => {
    const { driver, expect, it } = await setup(fails[0])
    const started = performance.now()

    await assert.rejects(
      call(expect(it)),
      failsWith('ASSERTION_FAILED', {
        kind: 'mismatch',
        matcher,
        expected,
        actual: fails[1],
        locator: LOCATOR,
      }),
    )
    assert.ok(performance.now() - started >= TIMEOUT)
    assert.ok(driver.reads >= 2)
  })

  test(`.not.${matcher} holds where ${matcher} does not, and fails where it holds`, async () => {
    const failing = await setup(fails[0])
    await call(failing.expect(failing.it).not)
    assert.equal(failing.driver.reads, 1)

    const holding = await setup(holds[0])
    await assert.rejects(
      call(holding.expect(holding.it).not),
      failsWith('ASSERTION_FAILED', {
        kind: 'mismatch',
        matcher: `not.${matcher}`,
        expected,
        actual: holds[1],
        locator: LOCATOR,
      }),
    )
  })
}

test('with nothing matching, the matchers that read an element fail as not-found, .not alike', async () => {
  for (const { matcher, call, expected } of ONE_ELEMENT.filter(
    (m) => m.matcher !== 'toBeVisible',
  )) {
    const { expect, it } = await setup(screenOf())
    const failure = { kind: 'not-found', expected, actual: null, locator: LOCATOR } as const

    await assert.rejects(call(expect(it)), failsWith('ASSERTION_FAILED', { ...failure, matcher }))
    await assert.rejects(
      call(expect(it).not),
      failsWith('ASSERTION_FAILED', { ...failure, matcher: `not.${matcher}` }),
    )
  }
})

test('with nothing matching, toBeHidden and .not.toBeVisible hold; toBeVisible and .not.toBeHidden do not', async () => {
  const { expect, it } = await setup(screenOf())
  const failure = { kind: 'not-found', actual: null, locator: LOCATOR } as const

  await expect(it).toBeHidden()
  await expect(it).not.toBeVisible()
  await assert.rejects(
    expect(it).toBeVisible(),
    failsWith('ASSERTION_FAILED', { ...failure, matcher: 'toBeVisible', expected: 'visible' }),
  )
  await assert.rejects(
    expect(it).not.toBeHidden(),
    failsWith('ASSERTION_FAILED', { ...failure, matcher: 'not.toBeHidden', expected: 'hidden' }),
  )
})

test('with nothing matching, toHaveCount counts 0, and calls it not-found when it wants more', async () => {
  const { expect, it } = await setup(screenOf())
  const failure = { kind: 'not-found', actual: 0, locator: LOCATOR } as const

  await expect(it).toHaveCount(0)
  await expect(it).not.toHaveCount(2)
  await assert.rejects(
    expect(it).toHaveCount(2),
    failsWith('ASSERTION_FAILED', { ...failure, matcher: 'toHaveCount', expected: 2 }),
  )
  await assert.rejects(
    expect(it).not.toHaveCount(0),
    failsWith('ASSERTION_FAILED', { ...failure, matcher: 'not.toHaveCount', expected: 0 }),
  )
})

test('two visible matches fail a one-element matcher at once with AMBIGUOUS_LOCATOR, .not alike', async () => {
  const two = screenOf(item({ text: 'Ada', value: 'Ada' }), item({ text: 'Ada', value: 'Ada' }))
  for (const { matcher, call, expected } of ONE_ELEMENT) {
    for (const not of [false, true]) {
      const { driver, expect, it } = await setup(two)

      await assert.rejects(
        call(not ? expect(it).not : expect(it)),
        failsWith('AMBIGUOUS_LOCATOR', {
          kind: 'ambiguous',
          matcher: not ? `not.${matcher}` : matcher,
          expected,
          actual: 2,
          locator: LOCATOR,
        }),
      )
      assert.equal(driver.reads, 1)
    }
  }
})

test('toHaveCount and toBeHidden take every match as it is: two visible ones are no ambiguity', async () => {
  const { expect, it } = await setup(screenOf(item(), item()))

  await expect(it).toHaveCount(2)
  await expect(it).not.toBeHidden()
  await assert.rejects(
    expect(it).toBeHidden(),
    failsWith('ASSERTION_FAILED', {
      kind: 'mismatch',
      matcher: 'toBeHidden',
      expected: 'hidden',
      actual: 'visible',
      locator: LOCATOR,
    }),
  )
})

test("a chain's node is one match, however many of its ancestors the chain's parent matches", async () => {
  const conversations: ViewNode[] = JSON.parse(
    readFileSync(new URL('./fixtures/trees/conversations.json', import.meta.url), 'utf8'),
  )
  const { screen, expect } = await setup(conversations)
  // listitem is any LinearLayout: the All tab, the Messages page, and the root of the screen, which
  // each hold the tab's text
  const all = screen.getByRole('listitem').getByText('All')

  await expect(all).toHaveCount(1)
  await expect(all).toHaveText('All')
})

test('matches nobody can see do not make a one-element matcher ambiguous: it reads the visible one', async () => {
  // A ViewPager keeps the next page laid out off screen, ahead of the shown one in the tree
  const { expect, it } = await setup(
    screenOf(item({ text: 'Next', isVisible: false }), item({ text: 'This one' })),
  )

  await expect(it).toBeVisible()
  await expect(it).toHaveText('This one')
})

test('the text is the text, else the label, else the value, and runs of whitespace are one space', async () => {
  const { expect, screen } = await setup(
    screenOf(
      node({ identifier: 'com.example:id/title', text: '  Tab \n Two ', label: 'Tab' }),
      node({ identifier: 'com.example:id/tab', label: 'Tab Three', value: '3' }),
      node({ identifier: 'com.example:id/name', value: 'Ada' }),
      node({ identifier: 'com.example:id/empty' }),
    ),
  )
  const title = screen.getByTestId('title')

  await expect(title).toHaveText('Tab Two')
  await expect(title).toHaveText(' Tab  Two')
  await expect(title).toContainText('b T')
  await expect(screen.getByTestId('tab')).toHaveText('Tab Three')
  await expect(screen.getByTestId('name')).toHaveText('Ada')
  await expect(screen.getByTestId('empty')).toHaveText('')
})

test('an element with no text of its own reads the texts inside it, in order, with a space between them', async () => {
  const { expect, screen } = await setup(
    screenOf(
      node({
        identifier: 'com.example:id/row',
        children: [
          node({ identifier: 'com.example:id/title', text: 'Placeholder text' }),
          node({
            children: [
              node({ text: '' }),
              node({ label: 'Team', children: [node({ value: 'Falcon' })] }),
            ],
          }),
        ],
      }),
      node({
        identifier: 'com.example:id/card',
        text: 'Card',
        children: [node({ text: 'inside' })],
      }),
    ),
  )
  const row = screen.getByTestId('row')

  await expect(row).toHaveText('Placeholder text Team Falcon')
  await expect(row).toContainText('Team Falcon')
  await expect(row).not.toContainText('Ada')
  // So a row that shows the text fails .not, as in Playwright
  await assert.rejects(
    expect(row).not.toContainText('Falcon'),
    failsWith('ASSERTION_FAILED', {
      kind: 'mismatch',
      matcher: 'not.toContainText',
      expected: 'Falcon',
      actual: 'Placeholder text Team Falcon',
      locator: "getByTestId('row')",
    }),
  )
  // Text of its own is all an element reads, whatever it holds
  await expect(screen.getByTestId('card')).toHaveText('Card')
})

test('a text field reads only what was typed into it, never the label it holds', async () => {
  // Compose keeps a field's floating label in a child of the field
  const { expect, screen } = await setup(
    screenOf(
      node({
        identifier: 'com.example:id/name',
        type: 'android.widget.EditText',
        children: [node({ text: 'Display name' })],
      }),
    ),
  )
  const field = screen.getByTestId('name')

  await expect(field).toHaveText('')
  await assert.rejects(
    expect(field).toContainText('Display name'),
    failsWith('ASSERTION_FAILED', {
      kind: 'mismatch',
      matcher: 'toContainText',
      expected: 'Display name',
      actual: '',
      locator: "getByTestId('name')",
    }),
  )
})

test('an iOS text field reads what was typed into it, its value, never its own label', async () => {
  // XCUITest has no text: a labelled field's label is what labels it, its value what was typed
  const { expect, screen } = await setup(
    screenOf(
      node({ identifier: 'name', type: 'TextField', label: 'Name', value: 'Ada' }),
      node({ identifier: 'city', type: 'TextField', label: 'City' }),
      node({
        identifier: 'row',
        children: [node({ type: 'TextField', label: 'Code', value: '1234' })],
      }),
    ),
  )

  await expect(screen.getByTestId('name')).toHaveText('Ada')
  await expect(screen.getByTestId('name')).not.toContainText('Name')
  await expect(screen.getByTestId('city')).toHaveText('')
  await expect(screen.getByTestId('row')).toHaveText('1234')
  await assert.rejects(
    expect(screen.getByTestId('name')).toHaveText('Name'),
    failsWith('ASSERTION_FAILED', {
      kind: 'mismatch',
      matcher: 'toHaveText',
      expected: 'Name',
      actual: 'Ada',
      locator: "getByTestId('name')",
    }),
  )
})

test('a pattern is tested against the text with its whitespace runs as one space', async () => {
  const { expect, screen } = await setup(
    screenOf(node({ identifier: 'com.example:id/title', text: ' Tab \n Two' })),
  )
  const title = screen.getByTestId('title')

  await expect(title).toHaveText(/^Tab Two$/)
  await expect(title).toContainText(/ab T/)
  await expect(title).not.toHaveText(/tab/)
})

test('a global pattern answers the same on every read, so that .not cannot pass on the second', async () => {
  const { driver, expect, screen } = await setup(
    screenOf(node({ identifier: 'com.example:id/title', text: 'Tab Two' })),
  )

  await assert.rejects(
    expect(screen.getByTestId('title')).not.toHaveText(/Tab/g),
    failsWith('ASSERTION_FAILED', {
      kind: 'mismatch',
      matcher: 'not.toHaveText',
      expected: '/Tab/g',
      actual: 'Tab Two',
      locator: "getByTestId('title')",
    }),
  )
  assert.ok(driver.reads >= 2)
})

test('a value and an attribute are compared as they are, an attribute as getAttribute() reads it', async () => {
  const { expect, it } = await setup(
    screenOf(item({ value: ' Ada ', raw: { clickable: true, hint: 'Your name' } })),
  )

  await expect(it).toHaveValue(' Ada ')
  await expect(it).not.toHaveValue('Ada')
  await expect(it).toHaveValue(/^ Ada $/)
  await expect(it).toHaveAttribute('clickable', 'true')
  await expect(it).toHaveAttribute('hint', /name/)
  // An attribute the platform did not report has no value, which no value is
  await expect(it).not.toHaveAttribute('password', 'false')
  await assert.rejects(
    expect(it).toHaveAttribute('password', 'false'),
    failsWith('ASSERTION_FAILED', {
      kind: 'mismatch',
      matcher: 'toHaveAttribute',
      expected: 'false',
      actual: null,
      locator: LOCATOR,
    }),
  )
})

test('a matcher that does not hold yet reads again until it does', async () => {
  const { driver, expect, it } = await setup(
    screenOf(item({ text: 'Loading' })),
    screenOf(item({ text: 'Tab Two' })),
  )

  await expect(it).toHaveText('Tab Two', { timeout: 1_000 })

  assert.equal(driver.reads, 2)
})

test('.not waits the same way: for a spinner to go', async () => {
  const { driver, expect, it } = await setup(screenOf(item()), screenOf())

  await expect(it).not.toBeVisible({ timeout: 1_000 })

  assert.equal(driver.reads, 2)
})

/** How far apart the reads of toBeVisible() start, on a device whose reads take `ms` each, and on
 *  which getByTestId('it') shows on the 3rd read */
async function timedReads(ms: number) {
  const { driver, device } = await fakeDevice(screenOf(), screenOf(), screenOf(item()))
  const starts: number[] = []
  const read = driver.getViewHierarchy.bind(driver)
  // Before wrap(), which takes this method's place with the hook's, on top of it
  driver.getViewHierarchy = async () => {
    starts.push(performance.now())
    await sleep(ms)
    return read()
  }
  const { screen } = wrap({ device })
  const expect = createExpect({ timeout: () => 5_000, failSoftly: () => {} })
  await expect(screen.getByTestId('it')).toBeVisible()
  return starts.slice(1).map((start, i) => start - starts[i]!)
}

test('reads start 100 ms apart, and one that takes longer is followed at once', async () => {
  const fast = await timedReads(0)
  const slow = await timedReads(120)

  assert.equal(fast.length, 2)
  // A timer can fire a little early or late, but waiting 100 ms after a slow read would be 220
  assert.ok(
    fast.every((gap) => gap >= 95 && gap < 150),
    `fast reads ${fast.join(', ')} ms apart`,
  )
  assert.ok(
    slow.every((gap) => gap >= 115 && gap < 170),
    `slow reads ${slow.join(', ')} ms apart`,
  )
})

test("a matcher given no timeout takes the runner's, and { timeout } overrides it", async () => {
  const { expect, it } = await setup(screenOf())

  await assert.rejects(expect(it).toBeVisible(), { message: /after 20 ms$/ })
  const started = performance.now()
  await assert.rejects(expect(it).toBeVisible({ timeout: 60 }), { message: /after 60 ms$/ })
  assert.ok(performance.now() - started >= 60)
})

test('the message is the expect call as the case wrote it, and what went wrong', async () => {
  const { expect, screen } = await setup(
    screenOf(
      node({ identifier: 'com.example:id/heading_text', text: 'Tab Two' }),
      node({ identifier: 'com.example:id/save', isEnabled: false }),
      node({ identifier: 'com.example:id/row', text: 'Ada' }),
      node({ identifier: 'com.example:id/row', text: 'Grace' }),
      node({ identifier: 'com.example:id/name', raw: { hint: 'Your name' } }),
      node({ identifier: 'com.example:id/button_c', text: 'Tap me\uFE0F' }),
    ),
  )
  const title = screen.getByTestId('heading_text')
  const rows = screen.getByTestId('row')
  const expected: [() => Promise<void>, string][] = [
    [
      () => expect(title).toHaveText('Tab two'),
      `expect(screen.getByTestId('heading_text')).toHaveText('Tab two'): got "Tab Two" after 20 ms`,
    ],
    [
      () => expect(title).not.toContainText(/tab/i),
      `expect(screen.getByTestId('heading_text')).not.toContainText(/tab/i): got "Tab Two" after 20 ms`,
    ],
    [
      () => expect(screen.getByText('Screen A')).toBeVisible(),
      `expect(screen.getByText('Screen A')).toBeVisible(): nothing matched after 20 ms`,
    ],
    [
      () => expect(screen.getByTestId('save')).toBeEnabled(),
      `expect(screen.getByTestId('save')).toBeEnabled(): got disabled after 20 ms`,
    ],
    [
      () => expect(rows).toHaveCount(3),
      `expect(screen.getByTestId('row')).toHaveCount(3): got 2 after 20 ms`,
    ],
    [
      () => expect(screen.getByTestId('name')).toHaveAttribute('hint', "it's"),
      `expect(screen.getByTestId('name')).toHaveAttribute('hint', 'it\\'s'): got "Your name" after 20 ms`,
    ],
    [
      // What nobody sees is part of the text: the message shows it
      () => expect(screen.getByTestId('button_c')).toHaveText('Tap me'),
      `expect(screen.getByTestId('button_c')).toHaveText('Tap me'): got "Tap me\\uFE0F" after 20 ms`,
    ],
    [
      () => expect(rows.filter({ hasText: /a/ })).toHaveText('Ada'),
      `expect(screen.getByTestId('row').filter({ hasText: /a/ })).toHaveText('Ada'): 2 visible elements match`,
    ],
  ]

  for (const [call, message] of expected) await assert.rejects(call(), { message })
})

test('a failure carries its Tier0Failure, and leaves the tree it last read to the hook', async () => {
  const tree = screenOf(node({ identifier: 'com.example:id/heading_text', text: 'Tab Two' }))
  const { expect, screen, hook } = await setup(tree)

  const error = await expect(screen.getByTestId('heading_text'))
    .toHaveText('Tab two')
    .then(
      () => assert.fail('it held'),
      (error: unknown) => error,
    )

  assert.ok(error instanceof TurtleError)
  const { elapsed, ...failure } = error.data as Tier0Failure
  assert.deepEqual(failure, {
    kind: 'mismatch',
    matcher: 'toHaveText',
    expected: 'Tab two',
    actual: 'Tab Two',
    locator: "getByTestId('heading_text')",
  })
  assert.ok(Number.isInteger(elapsed) && elapsed >= TIMEOUT)
  assert.equal(hook.lastTree, tree)
})

test("a failure's first frame is the case's line, not one of turtle's", async () => {
  const { expect, it } = await setup(screenOf())

  const error = await expect(it)
    .toBeVisible()
    .then(
      () => assert.fail('it held'),
      (error: unknown) => error as Error,
    )

  const first = error.stack?.split('\n').find((line) => line.trimStart().startsWith('at '))
  assert.ok(first?.includes(fileURLToPath(import.meta.url)), error.stack)
})

test("an interrupt on screen is the hook's: the matcher reads the screen behind it", async () => {
  const sheet = screenOf(
    node({ text: 'Verify your profile' }),
    node({ text: 'Not now', bounds: { x: 400, y: 1800, width: 280, height: 100 } }),
  )
  const verifySheet: Interrupt = {
    name: 'verify-sheet',
    when: (screen) => screen.getByText('Not now'),
    handle: (locator) => locator.tap(),
  }
  const { driver, hook, expect, it } = await setup(sheet)
  hook.install([verifySheet])
  driver.onTap = () => driver.show(screenOf(item()))

  await expect(it).toBeVisible()

  assert.deepEqual(hook.handled, ['verify-sheet'])
})

test('expect.soft hands a failure to the runner and goes on; one that holds hands it nothing', async () => {
  const { expect, it, soft } = await setup(screenOf(item({ text: 'Tab Two' })))

  await expect.soft(it).toHaveText('Screen A')
  await expect.soft(it).not.toHaveText('Tab Two')
  await expect.soft(it).toHaveText('Tab Two')

  assert.deepEqual(
    soft.map((error) => [error.code, (error.data as Tier0Failure).matcher]),
    [
      ['ASSERTION_FAILED', 'toHaveText'],
      ['ASSERTION_FAILED', 'not.toHaveText'],
    ],
  )
  assert.equal(
    soft[0]?.message,
    `expect(screen.getByTestId('it')).toHaveText('Screen A'): got "Tab Two" after 20 ms`,
  )
})

test('expect.soft takes an ambiguous locator as a failure too, but not a device that fails', async () => {
  const ambiguous = await setup(screenOf(item(), item()))
  await ambiguous.expect.soft(ambiguous.it).toBeVisible()
  assert.deepEqual(
    ambiguous.soft.map(({ code }) => code),
    ['AMBIGUOUS_LOCATOR'],
  )

  const { driver, device } = await fakeDevice(screenOf())
  driver.getViewHierarchy = async () => {
    throw new Error('device offline')
  }
  const soft: unknown[] = []
  const expect = createExpect({ timeout: () => TIMEOUT, failSoftly: (error) => soft.push(error) })
  await assert.rejects(
    expect.soft(wrap({ device }).screen.getByTestId('it')).toBeVisible(),
    /device offline/,
  )
  assert.deepEqual(soft, [])
})

test('each matcher logs itself to the step under way as the case writes it, with when it started and how long it took', async () => {
  const { expect, it, logged } = await setup(screenOf(item({ text: 'Tab Two' })))

  const before = performance.now()
  await expect(it).toHaveText('Tab Two')
  await expect(it).not.toBeHidden()
  await expect.soft(it).toHaveCount(1)

  assert.deepEqual(
    logged.map(({ code, error, tier0, soft }) => [code, error, tier0, soft]),
    [
      ["expect(screen.getByTestId('it')).toHaveText('Tab Two')", undefined, undefined, undefined],
      ["expect(screen.getByTestId('it')).not.toBeHidden()", undefined, undefined, undefined],
      ["expect(screen.getByTestId('it')).toHaveCount(1)", undefined, undefined, undefined],
    ],
  )
  assert.ok(logged[0]!.at >= before && logged.every(({ ms }) => ms >= 0))
})

test('each matcher logs what it compared on its last read, passed or failed: the matcher, the locator, what it expected and read, and the element a one-element matcher read', async () => {
  const shown = item({ text: 'Tab Two' })
  const { expect, it, logged, screen } = await setup(screenOf(shown))

  await expect(it).toHaveText('Tab Two')
  await expect(it).not.toBeHidden()
  await expect(it)
    .toHaveText('Screen A')
    .catch(() => undefined)
  await expect(screen.getByTestId('none'))
    .toBeVisible()
    .catch(() => undefined)

  assert.deepEqual(
    logged.map(({ assertion }) => assertion),
    [
      {
        matcher: 'toHaveText',
        target: LOCATOR,
        expected: 'Tab Two',
        actual: 'Tab Two',
        node: shown,
      },
      { matcher: 'not.toBeHidden', target: LOCATOR, expected: 'hidden', actual: 'visible' },
      {
        matcher: 'toHaveText',
        target: LOCATOR,
        expected: 'Screen A',
        actual: 'Tab Two',
        node: shown,
      },
      { matcher: 'toBeVisible', target: "getByTestId('none')", expected: 'visible', actual: null },
    ],
  )
})

test('a matcher that fails logs the failure the case gets, with its Tier0Failure; expect.soft logs it as soft', async () => {
  const { expect, it, logged, soft } = await setup(screenOf(item({ text: 'Tab Two' })))

  const thrown = await expect(it)
    .toHaveText('Screen A')
    .then(
      () => assert.fail('it held'),
      (error: unknown) => error as TurtleError,
    )
  await expect.soft(it).toBeHidden()

  const [hard, softly] = logged as [Checked, Checked]
  assert.equal(hard.code, "expect(screen.getByTestId('it')).toHaveText('Screen A')")
  assert.deepEqual([hard.error, hard.tier0, 'soft' in hard], [thrown, thrown.data, false])
  assert.equal(softly.code, "expect(screen.getByTestId('it')).toBeHidden()")
  assert.deepEqual([softly.error, softly.tier0, softly.soft], [soft[0], soft[0]!.data, true])
  assert.ok(hard.ms >= TIMEOUT)
})

test('a read the device fails is logged with what the device said, and no Tier0Failure', async () => {
  const { driver, device } = await fakeDevice(screenOf())
  const lost = new Error('device offline')
  driver.getViewHierarchy = async () => {
    throw lost
  }
  const logged: Checked[] = []
  const expect = createExpect({
    timeout: () => TIMEOUT,
    failSoftly: () => assert.fail('a device that fails is no soft failure'),
    log: (checked) => void logged.push(checked),
  })

  await assert.rejects(
    expect.soft(wrap({ device }).screen.getByTestId('it')).toBeVisible(),
    (error) => error === lost,
  )

  assert.deepEqual(
    logged.map(({ code, error, tier0 }) => [code, error, tier0]),
    [["expect(screen.getByTestId('it')).toBeVisible()", lost, undefined]],
  )
})

test("any other value goes to Playwright's expect, soft or not", async () => {
  const { expect } = await setup(screenOf())

  expect(42).toBe(42)
  expect('Tab Two').toMatch(/tab/i)
  expect.soft([1, 2]).toEqual([1, 2])
  assert.throws(
    () => expect('Tab two').toBe('Tab Two'),
    (error) => error instanceof Error && !(error instanceof TurtleError),
  )
  turtleExpect({ count: 2 }).toEqual({ count: 2 })
})

test("expect.soft on a plain value hands the failure of Playwright's matcher to the runner and goes on, logged to the step as soft as turtle's own are; one that holds hands it nothing", async () => {
  const { expect, soft, logged } = await setup(screenOf())

  expect.soft(242).not.toBeGreaterThanOrEqual(176)
  expect.soft('Tab Two').toBe('Tab Two')
  await expect.soft(Promise.resolve(2)).resolves.toBe(3)

  const failures: unknown[] = soft
  assert.deepEqual(
    failures.map((error) => (error as { matcherResult?: { name: string } }).matcherResult?.name),
    ['toBeGreaterThanOrEqual', 'toBe'],
  )
  // The value is left out: it may be a whole tree
  assert.deepEqual(
    logged.map(({ code, error, soft }) => [code, error, soft]),
    [
      ['expect(…).not.toBeGreaterThanOrEqual(176)', failures[0], true],
      ['expect(…).resolves.toBe(3)', failures[1], true],
    ],
  )
  // No frame of turtle's: in a case, where Playwright leaves its own out, the first is the case's
  const { stack } = failures[0] as Error
  assert.ok(!stack?.includes(fileURLToPath(new URL('../src/', import.meta.url))), stack)
})

test("the case's expect.ai() is a step's: outside every step it is USAGE; an expect with no judge of its runner's, as a session's, is JUDGE_UNAVAILABLE", async () => {
  await assert.rejects(turtleExpect.ai('Is the photo of a cat?'), (error: unknown) => {
    assert.ok(error instanceof TurtleError)
    assert.equal(error.code, 'USAGE')
    assert.match(error.message, /runs in a step/)
    return true
  })
  const { expect } = await setup(screenOf())
  assert.throws(
    () => expect.ai(),
    (error: unknown) => error instanceof TurtleError && error.code === 'JUDGE_UNAVAILABLE',
  )
})

// The layout matchers (iter-3): a header over a photo that overlaps it by 1 px, a button right
// of the photo, a badge inside it
const HEADER = node({
  identifier: 'com.example:id/header',
  bounds: { x: 0, y: 100, width: 1080, height: 200 },
})
const PHOTO = node({
  identifier: 'com.example:id/photo',
  bounds: { x: 0, y: 299, width: 540, height: 800 },
})
const BUTTON = node({
  identifier: 'com.example:id/button_a',
  bounds: { x: 541, y: 299, width: 539, height: 800 },
})
const BADGE = node({
  identifier: 'com.example:id/badge',
  bounds: { x: 20, y: 320, width: 100, height: 40 },
})

test('toBeAbove, toBeBelow, toBeLeftOf, toBeRightOf and toBeInside hold on the two bounds as they say, 1 px either way allowed, from one read of both (iter-3)', async () => {
  const { driver, expect, screen, logged } = await setup(screenOf(HEADER, PHOTO, BUTTON, BADGE))
  const [header, photo, button, badge] = ['header', 'photo', 'button_a', 'badge'].map((id) =>
    screen.getByTestId(id),
  )

  await expect(header!).toBeAbove(photo!)
  assert.equal(driver.reads, 1)
  await expect(photo!).toBeBelow(header!)
  await expect(photo!).toBeLeftOf(button!)
  await expect(button!).toBeRightOf(photo!)
  await expect(badge!).toBeInside(photo!)
  await expect(photo!).not.toBeAbove(header!)

  assert.equal(
    logged[0]?.code,
    "expect(screen.getByTestId('header')).toBeAbove(screen.getByTestId('photo'))",
  )
  assert.equal(driver.reads, 6)
})

test('a layout matcher that does not hold fails with both bounds, 2 px off being too far; with the other element matching nothing, as not-found that names it (iter-3)', async () => {
  const lower = node({
    identifier: 'com.example:id/photo',
    bounds: { x: 0, y: 298, width: 540, height: 800 },
  })
  const { expect, screen } = await setup(screenOf(HEADER, lower))
  const [header, photo] = ['header', 'photo'].map((id) => screen.getByTestId(id))

  await assert.rejects(
    expect(header!).toBeAbove(photo!),
    failsWith('ASSERTION_FAILED', {
      kind: 'mismatch',
      matcher: 'toBeAbove',
      expected: "above getByTestId('photo')",
      actual: "(0,100,1080,200), and getByTestId('photo') (0,298,540,800)",
      locator: "getByTestId('header')",
    }),
  )
  await assert.rejects(expect(photo!).toBeInside(header!), (error: TurtleError) => {
    assert.match(
      error.message,
      /: got \(0,298,540,800\), and getByTestId\('header'\) \(0,100,1080,200\) after 20 ms$/,
    )
    return true
  })
  await assert.rejects(
    expect(header!).toBeAbove(screen.getByTestId('nothing')),
    (error: TurtleError) => {
      assert.equal((error.data as Tier0Failure).kind, 'not-found')
      assert.match(error.message, /: getByTestId\('nothing'\) matched nothing after 20 ms$/)
      return true
    },
  )
})

test("toBeHidden and toBeVisible on Android go by the agent's own visibility, which mobilecli's tree leaves out: a view drawn at alpha 0 the agent says is not visible to the user is hidden; one it says is, or with no raw tree to read, as the tree has it", async () => {
  const hidden = item({
    type: 'android.widget.LinearLayout',
    bounds: { x: 0, y: 626, width: 1080, height: 1551 },
  })
  const raw = (visible: boolean) => ({
    rawData: JSON.stringify({
      hierarchy: [
        {
          class: 'android.widget.FrameLayout',
          'resource-id': '',
          visible: true,
          rect: { x: 0, y: 0, width: 1080, height: 2400 },
          children: [
            {
              class: 'android.widget.LinearLayout',
              'resource-id': 'com.example:id/it',
              visible,
              rect: { x: 0, y: 626, width: 1080, height: 1551 },
              children: [],
            },
          ],
        },
      ],
    }),
  })
  let shown = false
  const at = await setup(screenOf(hidden))
  const asked: unknown[] = []
  Object.assign(at.driver, {
    call: async (method: string, params: unknown) => {
      asked.push([method, params])
      return raw(shown)
    },
  })

  await at.expect(at.it).toBeHidden()
  await assert.rejects(at.expect(at.it).toBeVisible(), /got hidden after/)
  shown = true
  await at.expect(at.it).toBeVisible()
  assert.deepEqual(asked[0], ['device.dump.ui', { format: 'raw' }])
  // Other matchers read the tree alone
  const before = asked.length
  await at.expect(at.it).toHaveCount(1)
  assert.equal(asked.length, before)

  // A driver with no raw tree: the tree's visibility, as before
  const plain = await setup(screenOf(hidden))
  await plain.expect(plain.it).toBeVisible()
})

/** expect on a device with the density given, as wm density says it, showing one element `width`
 *  px wide */
async function sized(width: number, said = 'Physical density: 420\n') {
  const { device } = await fakeDevice(
    screenOf(item({ bounds: { x: 0, y: 0, width, height: 126 } })),
  )
  const { adb, calls } = fakeAdb({
    devices: devices('emulator-5554 device'),
    '-s emulator-5554 shell wm density': said,
  })
  const { screen } = wrap({ device, adb })
  const expect = createExpect({
    timeout: () => TIMEOUT,
    failSoftly: () => {},
    expect: playwrightExpect,
  })
  return { calls, expect, it: screen.getByTestId('it') }
}

test('toHaveSize compares in dp, the density read once by adb: at 2.625, 115 px wide is 44 dp, 1 px short allowed, and 110 px is not; no size, or one not above 0, is USAGE (iter-3)', async () => {
  const wide = await sized(115)
  await wide.expect(wide.it).toHaveSize({ minWidth: 44 })
  await wide.expect(wide.it).toHaveSize({ minWidth: 44, minHeight: 48 })
  assert.equal(wide.calls.filter((line) => line.endsWith('wm density')).length, 1)

  const narrow = await sized(110)
  await assert.rejects(
    narrow.expect(narrow.it).toHaveSize({ minWidth: 44 }),
    failsWith('ASSERTION_FAILED', {
      kind: 'mismatch',
      matcher: 'toHaveSize',
      expected: 'at least 44 dp wide',
      actual: '41.9 by 48 dp, 110 by 126 px',
      locator: LOCATOR,
    }),
  )
  for (const size of [{}, { minWidth: 0 }, { minHeight: -1 }]) {
    await assert.rejects(narrow.expect(narrow.it).toHaveSize(size), { code: 'USAGE' })
  }
})

test("a layout matcher whose other element matches more than one visible element fails at once with AMBIGUOUS_LOCATOR, its data naming the other's locator (iter-3, review 6)", async () => {
  const twice = node({
    identifier: 'com.example:id/badge',
    bounds: { x: 300, y: 320, width: 100, height: 40 },
  })
  const { expect, screen } = await setup(screenOf(HEADER, PHOTO, BADGE, twice))

  await assert.rejects(
    expect(screen.getByTestId('header')).toBeAbove(screen.getByTestId('badge')),
    (error: TurtleError) => {
      assert.equal(error.code, 'AMBIGUOUS_LOCATOR')
      assert.equal((error.data as Tier0Failure).locator, "getByTestId('badge')")
      assert.match(error.message, /: 2 visible elements match getByTestId\('badge'\)$/)
      return true
    },
  )
})

/** A list of names, by the texts each screen of it shows and where: each swipe shows the next
 *  screen, and the last one from then on, as the end of a list does (stage 2) */
async function scrolling(...screens: [string, number][][]) {
  const tree = (items: [string, number][]) =>
    screenOf(
      node({
        type: 'androidx.recyclerview.widget.RecyclerView',
        identifier: 'com.example:id/list',
        bounds: { x: 0, y: 0, width: 1080, height: 1000 },
        children: items.map(([text, y]) =>
          node({
            identifier: 'com.example:id/name',
            text,
            bounds: { x: 40, y, width: 500, height: 40 },
          }),
        ),
      }),
    )
  const at = await setup(tree(screens[0]!))
  let shown = 0
  at.driver.onSwipe = () => {
    shown = Math.min(shown + 1, screens.length - 1)
    at.driver.show(tree(screens[shown]!))
  }
  return { ...at, list: at.screen.getByTestId('list'), name: at.screen.getByTestId('name') }
}

/** Screens of a list of names A to G, half a screen a swipe, as a RecyclerView moves */
const AG: [string, number][][] = [
  [
    ['A', 100],
    ['B', 300],
    ['C', 500],
    ['D', 700],
  ],
  [
    ['C', 100],
    ['D', 300],
    ['E', 500],
    ['F', 700],
  ],
  [
    ['E', 100],
    ['F', 300],
    ['G', 500],
  ],
]

test('toHaveTexts reads a list to its end, a slow swipe of a screen at a time, what two screens show both counted once, and holds where the texts are those, in order; it logs what it read (stage 2)', async () => {
  const { expect, list, name, logged, driver } = await scrolling(...AG)

  await expect(list).toHaveTexts(['A', 'B', 'C', 'D', 'E', 'F', 'G'], { item: name })

  const swipes = driver.calls.filter(([method]) => method === 'swipe')
  // Two that moved the list, and two that did not, a moment apart: its end
  assert.equal(swipes.length, 4)
  assert.equal(swipes[0]![1], 'up')
  const [checked] = logged
  assert.equal(
    checked?.code,
    "expect(screen.getByTestId('list')).toHaveTexts(['A', 'B', 'C', 'D', 'E', 'F', 'G'], { item: screen.getByTestId('name') })",
  )
  assert.equal(checked?.assertion?.actual, '["A","B","C","D","E","F","G"]')
})

test('toHaveTexts fails with where the texts first differ: an item that is not the one expected, one missing, one more; and an item seen twice, screens apart, says where both are (stage 2)', async () => {
  const cases: [string[], RegExp][] = [
    [['A', 'B', 'X', 'D', 'E', 'F', 'G'], /: item 3 is "C", "X" expected$/],
    [['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], /: 7 items, 8 expected: item 8, "H", is not there$/],
    [['A', 'B', 'C', 'D', 'E', 'F'], /: 7 items, 6 expected: item 7 is "G"$/],
  ]
  for (const [texts, message] of cases) {
    const { expect, list, name } = await scrolling(...AG)
    await assert.rejects(
      expect(list).toHaveTexts(texts, { item: name }),
      (error: unknown) =>
        error instanceof TurtleError &&
        error.code === 'ASSERTION_FAILED' &&
        message.test(error.message) &&
        (error.data as Tier0Failure).actual === '["A","B","C","D","E","F","G"]',
      String(texts),
    )
  }

  const twice: [string, number][][] = [
    AG[0]!,
    AG[1]!,
    [
      ['E', 100],
      ['F', 300],
      ['B', 500],
    ],
  ]
  const { expect, list, name } = await scrolling(...twice)
  await assert.rejects(
    expect(list).toHaveTexts(['A', 'B', 'C', 'D', 'E', 'F', 'G'], { item: name }),
    /: item 7 is "B", "G" expected; "B" is item 2 and item 7$/,
  )
})

test('toHaveTexts reads a list whose first screen shows no item, and one whose item a swipe takes off the top, or whose screen shows none, before the next item shows: what comes after is new, as a swipe moves a list less than its height', async () => {
  // The first item below the fold
  const late = await scrolling(
    [],
    [
      ['A', 500],
      ['B', 800],
    ],
    [
      ['B', 200],
      ['C', 600],
    ],
  )
  await late.expect(late.list).toHaveTexts(['A', 'B', 'C'], { item: late.name })

  // Tall items: A near the top goes off it with the least swipe, then a screen of none
  const tall = await scrolling(
    [['A', 100]],
    [],
    [['B', 300]],
    [
      ['B', 150],
      ['C', 700],
    ],
  )
  await tall.expect(tall.list).toHaveTexts(['A', 'B', 'C'], { item: tall.name })
})

test('toHaveTexts fails where it cannot read the list whole: no end in 30 swipes, two screens that show no item both, nothing matched; and takes a list of strings and { item } (stage 2)', async () => {
  // Every swipe shows new names: the list never ends
  const endless = Array.from({ length: 40 }, (_, n): [string, number][] => [
    [`N${n}`, 100],
    [`N${n + 1}`, 500],
  ])
  const long = await scrolling(...endless)
  await assert.rejects(
    long.expect(long.list).toHaveTexts(['N0'], { item: long.name }),
    // The first screen's two, and one more a swipe
    /: the list did not end in 30 swipes, 32 items read$/,
  )

  const jump = await scrolling(AG[0]!, [
    ['X', 100],
    ['Y', 300],
  ])
  await assert.rejects(
    jump.expect(jump.list).toHaveTexts(['A'], { item: jump.name }),
    /: two screens in a row showed no item both, after 4 items: the order cannot be told$/,
  )

  const empty = await scrolling([])
  await assert.rejects(
    empty.expect(empty.list).toHaveTexts(['A'], { item: empty.name }),
    (error: unknown) =>
      error instanceof TurtleError &&
      /: nothing matched$/.test(error.message) &&
      (error.data as Tier0Failure).kind === 'not-found',
  )

  const { expect, list, name } = await scrolling(...AG)
  for (const call of [
    () => expect(list).toHaveTexts('A' as unknown as string[], { item: name }),
    () => expect(list).toHaveTexts([1] as unknown as string[], { item: name }),
    () => expect(list).toHaveTexts(['A'], {} as { item: never }),
  ]) {
    await assert.rejects(call, { name: 'TurtleError', code: 'USAGE' })
  }
})

/** A list's tree, of items at (x, y) and so high, the list 1000 px high: a two-column grid's too */
const listTree = (items: [string, number, number, number][]) =>
  screenOf(
    node({
      type: 'androidx.recyclerview.widget.RecyclerView',
      identifier: 'com.example:id/list',
      bounds: { x: 0, y: 0, width: 1080, height: 1000 },
      children: items.map(([text, x, y, height]) =>
        node({ identifier: 'com.example:id/name', text, bounds: { x, y, width: 480, height } }),
      ),
    }),
  )

test('toHaveTexts fails where two screens line up more than one way, as those of a list whose texts repeat do, rather than read it short; a text twice side by side, which the move bears out one way, it reads (final review)', async () => {
  // Every item says Pending, 200 px apart, and a swipe moves the list 480 px: the screens line up
  // with any of their items, each a move as even as the others
  const pending = (top: number): [string, number][] =>
    [0, 1, 2, 3, 4].map((n): [string, number] => ['Pending', top + n * 200])
  const same = await scrolling(pending(100), pending(20), pending(140))
  await assert.rejects(
    // Read as the first screen alone, five, this held before
    same.expect(same.list).toHaveTexts(Array<string>(5).fill('Pending'), { item: same.name }),
    /: two screens in a row line up more than one way, after 5 items, as items repeat their texts: the order cannot be told; item has to find a text no two items share$/,
  )

  const side = await scrolling(
    [
      ['A', 100],
      ['B', 300],
      ['B', 500],
      ['C', 700],
    ],
    [
      ['B', 100],
      ['C', 300],
      ['D', 500],
      ['E', 700],
    ],
  )
  await side.expect(side.list).toHaveTexts(['A', 'B', 'B', 'C', 'D', 'E'], { item: side.name })
})

test('toHaveTexts reads a staggered grid whose top edge cuts off two cards level with each other, in the order of the tree, where the screen before had one above the other: they are both of the screen before (final review)', async () => {
  const at = await setup(
    listTree([
      ['Card 1', 40, 100, 40],
      ['Card 2', 560, 160, 40],
      ['Card 3', 40, 420, 40],
      ['Card 4', 560, 500, 40],
      ['Card 5', 560, 830, 40],
      ['Card 6', 40, 845, 40],
    ]),
  )
  let swiped = 0
  at.driver.onSwipe = () => {
    swiped += 1
    if (swiped > 1) return
    // 860 px on: Card 5 and Card 6 cut off at the list's top, level, the left one first
    at.driver.show(
      listTree([
        ['Card 6', 40, 0, 25],
        ['Card 5', 560, 0, 10],
        ['Card 7', 560, 300, 40],
        ['Card 8', 40, 420, 40],
      ]),
    )
  }
  const { expect, screen } = at
  await expect(screen.getByTestId('list')).toHaveTexts(
    ['Card 1', 'Card 2', 'Card 3', 'Card 4', 'Card 5', 'Card 6', 'Card 7', 'Card 8'],
    { item: screen.getByTestId('name') },
  )
})

test('toHaveTexts swipes once more, a moment after a swipe that did not move the list, before it takes that for the end: the next page, which comes as the end of the first shows, is laid out below what the list shows (final review)', async () => {
  const late = await scrolling(AG[0]!)
  let swiped = 0
  let come = false
  const screen = (items: [string, number][]) =>
    listTree(items.map(([text, y]): [string, number, number, number] => [text, 40, y, 40]))
  late.driver.onSwipe = () => {
    swiped += 1
    // The first swipe meets the first page's end, and the next page comes half a second later
    if (swiped === 1) setTimeout(() => (come = true), 500)
    else if (come) late.driver.show(screen(AG[Math.min(swiped - 1, 2)]!))
  }
  await late.expect(late.list).toHaveTexts(['A', 'B', 'C', 'D', 'E', 'F', 'G'], {
    item: late.name,
  })
})

test('toHaveTexts takes the texts expected as it reads the items', async () => {
  const spaced = await scrolling([
    ['A B', 100],
    ['C', 300],
  ])
  await spaced.expect(spaced.list).toHaveTexts(['A  B', ' C'], { item: spaced.name })
})

test('toHaveTexts names an item seen twice only where it is seen more often than expected (final review)', async () => {
  const list: [string, number][] = [
    ['A', 100],
    ['B', 300],
    ['A', 500],
    ['C', 700],
  ]
  const once = await scrolling(list)
  await assert.rejects(
    once.expect(once.list).toHaveTexts(['A', 'B', 'A'], { item: once.name }),
    /: 4 items, 3 expected: item 4 is "C"$/,
  )
  const twice = await scrolling(list)
  await assert.rejects(
    twice.expect(twice.list).toHaveTexts(['A', 'B', 'C'], { item: twice.name }),
    /: item 3 is "A", "C" expected; "A" is item 1 and item 3$/,
  )
})

test('toHaveTexts counts the items within the list as the screen shows it, not those a list lays out past it; it waits a moment where a swipe did not move the list, for a next page that loads, before it takes that for the end (stage 2)', async () => {
  // Each screen has one more item below the list, which a RecyclerView lays out before it shows
  const past = AG.map((screen, n): [string, number][] => [...screen, [`past ${n}`, 1400]])
  const laid = await scrolling(...past)
  await laid.expect(laid.list).toHaveTexts(['A', 'B', 'C', 'D', 'E', 'F', 'G'], {
    item: laid.name,
  })

  // The second page shows a moment after the swipe that reached the first one's end
  const paged = await scrolling(AG[0]!)
  let swiped = 0
  paged.driver.onSwipe = () => {
    swiped += 1
    if (swiped !== 1) return
    const tree = (items: [string, number][]) =>
      screenOf(
        node({
          type: 'androidx.recyclerview.widget.RecyclerView',
          identifier: 'com.example:id/list',
          bounds: { x: 0, y: 0, width: 1080, height: 1000 },
          children: items.map(([text, y]) =>
            node({
              identifier: 'com.example:id/name',
              text,
              bounds: { x: 40, y, width: 500, height: 40 },
            }),
          ),
        }),
      )
    // Read once as it was, then with the next page in
    paged.driver.show(tree(AG[0]!), tree(AG[1]!))
  }
  const started = performance.now()
  await paged.expect(paged.list).toHaveTexts(['A', 'B', 'C', 'D', 'E', 'F'], { item: paged.name })
  // A moment for the page that came, and one at the end
  assert.ok(performance.now() - started >= 2_000)
})
