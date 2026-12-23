// test.case, step and the fixtures (A§4.3, §6.2): what a case file imports. Playwright runs the
// case; turtle takes the title, the tags and each step's sentence from its md, and hands the case
// the façade in place of Mobilewright's screen and device. Under turtle run, each case leaves its
// evidence in the run's directory.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import type { App as MwApp, Device as MwDevice, Screen as MwScreen } from '@mobilewright/core'
import { agentAct } from './ai/act.ts'
import { type AiStep, inStep } from './ai/step.ts'
import { recordCase } from './ca-trust.ts'
import { type ParsedCase, readCase } from './case/load.ts'
import type { SyncState } from './case/sync.ts'
import { FLAKY_RETRIES, type TurtleMetadata } from './config.ts'
import {
  adb,
  type App,
  type AppTarget,
  appLog,
  type Device,
  deviceType as typeOf,
  onAgentCheckFailure,
  test as mobilewright,
  type Screen,
  serialOf,
  unwrap,
  wrap,
  wrapApp,
} from './engine/index.ts'
import { TurtleError } from './errors.ts'
import { CaseEvidence, type Entry, type StepSources } from './evidence.ts'
import { none } from './executor.ts'
import { loadInterrupts } from './interrupts.ts'
import { appLog as iosAppLog, exec, type LaunchWith, localeArguments } from './engine/ios-app.ts'
import { executableOf } from './engine/ios-device.ts'
import {
  iosLaunchEnvironment,
  notSetOnIos,
  type Settings,
  settingsMessage,
  settingsProblems,
} from './settings.ts'
import { cutSince, forwardFile, launchedWithAddress } from './forward.ts'
import { type Kept, logHere, phoneAppLog } from './phone-log.ts'
import { mobilecliBinary } from './engine/mobilewright.ts'
import { type CaseNet, deviceTunnel, type Net, nothingSince, openNet } from './net.ts'
import { CABLE_WAS_OUT, phoneProxy, proxyLaunch, renewProxy } from './proxy.ts'
import type { PathInfo } from './report/path.ts'
import { RUN_DEVICES, RUN_SESSION, type RunInfo, STOP_AT_FAILURE } from './run.ts'
import { runSettings, sessionOf } from './session/settings.ts'
import { sessionDir } from './session/state.ts'
import { NOTHING_CAME } from './wifi-proxy.ts'

/** step(n, fn): step n of the md */
export type Step = (n: number, fn: () => Promise<void>) => Promise<void>

/** What a case takes: the façade and turtle's own, and nothing of Mobilewright's (A§6.2) */
export interface CaseFixtures {
  screen: Screen
  device: Device
  app: App
  /** Titled with the md's sentence. A case does everything in its steps: past --to-step, a step
   *  returns without running */
  step: Step
  /** The App's registry, installed already. except() turns entries off, for a case about one */
  interrupts: { except(...names: string[]): void }
  /** The tunnel turtle.config.ts names, with the scenario of the md's network: applied: undefined
   *  with neither. Whatever the case does to the rules is undone as it ends, pass or fail */
  net: Net | undefined
  /** The runtime AI (A§4.10): act does a step by its goal, from the replay cache, else live by the
   *  executor turtle.config.ts names, held to its budget. explore takes an executor this version
   *  does not have */
  agent: {
    act(goal: string, opts?: { budget?: { actions?: number; timeoutMs?: number } }): Promise<void>
    explore(goal: string): Promise<unknown>
  }
}

export type CaseFunction = (fixtures: CaseFixtures) => Promise<void>

/** The annotation with the case id, by which the fixtures and the report find the md */
export const CASE = 'turtle.case'
/** The annotation that says where --to-step stopped the case */
const TO_STEP = 'turtle.to-step'

/** Playwright's test(title, details, body), as test.case calls it */
export type Declare = (
  title: string,
  details: { tag: string[]; annotation: { type: string; description: string } },
  body: CaseFunction,
) => void

