// The evidence of a run (A§6.9): under TURTLE_RUN_DIR, a directory for each case in each project,
// <id>/<project>/, with step-<n>/ for each step that ran and case.json once the case is over. Every
// step leaves its action.log, what it did as the case wrote it, with what each matcher read. A step
// that fails leaves as well the screen as it started and as it was read last, the network and the
// App's log since it started, a screenshot, and for a failed matcher the Scene a judge would be
// given; so does a step the case's timeout cut short. With --evidence all, the default, every step
// leaves the screens, the network, the log and a screenshot, and the case its path.md, the execution
// path a coding agent reviews (local-ai-core, design 6). Nothing here reads the tree: the trees are
// the ones the hook kept, and the rest is asked for once a step has ended.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import type { ParsedCase } from './case/load.ts'
import type { CaseResult, Exchange, Scene } from './contracts.ts'
import type { Handled, Hook } from './engine/hook.ts'
import { escapeInvisible } from './engine/mobilewright.ts'
import { lineOf, suggest, toText } from './engine/tree.ts'
import type { ViewNode } from './engine/types.ts'
import { type ErrorCode, TurtleError } from './errors.ts'
import type { Assertion, Checked, Tier0Failure } from './expect.ts'
import { REDACTED, type Redaction, redaction } from './redact.ts'
import { type PathInfo, pathMd } from './report/path.ts'

/** What expect.ai logs of its verdict */
export interface AiNote {
  question: string
  verdict: 'holds' | 'fails' | 'inconclusive'
  confidence: number
  /** The judge's, or why turtle made its answer inconclusive */
  reason: string
  evidence: string[]
  /** Its task directory, from the case's: step-2/ai-1 */
  dir: string
}

/** What agent.act logs of how it was done */
export interface ActNote {
  goal: string
  /** hit: replayed from the cache; live: done by the executor; stale: the cache's actions no
   *  longer fit the screen, and the executor did it */
  cache: 'hit' | 'live' | 'stale'
  /** What was done, as code */
  actions: string[]
  /** A live act's: done, or why it was not: blocked, budget, loop, timeout */
  status?: string
  summary?: string
  /** Its task directory, from the case's: step-4/act-1 */
  dir?: string
}

/** A line of action.log: an action or a matcher, expect.ai with its verdict, agent.act with what
 *  it did, or an interrupt handled */
export type Entry = (Checked & { ai?: AiNote; act?: ActNote }) | Handled

/** What a matcher read, written out and redacted: the actual value, the request by its seq, and the
 *  node it matched as the tree it read writes it, with the locator to it */
export interface Read {
  actual: string
  seq?: number
  node?: string
}

/** An entry as the step keeps it, a matcher's with what it read: the tree it read is the hook's
 *  last one only as it logs itself */
export type Kept = Entry & { read?: Read }

/** A step that ran, as path.md writes it */
export interface StepPath {
  n: number
  entries: Kept[]
}

/** What a step's evidence comes from */
export interface StepSources {
  /** The reads of the device, as the hook counts them, and the trees it kept */
  hook: Pick<Hook, 'dumps' | 'dumpMs' | 'firstTree' | 'lastTree'>
  /** The exchanges since the step started: none without a tunnel */
  net?: () => Promise<Exchange[]>
  /** The App's log since `since`, ms since the epoch; in `within` ms, where it is given, with what
   *  there is by then */
  logs: (since: number, within?: number) => Promise<string>
  /** What redacts the App's log by the names tunnel redacts as well: none without a tunnel, which
   *  leaves turtle's own */
  redactor?: () => Promise<Redaction>
  /** The screen now, as a PNG */
  screenshot: () => Promise<Buffer>
  /** The App the project tests, and what says which App is in the foreground now, which triage
   *  compares with it: neither for a run that does not say */
  bundleId?: string
  foreground?: () => Promise<string>
}

/** A step that ran, in case.json */
export interface StepRecord {
  n: number
  /** The md sentence */
  title: string
  durationMs: number
  ok: boolean
  /** The interrupts handled in it, in order */
  interrupts: string[]
}

/** What failed a case, in case.json */
export interface CaseFailure {
  /** The step it failed in: null for a failure outside every step */
  step: number | null
  /** A TurtleError's, or ASSERTION_FAILED for a matcher of Playwright's expect: null for any other
   *  error */
  code: ErrorCode | null
  /** Redacted, as the code in action.log is: run.json, trace.md and the console have it from here */
  message: string
  /** A failed matcher's */
  tier0?: Tier0Failure
  /** Any other TurtleError's data, when it is a plain object: a failed action's kind, action,
   *  locator, reason and elapsed */
  data?: Record<string, unknown>
  /** The App the project tests, and the one in the foreground as the step failed: none when the
   *  device would not say */
  bundleId?: string
  foreground?: string
}

