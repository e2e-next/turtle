// engine-mobilewright (A§4.1): the façade over Mobilewright's Device, Screen and Locator. A locator
// keeps the code that built it, which describe() returns. Single-element calls are strict: more
// than one visible match fails at once, where Mobilewright would use the first.
import {
  queryAll,
  type Device as MwDevice,
  type Locator as MwLocator,
  type LocatorStrategy,
  type Screen as MwScreen,
} from '@mobilewright/core'
import { terminateAppIfRunning } from 'mobilewright'
import { TurtleError } from '../errors.ts'
import * as android from './android.ts'
import { Hook } from './hook.ts'
import type {
  ActionOptions,
  App,
  Bounds,
  Device,
  DeviceInfo,
  Direction,
  Locator,
  Role,
  Screen,
  ScrollOptions,
  SwipeOptions,
  ViewNode,
} from './types.ts'

/** What a Mobilewright locator keeps protected yet works from: the driver behind the screen, whose
 *  reads reach the hook, and the strategy queryAll matches. Plain fields, so readable at run time,
 *  which spares turtle a patch to upstream (spec, revision 4) */
interface Internals {
  driver: { getViewHierarchy(): Promise<ViewNode[]> }
  strategy: LocatorStrategy
}

const internals = (locator: MwLocator) => locator as unknown as Internals

/** A value as code, in the quotes Prettier leaves in this repo. '' for nothing, which drops it */
export function literal(value: unknown): string {
  if (value === undefined) return ''
  if (typeof value === 'string') {
    const escaped = JSON.stringify(value).slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'")
    return `'${escaped}'`
  }
  if (value instanceof RegExp || typeof value !== 'object' || value === null) return String(value)
  if (value instanceof TurtleLocator) return value.describe()
  const fields = Object.entries(value).flatMap(([key, field]) =>
    field === undefined ? [] : [`${key}: ${literal(field)}`],
  )
  return fields.length === 0 ? '' : `{ ${fields.join(', ')} }`
}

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

  /** A locator on this one, with its call added to the code */
  protected locator(raw: MwLocator, method: string, ...args: unknown[]): Locator {
    const call = `${method}(${args
      .map(literal)
      .filter((arg) => arg !== '')
      .join(', ')})`
    return new TurtleLocator(raw, this.code === '' ? call : `${this.code}.${call}`, this.hook)
  }
}

class TurtleLocator extends Finder<MwLocator> implements Locator {
  /** The Mobilewright locator under a façade one, which or() and filter({ has }) hand on */
  static raw(locator: Locator): MwLocator {
    return (locator as TurtleLocator).source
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

  tap(opts?: ActionOptions): Promise<void> {
    return this.#act((raw) => raw.tap(opts))
  }

  longPress(opts?: ActionOptions): Promise<void> {
    return this.#act((raw) => raw.longPress(opts))
  }

  fill(text: string, opts?: ActionOptions): Promise<void> {
    return this.#act((raw) => raw.fill(text, opts))
  }

  clear(opts?: ActionOptions): Promise<void> {
    return this.#act((raw) => raw.clear(opts))
  }

  swipe(direction: Direction, opts?: ActionOptions): Promise<void> {
    return this.#act((raw) => raw.swipe({ direction, ...opts }))
  }

  scrollIntoView(opts?: ScrollOptions): Promise<void> {
    return this.#act((raw) => raw.scrollIntoViewIfNeeded(opts))
  }

  screenshot(): Promise<Buffer> {
    return this.#act((raw) => raw.screenshot())
  }

  async nodes(): Promise<ViewNode[]> {
    return (await this.#read()).matches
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
    return node ? (node.text ?? node.label ?? node.value ?? '') : null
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

  /** One read of the tree, through Mobilewright's driver and so through the hook, and what in it
   *  this locator matches */
  async #read(): Promise<{ tree: ViewNode[]; matches: ViewNode[] }> {
    const { driver, strategy } = internals(this.source)
    const tree = await driver.getViewHierarchy()
    return { tree, matches: queryAll(tree, strategy) }
  }

  /** The strict check reads the tree once, and Mobilewright's action starts from that same tree, so
   *  an action reads the device no more often than Mobilewright's alone. With nothing matching yet,
   *  the action waits as Mobilewright's does */
  async #act<T>(action: (raw: MwLocator) => Promise<T>): Promise<T> {
    const { tree, matches } = await this.#read()
    const visible = this.#visibleOne(matches)
    this.hook.reuseNext(tree)
    // Mobilewright acts on the first match, and would wait out its timeout on an invisible one
    // ahead of the visible one: the next page a ViewPager keeps laid out off screen, say
    const index = visible === undefined ? 0 : matches.indexOf(visible)
    return action(index > 0 ? this.source.nth(index) : this.source)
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
    return this.source.swipe(direction, opts)
  }

  pressButton(name: 'BACK' | 'HOME' | 'ENTER' | 'VOLUME_UP' | 'VOLUME_DOWN'): Promise<void> {
    return this.source.pressButton(name)
  }
}

export interface Wrapped {
  screen: Screen
  device: Device
  /** Interrupts, the last tree and the read counts: for fixtures and sessions, never for cases */
  hook: Hook
}

/** By driver, the one the hook cuts into: the device the fixtures hand on is a stand-in for
 *  Mobilewright's (test.ts), on the same driver */
const wrapped = new WeakMap<object, Wrapped>()

/** The façade over a device Mobilewright connected. Once per driver: a second hook would wrap the
 *  first, and count the trees the first one reuses as reads */
export function wrap({ device }: { device: MwDevice }): Wrapped {
  const known = wrapped.get(device.driver)
  if (known !== undefined) return known
  const hook: Hook = new Hook(
    device.driver,
    () => screen,
    (locator, tree) => queryAll(tree, internals(TurtleLocator.raw(locator)).strategy),
  )
  const screen = new TurtleScreen(device.screen, '', hook)
  const facade = {
    screen,
    device: { info: () => info(device) },
    hook,
  }
  wrapped.set(device.driver, facade)
  return facade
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
  snapshots: string
}

/** The façade over the App on a device Mobilewright connected. Its data and its permissions, which
 *  mobilecli does not reach, go through adb */
export function wrapApp(
  device: MwDevice,
  { bundleId, launchActivity, snapshots }: AppTarget,
  adb: android.Adb = android.adb,
): App {
  const terminate = () => terminateAppIfRunning(device, bundleId)
  /** The serial adb knows the device by, which mobilecli's id is not for an emulator */
  const serialFor = (call: string): Promise<string> => {
    if (info(device).platform !== 'android') {
      throw new TurtleError('USAGE', `${call} works on Android only: turtle does it with adb`)
    }
    return android.serialOf(adb, device.id)
  }
  const files = (name: string) => android.snapshotFiles(snapshots, name)
  return {
    async launch({ snapshot } = {}) {
      if (snapshot !== undefined) {
        const serial = await serialFor('app.launch({ snapshot })')
        const warning = await android.restoreSnapshot(adb, serial, bundleId, files(snapshot))
        // Playwright shows what a test writes to stderr with the test
        if (warning !== undefined) console.warn(warning)
      }
      await terminate()
      await device.launchApp(bundleId, { activity: launchActivity })
    },
    terminate,
    deeplink: (url) => device.openUrl(url),
    async snapshot(name, { force } = {}) {
      const serial = await serialFor('app.snapshot()')
      await android.saveSnapshot(adb, serial, bundleId, files(name), { force })
    },
    async grantPermissions(perms) {
      const serial = await serialFor('app.grantPermissions()')
      await android.grantPermissions(adb, serial, bundleId, perms)
    },
  }
}
