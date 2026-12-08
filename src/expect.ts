// tier 0 (A§4.4, §6.3): expect() on a façade locator reads the screen with nodes() until what it
// expects holds or its time is up, so that a case never polls; interrupts are the hook's, in the
// same reads. expect() on net.request() or net.requests() reads tunnel's request log the same way.
// Any other value goes to Playwright's expect. A failure says what was expected, what the last read
// showed, and of which locator or request: in its message for people, and in a Tier0Failure for the
// evidence and triage. Each matcher logs itself to the step under way, for action.log.
import { performance } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Done } from './engine/hook.ts'
// Not through engine/index.ts, which loads Playwright: a session asserts without it, and a case
// hands in Playwright's runner, with its expect
import type { expect as playwrightExpect } from './engine/index.ts'
import {
  densityOf,
  escapeInvisible,
  literal,
  nodesWith,
  seeing,
  unitOf,
} from './engine/mobilewright.ts'
import { isTextField } from './engine/tree.ts'
import type { Locator, ViewNode } from './engine/types.ts'
import { fromCaller, TurtleError } from './errors.ts'
import {
  type Exchange,
  fieldsNamed,
  hasQuery,
  itemsOf,
  matchesPartly,
  NetRequest,
  NetRequests,
} from './net.ts'

/** The least time from the start of one read to the next, in ms. A read takes 100 to 250 ms on a
 *  device, so there the next one follows at once */
const INTERVAL = 100

export interface MatcherOptions {
  /** How long to keep reading, in ms: the config's expect timeout by default, else 5000 */
  timeout?: number
}

/** What a failed matcher found. The tree it read last is the hook's lastTree */
export interface Tier0Failure {
  /** ambiguous: more than one visible match, which fails a one-element matcher at once */
  kind: 'not-found' | 'mismatch' | 'ambiguous'
  /** As the case calls it: 'toHaveText', 'not.toBeVisible' */
  matcher: string
  /** What it compares with: the text, the value or the count, or the state it names; a network
   *  matcher's JSON as code */
  expected: string | number
  /** What the last read showed: null when nothing matched or the attribute is not there; for
   *  ambiguous, how many visible elements matched; a body or a query as JSON */
  actual: string | number | null
  /** The locator as code: getByTestId('heading_text'); or the request: net.request('GET:/v2/feed') */
  locator: string
  /** Since the matcher started, in ms */
  elapsed: number
}

/** What a matcher compared, passed or failed, as its last read had it: what the execution path
 *  shows of each assertion */
export interface Assertion {
  /** As the case calls it: 'toHaveText', 'not.toBeVisible' */
  matcher: string
  /** The locator as code, getByTestId('heading_text'), or the request, net.request('GET:/v2/feed') */
  target: string
  expected: string | number
  /** As Tier0Failure has it: null for nothing matched, a count, a state, a text, a body as JSON */
  actual: string | number | null
  /** The element a one-element matcher read: the visible match, or with none visible the first */
  node?: ViewNode
  /** The request a request matcher read, by its seq in tunnel's log */
  seq?: number
}

/** A matcher, as the step under way logs it for action.log */
export interface Checked extends Done {
  /** What it compared, as its last read had it: none for a read the device or the tunnel failed */
  assertion?: Assertion
  /** A failed matcher's */
  tier0?: Tier0Failure
  /** expect.soft's failure, which fails the step and lets it go on */
  soft?: true
}

export interface LocatorAssertions {
  /** The opposite. A matcher that reads an element still needs one: with nothing matching,
   *  .not.toHaveText() fails too, as in Playwright */
  readonly not: LocatorAssertions
  toBeVisible(opts?: MatcherOptions): Promise<void>
  /** Nothing matches, or nothing that matches is visible */
  toBeHidden(opts?: MatcherOptions): Promise<void>
  /** The text, else the label, else the value, with runs of whitespace as one space. An element
   *  with none of these, a row say, has the texts of the elements in it, in order, joined by a
   *  space; a text field has only what was typed into it */
  toHaveText(text: string | RegExp, opts?: MatcherOptions): Promise<void>
  toContainText(text: string | RegExp, opts?: MatcherOptions): Promise<void>
  /** As it is, whitespace and all */
  toHaveValue(value: string | RegExp, opts?: MatcherOptions): Promise<void>
  /** Of every match, visible or not: .not.toHaveCount(0) is "there is one" */
  toHaveCount(count: number, opts?: MatcherOptions): Promise<void>
  toBeEnabled(opts?: MatcherOptions): Promise<void>
  toBeDisabled(opts?: MatcherOptions): Promise<void>
  toBeChecked(opts?: MatcherOptions): Promise<void>
  toBeSelected(opts?: MatcherOptions): Promise<void>
  toBeFocused(opts?: MatcherOptions): Promise<void>
  /** One of the attributes the platform reported, as getAttribute() reads it */
  toHaveAttribute(name: string, value: string | RegExp, opts?: MatcherOptions): Promise<void>
  /** Where it is against another element, by their bounds, read at the one moment, 1 px either
   *  way allowed: its bottom no lower than the other's top (iter-3). What the eye sees, faces
   *  that overlap say, is expect.ai's */
  toBeAbove(other: Locator, opts?: MatcherOptions): Promise<void>
  /** Its top no higher than the other's bottom */
  toBeBelow(other: Locator, opts?: MatcherOptions): Promise<void>
  /** Its right edge no further right than the other's left edge */
  toBeLeftOf(other: Locator, opts?: MatcherOptions): Promise<void>
  /** Its left edge no further left than the other's right edge */
  toBeRightOf(other: Locator, opts?: MatcherOptions): Promise<void>
  /** Its bounds all within the other's */
  toBeInside(other: Locator, opts?: MatcherOptions): Promise<void>
  /** At least this wide or high, or both, in dp, the device's density read by adb: a touch target
   *  of 48 dp say, 1 px short allowed for rounding (iter-3). On iOS in points, which its sizes are
   *  in, and which are what dp are on Android: 44 pt say (ios-engine-tree) */
  toHaveSize(size: { minWidth?: number; minHeight?: number }, opts?: MatcherOptions): Promise<void>
  /** The texts of a list's items, in order, from where the list is to its end (stage 2): the list
   *  is dragged a screen at a time, the last item it shows to near its top, the items `item` finds
   *  within it read on each screen, and what two screens show both counted once. One pass, with no
   *  timeout: start it with the list at its top and its items in. A failure says where the texts
   *  first differ, and an item seen twice */
  toHaveTexts(texts: string[], opts: { item: Locator }): Promise<void>
}

