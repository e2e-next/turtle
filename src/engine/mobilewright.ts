// engine-mobilewright (A§4.1): the façade over Mobilewright's Device, Screen and Locator. A locator
// keeps the code that built it, which describe() returns. Single-element calls are strict: more
// than one visible match fails at once, where Mobilewright would use the first.
import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  bareTypeName,
  LocatorError,
  queryAll,
  type Device as MwDevice,
  type Locator as MwLocator,
  type LocatorStrategy,
  type Screen as MwScreen,
} from '@mobilewright/core'
import {
  ensureMobilecliReachable,
  MobilecliDriver,
  resolveMobilecliBinary,
  RpcClient,
  type ServerHandle,
} from '@mobilewright/driver-mobilecli'
import type { ConnectionConfig, MobilewrightDriver, Session } from '@mobilewright/protocol'
import { connectDevice, terminateAppIfRunning } from 'mobilewright'
import { TurtleError } from '../errors.ts'
import { settingsMessage, settingsProblems } from '../settings.ts'
import * as android from './android.ts'
import { Hook, type Unseen } from './hook.ts'
import {
  AGENT_NOT_READY,
  AGENT_RESTARTED,
  agentNotReady,
  ensureAgent,
  type RunSync,
  runSync,
  simulatorDown,
} from './ios.ts'
import * as iosApp from './ios-app.ts'
import * as iosDevice from './ios-device.ts'
import { withLibrary } from './ios-net.ts'
import { allFull, androidPermissions, iosServices } from './permissions.ts'
import {
  drawnOver,
  found,
  iosBarOver,
  iosKeyboard,
  iosSystem,
  isTextField,
  offScreen,
  ownText,
  STATUS_BAR_REACH,
  scrolledIn,
} from './tree.ts'
import type {
  ActionOptions,
  App,
  Bounds,
  Device,
  DeviceInfo,
  Direction,
  ElementSwipeOptions,
  Locator,
  Position,
  Role,
  Screen,
  ScrollOptions,
  SwipeOptions,
  TapOptions,
  ViewNode,
} from './types.ts'

/** What a Mobilewright locator keeps protected yet works from: the driver behind the screen, whose
 *  reads reach the hook, and the strategy queryAll matches. Plain fields, so readable at run time,
 *  which spares turtle a patch to upstream (spec, revision 4) */
interface Internals {
  driver: {
    getViewHierarchy(): Promise<ViewNode[]>
    getScreenSize(): Promise<{ width: number; height: number }>
    tap(x: number, y: number): Promise<void>
    doubleTap(x: number, y: number): Promise<void>
    swipe(direction: Direction, opts?: SwipeOptions): Promise<void>
  }
  strategy: LocatorStrategy
  /** The locator's defaults: how long an action waits, and how often it reads while it waits */
  options: { timeout?: number; pollInterval?: number }
  /** The wait tap() does: visible, enabled and still (iter-3) */
  resolveActionable(timeout?: number): Promise<ViewNode>
  /** The step a Mobilewright action is to a runner that reports them, Playwright's (review 5) */
  _step<T>(title: string, body: () => Promise<T>): Promise<T>
}

/** A share of an element's size along one side, as the pixel it falls on: within the element, its
 *  last pixel for a share of 1 (review 3) */
const pixelAt = (start: number, size: number, share: number): number =>
  Math.min(start + size - 1, Math.max(start, Math.round(start + size * share)))

const internals = (locator: MwLocator) => locator as unknown as Internals

/** What a locator matches in a tree, as the façade counts: each node once, in Mobilewright's order,
 *  where Mobilewright has a node a chain finds once for each ancestor of it that the chain's parent
 *  matches, and by text or label the innermost (found()). `all` is Mobilewright's own list, which `strategy` matches: the locator's, with each
 *  nth() counted as the façade counts */
interface Matching {
  nodes: ViewNode[]
  all: ViewNode[]
  strategy: LocatorStrategy
}

function matching(tree: ViewNode[], strategy: LocatorStrategy): Matching {
  const counted = countedOnce(tree, strategy)
  return { nodes: found(tree, counted), all: queryAll(tree, counted), strategy: counted }
}

/** The strategy with each nth() counting each node once: its index made the place the node it picks
 *  first has in Mobilewright's list, in this tree. Not an nth() in filter({ has }), which
 *  Mobilewright matches in the subtree of each node it filters */
function countedOnce(tree: ViewNode[], strategy: LocatorStrategy): LocatorStrategy {
  switch (strategy.kind) {
    case 'nth': {
      const parent = countedOnce(tree, strategy.parent)
      const all = queryAll(tree, parent)
      const node = found(tree, parent).at(strategy.index)
      // Past the end of Mobilewright's list, which matches nothing, as past the end of ours
      return { kind: 'nth', parent, index: node === undefined ? all.length : all.indexOf(node) }
    }
    case 'chain':
    case 'filter':
      return { ...strategy, parent: countedOnce(tree, strategy.parent) }
    case 'or':
      return {
        ...strategy,
        left: countedOnce(tree, strategy.left),
        right: countedOnce(tree, strategy.right),
      }
    default:
      return strategy
  }
}

/** How Mobilewright says an action found nothing to take it in time, as turtle says it */
const GAVE_UP: Record<string, string> = {
  'no matching element found': 'no matching element',
  'element found but not visible': 'the element is not visible',
  'element found but not enabled': 'the element is not enabled',
}

/** What nobody sees in a text, yet is part of it: control and format characters, the ones past
 *  U+001F that JSON leaves as they are among them, the line and paragraph separators, and the
 *  variation selectors, such as the U+FE0F that follows an emoji's text. Not combining marks in
 *  general: those belong to the letters they are written with */
