// The tree on iOS (ios-engine-tree), on Pond for iOS's screens as mobilecli reported them on an
// iPhone 16 simulator (tests/fixtures/trees/SOURCES.md, ios/): what takes a tap, what the outline
// leaves out as the system's, what a covered tap is, what is off the screen, a text and the row
// that holds it, and sizes in points. Where a test needs a place no screen of Pond's has yet, it
// moves one node of a captured tree there, and says so.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { expect as playwrightExpect } from '../../src/engine/index.ts'
import { deviceNotReady, unwrap, wrap } from '../../src/engine/mobilewright.ts'
import {
  clickable,
  iosKeyboard,
  outline,
  popupAlone,
  rebuild,
  shortId,
  toText,
} from '../../src/engine/tree.ts'
import type { Interrupt, ViewNode } from '../../src/engine/types.ts'
import { TurtleError } from '../../src/errors.ts'
import { createExpect, type Tier0Failure } from '../../src/expect.ts'
import { type FakeDriver, fakeDeviceOn, node } from '../support/fake-driver.ts'

const fixture = (name: string): ViewNode[] =>
  JSON.parse(readFileSync(new URL(`../fixtures/trees/ios/${name}.json`, import.meta.url), 'utf8'))

/** Onboarding: SwiftUI's page as roots, a Button with a StaticText of its label inside, the status
 *  bar's time and Wi-Fi as roots after the page's */
const ONBOARDING = fixture('onboarding')
/** Sign in's phone step: the field focused, the number pad up */
const LOGIN = fixture('login-phone')
/** The guidelines dialog, an Alert, alone in the tree but for the status bar */
const DIALOG = fixture('guidelines-dialog')
/** The tab bar: five Buttons, each with an Image inside */
const TABS = fixture('tabs')
/** Feed: its list as the screen leaves it, the second post below the screen and the memories past
 *  its right edge, the first post's buttons under the tab bar */
const FEED = fixture('feed')
/** The Comments sheet over Feed, alone in the tree */
const COMMENTS = fixture('comments')
/** The same, its field focused, the letter keyboard up */
const COMMENTS_KEYBOARD = fixture('comments-keyboard')
/** Chat, a UIKit page, its field focused, the letter keyboard up: its list shrunk above the
 *  keyboard, the older messages scrolled above the list's frame, still on the screen */
const CHAT_KEYBOARD = fixture('chat-keyboard')
/** The same, its list swiped down from within: the first messages in its frame, the last below
 *  it, under the keyboard */
const CHAT_KEYBOARD_SCROLLED = fixture('chat-keyboard-scrolled')
/** Me's more menu, a sheet: rows that are Buttons, each with a StaticText of its label inside */
const ME_MENU = fixture('me-menu')
/** iOS's own camera permission alert, over Edit profile, alone in the tree */
const CAMERA = fixture('camera-permission')
/** Discover on a real iPhone, iOS 27: its last root of the page a Toolbar as big as the screen,
 *  with no children, which the hidden navigation bar leaves */
const DISCOVER = fixture('discover')

/** An iPhone 16's screen, in points, as mobilecli's device info gives it */
const IPHONE = { width: 393, height: 852, scale: 3 }

/** The status bar as mobilecli's raw dump has it on an iPhone 16: a StatusBar, elementType 25 */
const RAW_STATUS_BAR = {
  children: [
    {
      elementType: 2,
      frame: { X: 0, Y: 0, Width: 393, Height: 852 },
      children: [{ elementType: 4, frame: { X: 0, Y: 0, Width: 393, Height: 852 }, children: [] }],
    },
    {
      elementType: 0,
      frame: { X: 0, Y: 0, Width: 0, Height: 0 },
      children: [{ elementType: 25, frame: { X: 0, Y: 0, Width: 393, Height: 54 }, children: [] }],
    },
  ],
}

function find(tree: ViewNode[], match: (node: ViewNode) => boolean): ViewNode | undefined {
  for (const node of tree) {
    const found = match(node) ? node : find(node.children, match)
    if (found) return found
  }
  return undefined
}

function byId(tree: ViewNode[], id: string): ViewNode {
  const found = find(tree, (node) => shortId(node) === id)
  assert.ok(found, id)
  return found
}

/** A copy of the tree with the node of the id at `to`, its subtree moved with it; with `children`
 *  false, its children left where they were, as UIKit reports the children of a cell off the
 *  screen */