/** case.json: a case as run.json and triage read it */
export interface CaseRecord {
  id: string
  title: string | null
  tags: string[]
  status: string | null
  /** The md's hashes now, as a lock names them: ctx, s1, s2 … */
  lock: Record<string, string>
  project: string
  result: CaseResult
  durationMs: number
  /** The steps that ran, in order */
  steps: StepRecord[]
  /** The first failure of a case that failed */
  failure?: CaseFailure
}

/** A step under way */
interface Running {
  n: number
  title: string
  sources: StepSources
  /** By the evidence's clock */
  started: number
  /** ms since the epoch, which the App's log is asked for since */
  startedAt: number
  /** The hook's counts as it started */
  dumps: number
  dumpMs: number
  entries: Kept[]
  /** Recorded already: as it ended, or as cut() cut it short */
  done?: boolean
}

/** What failed a step: an error, and the matcher that failed with it, if one did */
interface StepFailure {
  error: unknown
  entry?: Checked
}

/** Seconds, to the ms: 18.215s */
const seconds = (ms: number) => `${(ms / 1000).toFixed(3)}s`

/** What a step cut short says, at the end of its action.log, and as its failure */
const CUT = "cut short by the case's timeout"

/** How long a step cut short waits for each thing it gathers: its fixtures are torn down in the time
 *  of the case's timeout, which a tunnel or a device that hangs would use up */
const CUT_WAIT = 2_000
/** And the App's log, which says what it has by then: before the rest of it is left out */
const CUT_LOG = 1_700

/** What `promise` resolves with in `ms`: undefined for one that fails, or takes longer */
function within<T>(ms: number, promise: Promise<T>): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms)
  })
  return Promise.race([promise.catch(() => undefined), late]).finally(() => clearTimeout(timer))
}

/** An error's code: a TurtleError's; ASSERTION_FAILED for a matcher of Playwright's expect, on a
 *  plain value, that did not hold, whose error has the matcherResult that Playwright's own report
 *  tells it by (testInfo.ts); null for any other */
const errorCode = (error: unknown): ErrorCode | null =>
  error instanceof TurtleError
    ? error.code
    : error instanceof Error && 'matcherResult' in error
      ? 'ASSERTION_FAILED'
      : null

/** How a failure is named at the end of its line: its code, or the name of an error turtle has no
 *  code for */
const named = (error: unknown) => errorCode(error) ?? (error as Error | null)?.name ?? 'error'

/** Where a matcher's details go under its line: below its code */
const DETAIL = ' '.repeat(29)

/** A line of action.log: when it started in the step, how long it took and how it went, and what it
 *  was, as the case writes it, with what a matcher read on a line of its own. An interrupt has its
 *  name where that would be */
function line(entry: Kept, started: number): string {
  const at = `+${seconds(entry.at - started)}`.padStart(9)
  if ('interrupt' in entry) return `${at}  ${' '.repeat(8)}  interrupt ${entry.interrupt}`
  const took = seconds(entry.ms).padStart(8)
  const read =
    entry.read !== undefined
      ? `\n${DETAIL}${readLine(entry.read)}`
      : entry.ai !== undefined
        ? `\n${DETAIL}${aiLine(entry.ai)}`
        : entry.act !== undefined
          ? `\n${DETAIL}${actLine(entry.act)}`
          : ''
  if (entry.error === undefined) return `${at}  ${took}  ok      ${entry.code}${read}`
  return `${at}  ${took}  failed  ${entry.code}  ${named(entry.error)}${read}`
}

/** What a matcher read in `tree`, the one it read, redacted */
function readOf({ actual, node, seq }: Assertion, tree: ViewNode[] | null): Read {
  const value = typeof actual === 'string' ? escapeInvisible(JSON.stringify(actual)) : `${actual}`
  const found = node && tree && lineOf(tree, node)
  const path = found && found.own ? suggest(tree!, node!)?.code : undefined
  const where =
    found &&
    (found.own
      ? `${found.line}${path === undefined ? '' : `, ${path}`}`
      : `in ${found.line}, the node itself has no line`)
  return {
    actual: redact.text(value),
    ...(seq !== undefined && { seq }),
    ...(where && { node: redact.text(where) }),
  }
}

