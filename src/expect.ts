// tier 0 (A§4.4, §6.3): expect() on a façade locator reads the screen with nodes() until what it
// expects holds or its time is up, so that a case never polls; interrupts are the hook's, in the
// same reads. Any other value goes to Playwright's expect. A failure says what was expected, what
// the last read showed, and of which locator: in its message for people, and in a Tier0Failure for
// the evidence and triage.
import { performance } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  escapeInvisible,
  expectTimeout,
  failSoftly,
  isTextField,
  literal,
  type Locator,
  expect as playwrightExpect,
  type ViewNode,
} from './engine/index.ts'
import { TurtleError } from './errors.ts'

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
  /** What it compares with: the text, the value or the count, or the state it names */
  expected: string | number
  /** What the last read showed: null when nothing matched or the attribute is not there; for
   *  ambiguous, how many visible elements matched */
  actual: string | number | null
  /** The locator as code: getByTestId('heading_text') */
  locator: string
  /** Since the matcher started, in ms */
  elapsed: number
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
}

/** What expect takes from the test runner: Playwright's, which the tests of expect fake */
export interface Runner {
  /** The timeout of a matcher given none, in ms */
  timeout(): number
  /** Fails the running test with the error, and lets it go on */
  failSoftly(error: Error): void
}

/** expect() and expect.soft(): turtle's matchers for a façade locator, and Playwright's for any
 *  other value, one read off the screen say */
export interface Matchers {
  (target: Locator): LocatorAssertions
  <T>(value: T): ReturnType<typeof playwrightExpect<T>>
}

export interface Expect extends Matchers {
  /** The same matchers, but a failure fails the test and lets it go on */
  soft: Matchers
  /** An AI judge's verdict on the screen (A§5.3), which takes a judge: this version has none */
  ai(question?: string, opts?: { scope?: Locator; screenshot?: boolean }): Promise<void>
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
  /** `node` is the element a one-element matcher reads: the visible match, or with none visible
   *  the first match, as the façade's queries read it */
  read(nodes: ViewNode[], node: ViewNode | undefined): Reading
}

const AMBIGUOUS_HINT =
  'Make it match one: chain it from a parent, filter() it, or pick one with nth()'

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

  /** Reads until the spec holds, or fails once the time is up; reads at most every INTERVAL ms,
   *  and once more at the deadline */
  async #expect(opts: MatcherOptions | undefined, spec: Spec): Promise<void> {
    const timeout = opts?.timeout ?? this.#runner.timeout()
    const started = performance.now()
    for (;;) {
      const readAt = performance.now()
      const nodes = await this.#locator.nodes()
      const elapsed = performance.now() - started
      const visible = nodes.filter((node) => node.isVisible)
      if (spec.one && visible.length > 1) {
        const what = `${visible.length} visible elements match`
        return this.#fail(spec, 'ambiguous', visible.length, elapsed, what)
      }
      const { pass, actual } = spec.read(nodes, visible[0] ?? nodes[0])
      if (pass !== undefined && pass !== this.#negated) return
      if (elapsed >= timeout) {
        const found = nodes.length > 0
        const got = spec.state ? String(actual) : escapeInvisible(JSON.stringify(actual))
        const what = `${found ? `got ${got}` : 'nothing matched'} after ${timeout} ms`
        return this.#fail(spec, found ? 'mismatch' : 'not-found', actual, elapsed, what)
      }
      const wait = Math.min(INTERVAL - (performance.now() - readAt), timeout - elapsed)
      if (wait > 0) await sleep(wait)
    }
  }

  /** Throws the failure, or for expect.soft hands it to the runner */
  #fail(spec: Spec, kind: Tier0Failure['kind'], actual: Actual, elapsed: number, what: string) {
    const locator = this.#locator.describe()
    const matcher = `${this.#negated ? 'not.' : ''}${spec.name}`
    const message = `expect(screen.${locator}).${matcher}(${spec.args.map(literal).join(', ')}): ${what}`
    const data: Tier0Failure = {
      kind,
      matcher,
      expected: spec.expected,
      actual,
      locator,
      elapsed: Math.round(elapsed),
    }
    const error =
      kind === 'ambiguous'
        ? new TurtleError('AMBIGUOUS_LOCATOR', message, { hint: AMBIGUOUS_HINT, data })
        : new TurtleError('ASSERTION_FAILED', message, { data })
    if (!this.#soft) throw error
    this.#runner.failSoftly(error)
  }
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
      return soft ? playwrightExpect.soft(target) : playwrightExpect(target)
    }) as Matchers
  return Object.assign(matchers(false), {
    soft: matchers(true),
    ai: (): never => {
      throw new TurtleError('JUDGE_UNAVAILABLE', 'expect.ai() takes a judge: there is none yet', {
        hint: 'Assert what the step expects with a tier 0 matcher: toBeVisible(), toHaveText() …',
      })
    },
  })
}

/** What a case imports */
export const expect: Expect = createExpect({ timeout: expectTimeout, failSoftly })