const INVISIBLE = /[\p{Cc}\p{Cf}\u2028\u2029\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu

/** The text with each character nobody sees as its escape, `\uFE0F`, which a JS string reads back
 *  as the character: for text in quotes, a literal's or JSON's, whose backslashes are escaped */
export function escapeInvisible(text: string): string {
  return text.replace(INVISIBLE, (char) => {
    const hex = char.codePointAt(0)!.toString(16).toUpperCase()
    return hex.length > 4 ? `\\u{${hex}}` : `\\u${hex.padStart(4, '0')}`
  })
}

/** A value as code, in the quotes Prettier leaves in this repo. '' for nothing, which drops it */
export function literal(value: unknown): string {
  if (value === undefined) return ''
  if (typeof value === 'string') {
    const escaped = JSON.stringify(value).slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'")
    return `'${escapeInvisible(escaped)}'`
  }
  if (value instanceof RegExp || typeof value !== 'object' || value === null) return String(value)
  if (value instanceof TurtleLocator) return value.describe()
  if (Array.isArray(value)) return `[${value.map(literal).join(', ')}]`
  const fields = Object.entries(value).flatMap(([key, field]) =>
    field === undefined ? [] : [`${key}: ${literal(field)}`],
  )
  return fields.length === 0 ? '' : `{ ${fields.join(', ')} }`
}

/** What a locator and another match in one read of the screen, as nodes() reads each: a layout
 *  matcher compares where two elements are at the one moment (iter-3) */
export function nodesWith(locator: Locator, other: Locator): Promise<[ViewNode[], ViewNode[]]> {
  return TurtleLocator.both(locator, other)
}

/** The density of the device a locator reads, pixels a dp: once a connection, by adb (iter-3); 1
 *  on iOS, whose sizes are in points */
export function densityOf(locator: Locator): Promise<number> {
  return TurtleLocator.density(locator)
}

/** The unit a size of the device a locator reads is in, past its density: dp, or pt on iOS */
export function unitOf(locator: Locator): 'dp' | 'pt' {
  return TurtleLocator.unit(locator)
}

/** What `read` reads of a locator's device with the device's own visibility, which a visibility
 *  matcher reads with */
export function seeing<T>(locator: Locator, read: () => Promise<T>): Promise<T> {
  return TurtleLocator.seeing(locator, read)
}

/** A call as code, `fill('Ada')`: its arguments as literals, without the ones left out */
const callCode = (method: string, args: unknown[]): string =>
  `${method}(${args
    .map(literal)
    .filter((arg) => arg !== '')
    .join(', ')})`

/** Building locators, which Screen and Locator share: on Mobilewright's screen or locator, and on
 *  the code so far, '' for the screen */
class Finder<Source extends MwScreen | MwLocator> {
  protected readonly source: Source
  protected readonly code: string
  protected readonly hook: Hook

  constructor(source: Source, code: string, hook: Hook) {
    this.source = source
    this.code = code
    this.hook = hook
  }

  getByTestId(id: string): Locator {
    return this.locator(this.source.getByTestId(id), 'getByTestId', id)
  }

  getByRole(role: Role, opts?: { name?: string | RegExp }): Locator {
    return this.locator(this.source.getByRole(role, opts), 'getByRole', role, opts)
  }

  getByText(text: string | RegExp, opts?: { exact?: boolean }): Locator {
    return this.locator(this.source.getByText(text, opts), 'getByText', text, opts)
  }

  getByLabel(text: string, opts?: { exact?: boolean }): Locator {
    return this.locator(this.source.getByLabel(text, opts), 'getByLabel', text, opts)
  }

  getByPlaceholder(text: string, opts?: { exact?: boolean }): Locator {
    return this.locator(this.source.getByPlaceholder(text, opts), 'getByPlaceholder', text, opts)
  }

  /** By the node's type: what an executor's ref by its place is built with, and no case. Not in
   *  the façade's types (types.ts), which are what a case is written against */
  getByType(type: string): Locator {
    return this.locator(this.source.getByType(type), 'getByType', type)
  }

  /** A locator on this one, with its call added to the code */
  protected locator(raw: MwLocator, method: string, ...args: unknown[]): Locator {
    const code = callCode(method, args)
    return new TurtleLocator(raw, this.code === '' ? code : `${this.code}.${code}`, this.hook)
  }
}

class TurtleLocator extends Finder<MwLocator> implements Locator {
  /** The Mobilewright locator under a façade one, which or() and filter({ has }) hand on */
  static raw(locator: Locator): MwLocator {
    return (locator as TurtleLocator).source
  }

  /** What two locators match in one read of the screen (iter-3) */
  static async both(locator: Locator, other: Locator): Promise<[ViewNode[], ViewNode[]]> {
    if (!(other instanceof TurtleLocator)) {
      throw new TurtleError(
        'USAGE',
        'a layout matcher compares with another locator of the screen: screen.getByTestId() say',
      )
    }
    const one = locator as TurtleLocator
    const tree = await one.#read()
    return [one.#matching(tree).nodes, other.#matching(tree).nodes]
  }

  /** What `read` reads with the device's own visibility: a visibility matcher's */
  static async seeing<T>(locator: Locator, read: () => Promise<T>): Promise<T> {
    const { hook } = locator as TurtleLocator
    hook.visibility += 1
    try {
      return await read()
    } finally {
      hook.visibility -= 1
    }
  }

  /** The density of a locator's device (iter-3) */
  static density(locator: Locator): Promise<number> {
    return (locator as TurtleLocator).hook.density()
  }

  /** The unit of a locator's device's sizes (ios-engine-tree) */
  static unit(locator: Locator): 'dp' | 'pt' {
    return (locator as TurtleLocator).hook.unit
  }

  first(): Locator {
    return this.locator(this.source.first(), 'first')
  }

  last(): Locator {
    return this.locator(this.source.last(), 'last')
  }

  nth(index: number): Locator {
    return this.locator(this.source.nth(index), 'nth', index)
  }

  filter(opts: { hasText?: string | RegExp; has?: Locator }): Locator {
    const has = opts.has && TurtleLocator.raw(opts.has)
    return this.locator(this.source.filter({ hasText: opts.hasText, has }), 'filter', opts)
  }

  or(other: Locator): Locator {
    return this.locator(this.source.or(TurtleLocator.raw(other)), 'or', other)
  }

  async tap(opts?: TapOptions): Promise<void> {
    const { position, times, interval } = opts ?? {}
    if (position === undefined && times === undefined && interval === undefined) {
      return this.#act('tap', [opts], (raw) => raw.tap(opts))
    }
    // At a place of its own on the element, by its bounds once it can take the tap, as many times
    // as asked, the element found once (iter-3)
    const { x, y } = positionOf(position ?? { x: 0.5, y: 0.5 })
    const repeat = timesOf(times, interval)
    const oneGesture = repeat.times > 1 && ONE_GESTURE.has(this.hook)
    if (oneGesture && (repeat.times > 2 || interval !== undefined)) throw notOnIos(times, interval)
    return this.#act('tap', [opts], (raw) =>
      internals(raw)._step('locator.tap()', async () => {
        const { bounds } = await internals(raw).resolveActionable(opts?.timeout)
        const at = {
          x: pixelAt(bounds.x, bounds.width, x),
          y: pixelAt(bounds.y, bounds.height, y),
        }
        if (oneGesture) return internals(raw).driver.doubleTap(at.x, at.y)
        // Each sent `interval` after the one before, not once that one is done: a tap's round trip
        // to the device, longer than a double tap's 300 ms on an emulator, would part them
        // Each settled as it is sent: one that fails while the next waits its interval would be
        // a rejection nothing handles yet, which ends the process
        const taps: Promise<PromiseSettledResult<void>>[] = []
        for (let tap = 0; tap < repeat.times; tap += 1) {
          if (tap > 0) await sleep(repeat.interval)
          taps.push(
            internals(raw)
              .driver.tap(at.x, at.y)
              .then(
                (value) => ({ status: 'fulfilled', value }) as const,
                (reason: unknown) => ({ status: 'rejected', reason }) as const,
              ),
          )
        }
        const failed = (await Promise.all(taps)).find((tap) => tap.status === 'rejected')
        if (failed !== undefined) throw failed.reason
      }),
    )
  }

  longPress(opts?: ActionOptions): Promise<void> {
    return this.#act('longPress', [opts], (raw) => raw.longPress(opts))
  }

  fill(text: string, opts?: ActionOptions): Promise<void> {
    return this.#act('fill', [text, opts], (raw) => raw.fill(text, opts))
  }

  clear(opts?: ActionOptions): Promise<void> {
    return this.#act('clear', [opts], (raw) => raw.clear(opts))
  }

  async swipe(direction: Direction, opts?: ElementSwipeOptions): Promise<void> {
    if (opts?.distance === undefined && opts?.duration === undefined) {
      return this.#act('swipe', [direction, opts], (raw) => raw.swipe({ direction, ...opts }))
    }
    // How far and how fast, by the element's bounds once it can take the swipe (iter-3)
    const { distance, duration } = swipeOf(opts)
    return this.#act('swipe', [direction, opts], (raw) =>
      internals(raw)._step(`locator.swipe(${direction})`, async () => {
        const { bounds } = await internals(raw).resolveActionable(opts.timeout)
        const across = direction === 'left' || direction === 'right'
        // Where it starts and how big it is the way the swipe goes; across it, its middle
        const [from, size] = across ? [bounds.x, bounds.width] : [bounds.y, bounds.height]
        const middle = across
          ? Math.round(bounds.y + bounds.height / 2)
          : Math.round(bounds.x + bounds.width / 2)
        const back = direction === 'up' || direction === 'left'
        // A share of the element, centered on it, both ends within it (review 3); from its center
        // with none
        const length = distance === undefined ? 0 : size * distance
        const start = Math.min(
          from + size - 1,
          Math.max(from, Math.round(from + size / 2 + ((back ? 1 : -1) * length) / 2)),
        )
        const room = back ? start - from : from + size - 1 - start
        await internals(raw).driver.swipe(direction, {
          startX: across ? start : middle,
          startY: across ? middle : start,
          ...(distance === undefined ? {} : { distance: Math.min(Math.round(length), room) }),
          ...(duration === undefined ? {} : { duration }),
        })
      }),
    )
  }

  scrollIntoView(opts?: ScrollOptions): Promise<void> {
    return this.#act('scrollIntoView', [opts], (raw) =>
      LISTS_CUT.has(this.hook) ? intoList(raw, opts) : raw.scrollIntoViewIfNeeded(opts),
    )
  }

  screenshot(): Promise<Buffer> {
    return this.#act('screenshot', [], (raw) => raw.screenshot())
  }

  async nodes(): Promise<ViewNode[]> {
    return this.#matching(await this.#read()).nodes
  }

  async count(): Promise<number> {
    return (await this.nodes()).length
  }

  async isVisible(): Promise<boolean> {
    return (await this.#one())?.isVisible === true
  }

  async isEnabled(): Promise<boolean> {
    return (await this.#one())?.isEnabled === true
  }

  async isChecked(): Promise<boolean> {
    return (await this.#one())?.isChecked === true
  }

  async isSelected(): Promise<boolean> {
    return (await this.#one())?.isSelected === true
  }

  async isFocused(): Promise<boolean> {
    return (await this.#one())?.isFocused === true
  }

  async getText(): Promise<string | null> {
    const node = await this.#one()
    return node ? ownText(node) : null
  }

  async getValue(): Promise<string | null> {
    const node = await this.#one()
    return node ? (node.value ?? '') : null
  }

  async getAttribute(name: string): Promise<string | null> {
    const value = (await this.#one())?.raw?.[name]
    if (value === undefined || value === null) return null
    return typeof value === 'string' ? value : JSON.stringify(value)
  }

  async boundingBox(): Promise<Bounds | null> {
    const node = await this.#one()
    return node ? { ...node.bounds } : null
  }

  describe(): string {
    return this.code
  }

  /** One read of the tree, through Mobilewright's driver and so through the hook */
  #read(): Promise<ViewNode[]> {
    return internals(this.source).driver.getViewHierarchy()
  }

  #matching(tree: ViewNode[]): Matching {
    return matching(tree, internals(this.source).strategy)
  }

  /** The strict check reads the tree once, and Mobilewright's action starts from that same tree, so
   *  an action reads the device no more often than Mobilewright's alone. Mobilewright acts on the
   *  first node its locator matches: here an nth() of this one, aimed anew at the visible match in
   *  each tree Mobilewright reads while it waits for the element and for it to stay put, since a
   *  screen that loads or moves changes where that match comes: after the next page, which a
   *  ViewPager lays out off screen ahead of the shown one, say. When Mobilewright gives up, the case
   *  fails as an assertion does, rather than with Mobilewright's error. The step logs the action as
   *  the case wrote it, with `args` */
  #act<T>(name: string, args: unknown[], action: (raw: MwLocator) => Promise<T>): Promise<T> {
    // A tap's options come last, as they do in each call that taps
    const timeout = (args.at(-1) as ActionOptions | undefined)?.timeout
    return this.hook.logged(`screen.${this.code}.${callCode(name, args)}`, () =>
      this.#acting(name, action, timeout),
    )
  }

  async #acting<T>(
    name: string,
    action: (raw: MwLocator) => Promise<T>,
    timeout?: number,
  ): Promise<T> {
    const started = performance.now()
    const target = this.source.nth(0)
    const aimed = internals(target).strategy as Extract<LocatorStrategy, { kind: 'nth' }>
    const aim = (tree: ViewNode[]) => {
      const { nodes, all, strategy } = this.#matching(tree)
      const picked = this.#visibleOne(nodes) ?? nodes[0]
      aimed.parent = strategy
      // With none visible, the first match, which Mobilewright waits on as on its own
      aimed.index = picked === undefined ? 0 : all.indexOf(picked)
    }
    const tree = await this.#read()
    aim(tree)
    this.hook.reuseNext(tree)
    // While this one waits, an interrupt's handler can act, and a case that left out an await can
    // start another action: each aims on, and takes its own aim back
    this.hook.aims.add(aim)
    const outer = this.hook.tapping
    if (TAPS.includes(name)) {
      this.hook.tapping = {
        node: (read) => queryAll(read, internals(target).strategy)[0],
        code: `${this.code}.${name}()`,
        types: TYPES.includes(name),
      }
    }
    try {
      // A covered element is waited for till the action's timeout, as Playwright waits while
      // another element would take a click: a page that scrolls a field above a bar a frame or
      // more after the focus moved to the one before it, on an emulator slow to draw, had it
      // still and covered in both of Mobilewright's reads. Nothing was sent: the check is before
      // the tap. Each try finds the element anew, where it is then
      const { options } = internals(target)
      const until = started + (timeout ?? options.timeout ?? MW_TIMEOUT)
      for (;;) {
        try {
          return await action(target)
        } catch (error) {
          if (!COVERS.has(error as object) || performance.now() >= until) throw error
          await sleep(options.pollInterval ?? MW_POLL)
        }
      }
    } catch (error) {
      // The strict check of a read in Mobilewright's wait: thrown again here, it starts at the caller
      if (error instanceof TurtleError) throw new TurtleError(error.code, error.message, error)
      if (!(error instanceof LocatorError)) throw error
      throw this.#gaveUp(name, target, error, performance.now() - started)
    } finally {
      this.hook.aims.delete(aim)
      this.hook.tapping = outer
    }
  }

  /** Mobilewright's giving up on an action, as an assertion that failed: that the element was
   *  there to take it. The last read tells which way it was not: no match, or a match that could
   *  not take it */
  #gaveUp(action: string, target: MwLocator, error: LocatorError, elapsed: number): TurtleError {
    const found = queryAll(this.hook.lastTree ?? [], internals(target).strategy).length > 0
    const [, reason, timeout] = /^Locator: (.+) after (\d+)ms$/.exec(error.message) ?? []
    const said =
      reason === undefined ? error.message : `${GAVE_UP[reason] ?? reason} after ${timeout} ms`
    return new TurtleError('ASSERTION_FAILED', `${this.code}.${action}(): ${said}`, {
      hint: 'The screen may have changed: in a session, observe again',
      data: {
        kind: found ? 'mismatch' : 'not-found',
        action,
        locator: this.code,
        reason: error.message,
        elapsed: Math.round(elapsed),
      },
    })
  }

  /** The element a query reads: the visible match, or with none visible the first match */
  async #one(): Promise<ViewNode | undefined> {
    const matches = await this.nodes()
    return this.#visibleOne(matches) ?? matches[0]
  }

  /** Two visible matches are ambiguous whatever the call: picking the first would quietly act on,
   *  or report, whichever came first in the tree */
  #visibleOne(matches: ViewNode[]): ViewNode | undefined {
    const visible = matches.filter((node) => node.isVisible)
    if (visible.length > 1) {
      throw new TurtleError(
        'AMBIGUOUS_LOCATOR',
        `${this.code} matches ${visible.length} visible elements`,
        {
          hint: 'Make it match one: chain it from a parent, filter() it, or pick one with nth()',
          data: { locator: this.code, count: visible.length },
        },
      )
    }
    return visible[0]
  }
}