/** What a matcher read, as action.log writes it under the matcher */
const readLine = ({ actual, seq, node }: Read): string =>
  [
    `actual ${actual}`,
    ...(seq === undefined ? [] : [`request seq ${seq}`]),
    ...(node === undefined ? [] : [`node ${node}`]),
  ].join(', ')

/** What a verdict was, as action.log writes it under expect.ai */
const aiLine = ({ verdict, confidence, reason, evidence, dir }: AiNote): string =>
  `${verdict} (${confidence}): ${reason.replace(/\s+/g, ' ')}; evidence ${evidence.join(', ') || 'none'}; ${dir}`

/** How an act was done, as action.log writes it under agent.act */
const actLine = ({ cache, actions, status, summary, dir }: ActNote): string =>
  [
    `${cache}${status === undefined ? '' : ` ${status}`}${summary ? `: ${summary.replace(/\s+/g, ' ')}` : ''}`,
    `actions ${actions.join(' → ') || 'none'}`,
    ...(dir === undefined ? [] : [dir]),
  ].join('; ')

/** The first failure of a step: an expect.soft's, which the step went on after, else what the step
 *  threw, with the matcher that threw it. An action the case caught failed no step */
function failureOf(
  entries: Entry[],
  threw: { error: unknown } | undefined,
): StepFailure | undefined {
  const done = entries.filter((entry): entry is Checked => 'code' in entry)
  const soft = done.find((entry) => entry.soft)
  if (soft !== undefined) return { error: soft.error, entry: soft }
  if (threw === undefined) return undefined
  return { error: threw.error, entry: done.find((entry) => entry.error === threw.error) }
}

/** An object of fields, as JSON keeps one: no array, and no instance of a class */
const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype

/** The text of a file, which ends in a newline */
const text = (lines: string[]) => lines.map((line) => `${line}\n`).join('')

/** What fill() typed, in the code of an action: a password as often as not, from an env var say,
 *  and nothing tells which field is the password's, so all of it goes; the field stays */
const TYPED = /\.fill\('(?:[^'\\]|\\.)*'/g

/** By turtle's own names: a case's code has no header tunnel names, and a failure outside every
 *  step, whose message is kept as well, has no tunnel to ask */
const redact = redaction()

/** A line of code as the evidence keeps it: what fill() typed goes, and any token or secret */
export const redactCode = (code: string): string =>
  redact.text(code.replace(TYPED, `.fill('${REDACTED}'`))

/** An entry as the evidence keeps it: the code a case ran with its values evaluated is written
 *  for CI and a judge, so its tokens and secrets go, as the log's and the network's do, and so do
 *  they from what a matcher read, which it reads in `tree`, and from what an act did */
function redacted(entry: Entry, tree: ViewNode[] | null): Kept {
  if (!('code' in entry)) return entry
  const code = redactCode(entry.code)
  const { assertion, act } = entry
  const kept: Kept =
    act === undefined
      ? { ...entry, code }
      : {
          ...entry,
          code,
          act: {
            ...act,
            actions: act.actions.map(redactCode),
            ...(act.summary !== undefined && { summary: redact.text(act.summary) }),
          },
        }
  return assertion === undefined ? kept : { ...kept, read: readOf(assertion, tree) }
}

/** The evidence of one case in one project */
export class CaseEvidence {
  /** <run>/<id>/<project> */
  readonly dir: string
  readonly #id: string
  readonly #project: string
  readonly #md: ParsedCase
  readonly #now: () => number
  readonly #started: number
  readonly #steps: StepRecord[] = []
  /** For path.md: what each step that ran did */
  readonly #paths: StepPath[] = []
  /** What path.md says of the case besides its steps: none when the run keeps the failed steps'
   *  evidence alone */
  readonly #all: PathInfo | undefined
  #running: Running | undefined
  #failure: CaseFailure | undefined
  /** The step whose failure ended the case: Mobilewright's screenshot of the failure is its */
  #threw: number | undefined
  /** An expect.ai held: the case, if it passes, passed by AI */
  #byAi = false

  /** `now` is the clock of the durations, performance.now() but in tests. `all`, for a run that
   *  keeps every step's evidence, is what path.md says of the case besides its steps */
  constructor({
    dir,
    id,
    project,
    md,
    now = () => performance.now(),
    all,
  }: {
    dir: string
    id: string
    project: string
    md: ParsedCase
    now?: () => number
    all?: PathInfo
  }) {
    this.dir = dir
    this.#id = id
    this.#project = project
    this.#md = md
    this.#now = now
    this.#started = now()
    this.#all = all
  }