function moved(
  tree: ViewNode[],
  id: string,
  to: { x?: number; y?: number },
  { children = true }: { children?: boolean } = {},
): ViewNode[] {
  const shift = (node: ViewNode, dx: number, dy: number): ViewNode => ({
    ...node,
    bounds: { ...node.bounds, x: node.bounds.x + dx, y: node.bounds.y + dy },
    children: node.children.map((child) => shift(child, dx, dy)),
  })
  const copy = (nodes: ViewNode[]): ViewNode[] =>
    nodes.map((node) => {
      if (shortId(node) !== id) return { ...node, children: copy(node.children) }
      const dx = (to.x ?? node.bounds.x) - node.bounds.x
      const dy = (to.y ?? node.bounds.y) - node.bounds.y
      const own = shift(node, dx, dy)
      return children ? own : { ...own, children: node.children }
    })
  const result = copy(tree)
  byId(result, id)
  return result
}

/** The façade on a fake iPhone 16 simulator that shows the trees */
async function iphone(...trees: ViewNode[][]) {
  const { driver, device } = await fakeDeviceOn('ios', ...trees)
  driver.screenSize = IPHONE
  const { screen, hook } = wrap({ device })
  return { driver, screen, hook }
}

const taps = (calls: unknown[][]) =>
  calls.filter(([call]) => call === 'tap' || call === 'longPress' || call === 'fill')

async function failure(work: Promise<unknown>): Promise<TurtleError> {
  return work.then(
    () => assert.fail('it went through'),
    (error: unknown) => {
      assert.ok(error instanceof TurtleError, String(error))
      return error
    },
  )
}