class TurtleScreen extends Finder<MwScreen> implements Screen {
  viewTree(): Promise<ViewNode[]> {
    return this.source.viewTree()
  }

  screenshot(opts?: { scale?: number; clip?: Bounds; path?: string }): Promise<Buffer> {
    return this.source.screenshot(opts)
  }

  swipe(direction: Direction, opts?: SwipeOptions): Promise<void> {
    const code = `screen.${callCode('swipe', [direction, opts])}`
    return this.hook.logged(code, () => this.source.swipe(direction, opts))
  }

  pressButton(name: 'BACK' | 'HOME' | 'ENTER' | 'VOLUME_UP' | 'VOLUME_DOWN'): Promise<void> {
    return this.hook.logged(`screen.${callCode('pressButton', [name])}`, () =>
      this.source.pressButton(name),
    )
  }
}

export interface Wrapped {
  screen: Screen
  device: Device
  /** Interrupts, the last tree and the read counts: for fixtures and sessions, never for cases */
  hook: Hook
}

/** The driver's methods the façade replaces: the hook's read, the swipe kept on the screen, the
 *  taps checked for what covers their point, and on iOS the double tap and the fill, and the RPC
 *  every call goes through */
const REPLACED = [
  'getViewHierarchy',
  'swipe',
  'tap',
  'doubleTap',
  'longPress',
  'fill',
  'pressButton',
  'call',
] as const

/** By driver, the one the hook cuts into: the device the fixtures hand on is a stand-in for
 *  Mobilewright's (test.ts), on the same driver. With the driver's own properties the façade
 *  replaced, as they were, for unwrap() */
const wrapped = new WeakMap<
  object,
  { facade: Wrapped; own: [string, PropertyDescriptor | undefined][] }
>()

/** The façade over a device Mobilewright connected. Once per driver: a second hook would wrap the
 *  first, and count the trees the first one reuses as reads */
export function wrap({
  device,
  adb = android.adb,
  busy = agentBusy,
  exec = iosApp.exec,
  trouble = async (id) => iosDevice.agentTrouble(exec, id, theMobilecli()),
  restart = async (id) => iosDevice.restartAgent(exec, id, theMobilecli()),
}: {
  device: MwDevice
  /** What reads the density, which a size in dp needs (iter-3) */
  adb?: android.Adb
  /** What asks an iOS device's agent whether it is busy (ios-engine-tree) */
  busy?: AgentBusy
  /** What runs devicectl and mobilecli for the two below, unless a test fakes it */
  exec?: iosApp.Exec
  /** What finds why the agent of a real iPhone did not come up (ios-real-device) */
  trouble?: (id: string) => Promise<TurtleError | undefined>
  /** What ends the agent of a real iPhone that did not get ready, for mobilecli to start anew */
  restart?: (id: string) => Promise<void>
}): Wrapped {
  const known = wrapped.get(device.driver)
  if (known !== undefined) return known.facade
  const own = REPLACED.map(
    (name) =>
      [name, Object.getOwnPropertyDescriptor(device.driver, name)] as [
        string,
        PropertyDescriptor | undefined,
      ],
  )
  const hook: Hook = new Hook(
    device.driver,
    () => screen,
    (locator, tree) => matching(tree, internals(TurtleLocator.raw(locator)).strategy).nodes,
    // iOS's sizes are in points already, which are what dp are on Android (ios-engine-tree)
    async () =>
      info(device).platform === 'ios'
        ? 1
        : android.density(adb, await android.serialOf(adb, device.id)),
  )
  emptyScreen(device.driver)
  keepSwipesOnScreen(device.driver, () => hook.screenSize())
  if (info(device).platform === 'android') {
    hook.hidden = () => unseenOn(device.driver)
    tapUncovered(device.driver, hook, {
      keyboardOf: async (tree) =>
        focusedField(tree) ? android.keyboard(adb, await android.serialOf(adb, device.id)) : null,
    })
  }
  if (info(device).platform === 'ios') {
    noBackOnIos(device.driver)
    heldUpByTheApp(device.driver, device.id, busy)
    if (deviceType(device) === 'real')
      sayTrouble(device.driver, device.id, hook, {
        trouble: () => trouble(device.id),
        restart: () => restart(device.id),
      })
    doubleTapOnIos(device.driver)
    hook.unit = 'pt'
    hook.marks = async (tree) => offScreen(tree, await hook.screenSize())
    LISTS_CUT.add(hook)
    ONE_GESTURE.add(hook)
    let statusBar: Promise<Bounds | null> | undefined
    tapUncovered(device.driver, hook, {
      ios: true,
      keyboardOf: async (tree) => iosKeyboard(tree)?.bounds ?? null,
      // Read once a connection, and only for a tap near the top: it costs a dump of its own
      statusBarOf: () =>
        (statusBar ??= statusBarOn(device.driver).catch(() => {
          statusBar = undefined
          return null
        })),
    })
    fillOnIos(device.driver, hook)
  }
  const screen = new TurtleScreen(device.screen, '', hook)
  const facade = {
    screen,
    device: {
      info: () => info(device),
      settings: (settings: Record<string, string>) =>
        hook.logged(`device.${callCode('settings', [settings])}`, () => setMidCase(hook, settings)),
    },
    hook,
  }
  wrapped.set(device.driver, { facade, own })
  return facade
}

/** device.settings(): what the md's settings: would refuse is USAGE here, and so is a device with no
 *  case on it, whose end would put them back; past the case's timeout, nothing is set any more */
async function setMidCase(hook: Hook, settings: Record<string, string>): Promise<void> {
  if (hook.stopped !== undefined) throw hook.stopped
  const problems = settingsProblems(settings)
  if (problems.length > 0) {
    throw new TurtleError('USAGE', `device.settings(): ${problems.map(settingsMessage).join('; ')}`)
  }
  if (hook.settings === undefined) {
    throw new TurtleError(
      'USAGE',
      'device.settings() works in a case turtle runs, whose end puts the settings back',
    )
  }
  await hook.settings(settings)
}

/** Takes the façade off the driver, the methods it replaced as they were, so that the next wrap()
 *  makes a new one, and a new hook: a run's driver is the worker's, from one case to the next
 *  (concurrent-turtles), and the next case starts with none of the last one's interrupts, trees
 *  or counts */
export function unwrap(driver: object): void {
  const known = wrapped.get(driver)
  if (known === undefined) return
  for (const [name, descriptor] of known.own) {
    if (descriptor === undefined) delete (driver as Record<string, unknown>)[name]
    else Object.defineProperty(driver, name, descriptor)
  }
  wrapped.delete(driver)
}

/** BACK on iOS, which has no such button, as USAGE that says how a person goes back, before the
 *  driver sends it: mobilecli's answer is an RpcError, "unsupported button: BACK". Not a swipe from
 *  the left edge in its place, which a sheet or a page of the App's own takes for something else
 *  or nothing, and the action would pass where the case went astray (ios-engine-tree) */
function noBackOnIos(driver: MobilewrightDriver): void {
  const press = driver.pressButton.bind(driver)
  driver.pressButton = async (button) => {
    if (button === 'BACK') {
      throw new TurtleError('USAGE', "screen.pressButton('BACK') has no button to press on iOS", {
        hint:
          "iOS has no back button. Go back as a person does: tap the page's back button, by its " +
          "testID, or a sheet's close button; where the page takes a swipe from the left edge, " +
          "screen.swipe('right', { startX: 1 })",
      })
    }
    return press(button)
  }
}

/** The driver's double tap on iOS as mobilecli's own, one gesture of two fingers, the second down
 *  once the first is up, where Mobilewright's is two taps: XCTest takes one gesture at a time, about
 *  0.35 s a tap, so that two taps are two single ones (ios-double-tap, mobilewright-upgrade) */
function doubleTapOnIos(driver: MobilewrightDriver): void {
  const rpc = driver as unknown as {
    call(method: string, params: object): Promise<unknown>
  }
  driver.doubleTap = async (x, y) => {
    await rpc.call('device.io.doubletap', { x: Math.round(x), y: Math.round(y) })
  }
}

/** How long a fill on iOS waits for the keyboard to come back once it has typed */
const KEYBOARD_BACK = 3_000

/** A fill or a clear on iOS reads the screen once between its tap and its typing, and that read
 *  serves two ends (ios-real-device). Where another field has the focus and the field does not, the
 *  tap missed it: the page moved between the read the tap was aimed by and the tap, and typing would
 *  put the text in that other field, a wrong result passed off as right. The action aims again, as
 *  it does at a covered tap. And where the keyboard was up, the fill returns only once it is in the
 *  tree again: on a real iPhone the typing puts it away for about 2 s, then iOS brings it back for
 *  the field and the page moves, under the next action's tap (Pond's checkout, where Postcode's tap
 *  went to Place order). Our reading of mobilecli's driver is that it types with HID keys, which
 *  iOS takes for a hardware keyboard. On a simulator we expect the keyboard to stay, which the
 *  first read after the typing then finds: a fill there costs two reads, the one before its typing
 *  and that one; not seen yet. A keyboard that does not come back, as with a hardware one, is
 *  waited for KEYBOARD_BACK */