/** How a case whose md has the tag flaky is declared (stage 2): in a group of its own, Playwright's
 *  describe with no title, which has its retries */
export interface Flaky {
  describe: ((body: () => void) => void) & { configure(options: { retries: number }): void }
  retries: number
}

/** test.case on Playwright's test(): the md is read as Playwright collects the tests, and `fn` goes
 *  to Playwright as it is, since Playwright reads the fixtures a case takes off its parameters. A
 *  flaky one runs again after it fails, as `flaky` says; no other does */
export function declareCase(
  declare: Declare,
  dir: string | undefined,
  id: string,
  fn: CaseFunction,
  flaky?: Flaky,
): void {
  const { title, tags } = readCase(dir, id)
  const details = {
    tag: (tags ?? []).map((tag) => `@${tag}`),
    annotation: { type: CASE, description: id },
  }
  const name = title === null ? id : `${id} ${title}`
  if (flaky === undefined || flaky.retries === 0 || !(tags ?? []).includes('flaky')) {
    declare(name, details, fn)
    return
  }
  flaky.describe(() => {
    flaky.describe.configure({ retries: flaky.retries })
    declare(name, details, fn)
  })
}

/** The id test.case recorded on a test */
export function caseIdOf(annotations: readonly { type: string; description?: string }[]): string {
  const id = annotations.find(({ type }) => type === CASE)?.description
  if (id === undefined) {
    throw new TurtleError('CASE_NOT_FOUND', 'this test has no md: test.case did not declare it')
  }
  return id
}

/** What step() works with */
export interface StepContext {
  id: string
  md: ParsedCase
  /** The hook, which is stopped once the case's timeout or the run's end has cut it short: no step
   *  starts then */
  hook: { resetStep(): void; stopped?: Error }
  /** TURTLE_TO_STEP, which turtle run sets from --to-step */
  toStep: string | undefined
  /** The test's, which get one saying where --to-step stopped it */
  annotations: { type: string; description?: string }[]
  /** Playwright's test.step */
  run: (title: string, body: () => Promise<void>) => Promise<void>
  /** As a step that runs starts: the net fixture counts the step's requests from there */
  begin?: () => Promise<void>
  /** Runs a step that runs as its evidence records it: none when the run keeps no evidence */
  recordStep?: (n: number, body: () => Promise<void>) => Promise<void>
  /** Hands the evidence the error of step n, which the md does not have: none without evidence */
  failed?: (error: TurtleError, n: number) => void
}

export function createStep({
  id,
  md,
  hook,
  toStep,
  annotations,
  run,
  begin,
  recordStep,
  failed,
}: StepContext): Step {
  const count = md.steps.length
  return async (n, fn) => {
    if (hook.stopped !== undefined) throw hook.stopped
    const action = md.steps[n - 1]?.action
    if (action === undefined) {
      const error = new TurtleError('STEP_MISMATCH', `${id}.md has no step ${n}`, {
        hint: `step(n) takes the number the md gives the step: 1 to ${count}`,
        data: { case: id, step: n, steps: count },
      })
      // Outside every step recorded: the evidence makes it step n's failure itself
      failed?.(error, n)
      throw error
    }
    // After the check, so that --to-step does not hide a step the md does not have
    if (toStep !== undefined && n > Number(toStep)) {
      if (!annotations.some(({ type }) => type === TO_STEP)) {
        annotations.push({ type: TO_STEP, description: `stopped after step ${toStep} of ${count}` })
      }
      return
    }
    hook.resetStep()
    const body = async () => {
      await begin?.()
      await run(`${n}. ${action}`, fn)
    }
    await (recordStep === undefined ? body() : recordStep(n, body))
  }
}

/** Ends the step still under way as the case did: its body, which Playwright leaves running, reads
 *  the device no more */
