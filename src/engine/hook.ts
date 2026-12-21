// The one cut into Mobilewright (A§4.1). Every read of the view tree, an action's, a locator poll's
// or expect()'s, ends in the driver's getViewHierarchy, where Mobilewright's own dialog support cuts
// in too: the hook takes that method's place on the driver. Each read keeps the tree, is counted,
// and checks the interrupts in that same tree, so the check costs no read of its own.
import { performance } from 'node:perf_hooks'
import { TurtleError } from '../errors.ts'
import type { Interrupt, Locator, Screen, ViewNode } from './types.ts'

/** One interrupt handled more often in one step is a loop: its handle() does not get rid of it */
const MAX_PER_STEP = 5

/** An action on the façade, as the step under way logs it for action.log */
export interface Done {
  /** When it started, as performance.now() */
  at: number
  /** As a case writes it: screen.getByTestId('button_a').tap() */
  code: string
  ms: number
  /** Why it failed: none when it did not */
  error?: unknown
}

/** An interrupt handled, as the step under way logs it */
export interface Handled {
  /** As performance.now() */
  at: number
  interrupt: string
}

/** A node the device does not show: its class, its resource id, '' for none, and its bounds */
export interface Unseen {
  type: string
  identifier: string
  bounds: ViewNode['bounds']
}

/** The tree with the nodes that are among `unseen`, by class, id and bounds, hidden: a copy */
function hide(tree: ViewNode[], unseen: Unseen[]): ViewNode[] {
  if (unseen.length === 0) return tree
  const same = (a: ViewNode['bounds'], b: ViewNode['bounds']) =>
    a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
  const copy = (nodes: ViewNode[]): ViewNode[] =>
    nodes.map((node) => {
      const id = node.identifier ?? ''
      const gone = unseen.some(
        (one) => one.type === node.type && one.identifier === id && same(one.bounds, node.bounds),
      )
      return { ...node, ...(gone && { isVisible: false }), children: copy(node.children) }
    })
  return copy(tree)
}

export class Hook {
  /** The last tree read from the device since resetStep(), which a failure reports without reading
   *  again: a step that read nothing has none, rather than the step before's */
  lastTree: ViewNode[] | null = null
  /** The first tree read from the device since resetStep(): the screen the step started on, which
   *  its failure reports, kept rather than read again */
  firstTree: ViewNode[] | null = null
  /** Reads that went to the device, and their time in all, in ms */
  dumps = 0
  dumpMs = 0
  /** When turtle ended mobilecli's agent on a real iPhone, which did not get ready, and started it
   *  again, as Date.now(): the App's log has a line for each (ios-real-device) */
  readonly agentRestarts: number[] = []
  /** Whether it did in the step under way, which it does once at most */
  agentRestartedInStep = false
  /** The interrupts handled, by name and in order, for action.log and observe */
  readonly handled: string[] = []
  /** Where the step under way logs the actions and the interrupts in it: nowhere in a session */
  log: ((entry: Done | Handled) => void) | undefined = undefined
  /** What the actions under way do with each tree a read hands on, a reused one too: each aims anew
   *  at its element. Not with a tree an interrupt's handler reads, which shows the dialog. A set,
   *  since two actions overlap where a case leaves out an await: each takes its own back once it
   *  ends, and the other's stays while that one waits */
  readonly aims = new Set<(tree: ViewNode[]) => void>()
  /** The action under way that taps its element, as the driver's tap and long press check it: the
   *  element in a tree, the action as a case writes it, and whether it types, a fill's or a
   *  clear's. The last one to start, an interrupt's handler's inside a case's action, and the
   *  case's again once the handler's ends */
  tapping:
    { node: (tree: ViewNode[]) => ViewNode | undefined; code: string; types: boolean } | undefined =
    undefined
  /** Above 0 while a visibility matcher reads: each read then marks hidden what `hidden` says the
   *  device does not show, which mobilecli's tree leaves out on Android (review of Pond's pages) */
  visibility = 0
  /** What reads the nodes the device does not show, as class, id and bounds: none where the
   *  driver cannot say */
  hidden: (() => Promise<Unseen[]>) | undefined = undefined
  /** The unit of a size the density turns pixels into: dp on Android, pt on iOS, whose sizes are in
   *  points already */
  unit: 'dp' | 'pt' = 'dp'
  /** What every read hands its tree through before anything sees it: on iOS, the nodes off the
   *  screen marked hidden, which its tree does not say (ios-engine-tree). None on Android */
  marks: ((tree: ViewNode[]) => Promise<ViewNode[]>) | undefined = undefined
  /** Why every read fails from now on, one under way as well, and no step starts: the case's
   *  timeout, or the run as it was stopped, cut the step short, and its body, which Playwright
   *  leaves running, would go on polling the device, or go on to the next step, while the fixtures
   *  are torn down */
  stopped: Error | undefined = undefined
  /** What device.settings() sets them with: the case's, which puts them back. None outside one
   *  (settings-mid-case) */
  settings: ((settings: Record<string, string>) => Promise<void>) | undefined = undefined
  /** On iOS, what the App's next launch takes besides the target's environment, the
   *  time zone set last */
  launchEnvironment: Record<string, string> = {}
  /** On a real iPhone, the hours the App's next launch takes, 24h or 12h: the timeFormat set last */
  timeFormat: string | undefined = undefined
  #interrupts: readonly Interrupt[] = []
  readonly #off = new Set<string>()
  readonly #perStep = new Map<string, number>()
  #handling = false
  #reuse: ViewNode[] | null = null
  readonly #original: () => Promise<ViewNode[]>
  /** What reads the screen's size, and what it read: once a connection, the screen keeps it */
  readonly #size: (() => Promise<{ width: number; height: number }>) | undefined
  #sized: Promise<{ width: number; height: number }> | undefined
  readonly #screen: () => Screen
  readonly #match: (locator: Locator, tree: ViewNode[]) => ViewNode[]
  /** What reads the device's density, and what it read (iter-3) */
  readonly #readDensity: () => Promise<number>
  #density: number | undefined