function fillOnIos(driver: MobilewrightDriver, hook: Hook): void {
  const fill = driver.fill.bind(driver)
  driver.fill = async (text) => {
    const tapping = hook.tapping
    // The tree the tap was aimed by, which the hook read last
    const aimed = hook.lastTree && tapping?.node(hook.lastTree)
    const tree = await driver.getViewHierarchy()
    const field = tapping?.node(tree)
    const focused = focusedIn(tree)
    if (
      tapping &&
      aimed &&
      field &&
      focused &&
      !inside(field, focused) &&
      !inside(focused, field)
    ) {
      const frame = ({ x, y, width, height }: Bounds) => `(${x},${y},${width},${height})`
      const said = `${nodeSaid(focused)} ${frame(focused.bounds)} has it`
      const error = new TurtleError(
        'ASSERTION_FAILED',
        `${tapping.code}: the tap did not give it the focus: ${said}; it was tapped at ${frame(aimed.bounds)}, and is at ${frame(field.bounds)} now`,
        {
          hint:
            'Nothing was typed. The page moved as it was tapped, and the tap fell beside the field; ' +
            'or the field takes no focus from a tap',
          data: { kind: 'mismatch', action: tapping.code, reason: said },
        },
      )
      COVERS.add(error)
      throw error
    }
    const keyboard = iosKeyboard(tree) !== null
    await fill(text)
    if (!keyboard) return
    const until = performance.now() + KEYBOARD_BACK
    while (iosKeyboard(await driver.getViewHierarchy()) === null && performance.now() < until) {
      await sleep(MW_POLL)
    }
  }
}

/** More than two taps, or two with an interval, on iOS, as USAGE, before any tap: of three or more
 *  in one gesture some are lost, and the time between two is XCTest's own, about 70 ms whatever is
 *  asked (mobilewright-upgrade) */
function notOnIos(times: number | undefined, interval: number | undefined): TurtleError {
  return new TurtleError('USAGE', `tap(${literal({ times, interval })}) cannot be sent on iOS`, {
    hint:
      'iOS takes one tap, or a double tap, tap({ times: 2 }) with no interval: of more taps in a ' +
      'row some are lost, and the time between two cannot be set. For slow taps, a tap() each; ' +
      'what only quicker ones do is not checked on iOS: report it so',
  })
}

/** A position on an element, each share from 0 to 1, or USAGE (iter-3) */
function positionOf(position: Position): Position {
  const share = (value: unknown) => typeof value === 'number' && value >= 0 && value <= 1
  if (!share(position.x) || !share(position.y)) {
    throw new TurtleError(
      'USAGE',
      `tap({ position }) takes x and y from 0 to 1, shares of the element's width and height, not ${literal(position)}`,
    )
  }
  return position
}

/** How many taps, a whole number from 1, and the ms between two, from 0, which only goes with
 *  times; or USAGE (iter-3) */
function timesOf(
  times: number | undefined,
  interval: number | undefined,
): { times: number; interval: number } {
  if (times !== undefined && (!Number.isInteger(times) || times < 1)) {
    throw new TurtleError(
      'USAGE',
      `tap({ times }) takes a whole number from 1, not ${literal(times)}`,
    )
  }
  if (interval !== undefined && times === undefined) {
    throw new TurtleError('USAGE', 'tap({ interval }) is the time between taps: it goes with times')
  }
  if (interval !== undefined && !(Number.isFinite(interval) && interval >= 0)) {
    throw new TurtleError('USAGE', `tap({ interval }) takes ms from 0, not ${literal(interval)}`)
  }
  return { times: times ?? 1, interval: interval ?? TAP_INTERVAL }
}

/** An element's swipe's distance, above 0 to 1, and its duration, ms above 0, or USAGE (iter-3) */
function swipeOf({ distance, duration }: ElementSwipeOptions): ElementSwipeOptions {
  const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value)
  if (distance !== undefined && (!number(distance) || distance <= 0 || distance > 1)) {
    throw new TurtleError(
      'USAGE',
      `swipe({ distance }) takes a share of the element above 0 to 1, not ${literal(distance)}`,
    )
  }
  if (duration !== undefined && (!number(duration) || duration <= 0)) {
    throw new TurtleError('USAGE', `swipe({ duration }) takes ms above 0, not ${literal(duration)}`)
  }
  return { distance, duration }
}

/** How far from the edge a swipe that would have ended off the screen ends instead, as a share of
 *  the screen */
const SWIPE_MARGIN = 0.05

/** A swipe that would end off the screen ends inside it (iter-2). Mobilewright swipes an element
 *  from its center by half the screen, so that one in the upper half swiped up would end above its
 *  top, which the device refuses with "negative coordinates": it goes as far as the screen leaves
 *  room for, short of the edge. A swipe that ends on the screen goes as it would have */
function keepSwipesOnScreen(
  driver: MobilewrightDriver,
  screenSize: () => Promise<{ width: number; height: number }>,
): void {
  const swipe = driver.swipe.bind(driver)
  driver.swipe = async (direction, opts) => {
    const { width, height } = await screenSize()
    const across = direction === 'left' || direction === 'right'
    const size = across ? width : height
    const start = (across ? opts?.startX : opts?.startY) ?? size / 2
    const back = direction === 'up' || direction === 'left'
    const end = start + (back ? -1 : 1) * (opts?.distance ?? size / 2)
    const room = back ? start : size - start
    // A screen whose size the driver cannot say is left to the device
    if (size <= 0 || (end >= 0 && end <= size) || room <= 0) return swipe(direction, opts)
    const margin = size * SWIPE_MARGIN
    return swipe(direction, { ...opts, distance: room > 2 * margin ? room - margin : room / 2 })
  }
}

/** From one tap of tap({ times }) to the next, in ms: within a double tap's time, 300 ms, and past
 *  the 40 ms below which Android takes a second tap for the same one */
const TAP_INTERVAL = 100

/** A node of the tree mobilecli's Android agent reads, in the raw dump: what the tree leaves out of
 *  it, whether the node is visible to the user, false for a view drawn at alpha 0, is there */
interface RawNode {
  class?: string
  'resource-id'?: string
  visible?: boolean
  rect?: ViewNode['bounds']
  children?: RawNode[]
}

/** The nodes mobilecli's agent says the user cannot see, from its raw dump (mobilecli 1.0.27 reads
 *  isVisibleToUser and drops it from the tree it hands on). None where the driver has no such
 *  call, or the dump is not the agent's JSON, as uiautomator's XML it falls back to */
async function unseenOn(driver: MobilewrightDriver): Promise<Unseen[]> {
  const { call } = driver as unknown as {
    call?: (method: string, params: object) => Promise<unknown>
  }
  if (call === undefined) return []
  const { rawData } = ((await call.call(driver, 'device.dump.ui', { format: 'raw' })) ?? {}) as {
    rawData?: unknown
  }
  let hierarchy: RawNode[]
  try {
    hierarchy = (JSON.parse(String(rawData)) as { hierarchy?: RawNode[] }).hierarchy ?? []
  } catch {
    return []
  }
  const unseen: Unseen[] = []
  const visit = (nodes: RawNode[]) => {
    for (const node of nodes) {
      if (node.visible === false && node.rect !== undefined) {
        unseen.push({
          type: node.class ?? '',
          identifier: node['resource-id'] ?? '',
          bounds: node.rect,
        })
      }
      visit(node.children ?? [])
    }
  }
  visit(hierarchy)
  return unseen
}

/** The actions that tap their element, on its center or at a place of it */
const TAPS: readonly string[] = ['tap', 'fill', 'clear', 'longPress']

/** Mobilewright's own defaults, where a locator has none: an action's timeout, and its poll */
const MW_TIMEOUT = 5_000
const MW_POLL = 100

/** The errors of a tap found covered, or of one that missed its field, which the action waits out */
const COVERS = new WeakSet<object>()

/** Those of them that type into the element after the tap */
const TYPES: readonly string[] = ['fill', 'clear']

/** What to do about an element covered */
const COVERED_HINT =
  "Bring it out first: scroll it up into the open, or put the keyboard away (screen.pressButton('BACK') " +
  'in a case, act press BACK in a session); or tap another part of it, tap({ position })'

/** The same on iOS, which has no BACK: a tap where nothing takes one puts the keyboard away */
const COVERED_HINT_IOS =
  'Bring it out first: scroll it into the open, out from under the bar or the keyboard, or put ' +
  'the keyboard away (tap a part of the screen that takes no tap, or press ENTER where the ' +
  "keyboard's return key closes it); or tap another part of it, tap({ position })"

/** How tapUncovered() reads what can be over a tap's point beside the tree's nodes: the keyboard,
 *  and on iOS the status bar */
interface Covers {
  /** iOS's: the keyboard and the status bar are nodes of the tree */
  ios?: true
  keyboardOf: (tree: ViewNode[]) => Promise<Bounds | null>
  statusBarOf?: () => Promise<Bounds | null>
}

/** The hooks of devices whose lists show what is in them within their frame alone, which the tree
 *  does not cut a node to: iOS's (ios-fixtures-pages) */
const LISTS_CUT = new WeakSet<Hook>()

/** The hooks of devices that take one gesture at a time, where a double tap is a gesture of its own
 *  and not two taps: iOS's (ios-double-tap, mobilewright-upgrade) */
const ONE_GESTURE = new WeakSet<Hook>()

/** How far from a list's edge a swipe in it starts, and how far past the element it goes */
const LIST_EDGE = 16

/** Whether the middle of a node, where a tap lands, lies within the frame */
const seenIn = (frame: Bounds, { x, y, width, height }: Bounds) =>
  within(frame, { x: x + width / 2, y: y + height / 2 })

/** scrollIntoView on iOS (ios-fixtures-pages): Mobilewright's takes an element within the screen
 *  as in view, and one in a list yet outside the list's frame, under a bar the App draws beside
 *  it, it leaves there. While the middle of the element, where a tap lands, lies outside the part
 *  of the screen its list shows it on, swipe from within a list it is in, the innermost with room
 *  for the swipe, as far as the element lies outside; not in a list, not in the tree, or no list
 *  with room, Mobilewright's own */