export async function stopStep(
  status: string | undefined,
  hook: { stop(error: Error): void },
  evidence: { cut(): Promise<void> } | undefined,
): Promise<void> {
  // Recorded here, while the device and the tunnel are still there: the teardown of either would
  // end the step first, with its own error. It stops reading the device first, which the teardown
  // needs for Mobilewright's screenshot
  if (status === 'timedOut') {
    hook.stop(new Error("the case's timeout cut this step short"))
    await evidence?.cut()
  }
  // As by a Ctrl-C, which has the device's proxy put back at once: what the step did then would go
  // past the tunnel
  if (status === 'interrupted') hook.stop(new Error('the run was stopped as this step ran'))
}

/** The evidence of the case running in this worker, which runs one case at a time */
let recording: CaseEvidence | undefined

/** Does a fixture's work, outside every step: a TurtleError it throws goes to the evidence, if the
 *  run keeps one, with its code, which Playwright drops as it hands the error on as text */
export async function outsideSteps<T>(
  evidence: CaseEvidence | undefined,
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work()
  } catch (error) {
    evidence?.failed(error)
    throw error
  }
}

/** What the hook and expect log as a case runs, for its step under way: nothing when the run keeps
 *  no evidence */
export function logToStep(entry: Entry): void {
  recording?.record(entry)
}

/** On the executor socket: act through the replay cache and the command executor, explore
 *  through none, which has none */
export const agent: CaseFixtures['agent'] = {
  act: (goal, opts) => agentAct(goal, opts),
  explore: (goal) => none.explore(goal),
}

/** Mobilewright's device behind the façade's members: what the device fixture hands on.
 *  Mobilewright's own screen fixture depends on device too, so it gets this in its place, and calls
 *  device.screen and device.startRecording on it, which go to Mobilewright's device */
