// turtle's Playwright reporter (A§4.7), which defineConfig puts in place of Playwright's list. The
// console has each case as it ends, a line for each of its steps in the md's sentence. Once the run
// is over, its directory gets run.json, for machines, and trace.md, for people (A§6.9): from what
// the workers left there, the case.json of each case, and from Playwright's results for what a case
// did not leave, as one that failed before turtle's fixtures did, or one that did not run. As the
// run goes, it adds to events.jsonl each case and each step that starts and ends, which the monitor
// shows (run-monitor).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import type { Writable } from 'node:stream'
import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestCase,
  TestError,
  TestResult,
  TestStep,
} from '@playwright/test/reporter'
import { type ParsedCase, readCase } from '../case/load.ts'
import { type AiUsage, aiUsage } from '../ai/command.ts'
import type { SyncState } from '../case/sync.ts'
import type { TurtleMetadata } from '../config.ts'
import type { CaseResult, Gate } from '../contracts.ts'
import { deviceNotReady, NOT_IN_FOREGROUND } from '../engine/mobilewright.ts'
import type { ErrorCode } from '../errors.ts'
import type { CaseFailure, CaseRecord, StepRecord } from '../evidence.ts'
import type { Lang } from '../lang.ts'
import { SETUP_FAILURE } from '../net-setup.ts'
import { type Quarantined, readQuarantine } from '../quarantine.ts'
import { redaction } from '../redact.ts'
import type { RunInfo, Selection } from '../run.ts'
import { CASE } from '../test.ts'
import { appendEvent, type RunEvent } from './events.ts'
import { writeOutputs } from './outputs.ts'
import { count, seconds, traceMd } from './trace.ts'
import { exitCodeOf, networkExpect, stepDirOf, type Triage, triage } from './triage.ts'

/** A case in run.json */
export interface CaseEntry {
  id: string
  /** The md's */
  title: string | null
  /** The language of the md, by its steps heading, which what turtle writes of the case is in:
   *  en for a test with no md to tell by. languageOf() reads it, as a run.json from before turtle
   *  kept it has none (report-english) */
  language?: Lang
  project: string
  /** The device it ran on, by mobilecli's id, as Mobilewright's fixture annotates the test: null
   *  for one that got none (stage 2) */
  device: string | null
  /** Its ts, from the directory of turtle.config.ts */
  file: string
  result: CaseResult
  /** Playwright's: timedOut for a case its timeout stopped, skipped for one that did not run */
  status: TestResult['status']
  durationMs: number
  /** The steps that ran, as case.json has them */
  steps: StepRecord[]
  /** How many interrupts its steps handled */
  interrupts: number
  /** Where it stood against its md as the run started: null outside turtle run */
  sync: SyncState | null
  /** sync is stale: the ts that ran was translated from an md that has changed since (AC 11) */
  tsBehindMd: boolean
  /** How often it ran again after it failed: a case whose md has the tag flaky does (stage 2). Its
   *  entry is of the last try */
  retries: number
  /** Where quarantine.json has the case, as the run started: its failure counts in no exit code
   *  (stage 2) */
  quarantined: Quarantined | null
  /** Its first failure, with the md's sentence of the step and what the md expects of it, and
   *  what triage makes of it. A request's failure has what its network expectations say of the
   *  request, if one item does (triage-net-expect-text) */
  failure: (CaseFailure & { action: string | null; expect: string | null; triage: Triage }) | null
  /** Its evidence, from the run's directory: the last try's, retry-k/ beside the first's */
  dir: string
}

/** A failure outside every case: the setup's, the loading of the cases', a teardown's */
export interface RunError {
  code: ErrorCode | null
  message: string
  hint?: string
}

/** run.json */
export interface RunRecord {
  startedAt: string
  durationMs: number
  runDir: string
  config: { projects: string[]; workers: number; timeouts: { case: number }; gate: Gate }
  /** Each project's, as Mobilewright's fixture annotates a test with it: id, platform, type … */
  devices: Record<string, Record<string, string>>
  /** What ran the run, as turtle run says: null outside turtle run */
  turtle: RunInfo['turtle'] | null
  /** The App of each project, by its version on the device as the run started */
  apps: RunInfo['apps']
  /** How turtle run picked the cases, where it was --affected: null for the other ways, and
   *  outside turtle run */
  selection: Selection | null
  tunnel: { adminUrl: string; session: string | null } | null
  cases: CaseEntry[]
  totals: { cases: number } & Record<CaseResult, number>
  errors: RunError[]
  /** A§7.7 */
  exitCode: number
  /** What the run asked models: each call of expect.ai and agent.act, and the sums */
  ai: AiUsage
}