async function intoList(raw: MwLocator, opts?: ScrollOptions): Promise<void> {
  const { driver, strategy } = internals(raw)
  const swipes = opts?.maxSwipes ?? 10
  const screen = await driver.getScreenSize()
  const theirs = (swiped: number) =>
    raw.scrollIntoViewIfNeeded({ ...opts, maxSwipes: Math.max(1, swipes - swiped) })
  for (let swiped = 0; ; swiped += 1) {
    const tree = await driver.getViewHierarchy()
    const node = queryAll(tree, strategy)[0]
    const list = node && scrolledIn(tree, node, screen)
    if (node === undefined || list === undefined) return theirs(swiped)
    if (seenIn(list.frame, node.bounds)) return
    if (swiped === swipes) {
      throw new LocatorError(`Element not scrolled into view after ${swipes} swipes`, strategy)
    }
    const { frame } = list
    const { x, y, width, height } = node.bounds
    const gaps = {
      up: y + height - (frame.y + frame.height),
      down: frame.y - y,
      left: x + width - (frame.x + frame.width),
      right: frame.x - x,
    }
    const [direction, gap] = (Object.entries(gaps) as [Direction, number][]).reduce((a, b) =>
      b[1] > a[1] ? b : a,
    )
    const across = direction === 'left' || direction === 'right'
    const roomOf = ({ frame }: { frame: Bounds }) =>
      (across ? frame.width : frame.height) - 2 * LIST_EDGE
    // A list cut to nothing by the one it is in, scrolled past: the swipe goes in that one
    const swiper = list.lists.find((each) => roomOf(each) > 0)
    if (swiper === undefined) return theirs(swiped)
    const on = swiper.frame
    const start = (from: number, size: number, back: boolean) =>
      back ? from + LIST_EDGE : from + size - LIST_EDGE
    await driver.swipe(direction, {
      startX: across ? start(on.x, on.width, direction === 'right') : on.x + on.width / 2,
      startY: across ? on.y + on.height / 2 : start(on.y, on.height, direction === 'down'),
      distance: Math.round(Math.min(gap + LIST_EDGE, roomOf(swiper))),
    })
    await sleep(LIST_SETTLE)
  }
}

/** How long a list takes to come to rest after a swipe, before the next read */
const LIST_SETTLE = 300

/** Whether the point is within the bounds */
const within = ({ x, y, width, height }: Bounds, point: { x: number; y: number }) =>
  point.x >= x && point.x < x + width && point.y >= y && point.y < y + height

/** Whether the node is the root or inside it */
const inside = (root: ViewNode, node: ViewNode): boolean =>
  root === node || root.children.some((child) => inside(child, node))

/** The frame of the status bar in mobilecli's raw dump of an iOS device, XCUITest's snapshot: its
 *  StatusBar elements, elementType 25, in points. null with none, the status bar hidden */
async function statusBarOn(driver: MobilewrightDriver): Promise<Bounds | null> {
  const { call } = driver as unknown as {
    call?: (method: string, params: object) => Promise<unknown>
  }
  if (call === undefined) return null
  const { rawData } = ((await call.call(driver, 'device.dump.ui', { format: 'raw' })) ?? {}) as {
    rawData?: unknown
  }
  type Raw = {
    elementType?: number
    frame?: { X: number; Y: number; Width: number; Height: number }
    children?: Raw[]
  }
  const root = (typeof rawData === 'string' ? JSON.parse(rawData) : rawData) as Raw | undefined
  const frames: Bounds[] = []
  const visit = (node: Raw) => {
    const { elementType, frame } = node
    if (elementType === 25 && frame !== undefined && frame.Width > 0 && frame.Height > 0) {
      frames.push({ x: frame.X, y: frame.Y, width: frame.Width, height: frame.Height })
    }
    for (const child of node.children ?? []) visit(child)
  }
  if (root !== undefined && root !== null) visit(root)
  if (frames.length === 0) return null
  const x = Math.round(Math.min(...frames.map((frame) => frame.x)))
  const y = Math.round(Math.min(...frames.map((frame) => frame.y)))
  const right = Math.round(Math.max(...frames.map((frame) => frame.x + frame.width)))
  const bottom = Math.round(Math.max(...frames.map((frame) => frame.y + frame.height)))
  return { x, y, width: right - x, height: bottom - y }
}

/** A tap, a double tap or a long press of an action on its element fails as covered, before it
 *  acts, where something else is on its point: the keyboard, which is over everything, on Android
 *  read only while a text field has focus, as the keyboard shows for one, and not in the tree, on
 *  iOS its nodes in the tree (ios-engine-tree); on iOS the status bar, which takes a tap on its
 *  frame itself, and a navigation bar, a tab bar or a toolbar, which iOS draws over the page; and
 *  for a fill or a clear, a clickable node drawn over the field in the tree, which would take the
 *  tap while the text went into the field focused before, as a bar over a form's last field did
 *  (review of Pond's pages). Not for a tap or a long press: an elevation lifts a node over the
 *  ones after it, which the tree does not say, and a tap that worked would fail. The action tries
 *  again till its timeout, and fails as covered once the element is still covered then */
function tapUncovered(
  driver: MobilewrightDriver,
  hook: Hook,
  { ios, keyboardOf, statusBarOf }: Covers,
): void {
  const check = async (x: number, y: number) => {
    const tree = hook.lastTree
    const tapping = hook.tapping
    const node = tree && tapping?.node(tree)
    if (tree === null || tapping === undefined || node === undefined || node === null) return
    const fail = (said: string) => {
      const error = new TurtleError(
        'ASSERTION_FAILED',
        `${tapping.code}: covered: the point it taps, (${x},${y}), is ${said}`,
        {
          hint: ios ? COVERED_HINT_IOS : COVERED_HINT,
          data: { kind: 'mismatch', action: tapping.code, reason: said },
        },
      )
      COVERS.add(error)
      return error
    }
    const frame = ({ x, y, width, height }: Bounds) => `(${x},${y},${width},${height})`
    // A key of the keyboard, or the status bar's own, is what it is over
    const system = ios ? [...iosSystem(tree)].some((root) => inside(root, node)) : false
    const keyboard = system ? null : await keyboardOf(tree).catch(() => null)
    if (keyboard !== null && within(keyboard, { x, y })) {
      throw fail(
        ios
          ? `under the keyboard ${frame(keyboard)}`
          : `under the keyboard ${frame(keyboard)}, which the screen's tree does not show`,
      )
    }
    if (!system && statusBarOf !== undefined && y < STATUS_BAR_REACH) {
      const status = await statusBarOf()
      if (status !== null && within(status, { x, y })) {
        throw fail(`under the status bar ${frame(status)}`)
      }
    }
    const bar = ios ? iosBarOver(tree, node, { x, y }, await hook.screenSize()) : undefined
    if (bar !== undefined) {
      throw fail(
        `under ${bareTypeName(bar.type)} ${nodeSaid(bar)} ${frame(bar.bounds)}, a bar iOS draws over the page`,
      )
    }
    const list = ios ? scrolledIn(tree, node) : undefined
    if (list !== undefined && !within(list.frame, { x, y })) {
      throw fail(
        `outside ${bareTypeName(list.scroller.type)} ${nodeSaid(list.scroller)} ${frame(list.frame)}, the list it is in, which shows it there alone`,
      )
    }
    const over = tapping.types ? drawnOver(tree, node, { x, y }) : undefined
    if (over !== undefined) {
      throw fail(
        `on ${nodeSaid(over)} ${frame(over.bounds)}, drawn over it, which would take the tap`,
      )
    }
  }
  const tap = driver.tap.bind(driver)
  driver.tap = async (x, y) => {
    await check(x, y)
    return tap(x, y)
  }
  if (ios) {
    const doubleTap = driver.doubleTap.bind(driver)
    driver.doubleTap = async (x, y) => {
      await check(x, y)
      return doubleTap(x, y)
    }
  }
  const longPress = driver.longPress.bind(driver)
  driver.longPress = async (x, y, duration) => {
    await check(x, y)
    return longPress(x, y, duration)
  }
}

/** Whether a text field has focus, which the keyboard shows for */
function focusedField(tree: ViewNode[]): boolean {
  return focusedIn(tree) !== undefined
}

/** The text field with the focus, the first in the tree */
function focusedIn(tree: ViewNode[]): ViewNode | undefined {
  for (const node of tree) {
    const found = node.isFocused === true && isTextField(node) ? node : focusedIn(node.children)
    if (found !== undefined) return found
  }
  return undefined
}