/** On net.request(): the request, and the answer tunnel gave it */
export interface RequestAssertions {
  /** The opposite. It still needs a request: with none, .not.toHaveStatus() fails too */
  readonly not: RequestAssertions
  /** The status tunnel answered the request with */
  toHaveStatus(status: number, opts?: MatcherOptions): Promise<void>
  /** The JSON body the App sent has these fields: an object's in part, at any depth, an array's
   *  elements one by one, every one of them, any other value equal. Where this has an object or an
   *  array and the body a string, the string's JSON: { props: { tab: 'all' } } holds on a props
   *  of '{"tab":"all"}'. As redacted: a sensitive key's value reads [REDACTED] */
  toHaveJson(json: object, opts?: MatcherOptions): Promise<void>
  /** A header the App sent, by its name in any case. A sensitive one reads [REDACTED]: tunnel's,
   *  or one with a word such as cookie or secret anywhere in its name, or such as token or auth
   *  where it ends, x-auth-token but not x-auth-user (redact.ts) */
  toHaveHeader(name: string, value: string | RegExp, opts?: MatcherOptions): Promise<void>
  /** Query parameters with these values, compared as text; the rest of the query is free. null is
   *  a parameter that is not there at all: { cursor: null } (stage 2) */
  toHaveQuery(
    query: Record<string, string | number | boolean | null>,
    opts?: MatcherOptions,
  ): Promise<void>
}

/** On net.requests(): how many requests match, and what is in them */
export interface RequestsAssertions {
  /** The opposite. toHaveItem's still needs a request: with none, .not.toHaveItem() fails too */
  readonly not: RequestsAssertions
  toHaveLength(length: number, opts?: MatcherOptions): Promise<void>
  /** At least min, at most max; one of them at least */
  toHaveCount(range: { min?: number; max?: number }, opts?: MatcherOptions): Promise<void>
  /** One item at least, in the JSON bodies of all the requests that match, has these fields, as
   *  toHaveJson compares them: a string that holds JSON by its content. An item is an element of
   *  the body, where it is an array, or of the arrays in its fields, at any depth of objects: the
   *  events an analytics SDK uploads in a batch, which may come in a request before the newest.
   *  Each request read once; a failure lists the fields this names of each item read */
  toHaveItem(item: object, opts?: MatcherOptions): Promise<void>
}

/** What expect takes from the test runner: Playwright's, which the tests of expect fake */
export interface Runner {
  /** The timeout of a matcher given none, in ms */
  timeout(): number
  /** Fails the running test with the error, and lets it go on */
  failSoftly(error: Error): void
  /** The runner's own expect, for any value but a locator or a request: none in a session, which
   *  asserts on refs alone */
  expect?: typeof playwrightExpect
  /** Where the step under way logs each matcher: nowhere in a session */
  log?(checked: Checked): void
  /** expect.ai in the step under way: none in a session, which judges through its own command */
  ai?(question?: string, opts?: { scope?: Locator }): Promise<void>
}

/** expect() and expect.soft(): turtle's matchers for a façade locator, and Playwright's for any
 *  other value, one read off the screen say */
export interface Matchers {
  (target: Locator): LocatorAssertions
  (target: NetRequest): RequestAssertions
  (target: NetRequests): RequestsAssertions
  <T>(value: T): ReturnType<typeof playwrightExpect<T>>
}

export interface Expect extends Matchers {
  /** The same matchers, but a failure fails the test and lets it go on */
  soft: Matchers
  /** An AI judge's verdict on the screen as it settles (A§5.3; local-ai-core, design 4): the md's
   *  expectation of the step without a question, of the part a scope locates with one. It takes
   *  the judge turtle.config.ts names, holds, or fails the case at this line with
   *  AI_ASSERTION_FAILED; a case it held in passes as passed-by-ai */
  ai(question?: string, opts?: { scope?: Locator }): Promise<void>
}

type Actual = string | number | null

/** What a matcher makes of one read: whether the screen is as it expects, and what it found. No
 *  pass: nothing to compare, which .not does not turn into a pass */
interface Reading {
  pass?: boolean
  actual: Actual
}

/** A matcher, as its message and its failure name it, and how it reads the locator's matches */
interface Spec {
  name: string
  /** For the message */
  args: unknown[]
  expected: string | number
  /** A state goes into the message as a word; anything else as JSON, which quotes text */
  state?: boolean
  /** Whether it answers for one element, which more than one visible match makes ambiguous */
  one: boolean
  /** The other element a layout matcher compares with, read in the same tree (iter-3) */
  other?: Locator
  /** What a matcher reads once before its reads: the density, for a size in dp (iter-3) */
  prepare?(): Promise<void>
  /** Whether it reads the device's own visibility, which the tree lacks on Android: a visibility
   *  matcher's, at the cost of a second read of the screen */
  visibility?: true
  /** `node` is the element a one-element matcher reads: the visible match, or with none visible
   *  the first match, as the façade's queries read it; `other`, the other element so read */
  read(nodes: ViewNode[], node: ViewNode | undefined, other?: ViewNode): Reading
}

/** How far, in px, a layout matcher lets bounds be off: rounding, to the pixel, of sizes in dp */
const SLACK = 1

/** How many swipes toHaveTexts takes at most to reach the end of a list (stage 2) */
const LIST_SWIPES = 30
/** How far toHaveTexts swipes a list with no item on its screen, as a share of its height */
const LIST_SHARE = 0.5
/** How much of a list's height is left above the last item a screen shows, once a swipe has
 *  brought it near the top: the swipe goes this much short of it, as a list moves on a little past
 *  where a drag ends. So the next screen shows it again, by which the two are matched up */
const LIST_MARGIN = 0.15
/** The least a swipe goes, as a share of the list's height, an item taller than the list aside */
const LIST_LEAST = 0.2
/** The most: the stroke centered on the list stays off its edges, as one that started near its
 *  bottom moved a list on the emulator not at all, 0.77 of a staggered grid's height say */
const LIST_MOST = 0.7
/** How long one swipe takes, in ms: a drag the list follows, where a quicker one flings it past
 *  what a screen shows, as a staggered grid's did on the emulator */
const LIST_SWIPE_MS = 1000
/** How long toHaveTexts waits for a list that a swipe did not move to move after all: one that
 *  loads its next page as its end shows */
const LIST_SETTLE_MS = 1000
/** How far, in px, an item's place may be off from the others' move for it to be the same item */
const LIST_SLACK = 3

/** An item of a list, as one screen shows it: where its text is, and whether all of it is within
 *  the list, as one an edge cuts off has its bounds cut too, at the list's top to the top */
