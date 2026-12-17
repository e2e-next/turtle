// turtle run (A§6.6): the selection as Playwright's command line, and Playwright's test runner in a
// process of its own, on the turtle.config.ts here, which is itself the Playwright config (A§4.12).
// turtle's reporter reports the run, and its run.json says how the run ends (A§7.7). The monitor
// of the directory shows the run as it goes: one is started where there is none (run-monitor).
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join, matchesGlob, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseCase } from './case/load.ts'
import { type Adb, adb as realAdb, installed } from './engine/android.ts'
import { type Exec, exec as realExec, appVersion as iosAppVersion } from './engine/ios-app.ts'
import { appVersion as phoneAppVersion } from './engine/ios-device.ts'
import type { Driver } from './engine/mobilewright.ts'
import { type ErrorCode, EXIT_CODES, TurtleError } from './errors.ts'
import { loadConfig } from './load-config.ts'
import { appendEvent } from './report/events.ts'
import type { RunError, RunRecord } from './report/reporter.ts'
import type { Category } from './report/triage.ts'
import { freePort } from './session/mobilecli.ts'
import type { Holder } from './settings.ts'
import { version } from './version.ts'

/** turtle run's options, by the names of its flags */
export interface RunOptions {
  case?: string
  tags?: string
  all?: boolean
  /** A file of the paths an App change touched, a line each, or - for stdin: P0 and the cases the
   *  affected map of turtle.config.ts gives them */
  affected?: string
  project?: string
  /** How many devices the cases run on at once, a worker each: 1 by default */
  workers?: string
  /** mobilecli's id of the one device to run on, of each project's online ones: else the first
   *  listed (device-selection) */
  device?: string
  'to-step'?: string
  'stop-at-failure'?: boolean
  /** -s: the session whose transcript gets the run */
  session?: string
  /** all, the default: every step's evidence and each case's path.md; failures: the failed steps' */
  evidence?: string
}

/** What ran a run, which the workers and the reporter get as TURTLE_RUN_INFO: turtle, by its
 *  commit, and the App of each Android project and each iOS simulator's, as the device has it when
 *  the run starts */
export interface RunInfo {
  /** sha and dirty are null where turtle is not in a git checkout, as a package from npm */
  turtle: { version: string; sha: string | null; dirty: boolean | null }
  /** versionCode is a number on Android, CFBundleVersion as written on iOS (ios-app-snapshot) */
  apps: Record<string, { versionName: string; versionCode: number | string }>
  /** The name of each device the run takes, by its id, as mobilecli lists it: a simulator's udid
   *  says nothing to a person, iPhone 16 does (ios-ai-triage) */
  devices?: Record<string, string>
}

/** How turtle run picked the cases, which the reporter gets as TURTLE_SELECTION: by --affected,
 *  the tags its paths came to, p0 first, and the paths that no glob of the affected map matched */
export interface Selection {
  affected: { tags: string[]; unmatched: string[] }
}

/** The devices turtle run found for the run, as a JSON array of their ids, which the run's setup
 *  readies the tunnels of (stage 2) */
export const RUN_DEVICES = 'TURTLE_DEVICES'

/** Those of them that are Android's, as a JSON array of { project, id, serial }: the run's setup
 *  points their proxies at their tunnels (net-no-app-change) */
export const RUN_ANDROID = 'TURTLE_ANDROID_DEVICES'

/** --device, for defineConfig: each project's deviceId (device-selection) */
export const RUN_DEVICE = 'TURTLE_DEVICE'

/** --stop-at-failure, for test.case: a flaky case does not run again then (stage 2) */
export const STOP_AT_FAILURE = 'TURTLE_STOP_AT_FAILURE'

/** -s, for the settings fixture: the session the run is in, a Holder as JSON, which keeps what its
 *  cases set, over its own settings (run-in-session-own-settings, settings-mid-case) */
export const RUN_SESSION = 'TURTLE_RUN_SESSION'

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

/** Playwright's --grep for the tests with any of the tags. Playwright greps a line of the project,
 *  the file, the title and the tags, space separated: a tag is a word of its own there, so that p1
 *  is not p10 */
const tagGrep = (tags: readonly string[]): string =>
  `(?<!\\S)@(?:${tags.map(literal).join('|')})(?!\\S)`