/** A node as a covered tap names it: its text, its label, its id, or its type */
function nodeSaid(node: ViewNode): string {
  const id = node.identifier?.replace(/^.*:id\//, '')
  return node.text
    ? `"${node.text}"`
    : node.label
      ? `label="${node.label}"`
      : id
        ? `id=${id}`
        : node.type
}

/** How mobilecli says the device opened nothing for a URL: on an iOS simulator, with simctl's exit
 *  status, 194 for a scheme no App takes; on Android, with what am start said, since 1.0.27 also
 *  where am exits 0 on it, which was silent before (mobilewright-upgrade) */
const UNOPENED = /^failed to open URL on device \S+: /

/** A deep link the device opened nothing for, as USAGE with what mobilecli said */
function unopened(error: unknown, url: string): TurtleError | undefined {
  if (!(error instanceof Error) || !UNOPENED.test(error.message)) return undefined
  return new TurtleError('USAGE', `the device opened nothing for ${url}`, {
    hint:
      "No App on the device takes the URL: check its scheme and host, and that the App's build " +
      'on the device declares them. A URL of the system the device keeps to itself, as prefs: ' +
      'on iOS, cannot be opened this way',
    data: { url, error: error.message },
  })
}

/** Device makes the id public, and keeps the platform in the session connect() returned */
function info(device: MwDevice): DeviceInfo {
  const { session } = device as unknown as { session: { platform: DeviceInfo['platform'] } }
  return { id: device.id, platform: session.platform }
}

/** The App a project tests: its bundleId, the activity it is launched with, if any, and the
 *  directory of its snapshots */
export interface AppTarget {
  bundleId: string
  launchActivity?: string
  /** The App's build on this Mac, which a snapshot is put back with on a real iPhone (buildAt) */
  appPath?: string
  snapshots: string
  /** On iOS, what the App launches with each time (ios-logs-locale-settings): the
   *  launch arguments of the project's language, and the environment of the settings, TZ */
  launchArguments?: string[]
  launchEnvironment?: Record<string, string>
}

/** The device's type as the driver connected to it, which a run's device pool picks: a simulator,
 *  an emulator or a real device */
export function deviceType(device: MwDevice): string | undefined {
  return (device.driver as unknown as { session?: { deviceType?: string } }).session?.deviceType
}

/** The App in front, as mobilecli reads it: its bundle id, and what of it, which Mobilewright's
 *  getForegroundApp() leaves out. Its driver's call is private in its types, a plain method at run
 *  time */
function frontOf(device: MwDevice): () => Promise<iosApp.Front> {
  return async () => {
    const { call } = device.driver as unknown as {
      call(method: string): Promise<{ bundleId?: string; packageName?: string; activity?: string }>
    }
    const said = await call.call(device.driver, 'device.apps.foreground')
    return { bundleId: said.bundleId ?? said.packageName ?? '', activity: said.activity }
  }
}

/** What runs simctl and the commands on the simulator's files, for the App on an iOS simulator, and
 *  devicectl for it on a real iPhone: the real ones unless a test fakes them */
export interface Simulator {
  exec?: iosApp.Exec
  run?: RunSync
  /** On a real iPhone, the launch arguments that send the App's requests through tunnel, asked for
   *  at each launch, as the way there may have changed (ios-real-device) */
  proxy?: () => Promise<string[]>
}

/** What a launch with the snapshot `name` refuses for the config and the files alone, nothing on
 *  the device read: a snapshot this platform has none of, and on a real iPhone no build to put it
 *  back with. session open asks before it starts anything, which a refusal then leaves none of */
export async function refuseSnapshot(
  exec: iosApp.Exec,
  device: { platform: 'android' | 'ios'; type?: string },
  { snapshots, appPath, bundleId }: { snapshots: string; appPath?: string; bundleId: string },
  name: string,
): Promise<void> {
  const ios = device.platform === 'ios'
  const { tar } = ios
    ? iosApp.iosSnapshotFiles(snapshots, name)
    : android.snapshotFiles(snapshots, name)
  if (!existsSync(tar)) throw noSnapshot(snapshots, name, device.platform)
  if (ios && device.type !== 'simulator') await iosDevice.buildAt(exec, appPath, bundleId)
}

/** A snapshot of the name that this platform has none of: USAGE, which says so where the other
 *  platform has one of that name, since each keeps its own (ios-app-snapshot) */
function noSnapshot(dir: string, name: string, platform: 'android' | 'ios'): TurtleError {
  const other = platform === 'ios' ? 'Android' : 'iOS'
  const there =
    platform === 'ios'
      ? existsSync(android.snapshotFiles(dir, name).tar)
      : existsSync(iosApp.iosSnapshotFiles(dir, name).tar)
  const here = platform === 'ios' ? 'iOS' : 'Android'
  if (!there) {
    const { tar } =
      platform === 'ios' ? iosApp.iosSnapshotFiles(dir, name) : android.snapshotFiles(dir, name)
    return new TurtleError('USAGE', `no snapshot ${tar}`, {
      hint: 'turtle snapshot list lists the snapshots; app.snapshot(name) saves one',
    })
  }
  return new TurtleError(
    'USAGE',
    `snapshot ${name} was saved on ${other}, and is not put back on ${here}`,
    {
      hint:
        `Each platform keeps snapshots of its own, of the same name too: save ${name} on ${here} ` +
        `as well, with app.snapshot('${name}') or turtle snapshot save ${name} --project <one of ` +
        'its projects>, and a case run on both puts back each its own',
      data: { snapshot: name },
    },
  )
}

/** The façade over the App on a device Mobilewright connected. Its data and its permissions, which
 *  mobilecli does not reach, go through adb on Android, through simctl on an iOS simulator and
 *  through devicectl on a real iPhone, as does its launch on iOS, and the wait for it in front after
 *  a launch on each. The step logs each call as the case wrote it */
export function wrapApp(
  device: MwDevice,
  target: AppTarget,
  adb: android.Adb = android.adb,
  { exec = iosApp.exec, run = runSync, proxy }: Simulator = {},
): App {
  const { bundleId, launchActivity, snapshots } = target
  const { hook } = wrap({ device, adb })
  const logged = <T>(method: string, args: unknown[], work: () => Promise<T>) =>
    hook.logged(`app.${callCode(method, args)}`, work)
  const ios = info(device).platform === 'ios'
  const simulator = ios && deviceType(device) === 'simulator'
  /** The App's launch, stop and data on iOS, where a simulator and a real iPhone each have a way */
  const its = simulator ? iosApp : iosDevice
  const terminate = () =>
    ios && !simulator
      ? iosDevice.terminate(exec, device.id, bundleId)
      : terminateAppIfRunning(device, bundleId)
  const files = (name: string) => android.snapshotFiles(snapshots, name)
  const iosFiles = (name: string) => iosApp.iosSnapshotFiles(snapshots, name)
  const front = frontOf(device)
  /** With the hours a case set last; a session's arguments have its own in them */
  const inHours = (given: string[]) =>
    hook.timeFormat === undefined ? given : iosApp.withHours(given, hook.timeFormat)
  /** On iOS turtle launches the App itself, with the launch arguments Mobilewright's launch does not
   *  take, and waits for it in front */
  const launchOnIos = async (opts: { snapshot?: string; resume?: boolean }) => {
    // A simulator shut down says so now, not 30 s on as an App that did not come to the front
    const down = simulator ? simulatorDown(device.id, run) : undefined
    if (down !== undefined) throw down
    if (opts.snapshot !== undefined && !existsSync(iosFiles(opts.snapshot).tar)) {
      throw noSnapshot(snapshots, opts.snapshot, 'ios')
    }
    const build =
      simulator || opts.snapshot === undefined
        ? undefined
        : await iosDevice.buildAt(exec, target.appPath, bundleId)
    // Before the App is stopped: where the library cannot be made, or there is no way to tunnel, it
    // is left as it is
    const environment = await withLibrary(exec, target.launchEnvironment)
    const through = (await proxy?.()) ?? []
    // mobilecli's agent first: one that starts after the App sends it to the background, which
    // Mobilewright's own launch reads the front for as well
    await device.getForegroundApp().catch(() => {})
    if (opts.resume !== true) await terminate()
    if (opts.snapshot !== undefined) {
      const saved = iosFiles(opts.snapshot)
      const warnings = build
        ? await iosDevice.restoreSnapshot(exec, device.id, bundleId, saved, build)
        : await iosApp.restoreSnapshot(exec, device.id, bundleId, saved)
      // Playwright shows what a test writes to stderr with the test
      for (const warning of warnings) console.warn(warning)
    }
    await its.launch(exec, device.id, bundleId, {
      arguments: [...inHours(target.launchArguments ?? []), ...through],
      environment: { ...environment, ...hook.launchEnvironment },
    })
    await iosApp.waitInFront(front, bundleId, {
      running: () => its.appRunning(exec, device.id, bundleId),
    })
  }
  return {
    launch: (opts = {}) =>
      logged('launch', [opts], async () => {
        // One it does not know would be left out without a word, and the case would go on as if
        // it had, clearState above all
        const unknown = Object.keys(opts).filter((key) => key !== 'snapshot' && key !== 'resume')
        if (unknown.length > 0) {
          throw new TurtleError(
            'USAGE',
            `app.launch() takes { snapshot } or { resume }, not ${unknown.join(', ')}`,
            {
              hint:
                "The App's data is put back by a snapshot: app.launch({ snapshot: 'name' }), " +
                'saved with app.snapshot() or turtle snapshot save',
              data: { options: unknown },
            },
          )
        }
        if (opts.resume === true && opts.snapshot !== undefined) {
          throw new TurtleError(
            'USAGE',
            'app.launch() takes { snapshot } or { resume: true }, not both: a snapshot is put back with the App stopped',
          )
        }
        if (ios) return launchOnIos(opts)
        // Read once, for the snapshot and the wait in front
        const serial = await android.serialOf(adb, device.id)
        // A screen off or locked says so now, before the data is put back, not 30 s after the
        // launch as an App that did not come to the front
        await android.assertScreenReady(adb, serial)
        if (opts.snapshot !== undefined) {
          // Android's own, else the iOS one of the name, said
          if (!existsSync(files(opts.snapshot).tar)) {
            throw noSnapshot(snapshots, opts.snapshot, 'android')
          }
          const warning = await android.restoreSnapshot(adb, serial, bundleId, files(opts.snapshot))
          // Playwright shows what a test writes to stderr with the test
          if (warning !== undefined) console.warn(warning)
        }
        // Resumed, the App is left running: the launch brings its task back to the front, as a tap
        // of its icon does (iter-3)
        if (opts.resume !== true) await terminate()
        // Mobilewright's own wait ends at the first foreground mobilecli cannot read, and goes on
        // as if the App were in front
        await device.launchApp(bundleId, { activity: launchActivity, noWaitAfter: true })
        await android.waitInFront(adb, serial, bundleId)
      }),
    terminate: () => logged('terminate', [], terminate),
    deeplink: (url) =>
      logged('deeplink', [url], () =>
        device.openUrl(url).catch((error: unknown) => {
          throw unopened(error, url) ?? error
        }),
      ),
    snapshot: (name, opts = {}) =>
      logged('snapshot', [name, opts], async () => {
        if (ios) {
          await its.saveSnapshot(exec, device.id, bundleId, iosFiles(name), opts)
          return
        }
        const serial = await android.serialOf(adb, device.id)
        await android.saveSnapshot(adb, serial, bundleId, files(name), opts)
      }),
    grantPermissions: (perms) =>
      logged('grantPermissions', [perms], async () => {
        if (simulator) {
          await iosApp.grantServices(exec, device.id, bundleId, iosServices(perms))
          return
        }
        if (ios) {
          throw new TurtleError(
            'USAGE',
            'app.grantPermissions() works on Android and on an iOS simulator only: no command ' +
              'grants a permission on a real iPhone',
            {
              hint:
                "Let the App ask, and have the project's interrupts tap the system's dialog: the " +
                'App keeps the answer until it is uninstalled',
            },
          )
        }
        const serial = await android.serialOf(adb, device.id)
        // Full names as they are; a short name reads what the App asks for first
        const requested = allFull(perms)
          ? []
          : await android.requestedPermissions(adb, serial, bundleId)
        await android.grantPermissions(
          adb,
          serial,
          bundleId,
          androidPermissions(perms, requested, bundleId),
        )
      }),
  }
}

/** Mobilewright's driver, which tests fake */
export type Driver = MobilewrightDriver

/** A device as mobilecli lists it */
export interface ListedDevice {
  /** mobilecli's: an emulator's AVD name */
  id: string
  name: string
  platform: DeviceInfo['platform']
  type: 'emulator' | 'simulator' | 'real'
  state: 'online' | 'offline'
  /** As mobilecli says it: Pixel 8, com.apple.CoreSimulator.SimDeviceType.iPhone-16 */
  model?: string
  osVersion?: string
}

/** The name a report has of a device. A real iPhone's is its model, as its own is often its owner's:
 *  none where mobilecli does not say the model (ios-real-device) */
export const reportedName = ({ platform, type, name, model }: ListedDevice): string | undefined =>
  platform === 'ios' && type === 'real' ? model : name

/** What a session connects to: its type spares Mobilewright a listing of the devices to find it */
export type DeviceSpec = Pick<ListedDevice, 'id' | 'platform' | 'type'>

/** The devices mobilecli lists for the platform: `mobilecli devices` */
export function listDevices(
  platform: DeviceInfo['platform'],
  driver: Driver = new MobilecliDriver(),
): Promise<ListedDevice[]> {
  return driver.listDevices({ platform })
}

/** The mobilecli executable that Mobilewright's driver runs */
export function mobilecliBinary(): string {
  return resolveMobilecliBinary()
}

/** The version of a mobilecli, its agent's on an iOS device too, as the package its executable is
 *  in has it, which spares a run of it (mobilewright-upgrade) */
export function mobilecliVersion(binary: string): string {
  const file = join(dirname(binary), 'package.json')
  return (JSON.parse(readFileSync(file, 'utf8')) as { version: string }).version
}

/** The two together, by which the agent on a real iPhone is checked (ios-real-device) */
export function theMobilecli(): iosDevice.Mobilecli {
  const binary = mobilecliBinary()
  return { binary, version: mobilecliVersion(binary) }
}

/** Gives mobilecli a directory of its version's for its daemon, under ~/.mobilecli, where it keeps
 *  its socket and its lock: a Mac has one daemon for each directory, and a mobilecli that finds
 *  another version's there stops it and starts its own, so that two turtles on two versions would
 *  stop each other's with every call (mobilewright-upgrade). In the environment, where every
 *  mobilecli takes it from that this process starts: Mobilewright's device pool and driver, a
 *  session's server, turtle's own calls, and a run's workers. One the user set stays, but for an
 *  empty one, which mobilecli takes for none. Where the socket would be too long a path there,
 *  none is set: mobilecli, which would not start, has ~/.mobilecli as before */
function setDaemonHome(): void {
  if (process.env.MOBILECLI_HOME) return
  let version: string
  try {
    version = mobilecliVersion(resolveMobilecliBinary())
  } catch {
    // No mobilecli here for anything to start, as doctor says
    return
  }
  const home = join(homedir(), '.mobilecli', version)
  // maxSocketPathLen of mobilecli's internal/daemon/paths.go, in bytes
  const most = process.platform === 'darwin' ? 103 : 107
  if (Buffer.byteLength(join(home, 'daemon.sock')) <= most) process.env.MOBILECLI_HOME = home
}

// As the engine loads, before anything starts a mobilecli
setDaemonHome()

/** The iOS devices whose agent this process has checked: it does not come and go */
const agentChecked = new Set<string>()

/** Who hears of what turtle's check of mobilecli's agent throws as Mobilewright's device fixture
 *  connects, outside every step: in a run, the case's evidence, as Playwright hands the error on as
 *  text without its code, a simulator shut down say (ios-ai-triage) */
let agentCheckFailed: ((error: unknown) => void) | undefined

/** Has `listener` hear of what the check of mobilecli's agent throws; undefined for none */
export function onAgentCheckFailure(listener: ((error: unknown) => void) | undefined): void {
  agentCheckFailed = listener
}

/** What Mobilewright's driver keeps of its connection, private in its types, plain fields at run
 *  time: its server's address, the session every call goes through, and the server it started, which
 *  its disconnect() stops */
interface Connected {
  serverUrl: string
  session: {
    deviceId: string
    deviceName: string
    platform: string
    deviceType: string
    rpc: RpcClient
  } | null
  ownedServerProcess?: ServerHandle
}

/** Mobilewright's driver for the mobilecli server on the port of localhost; with none, on its
 *  default, 12000. One that finds no server there starts one, and stops it once done with it. On
 *  iOS, turtle's check of mobilecli's agent stands in for Mobilewright's (ios-driver-errors), once
 *  in a process, and not at all with `agentChecked`: a session's calls, each a process of its own,
 *  after the open that checked it, which spares each of them half a second. `binary` is for tests */
export function mobilecliDriver(
  port?: number,
  {
    agentChecked: checked = false,
    binary: given,
    run,
    say,
  }: {
    agentChecked?: boolean
    binary?: string
    run?: RunSync
    say?: (line: string) => void
  } = {},
): Driver {
  const driver = new MobilecliDriver({
    ...(port !== undefined && { url: `ws://localhost:${port}/ws` }),
    mobilecliPath: given,
  })
  const theirs = driver.connect.bind(driver)
  driver.connect = (config) => {
    const { platform, deviceId: id, deviceType: type } = config
    // Both are always there: a run's from its device pool, a session's from its file
    if (platform !== 'ios' || id === undefined || type === undefined) return theirs(config)
    return connectIos(driver, { ...config, deviceId: id, deviceType: type }, given, () => {
      if (checked || agentChecked.has(id)) return
      try {
        const binary = given ?? mobilecliBinary()
        ensureAgent({ id, type }, { binary, version: mobilecliVersion(binary), run, say })
      } catch (error) {
        agentCheckFailed?.(error)
        throw error
      }
      agentChecked.add(id)
    })
  }
  return driver
}

/** What Mobilewright's driver does as it connects, for a device whose id and type are known, with
 *  `checkAgent` for its check of mobilecli's agent: a function of its module's since 1.1.0, which
 *  nothing outside can stand in for (mobilewright-upgrade). The check comes before the connection
 *  to the server, where Mobilewright has it after: one that fails leaves none open */
async function connectIos(
  driver: MobilecliDriver,
  config: ConnectionConfig & Required<Pick<ConnectionConfig, 'deviceId' | 'deviceType'>>,
  binary: string | undefined,
  checkAgent: () => void,
): Promise<Session> {
  const { platform, deviceId, deviceType, timeout } = config
  const own = driver as unknown as Connected
  const { serverProcess } = await ensureMobilecliReachable(own.serverUrl, {
    autoStart: true,
    binaryPath: binary,
  })
  try {
    checkAgent()
    const rpc = new RpcClient(own.serverUrl, timeout)
    await rpc.connect()
    own.session = { deviceId, deviceName: '', platform, deviceType, rpc }
  } catch (error) {
    await serverProcess?.kill()
    throw error
  }
  // One found running is not this connection's to stop, and what prepare() started is kept
  if (serverProcess !== undefined) own.ownedServerProcess = serverProcess
  return { deviceId, platform }
}

/** A session's connection to its device: one per CLI call */
export interface Connection extends Wrapped {
  app: App
  /** On iOS, what is in front when it is not the App, as iosApp.away() says it:
   *  Android's is read by adb (ios-logs-locale-settings) */
  away?: () => Promise<{ front: string; running: boolean } | null>
  /** Lets the device go: till then, the connection keeps the process alive */
  disconnect(): Promise<void>
}

/** Connects Mobilewright to the device, through mobilecli's server on the port, and hands on the
 *  façade over it and the hook. `driver` is for tests */
export async function connect(
  device: DeviceSpec,
  app: AppTarget,
  {
    adb,
    driver,
    port,
    agentChecked,
    exec,
    run,
    proxy,
  }: {
    adb?: android.Adb
    driver?: Driver
    port?: number
    agentChecked?: boolean
  } & Simulator = {},
): Promise<Connection> {
  const connected = await connectDevice({
    platform: device.platform,
    deviceId: device.id,
    deviceType: device.type,
    driver: driver ?? mobilecliDriver(port, { agentChecked }),
  })
  const its = device.type === 'simulator' ? iosApp : iosDevice
  return {
    ...wrap({ device: connected, adb, ...(exec !== undefined && { exec }) }),
    app: wrapApp(connected, app, adb, { exec, run, proxy }),
    ...(device.platform === 'ios' && {
      away: () =>
        iosApp.away(frontOf(connected), app.bundleId, () =>
          its.appRunning(exec ?? iosApp.exec, device.id, app.bundleId),
        ),
    }),
    disconnect: () => connected.disconnect(),
  }
}

/** How Mobilewright's driver says it cannot reach the device: a plain Error, which only its message
 *  tells apart (rpc-client.js). A call that timed out, as a UI dump that hangs does; a connection to
 *  the mobilecli server that timed out, failed or closed */
const UNREACHABLE = [
  /^RPC call "[^"]*" timed out after \d+ms$/,
  /^Connection to \S+ timed out$/,
  /^Failed to connect to \S+: /,
  /^WebSocket connection closed \(code=/,
  /^WebSocket is not connected$/,
]

/** How Mobilewright's launchApp fails an App that did not come to the foreground in time
 *  (device.js): the device's doing, or the App's, which may have crashed as it started */
export const NOT_IN_FOREGROUND = /^launchApp: timed out waiting for ".*" to be in foreground$/

/** What else of Mobilewright's says the device is out of reach, a plain Error as well, and how
 *  turtle says it: a mobilecli server it started, finding none, that did not come up (server.js);
 *  an App launched that did not come to the foreground in time; no device online that a project
 *  names, or none allocated in time, as the test fixture asks for one (driver.js, fixtures.js,
 *  device-pool.js). And mobilecli's own, through the driver: a dump of the screen with no XML in
 *  it, which uiautomator gives now and then, so far on a device under load, and a read again does
 *  not. That one alone: a dump that fails some other way has not been seen, and may be the App's */
const OTHERWISE: [RegExp, string][] = [
  [/^mobilecli server did not become ready within \d+s\./, 'the mobilecli server did not start'],
  [NOT_IN_FOREGROUND, 'the App did not come to the foreground'],
  [/^no device matches criteria /, 'no device that the project names is online'],
  [/^device allocation timed out after \d+ms/, 'no device was allocated in time'],
  // mobilecli, for a call to an iOS simulator shut down since the case took it (ios-ai-triage)
  [/^failed to start agent on device \S+: simulator is offline\b/, 'the simulator is not booted'],
  [
    /^failed to dump UI from device \S+: failed to get view tree dump: no XML content found in uiautomator dump$/,
    "the device's dump of the screen came back empty",
  ],
]

/** How mobilecli says it cannot write its state directory, ~/.mobilecli: the lock it takes before
 *  it talks to its daemon, or the directory itself on its first run. A sandbox that lets a process
 *  write only its working directory, as Codex's does, keeps it out */
const NO_STATE_DIR =
  /(?:claim spawn lock|create daemon dir): mkdir .+: (?:operation not permitted|permission denied)/

/** How mobilecli's agent says the device refused the input event it injected, a tap's or a swipe's
 *  MotionEvent (agent error -32603): seen now and then on a Samsung's Android 17, never on a Pixel
 *  (device-refused-event) */
const REFUSED_EVENT = /: agent error -?\d+: device refused \w*Event\b/

/** How mobilecli says the App is not on the device, as it stops or starts it: on an iOS simulator,
 *  `failed to terminate app on device <udid>: <bundle> not installed` */
const NOT_INSTALLED = /^failed to \w+ app on device (\S+): (\S+) not installed$/

/** What Mobilewright's device pool says over HTTP, as a run's worker gets it: `HTTP 503:
 *  {"error":"no device matches criteria …"}`, the error inside it said as the pool said it */
function unwrapped(message: string): string {
  const [, body] = /^HTTP \d+: (\{.*\})$/s.exec(message) ?? []
  if (body === undefined) return message
  try {
    const { error } = JSON.parse(body) as { error?: unknown }
    return typeof error === 'string' ? error : message
  } catch {
    return message
  }
}

/** A failure of Mobilewright's driver, or of the mobilecli it runs, that means there is no device to
 *  talk to, as DEVICE_NOT_READY with what it said; `hint` is what to do about a device that stopped
 *  answering. Anything else, a bug of turtle's say, is not one: undefined */
export function deviceNotReady(error: unknown, hint: string): TurtleError | undefined {
  if (!(error instanceof Error) || error instanceof TurtleError) return undefined
  const data = { error: error.message }
  const said = unwrapped(error.message)
  const [, device, app] = NOT_INSTALLED.exec(said) ?? []
  if (device !== undefined && app !== undefined) {
    return new TurtleError(
      'DEVICE_NOT_READY',
      `the App ${app} is not installed on device ${device}`,
      {
        hint: [
          "Install the App's build on it: on an iOS simulator, xcrun simctl install " +
            `${device} <the .app>. Or the project names another App: check its bundleId`,
          hint,
        ]
          .filter(Boolean)
          .join('. '),
        data,
      },
    )
  }
  if (NO_STATE_DIR.test(error.message)) {
    return new TurtleError('DEVICE_NOT_READY', 'mobilecli cannot write its state directory', {
      hint:
        'turtle drives the device through mobilecli, which keeps its lock and its daemon in ' +
        '~/.mobilecli: let it write there. Codex lets it with a permission profile: turtle init ' +
        '--codex writes one',
      data,
    })
  }
  if (REFUSED_EVENT.test(error.message)) {
    return new TurtleError('DEVICE_NOT_READY', 'the device refused the touch mobilecli injected', {
      hint:
        "the device's doing, not the App's or the case's: it refused the event mobilecli's agent " +
        'injected, as some devices do now and then. Do the action again; where it keeps refusing, ' +
        'report it with the device, and do not work around it in the case',
      data,
    })
  }
  const [, message] = OTHERWISE.find(([pattern]) => pattern.test(said)) ?? []
  if (message !== undefined) return new TurtleError('DEVICE_NOT_READY', message, { hint, data })
  if (!UNREACHABLE.some((pattern) => pattern.test(error.message))) return undefined
  return new TurtleError('DEVICE_NOT_READY', 'the device did not answer through mobilecli', {
    hint,
    data,
  })
}

/** How mobilecli says its agent on the device took the call and gave no answer in time (its
 *  android_rpc.go): with the device online, the App frozen on its main thread, which an action or
 *  a dump waits on, or a device too slow for it */
export const AGENT_TIMED_OUT = /\bagent timed out on port \d+ after \S+/

/** How mobilecli says the agent on an iOS device, the XCUITest runner, took the call and gave no
 *  answer in time: what its agent_timed_out is on Android */
const AGENT_DEADLINE = /\bRPC call \S+ failed: Post "[^"]*\/rpc": context deadline exceeded$/