interface ListItem {
  text: string
  x: number
  y: number
  whole: boolean
}

/** A list's screen: its bounds, and the items `item` finds within them, top to bottom and left
 *  first where two are level, by the text the text matchers read, both read in one tree: a list
 *  lays out items past what it shows, which the tree has too. null when the list matches nothing */
async function listScreen(
  list: Locator,
  item: Locator,
): Promise<{ box: ViewNode['bounds']; items: ListItem[] } | null> {
  const [lists, items] = await nodesWith(list, item)
  const box = (lists.find((node) => node.isVisible) ?? lists[0])?.bounds
  if (box === undefined) return null
  const within = items
    .filter(({ isVisible, bounds: { x, y, width, height } }) => {
      const [middleX, middleY] = [x + width / 2, y + height / 2]
      return (
        isVisible &&
        middleX >= box.x &&
        middleX < box.x + box.width &&
        middleY >= box.y &&
        middleY < box.y + box.height
      )
    })
    .map((node) => {
      const { x, y, height } = node.bounds
      const whole = y > box.y + LIST_SLACK && y + height < box.y + box.height - LIST_SLACK
      return { text: normalize(textOf(node)), x, y, whole }
    })
    .sort((a, b) => a.y - b.y || a.x - b.x)
  return { box, items: within }
}

/** How far to swipe a list, as a share of its height: its last item on the screen to near its top */
function listSwipe(box: ViewNode['bounds'], items: ListItem[]): number {
  const last = items.at(-1)
  if (last === undefined || box.height <= 0) return LIST_SHARE
  const share = (last.y - box.y) / box.height - LIST_MARGIN
  return Math.min(LIST_MOST, Math.max(LIST_LEAST, share))
}

/** Whether a swipe of `distance` takes the last item a screen shows above the list's top, or there
 *  is none: the next screen may then share none with it */
function offTop(box: ViewNode['bounds'], items: ListItem[], distance: number): boolean {
  const last = items.at(-1)
  return last === undefined || last.y - distance * box.height < box.y
}

/** Whether two screens of a list show the same items in the same places: the swipe moved it no
 *  further, so the list is at its end */
const sameItems = (seen: ListItem[], next: ListItem[]) =>
  seen.length === next.length &&
  seen.every((one, i) => one.text === next[i]!.text && Math.abs(one.y - next[i]!.y) <= LIST_SLACK)

/** How many items the top edge of a screen cuts off level with each other, first on it: two cards
 *  of a staggered grid say, that were not level, so their order there is the tree's */
function cutLevel(items: ListItem[]): number {
  const [first] = items
  if (first === undefined || first.whole) return 0
  const cut = items.findIndex((one) => one.whole || Math.abs(one.y - first.y) > LIST_SLACK)
  return cut === -1 ? items.length : cut
}

/** Whether the last items of one screen are the first of the next by their texts: the first
 *  `level` in any order */
function sameTexts(tail: ListItem[], head: ListItem[], level: number): boolean {
  const sorted = (items: ListItem[]) => items.map(({ text }) => text).sort()
  return (
    sorted(tail.slice(0, level)).join('\n') === sorted(head.slice(0, level)).join('\n') &&
    tail.slice(level).every((one, i) => one.text === head[level + i]!.text)
  )
}

/** How many items at the top of `next` are the last ones of `seen`: those whose texts are the
 *  same, and of which those all within the list on both screens moved as far. Those the top edge
 *  cuts off level were all on `seen`, as a swipe moves a list less than its height. 0 when the
 *  screens share none; null when they line up more than one way, as a list whose texts repeat
 *  can: of the ways, those a move of items within the list bears out count first */
function sharedItems(seen: ListItem[], next: ListItem[]): number | null {
  const level = cutLevel(next)
  const ways: { k: number; borne: boolean }[] = []
  for (let k = Math.min(seen.length, next.length); k >= Math.max(level, 1); k -= 1) {
    const tail = seen.slice(seen.length - k)
    if (!sameTexts(tail, next.slice(0, k), level)) continue
    const moves = tail.flatMap((one, i) =>
      one.whole && next[i]!.whole ? [one.y - next[i]!.y] : [],
    )
    if (moves.every((move) => Math.abs(move - moves[0]!) <= LIST_SLACK))
      ways.push({ k, borne: moves.length > 0 })
  }
  const borne = ways.filter(({ borne }) => borne)
  const [way, other] = borne.length > 0 ? borne : ways
  return way === undefined ? 0 : other === undefined ? way.k : null
}

/** Where a list's texts first differ from the ones expected, and an item seen twice */
function listDiff(expected: string[], got: string[]): string {
  const at = expected.findIndex((text, n) => got[n] !== text)
  const said = (text: string | undefined) => escapeInvisible(JSON.stringify(text))
  const first =
    at === -1
      ? `${got.length} items, ${expected.length} expected: item ${expected.length + 1} is ${said(got[expected.length])}`
      : at >= got.length
        ? `${got.length} items, ${expected.length} expected: item ${at + 1}, ${said(expected[at])}, is not there`
        : `item ${at + 1} is ${said(got[at])}, ${said(expected[at])} expected`
  const times = (texts: string[], text: string) => texts.filter((one) => one === text).length
  const again = got.findIndex(
    (text, n) => got.indexOf(text) !== n && times(got, text) > times(expected, text),
  )
  return again === -1
    ? first
    : `${first}; ${said(got[again])} is item ${got.indexOf(got[again]!) + 1} and item ${again + 1}`
}

/** Bounds as the outline shows them: (x,y,width,height) */
const box = ({ bounds: { x, y, width, height } }: ViewNode): string =>
  `(${x},${y},${width},${height})`

/** Whether a node's bounds are, against the other's, as a layout matcher has them */
type Placed = (node: ViewNode['bounds'], other: ViewNode['bounds']) => boolean

const PLACED: Record<'above' | 'below' | 'leftOf' | 'rightOf' | 'inside', Placed> = {
  above: (a, b) => a.y + a.height <= b.y + SLACK,
  below: (a, b) => a.y >= b.y + b.height - SLACK,
  leftOf: (a, b) => a.x + a.width <= b.x + SLACK,
  rightOf: (a, b) => a.x >= b.x + b.width - SLACK,
  inside: (a, b) =>
    a.x >= b.x - SLACK &&
    a.y >= b.y - SLACK &&
    a.x + a.width <= b.x + b.width + SLACK &&
    a.y + a.height <= b.y + b.height + SLACK,
}