/** --affected's paths: a line each, from the file, or from stdin for -. A blank line is none */
function affectedPaths(file: string, cwd: string, stdin: () => string): string[] {
  let text: string
  try {
    text = file === '-' ? stdin() : readFileSync(resolve(cwd, file), 'utf8')
  } catch (error) {
    throw new TurtleError('USAGE', `--affected cannot read ${file}: ${(error as Error).message}`, {
      hint: 'git diff --name-only main...HEAD | turtle run --affected - reads the paths from stdin',
    })
  }
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
}

/** The projects the cases the run selects run on, as Playwright collects them: each project of a
 *  case's that has a ts of it to run, its own or the shared one, as sync finds them, the md's
 *  devices with it. --case's id, the cases whose md has one of `tags`, or every case; one whose md
 *  turtle cannot read the tags of, any (ios-doctor-run-checks) */
function casesProjects(
  cases: string,
  found: ReadonlyMap<string, { projects: Record<string, { ts: string | null }> }>,
  selected: { case?: string; tags?: readonly string[] },
): Set<string> {
  const on = new Set<string>()
  for (const [id, { projects }] of found) {
    if (selected.case !== undefined && id !== selected.case) continue
    const { tags } = selected
    if (tags !== undefined) {
      let mdTags: string[] | null | undefined
      try {
        mdTags = parseCase(readFileSync(join(cases, `${id}.md`), 'utf8')).tags
      } catch {
        // No md, or one that does not parse: tags turtle cannot read
      }
      if (mdTags !== undefined && !(mdTags ?? []).some((tag) => tags.includes(tag))) continue
    }
    for (const [name, { ts }] of Object.entries(projects)) if (ts !== null) on.add(name)
  }
  return on
}

/** The tags that the paths come to by the affected map: p0, which --affected always runs, then the
 *  tags of each glob a path matches. And the paths no glob matches, for a person to map */
export function affectedTags(
  paths: readonly string[],
  map: Record<string, string[]>,
): Selection['affected'] {
  const tags = new Set(['p0'])
  const unmatched: string[] = []
  for (const path of paths) {
    const globs = Object.keys(map).filter((glob) => matchesGlob(path, glob))
    if (globs.length === 0) unmatched.push(path)
    for (const glob of globs) for (const tag of map[glob]!) tags.add(tag)
  }
  return { tags: [...tags], unmatched }
}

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
    /** In quarantine: it counts in no exit code (stage 2) */
    quarantined: boolean
  }[]
  /** The cases whose ts is behind their md (AC 11) */
  tsBehindMd: string[]
  /** Failures outside every case */
  errors: RunError[]
  exitCode: number
  /** How the cases were picked, where it was --affected */
  selection: Selection | null
}

function summary(run: RunRecord): RunSummary {
  return {
    runDir: run.runDir,
    trace: join(run.runDir, 'trace.md'),
    totals: run.totals,
    failures: run.cases.flatMap(({ id, project, status, failure, quarantined }) =>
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
              quarantined: !!quarantined,
            },
          ],
    ),
    tsBehindMd: run.cases.filter(({ tsBehindMd }) => tsBehindMd).map(({ id }) => id),
    errors: run.errors,
    exitCode: run.exitCode,
    selection: run.selection,
  }
}

/** A run that did not pass, at a glance: each case that failed and where. Exit code 4 has the code
 *  that made it 4, the environment's or APP_CRASHED: a failure's outside every case, or the one
 *  triage gave a case's failure. Any other is ASSERTION_FAILED, with run.json's exit code, since 3,
 *  a case that timed out, has no code (A§7.7) */