/** Playwright's text without its colours */
const plain = (text: string) => text.replace(/\u001b\[[0-9;]*m/g, '')

const errorText = (error: TestError | undefined) => plain(error?.message ?? error?.value ?? '')

/** What redacts a message Playwright hands over, as the evidence redacts case.json's: here is where
 *  turtle first keeps it, and run.json, trace.md and the console have it from here */
const redact = redaction()

/** Text for the console, which ends in its own newline */
const text = (lines: string[]) => lines.map((line) => `${line}\n`).join('')

function readJson<T>(path: string): T | undefined {
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : undefined
}

/** The ts a test is in, by its file's suite, whose title is its path from rootDir. Not by location:
 *  a test's is turtle's own module, where test.case called Playwright, and so is the file suite's,
 *  since Playwright takes a .js that all the tests of a .ts are in for the file it compiled to */
function fileOf(test: TestCase, rootDir: string): string {
  let suite = test.parent
  while (suite.type !== 'file') suite = suite.parent!
  return join(rootDir, suite.title)
}

/** The md's number of a step of Playwright's that step() ran, which titles it `n. …`: null for any
 *  other, a hook's or a fixture's */
function numbered({ category, title }: Pick<TestStep, 'category' | 'title'>): number | null {
  const n = category === 'test.step' ? /^(\d+)\. /.exec(title)?.[1] : undefined
  return n === undefined ? null : Number(n)
}

/** The step a case stopped in, as Playwright saw it: the last of its steps that did not end, as one
 *  its timeout cuts short does not, or that ended in an error */
function stoppedIn({ steps }: TestResult): number | null {
  const last = steps.findLast(
    ({ category, duration, error }) =>
      category === 'test.step' && (duration === -1 || error !== undefined),
  )
  return last === undefined ? null : numbered(last)
}

/** A test as a case: the id test.case declared it with, which a test it did not declare has none
 *  of, and its title stands for; the md's title, and the project */
function caseOf(test: TestCase) {
  const declared = test.annotations.find(({ type }) => type === CASE)?.description
  const id = declared ?? test.title
  return {
    declared,
    id,
    title: test.title.startsWith(`${id} `) ? test.title.slice(id.length + 1) : null,
    project: test.parent.project()?.name ?? '',
  }
}

/** A failure's code: its own, else DEVICE_NOT_READY for the plain error Mobilewright gives when no
 *  device answers. Not for an App that did not come to the foreground, which may have crashed,
 *  nor for mobilecli's agent timing out, the App frozen or the device gone: triage tells, from the
 *  App's log. Outside a step, Playwright writes an error with its name first */
function codeOf(code: ErrorCode | null, message: string): ErrorCode | null {
  const error = new Error(message.replace(/^\w*Error: /, ''))
  if (code !== null || NOT_IN_FOREGROUND.test(error.message)) return code
  return deviceNotReady(error, '')?.code ?? null
}

/** A case on the console: a line, then a line for each step it ran, with its error under the step
 *  it failed in */
function caseLines(
  { id, title, project, durationMs, steps, failure, tsBehindMd, retries, quarantined }: CaseEntry,
  again: boolean,
) {
  const head = [title === null ? id : `${id} ${title}`, project, seconds(durationMs)]
  if (tsBehindMd) head.push('ts behind its md')
  if (quarantined !== null) head.push('quarantined')
  if (retries > 0) head.push(`retry ${retries}`)
  if (again) head.push('runs again')
  const lines = [head.join('  ')]
  const error = () => {
    const said = failure?.code ? `${failure.code}: ${failure.message}` : (failure?.message ?? '')
    return said.split('\n').map((line) => `      ${line}`)
  }
  for (const { n, title: sentence, ok, durationMs: ms } of steps) {
    lines.push(`  ${ok ? '✓' : '✗'} ${n}. ${sentence}  ${seconds(ms)}`)
    if (failure?.step === n) lines.push(...error())
  }
  // Outside every step, or in one that did not end, as a step its timeout cut short
  if (failure !== null && !steps.some(({ n }) => n === failure.step)) {
    lines.push(
      failure.step === null
        ? '  ✗ outside the steps'
        : `  ✗ ${failure.step}. ${failure.action ?? ''}`.trimEnd(),
    )
    lines.push(...error())
  }
  return lines
}

export default class TurtleReporter implements Reporter {
  readonly #runDir: string | undefined
  readonly #info: RunInfo | undefined
  readonly #selection: Selection | null
  readonly #out: Writable
  readonly #err: Writable
  #config!: FullConfig
  #suite!: Suite
  /** Each case's, by id, as turtle run found them before the run */
  /** Each case's, by project: the ts each runs has a lock of its own */
  #sync: Record<string, Record<string, SyncState>> = {}
  /** quarantine.json, as the run started */
  #quarantine: Record<string, Quarantined> = {}
  /** By the test's id */
  readonly #entries = new Map<string, CaseEntry>()
  readonly #devices: RunRecord['devices'] = {}
  readonly #errors: RunError[] = []

  /** Playwright gives none of these: the run's directory is the TURTLE_RUN_DIR turtle run sets,
   *  where there is one, what ran it its TURTLE_RUN_INFO, how it picked the cases its
   *  TURTLE_SELECTION, and the console the process's */
  constructor({
    runDir = process.env.TURTLE_RUN_DIR,
    info = process.env.TURTLE_RUN_INFO,
    selection = process.env.TURTLE_SELECTION,
    out = process.stdout,
    err = process.stderr,
  }: {
    runDir?: string
    info?: string
    selection?: string
    out?: Writable
    err?: Writable
  } = {}) {
    this.#runDir = runDir
    this.#info = info === undefined ? undefined : (JSON.parse(info) as RunInfo)
    this.#selection = selection === undefined ? null : (JSON.parse(selection) as Selection)
    this.#out = out
    this.#err = err
  }

  onBegin(config: FullConfig, suite: Suite): void {
    this.#config = config
    this.#suite = suite
    if (this.#runDir !== undefined) this.#sync = readJson(join(this.#runDir, 'sync.json')) ?? {}
    this.#quarantine = readQuarantine(this.#root)
    const affected = this.#selection?.affected
    if (affected !== undefined) {
      const lines = [`--affected runs the cases tagged ${affected.tags.join(', ')}`]
      const { unmatched } = affected
      if (unmatched.length > 0) {
        lines.push(
          `no glob of affected in turtle.config.ts matches ${count(unmatched.length, 'path')}: ` +
            unmatched.join(', '),
        )
      }
      this.#out.write(text(lines))
    }
    // Outside turtle run there is no run's directory, and nothing to read the mds for
    if (this.#runDir === undefined) return
    const { cases } = config.metadata.turtle as TurtleMetadata
    this.#event({
      type: 'begin',
      workers: config.workers,
      cases: suite.allTests().map((test) => {
        const { declared, id, title, project } = caseOf(test)
        // In the md's order, which is the n of step(n): a test with no md has none
        const steps = declared === undefined ? [] : readCase(cases, id).steps
        return { id, project, title, steps: steps.map(({ action }) => action) }
      }),
    })
  }

  onTestBegin(test: TestCase, result: TestResult): void {
    const { id, project } = caseOf(test)
    this.#event({
      type: 'case-begin',
      id,
      project,
      retry: result.retry,
      worker: result.parallelIndex,
    })
  }

  onStepBegin(test: TestCase, _result: TestResult, step: TestStep): void {
    const n = numbered(step)
    if (n === null) return
    const { id, project } = caseOf(test)
    this.#event({ type: 'step-begin', id, project, n })
  }

  onStepEnd(test: TestCase, _result: TestResult, step: TestStep): void {
    const n = numbered(step)
    if (n === null) return
    const { id, project } = caseOf(test)
    this.#event({
      type: 'step-end',
      id,
      project,
      n,
      ok: step.error === undefined,
      durationMs: Math.round(step.duration),
    })
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const entry = this.#entry(test, result)
    this.#entries.set(test.id, entry)
    const device = result.annotations.flatMap(({ type, description }) =>
      type.startsWith('device.') && description !== undefined
        ? [[type.slice('device.'.length), description]]
        : [],
    )
    if (device.length > 0) {
      const found = Object.fromEntries(device)
      // Its name, as turtle run found it: Mobilewright annotates none (ios-ai-triage)
      const name = this.#info?.devices?.[found.id ?? '']
      this.#devices[entry.project] ??= { ...found, ...(name !== undefined && { name }) }
    }
    // A flaky case that failed and has a retry left runs again, which the console says
    const again = entry.failure !== null && result.retry < test.retries
    this.#out.write(text(caseLines(entry, again)))
    const { failure } = entry
    this.#event({
      type: 'case-end',
      id: entry.id,
      project: entry.project,
      result: entry.result,
      timedOut: entry.status === 'timedOut',
      durationMs: entry.durationMs,
      retry: entry.retries,
      again,
      device: entry.device,
      dir: entry.dir,
      steps: entry.steps.map(({ n, ok, durationMs }) => ({ n, ok, durationMs })),
      failure: failure && {
        step: failure.step,
        code: failure.code,
        category: failure.triage.category,
        message: failure.message,
      },
      quarantined: entry.quarantined !== null,
    })
  }

  onError(error: TestError): void {
    const message = errorText(error)
    const setup = process.env[SETUP_FAILURE]
    const failure = setup === undefined ? undefined : (JSON.parse(setup) as RunError)
    // The setup's failure, as Playwright writes an error: its name, then its message
    const found =
      failure !== undefined && message === `TurtleError: ${failure.message}`
        ? failure
        : { code: codeOf(null, message), message }
    const entry = { ...found, message: redact.text(found.message) }
    this.#errors.push(entry)
    this.#out.write(text([entry.code === null ? entry.message : `${entry.code}: ${entry.message}`]))
    this.#event({ type: 'error', code: entry.code, message: entry.message })
  }

  onStdOut(chunk: string | Buffer): void {
    this.#out.write(chunk)
  }

  onStdErr(chunk: string | Buffer): void {
    this.#err.write(chunk)
  }

  async onEnd({ status, startTime, duration }: FullResult): Promise<void> {
    const cases = this.#suite
      .allTests()
      .map((test) => this.#entries.get(test.id) ?? this.#entry(test, undefined))
    const totals = { cases: cases.length, passed: 0, 'passed-by-ai': 0, failed: 0, skipped: 0 }
    for (const { result } of cases) totals[result] += 1
    const exitCode = exitCodeOf(cases, this.#errors, status)

    // A failure in quarantine counts in no exit code: the summary says how many there are
    const held = cases.filter(
      ({ failure, quarantined }) => failure !== null && quarantined !== null,
    )
    const summary = [
      count(cases.length, 'case'),
      `${totals.passed} passed`,
      held.length === 0
        ? `${totals.failed} failed`
        : `${totals.failed} failed (${held.length} quarantined)`,
    ]
    for (const result of ['skipped', 'passed-by-ai'] as const) {
      if (totals[result] > 0) summary.push(`${totals[result]} ${result}`)
    }
    summary.push(seconds(duration))
    const runDir = this.#runDir
    if (runDir !== undefined) {
      const { projects, workers, metadata } = this.#config
      const { net } = metadata.turtle as TurtleMetadata
      const run: RunRecord = {
        startedAt: startTime.toISOString(),
        durationMs: Math.round(duration),
        runDir,
        config: {
          projects: projects.map(({ name }) => name),
          workers,
          // turtle.config.ts gives every project the same
          timeouts: { case: projects[0]?.timeout ?? 0 },
          gate: 'strict',
        },
        devices: this.#devices,
        turtle: this.#info?.turtle ?? null,
        apps: this.#info?.apps ?? {},
        selection: this.#selection,
        tunnel: net === false ? null : { adminUrl: net.adminUrl, session: net.session ?? null },
        cases,
        totals,
        errors: this.#errors,
        exitCode,
        ai: aiUsage(runDir),
      }
      const trace = join(runDir, 'trace.md')
      writeFileSync(join(runDir, 'run.json'), `${JSON.stringify(run, null, 2)}\n`)
      writeFileSync(trace, traceMd(run, this.#root))
      writeOutputs(run)
      // After run.json: the monitor reads it for a run that is over
      this.#event({ type: 'end', totals, exitCode, durationMs: run.durationMs })
      summary.push(relative(this.#root, runDir))
      if (exitCode !== 0) summary.push(`trace.md: ${relative(this.#root, trace)}`)
    }
    this.#out.write(text([summary.join(', ')]))
  }

  /** The directory of turtle.config.ts, which turtle runs in */
  get #root(): string {
    return dirname(this.#config.configFile!)
  }

  /** An event of the run, in its directory's events.jsonl: none outside turtle run */
  #event(event: RunEvent): void {
    if (this.#runDir !== undefined) appendEvent(this.#runDir, event)
  }

  #entry(test: TestCase, result: TestResult | undefined): CaseEntry {
    const { declared, id, title, project } = caseOf(test)
    const retries = result?.retry ?? 0
    const dir = join(id, project, ...(retries === 0 ? [] : [`retry-${retries}`]))
    const record =
      this.#runDir === undefined
        ? undefined
        : readJson<CaseRecord>(join(this.#runDir, dir, 'case.json'))
    const status = result?.status ?? 'skipped'
    const steps = record?.steps ?? []
    const sync = this.#sync[id]?.[project] ?? null
    const md = this.#md(declared)
    const language = md?.language ?? 'en'
    return {
      id,
      title,
      language,
      project,
      device: result?.annotations.find(({ type }) => type === 'device.id')?.description ?? null,
      file: relative(this.#root, fileOf(test, this.#config.rootDir)),
      // A case an expect.ai held in passed by AI, as its case.json says
      result:
        status === 'passed'
          ? record?.result === 'passed-by-ai'
            ? 'passed-by-ai'
            : 'passed'
          : // A case stopped as the run stopped, by another one's failure under --stop-at-failure, did
            // not fail (final review)
            status === 'skipped' || status === 'interrupted'
            ? 'skipped'
            : 'failed',
      status,
      durationMs: Math.round(result?.duration ?? 0),
      steps,
      interrupts: steps.reduce((n, { interrupts }) => n + interrupts.length, 0),
      sync,
      tsBehindMd: sync === 'stale',
      retries,
      quarantined: this.#quarantine[id] ?? null,
      failure:
        result === undefined ||
        status === 'passed' ||
        status === 'skipped' ||
        status === 'interrupted'
          ? null
          : this.#failure(md, language, result, record, dir),
      dir,
    }
  }

  /** The md of a case: undefined for a test test.case did not declare, and where it cannot be read,
   *  which costs the report no more than its sentences */
  #md(id: string | undefined): ParsedCase | undefined {
    const { cases } = this.#config.metadata.turtle as TurtleMetadata
    try {
      return id === undefined ? undefined : readCase(cases, id)
    } catch {
      return undefined
    }
  }

  /** A case's first failure, triaged on the evidence in `dir`. One its timeout stopped failed of
   *  that, in the step it was in: whatever its steps did as the fixtures were torn down under
   *  them, the device gone say, is not why. A case whose case.json has no failure gets
   *  Playwright's */
  #failure(
    parsed: ParsedCase | undefined,
    language: Lang,
    result: TestResult,
    record: CaseRecord | undefined,
    dir: string,
  ): NonNullable<CaseEntry['failure']> {
    const own = result.status === 'timedOut' ? undefined : record?.failure
    const failure = own ?? {
      step: stoppedIn(result),
      code: null,
      message: redact.text(errorText(result.errors[0])),
    }
    const md = failure.step === null ? undefined : parsed
    const step = md?.steps[(failure.step ?? 0) - 1]
    // A request's failure is checked against the network expectations, not the step's screen
    const locator = failure.tier0?.locator ?? failure.data?.locator
    const found = {
      ...failure,
      code: codeOf(failure.code, failure.message),
      message: plain(failure.message),
      action: step?.action ?? null,
      expect:
        typeof locator === 'string' && locator.startsWith('net.')
          ? networkExpect(md?.networkExpectations ?? null, locator)
          : (step?.expect ?? null),
    }
    const runDir = this.#runDir
    const stepDir = runDir === undefined ? undefined : stepDirOf(runDir, dir, found.step)
    const platform = result.annotations.find(({ type }) => type === 'device.platform')?.description
    const on = platform === 'ios' ? 'ios' : 'android'
    return { ...found, triage: triage(found, stepDir, on, language) }
  }
}
