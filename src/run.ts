// turtle run (A§6.6): the selection as Playwright's command line, and Playwright's test runner in a
// process of its own, on the turtle.config.ts here, which is itself the Playwright config (A§4.12).
// turtle's reporter reports the run, and its run.json says how the run ends (A§7.7).
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Adb, adb as realAdb, installed } from './engine/android.ts'
import type { Driver } from './engine/mobilewright.ts'
import { type ErrorCode, EXIT_CODES, TurtleError } from './errors.ts'
import { loadConfig } from './load-config.ts'
import type { RunError, RunRecord } from './report/reporter.ts'
import type { Category } from './report/triage.ts'
import { version } from './version.ts'

/** turtle run's options, by the names of its flags */
export interface RunOptions {
  case?: string
  tags?: string
  all?: boolean
  project?: string
  'to-step'?: string
  'stop-at-failure'?: boolean
  /** -s: the session whose transcript gets the run */
  session?: string
  /** all, the default: every step's evidence and each case's path.md; failures: the failed steps' */
  evidence?: string
}

/** What ran a run, which the workers and the reporter get as TURTLE_RUN_INFO: turtle, by its
 *  commit, and the App of each Android project, as the device has it when the run starts */
export interface RunInfo {
  /** sha and dirty are null where turtle is not in a git checkout, as a package from npm */
  turtle: { version: string; sha: string | null; dirty: boolean | null }
  apps: Record<string, { versionName: string; versionCode: number }>
}

const EVIDENCE = ['all', 'failures']

/** turtle's own checkout, where it runs from one: `from`, its src/ or dist/, is in its root. A
 *  turtle installed as a package inside another repo is in none: git would answer for that one */
export function turtleGit(from = import.meta.dirname): Pick<RunInfo['turtle'], 'sha' | 'dirty'> {
  const root = join(from, '..')
  const git = (...args: string[]) => {
    const { status, stdout } = spawnSync('git', ['-C', root, ...args], {
      encoding: 'utf8',
      timeout: 10_000,
    })
    return status === 0 ? stdout.trim() : null
  }
  const top = git('rev-parse', '--show-toplevel')
  // As the file system names them both: git writes a path in the case it found it in
  if (top === null || realpathSync.native(top) !== realpathSync.native(root)) {
    return { sha: null, dirty: null }
  }
  const sha = git('rev-parse', 'HEAD')
  const status = sha === null ? null : git('status', '--porcelain')
  return { sha, dirty: status === null ? null : status !== '' }
}

/** Starts Playwright's test runner and returns its exit code. Its stdout goes to stderr on
 *  stdoutToStderr, which keeps stdout for the JSON envelope */
export type Launch = (
  args: readonly string[],
  env: Readonly<Record<string, string>>,
  stdoutToStderr: boolean,
) => number

export const launchPlaywright: Launch = (args, env, stdoutToStderr) => {
  // turtle's own Playwright: turtle.config.ts reaches the same one through turtle-use
  const cli = fileURLToPath(import.meta.resolve('@playwright/test/cli'))
  const { status } = spawnSync(process.execPath, [cli, ...args], {
    env: { ...process.env, ...env },
    stdio: ['inherit', stdoutToStderr ? 2 : 'inherit', 'inherit'],
  })
  return status ?? 1
}

/** text as a pattern that matches it and nothing else */
const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A directory of its own for the run's evidence, in `runs`: named for when the run started, in
 *  UTC, so that the names sort as the runs started, whatever the clock changes did. A run that
 *  starts in the same second as one before gets -2, -3 … */