function failed(run: RunRecord, data: RunSummary, cwd: string): TurtleError {
  const where = data.failures.map(
    ({ id, step, timedOut, quarantined }) =>
      `${id} ${step === null ? 'outside its steps' : `step ${step}`}${timedOut ? ' (timed out)' : ''}` +
      (quarantined ? ' (quarantined)' : ''),
  )
  const [error] = run.errors
  const message =
    where.length > 0
      ? `${where.length} of ${run.cases.length} cases failed: ${where.join(', ')}`
      : `the run failed outside its cases: ${error?.message ?? 'Playwright stopped it'}`
  // A case in quarantine counts in no exit code, and gives it no code either (stage 2)
  const counted = run.cases.filter(({ quarantined }) => !quarantined)
  const made = [
    ...run.errors.map(({ code }) => code),
    ...counted.map(({ failure }) => failure?.triage.code ?? null),
    ...counted.map(({ failure }) => failure?.code ?? null),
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
 *  throws it as its data. `adb` and `driver` reach the devices, as the CLI's do, and `stdin` is
 *  what --affected - reads. `monitor` resolves with the address of the directory's monitor, which
 *  it starts where there is none: without it, as in a test, the run has none */
export async function run(
  options: RunOptions,
  {
    launch,
    json,
    cwd,
    adb,
    driver,
    stdin = () => readFileSync(0, 'utf8'),
    monitor,
    exec = realExec,
  }: {
    launch: Launch
    json: boolean
    cwd: string
    adb?: Adb
    driver?: () => Driver
    /** What runs simctl, for an iOS simulator's App, unless a test fakes it */
    exec?: Exec
    stdin?: () => string
    monitor?: (cwd: string) => Promise<string>
  },
): Promise<RunSummary | { runDir: string }> {
  const selected = [
    options.case !== undefined,
    options.tags !== undefined,
    options.affected !== undefined,
    options.all === true,
  ]
  if (selected.filter(Boolean).length !== 1) {
    throw new TurtleError(
      'USAGE',
      'turtle run takes one of --case <id>, --tags a,b, --affected <file> or --all',
      { hint: 'turtle run --all runs every case' },
    )
  }
  const toStep = options['to-step']
  if (toStep !== undefined && !/^[1-9]\d*$/.test(toStep)) {
    throw new TurtleError('USAGE', `--to-step takes a step number, not ${toStep}`)
  }
  const workers = options.workers
  if (workers !== undefined && !/^[1-9]\d*$/.test(workers)) {
    throw new TurtleError('USAGE', `--workers takes a number of devices, not ${workers}`, {
      hint: 'turtle run --all --workers 2 runs the cases on two devices at once',
    })
  }
  const { device } = options
  if (device !== undefined && workers !== undefined && workers !== '1') {
    throw new TurtleError(
      'USAGE',
      `--device runs on one device, and --workers ${workers} on more`,
      {
        hint: 'Leave out --workers with --device, or --device with --workers',
      },
    )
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
  const paths =
    options.affected === undefined ? undefined : affectedPaths(options.affected, cwd, stdin)

  const args = ['test', '-c', join(cwd, 'turtle.config.ts')]
  if (options.case !== undefined) {
    // Playwright greps a line of the project, the file, the title and the tags. A word of its own,
    // so that APP-NAV-001 is neither APP-NAV-0012 nor the file APP-NAV-001.test.ts
    args.push('--grep', `(?<!\\S)${literal(options.case)}(?!\\S)`)
  }
  if (tags !== undefined) args.push('--grep', tagGrep(tags))
  if (options.project !== undefined) args.push('--project', options.project)
  if (options['stop-at-failure']) args.push('-x', '--retries=0')

  const config = await loadConfig(cwd)
  let selection: Selection | null = null
  if (paths !== undefined) {
    selection = { affected: affectedTags(paths, config.metadata.turtle.affected ?? {}) }
    args.push('--grep', tagGrep(selection.affected.tags))
  }
  // As the files are when the run starts: the reporter marks a case whose ts is behind its md, and
  // runs it all the same. sync reads ts with Babel, which only this command waits for
  const { syncStates, unparsedTs } = await import('./case/sync.ts')
  const found = await syncStates(cwd)
  // Playwright finds no test for an md not translated yet, and fails with 1, as a failed case would
  const entry = options.case === undefined ? undefined : found.get(options.case)
  // A ts that does not parse declares no case either: a ts to fix, as sync --check says, not one
  // to write
  const unparsedFirst = async (id: string) => {
    const unparsed = await unparsedTs(cwd, id)
    if (unparsed === undefined) return
    const { file, line, message } = unparsed
    throw new TurtleError('SYNC_DRIFT', `${file}:${line}: ${message}`, {
      hint: 'Fix the ts at that line first: turtle sync --check lists each ts that does not parse',
      data: { case: id, file, line },
    })
  }
  if (options.case !== undefined && (entry?.ts ?? null) === null) {
    await unparsedFirst(options.case)
    throw new TurtleError('CASE_NOT_FOUND', `no ts declares test.case('${options.case}')`, {
      hint: 'Translate its md into a ts first: turtle sync --check lists each case and its ts',
      data: { case: options.case },
    })
  }
  // One project of the config's: the ts it runs is its own, or the shared one, and none where the
  // md's devices leaves it out. Playwright would find no test, and fail with 1
  const { project } = options
  if (entry !== undefined && config.projects.some(({ name }) => name === project)) {
    const data = { case: options.case, project }
    const runsOn = entry.projects[project!]
    if (runsOn === undefined) {
      throw new TurtleError(
        'CASE_NOT_FOUND',
        `${options.case} does not run on ${project}: its md's devices names ` +
          Object.keys(entry.projects).join(', '),
        {
          hint: `Run it with --project ${Object.keys(entry.projects)[0]}, or add ${project} to the md's devices`,
          data,
        },
      )
    }
    if (runsOn.ts === null) {
      await unparsedFirst(options.case!)
      throw new TurtleError('CASE_NOT_FOUND', `${project} has no ts of ${options.case}`, {
        hint:
          `Translate it for ${project}: ${options.case}.test.ts, which every project runs, or ` +
          `${options.case}.${project}.test.ts, ${project}'s own. turtle sync --check says which`,
        data,
      })
    }
  }

  // Before anything starts: a quarantine.json the reporter cannot read would fail the run, and
  // its exit code, for no fault of the cases (stage 2)
  const { readQuarantine } = await import('./quarantine.ts')
  readQuarantine(cwd)
  // Before anything starts: a device that is not online, that another tool holds, or in another
  // language than the cases, fails the run later, with an error that says none of it
  // Those of the projects its cases run on alone: a project none of them runs on takes no device
  const names = config.projects.map(({ name }) => name)
  const on = casesProjects(config.metadata.turtle.cases, found, {
    ...(options.case !== undefined && { case: options.case }),
    ...((tags ?? selection?.affected.tags) !== undefined && {
      tags: tags ?? selection!.affected.tags,
    }),
  })
  const taken = names.filter((name) => on.has(name) && (options.project ?? name) === name)
  const { assertDevicesReady } = await import('./doctor.ts')
  const {
    android: devices,
    simulators,
    phones,
    names: deviceNames,
  } = await assertDevicesReady(config, taken, { adb, driver, exec }, Number(workers ?? 1), device)
  // Mobilewright's pool has a slot a worker, bound to the device it took first and to that
  // device's platform: an iOS case would wait on a slot an Android device holds till the pool's
  // timeout. Each platform the run takes has --workers of its own, its cases beside the other's
  // (ios-doctor-run-checks)
  const platforms = new Set(
    config.projects
      .filter(({ name }) => taken.includes(name))
      .map(({ use }) => use.platform)
      .filter((platform) => platform === 'android' || platform === 'ios'),
  )
  const atOnce = Number(workers ?? 1) * Math.max(platforms.size, 1)
  if (workers !== undefined || atOnce > 1) args.push('--workers', String(atOnce))
  const androidIds = Object.values(devices)
    .flat()
    .map(({ id }) => id)
  const info: RunInfo = {
    turtle: { version, ...turtleGit() },
    apps: {},
    devices: deviceNames,
  }
  /** The project's App on each device, by its id there: one of them, or none where none was read */
  const keepApp = (name: string, apps: Map<string, RunInfo['apps'][string]>) => {
    // run.json has one App a project: its devices have to have the same (stage 2)
    const said = (app: RunInfo['apps'][string]) =>
      app.versionName === '' ? 'none' : `${app.versionName} (${app.versionCode})`
    if (new Set([...apps.values()].map(said)).size > 1) {
      throw new TurtleError(
        'DEVICE_NOT_READY',
        `the devices of project ${name} have different Apps: ` +
          [...apps].map(([serial, app]) => `${serial} ${said(app)}`).join(', '),
        {
          hint: 'Install the same build on each of them: a run reports one App a project',
          data: { project: name, apps: Object.fromEntries(apps) },
        },
      )
    }
    const [app] = apps.values()
    if (app !== undefined) info.apps[name] = app
  }
  for (const [name, found] of Object.entries(devices)) {
    const bundleId = config.projects.find((each) => each.name === name)!.use.bundleId
    const apps = new Map<string, RunInfo['apps'][string]>()
    for (const { serial } of found) {
      // adb that fails here fails the run as well, which says so itself
      const app = await installed(adb ?? realAdb, serial, bundleId).catch(() => undefined)
      if (app !== undefined) apps.set(serial, app)
    }
    keepApp(name, apps)
  }
  // An iOS App, as its Info.plist says on a simulator (ios-app-snapshot), as devicectl does on a real
  // iPhone
  for (const [name, udids] of Object.entries(simulators)) {
    const bundleId = config.projects.find((each) => each.name === name)!.use.bundleId
    const apps = new Map<string, RunInfo['apps'][string]>()
    const read = async (version: typeof iosAppVersion, udid: string) => {
      // One not installed, the run says so as it launches the App
      const app = await version(exec, udid, bundleId).catch(() => undefined)
      if (app !== undefined) {
        apps.set(udid, { versionName: app.versionName, versionCode: app.versionCode })
      }
    }
    for (const udid of udids) await read(iosAppVersion, udid)
    for (const udid of phones[name]!) await read(phoneAppVersion, udid)
    keepApp(name, apps)
  }
  // The run's devices, Android's and the simulators', each through a tunnel of its own
  const ids = [...androidIds, ...Object.values(simulators).flat()]
  // Before anything starts as well: devices at once on one tunnel would each get the other's rules,
  // state and requests (per-device-tunnel)
  const { assertOwnTunnels } = await import('./net.ts')
  await assertOwnTunnels(config.metadata.turtle.net, ids, { cwd, workers: atOnce })

  // A mobilecli server of the run's own, which Mobilewright's device pool starts on this port and
  // stops as the run ends: one another run or a session started, and stops, is not this run's to
  // use (concurrent-turtles). Before the run's directory, so that one with no port leaves none
  const port = await freePort()
  // Each project's: the ts it runs, its own or the shared one, has a lock of its own
  const states = Object.fromEntries(
    [...found].map(([id, { projects }]) => [
      id,
      Object.fromEntries(Object.entries(projects).map(([name, { state }]) => [name, state])),
    ]),
  )
  const runDir = runDirectory(config.metadata.turtle.runs)
  writeFileSync(join(runDir, 'sync.json'), `${JSON.stringify(states, null, 2)}\n`)
  // The run's first event, with this process, which is there for as long as the run is
  appendEvent(runDir, { type: 'run-start', pid: process.pid, options: { ...options } })
  // On stderr, as stdout may be the JSON envelope's. A monitor that does not start takes nothing
  // from the run
  if (monitor !== undefined) {
    try {
      process.stderr.write(`turtle: the run is live at ${await monitor(cwd)}\n`)
    } catch (error) {
      process.stderr.write(`turtle: no monitor for the run: ${(error as Error).message}\n`)
    }
  }
  const env: Record<string, string> = {
    MOBILEWRIGHT_DISABLE_TELEMETRY: '1',
    TURTLE_RUN_DIR: runDir,
    TURTLE_EVIDENCE: evidence,
    TURTLE_RUN_INFO: JSON.stringify(info),
    // The run's setup readies the tunnels of these devices alone (stage 2)
    [RUN_DEVICES]: JSON.stringify(ids),
    [RUN_ANDROID]: JSON.stringify(
      Object.entries(devices).flatMap(([project, found]) =>
        found.map((each) => ({ project, ...each })),
      ),
    ),
  }
  env.TURTLE_MOBILECLI_PORT = String(port)
  if (device !== undefined) env[RUN_DEVICE] = device
  if (options.session !== undefined) {
    env[RUN_SESSION] = JSON.stringify({ session: options.session, cwd } satisfies Holder)
  }
  if (toStep !== undefined) env.TURTLE_TO_STEP = toStep
  // Playwright's --retries=0 is the project's: a flaky case's own group would run it again
  if (options['stop-at-failure']) env[STOP_AT_FAILURE] = '1'
  if (selection !== null) env.TURTLE_SELECTION = JSON.stringify(selection)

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
  // Each case's history, but of a run that did not run its cases through (stage 2). A history
  // that cannot be kept takes nothing from the run: its result is what this command ends with
  if (toStep === undefined && !options['stop-at-failure']) {
    const { updateStats } = await import('./stats.ts')
    const { runs, stats } = config.metadata.turtle
    try {
      updateStats(runs, record, stats?.window)
    } catch (error) {
      process.stderr.write(`turtle: runs/stats.json not brought up to date: ${String(error)}\n`)
    }
  }
  const data = summary(record)
  if (record.exitCode !== 0) throw failed(record, data, cwd)
  return data
}