/** How Mobilewright's RPC client gives up on the mobilecli server, its 30 s out */
const CLIENT_GAVE_UP = /^RPC call "[^"]*" timed out after \d+ms$/

/** How long the agent has to answer a call that waits on nothing, once the client gave up, in ms:
 *  it answers in 0.06 s with the App frozen and no other call of its own under way */
const AGENT_FREE_MS = 3000

/** Whether the agent on an iOS device is busy, as one waiting on the App is: it answers one call
 *  at a time, and asked for the screen's orientation, which waits on nothing, it does not answer
 *  in time. Asked by mobilecli's CLI, which goes to the agent past the server */
export type AgentBusy = (id: string) => Promise<boolean>

export const agentBusy: AgentBusy = (id) =>
  new Promise((done) => {
    execFile(
      resolveMobilecliBinary(),
      ['device', 'orientation', 'get', '--device', id],
      // mobilecli lets a SIGTERM wait for its own 10 s
      { timeout: AGENT_FREE_MS, killSignal: 'SIGKILL' },
      (error) => done(error !== null && (error as { killed?: boolean }).killed === true),
    )
  })

/** What to do about an App that held a call up */
const HELD_UP_HINT =
  "The App's main thread was busy past the call's time, frozen or doing long work there, which " +
  "XCUITest waits on for every read and every touch: the App's, not the case's. CI retries a run " +
  'that fails so'