  /** `screen` is the façade the interrupts are written against, and `match` how one of its
   *  locators matches a tree, which only the façade knows */
  constructor(
    driver: {
      getViewHierarchy(): Promise<ViewNode[]>
      getScreenSize?(): Promise<{ width: number; height: number }>
    },
    screen: () => Screen,
    match: (locator: Locator, tree: ViewNode[]) => ViewNode[],
    density: () => Promise<number>,
  ) {
    this.#readDensity = density
    this.#size = driver.getScreenSize?.bind(driver)
    this.#original = driver.getViewHierarchy.bind(driver)
    this.#screen = screen
    this.#match = match
    driver.getViewHierarchy = () => this.#read()
  }

  /** What a locator matches in a tree, one read already, as the façade counts (iter-3) */
  matchIn(locator: Locator, tree: ViewNode[]): ViewNode[] {
    return this.#match(locator, tree)
  }

  /** The screen's size in pixels, read once (iter-3): 0 by 0 where the driver cannot say, and
   *  where the read fails, which the next call reads again (review 2) */
  screenSize(): Promise<{ width: number; height: number }> {
    this.#sized ??= (this.#size?.() ?? Promise.resolve({ width: 0, height: 0 })).catch(() => {
      this.#sized = undefined
      return { width: 0, height: 0 }
    })
    return this.#sized
  }

  /** The screen's size as known already, which screenSize() then gives without reading it: a
   *  session's, as it opened (ios-engine-tree) */
  knowSize(size: { width: number; height: number }): void {
    this.#sized = Promise.resolve(size)
  }

  /** The device's density, pixels a dp, read once a connection, which a size in dp needs (iter-3) */
  async density(): Promise<number> {
    this.#density ??= await this.#readDensity()
    return this.#density
  }

  /** The App's registry, checked in its order */
  install(interrupts: readonly Interrupt[]): void {
    this.#interrupts = interrupts
  }

  /** For a case about one of the dialogs, which the hook would otherwise get rid of */
  except(...names: string[]): void {
    for (const name of names) this.#off.add(name)
  }

  resetStep(): void {
    this.#perStep.clear()
    this.firstTree = null
    this.lastTree = null
    this.agentRestartedInStep = false
  }

  /** Fails every read from now on with `error`: what was read stays */
  stop(error: Error): void {
    this.stopped = error
  }

  /** Does `work`, and logs it as `code` to the step under way, done or failed */
  async logged<T>(code: string, work: () => Promise<T>): Promise<T> {
    const at = performance.now()
    try {
      const result = await work()
      this.log?.({ at, code, ms: performance.now() - at })
      return result
    } catch (error) {
      this.log?.({ at, code, ms: performance.now() - at, error })
      throw error
    }
  }

  /** The next read returns this tree instead of reading the device: an action starts from the
   *  tree its strict check has just read */
  reuseNext(tree: ViewNode[]): void {
    this.#reuse = tree
  }

  async #read(): Promise<ViewNode[]> {
    if (this.stopped !== undefined) throw this.stopped
    const tree = await this.#screenNow()
    // Stopped while the device was answering: the answer would let the step go on
    if (this.stopped !== undefined) throw this.stopped
    if (!this.#handling) for (const aim of this.aims) aim(tree)
    return tree
  }

  /** The tree reused, or read from the device, with any interrupt on it handled */
  async #screenNow(): Promise<ViewNode[]> {
    const reused = this.#reuse
    if (reused !== null) {
      this.#reuse = null
      return reused
    }
    const tree = await this.#dump()
    // A handler's own reads see its dialog, which checking them would hand it again
    if (this.#handling) return tree
    const screen = this.#screen()
    for (const interrupt of this.#interrupts) {
      if (this.#off.has(interrupt.name)) continue
      const locator = interrupt.when(screen)
      if (!this.#match(locator, tree).some((node) => node.isVisible)) continue
      await this.#handle(interrupt, locator, screen)
      // What the caller is after is the screen behind the dialog
      return this.#dump()
    }
    return tree
  }

  async #handle(interrupt: Interrupt, locator: Locator, screen: Screen): Promise<void> {
    const count = (this.#perStep.get(interrupt.name) ?? 0) + 1
    if (count > MAX_PER_STEP) {
      throw new TurtleError(
        'INTERRUPT_LOOP',
        `interrupt ${interrupt.name} was handled ${MAX_PER_STEP} times in this step and is still on screen`,
        {
          hint: `Its handle() does not get rid of it. If the case is about this dialog, turn it off with interrupts.except('${interrupt.name}')`,
          data: { interrupt: interrupt.name, handled: MAX_PER_STEP },
        },
      )
    }
    this.#perStep.set(interrupt.name, count)
    // Before the handler runs, so that one which fails is on record too
    this.handled.push(interrupt.name)
    this.log?.({ at: performance.now(), interrupt: interrupt.name })
    this.#handling = true
    try {
      await interrupt.handle(locator, screen)
    } finally {
      this.#handling = false
    }
  }

  async #dump(): Promise<ViewNode[]> {
    const started = performance.now()
    let tree = await this.#original()
    if (this.marks !== undefined) tree = await this.marks(tree)
    if (this.visibility > 0 && this.hidden !== undefined) {
      tree = hide(tree, await this.hidden().catch(() => []))
    }
    this.dumps += 1
    this.dumpMs += performance.now() - started
    this.lastTree = tree
    this.firstTree ??= tree
    return tree
  }
}