const AMBIGUOUS_HINT =
  'Make it match one: chain it from a parent, filter() it, or pick one with nth()'

/** What a matcher's reads end with: its failure, if any, and what it compared on its last read */
interface Outcome {
  failure?: TurtleError
  assertion: Assertion
}

/** Runs a matcher's reads, which resolve with its failure, if any; logs the matcher, as `code`, to
 *  the step under way, with what it compared; and fails it as it was called: thrown, or for
 *  expect.soft handed to the runner. A read the device or the tunnel fails is no failure of the
 *  matcher's, soft or not */
async function judged(
  code: string,
  { soft, runner }: { soft: boolean; runner: Runner },
  reads: () => Promise<Outcome>,
): Promise<void> {
  const at = performance.now()
  let outcome: Outcome
  try {
    outcome = await reads()
  } catch (error) {
    runner.log?.({ at, code, ms: performance.now() - at, error })
    throw error
  }
  const ms = performance.now() - at
  const { failure, assertion } = outcome
  if (failure === undefined) return runner.log?.({ at, code, ms, assertion })
  const tier0 = failure.data as Tier0Failure
  runner.log?.({
    at,
    code,
    ms,
    assertion,
    error: failure,
    tier0,
    ...(soft && { soft: true as const }),
  })
  if (!soft) throw failure
  runner.failSoftly(failure)
}

/** The text, else the label, else the value, as getText() reads it */
const ownText = (node: ViewNode): string => node.text ?? node.label ?? node.value ?? ''

/** The texts of the nodes under a node, in preorder */
const textsUnder = (node: ViewNode): string[] =>
  node.children.flatMap((child) => [ownText(child), ...textsUnder(child)])

/** What the text matchers read: an element's own text, or with none, the texts in it, joined by a
 *  space, as Playwright reads a container's. Else .not.toContainText() on a row would pass whatever
 *  the row shows. A text field's text is what was typed into it, empty or not: what it holds is
 *  its label, which Compose keeps in a child */
function textOf(node: ViewNode): string {
  const own = ownText(node)
  if (own !== '' || isTextField(node)) return own
  return textsUnder(node)
    .filter((text) => text !== '')
    .join(' ')
}

/** Runs of whitespace as one space, and none at either end */
const normalize = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** Whether a value is the one expected, as it is, or matches the pattern */
function valueMatches(expected: string | RegExp, actual: string): boolean {
  if (typeof expected === 'string') return actual === expected
  // A global or sticky pattern goes on from where it last matched: each read starts it over
  expected.lastIndex = 0
  return expected.test(actual)
}

/** Whether a text is, or for toContainText has in it, the one expected, with runs of whitespace as
 *  one space in both; a pattern is tested on the text so */
function textMatches(expected: string | RegExp, actual: string, part: boolean): boolean {
  const shown = normalize(actual)
  if (typeof expected !== 'string') return valueMatches(expected, shown)
  return part ? shown.includes(normalize(expected)) : shown === normalize(expected)
}

/** An attribute as getAttribute() reads it: as text, and null when the platform did not report it */
function attributeOf(node: ViewNode, name: string): string | null {
  const value = node.raw?.[name]
  if (value === undefined || value === null) return null
  return typeof value === 'string' ? value : JSON.stringify(value)
}

class Assertions implements LocatorAssertions {
  readonly #locator: Locator
  readonly #negated: boolean
  readonly #soft: boolean
  readonly #runner: Runner

  constructor(locator: Locator, negated: boolean, soft: boolean, runner: Runner) {
    this.#locator = locator
    this.#negated = negated
    this.#soft = soft
    this.#runner = runner
  }