function runDirectory(runs: string): string {
  const stamp = new Date().toISOString().slice(0, 19).replaceAll(':', '-')
  mkdirSync(runs, { recursive: true })
  for (let n = 1; ; n += 1) {
    const dir = join(runs, n === 1 ? stamp : `${stamp}-${n}`)
    try {
      // Without recursive, mkdir fails on a directory there already: making it is the check
      mkdirSync(dir)
      return dir
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
}

/** What a run ends with: run.json in brief, which has the rest */
export interface RunSummary {
  runDir: string
  trace: string
  totals: RunRecord['totals']
  failures: {
    id: string
    project: string
    step: number | null
    code: ErrorCode | null
    /** What triage made of it */
    category: Category
    timedOut: boolean
    message: string
  }[]
  /** The cases whose ts is behind their md (AC 11) */
  tsBehindMd: string[]
  /** Failures outside every case */
  errors: RunError[]
  exitCode: number
}

function summary(run: RunRecord): RunSummary {
  return {
    runDir: run.runDir,
    trace: join(run.runDir, 'trace.md'),
    totals: run.totals,
    failures: run.cases.flatMap(({ id, project, status, failure }) =>
      failure === null
        ? []
        : [
            {
              id,
              project,
              step: failure.step,
              code: failure.code,
              category: failure.triage.category,
              timedOut: status === 'timedOut',
              message: failure.message,
            },
          ],
    ),
    tsBehindMd: run.cases.filter(({ tsBehindMd }) => tsBehindMd).map(({ id }) => id),
    errors: run.errors,
    exitCode: run.exitCode,
  }
}

/** A run that did not pass, at a glance: each case that failed and where. Exit code 4 has the code
 *  that made it 4, the environment's or APP_CRASHED: a failure's outside every case, or the one
 *  triage gave a case's failure. Any other is ASSERTION_FAILED, with run.json's exit code, since 3,
 *  a case that timed out, has no code (A§7.7) */
function failed(run: RunRecord, data: RunSummary, cwd: string): TurtleError {
  const where = data.failures.map(
    ({ id, step, timedOut }) =>
      `${id} ${step === null ? 'outside its steps' : `step ${step}`}${timedOut ? ' (timed out)' : ''}`,
  )
  const [error] = run.errors
  const message =
    where.length > 0
      ? `${where.length} of ${run.cases.length} cases failed: ${where.join(', ')}`
      : `the run failed outside its cases: ${error?.message ?? 'Playwright stopped it'}`
  const made = [
    ...run.errors.map(({ code }) => code),
    ...run.cases.map(({ failure }) => failure?.triage.code ?? null),
    ...run.cases.map(({ failure }) => failure?.code ?? null),
  ].find((code) => code !== null && EXIT_CODES[code] === run.exitCode)
  const code = run.exitCode === 3 ? 'ASSERTION_FAILED' : (made ?? 'ASSERTION_FAILED')
  const trace = `trace.md has each failure, step by step: ${relative(cwd, data.trace)}`
  return new TurtleError(code, message, {
    // An error outside every case, the setup's say, knows best what to do about it
    hint: where.length > 0 ? trace : (error?.hint ?? trace),
    data,
    exitCode: run.exitCode,
  })
}

/** Runs the selected cases, in `cwd`, where turtle.config.ts is, and returns run.json in brief: the
 *  run's directory, which the cases write their evidence in, and how they went. A run that fails
 *  throws it as its data. `adb` and `driver` reach the devices, as the CLI's do */
export async function run(
  options: RunOptions,
  {
    launch,
    json,
    cwd,
    adb,
    driver,
  }: { launch: Launch; json: boolean; cwd: string; adb?: Adb; driver?: () => Driver },
): Promise<RunSummary | { runDir: string }> {
  const selected = [options.case !== undefined, options.tags !== undefined, options.all === true]
  if (selected.filter(Boolean).length !== 1) {
    throw new TurtleError('USAGE', 'turtle run takes one of --case <id>, --tags a,b or --all', {
      hint: 'turtle run --all runs every case',
    })
  }
  const toStep = options['to-step']
  if (toStep !== undefined && !/^[1-9]\d*$/.test(toStep)) {
    throw new TurtleError('USAGE', `--to-step takes a step number, not ${toStep}`)
  }
  const evidence = options.evidence ?? 'all'
  if (!EVIDENCE.includes(evidence)) {
    throw new TurtleError('USAGE', `--evidence takes all or failures, not ${evidence}`, {
      hint: 'all keeps every step of every case, and each case its path.md; failures, the failed steps',
    })
  }
  const tags = options.tags
    ?.split(',')
    .map((tag) => tag.trim())
    .filter((tag) => tag !== '')
  if (tags?.length === 0) {
    throw new TurtleError('USAGE', `--tags takes one tag at least, not '${options.tags}'`, {
      hint: 'turtle run --tags p0,nav runs the cases tagged p0 or nav',
    })
  }

  const args = ['test', '-c', join(cwd, 'turtle.config.ts')]
  if (options.case !== undefined) {
    // Playwright greps a line of the project, the file, the title and the tags. A word of its own,
    // so that APP-NAV-001 is neither APP-NAV-0012 nor the file APP-NAV-001.test.ts
    args.push('--grep', `(?<!\\S)${literal(options.case)}(?!\\S)`)
  }
  if (tags !== undefined) {
    // So is a tag, which the line has space separated from the next: p1 is not p10
    args.push('--grep', `(?<!\\S)@(?:${tags.map(literal).join('|')})(?!\\S)`)
  }
  if (options.project !== undefined) args.push('--project', options.project)
  if (options['stop-at-failure']) args.push('-x', '--retries=0')

  const config = await loadConfig(cwd)
  // As the files are when the run starts: the reporter marks a case whose ts is behind its md, and
  // runs it all the same. sync reads ts with Babel, which only this command waits for
  const { syncStates, unparsedTs } = await import('./case/sync.ts')
  const found = await syncStates(cwd)
  // Playwright finds no test for an md not translated yet, and fails with 1, as a failed case would
  if (options.case !== undefined && (found.get(options.case)?.ts ?? null) === null) {
    // A ts that does not parse declares no case either: a ts to fix, as sync --check says, not one
    // to write
    const unparsed = await unparsedTs(cwd, options.case)
    if (unparsed !== undefined) {
      const { file, line, message } = unparsed
      throw new TurtleError('SYNC_DRIFT', `${file}:${line}: ${message}`, {
        hint: 'Fix the ts at that line first: turtle sync --check lists each ts that does not parse',
        data: { case: options.case, file, line },
      })
    }
    throw new TurtleError('CASE_NOT_FOUND', `no ts declares test.case('${options.case}')`, {
      hint: 'Translate its md into a ts first: turtle sync --check lists each case and its ts',
      data: { case: options.case },
    })
  }

  // Before anything starts: a device that is not online, that another tool holds, or in another
  // language than the cases, fails the run later, with an error that says none of it
  const { assertDevicesReady } = await import('./doctor.ts')
  const serials = await assertDevicesReady(config, options.project, { adb, driver })
  const info: RunInfo = { turtle: { version, ...turtleGit() }, apps: {} }
  for (const [name, serial] of Object.entries(serials)) {
    const bundleId = config.projects.find((each) => each.name === name)!.use.bundleId
    // adb that fails here fails the run as well, which says so itself
    const app = await installed(adb ?? realAdb, serial, bundleId).catch(() => undefined)
    if (app !== undefined) info.apps[name] = app
  }

  const states = Object.fromEntries([...found].map(([id, { state }]) => [id, state]))
  const runDir = runDirectory(config.metadata.turtle.runs)
  writeFileSync(join(runDir, 'sync.json'), `${JSON.stringify(states, null, 2)}\n`)
  const env: Record<string, string> = {
    MOBILEWRIGHT_DISABLE_TELEMETRY: '1',
    TURTLE_RUN_DIR: runDir,
    TURTLE_EVIDENCE: evidence,
    TURTLE_RUN_INFO: JSON.stringify(info),
  }
  if (toStep !== undefined) env.TURTLE_TO_STEP = toStep

  const exitCode = launch(args, env, json)
  const report = join(runDir, 'run.json')
  // A Playwright that never got to the reporter, as one that cannot load the config: its exit code
  if (!existsSync(report)) {
    if (exitCode === 0) return { runDir }
    throw new TurtleError('ASSERTION_FAILED', `playwright test exited with ${exitCode}`, {
      hint: "Playwright's output says which test failed, and why",
      data: { runDir },
    })
  }
  const record = JSON.parse(readFileSync(report, 'utf8')) as RunRecord
  const data = summary(record)
  if (record.exitCode !== 0) throw failed(record, data, cwd)
  return data
}