/**
 * On iOS, a call of the driver that the device's agent took and did not answer in time is
 * APP_NOT_RESPONDING with what mobilecli said (ios-engine-tree), as Android's agent timing out is:
 * XCUITest waits for the App's main thread to read its tree or to touch it, and a frozen App holds
 * the agent up, which answers nothing else meanwhile (an App frozen on purpose on an iPhone 16
 * simulator). mobilecli says so of a tap or a swipe after 10 s; a read of the tree Mobilewright's
 * client gives up on first, after 30 s, which may be the mobilecli server's doing as well: the
 * agent busy past AGENT_FREE_MS tells, and an agent free leaves the error as it was, which is
 * DEVICE_NOT_READY. Every call of Mobilewright's driver goes through its call(), the RPC: the one
 * place to tell
 */
function heldUpByTheApp(driver: MobilewrightDriver, id: string, busy: AgentBusy): void {
  const rpc = driver as unknown as {
    call?: (method: string, params?: object) => Promise<unknown>
  }
  const call = rpc.call?.bind(driver)
  if (call === undefined) return
  rpc.call = async (method, params) => {
    try {
      return await call(method, params)
    } catch (error) {
      if (!(error instanceof Error) || error instanceof TurtleError) throw error
      const held =
        AGENT_DEADLINE.test(error.message) ||
        (CLIENT_GAVE_UP.test(error.message) && (await busy(id).catch(() => false)))
      if (!held) throw error
      throw new TurtleError(
        'APP_NOT_RESPONDING',
        `the device's agent did not answer ${method} in time, waiting on the App: the App is not responding, or the device is too slow for it`,
        { hint: HELD_UP_HINT, data: { method, error: error.message } },
      )
    }
  }
}

/** How long a screen that reads as empty is read again before it is taken for one, and how often */
const EMPTY_MS = 1_000
const EMPTY_POLL = 50

/** A screen with nothing on it reads as an empty tree. mobilecli leaves `elements` out of its answer
 *  there, and Mobilewright's driver, which maps them, failed the step with a TypeError: Pond's
 *  dialog of an order that failed, on the emulator, read as its window was up with nothing in it
 *  yet. So the screen is read again first, as a matcher that waits for an element to go would pass
 *  on such a moment */
function emptyScreen(driver: MobilewrightDriver): void {
  const rpc = driver as unknown as {
    call?: (method: string, params?: { format?: string }) => Promise<unknown>
  }
  const call = rpc.call?.bind(driver)
  if (call === undefined) return
  rpc.call = async (method, params) => {
    if (method !== 'device.dump.ui' || params?.format !== undefined) return call(method, params)
    for (const until = performance.now() + EMPTY_MS; ; await sleep(EMPTY_POLL)) {
      const answer = (await call(method, params)) as { elements?: unknown[] }
      if (answer.elements !== undefined) return answer
      if (performance.now() >= until) return { ...answer, elements: [] }
    }
  }
}

/** How mobilecli says it did not reach the iPhone, or that its agent there did not come up: no more
 *  than that, after 20 s */
const AGENT_DOWN =
  /DeviceKit agent (?:to be ready|failed to start)|failed to (?:start|launch) agent\b|^error (?:finding device|starting agent): /

/** On a real iPhone, a call whose agent did not come up or gave no answer fails with what is in the
 *  way, where turtle finds it: the iPhone locked or its cable out, the agent's profile run out, its
 *  developer not trusted (ios-real-device). An agent that runs and did not get ready, nothing else
 *  in the way, is ended and the call made once more, once a step, as one started anew got ready at
 *  once where the other never did; one not ready again is DEVICE_NOT_READY in mobilecli's words.
 *  Else an agent that did not come up is DEVICE_NOT_READY with the switch no command reads, and any
 *  other failure as it was */
function sayTrouble(
  driver: MobilewrightDriver,
  id: string,
  hook: Hook,
  {
    trouble,
    restart,
  }: { trouble: () => Promise<TurtleError | undefined>; restart: () => Promise<void> },
): void {
  const rpc = driver as unknown as {
    call?: (method: string, params?: object) => Promise<unknown>
  }
  const call = rpc.call?.bind(driver)
  if (call === undefined) return
  const wrapped = async (method: string, params?: object): Promise<unknown> => {
    try {
      return await call(method, params)
    } catch (error) {
      if (!(error instanceof Error)) throw error
      const down =
        error instanceof TurtleError
          ? error.code === 'APP_NOT_RESPONDING'
          : [AGENT_DOWN, ...UNREACHABLE].some((pattern) => pattern.test(error.message))
      if (!down) throw error
      const found = await trouble().catch(() => undefined)
      const stuck =
        !(error instanceof TurtleError) &&
        AGENT_NOT_READY.test(error.message) &&
        (found === undefined || AGENT_NOT_READY.test(found.message))
      if (stuck && !hook.agentRestartedInStep) {
        hook.agentRestartedInStep = true
        const ended = await restart().then(
          () => true,
          () => false,
        )
        if (ended) {
          hook.agentRestarts.push(Date.now())
          // In a run, which logs each step: Playwright shows what a test writes to stderr with it. A
          // session's command says so in its output
          if (hook.log !== undefined) console.warn(`turtle: ${AGENT_RESTARTED}`)
          return wrapped(method, params)
        }
      }
      if (stuck) throw agentNotReady(id, error.message)
      if (found !== undefined || !AGENT_DOWN.test(error.message)) throw found ?? error
      throw new TurtleError(
        'DEVICE_NOT_READY',
        `mobilecli's agent did not come up on device ${id}`,
        {
          hint:
            'On the iPhone, Settings > Developer > Enable UI Automation has to be on. Pull its cable ' +
            'and put it back, then try again',
          data: { error: error.message },
        },
      )
    }
  }
  rpc.call = wrapped
}

/** mobilecli's agent timing out, as APP_NOT_RESPONDING with what it said; `hint` is what to do
 *  about the App. Anything else is not one: undefined. Whether the device is online is the
 *  caller's to ask first, which DEVICE_NOT_READY is then */
export function appNotResponding(error: unknown, hint: string): TurtleError | undefined {
  if (!(error instanceof Error) || error instanceof TurtleError) return undefined
  if (!AGENT_TIMED_OUT.test(error.message)) return undefined
  return new TurtleError(
    'APP_NOT_RESPONDING',
    "the device's agent did not answer in time: the App is not responding, or the device is too slow for it",
    { hint, data: { error: error.message } },
  )
}