export function facadeFirst<T extends object>(facade: object, device: T): T {
  return new Proxy(device, {
    get(target, key) {
      if (Object.hasOwn(facade, key)) return (facade as Record<PropertyKey, unknown>)[key]
      const value: unknown = Reflect.get(target, key)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

/** The device fixture: the façade first, on Mobilewright's device, and off its driver once the case
 *  is done, as a run's driver goes on to the worker's next case (concurrent-turtles) */
export async function deviceFixture(
  { device }: { device: MwDevice },
  use: (device: MwDevice) => Promise<void>,
): Promise<void> {
  await use(facadeFirst(wrap({ device }).device, device))
  unwrap(device.driver)
}

/** The App of the project a test runs in: the bundleId of its use, the launchActivity turtle keeps,
 *  and the snapshots */
export function launchTarget(
  turtle: TurtleMetadata,
  project: string,
  bundleId: string | undefined,
  /** The case's settings: on iOS, timeZone is the App's TZ */
  settings: Settings | null = null,
  /** On an iOS simulator, what sends the App's requests through its own tunnel (proxyLaunch) */
  proxy: LaunchWith = {},
): AppTarget {
  if (bundleId === undefined) {
    throw new TurtleError('CONFIG_INVALID', `project ${project} has no bundleId`, {
      hint: 'Each project in turtle.config.ts names the bundleId of its App',
    })
  }
  const { launchActivity, appPath, locale } = turtle.projects[project] ?? {}
  // On iOS, the App alone in the cases' language and zone, which Android checks
  const launchEnvironment = {
    ...(settings !== null && iosLaunchEnvironment(settings)),
    ...proxy.environment,
  }
  const launchArguments = [
    ...(locale === undefined ? [] : localeArguments(locale)),
    ...(proxy.arguments ?? []),
  ]
  return {
    bundleId,
    launchActivity,
    ...(appPath !== undefined && { appPath }),
    snapshots: turtle.snapshots,
    ...(launchArguments.length > 0 && { launchArguments }),
    ...(Object.keys(launchEnvironment).length > 0 && { launchEnvironment }),
  }
}

/** On an iOS simulator, what sends the App's requests through the simulator's own tunnel, each
 *  launch; nothing elsewhere, or without a tunnel (ios-net-simulator) */
async function simulatorProxy(
  device: Parameters<typeof typeOf>[0],
  net: TurtleMetadata['net'],
): Promise<LaunchWith> {
  const { id, platform } = wrap({ device }).device.info()
  return platform === 'ios' && typeOf(device) === 'simulator' ? proxyLaunch(net, id, exec) : {}
}

/** On a real iPhone, what each launch takes for the App's requests to go through the project's
 *  tunnel (ios-real-device): by the forward of the session the run is in, which the App goes on with
 *  after the run, else by this worker's. undefined elsewhere, or without a tunnel */
function phoneWay(
  device: Parameters<typeof typeOf>[0],
  net: TurtleMetadata['net'],
): (() => Promise<string[]>) | undefined {
  const { id, platform } = wrap({ device }).device.info()
  if (platform !== 'ios' || typeOf(device) !== 'real' || net === false) return undefined
  const session = sessionOf(process.env[RUN_SESSION], id)
  const file = session && forwardFile(sessionDir(session.cwd, session.id))
  return async () =>
    phoneProxy(await deviceTunnel(net, { id, platform, type: 'real' }), id, exec, file)
}

/** What this worker heard of the App on a real iPhone, from the first case on it to the last, by the
 *  device: iOS keeps none of it to read later (ios-real-device) */
const heard = new Map<string, { entries: readonly Kept[]; exe: string }>()

/** Whether this worker said that tunnel had no request of a case on a real iPhone: once is enough */
let saidQuiet = false

/** Listens to it, where the case is on a real iPhone */
async function listenTo(device: Parameters<typeof typeOf>[0], bundleId: string | undefined) {
  const { id, platform } = wrap({ device }).device.info()
  if (platform !== 'ios' || typeOf(device) !== 'real' || heard.has(id)) return
  const exe = await executableOf(exec, id, bundleId!)
  heard.set(id, { entries: logHere(mobilecliBinary(), id, exe).entries, exe })
}

/** A case's timeout with `ms` more, for an AI call it waits on: 0, which Playwright reads as no
 *  timeout at all, stays 0 */
export const extendedTimeout = (current: number, ms: number): number =>
  current === 0 ? 0 : current + ms

/** What path.md says of a case besides its steps, from what turtle run left for the run: the
 *  sync state of each case as it started, and TURTLE_RUN_INFO. Paths are from `root`, the
 *  directory of turtle.config.ts */
export function pathInfo(
  runDir: string,
  root: string,
  { id, project, ts }: { id: string; project: string; ts: string | undefined },
): PathInfo {
  const syncFile = join(runDir, 'sync.json')
  const states: Record<string, Record<string, SyncState>> = existsSync(syncFile)
    ? JSON.parse(readFileSync(syncFile, 'utf8'))
    : {}
  const info = process.env.TURTLE_RUN_INFO
  const { turtle, apps }: Partial<RunInfo> = info === undefined ? {} : JSON.parse(info)
  return {
    md: relative(root, join(process.env.TURTLE_CASES_DIR ?? join(root, 'cases'), `${id}.md`)),
    ts: ts === undefined ? null : relative(root, ts),
    sync: states[id]?.[project] ?? null,
    app: apps?.[project] ?? null,
    turtle: turtle ?? null,
  }
}

/** The fixtures as turtle makes them: net is a case's, which its steps mark, and the evidence is
 *  turtle's alone */
type Fixtures = Omit<CaseFixtures, 'screen' | 'device' | 'net'> & {
  net: CaseNet | undefined
  /** None when the case does not run under turtle run, which names no directory for it */
  evidence: CaseEvidence | undefined
  /** The device settings of the md's settings:, set before the case and put back after (iter-1) */
  settings: void
}

/** Playwright with them, which a test of their own puts a fake device under */
export const playwright = mobilewright.extend<Fixtures>({
  // The first of turtle's own: set up before the others, so torn down after them, when the rules
  // are back and Mobilewright's screen fixture has taken its screenshot of a failure
  evidence: [
    async ({}, use, testInfo) => {
      const runDir = process.env.TURTLE_RUN_DIR
      if (runDir === undefined) return use(undefined)
      const id = caseIdOf(testInfo.annotations)
      const project = testInfo.project.name
      const md = readCase(process.env.TURTLE_CASES_DIR, id)
      const all =
        process.env.TURTLE_EVIDENCE === 'failures'
          ? undefined
          : pathInfo(runDir, dirname(testInfo.config.configFile!), {
              id,
              project,
              // Not testInfo.file, which is turtle's own module, where test.case called Playwright:
              // the title path starts with the ts, from the project's testDir
              ts: join(testInfo.project.testDir, testInfo.titlePath[0]!),
            })
      // A retry's evidence beside the first try's, which a failure leaves for triage (stage 2)
      const retry = testInfo.retry === 0 ? [] : [`retry-${testInfo.retry}`]
      const dir = join(runDir, id, project, ...retry)
      const evidence = new CaseEvidence({ dir, id, project, md, all })
      recording = evidence
      // Mobilewright's device fixture connects after this one is set up
      onAgentCheckFailure((error) => evidence.failed(error))
      await use(evidence)
      onAgentCheckFailure(undefined)
      recording = undefined
      const shot = testInfo.attachments.find(({ name }) => name === 'screenshot-on-failure')
      evidence.end({
        passed: testInfo.status === 'passed',
        error: testInfo.errors[0],
        screenshot: shot?.body,
      })
    },
    { auto: true },
  ],
  device: deviceFixture,
  // On Mobilewright's screen fixture, which keeps its screenshot of a failure. Its type is
  // Mobilewright's screen, where a case gets the façade: test.case declares that
  screen: async ({ screen: _mobilewright, device }, use) => {
    await use(wrap({ device }).screen as unknown as MwScreen)
  },
  // In place of Mobilewright's app, whose type it has besides: a case gets the façade's alone, as
  // test.case declares
  app: async ({ device, bundleId, evidence }, use, testInfo) => {
    const { turtle } = testInfo.config.metadata
    // The case's settings, which the settings fixture checks: on iOS its time zone is the App's own,
    // which its launch takes
    const { settings } = readCase(process.env.TURTLE_CASES_DIR, caseIdOf(testInfo.annotations))
    const right = settings !== null && settingsProblems(settings).length === 0
    const target = launchTarget(
      turtle,
      testInfo.project.name,
      bundleId,
      right ? (settings as Settings) : null,
      await simulatorProxy(device, turtle.net),
    )
    const proxy = phoneWay(device, turtle.net)
    // Before it starts
    await outsideSteps(evidence, () => listenTo(device, bundleId))
    await use(wrapApp(device, target, adb, { proxy }) as App & MwApp)
  },
  interrupts: [
    async ({ device, evidence }, use, testInfo) => {
      const { hook } = wrap({ device })
      const { interrupts } = testInfo.config.metadata.turtle
      const { platform } = testInfo.project.use as { platform?: 'android' | 'ios' }
      hook.install(await outsideSteps(evidence, () => loadInterrupts(interrupts, platform)))
      await use({ except: (...names) => hook.except(...names) })
    },
    { auto: true },
  ],
  net: [
    async ({ device, evidence }, use, testInfo) => {
      const id = caseIdOf(testInfo.annotations)
      const { network } = readCase(process.env.TURTLE_CASES_DIR, id)
      // network: is relative to turtle.config.ts
      const root = dirname(testInfo.config.configFile!)
      const { net: config } = testInfo.config.metadata.turtle
      // On the tunnel of the device the pool gave this case: each has its own (per-device-tunnel)
      const { id: on, platform } = wrap({ device }).device.info()
      const type = typeOf(device)
      // A device that does not answer fails the case at its first step, which says so
      if (config && platform === 'android') {
        const again = await serialOf(adb, on)
          .then((serial) => renewProxy(adb, { id: on, serial }))
          .catch(() => false)
        if (again) console.warn(`turtle: ${CABLE_WAS_OUT}`)
      }
      const net = await outsideSteps(evidence, () =>
        openNet(config, network, { id, root, device: on, platform, type }),
      )
      await use(net)
      if (net && launchedWithAddress() && !saidQuiet) {
        saidQuiet = await nothingSince(net.adminUrl, net.since)
        // Playwright shows it with the case, passed or failed
        if (saidQuiet) console.warn(`turtle: ${NOTHING_CAME}`)
      }
      // What the case showed of the device and tunnel's CA, for doctor and device prepare
      if (net && config) await recordCase(config, net, on, process.env[RUN_DEVICES])
      // After a failure too: Playwright tears the fixtures down whatever the case did
      await outsideSteps(evidence, async () => net?.restore())
    },
    { auto: true },
  ],
  // After the net: torn down before it. Those a step sets with device.settings() as well, whether
  // the md has settings: or not (settings-mid-case). On an iOS simulator, the ones that are its
  // global defaults; its time zone the App's launch takes, and what iOS has none of is said
  settings: [
    async ({ device, evidence, net: _net }, use, testInfo) => {
      const { settings } = readCase(process.env.TURTLE_CASES_DIR, caseIdOf(testInfo.annotations))
      const { device: facade, hook } = wrap({ device })
      const { id, platform } = facade.info()
      const problems = settings === null ? [] : settingsProblems(settings)
      if (problems.length > 0) {
        throw new TurtleError(
          'CONFIG_INVALID',
          `settings: ${problems.map(settingsMessage).join('; ')}`,
          {
            hint: 'turtle lint says what the md has wrong',
          },
        )
      }
      // Kept outside the device till they are back, for doctor and device restore where the run
      // stops before (doctor-settings-leftover): by this worker, or by the session the run is in,
      // whose own the case starts from
      const simulator = platform === 'ios' && typeOf(device) === 'simulator'
      const { turtle } = testInfo.config.metadata
      const { locale } = turtle.projects[testInfo.project.name] ?? {}
      const all = await outsideSteps(evidence, () =>
        runSettings({ id, platform, simulator, locale, adb, exec }, process.env[RUN_SESSION]),
      )
      // The App's next launch takes the time zone set last, or the session's, and on a real iPhone
      // the hours as well
      const launches = () => {
        if (platform !== 'ios') return
        hook.launchEnvironment = iosLaunchEnvironment(all.applied)
        if (!simulator) hook.timeFormat = all.applied.timeFormat
      }
      launches()
      const set = async (given: Settings) => {
        // Playwright shows what a test writes to stderr with the test
        for (const said of platform === 'ios' ? notSetOnIos(given) : []) {
          console.warn(`turtle: ${said}`)
        }
        await all.set(given)
        launches()
      }
      if (settings !== null) await outsideSteps(evidence, () => set(settings as Settings))
      hook.settings = set
      await use()
      hook.settings = undefined
      // After a failure too, as the rules are
      await outsideSteps(evidence, () => all.restore())
    },
    { auto: true },
  ],
  step: async ({ device, net, evidence, bundleId, app }, use, testInfo) => {
    const id = caseIdOf(testInfo.annotations)
    const { screen, hook } = wrap({ device })
    hook.log = logToStep
    // What a step that fails gathers, besides the trees the hook kept
    const sources: StepSources = {
      hook,
      ...(net && { net: () => net.stepExchanges() }),
      logs: async (since, within) => {
        const { platform, id } = wrap({ device }).device.info()
        if (platform !== 'ios') return appLog(adb, await serialOf(adb, id), bundleId!, since)
        const own = heard.get(id)
        return own === undefined
          ? iosAppLog(exec, id, bundleId!, since)
          : phoneAppLog(
              { run: exec, binary: mobilecliBinary() },
              // Where the App's requests reach nothing, which the step's failure may be from
              // And where turtle ended mobilecli's agent that did not get ready
              {
                udid: id,
                bundleId: bundleId!,
                ...own,
                cut: cutSince(),
                restarts: hook.agentRestarts,
                quiet:
                  net !== undefined &&
                  launchedWithAddress() &&
                  (await nothingSince(net.adminUrl, net.since)),
              },
              since,
              undefined,
              within,
            )
      },
      ...(net && { redactor: () => net.redaction() }),
      screenshot: () => screen.screenshot(),
      bundleId,
      foreground: async () => (await device.getForegroundApp()).bundleId,
    }
    const md = readCase(process.env.TURTLE_CASES_DIR, id)
    const root = dirname(testInfo.config.configFile!)
    const turtle = testInfo.config.metadata.turtle as TurtleMetadata
    const { judge, executor } = turtle
    const project = testInfo.project.name
    const info = process.env.TURTLE_RUN_INFO
    const { apps, turtle: ran }: Partial<RunInfo> = info === undefined ? {} : JSON.parse(info)
    const { deviceType, platform = 'android' } = testInfo.project.use as {
      deviceType?: 'emulator' | 'simulator' | 'real'
      platform?: 'android' | 'ios'
    }
    // An executor's session is on the run's device, App and registry
    const target = async () => {
      const { id: deviceId, platform } = wrap({ device }).device.info()
      const way = phoneWay(device, turtle.net)
      return {
        project,
        device: {
          id: deviceId,
          platform,
          type: deviceType ?? 'emulator',
          serial: platform === 'android' ? await serialOf(adb, deviceId) : null,
        },
        app: launchTarget(
          turtle,
          project,
          bundleId,
          null,
          // A real iPhone's as it is now, which this worker has as long as its executor acts
          {
            ...(await simulatorProxy(device, turtle.net)),
            ...(way && { arguments: await way() }),
          },
        ),
        interrupts: turtle.interrupts ?? null,
      }
    }
    // expect.ai and agent.act work with the step under way
    const ai = (n: number): AiStep => ({
      id,
      project,
      platform,
      md,
      n,
      root,
      runDir: process.env.TURTLE_RUN_DIR,
      // Without turtle run, beside the snapshots, which git ignores too
      dir: evidence?.dir ?? join(root, '.turtle', 'ai', id, project),
      judge,
      executor,
      screen,
      hook,
      sources,
      startedAt: Date.now(),
      log: logToStep,
      heldByAi: () => evidence?.heldByAi(),
      counts: { ai: 0, act: 0 },
      app,
      target,
      extendTimeout: (ms) => testInfo.setTimeout(extendedTimeout(testInfo.timeout, ms)),
      versions: { app: apps?.[project]?.versionName ?? null, turtle: ran?.sha ?? null },
      pending: [],
    })
    const step = createStep({
      id,
      md,
      hook,
      toStep: process.env.TURTLE_TO_STEP,
      annotations: testInfo.annotations,
      run: mobilewright.step,
      begin: net && (() => net.stepStarted()),
      recordStep: (n, body) =>
        inStep(ai(n), () => (evidence === undefined ? body() : evidence.step(n, sources, body))),
      failed: evidence && ((error, n) => evidence.failed(error, n)),
    })
    await use(step)
    await stopStep(testInfo.status, hook, evidence)
  },
  agent,
})

/** What a case file imports */
export const test = {
  /** The case whose md is `<id>.md` in the cases directory */
  case(id: string, fn: CaseFunction): void {
    const retries = process.env[STOP_AT_FAILURE] ? 0 : Number(process.env[FLAKY_RETRIES] ?? 1)
    // Playwright's types have Mobilewright's screen and device, where a case gets the façade
    declareCase(playwright as unknown as Declare, process.env.TURTLE_CASES_DIR, id, fn, {
      describe: playwright.describe as unknown as Flaky['describe'],
      retries,
    })
  },
}