  get not(): LocatorAssertions {
    return new Assertions(this.#locator, !this.#negated, this.#soft, this.#runner)
  }

  toBeVisible(opts?: MatcherOptions): Promise<void> {
    return this.#expect(opts, {
      name: 'toBeVisible',
      args: [],
      expected: 'visible',
      state: true,
      one: true,
      visibility: true,
      read: (_, node) =>
        node === undefined
          ? { pass: false, actual: null }
          : { pass: node.isVisible, actual: node.isVisible ? 'visible' : 'hidden' },
    })
  }

  toBeHidden(opts?: MatcherOptions): Promise<void> {
    return this.#expect(opts, {
      name: 'toBeHidden',
      args: [],
      expected: 'hidden',
      state: true,
      one: false,
      visibility: true,
      read: (nodes) => {
        const visible = nodes.some((node) => node.isVisible)
        return {
          pass: !visible,
          actual: nodes.length === 0 ? null : visible ? 'visible' : 'hidden',
        }
      },
    })
  }

  toHaveText(text: string | RegExp, opts?: MatcherOptions): Promise<void> {
    return this.#element(opts, 'toHaveText', [text], String(text), (node) => {
      const actual = textOf(node)
      return { pass: textMatches(text, actual, false), actual }
    })
  }

  toContainText(text: string | RegExp, opts?: MatcherOptions): Promise<void> {
    return this.#element(opts, 'toContainText', [text], String(text), (node) => {
      const actual = textOf(node)
      return { pass: textMatches(text, actual, true), actual }
    })
  }

  toHaveValue(value: string | RegExp, opts?: MatcherOptions): Promise<void> {
    return this.#element(opts, 'toHaveValue', [value], String(value), (node) => {
      const actual = node.value ?? ''
      return { pass: valueMatches(value, actual), actual }
    })
  }

  toHaveCount(count: number, opts?: MatcherOptions): Promise<void> {
    return this.#expect(opts, {
      name: 'toHaveCount',
      args: [count],
      expected: count,
      one: false,
      read: (nodes) => ({ pass: nodes.length === count, actual: nodes.length }),
    })
  }

  toBeEnabled(opts?: MatcherOptions): Promise<void> {
    return this.#state(opts, 'toBeEnabled', ['enabled', 'disabled'], (node) => node.isEnabled)
  }

  toBeDisabled(opts?: MatcherOptions): Promise<void> {
    return this.#state(opts, 'toBeDisabled', ['disabled', 'enabled'], (node) => !node.isEnabled)
  }

  toBeChecked(opts?: MatcherOptions): Promise<void> {
    return this.#state(opts, 'toBeChecked', ['checked', 'unchecked'], (node) => !!node.isChecked)
  }

  toBeSelected(opts?: MatcherOptions): Promise<void> {
    return this.#state(
      opts,
      'toBeSelected',
      ['selected', 'unselected'],
      (node) => !!node.isSelected,
    )
  }

  toBeFocused(opts?: MatcherOptions): Promise<void> {
    return this.#state(opts, 'toBeFocused', ['focused', 'unfocused'], (node) => !!node.isFocused)
  }

  toHaveAttribute(name: string, value: string | RegExp, opts?: MatcherOptions): Promise<void> {
    return this.#element(opts, 'toHaveAttribute', [name, value], String(value), (node) => {
      const actual = attributeOf(node, name)
      return { pass: actual !== null && valueMatches(value, actual), actual }
    })
  }

  toBeAbove(other: Locator, opts?: MatcherOptions): Promise<void> {
    return this.#placed(opts, 'toBeAbove', 'above', other)
  }

  toBeBelow(other: Locator, opts?: MatcherOptions): Promise<void> {
    return this.#placed(opts, 'toBeBelow', 'below', other)
  }

  toBeLeftOf(other: Locator, opts?: MatcherOptions): Promise<void> {
    return this.#placed(opts, 'toBeLeftOf', 'leftOf', other)
  }

  toBeRightOf(other: Locator, opts?: MatcherOptions): Promise<void> {
    return this.#placed(opts, 'toBeRightOf', 'rightOf', other)
  }

  toBeInside(other: Locator, opts?: MatcherOptions): Promise<void> {
    return this.#placed(opts, 'toBeInside', 'inside', other)
  }

  toHaveSize(
    size: { minWidth?: number; minHeight?: number },
    opts?: MatcherOptions,
  ): Promise<void> {
    const { minWidth, minHeight } = size ?? {}
    const given = [minWidth, minHeight].filter((value) => value !== undefined)
    if (given.length === 0 || given.some((value) => !(typeof value === 'number' && value > 0))) {
      return Promise.reject(
        new TurtleError(
          'USAGE',
          `toHaveSize() takes { minWidth, minHeight }, one at least, each dp above 0, not ${literal(size)}`,
        ),
      )
    }
    const unit = unitOf(this.#locator)
    const expected = [
      ...(minWidth === undefined ? [] : [`${minWidth} ${unit} wide`]),
      ...(minHeight === undefined ? [] : [`${minHeight} ${unit} high`]),
    ].join(' and ')
    let density = 1
    const dp = (px: number) => Math.round((px / density) * 10) / 10
    return this.#expect(opts, {
      name: 'toHaveSize',
      args: [size],
      expected: `at least ${expected}`,
      state: true,
      one: true,
      prepare: async () => {
        density = await densityOf(this.#locator)
      },
      read: (_, node) => {
        if (node === undefined) return { actual: null }
        const { width, height } = node.bounds
        const wide = minWidth === undefined || width + SLACK >= minWidth * density
        const high = minHeight === undefined || height + SLACK >= minHeight * density
        return {
          pass: wide && high,
          // On iOS the bounds are the points themselves
          actual:
            unit === 'pt'
              ? `${width} by ${height} pt`
              : `${dp(width)} by ${dp(height)} dp, ${width} by ${height} px`,
        }
      },
    })
  }

  toHaveTexts(texts: string[], opts: { item: Locator }): Promise<void> {
    const { item } = opts ?? {}
    if (!Array.isArray(texts) || !texts.every((text) => typeof text === 'string')) {
      return Promise.reject(
        new TurtleError(
          'USAGE',
          `toHaveTexts() takes the texts, a list of strings, not ${literal(texts)}`,
        ),
      )
    }
    if (!isLocator(item)) {
      return Promise.reject(
        new TurtleError('USAGE', "toHaveTexts() takes { item }: a locator of an item's text", {
          hint: "expect(screen.getByTestId('list')).toHaveTexts(['A', 'B'], { item: screen.getByTestId('name') })",
        }),
      )
    }
    const matcher = `${this.#negated ? 'not.' : ''}toHaveTexts`
    const list = this.#locator.describe()
    const code = `expect(screen.${list}).${matcher}(${literal(texts)}, { item: screen.${item.describe()} })`
    const expected = escapeInvisible(JSON.stringify(texts))
    return judged(code, { soft: this.#soft, runner: this.#runner }, async () => {
      const started = performance.now()
      const read: string[] = []
      const first = await listScreen(this.#locator, item)
      let box = first?.box
      let seen = first?.items ?? []
      read.push(...seen.map(({ text }) => text))
      let why: string | undefined = first === null ? 'the list matched nothing' : undefined
      for (let swipes = 0; why === undefined; swipes += 1) {
        if (swipes === LIST_SWIPES) {
          why = `the list did not end in ${LIST_SWIPES} swipes, ${read.length} items read`
          break
        }
        const distance = box === undefined ? LIST_SHARE : listSwipe(box, seen)
        // Where the swipe leaves the last item: above the list's top, or still on it
        const gone = box === undefined || offTop(box, seen, distance)
        await this.#locator.swipe('up', { distance, duration: LIST_SWIPE_MS })
        let screen = await listScreen(this.#locator, item)
        // Its end, or its next page on the way: a moment later, a swipe more, as a list lays out
        // the page that came below what it shows
        if (sameItems(seen, screen?.items ?? [])) {
          await sleep(LIST_SETTLE_MS)
          await this.#locator.swipe('up', { distance, duration: LIST_SWIPE_MS })
          screen = await listScreen(this.#locator, item)
          if (sameItems(seen, screen?.items ?? [])) break
        }
        box = screen?.box ?? box
        const next = screen?.items ?? []
        const shared = sharedItems(seen, next)
        if (shared === null) {
          why = `two screens in a row line up more than one way, after ${read.length} items, as items repeat their texts: the order cannot be told; item has to find a text no two items share`
          break
        }
        // None on both is the order still where the screen before showed none, or the swipe took
        // its last off the top: what this one shows came from below, as a swipe moves the list
        // less than its height. Where the last should still show, the list jumped
        if (shared === 0 && !gone) {
          why = `two screens in a row showed no item both, after ${read.length} items: the order cannot be told`
          break
        }
        read.push(...next.slice(shared).map(({ text }) => text))
        seen = next
      }
      const actual = escapeInvisible(JSON.stringify(read))
      const assertion: Assertion = { matcher, target: list, expected, actual }
      const want = texts.map(normalize)
      const equal = read.length === want.length && read.every((text, n) => text === want[n])
      if (why === undefined && equal !== this.#negated) return { assertion }
      const what =
        why ??
        (read.length === 0
          ? 'nothing matched'
          : equal
            ? 'got the same items'
            : listDiff(want, read))
      const kind = read.length === 0 ? 'not-found' : 'mismatch'
      const failure = new TurtleError('ASSERTION_FAILED', `${code}: ${what}`, {
        data: {
          kind,
          matcher,
          expected,
          actual,
          locator: list,
          elapsed: Math.round(performance.now() - started),
        } satisfies Tier0Failure,
      })
      return { failure, assertion }
    })
  }

  /** A layout matcher: the element's bounds against the other's, both read in one tree. With
   *  either missing there is nothing to compare */
  #placed(
    opts: MatcherOptions | undefined,
    name: string,
    where: keyof typeof PLACED,
    other: Locator,
  ): Promise<void> {
    const named = isLocator(other) ? other.describe() : String(other)
    return this.#expect(opts, {
      name,
      args: [other],
      expected: `${where} ${named}`,
      state: true,
      one: true,
      other,
      read: (_, node, them) =>
        node === undefined || them === undefined
          ? { actual: null }
          : {
              pass: PLACED[where](node.bounds, them.bounds),
              actual: `${box(node)}, and ${named} ${box(them)}`,
            },
    })
  }

  /** A one-element matcher on what it reads off the element. With nothing matching there is
   *  nothing to compare */
  #element(
    opts: MatcherOptions | undefined,
    name: string,
    args: unknown[],
    expected: string,
    read: (node: ViewNode) => Reading,
    state = false,
  ): Promise<void> {
    return this.#expect(opts, {
      name,
      args,
      expected,
      state,
      one: true,
      read: (_, node) => (node === undefined ? { actual: null } : read(node)),
    })
  }

  /** A one-element matcher on a state, named `yes` when the element is in it and `no` when not */
  #state(
    opts: MatcherOptions | undefined,
    name: string,
    [yes, no]: [string, string],
    is: (node: ViewNode) => boolean,
  ): Promise<void> {
    const read = (node: ViewNode) => ({ pass: is(node), actual: is(node) ? yes : no })
    return this.#element(opts, name, [], yes, read, true)
  }

  /** The matcher, as the case calls it, on what it reads */
  #expect(opts: MatcherOptions | undefined, spec: Spec): Promise<void> {
    const matcher = `${this.#negated ? 'not.' : ''}${spec.name}`
    // Another locator as the case writes it, on the screen (iter-3)
    const args = spec.args.map((arg) =>
      isLocator(arg) ? `screen.${arg.describe()}` : literal(arg),
    )
    const code = `expect(screen.${this.#locator.describe()}).${matcher}(${args.join(', ')})`
    const how = { soft: this.#soft, runner: this.#runner }
    return judged(code, how, () => this.#reads(opts, spec, code, matcher))
  }

  /** Reads until the spec holds, or once the time is up resolves with the failure; reads at most
   *  every INTERVAL ms, and once more at the deadline. Either way, with what the last read had */
  async #reads(
    opts: MatcherOptions | undefined,
    spec: Spec,
    code: string,
    matcher: string,
  ): Promise<Outcome> {
    const timeout = opts?.timeout ?? this.#runner.timeout()
    const started = performance.now()
    const target = this.#locator.describe()
    const assertion = (actual: Actual, node?: ViewNode): Assertion => ({
      matcher,
      target,
      expected: spec.expected,
      actual,
      ...(node !== undefined && { node }),
    })
    const failure = (
      kind: Tier0Failure['kind'],
      actual: Actual,
      elapsed: number,
      what: string,
      locator = target,
    ) => this.#failure(spec, code, matcher, { kind, actual, elapsed, locator }, what)
    await spec.prepare?.()
    for (;;) {
      const readAt = performance.now()
      const [nodes, others] =
        spec.other === undefined
          ? [
              spec.visibility
                ? await seeing(this.#locator, () => this.#locator.nodes())
                : await this.#locator.nodes(),
              [],
            ]
          : await nodesWith(this.#locator, spec.other)
      const elapsed = performance.now() - started
      const visible = nodes.filter((node) => node.isVisible)
      if (spec.one && visible.length > 1) {
        const what = `${visible.length} visible elements match`
        const actual = visible.length
        return {
          failure: failure('ambiguous', actual, elapsed, what),
          assertion: assertion(actual),
        }
      }
      // The other element of a layout matcher, one as the element is (iter-3)
      const theirs = others.filter((node) => node.isVisible)
      if (spec.other !== undefined && theirs.length > 1) {
        const what = `${theirs.length} visible elements match ${spec.other.describe()}`
        return {
          failure: failure('ambiguous', theirs.length, elapsed, what, spec.other.describe()),
          assertion: assertion(theirs.length),
        }
      }
      const node = spec.one ? (visible[0] ?? nodes[0]) : undefined
      const { pass, actual } = spec.read(nodes, visible[0] ?? nodes[0], theirs[0] ?? others[0])
      if (pass !== undefined && pass !== this.#negated)
        return { assertion: assertion(actual, node) }
      if (elapsed >= timeout) {
        const found = nodes.length > 0
        const theirsFound = spec.other === undefined || others.length > 0
        const got = spec.state ? String(actual) : escapeInvisible(JSON.stringify(actual))
        const what = `${
          !found
            ? 'nothing matched'
            : !theirsFound
              ? `${spec.other!.describe()} matched nothing`
              : `got ${got}`
        } after ${timeout} ms`
        return {
          failure: failure(found && theirsFound ? 'mismatch' : 'not-found', actual, elapsed, what),
          assertion: assertion(actual, node),
        }
      }
      const wait = Math.min(INTERVAL - (performance.now() - readAt), timeout - elapsed)
      if (wait > 0) await sleep(wait)
    }
  }

  /** The failure the case gets: its message the code of the matcher and what went wrong */
  #failure(
    spec: Spec,
    code: string,
    matcher: string,
    {
      kind,
      actual,
      elapsed,
      locator,
    }: Pick<Tier0Failure, 'kind' | 'actual' | 'elapsed' | 'locator'>,
    what: string,
  ): TurtleError {
    const data: Tier0Failure = {
      kind,
      matcher,
      expected: spec.expected,
      actual,
      locator,
      elapsed: Math.round(elapsed),
    }
    const message = `${code}: ${what}`
    return kind === 'ambiguous'
      ? new TurtleError('AMBIGUOUS_LOCATOR', message, { hint: AMBIGUOUS_HINT, data })
      : new TurtleError('ASSERTION_FAILED', message, { data })
  }
}

/** What a network matcher makes of a read, as Reading, and how its message shows what was read */
interface NetReading extends Reading {
  /** null for nothing read: no request */
  shown: string | null
  /** Whether there was anything to read: a request, or one to count */
  found: boolean
  /** The request read, by its seq */
  seq?: number
}

/** One network matcher on what it reads, as the case calls it */
interface NetSpec<T> {
  /** The request or the requests, as code: net.request('GET:/v2/feed') */
  code: string
  read: () => Promise<T>
  name: string
  args: unknown[]
  expected: string | number
  judge(value: T): NetReading
}

/** How a matcher was called: .not, expect.soft, and its timeout */
interface How {
  negated: boolean
  soft: boolean
  runner: Runner
  opts: MatcherOptions | undefined
}

/** Reads the request log till the spec holds, as a screen matcher reads the screen: at most every
 *  INTERVAL ms, and once more at the deadline; then fails with what it read last */
function expectNet<T>(spec: NetSpec<T>, { negated, soft, runner, opts }: How): Promise<void> {
  const matcher = `${negated ? 'not.' : ''}${spec.name}`
  const code = `expect(${spec.code}).${matcher}(${spec.args.map(literal).join(', ')})`
  return judged(code, { soft, runner }, async () => {
    const timeout = opts?.timeout ?? runner.timeout()
    const started = performance.now()
    for (;;) {
      const readAt = performance.now()
      const { pass, actual, shown, found, seq } = spec.judge(await spec.read())
      const elapsed = performance.now() - started
      const assertion: Assertion = {
        matcher,
        target: spec.code,
        expected: spec.expected,
        actual,
        ...(seq !== undefined && { seq }),
      }
      if (pass !== undefined && pass !== negated) return { assertion }
      if (elapsed >= timeout) {
        const what = `${shown === null ? 'nothing matched' : `got ${shown}`} after ${timeout} ms`
        const data: Tier0Failure = {
          kind: found ? 'mismatch' : 'not-found',
          matcher,
          expected: spec.expected,
          actual,
          locator: spec.code,
          elapsed: Math.round(elapsed),
        }
        return {
          failure: new TurtleError('ASSERTION_FAILED', `${code}: ${what}`, { data }),
          assertion,
        }
      }
      const wait = Math.min(INTERVAL - (performance.now() - readAt), timeout - elapsed)
      if (wait > 0) await sleep(wait)
    }
  })
}

/** A value as the message shows it: JSON, with what nobody sees escaped */
const shownAs = (value: unknown): string => escapeInvisible(JSON.stringify(value))

/** A header by its name in any case, null when the request has none */
const headerOf = (headers: Record<string, string>, name: string): string | null =>
  Object.entries(headers).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1] ?? null