test('on iOS, a node takes a tap by its type, as XCUITest has it, and enabled: a Button does, its Image and a StaticText do not, nor a Button disabled; the outline says clickable as on Android', () => {
  const tab = byId(TABS, 'tab_cart')
  const dictation = byId(LOGIN, 'dictation')

  assert.equal(clickable(tab), true)
  assert.equal(clickable(byId(TABS, 'tab_icon')), false)
  assert.equal(clickable(byId(TABS, 'tab_badge')), false)
  assert.equal(clickable(byId(LOGIN, 'login_phone')), true)
  assert.equal(dictation.isEnabled, false)
  assert.equal(clickable(dictation), false)
  assert.match(outline(TABS).outline, /^e\d+ button label="Cart" id=tab_cart clickable selected /m)
  assert.match(outline(TABS).outline, /^ {2}e\d+ image id=tab_icon \(/m)
})

test("on iOS, the outline leaves out the status bar's roots and the keyboard's, as it leaves out Android's system UI; toText, the evidence, keeps them", () => {
  const login = outline(LOGIN).outline
  const onboarding = outline(ONBOARDING).outline

  for (const gone of [/Wi-Fi/, / PM/, /UIKeyboardLayoutStar/, /dictation/, /Dictate/]) {
    assert.doesNotMatch(login, gone)
    assert.match(toText(LOGIN), gone)
  }
  assert.doesNotMatch(onboarding, /Wi-Fi| PM/)
  assert.match(login, /id=login_phone/)
  assert.match(login, /id=login_get_code/)
  // The last line is the page's last root: Sign in
  assert.match(onboarding.split('\n').at(-1)!, /id=onboarding_sign_in/)
})

test("on iOS, popupAlone finds a dialog, a sheet or the system's alert alone in the tree but for the status bar's roots and the keyboard's; a page of roots is none", () => {
  assert.deepEqual(popupAlone(DIALOG, IPHONE), { x: 20, y: 316, width: 353, height: 237 })
  assert.equal(popupAlone(ONBOARDING, IPHONE), null)
  assert.equal(popupAlone(LOGIN, IPHONE), null)
  assert.equal(popupAlone(FEED, IPHONE), null)
  // A sheet, the keyboard up or not, and iOS's own alert: each alone in the tree, the page under it
  // not in it at all
  assert.deepEqual(popupAlone(COMMENTS, IPHONE), { x: 4, y: 473, width: 385, height: 337 })
  assert.deepEqual(popupAlone(COMMENTS_KEYBOARD, IPHONE), { x: 4, y: 171, width: 385, height: 337 })
  assert.deepEqual(popupAlone(ME_MENU, IPHONE), { x: 4, y: 581, width: 385, height: 229 })
  assert.deepEqual(popupAlone(CAMERA, IPHONE), { x: 61, y: 357, width: 270, height: 162 })
  assert.doesNotMatch(toText(COMMENTS), /feed_/)
  assert.doesNotMatch(toText(CAMERA), /edit_profile/)
})

test('getByText and getByLabel find the innermost of a node and the one inside it with the same text, as Playwright finds the smallest element with the text: the tap lands within both; getByRole still finds the button; two apart are still ambiguous', async () => {
  const { driver, screen } = await iphone(ONBOARDING)
  const caption = find(
    byId(ONBOARDING, 'onboarding_start').children,
    (node) => node.label === 'Continue with phone',
  )!

  assert.deepEqual(await screen.getByText('Continue with phone', { exact: true }).nodes(), [
    caption,
  ])
  assert.deepEqual(await screen.getByLabel('Continue with phone', { exact: true }).nodes(), [
    caption,
  ])
  assert.equal(await screen.getByText('continue', { exact: false }).count(), 1)
  const [logo] = await screen.getByText('Pond', { exact: true }).nodes()
  assert.deepEqual(logo, byId(ONBOARDING, 'onboarding_logo').children[0])
  assert.deepEqual(await screen.getByRole('button', { name: 'Continue with phone' }).nodes(), [
    byId(ONBOARDING, 'onboarding_start'),
  ])
  await screen.getByText('Continue with phone', { exact: true }).tap()
  await screen.getByText('Continue with phone', { exact: true }).nth(0).tap()
  assert.deepEqual(taps(driver.calls), [
    ['tap', 197, 520],
    ['tap', 197, 520],
  ])

  // A row of Me's menu, a Button, and the StaticText of its label inside it
  const menu = await iphone(ME_MENU)
  const settings = byId(ME_MENU, 'me_settings')
  assert.deepEqual(await menu.screen.getByText('Settings', { exact: true }).nodes(), [
    settings.children[0],
  ])
  assert.deepEqual(await menu.screen.getByRole('button', { name: 'Settings' }).nodes(), [settings])
  await menu.screen.getByText('Settings', { exact: true }).tap()
  assert.deepEqual(taps(menu.driver.calls), [['tap', 197, 718]])

  // Cart's two Remove buttons, one in each line
  const tabs = await iphone(TABS)
  const removes = await failure(tabs.screen.getByText('Remove', { exact: true }).tap())
  assert.equal(removes.code, 'AMBIGUOUS_LOCATOR')
  assert.equal(await tabs.screen.getByText('Remove', { exact: true }).count(), 2)
})

test("the outline's ref for a text inside a node of the same text is the text alone, which finds it, and the node keeps its id", () => {
  const { outline: text, refs } = outline(ONBOARDING)
  const ref = (pattern: RegExp) => {
    const line = text.split('\n').find((line) => pattern.test(line))
    assert.ok(line, String(pattern))
    return refs[line.trim().split(' ')[0]!]!
  }

  assert.equal(
    ref(/^ {2}e\d+ statictext label="Continue with phone"/).code,
    "getByText('Continue with phone', { exact: true })",
  )
  assert.equal(ref(/id=onboarding_start/).code, "getByTestId('onboarding_start')")
  assert.equal(ref(/^ {2}e\d+ statictext label="Pond"/).code, "getByText('Pond', { exact: true })")
  const menu = outline(ME_MENU)
  const row = (pattern: RegExp) => {
    const line = menu.outline.split('\n').find((line) => pattern.test(line))
    assert.ok(line, String(pattern))
    return menu.refs[line.trim().split(' ')[0]!]!
  }
  assert.equal(
    row(/^ {4}e\d+ statictext label="Settings"/).code,
    "getByText('Settings', { exact: true })",
  )
  assert.equal(row(/id=me_settings/).code, "getByTestId('me_settings')")
  assert.equal(
    Object.values(refs).some(({ ambiguous }) => ambiguous),
    false,
  )
})

test("for an executor's session, a node of an iOS tree with nothing to locate it by gets a ref by its place, its type and nth(), which finds it alone on the façade (the Me tab's label and id taken off)", async () => {
  const bare = TABS.map((root) =>
    shortId(root) === 'tab_me' ? { ...root, label: undefined, identifier: undefined } : root,
  )
  const { refs, outline: text } = outline(bare, undefined, { positional: true })
  const line = text.split('\n').find((line) => line.includes('[needs a testID, by its place]'))
  assert.ok(line, text)
  const ref = refs[line.trim().split(' ')[0]!]!
  assert.equal(ref.code, "getByType('Button').nth(15)")
  const { screen } = await iphone(bare)
  const [found] = await rebuild(screen, ref.locator).nodes()
  assert.deepEqual(found!.bounds, { x: 309, y: 757, width: 75, height: 61 })
  assert.equal(await rebuild(screen, ref.locator).count(), 1)
})

test("on iOS, a node off the screen is hidden, and one inside a node off the screen, as UIKit reports a cell's children at places that are not theirs: toBeHidden holds, a tap fails as not visible and taps nothing, and the outline leaves it out (Feed, its second post below the screen and its memories past the right edge; the collage moved below the screen as a cell, as Pond's UIKit lists, Messages and Chat, are too short on an iPhone 16 to have one)", async () => {
  // The collage below the screen, its tag left at its place, as UIKit's cells off the screen
  const cell = moved(ONBOARDING, 'onboarding_collage', { y: 900 }, { children: false })
  const { driver, screen, hook } = await iphone(FEED)
  const expect = createExpect({
    timeout: () => 20,
    failSoftly: () => {},
    expect: playwrightExpect,
  })

  await expect(screen.getByTestId('feed_post').nth(1)).toBeHidden()
  await expect(screen.getByTestId('feed_post').nth(0)).toBeVisible()
  await expect(screen.getByText('Ben Hollis', { exact: true })).toBeHidden()
  await expect(screen.getByText('Andre Wallace', { exact: true }).nth(0)).toBeVisible()
  const error = await failure(screen.getByTestId('feed_post_share').nth(1).tap({ timeout: 50 }))
  assert.equal(error.code, 'ASSERTION_FAILED')
  assert.match(error.message, /the element is not visible/)
  assert.deepEqual(taps(driver.calls), [])
  // A leaf the screen does not show has no line, as on Android, whose tree leaves it out
  const { outline: text } = outline(hook.lastTree!)
  assert.doesNotMatch(text, /Ben Hollis|Coffee I brewed/)
  // A container off the screen still has its line, saying so
  assert.match(text, /id=feed_post hidden \(24,1029,/)
  assert.match(text, /id=feed_memory hidden clickable \(456,139,/)

  driver.show(cell)
  await expect(screen.getByTestId('onboarding_tag')).toBeHidden()
  assert.match(outline(hook.lastTree!).outline, /id=onboarding_collage hidden \(24,900,/)
  await expect(screen.getByTestId('onboarding_start')).toBeVisible()
})

test("on iOS, a tap, a long press or a fill whose point the keyboard holds fails as covered by it, its frame the keyboard's nodes in the tree: the letter keyboard's from the bar of suggestions over its keys to its globe and dictation keys under them, the number pad's its keys and dictation key; a tap above it goes (Comments' Send moved into the bar of suggestions)", async () => {
  assert.deepEqual(iosKeyboard(COMMENTS_KEYBOARD)?.bounds, {
    x: 0,
    y: 516,
    width: 393,
    height: 335,
  })
  assert.deepEqual(iosKeyboard(LOGIN)?.bounds, { x: 0, y: 561, width: 393, height: 290 })
  assert.equal(iosKeyboard(COMMENTS), null)
  const under = moved(COMMENTS_KEYBOARD, 'comments_send', { y: 520 })
  const { driver, screen } = await iphone(under)

  const tapped = await failure(screen.getByTestId('comments_send').tap())
  const pressed = await failure(screen.getByTestId('comments_send').longPress())
  // A double tap, which goes another way to the device (mobilewright-upgrade)
  const doubled = await failure(screen.getByTestId('comments_send').tap({ times: 2 }))
  await screen.getByTestId('comments_emoji').tap()

  assert.equal(tapped.code, 'ASSERTION_FAILED')
  assert.equal(
    tapped.message,
    "getByTestId('comments_send').tap(): covered: the point it taps, (277,532), is under the keyboard (0,516,393,335)",
  )
  assert.doesNotMatch(tapped.hint ?? '', /BACK/)
  assert.match(tapped.hint ?? '', /keyboard/)
  assert.match(pressed.message, /\.longPress\(\): covered: .* under the keyboard/)
  assert.equal(doubled.message, tapped.message)
  assert.ok(!driver.calls.some(([method]) => method === 'device.io.doubletap'))
  assert.deepEqual(taps(driver.calls), [['tap', 337, 460]])
})

test("on iOS, a node wholly outside the frame of the list it is in is hidden, as the list shows it there alone, under the tab bar the App draws below the list: a tap fails as not visible where it tapped the tab over it; one whose point alone is outside fails as covered; scrollIntoView swipes from within the innermost list with room for it, as far as the node lies outside, till the node's middle is in the list's frame, where Mobilewright's took it as on the screen (Feed, its first post's like under the tab bar; Share moved across the list's edge, and the like into the list after the swipe; the memories moved above the list, where a swipe in them has no room)", async () => {
  const { driver, screen, hook } = await iphone(FEED)

  const hidden = await failure(screen.getByTestId('feed_post_like').nth(0).tap({ timeout: 50 }))
  assert.match(hidden.message, /the element is not visible/)
  assert.match(outline(hook.lastTree!).outline, /id=feed_post_like hidden clickable \(40,797,/)
  assert.deepEqual(taps(driver.calls), [])

  driver.show(moved(FEED, 'feed_post_share', { y: 745 }))
  const covered = await failure(screen.getByTestId('feed_post_share').nth(0).tap())
  assert.equal(
    covered.message,
    "getByTestId('feed_post_share').nth(0).tap(): covered: the point it taps, (200,763), is outside scrollview id=feed_list (0,123,393,634), the list it is in, which shows it there alone",
  )
  assert.deepEqual(taps(driver.calls), [])

  driver.show(FEED)
  driver.onSwipe = () => driver.show(moved(FEED, 'feed_post_like', { y: 700 }))
  await screen.getByTestId('feed_post_like').nth(0).scrollIntoView()
  await screen.getByTestId('feed_post_like').nth(0).tap()
  assert.deepEqual(
    driver.calls.filter(([call]) => call === 'swipe' || call === 'tap'),
    [
      ['swipe', 'up', { startX: 196.5, startY: 741, distance: 92 }],
      ['tap', 78, 718],
    ],
  )

  // The memories scrolled up past the list's top, cut by it to nothing: the swipe, down, goes in
  // the list they are in (the memories moved above the list's frame)
  driver.calls.length = 0
  driver.show(moved(FEED, 'feed_memories', { y: -100 }))
  driver.onSwipe = () => driver.show(FEED)
  await screen.getByText('Andre Wallace', { exact: true }).nth(0).scrollIntoView()
  assert.deepEqual(
    driver.calls.filter(([call]) => call === 'swipe'),
    [['swipe', 'down', { startX: 196.5, startY: 139, distance: 239 }]],
  )
})

test("on iOS, a message of Chat's list, a UIKit table, that the keyboard has scrolled above the list's frame is hidden though it is on the screen, as mobilecli reports it, and a tap fails as not visible; of a cell UIKit let go only its avatar and its time are left, in the list, hidden, its text not in the tree; scrollIntoView swipes down from within the list till the message's middle is in its frame, the keyboard still up (Chat with the keyboard up, then as the same swipe left it on an iPhone 16 simulator)", async () => {
  const { driver, screen, hook } = await iphone(CHAT_KEYBOARD)
  const expect = createExpect({
    timeout: () => 20,
    failSoftly: () => {},
    expect: playwrightExpect,
  })
  const great = screen.getByText('Great! Can I pick it up this weekend?', { exact: true })

  await expect(great).toBeHidden()
  await expect(screen.getByText('See you Saturday', { exact: true })).toBeVisible()
  const error = await failure(great.tap({ timeout: 50 }))
  assert.match(error.message, /the element is not visible/)
  assert.deepEqual(taps(driver.calls), [])
  assert.match(outline(hook.lastTree!).outline, /id=chat_message hidden clickable \(24,88,/)
  // The first message's cell, let go: its avatar and its time where they were, its text gone
  await expect(screen.getByTestId('chat_message_avatar').first()).toBeHidden()
  await expect(screen.getByText('10:15 AM', { exact: true })).toBeHidden()
  assert.equal(await screen.getByText('The cup we talked about', { exact: false }).count(), 0)

  driver.onSwipe = () => driver.show(CHAT_KEYBOARD_SCROLLED)
  await great.scrollIntoView()
  await great.tap()
  assert.deepEqual(
    driver.calls.filter(([call]) => call === 'swipe' || call === 'tap'),
    [
      ['swipe', 'down', { startX: 196.5, startY: 206, distance: 102 }],
      ['tap', 265, 375],
    ],
  )
  await expect(screen.getByText('See you Saturday', { exact: true })).toBeHidden()
})

test("the iOS permission alert of turtle init's interrupts.ts, getByRole('alert') and Don’t Allow, gets rid of iOS's own alert, and the action goes on (camera-permission.json, over Edit profile, then me-menu.json)", async () => {
  // As assets/templates/interrupts.ts has it, commented out
  const alert: Interrupt = {
    name: 'permission-alert',
    platform: 'ios',
    when: (s) => s.getByRole('alert'),
    handle: (_, s) => s.getByText('Don’t Allow').tap(),
  }
  const { driver, screen, hook } = await iphone(CAMERA)
  hook.install([alert])
  driver.onTap = () => {
    driver.onTap = undefined
    driver.show(ME_MENU)
  }

  await screen.getByTestId('me_settings').tap()

  assert.deepEqual(hook.handled, ['permission-alert'])
  assert.deepEqual(taps(driver.calls), [
    ['tap', 129, 497],
    ['tap', 197, 718],
  ])
})

test("on iOS, a tap whose point is under the status bar fails as covered by it, its frame read from mobilecli's raw dump, and only for a point near the top (Continue with phone moved under the status bar)", async () => {
  const top = moved(ONBOARDING, 'onboarding_start', { y: 0 })
  const { driver, screen } = await iphone(top)
  driver.rawData = RAW_STATUS_BAR

  await screen.getByTestId('onboarding_sign_in').tap()
  assert.equal(driver.rawReads, 0)
  const error = await failure(screen.getByTestId('onboarding_start').tap())

  assert.equal(error.code, 'ASSERTION_FAILED')
  assert.equal(
    error.message,
    "getByTestId('onboarding_start').tap(): covered: the point it taps, (197,26), is under the status bar (0,0,393,54)",
  )
  assert.match(error.hint ?? '', /scroll it/)
  assert.deepEqual(taps(driver.calls), [['tap', 278, 686]])
  // Once a connection
  await failure(screen.getByTestId('onboarding_start').tap())
  assert.equal(driver.rawReads, 1)
})

test('on iOS, a fill whose point a button drawn over the field holds fails as covered, now that a Button takes a tap (Send Code moved over the phone field)', async () => {
  const over = moved(LOGIN, 'login_get_code', { y: 254 })
  const { driver, screen } = await iphone(over)

  const error = await failure(screen.getByTestId('login_phone').fill('5550101'))

  assert.match(
    error.message,
    /^getByTestId\('login_phone'\)\.fill\(\): covered: the point it taps, \(220,280\), is on label="Send Code" \(24,254,345,52\), drawn over it, which would take the tap$/,
  )
  assert.deepEqual(taps(driver.calls), [])
})

test("on iOS, a fill whose point a disabled button drawn over the field holds fails as covered too, as iOS gives the button the tap, which does nothing, and the text would go into the field focused before (Chat's Send, disabled, moved over the message field)", async () => {
  const over = moved(CHAT_KEYBOARD, 'chat_send', { x: 152 })
  assert.equal(byId(over, 'chat_send').isEnabled, false)
  const { driver, screen } = await iphone(over)

  const error = await failure(screen.getByTestId('chat_input').fill('Hello'))

  assert.match(
    error.message,
    /^getByTestId\('chat_input'\)\.fill\(\): covered: the point it taps, \(171,513\), is on label="Send" \(152,489,36,48\), drawn over it, which would take the tap$/,
  )
  assert.deepEqual(taps(driver.calls), [])
  // Where it is, beside the field, it covers nothing
  const beside = await iphone(CHAT_KEYBOARD)
  await beside.screen.getByTestId('chat_input').fill('Hello')
  assert.deepEqual(taps(beside.driver.calls)[0], ['tap', 171, 513])
})

/** A form as Pond's checkout lays it out on a real iPhone, two fields over a button: the
 *  keyboard put away, as typing leaves it there, the button at the foot; or `up`, the keyboard back
 *  and the page moved 48 pt for it, the button where the second field was. `focus` has the focus */
function form(up: boolean, focus: 'field_a' | 'field_b') {
  const field = (id: string, y: number) =>
    node({
      type: 'TextField',
      identifier: id,
      bounds: { x: 24, y: up ? y - 48 : y, width: 380, height: 52 },
      ...(focus === id && { isFocused: true }),
    })
  const button = node({
    type: 'Button',
    identifier: 'button_a',
    isEnabled: false,
    bounds: { x: 24, y: up ? 502 : 816, width: 380, height: 52 },
  })
  const page = { x: 0, y: 0, width: 428, height: 926 }
  return [
    node({
      type: 'Other',
      bounds: page,
      children: [field('field_a', 434), field('field_b', 498), button],
    }),
  ]
}

test("on iOS, a fill whose tap the page moved away from, another field keeping the focus, aims again and taps the field where it is now before it types: typing then would put the text in that other field (Pond's checkout on a real iPhone, its keyboard back after the field before was typed into)", async () => {
  const { driver, screen } = await iphone(form(false, 'field_a'))
  let tapped = 0
  driver.onTap = () => {
    tapped += 1
    driver.show(form(true, tapped === 1 ? 'field_a' : 'field_b'))
  }

  await screen.getByTestId('field_b').fill('97214')

  assert.deepEqual(taps(driver.calls), [
    ['tap', 214, 524],
    ['tap', 214, 476],
    ['fill', '97214'],
  ])
})

test("on iOS, a fill whose tap never gives its field the focus, another field keeping it, types nothing and fails as the action's timeout ends, naming the field that has it and the field's frames, where it was tapped and where it is now", async () => {
  const { driver, screen } = await iphone(form(false, 'field_a'))
  driver.onTap = () => driver.show(form(true, 'field_a'))

  const error = await failure(screen.getByTestId('field_b').fill('97214', { timeout: 300 }))

  assert.equal(error.code, 'ASSERTION_FAILED')
  assert.equal(
    error.message,
    "getByTestId('field_b').fill(): the tap did not give it the focus: id=field_a (24,386,380,52) has it; it was tapped at (24,450,380,52), and is at (24,450,380,52) now",
  )
  assert.match(error.hint ?? '', /Nothing was typed/)
  assert.ok(taps(driver.calls).length > 1)
  assert.ok(!driver.calls.some(([call]) => call === 'fill'))
  // Missed once, where it was before the page moved: its frames then and now
  const once = await iphone(form(false, 'field_a'))
  once.driver.onTap = () => once.driver.show(form(true, 'field_a'))
  const first = await failure(once.screen.getByTestId('field_b').fill('97214', { timeout: 0 }))
  assert.match(
    first.message,
    /; it was tapped at \(24,498,380,52\), and is at \(24,450,380,52\) now$/,
  )
})

test('on iOS, a fill with the keyboard up returns only once the keyboard is in the tree again: on a real iPhone the typing puts it away for about 2 s, and the page moves when it comes back, under the next tap. With the keyboard down as it typed, it reads nothing more (Comments, its field focused; the keyboard taken out of the tree)', async () => {
  const away = COMMENTS_KEYBOARD.filter(
    (root) => !iosKeyboard(COMMENTS_KEYBOARD)!.roots.includes(root),
  )
  assert.equal(iosKeyboard(away), null)
  const { driver, screen, hook } = await iphone(COMMENTS_KEYBOARD)
  driver.onFill = () => driver.show(away, away, COMMENTS_KEYBOARD)

  await screen.getByTestId('comments_input').fill('Hello')

  // Its own two reads, the one before the typing, and three till the keyboard is back
  assert.equal(driver.reads, 6)
  assert.notEqual(iosKeyboard(hook.lastTree!), null)
  assert.deepEqual(taps(driver.calls).at(-1), ['fill', 'Hello'])

  const down = await iphone(away)
  down.driver.onFill = () => down.driver.show(away)
  await down.screen.getByTestId('comments_input').fill('Hello')
  assert.equal(down.driver.reads, 3)
})

test('on iOS, toHaveSize compares in points, which a size on iOS is in, as dp on Android: a tab of 75 by 61 pt is 44 pt wide and high, not 80 wide', async () => {
  const { screen } = await iphone(TABS)
  const expect = createExpect({
    timeout: () => 20,
    failSoftly: () => {},
    expect: playwrightExpect,
  })

  await expect(screen.getByTestId('tab_cart')).toHaveSize({ minWidth: 44, minHeight: 44 })
  const error = await failure(expect(screen.getByTestId('tab_cart')).toHaveSize({ minWidth: 80 }))

  assert.equal(error.code, 'ASSERTION_FAILED')
  const { elapsed, ...data } = error.data as Tier0Failure
  assert.equal(typeof elapsed, 'number')
  assert.deepEqual(data, {
    kind: 'mismatch',
    matcher: 'toHaveSize',
    expected: 'at least 80 pt wide',
    actual: '75 by 61 pt',
    locator: "getByTestId('tab_cart')",
  })
})

test("on iOS, a tap whose point is on a navigation bar, a tab bar or a toolbar it is not part of fails as covered, though the bar comes before it in the tree: iOS draws its bars over the page scrolled under them, as Settings' list under its navigation bar (a NavigationBar put over Pond's onboarding, which hides the system's bar)", async () => {
  const bar = node({
    type: 'NavigationBar',
    identifier: 'Onboarding',
    bounds: { x: 0, y: 500, width: 393, height: 44 },
    children: [
      node({ type: 'Button', label: 'Back', bounds: { x: 0, y: 500, width: 80, height: 44 } }),
    ],
  })
  const { driver, screen } = await iphone([bar, ...ONBOARDING])

  const error = await failure(screen.getByTestId('onboarding_start').tap())
  await screen.getByRole('button', { name: 'Back' }).tap()
  await screen.getByTestId('onboarding_guidelines').tap()

  assert.equal(error.code, 'ASSERTION_FAILED')
  assert.equal(
    error.message,
    "getByTestId('onboarding_start').tap(): covered: the point it taps, (197,520), is under navigationbar id=Onboarding (0,500,393,44), a bar iOS draws over the page",
  )
  assert.deepEqual(taps(driver.calls), [
    ['tap', 40, 522],
    ['tap', 197, 584],
  ])
})

test('on iOS 27, a toolbar as big as the screen takes no tap from what is under it, as the one a hidden navigation bar leaves (Discover on an iPhone 12 Pro Max, 428 by 926): a double tap, a long press and a tab go through, and a toolbar that is not as big still covers (the same one cut to its foot)', async () => {
  const phone = { width: 428, height: 926, scale: 3 }
  const { driver, screen } = await iphone(DISCOVER)
  driver.screenSize = phone
  await screen.getByTestId('discover_card_like').tap()
  await screen.getByTestId('discover_card').tap({ position: { x: 0.5, y: 0.1 }, times: 2 })
  await screen.getByTestId('discover_card').longPress()
  await screen.getByTestId('tab_feed').tap()
  assert.deepEqual(
    driver.calls.map(([call]) => call),
    ['tap', 'device.io.doubletap', 'longPress', 'tap'],
  )

  const foot = { x: 0, y: 843, width: 428, height: 83 }
  const cut = DISCOVER.map((each) => (each.type === 'Toolbar' ? { ...each, bounds: foot } : each))
  const other = await iphone(cut)
  other.driver.screenSize = phone
  const error = await failure(other.screen.getByTestId('tab_feed').tap())
  assert.equal(
    error.message,
    'getByTestId(\'tab_feed\').tap(): covered: the point it taps, (131,862), is under toolbar label="Toolbar" (0,843,428,83), a bar iOS draws over the page',
  )
})

/** The driver's calls through mobilecli's RPC, as Mobilewright's makes them: the tree read and the
 *  tap go through call(), which answers as `answer` says */
function throughRpc(driver: FakeDriver, answer: (method: string) => Promise<unknown>) {
  const said: string[] = []
  Object.assign(driver, {
    call: async (method: string) => {
      said.push(method)
      return answer(method)
    },
    getViewHierarchy: async () => {
      await driver.call('device.dump.ui')
      return ONBOARDING
    },
    tap: async () => {
      await driver.call('device.io.tap')
    },
  })
  return said
}

/** How Mobilewright's RPC client gives up on the mobilecli server */
const GAVE_UP = (method: string) => new Error(`RPC call "${method}" timed out after 30000ms`)
/** How mobilecli says the agent took a call and did not answer it in time */
const DEADLINE = (method: string) =>
  new Error(
    `failed to tap on device 1A2B3C4D: RPC call ${method} failed: Post "http://localhost:13025/rpc": context deadline exceeded`,
  )

/** The façade on a fake iOS simulator whose agent is busy or not, as `busy` says, and what was
 *  asked of it */
async function held(answer: (method: string) => Promise<unknown>, busy: boolean) {
  const { driver, device } = await fakeDeviceOn('ios', ONBOARDING)
  driver.screenSize = IPHONE
  const said = throughRpc(driver, answer)
  const asked: string[] = []
  const { screen } = wrap({
    device,
    busy: async (id) => {
      asked.push(id)
      return busy
    },
  })
  return { driver, device, screen, said, asked }
}

const reject = (error: (method: string) => Error) => async (method: string) => {
  throw error(method)
}

test("on iOS, a call the device's agent took and did not answer in time is APP_NOT_RESPONDING with mobilecli's words, as an App frozen on its main thread holds XCUITest up: a tap mobilecli says so of; a read of the tree Mobilewright's client gave up on, with the agent busy; with the agent free, the mobilecli server's doing, the error stays as it was, which is DEVICE_NOT_READY (a frozen App on an iPhone 16 simulator)", async () => {
  const frozen = await held(reject(GAVE_UP), true)
  const read = await failure(frozen.screen.getByTestId('onboarding_start').count())

  assert.equal(read.code, 'APP_NOT_RESPONDING')
  assert.equal(
    read.message,
    "the device's agent did not answer device.dump.ui in time, waiting on the App: the App is not responding, or the device is too slow for it",
  )
  assert.deepEqual(read.data, {
    method: 'device.dump.ui',
    error: 'RPC call "device.dump.ui" timed out after 30000ms',
  })
  assert.match(read.hint ?? '', /main thread/)
  assert.deepEqual(frozen.asked, [frozen.device.id])

  // A tap mobilecli says the agent did not answer: no need to ask
  const tapped = await held(async (method) => {
    if (method === 'device.io.tap') throw DEADLINE(method)
    return {}
  }, false)
  const tap = await failure(tapped.screen.getByTestId('onboarding_start').tap())
  assert.equal(tap.code, 'APP_NOT_RESPONDING')
  assert.match(tap.message, /device\.io\.tap/)
  assert.deepEqual(tapped.asked, [])

  // The agent free: the server did not answer
  const free = await held(reject(GAVE_UP), false)
  const away = await free.screen
    .getByTestId('onboarding_start')
    .count()
    .then(
      () => assert.fail('it read'),
      (error: unknown) => error,
    )
  assert.ok(!(away instanceof TurtleError))
  assert.equal(deviceNotReady(away, '')?.code, 'DEVICE_NOT_READY')

  // unwrap() puts the driver's own call back
  const own = Object.getOwnPropertyDescriptor(frozen.driver, 'call')
  unwrap(frozen.device.driver)
  assert.notEqual(Object.getOwnPropertyDescriptor(frozen.driver, 'call')?.value, own?.value)
  await frozen.driver.call('device.info').catch(() => {})
  assert.equal(frozen.said.at(-1), 'device.info')
})

test('on Android, a call that runs out of time goes as it was: the agent says itself when the App holds it up', async () => {
  const { driver, device } = await fakeDeviceOn('android', ONBOARDING)
  const said = throughRpc(driver, reject(GAVE_UP))
  const asked: string[] = []
  const error = await wrap({ device, busy: async (id) => Boolean(asked.push(id)) })
    .screen.getByTestId('onboarding_start')
    .count()
    .then(
      () => assert.fail('it read'),
      (error: unknown) => error,
    )
  assert.ok(!(error instanceof TurtleError))
  assert.deepEqual(said, ['device.dump.ui'])
  assert.deepEqual(asked, [])
})