  /** What the hook and expect log as the case runs, for the step under way: outside every step,
   *  nothing */
  record(entry: Entry): void {
    const running = this.#running
    running?.entries.push(redacted(entry, running.sources.hook.lastTree))
  }

  /** Runs `body` as step n, which leaves its action.log once it ends, and the rest of its evidence
   *  when it fails */
  async step(n: number, sources: StepSources, body: () => Promise<void>): Promise<void> {
    const running: Running = {
      n,
      title: this.#md.steps[n - 1]!.action,
      sources,
      started: this.#now(),
      startedAt: Date.now(),
      dumps: sources.hook.dumps,
      dumpMs: sources.hook.dumpMs,
      entries: [],
    }
    this.#running = running
    let threw: { error: unknown } | undefined
    try {
      await body()
    } catch (error) {
      threw = { error }
      throw error
    } finally {
      if (this.#running === running) this.#running = undefined
      await this.#ended(running, threw)
    }
  }

  /** The step under way, which the case's timeout cut short: Playwright tears the fixtures down
   *  without waiting for its body, which ends, if ever, once they are gone. So it is recorded now,
   *  as a failed step, with what the hook kept and what comes in a short while; Mobilewright's
   *  screenshot of the case goes in its directory with case.json. The body ending later records
   *  nothing more. case.json is written now as well, in case Playwright's time for the teardown,
   *  the case's timeout again, runs out before end() */
  async cut(): Promise<void> {
    const running = this.#running
    if (running === undefined) return
    this.#running = undefined
    await this.#ended(running, { error: new Error(CUT) }, true)
    this.end({ passed: false })
  }

  async #ended(step: Running, threw: { error: unknown } | undefined, cut = false): Promise<void> {
    if (step.done) return
    step.done = true
    const ms = this.#now() - step.started
    const { hook } = step.sources
    const entries = step.entries.toSorted((a, b) => a.at - b.at)
    const lines = entries.map((entry) => line(entry, step.started))
    const reads = `${hook.dumps - step.dumps} reads in ${seconds(hook.dumpMs - step.dumpMs)}`
    const dir = join(this.dir, `step-${step.n}`)
    mkdirSync(dir, { recursive: true })
    const summary = `step ${step.n}: ${seconds(ms)}, ${reads}${cut ? `, ${CUT}` : ''}`
    writeFileSync(join(dir, 'action.log'), text([`${step.n}. ${step.title}`, ...lines, summary]))

    const failure = failureOf(entries, threw)
    this.#steps.push({
      n: step.n,
      title: step.title,
      durationMs: Math.round(ms),
      ok: failure === undefined,
      interrupts: entries.flatMap((entry) => ('interrupt' in entry ? [entry.interrupt] : [])),
    })
    this.#paths.push({ n: step.n, entries })
    if (failure === undefined) {
      if (this.#all !== undefined) await this.#gather(dir, step, { shoot: true, cut })
      return
    }
    const { error, entry } = failure
    if (threw !== undefined) this.#threw = step.n
    const actions = entry === undefined ? lines : lines.slice(0, entries.indexOf(entry))
    // A step that threw ended the case: Mobilewright takes a screenshot of that failure
    const foreground = await this.#failed(
      dir,
      step,
      { ...failure, actions },
      threw === undefined,
      cut,
    )
    const { bundleId } = step.sources
    this.#failure ??= {
      step: step.n,
      code: errorCode(error),
      message: redact.text(error instanceof Error ? error.message : String(error)),
      ...(entry?.tier0
        ? { tier0: entry.tier0 }
        : error instanceof TurtleError && isPlain(error.data) && { data: error.data }),
      ...(bundleId !== undefined && { bundleId }),
      ...(foreground !== undefined && { foreground }),
    }
  }

  /** A step's screens, network, log and screenshot, and with `front` the App in the foreground.
   *  Gathered as well as they can be: what a tunnel or a device that fails now cannot give is left
   *  out; for a step cut short, what does not come in CUT_WAIT. The network comes redacted; the
   *  App's log is redacted here, by turtle's names at least */
  async #gather(
    dir: string,
    step: Running,
    { shoot, cut, front = false }: { shoot: boolean; cut: boolean; front?: boolean },
  ) {
    const { hook, net, logs, redactor, screenshot, foreground } = step.sources
    const gathered = <T>(promise: Promise<T> | undefined) =>
      promise === undefined
        ? undefined
        : cut
          ? within(CUT_WAIT, promise)
          : promise.catch(() => undefined)
    // What is here already goes first: a teardown Playwright cuts short still leaves it
    const before = hook.firstTree && toText(hook.firstTree)
    const after = hook.lastTree && toText(hook.lastTree)
    if (before !== null) writeFileSync(join(dir, 'tree.before.txt'), text([before]))
    if (after !== null) writeFileSync(join(dir, 'tree.after.txt'), text([after]))
    const [exchanges, raw, redact, shot, inFront] = await Promise.all([
      gathered(net?.()),
      gathered(logs(step.startedAt, cut ? CUT_LOG : undefined)),
      gathered(redactor?.() ?? Promise.resolve(redaction())),
      shoot ? gathered(screenshot()) : undefined,
      front ? gathered(foreground?.()) : undefined,
    ])
    const log = raw === undefined ? undefined : (redact ?? redaction()).text(raw)
    if (exchanges !== undefined) {
      writeFileSync(join(dir, 'net.jsonl'), text(exchanges.map((one) => JSON.stringify(one))))
    }
    if (log !== undefined) writeFileSync(join(dir, 'logs.txt'), log)
    if (shot !== undefined) writeFileSync(join(dir, 'screenshot.png'), shot)
    return { before, after, exchanges, log, inFront }
  }

  /** The evidence of a failed step, and the App in the foreground: the step fails with its own error
   *  all the same */
  async #failed(
    dir: string,
    step: Running,
    { entry, actions }: StepFailure & { actions: string[] },
    shoot: boolean,
    cut: boolean,
  ): Promise<string | undefined> {
    const { before, after, exchanges, log, inFront } = await this.#gather(dir, step, {
      shoot,
      cut,
      front: true,
    })
    if (entry?.tier0 === undefined) return inFront
    const scene: Scene = {
      case: { id: this.#id, title: this.#md.title ?? this.#id },
      step: { n: step.n, title: step.title, actions },
      question: this.#md.steps[step.n - 1]?.expect ?? entry.code,
      tree: after ?? '',
      ...(before !== null && { treeBefore: before }),
      ...(exchanges !== undefined && { net: exchanges }),
      ...(log !== undefined && { logs: log }),
    }
    writeFileSync(join(dir, 'scene.json'), `${JSON.stringify(scene, null, 2)}\n`)
    return inFront
  }

  /** An expect.ai held in a step: a case that passes is passed-by-ai (A§5.3) */
  heldByAi(): void {
    this.#byAi = true
  }

  /** A TurtleError thrown outside every step: as a fixture is set up or torn down, or by step() for
   *  `step`, which the md does not have. Playwright hands end() its text alone, without its code */
  failed(error: unknown, step: number | null = null): void {
    if (!(error instanceof TurtleError)) return
    this.#failure ??= {
      step,
      code: error.code,
      message: redact.text(error.message),
      ...(isPlain(error.data) && { data: error.data }),
    }
  }

  /** case.json, once the case is over. `screenshot` is the one Mobilewright takes of a failed case,
   *  which goes to the step that threw; `error` is the case's first, for a failure outside every
   *  step */
  end({
    passed,
    error,
    screenshot,
  }: {
    passed: boolean
    error?: { message?: string }
    screenshot?: Buffer
  }): void {
    mkdirSync(this.dir, { recursive: true })
    if (screenshot !== undefined && this.#threw !== undefined) {
      writeFileSync(join(this.dir, `step-${this.#threw}`, 'screenshot.png'), screenshot)
    }
    const md = this.#md
    const outside: CaseFailure = {
      step: null,
      code: null,
      message: redact.text(error?.message ?? ''),
    }
    const record: CaseRecord = {
      id: this.#id,
      title: md.title,
      tags: md.tags ?? [],
      status: md.status,
      lock: Object.fromEntries([
        ['ctx', md.ctxHash],
        ...md.steps.map(({ hash }, i) => [`s${i + 1}`, hash]),
      ]),
      project: this.#project,
      result: passed ? (this.#byAi ? 'passed-by-ai' : 'passed') : 'failed',
      durationMs: Math.round(this.#now() - this.#started),
      steps: this.#steps,
      ...(!passed && { failure: this.#failure ?? outside }),
    }
    writeFileSync(join(this.dir, 'case.json'), `${JSON.stringify(record, null, 2)}\n`)
    if (this.#all !== undefined) {
      const path = pathMd({ record, md, info: this.#all, steps: this.#paths, dir: this.dir })
      writeFileSync(join(this.dir, 'path.md'), path)
    }
  }
}