class RequestMatchers implements RequestAssertions {
  readonly #request: NetRequest
  readonly #how: How

  constructor(request: NetRequest, how: How) {
    this.#request = request
    this.#how = how
  }

  get not(): RequestAssertions {
    return new RequestMatchers(this.#request, { ...this.#how, negated: !this.#how.negated })
  }

  toHaveStatus(status: number, opts?: MatcherOptions): Promise<void> {
    return this.#expect(opts, 'toHaveStatus', [status], status, ({ response }) => {
      const actual = response?.status ?? null
      return { pass: actual === status, actual, shown: String(actual) }
    })
  }

  toHaveJson(json: object, opts?: MatcherOptions): Promise<void> {
    return this.#expect(opts, 'toHaveJson', [json], literal(json), ({ request }) => {
      if (request.body_encoding !== 'json') return { pass: false, actual: null, shown: 'null' }
      const actual = JSON.stringify(request.body)
      return { pass: matchesPartly(json, request.body), actual, shown: escapeInvisible(actual) }
    })
  }

  toHaveHeader(name: string, value: string | RegExp, opts?: MatcherOptions): Promise<void> {
    return this.#expect(opts, 'toHaveHeader', [name, value], String(value), ({ request }) => {
      const actual = headerOf(request.headers, name)
      return {
        pass: actual !== null && valueMatches(value, actual),
        actual,
        shown: shownAs(actual),
      }
    })
  }

  toHaveQuery(query: Record<string, string | number | boolean | null>, opts?: MatcherOptions) {
    return this.#expect(opts, 'toHaveQuery', [query], literal(query), ({ request }) => {
      const actual = JSON.stringify(request.query)
      // A parameter that should not be there, said by name where it is (stage 2)
      const there = Object.entries(query)
        .filter(([name, value]) => value === null && Object.hasOwn(request.query, name))
        .map(([name]) => name)
      const shown =
        there.length === 0
          ? escapeInvisible(actual)
          : `${escapeInvisible(actual)}, with ${there.join(' and ')}, which should not be there`
      return { pass: hasQuery(request.query, query), actual, shown }
    })
  }

  /** With no request, nothing to compare, which .not does not turn into a pass */
  #expect(
    opts: MatcherOptions | undefined,
    name: string,
    args: unknown[],
    expected: string | number,
    judge: (exchange: Exchange) => Omit<NetReading, 'found'>,
  ): Promise<void> {
    const spec: NetSpec<Exchange | null> = {
      code: `net.request(${literal(this.#request.target)})`,
      read: this.#request.read,
      name,
      args,
      expected,
      judge: (exchange) =>
        exchange === null
          ? { actual: null, shown: null, found: false }
          : { ...judge(exchange), found: true, seq: exchange.seq },
    }
    return expectNet(spec, { ...this.#how, opts })
  }
}

class RequestsMatchers implements RequestsAssertions {
  readonly #requests: NetRequests
  readonly #how: How

  constructor(requests: NetRequests, how: How) {
    this.#requests = requests
    this.#how = how
  }

  get not(): RequestsAssertions {
    return new RequestsMatchers(this.#requests, { ...this.#how, negated: !this.#how.negated })
  }

  toHaveLength(length: number, opts?: MatcherOptions): Promise<void> {
    return this.#expect(opts, 'toHaveLength', [length], length, (count) => count === length)
  }

  toHaveCount(range: { min?: number; max?: number }, opts?: MatcherOptions): Promise<void> {
    const { min, max } = range
    if (min === undefined && max === undefined) {
      throw new TurtleError('USAGE', 'toHaveCount() takes min, max or both: none holds for any', {
        hint: 'toHaveLength(n) checks for n exactly',
      })
    }
    const holds = (count: number) =>
      (min === undefined || count >= min) && (max === undefined || count <= max)
    return this.#expect(opts, 'toHaveCount', [range], literal(range), holds)
  }

  toHaveItem(item: object, opts?: MatcherOptions): Promise<void> {
    const requests = this.#requests
    // A request is in the log once it has its answer, and stays as it is: read once in this call
    const itemsBySeq = new Map<number, unknown[]>()
    const spec: NetSpec<{ seq: number; items: unknown[] }[]> = {
      code: `net.requests(${literal(requests.filter)})`,
      read: async () => {
        const seqs = await requests.read()
        const unread = seqs.filter((seq) => !itemsBySeq.has(seq))
        const exchanges = await Promise.all(unread.map((seq) => requests.exchange(seq)))
        unread.forEach((seq, i) => {
          const request = exchanges[i]?.request
          itemsBySeq.set(seq, request?.body_encoding === 'json' ? itemsOf(request.body) : [])
        })
        return seqs.map((seq) => ({ seq, items: itemsBySeq.get(seq)! }))
      },
      name: 'toHaveItem',
      args: [item],
      expected: literal(item),
      judge: (read) => judgeItems(item, read),
    }
    return expectNet(spec, { ...this.#how, opts })
  }

  /** None to count is not-found, as a screen's toHaveCount says of nothing on the screen */
  #expect(
    opts: MatcherOptions | undefined,
    name: string,
    args: unknown[],
    expected: string | number,
    holds: (count: number) => boolean,
  ): Promise<void> {
    const spec: NetSpec<number> = {
      code: `net.requests(${literal(this.#requests.filter)})`,
      read: async () => (await this.#requests.read()).length,
      name,
      args,
      expected,
      judge: (count) => ({
        pass: holds(count),
        actual: count,
        shown: String(count),
        found: count > 0,
      }),
    }
    return expectNet(spec, { ...this.#how, opts })
  }
}

/** How many distinct items a failure of toHaveItem lists, and how long each may be */
const ITEMS_LISTED = 20
const ITEM_SHOWN = 200

const counted = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`

/** toHaveItem on the items of the requests read: the first item that matches, by its request; else
 *  the fields `item` names of each item, the same ones once, those with more of its fields right
 *  first */
function judgeItems(item: object, read: { seq: number; items: unknown[] }[]): NetReading {
  if (read.length === 0) return { actual: null, shown: null, found: false }
  for (const { seq, items } of read) {
    const match = items.find((one) => matchesPartly(item, one))
    if (match !== undefined) {
      const actual = JSON.stringify(match)
      return {
        pass: true,
        actual,
        shown: `${escapeInvisible(actual)} in request ${seq}`,
        found: true,
        seq,
      }
    }
  }
  const all = read.flatMap(({ items }) => items)
  const requests = counted(read.length, 'request')
  if (all.length === 0) {
    const where = read.length === 1 ? 'its JSON body' : 'their JSON bodies'
    return {
      pass: false,
      actual: '[]',
      shown: `${requests}, with no array's items in ${where}`,
      found: true,
    }
  }
  // Of the fields item names at its top, how many an item's fields, read as fieldsNamed reads
  // them, have right
  const right = (one: unknown) =>
    Object.entries(item).filter(
      ([key, value]) =>
        typeof one === 'object' &&
        one !== null &&
        Object.hasOwn(one, key) &&
        matchesPartly(value, (one as Record<string, unknown>)[key]),
    ).length
  const distinct = new Map<string, { fields: unknown; times: number; right: number }>()
  for (const one of all) {
    const fields = fieldsNamed(item, one)
    const key = JSON.stringify(fields)
    const seen = distinct.get(key)
    if (seen) seen.times++
    else distinct.set(key, { fields, times: 1, right: right(fields) })
  }
  // Stable: of the same number right, in the order read
  const ranked = [...distinct.values()].sort((a, b) => b.right - a.right)
  const listed = ranked.slice(0, ITEMS_LISTED)
  const shown = listed.map(({ fields, times }) => {
    const text = escapeInvisible(JSON.stringify(fields))
    const cut = text.length > ITEM_SHOWN ? `${text.slice(0, ITEM_SHOWN - 1)}…` : text
    return times === 1 ? cut : `${cut} ×${times}`
  })
  const more = ranked.length - listed.length
  if (more > 0) shown.push(`and ${more} more`)
  return {
    pass: false,
    actual: JSON.stringify(listed.map(({ fields }) => fields)),
    shown: `${counted(all.length, 'item')} in ${requests}, none with these fields: ${shown.join('; ')}`,
    found: true,
  }
}

/** Playwright's matchers on a plain value, for expect.soft: its expect()'s, whose failure, thrown or
 *  rejected with, goes to the runner as a failure of turtle's soft matchers does, logged to the
 *  step as soft. Playwright's own expect.soft keeps a failure to itself, and the evidence would
 *  have it outside every step, with no code. `code` is the call so far, without the value, which
 *  may be a whole tree */
function softly<T extends object>(matchers: T, code: string, runner: Runner): T {
  return new Proxy(matchers, {
    get(target, key) {
      const member: unknown = Reflect.get(target, key)
      const path = `${code}.${String(key)}`
      // .not, .resolves and .rejects
      if (typeof member === 'object' && member !== null) return softly(member, path, runner)
      if (typeof member !== 'function') return member
      return (...args: unknown[]) => {
        const at = performance.now()
        const failed = (error: unknown) => {
          // Playwright's stack has this call in it, where the case's line would come first
          if (error instanceof Error) error.stack = fromCaller(error.stack)
          const call = `${path}(${args.map(literal).join(', ')})`
          runner.log?.({ at, code: call, ms: performance.now() - at, error, soft: true })
          runner.failSoftly(error as Error)
        }
        try {
          const result: unknown = member(...args)
          return result instanceof Promise ? result.catch(failed) : result
        } catch (error) {
          return failed(error)
        }
      }
    },
  })
}

/** A façade locator: nothing else has nodes() and describe() */
function isLocator(value: unknown): value is Locator {
  const candidate = value as Partial<Locator> | null | undefined
  return typeof candidate?.nodes === 'function' && typeof candidate.describe === 'function'
}

export function createExpect(runner: Runner): Expect {
  const matchers = (soft: boolean) =>
    ((target: unknown) => {
      if (isLocator(target)) return new Assertions(target, false, soft, runner)
      const how = { negated: false, soft, runner, opts: undefined }
      if (target instanceof NetRequest) return new RequestMatchers(target, how)
      if (target instanceof NetRequests) return new RequestsMatchers(target, how)
      return soft ? softly(runner.expect!(target), 'expect(…)', runner) : runner.expect!(target)
    }) as Matchers
  return Object.assign(matchers(false), {
    soft: matchers(true),
    ai:
      runner.ai ??
      ((): never => {
        throw new TurtleError('JUDGE_UNAVAILABLE', 'expect.ai() takes a judge, in a case', {
          hint: 'In a session: turtle expect -s S --ai "the question"',
        })
      }),
  })
}
