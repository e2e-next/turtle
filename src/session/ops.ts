// The session commands (A§4.8): one function each, which the CLI calls, and an MCP server could.
// There is no daemon (spec, revision 1): a call reads the session's files, connects to the device,
// does its one thing, records itself in the transcript and lets the device go. The device keeps
// the screen from one call to the next, and refs.json the refs.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import { recordSession } from '../ca-trust.ts'
import { dependenciesOf, questionsOf } from '../case/coverage.ts'
import { readIntent } from '../case/intent.ts'
import { readCase } from '../case/load.ts'
import type { NetConfig } from '../config.ts'
// Not through engine/index.ts, which loads Playwright: that alone would take a third of a call's
// 500 ms
import {
  type Adb,
  appIdentity,
  appLog,
  away,
  checkLocale,
  languageOf,
  type DeviceTime,
  deviceTime,
  serialOf,
} from '../engine/android.ts'
import {
  type AppTarget,
  type Connection,
  connect,
  type DeviceSpec,
  appNotResponding,
  deviceNotReady,
  type Driver,
  type ListedDevice,
  listDevices,
  reportedName,
  literal,
  mobilecliBinary,
  refuseSnapshot,
  theMobilecli,
} from '../engine/mobilewright.ts'
import {
  coveringAt,
  outline,
  popupAlone,
  rebuild,
  shortId,
  type Suggestion,
} from '../engine/tree.ts'
import { AGENT_RESTARTED, type RunSync, simulatorDown } from '../engine/ios.ts'
import {
  appLog as iosAppLog,
  exec as realExec,
  appVersion as iosAppVersion,
  type Exec,
  type LaunchWith,
  localeArguments,
  withHours,
} from '../engine/ios-app.ts'
import { appVersion as phoneAppVersion, executableOf, phoneProblem } from '../engine/ios-device.ts'
import type { Direction, Locator, Screen, ViewNode } from '../engine/types.ts'
import { type ErrorCode, TurtleError } from '../errors.ts'
import { aiFailure, judge } from '../ai/judge.ts'
import { acceptanceReport } from '../report/acceptance.ts'
import { crashIn, systemErrorOn } from '../report/triage.ts'
import {
  applyIosSettings,
  applySettings,
  handSettings,
  iosLaunchEnvironment,
  needLocale,
  notSetOnIos,
  restoreIosSettings,
  restoreSettings,
  setOnIos,
  type Settings,
  settingsMessage,
  settingsProblems,
} from '../settings.ts'
import { forwardFile, onThisMac, readForward } from '../forward.ts'
import {
  keptLogFile,
  phoneAppLog,
  phoneLogFile,
  readKept,
  startPhoneLog,
  unanswered,
} from '../phone-log.ts'
import { createExpect, type Runner, type Tier0Failure } from '../expect.ts'
import { loadInterrupts } from '../interrupts.ts'
import { type LoadedConfig, loadConfig } from '../load-config.ts'
import {
  assertOwnTunnels,
  holdsRules,
  CaseNet,
  canonicalKey,
  type FaultKind,
  lastSeq,
  loadScenario,
  NetRequest,
  NetRequests,
  nothingSince,
  openNet,
  ownsInstance,
  restoreRules,
  type Touched,
  deviceTunnel,
  tunnelHealth,
} from '../net.ts'
import {
  CABLE_WAS_OUT,
  handProxy,
  holdProxy,
  launchThrough,
  phoneProxy,
  releaseProxy,
  renewProxy,
} from '../proxy.ts'
import { type Redaction, redaction, tokens } from '../redact.ts'
import type { Launch, RunOptions } from '../run.ts'
import { LAYOUT, TOOLS } from '../tools.ts'
import { NOTHING_CAME } from '../wifi-proxy.ts'
import { ensureServer, type Stopped, stopServer } from './mobilecli.ts'
import { changedIn, restoreChanged, setInSession } from './settings.ts'
import {
  createSession,
  findSession,
  listSessions,
  newSessionId,
  readRef,
  saveSession,
  type Session,
  sessionDir,
  writeRefs,
} from './state.ts'
import { appendLine, type Line, nextLineNo, readTranscript, summarize } from './transcript.ts'

/** What a command ends with: its data for --json, and the same as text */
export interface Output {
  data: unknown
  text: string
}

/** The mobilecli server a session keeps up, the one of its project's directory */
export interface Server {
  /** Its port, once it runs */
  ensure(dir: string): Promise<number>
  stop(dir: string): Promise<Stopped>
}

/** What the commands work in, and reach the device with */
export interface Deps {
  /** Where turtle.config.ts is, and .turtle with it */
  cwd: string
  adb: Adb
  /** A driver for each connection, to the server on the port: mobilecli's, unless a test fakes it */
  driver?: (port?: number) => Driver
  /** The detached server of mobilecli.ts, unless a test fakes it */
  server?: Server
  /** What runs simctl, which tells an iOS simulator shut down, unless a test fakes it */
  run?: RunSync
  /** What runs simctl and the commands on an iOS simulator's files, for its App, unless a test
   *  fakes it (ios-app-snapshot) */
  exec?: Exec
  /** What has a process of its own listen to a real iPhone's App, unless a test fakes it
   *  (ios-real-device) */
  listen?: (file: string, udid: string, exe: string) => void
}

const listenToPhone = (file: string, udid: string, exe: string) =>
  startPhoneLog(file, mobilecliBinary(), udid, exe)

const SERVER: Server = { ensure: (dir) => ensureServer(dir, mobilecliBinary()), stop: stopServer }

/** What an executor's session takes: it reads the screen and acts; turtle closes it, and so may a
 *  person or an agent, one left open say */
const EXECUTOR_OPS: readonly string[] = ['observe', 'act', 'screenshot', 'close']

/** The loop guard's: the same act on the same element this many times in a row is refused */
const LOOP = 3

/** The harness's hold on an executor's act (A§4.10): refused once its budget is spent, or the same
 *  act on the same element comes a third time in a row; counted, and kept in session.json, else */
function guard(cwd: string, read: Session, signature: string): void {
  // As session.json is now, not as the call read it as it started
  const session = findSession(cwd, read.id, { closed: true })
  const executor = session.executor!
  const stop = (reason: 'budget' | 'loop', message: string) => {
    saveSession(cwd, { ...session, executor: { ...executor, stopped: reason } })
    return new TurtleError('ACT_FAILED', message, {
      hint: 'Stop here, and write your result as blocked, saying what you tried',
      data: { reason },
    })
  }
  // Closed since the call started: the act it was would reach the device after its agent.act
  if (session.closedAt !== null) {
    throw new TurtleError('SESSION_NOT_FOUND', `session ${session.id} is closed`, {
      hint: 'Stop here: turtle closed the session',
    })
  }
  if (executor.acts >= executor.budget.actions) {
    throw stop('budget', `the budget of ${executor.budget.actions} actions is spent`)
  }
  const last = executor.last.slice(-(LOOP - 1))
  if (last.length === LOOP - 1 && last.every((each) => each === signature)) {
    throw stop('loop', `the same action on the same element ${LOOP} times in a row`)
  }
  const acts = executor.acts + 1
  saveSession(cwd, { ...session, executor: { ...executor, acts, last: [...last, signature] } })
}

const turtleDir = (cwd: string) => join(cwd, '.turtle')

const usage = (message: string) =>
  new TurtleError('USAGE', message, { hint: 'turtle --help lists the commands and options' })

/** The parameters as the tool's schema has them: the required ones given, and an enum's value one
 *  of its values. The session is findSession's to check */
function check(tool: string, params: Record<string, unknown>): void {
  const { properties, required } = TOOLS.find(({ name }) => name === tool)!.parameters
  for (const key of required) {
    if (params[key] === undefined) throw usage(`${tool} takes ${key}`)
  }
  for (const [key, value] of Object.entries(params)) {
    const values = (properties[key] as { enum?: unknown[] } | undefined)?.enum
    if (value !== undefined && values !== undefined && !values.includes(value)) {
      throw usage(`${tool}: ${key} is one of ${values.join(', ')}, not ${String(value)}`)
    }
  }
}

/** What to do when the device stops answering in a call: a UI dump that hangs went on hanging
 *  till the session started over, which starts a new mobilecli server */
const startOver = (id: string) =>
  `turtle session close -s ${id}, then turtle session open: a new session starts a new mobilecli ` +
  'server. Report it if it happens again'

/** A JavaScript error is turtle's own bug, whatever state the device is in */
const BUGS = [TypeError, ReferenceError, SyntaxError, RangeError]

/** How long the check of a device that failed a call waits for adb */
const GET_STATE_MS = 3_000

/** What deviceNotReady does not know of the driver's failures, as DEVICE_NOT_READY when adb says
 *  the device is not online now, a phone that came off its cable say (iter-1), or simctl that an
 *  iOS simulator is not booted: a dump that failed with the device online may be the App's, and
 *  stays as it is */
async function offline(
  error: unknown,
  session: Session,
  adb: Adb,
  run?: RunSync,
): Promise<TurtleError | undefined> {
  const { serial } = session.device
  if (!(error instanceof Error) || error instanceof TurtleError) return undefined
  if (BUGS.some((bug) => error instanceof bug)) return undefined
  // An iOS simulator shut down: simctl tells (ios-driver-errors). One that cannot be asked leaves
  // the failure as it is
  if (session.device.platform === 'ios' && session.device.type === 'simulator') {
    try {
      return simulatorDown(session.device.id, run, { error: error.message }, startOver(session.id))
    } catch {
      return undefined
    }
  }
  if (serial === null) return undefined
  let timer: NodeJS.Timeout | undefined
  const state = await Promise.race([
    adb(['-s', serial, 'get-state']).then(
      (out) => String(out).trim(),
      (failed: unknown) => (failed instanceof Error ? failed.message : String(failed)),
    ),
    new Promise<string>((done) => {
      timer = setTimeout(() => done(`no answer from adb in ${GET_STATE_MS / 1000} s`), GET_STATE_MS)
    }),
  ]).finally(() => clearTimeout(timer))
  if (state === 'device') return undefined
  return new TurtleError('DEVICE_NOT_READY', `device ${serial} is not online: ${state}`, {
    hint: `check its cable or the emulator, then ${startOver(session.id)}`,
    data: { error: error.message, state },
  })
}

/** On a real iPhone, what each launch of the session takes for the App's requests to go through its
 *  tunnel (ios-real-device): none elsewhere, with no tunnel, or in an executor's session, whose run
 *  gave it its own */
function phoneWay(
  { id, device, network, executor }: Pick<Session, 'id' | 'device' | 'network' | 'executor'>,
  { cwd, exec }: Pick<Deps, 'cwd' | 'exec'>,
): (() => Promise<string[]>) | undefined {
  const real = device.platform === 'ios' && device.type !== 'simulator'
  if (!real || network === null || executor !== undefined) return undefined
  const { adminUrl } = network
  const dir = sessionDir(cwd, id)
  return () => {
    mkdirSync(dir, { recursive: true })
    return phoneProxy(adminUrl, device.id, exec ?? realExec, forwardFile(dir))
  }
}

/** Whether a session on a real iPhone has had nothing through its tunnel since it opened
 *  (ios-net-real-device) */
async function nothingCame({ device, network, executor, closedAt }: Session): Promise<boolean> {
  const real = device.platform === 'ios' && device.type !== 'simulator'
  if (!real || closedAt !== null || executor !== undefined) return false
  if (network?.opened === undefined) return false
  return nothingSince(network.adminUrl, network.opened)
}

/** One call on an open session, recorded in its transcript whether it fails or not, with what
 *  `more` holds once it ends. It reaches the device, with the App's interrupts installed, once
 *  `body` asks: a call that fails before then, on a stale ref say, reaches none */
async function call(
  deps: Deps,
  sessionId: string | undefined,
  op: string,
  args: Record<string, unknown>,
  body: (session: Session, device: () => Promise<Connection>, no: number) => Promise<Output>,
  more: Pick<
    Line,
    | 'started'
    | 'act'
    | 'expect'
    | 'screenshot'
    | 'outline'
    | 'popup'
    | 'verdict'
    | 'finding'
    | 'requests'
    | 'fault'
    | 'settings'
    | 'app'
    | 'registry'
    | 'scenario'
    | 'note'
    | 'logs'
    | 'window'
  > = {},
  /** A closed session takes the call too: a note on one of its verdicts or findings (iter-2) */
  { closed = false }: { closed?: boolean } = {},
): Promise<Output> {
  const session = findSession(deps.cwd, sessionId, { closed })
  // An executor's session reads the screen and acts on it, and that is all: turtle closes it
  const executorOnly = session.executor !== undefined && !EXECUTOR_OPS.includes(op)
  // The call's line in the transcript, which its output ends with (iter-2): one call at a time
  const no = nextLineNo(deps.cwd, session.id)
  const ts = new Date().toISOString()
  const started = performance.now()
  let connection: Connection | undefined
  const device = async () => {
    const interrupts = await loadInterrupts(
      session.interrupts ?? undefined,
      session.device.platform,
    )
    // An executor's session is on the server of its run, which gives its executor the port
    const run = process.env.TURTLE_MOBILECLI_PORT
    const port =
      session.executor === undefined
        ? await (deps.server ?? SERVER).ensure(turtleDir(deps.cwd))
        : run === undefined
          ? undefined
          : Number(run)
    connection = await connect(session.device, session.app, {
      adb: deps.adb,
      driver: deps.driver?.(port),
      port,
      // The open checked it, which a simulator shut down since is told by below
      agentChecked: true,
      exec: deps.exec,
      run: deps.run,
      proxy: phoneWay(session, deps),
    })
    connection.hook.install(interrupts)
    if (session.screen) connection.hook.knowSize(session.screen)
    // The entries the session turned off (iter-2)
    if (session.except?.length) connection.hook.except(...session.except)
    return connection
  }
  let output: Output | undefined
  let failure: unknown
  let app: Line['app']
  let log: string | undefined
  let cableWasOut = false
  try {
    try {
      if (executorOnly) {
        throw usage(
          `${op} is not for an executor's session, which takes ${EXECUTOR_OPS.join(', ')} alone`,
        )
      }
      const { id, serial } = session.device
      if (serial !== null && session.network !== null && session.closedAt === null) {
        // One that does not answer fails the call itself, which says so
        cableWasOut = await renewProxy(deps.adb, { id, serial }).catch(() => false)
      }
      output = await body(session, device, no)
    } catch (error) {
      failure =
        deviceNotReady(error, startOver(session.id)) ??
        (await offline(error, session, deps.adb, deps.run)) ??
        appNotResponding(error, APP_HINT) ??
        error
    }
    // The system's dialog for an App not responding or crashed, on the screen the call read: said,
    // whatever the call came to, and the App's log kept (iter-1). An executor's session is left as
    // it was
    const tree = connection?.hook.lastTree
    app = tree && session.executor === undefined ? systemErrorOn(tree) : undefined
    // The agent timed out on the App, with no dialog yet to say so: its log kept as for one
    if (
      app === undefined &&
      failure instanceof TurtleError &&
      failure.code === 'APP_NOT_RESPONDING'
    ) {
      app = 'anr'
    }
    if (app !== undefined) {
      // A file of its own: a later capture, or close's, keeps this one as it was (review 2)
      log = (await keepLog(session, deps, `logs-${app}-${Date.now()}.txt`))?.path
      if (failure !== undefined) failure = appFailure(app, failure)
      else output = withApp(app, output!)
    }
    // The App gone from the front, crashed or behind another App: said where the call read the
    // screen, and not at close alone (review of Pond's pages)
    const { serial } = session.device
    // Android's by adb, an iOS simulator's by what mobilecli says is in front and simctl
    const awayNow =
      serial !== null ? () => away(deps.adb, serial, session.app.bundleId!) : connection?.away
    if (app === undefined && connection && awayNow && session.executor === undefined) {
      const gone = SCREEN_OPS.includes(op) ? await awayNow().catch(() => null) : null
      if (gone !== null) {
        const said = awaySaid(gone)
        if (failure instanceof TurtleError) {
          // A launch that failed has its own way out, which is no other launch
          const own = args.action === 'launch' ? failure.hint : undefined
          const hint = own ?? awayHint(gone)
          Object.assign(failure, { message: `${failure.message}: ${said}`, hint })
        } else if (failure === undefined) {
          output = {
            data: isRecord(output!.data) ? { ...output!.data, away: said } : output!.data,
            text: `${output!.text}app: ${said}. ${awayHint(gone)}\n`,
          }
        }
      }
    }
    if (cableWasOut) {
      if (failure instanceof TurtleError) {
        Object.assign(failure, { message: `${failure.message}: ${CABLE_WAS_OUT}` })
      } else if (failure === undefined) {
        output = { ...output!, text: `${output!.text}net: ${CABLE_WAS_OUT}\n` }
      }
    }
    // On a real iPhone, this Mac's address on its cable gone, where the App was launched to reach
    // tunnel: its requests reach nothing since, which no check is to put down to the App
    const forward = readForward(forwardFile(sessionDir(deps.cwd, session.id)))
    if (forward !== undefined && !onThisMac(forward.host)) {
      if (failure instanceof TurtleError) {
        // The iPhone out of reach, its cable out say, has its own way out, which no launch is
        const hint = failure.code === 'DEVICE_NOT_READY' ? failure.hint : CUT_HINT
        Object.assign(failure, { message: `${failure.message}: ${CUT}`, hint })
      } else if (failure === undefined) {
        output = { ...output!, text: `${output!.text}net: ${CUT}. ${CUT_HINT}\n` }
      }
    } else if (await nothingCame(session)) {
      // Nor does a check on an App that talks to its real backend say anything of its requests
      if (failure instanceof TurtleError) {
        Object.assign(failure, { message: `${failure.message}: ${NOTHING_CAME}` })
      } else if (failure === undefined) {
        output = { ...output!, text: `${output!.text}net: ${NOTHING_CAME}\n` }
      }
    }
    // On a real iPhone, mobilecli's agent that did not get ready, which turtle ended and started
    // again: said, whatever the call came to
    if (connection !== undefined && connection.hook.agentRestarts.length > 0) {
      if (failure instanceof TurtleError) {
        Object.assign(failure, { message: `${failure.message}: ${AGENT_RESTARTED}` })
      } else if (failure === undefined) {
        const { data } = output!
        output = {
          data: isRecord(data) ? { ...data, agent: AGENT_RESTARTED } : data,
          text: `${output!.text}agent: ${AGENT_RESTARTED}\n`,
        }
      }
    }
    if (failure !== undefined) throw numberedFailure(failure, no)
    return numbered(output!, no)
  } finally {
    const tree = connection?.hook.lastTree
    // The run directory a run gives in its data, whether it passed or not
    const { runDir } = ((failure instanceof TurtleError ? failure.data : output?.data) ?? {}) as {
      runDir?: string
    }
    appendLine(deps.cwd, {
      ts,
      session: session.id,
      op,
      args,
      ok: failure === undefined,
      code: failure instanceof TurtleError ? failure.code : null,
      ms: Math.round(performance.now() - started),
      treeHash: tree ? outline(tree).hash : null,
      interrupts: connection ? [...connection.hook.handled] : null,
      runDir,
      ...(app && { app }),
      ...(log && { log }),
      ...more,
    })
    await connection?.disconnect()
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A call's output with its number, its line in the transcript, which --cite takes (iter-2): the
 *  last line of the text, and `call` in the data */
function numbered(output: Output, no: number): Output {
  const { data } = output
  return { data: isRecord(data) ? { ...data, call: no } : data, text: `${output.text}#${no}\n` }
}

/** A failed call's number, as `call` in its error's data. The error itself goes on: a matcher's
 *  carries more than the fields a new one would have */
function numberedFailure(failure: unknown, no: number): unknown {
  if (failure instanceof TurtleError) {
    const data = isRecord(failure.data)
      ? { ...failure.data, call: no }
      : (failure.data ?? { call: no })
    Object.assign(failure, { data })
  }
  return failure
}

/** What a call says once the App's way to tunnel is gone */
const CUT =
  "the App's requests reach nothing: this Mac's address on the iPhone's cable, which they went to " +
  'tunnel by, is gone'
const CUT_HINT =
  'act launch starts the App with a new one; what failed since may be that, not the App'

/** The calls that read the screen, after which the App not in front is said */
const SCREEN_OPS: readonly string[] = ['observe', 'act', 'expect', 'screenshot']

/** What to do about an App not in front: back as it was where it runs, started again where not */
const awayHint = ({ running }: { running: boolean }) =>
  running
    ? "The screen is not the App's. act launch --resume brings it back as it was"
    : "The screen is not the App's. act launch starts it again; logs has a crash, where it stopped"

function awaySaid({ front, running }: { front: string; running: boolean }): string {
  return running
    ? `the App is not in front: ${front} is in front`
    : `the App is not running, crashed or stopped: ${front} is in front`
}

/** What each kind of the system's dialog is */
const APP: Record<NonNullable<Line['app']>, { code: ErrorCode; said: string }> = {
  anr: { code: 'APP_NOT_RESPONDING', said: "the system's dialog says the App is not responding" },
  crash: { code: 'APP_CRASHED', said: "the system's dialog says the App keeps stopping" },
}

/** What the session's environment did to a check or an action, the App frozen or dead, rather
 *  than the App's screen being other than expected. act launch, since BACK left the dialog of an
 *  App not responding on the screen of an emulator (iter-2) */
const APP_HINT =
  'The App, not the check: what this call checked is unchecked this time, and why. ' +
  "logs-crash-… or logs-anr-….txt in the session's directory has the App's log. Start the App " +
  'again with act launch, ' +
  'then check it again: BACK may leave the dialog where it is'

function appFailure(app: NonNullable<Line['app']>, failure: unknown): unknown {
  const { code, said } = APP[app]
  if (!(failure instanceof TurtleError) || failure.code === 'DEVICE_NOT_READY') return failure
  if (failure.code === code) return failure
  return new TurtleError(code, `${said}: ${failure.message}`, {
    hint: APP_HINT,
    data: { cause: { code: failure.code, message: failure.message } },
  })
}

function withApp(app: NonNullable<Line['app']>, output: Output): Output {
  const { code, said } = APP[app]
  const data =
    typeof output.data === 'object' && output.data !== null
      ? { ...output.data, app: code }
      : output.data
  return { data, text: `${output.text}app: ${code}: ${said}. ${APP_HINT}\n` }
}

/** What redacts the App's log in a session, as a run's evidence redacts it (iter-2): turtle's
 *  names, and the headers the session's tunnel redacts; turtle's alone with no tunnel, or one that
 *  does not answer */
function logRedaction(session: Session, cwd: string): Promise<Redaction> {
  const { network } = session
  if (network === null) return Promise.resolve(redaction())
  return netOf(network, cwd, 0)
    .redaction()
    .catch(() => redaction())
}

/** What reads the App's log of the session's device since a time, its last `lines`: adb's logcat
 *  on Android, log show on an iOS simulator (ios-logs-locale-settings), and on a real iPhone what
 *  its process heard since the session opened (ios-real-device). None elsewhere */
function logReader(
  session: Session,
  deps: Pick<Deps, 'adb' | 'cwd' | 'exec'>,
): ((since: number, lines?: number) => Promise<string>) | undefined {
  const { serial, platform, type, id } = session.device
  const bundleId = session.app.bundleId!
  if (serial !== null) return (since, lines) => appLog(deps.adb, serial, bundleId, since, lines)
  if (platform === 'ios' && type === 'simulator') {
    return (since, lines) => iosAppLog(deps.exec ?? realExec, id, bundleId, since, lines)
  }
  if (platform === 'ios') {
    const reach = { run: deps.exec ?? realExec, binary: mobilecliBinary() }
    const file = phoneLogFile(sessionDir(deps.cwd, session.id))
    return (since, lines) =>
      phoneAppLog(reach, { udid: id, bundleId, entries: readKept(file) }, since, lines)
  }
  return undefined
}

/** The App's log since the session opened, redacted, in `file` of the session's directory, as a
 *  run keeps a failed step's: its last lines, or as many as `lines` says. A log that cannot be
 *  read leaves none, which is no failure of the call */
async function keepLog(
  session: Session,
  deps: Pick<Deps, 'adb' | 'cwd' | 'exec'>,
  file: string,
  lines?: number,
): Promise<{ path: string; log: string } | undefined> {
  const read = logReader(session, deps)
  if (read === undefined || session.logSince === undefined) return undefined
  try {
    const raw = await read(session.logSince, lines)
    // No token of the App's own requests gets out through the session's evidence (iter-2)
    const log = (await logRedaction(session, deps.cwd)).text(raw)
    const path = join(sessionDir(deps.cwd, session.id), file)
    writeFileSync(path, log)
    return { path, log }
  } catch {
    return undefined
  }
}

type Project = LoadedConfig['projects'][number]

/** The project named, else the one there is */
export function projectOf({ projects }: LoadedConfig, name: string | undefined): Project {
  const project =
    name === undefined
      ? projects.length === 1
        ? projects[0]
        : undefined
      : projects.find((candidate) => candidate.name === name)
  if (project === undefined) {
    const message =
      name === undefined
        ? `turtle.config.ts has ${projects.length} projects: name one with --project`
        : `turtle.config.ts has no project ${name}`
    throw new TurtleError('USAGE', message, {
      data: { projects: projects.map((candidate) => candidate.name) },
    })
  }
  return project
}

/** Every device online that the project's device describes, each of which Mobilewright's pool may
 *  give a case of the project, as listed (stage 2) */
export function devicesOf(listed: ListedDevice[], { use }: Project): DeviceSpec[] {
  return listed
    .filter(
      (device) =>
        device.state === 'online' &&
        (use.deviceType === undefined || device.type === use.deviceType) &&
        (use.deviceId === undefined || device.id === use.deviceId) &&
        (use.deviceName === undefined || use.deviceName.test(device.name)),
    )
    .map(({ id, platform, type }) => ({ id, platform, type }))
}

/** A device listed as an error's data has it */
const reported = (device: ListedDevice) => ({ ...device, name: reportedName(device) })

/** The first device online that the project's device describes, as Mobilewright picks one; or
 *  the one of them `id` names, mobilecli's id, which --device gives (device-selection) */
export function deviceOf(listed: ListedDevice[], project: Project, id?: string): DeviceSpec {
  const devices = devicesOf(listed, project)
  if (id !== undefined && devices.length > 0) {
    const named = devices.find((device) => device.id === id)
    if (named !== undefined) return named
    const ids = devices.map((device) => device.id)
    throw new TurtleError(
      'DEVICE_NOT_READY',
      `${id} is not an online device of project ${project.name}: ${ids.join(', ')} ${ids.length === 1 ? 'is' : 'are'}`,
      {
        hint:
          "--device takes mobilecli's id of a device the project's device describes, as turtle " +
          "doctor's device line prints it: " +
          (project.use.platform === 'ios'
            ? `${project.use.deviceType === 'real' ? "an iPhone's" : "a simulator's"} udid`
            : "an emulator's AVD name, a phone's serial"),
        data: { device: id, devices: listed.map(reported) },
      },
    )
  }
  const [found] = devices
  if (found === undefined) {
    const { platform, deviceType, deviceId } = project.use
    const phone = platform === 'ios' && deviceType === 'real'
    throw new TurtleError(
      'DEVICE_NOT_READY',
      phone
        ? `no iPhone of project ${project.name} is connected${deviceId ? `: it names ${deviceId}` : ''}`
        : `no device of project ${project.name} is online`,
      {
        hint: phone
          ? 'Put it on its cable and unlock it, and trust this Mac where it asks: xcrun devicectl ' +
            'list devices says connected of one that is'
          : 'mobilecli devices lists the devices online: start the one the project names',
        data: { devices: listed.map(reported) },
      },
    )
  }
  return found
}

/** The settings an intent or a case asks for, or CONFIG_INVALID for ones turtle does not know */
function settingsOf(given: unknown): Settings | null {
  if (given === null) return null
  const problems = settingsProblems(given)
  if (problems.length > 0) {
    throw new TurtleError(
      'CONFIG_INVALID',
      `settings: ${problems.map(settingsMessage).join('; ')}`,
      {
        hint: 'turtle lint says what the md has wrong',
      },
    )
  }
  return given as Settings
}

export interface OpenParams {
  project?: string
  /** The case to translate: the scenario of its md's network: is applied before the App starts */
  case?: string
  /** A scenario file to apply before the App starts, with no md: an intent's verification takes
   *  one (intent-acceptance) */
  scenario?: string
  /** The intent md the session verifies, relative to turtle.config.ts (intent-acceptance) */
  intent?: string
  snapshot?: string
  attach?: boolean
  /** mobilecli's id of the device to take, of the project's online ones: else the first listed */
  device?: string
}

/** session open: the project's device, in the language its cases are written in, a mobilecli
 *  server that outlives the calls, the case's scenario applied, the snapshot put back and the App
 *  launched, as asked. Only then is there a session, and its first line */
export function open(params: OpenParams, deps: Deps): Promise<Output> {
  return opening(params, deps).catch((error: unknown) => {
    // No session to close yet
    const again = 'turtle session open again, and report it if it fails the same way'
    throw deviceNotReady(error, again) ?? error
  })
}

async function opening(params: OpenParams, deps: Deps): Promise<Output> {
  const ts = new Date().toISOString()
  const started = performance.now()
  if (params.attach && params.snapshot !== undefined) {
    throw usage(
      'session open takes --snapshot or --attach: a snapshot is put back with the App stopped',
    )
  }
  if (params.case !== undefined && params.scenario !== undefined) {
    throw usage('session open takes --case or --scenario: --case applies the scenario its md names')
  }
  const config = await loadConfig(deps.cwd)
  const project = projectOf(config, params.project)
  const { turtle } = config.metadata
  // Every call of the session loads the registry: one that does not load opens none
  await loadInterrupts(turtle.interrupts)
  // Before anything starts: an intent that is no intent opens nothing
  const read = params.intent === undefined ? undefined : readIntent(deps.cwd, params.intent)
  // A draft's open questions, its own and its requirement's, which the session says (iter-2)
  const open =
    read?.status === 'draft'
      ? openQuestionsOf(deps.cwd, params.intent!, read)
      : { questions: [], more: 0 }
  const { questions } = open
  const intent = read && {
    file: params.intent!,
    id: read.id,
    behaviors: read.behaviors.map(({ n, text }) => ({ n, text })),
    ...(read.status !== null && { status: read.status }),
    ...(read.network !== null && { network: read.network }),
    ...(questions.length > 0 && { questions }),
    ...(open.more > 0 && { moreQuestions: open.more }),
    language: read.language,
  }
  // The intent's scenario as much as --scenario's
  const given = params.scenario ?? read?.network ?? undefined
  if (given !== undefined && turtle.net === false) {
    throw new TurtleError(
      'CONFIG_INVALID',
      `session open ${params.scenario !== undefined ? '--scenario' : "on the intent's network:"} ${given} takes a tunnel, and turtle.config.ts has none`,
      {
        hint: "Name a running tunnel in turtle.config.ts: net: { adminUrl: 'http://127.0.0.1:8000' }",
      },
    )
  }
  // Before the device: a case that is not there, or a scenario with no tunnel, needs none
  const md = params.case === undefined ? undefined : readCase(turtle.cases, params.case)
  // What the session starts from (iter-1): what the command line gives, else what the intent
  // says, else the case's md; the intent's said as such
  const scenario = params.scenario ?? read?.network ?? md?.network ?? null
  const snapshot = params.attach ? undefined : (params.snapshot ?? read?.snapshot ?? undefined)
  const settings = settingsOf(read?.settings ?? md?.settings ?? null)
  const fromIntent = {
    network: params.scenario === undefined && read?.network != null,
    snapshot: params.snapshot === undefined && !params.attach && read?.snapshot != null,
    settings: read?.settings != null,
  }
  // The device before the network: the session's tunnel is the one its device has (stage 2)
  const listed = await listDevices(project.use.platform, deps.driver?.())
  const device = deviceOf(listed, project, params.device)
  // Its name and system, for the report: a simulator's udid says nothing to a person (ios-ai-triage)
  const found = listed.find(({ id }) => id === device.id)
  const [name, osVersion] = [found && reportedName(found), found?.osVersion]
  const simulator = device.platform === 'ios' && device.type === 'simulator'
  const { locale: cases } = turtle.projects[project.name] ?? {}
  const phone = device.platform === 'ios' && !simulator
  // Before anything is read on the device, set or started: what the config and the files alone
  // refuse leaves nothing to undo, a mobilecli server neither
  if (snapshot !== undefined) {
    const { appPath } = turtle.projects[project.name] ?? {}
    const app = { snapshots: turtle.snapshots, bundleId: project.use.bundleId!, appPath }
    await refuseSnapshot(deps.exec ?? realExec, device, app, snapshot)
  }
  if (phone) {
    if (settings !== null) needLocale(settings, cases !== undefined)
    // Before anything is set or started: what mobilecli says of each is that it timed out
    const reach = deps.exec ?? realExec
    const problem = await phoneProblem(reach, device.id, theMobilecli(), project.use.bundleId)
    if (problem !== undefined) throw problem
  }
  // Before the network: another device's session on its tunnel would get this one's rules, state
  // and requests, and this one the other's (per-device-tunnel)
  if (ownsInstance(device)) await assertOwnTunnels(turtle.net, [device.id], { cwd: deps.cwd })
  // The device's tunnel, its instance of the project's, made the project's again: the session
  // starts from the project's rules, but where a session of this directory is open on the device,
  // whose rules stay as it left them (per-device-tunnel). One that does not answer fails a
  // scenario, and leaves a session without one no network, as below
  const busy = listSessions(deps.cwd).some(
    (session) => holdsRules(session) && session.device.id === device.id,
  )
  const tunnel =
    turtle.net === false
      ? false
      : await deviceTunnel(turtle.net, device, { sync: !busy }).catch((error: unknown) => {
          // A tunnel that does not answer; one that refuses says why
          const unreachable = error instanceof TurtleError && error.code === 'TUNNEL_UNREACHABLE'
          if (scenario !== null || !unreachable) throw error
          return null
        })
  // An iOS simulator's App has its requests go through that tunnel, where it answered, each launch.
  // Before any rule is set: the library that does it may fail to be made (ios-net-simulator)
  const proxy: LaunchWith =
    simulator && typeof tunnel === 'string'
      ? await tunnelHealth(tunnel).then(
          ({ proxy }) => launchThrough(proxy.port, deps.exec ?? realExec),
          () => ({}),
        )
      : {}
  const net =
    scenario === null
      ? undefined
      : await openNet(turtle.net, scenario, {
          id: params.case ?? scenario,
          root: deps.cwd,
          device: device.id,
          platform: device.platform,
          type: device.type,
        })
  // Where the session's network matchers start reading tunnel's log: before the App starts, so
  // that what it sends as it starts counts. With no scenario, read without touching tunnel's state;
  // a tunnel that does not answer leaves the session none, which a network matcher says
  const network: Session['network'] = net
    ? {
        adminUrl: net.adminUrl,
        scenario,
        touched: net.touched,
        since: net.since,
        opened: net.since,
        initial: scenario,
        ...redactOf(turtle.net),
      }
    : tunnel === false || tunnel === null
      ? null
      : await lastSeq(tunnel).then(
          (since) => ({
            adminUrl: tunnel,
            scenario: null,
            touched: {},
            since,
            opened: since,
            initial: null,
            ...redactOf(turtle.net),
          }),
          () => null,
        )
  // On iOS the App alone launches in the cases' language and the settings' zone, each launch of the
  // session: session.json keeps them (ios-logs-locale-settings)
  const ios = device.platform === 'ios'
  const language = ios && cases !== undefined ? localeArguments(cases) : []
  const launchEnvironment = {
    ...(ios && settings !== null && iosLaunchEnvironment(settings)),
    ...proxy.environment,
  }
  const launchArguments = [
    ...(phone ? withHours(language, settings?.timeFormat) : language),
    ...(proxy.arguments ?? []),
  ]
  const app = {
    bundleId: project.use.bundleId,
    launchActivity: turtle.projects[project.name]?.launchActivity,
    appPath: turtle.projects[project.name]?.appPath,
    snapshots: turtle.snapshots,
    ...(launchArguments.length > 0 && { launchArguments }),
    ...(Object.keys(launchEnvironment).length > 0 && { launchEnvironment }),
  }
  const id = newSessionId()
  const notSet = ios && settings !== null ? notSetOnIos(settings) : []
  let serial: string | null
  let appVersion: Session['appVersion'] = null
  let time: DeviceTime | null = null
  let screen: Session['screen'] = null
  let setting: Session['settings']
  const keeping = { id: device.id, by: { pid: process.pid } }
  try {
    serial = device.platform === 'android' ? await serialOf(deps.adb, device.id) : null
    // Its requests through its own tunnel while the session is open, where it answered: an iOS
    // simulator's App has it at its launch (net-no-app-change)
    if (serial !== null && network !== null) {
      const health = await tunnelHealth(network.adminUrl)
      await holdProxy(deps.adb, { id: device.id, serial }, health, keeping.by)
    }
    // Before anything starts: on a device in another language, the translation would find the md
    // and the screen disagree at its first step
    const { locale } = turtle.projects[project.name] ?? {}
    if (serial !== null && locale !== undefined) {
      // The App's own language, where it has one (iter-3)
      const { tag: language, of } = await languageOf(deps.adb, serial, project.use.bundleId)
      // One turtle cannot read stops nothing: doctor says so
      if (language !== '') {
        checkLocale(
          project.name,
          serial,
          locale,
          language,
          of === 'app' ? project.use.bundleId : undefined,
        )
      }
    }
    const port = await (deps.server ?? SERVER).ensure(turtleDir(deps.cwd))
    // Before the App starts, as a run's fixture sets them. Kept outside the device by this
    // process, then by the session (doctor-settings-leftover)
    if (settings !== null && serial !== null) {
      setting = {
        applied: settings,
        previous: await applySettings(deps.adb, serial, settings, keeping),
      }
    } else if (settings !== null && ios) {
      // A real iPhone's are all in the App's launch
      const previous = phone
        ? {}
        : await applyIosSettings(deps.exec ?? realExec, device.id, settings, keeping)
      // What iOS has none of is said on a line of its own
      setting = { applied: setOnIos(settings), previous }
    }
    // Before the App starts: iOS keeps none of its log to read later
    if (phone) {
      const exe = await executableOf(deps.exec ?? realExec, device.id, app.bundleId!)
      const dir = sessionDir(deps.cwd, id)
      mkdirSync(dir, { recursive: true })
      ;(deps.listen ?? listenToPhone)(phoneLogFile(dir), device.id, exe)
    }
    const connection = await connect(device, app, {
      adb: deps.adb,
      driver: deps.driver?.(port),
      port,
      exec: deps.exec,
      run: deps.run,
      proxy: phoneWay({ id, device: { ...device, serial }, network }, deps),
    })
    try {
      if (snapshot !== undefined) await connection.app.launch({ snapshot })
      else if (!params.attach) await connection.app.launch()
      const { width, height } = await connection.hook.screenSize()
      screen = width > 0 && height > 0 ? { width, height } : null
    } finally {
      await connection.disconnect()
    }
    // Which App this is: a session on another build than the one meant verifies nothing (iter-1)
    appVersion =
      serial !== null
        ? await appIdentity(deps.adb, serial, app.bundleId!).catch(() => null)
        : await (simulator ? iosAppVersion : phoneAppVersion)(
            deps.exec ?? realExec,
            device.id,
            app.bundleId!,
          ).catch(() => null)
    // What a time on the screen is read against, and the device's log by this machine's (iter-2)
    time =
      serial !== null
        ? await deviceTime(deps.adb, serial).catch(() => null)
        : simulator
          ? simulatorTime(settings)
          : null
  } catch (error) {
    // No session to close: the settings, the proxy and the rules go back now, each whatever the
    // others do, and the failure is the one that stopped the session, not one of putting things
    // back (review 4)
    if (setting && ios) {
      await restoreIosSettings(deps.exec ?? realExec, device.id, setting.previous, keeping).catch(
        () => {},
      )
    } else if (setting) {
      await restoreSettings(deps.adb, serial!, setting.previous, keeping).catch(() => {})
    }
    await releaseProxy(deps.adb, { id: device.id, serial: serial! }, keeping.by).catch(() => {})
    await net?.restore().catch(() => {})
    // With a real iPhone's forward, which ends once it has no file
    rmSync(sessionDir(deps.cwd, id), { recursive: true, force: true })
    throw error
  }
  const session = createSession(deps.cwd, {
    id,
    project: project.name,
    device: {
      ...device,
      serial,
      ...(name && { name }),
      ...(osVersion !== undefined && { osVersion }),
    },
    app,
    interrupts: turtle.interrupts ?? null,
    network,
    startedAt: ts,
    logSince: Date.parse(ts),
    appVersion,
    deviceTime: time,
    screen,
    ...(setting && { settings: setting }),
    ...(intent && { intent }),
  })
  if (setting) handSettings(device.id, keeping.by, { session: session.id, cwd: deps.cwd })
  await handProxy(device.id, keeping.by, { session: session.id, cwd: deps.cwd })
  appendLine(deps.cwd, {
    ts,
    session: session.id,
    op: 'open',
    args: { ...params },
    ok: true,
    code: null,
    ms: Math.round(performance.now() - started),
    treeHash: null,
    interrupts: [],
  })
  const on = serial === null ? device.id : `${device.id} (${serial})`
  const lines = [
    `session ${session.id}: ${session.project} on ${on}`,
    `app: ${app.bundleId} ${
      appVersion === null
        ? 'version unknown'
        : `${appVersion.versionName} (${appVersion.versionCode})${
            // A real iPhone does not say when
            appVersion.installedAt && `, installed ${appVersion.installedAt}`
          }`
    }`,
    ...(time === null ? [] : [`device time: ${timeSaid(time)}`]),
    // Where its tunnel answers, which npx tunnel --base takes (per-device-tunnel)
    ...(network === null ? [] : [`tunnel: ${network.adminUrl}`]),
    ...(scenario !== null
      ? [`network: ${scenario}${fromIntent.network ? ", the intent's" : ''}`]
      : []),
    ...(snapshot !== undefined && fromIntent.snapshot
      ? [`snapshot: ${snapshot}, the intent's`]
      : []),
    ...(setting
      ? [
          `settings: ${Object.entries(setting.applied)
            .map(([name, value]) => `${name} ${value}`)
            .join(', ')}, ${fromIntent.settings ? "the intent's" : "the case's"}`,
        ]
      : []),
    ...notSet.map((said) => `settings: ${said}`),
    // A draft is verified with what its requirement leaves open in view (iter-2)
    ...(intent?.status === 'draft' ? ['status: draft'] : []),
    ...(questions.length > 0 || (intent?.moreQuestions ?? 0) > 0
      ? [
          'open questions:',
          ...questions.map(
            ({ from, text }) => `- ${from === 'coverage' ? 'coverage.md: ' : ''}${text}`,
          ),
          // Those coverage.md says no behavior of this intent waits on (iter-3)
          ...((intent?.moreQuestions ?? 0) > 0
            ? [
                `- coverage.md: ${intent!.moreQuestions} more open question${intent!.moreQuestions === 1 ? '' : 's'}, which no behavior of this intent waits on`,
              ]
            : []),
        ]
      : []),
  ]
  return {
    data: {
      sessionId: session.id,
      project: session.project,
      device: session.device,
      // What the text says, for an agent on --json too (review 8)
      appVersion,
      deviceTime: time,
      ...(network && { tunnel: network.adminUrl }),
      ...(net && {
        network: {
          scenario,
          rules: Object.keys(net.touched),
          from: fromIntent.network ? 'intent' : params.scenario !== undefined ? 'scenario' : 'case',
        },
      }),
      ...(snapshot !== undefined && {
        snapshot: { name: snapshot, from: fromIntent.snapshot ? 'intent' : 'snapshot' },
      }),
      ...(setting && {
        settings: { applied: setting.applied, from: fromIntent.settings ? 'intent' : 'case' },
      }),
      ...(notSet.length > 0 && { notSet }),
    },
    text: `${lines.join('\n')}\n`,
  }
}

/** The time the App reads on an iOS simulator (ios-logs-locale-settings): this Mac's clock, which
 *  the simulator's is; the settings' zone, which is the App's TZ, else this Mac's, which the
 *  simulator has; the hours timeFormat forced, else the language's */
function simulatorTime(settings: Settings | null): DeviceTime {
  const hours = settings?.timeFormat
  return {
    timeZone: settings?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    hours: hours === '12h' ? '12' : hours === '24h' ? '24' : null,
    behindMs: 0,
  }
}

/** The device's time as session open says it (iter-2) */
function timeSaid({ timeZone, hours, behindMs }: DeviceTime): string {
  const clock =
    behindMs === null
      ? 'its clock unknown'
      : Math.abs(behindMs) < 500
        ? "its clock in step with this machine's"
        : `its clock ${(Math.abs(behindMs) / 1000).toFixed(1)} s ${behindMs > 0 ? 'behind' : 'ahead of'} this machine's`
  return [
    timeZone ?? 'time zone unknown',
    hours === null ? '12- or 24-hour by its language' : `${hours}-hour`,
    clock,
  ].join(', ')
}

/** The questions a draft intent leaves open: under its own ## 待确认, and under the one of the
 *  coverage.md beside it, its requirement's (iter-2). Where coverage.md says which behaviors wait
 *  on which questions, those of the intent's behaviors alone, and how many more it has (iter-3) */
function openQuestionsOf(
  cwd: string,
  file: string,
  read: { id: string; behaviors: { n: number }[]; openQuestions: { text: string }[] },
): { questions: { from: 'intent' | 'coverage'; text: string }[]; more: number } {
  const own = read.openQuestions.map(({ text }) => ({ from: 'intent' as const, text }))
  const coverage = join(dirname(resolve(cwd, file)), 'coverage.md')
  const markdown = existsSync(coverage) ? readFileSync(coverage, 'utf8') : ''
  const all = questionsOf(markdown)
  const waits = dependenciesOf(markdown)
  const related = new Set(read.behaviors.flatMap(({ n }) => waits.get(`${read.id}#${n}`) ?? []))
  const listed =
    waits.size === 0 ? all : all.filter((text) => related.has(/^(Q\d+)/.exec(text)![1]!))
  const theirs = listed.map((text) => ({ from: 'coverage' as const, text }))
  return { questions: [...own, ...theirs], more: all.length - listed.length }
}

/** What an executor's session works on: what a run already has */
export interface ExecutorTarget {
  project: string
  device: DeviceSpec & { serial: string | null }
  app: AppTarget
  interrupts: string | null
  /** act calls it may make */
  actions: number
}

/** agent.act's session (local-ai-core, design 5), as session open --attach, opened by the run on
 *  the device it is running on: no snapshot, no scenario, no launch, and the run's mobilecli server.
 *  Its executor acts through the CLI, held to the budget */
export function openExecutor(cwd: string, target: ExecutorTarget): Session {
  const { actions, ...opened } = target
  const startedAt = new Date().toISOString()
  const session = createSession(cwd, {
    ...opened,
    network: null,
    startedAt,
    executor: { budget: { actions }, acts: 0, last: [] },
  })
  appendLine(cwd, {
    ts: startedAt,
    session: session.id,
    op: 'open',
    args: { executor: true, actions },
    ok: true,
    code: null,
    ms: 0,
    treeHash: null,
    interrupts: [],
  })
  return session
}

/** Closes an executor's session, as turtle alone does: the session as it ended, with what its
 *  guards stopped, if anything */
export function closeExecutor(cwd: string, id: string): Session {
  const session = { ...findSession(cwd, id, { closed: true }), closedAt: new Date().toISOString() }
  saveSession(cwd, session)
  appendLine(cwd, {
    ts: session.closedAt,
    session: id,
    op: 'close',
    args: {},
    ok: true,
    code: null,
    ms: 0,
    treeHash: null,
    interrupts: null,
  })
  return session
}

/** The lines that say what else a call saw */
function seen(interrupted: readonly string[]): string[] {
  return interrupted.length === 0 ? [] : [`interrupted: ${interrupted.join(', ')}`]
}

/** Where observe --screenshot writes (iter-1): with no path, into the session's screens/; at a path
 *  outside the project, there and a copy in screens/, which the transcript keeps, so that the
 *  evidence of a report stays with the session */
function shotPaths(cwd: string, id: string, given: string): { path: string; copy?: string } {
  const screens = join(sessionDir(cwd, id), 'screens')
  if (given === '') return { path: join(screens, `observe-${Date.now()}.png`) }
  const path = resolve(cwd, given)
  const inside = relative(cwd, path)
  if (!inside.startsWith('..') && !isAbsolute(inside)) return { path }
  return { path, copy: join(screens, `${Date.now()}-${basename(path)}`) }
}

export interface ObserveParams {
  sessionId?: string
  scope?: string
  screenshot?: string
  full?: boolean
}

/** observe: the screen as an outline with eN refs, which refs.json keeps till the next observe. A
 *  screen whose outline the last observe sent is `unchanged`, and its outline not sent again: its
 *  refs are, which spares an agent that reads them alone a second call */
/** What a popup alone in the tree means, and what to do about it (iter-3), on the session's
 *  platform: iOS has no BACK */
function popupSaid(
  { x, y, width, height }: NonNullable<Line['popup']>,
  platform: Session['device']['platform'],
): string {
  return (
    `the screen's tree has a window of ${width}x${height} at (${x},${y}) alone, a popup's: ` +
    (platform === 'ios'
      ? "iOS leaves what is behind it out of the tree while it is up, the App's screen too. " +
        'Close it, a tap on its close or cancel button or outside it, to reach that'
      : "Android leaves what is behind it out of the tree while it is up, the App's screen too. " +
        'Close it, act press BACK or a tap outside it, to reach that')
  )
}

export function observe({ sessionId, ...args }: ObserveParams, deps: Deps): Promise<Output> {
  const more: Pick<Line, 'screenshot' | 'outline' | 'popup'> = {}
  return call(
    deps,
    sessionId,
    'observe',
    args,
    async (session, device) => {
      const scope = args.scope === undefined ? undefined : readRef(deps.cwd, session.id, args.scope)
      const { screen, hook } = await device()
      let tree: ViewNode[]
      let node: ViewNode | undefined
      if (scope === undefined) {
        tree = await screen.viewTree()
      } else {
        ;[node] = await rebuild(screen, scope.locator).nodes()
        // The tree nodes() matched in, after any interrupt
        tree = hook.lastTree!
        if (node === undefined) {
          throw new TurtleError('STALE_REF', `${args.scope} matches nothing on the screen now`, {
            hint: `turtle observe -s ${session.id} reads the screen again`,
            data: { ref: args.scope },
          })
        }
      }
      // An executor's session reaches by its place what nothing else locates: agent.act is for that
      const positional = session.executor !== undefined
      const { outline: text, refs, hash } = outline(tree, node, { positional })
      const unchanged = hash === session.hash && !args.full
      const shot =
        args.screenshot === undefined ? null : shotPaths(deps.cwd, session.id, args.screenshot)
      const screenshot = shot && (shot.copy ?? shot.path)
      // Before the refs and the hash change: an observe that fails, which the agent saw nothing of,
      // leaves them the last one's
      if (shot !== null) {
        mkdirSync(dirname(shot.path), { recursive: true })
        await screen.screenshot({ path: shot.path })
        if (shot.copy !== undefined) {
          mkdirSync(dirname(shot.copy), { recursive: true })
          copyFileSync(shot.path, shot.copy)
        }
        more.screenshot = screenshot!
      }
      // The outline, evidence of what the screen showed, once a screen: an observe of the same one
      // names the same file (iter-2). An executor's session has no report to show it in
      if (text !== '' && session.executor === undefined) {
        const file = join(sessionDir(deps.cwd, session.id), 'screens', `outline-${hash}.txt`)
        if (!existsSync(file)) {
          mkdirSync(dirname(file), { recursive: true })
          writeFileSync(file, `${text}\n`)
        }
        more.outline = file
      }
      // A popup alone in the tree, the screen behind it left out (iter-3), read before the refs and
      // the hash change (review 2)
      const popup = popupAlone(tree, await hook.screenSize())
      if (popup !== null) more.popup = popup
      writeRefs(deps.cwd, session.id, refs)
      // As session.json is now: an executor's act may have counted itself in it meanwhile
      saveSession(deps.cwd, { ...findSession(deps.cwd, session.id, { closed: true }), hash })
      const interrupted = [...hook.handled]
      // An empty outline, the same screen again or not, is mostly a screen on its way to the next
      const lines = [
        text === ''
          ? 'empty: nothing to list, the screen may be changing: observe again'
          : unchanged
            ? 'unchanged: the screen is as the last observe saw it'
            : text,
        ...(popup === null ? [] : [`popup: ${popupSaid(popup, session.device.platform)}`]),
        ...seen(interrupted),
        ...(screenshot === null ? [] : [`screenshot: ${screenshot}`]),
        `hash: ${hash}`,
      ]
      return {
        data: {
          hash,
          unchanged,
          interrupted,
          ...(!unchanged && { outline: text }),
          refs,
          screenshot,
          ...(popup !== null && { popup }),
        },
        text: `${lines.join('\n')}\n`,
      }
    },
    more,
  )
}

/** What act and expect end with: the line of code, whether its locator needs nth() to pick its
 *  node, and the interrupts handled on the way */
function echo(
  code: string,
  suggestion: Suggestion | undefined,
  handled: string[],
  notes: string[] = [],
): Output {
  const ambiguous = suggestion?.ambiguous === true
  const lines = [
    code,
    ...(ambiguous
      ? ['ambiguous: nth() picks it, since nothing matches it alone; a testID would']
      : []),
    ...notes,
    ...seen(handled),
  ]
  return {
    data: { code, ambiguous, interrupted: [...handled] },
    text: `${lines.join('\n')}\n`,
  }
}

type Button = Parameters<Screen['pressButton']>[0]

export interface ActParams {
  sessionId?: string
  action?: 'tap' | 'fill' | 'swipe' | 'press' | 'launch' | 'deeplink' | 'back'
  ref?: string
  /** In place of a ref, the element by its testID or its text, as expect takes them (iter-2) */
  id?: string
  byText?: string
  /** What fill types */
  text?: string
  direction?: Direction
  button?: Button
  url?: string
  snapshot?: string
  /** tap: where on the element, "x,y" as shares of its width and height (iter-3) */
  at?: string
  /** swipe: how far, as a share of the element, and how long, in ms (iter-3): text on the command
   *  line, numbers as the tool table has them (review 4) */
  distance?: string | number
  duration?: string | number
  /** tap: how many taps at the one place, and the ms between two (iter-3) */
  times?: string | number
  interval?: string | number
  /** launch: the App brought back to the front as it was, not stopped first (iter-3) */
  resume?: boolean
}

/** A number the command line gave, or USAGE naming its flag (iter-3) */
function numberOf(flag: string, given: string | number): number {
  const value = Number(given)
  if (String(given).trim() === '' || !Number.isFinite(value)) {
    throw usage(`act ${flag} takes a number, not ${given}`)
  }
  return value
}

/** --at as a position on the element, "0.1,0.5", or USAGE (iter-3) */
function atOf(given: string): { x: number; y: number } {
  const parts = given.split(',').map((part) => part.trim())
  const [x, y] = parts.map(Number)
  const share = (value: number | undefined) =>
    value !== undefined && Number.isFinite(value) && value >= 0 && value <= 1
  if (parts.length !== 2 || parts.some((part) => part === '') || !share(x) || !share(y)) {
    throw usage(`act tap --at takes x,y, each a share of the element from 0 to 1, not ${given}`)
  }
  return { x: x!, y: y! }
}

/** What a tap of an element's center hits, when a clickable child covers it there: said, as the
 *  tap went to that child (iter-3) */
function coveredSaid(
  tree: ViewNode[] | null,
  hook: Connection['hook'],
  locator: Locator,
): string[] {
  if (tree === null) return []
  const node = hook.matchIn(locator, tree).find(({ isVisible }) => isVisible)
  if (node === undefined) return []
  const { x, y, width, height } = node.bounds
  const child = coveringAt(node, { x: x + width / 2, y: y + height / 2 })
  if (child === undefined) return []
  const id = shortId(child)
  const what = child.text
    ? `"${child.text}"`
    : child.label
      ? `label="${child.label}"`
      : id
        ? `id=${id}`
        : child.type
  const at = `(${child.bounds.x},${child.bounds.y},${child.bounds.width},${child.bounds.height})`
  return [
    `covered: the center of ${locator.describe()} is on ${what} ${at}, a clickable child, which ` +
      'took the tap: --at x,y taps another part of the element',
  ]
}

/** What each action takes, besides the session and the element: tap and fill act on one, swipe on
 *  one or on the screen, the others on none */
const ACTIONS: Record<
  NonNullable<ActParams['action']>,
  Exclude<keyof ActParams, 'sessionId' | 'ref' | 'id' | 'byText'>[]
> = {
  tap: [],
  fill: ['text'],
  swipe: ['direction'],
  press: ['button'],
  launch: [],
  deeplink: ['url'],
  back: [],
}

/** Whether an action needs its element, may go without, or takes none */
const ON_ELEMENT: Partial<Record<NonNullable<ActParams['action']>, 'one' | 'optional'>> = {
  tap: 'one',
  fill: 'one',
  swipe: 'optional',
}

/** act: one action, through the façade on the ref's locator, as `run` does it; it echoes the line
 *  of code that does the same in a case, and the transcript keeps it structured. In an executor's
 *  session the harness holds it to its budget and its loop guard, and it launches nothing */
export function act({ sessionId, ...args }: ActParams, deps: Deps): Promise<Output> {
  const more: Pick<Line, 'act'> = {}
  return call(
    deps,
    sessionId,
    'act',
    args,
    async (session, device) => acting(session, device, args, deps, more),
    more,
  )
}

async function acting(
  session: Session,
  device: () => Promise<Connection>,
  args: Omit<ActParams, 'sessionId'>,
  deps: Deps,
  more: Pick<Line, 'act'>,
): Promise<Output> {
  check('act', args)
  const { action, ref, id, byText, text, direction, button, url, snapshot, at } = args
  if (at !== undefined && action !== 'tap') throw usage(`act ${action} takes no --at: tap does`)
  const position = at === undefined ? undefined : atOf(at)
  if (args.resume === true && action !== 'launch') {
    throw usage(`act ${action} takes no --resume: launch does`)
  }
  if (args.resume === true && snapshot !== undefined) {
    throw usage(
      'act launch takes --snapshot or --resume: a snapshot is put back with the App stopped',
    )
  }
  const swiping = { distance: args.distance, duration: args.duration }
  for (const [name, given] of Object.entries(swiping)) {
    if (given === undefined) continue
    if (action !== 'swipe') throw usage(`act ${action} takes no --${name}: swipe does`)
    // A share of the element, which a swipe of the screen has none of
    if (ref === undefined && id === undefined && byText === undefined) {
      throw usage(`act swipe --${name} is for an element's swipe: give its ref, --id or --text`)
    }
  }
  const distance =
    swiping.distance === undefined ? undefined : numberOf('--distance', swiping.distance)
  const duration =
    swiping.duration === undefined ? undefined : numberOf('--duration', swiping.duration)
  for (const [name, given] of Object.entries({ times: args.times, interval: args.interval })) {
    if (given !== undefined && action !== 'tap')
      throw usage(`act ${action} takes no --${name}: tap does`)
  }
  const times = args.times === undefined ? undefined : numberOf('--times', args.times)
  const interval = args.interval === undefined ? undefined : numberOf('--interval', args.interval)
  const element = ON_ELEMENT[action!]
  const located = [ref, id, byText].filter((given) => given !== undefined).length
  if ((element === 'one' && located !== 1) || located > (element === undefined ? 0 : 1)) {
    throw usage(
      element === undefined
        ? `act ${action} takes no element: no ref, --id or --text`
        : `act ${action} takes ${element === 'one' ? 'one' : 'at most one'} of a ref, --id and --text`,
    )
  }
  const missing = ACTIONS[action!].filter((key) => args[key] === undefined)
  if (missing.length > 0) throw usage(`act ${action} takes ${missing.join(' and ')}`)
  const suggestion = ref === undefined ? undefined : readRef(deps.cwd, session.id, ref)
  if (session.executor !== undefined) {
    if (action === 'launch') {
      throw usage("an executor's session does not launch the App: the case does that")
    }
    // agent.act's replay cache rebuilds an action from its ref's locator alone (iter-2), and
    // keeps none of a gesture's options (iter-3)
    const options = [at, distance, duration, times, interval].some((given) => given !== undefined)
    if (id !== undefined || byText !== undefined || options) {
      throw usage(
        "an executor's session acts on refs, which its replay cache keeps: no --id or --text, and none of a gesture's options",
      )
    }
    const what = [action, suggestion?.code ?? null, text, direction, button, url]
    guard(deps.cwd, session, JSON.stringify(what))
  }
  const { screen, app, hook } = await device()
  // By the ref's locator, or by the testID or the text, as expect builds them (iter-2)
  const locator = suggestion
    ? rebuild(screen, suggestion.locator)
    : id !== undefined
      ? screen.getByTestId(id)
      : byText !== undefined
        ? screen.getByText(byText)
        : undefined
  const on = locator ? `screen.${locator.describe()}` : 'screen'
  let code: string
  const notes: string[] = []
  switch (action) {
    case 'tap': {
      const given = Object.fromEntries(
        Object.entries({ position, times, interval }).filter(([, value]) => value !== undefined),
      )
      const opts = Object.keys(given).length === 0 ? undefined : given
      await locator!.tap(opts)
      code = `${on}.tap(${literal(opts)})`
      // The tree the tap was aimed by: a child that covers the center took it (iter-3)
      if (position === undefined) notes.push(...coveredSaid(hook.lastTree, hook, locator!))
      break
    }
    case 'fill':
      await locator!.fill(text!)
      code = `${on}.fill(${literal(text)})`
      break
    case 'swipe': {
      const given = Object.fromEntries(
        Object.entries({ distance, duration }).filter(([, value]) => value !== undefined),
      )
      const opts = Object.keys(given).length === 0 ? undefined : given
      if (locator) await locator.swipe(direction!, opts)
      else await screen.swipe(direction!)
      code = `${on}.swipe(${literal(direction)}${opts === undefined ? '' : `, ${literal(opts)}`})`
      break
    }
    case 'press':
      await screen.pressButton(button!)
      code = `screen.pressButton(${literal(button)})`
      break
    case 'back':
      await screen.pressButton('BACK')
      code = "screen.pressButton('BACK')"
      break
    case 'launch': {
      const opts = args.resume === true ? { snapshot, resume: true } : { snapshot }
      await app.launch(opts)
      code = `app.launch(${literal(opts)})`
      break
    }
    default:
      await app.deeplink(url!)
      code = `app.deeplink(${literal(url)})`
  }
  more.act = {
    action: action!,
    ...(suggestion !== undefined && { locator: suggestion.locator }),
    ...Object.fromEntries(
      Object.entries({
        id,
        byText,
        text,
        direction,
        button,
        url,
        position,
        distance,
        duration,
        times,
        interval,
        resume: args.resume === true ? true : undefined,
      }).filter(([, v]) => v !== undefined),
    ),
    code: `await ${code}`,
  }
  return echo(`await ${code}`, suggestion, hook.handled, notes)
}

export interface ExpectParams {
  sessionId?: string
  matcher?: string
  ref?: string
  expected?: string | number
  attribute?: string
  /** The header toHaveHeader reads, by its name */
  header?: string
  ai?: string
  /** In place of a ref, the element by its testID or its text, which no observe needs to have seen:
   *  one yet to show, or one gone (iter-1) */
  id?: string
  text?: string
  /** How long the matcher keeps reading, in ms, in place of 5 s (iter-1) */
  timeout?: number | string
  /** With --ai, the ref of the part of the screen the question is about, as expect.ai()'s scope
   *  (iter-2) */
  scope?: string
  /** size: the least width and height, in dp (iter-3) */
  minWidth?: number | string
  minHeight?: number | string
  /** texts: the id each item's text in the list has, id=testID (stage 2) */
  item?: string
}

/** --timeout as a whole number of ms above 0, or none */
function timeoutOf(given: number | string | undefined): number | undefined {
  if (given === undefined) return undefined
  const ms = Number(given)
  if (!Number.isInteger(ms) || ms <= 0) {
    throw usage(`expect --timeout takes a whole number of ms above 0, not ${given}`)
  }
  return ms
}

/** The network matchers, as a case calls them on net.request() or net.requests(): what each takes
 *  besides the request's key, in its order (intent-acceptance) */
const REQUEST_MATCHERS: Record<string, [string, ...('header' | 'expected')[]]> = {
  status: ['toHaveStatus', 'expected'],
  json: ['toHaveJson', 'expected'],
  header: ['toHaveHeader', 'header', 'expected'],
  query: ['toHaveQuery', 'expected'],
  requests: ['toHaveLength', 'expected'],
  item: ['toHaveItem', 'expected'],
}

/** A rule key, METHOD:[host]/path, as tunnel and net.request() take it */
const KEY = /^[A-Z]+:\S+$/

/** A request by its seq in tunnel's log */
const SEQ = /^\d+$/

/** Each matcher as a case calls it, and what it takes besides the ref, in its order */
const MATCHERS: Record<string, [string, ...('attribute' | 'expected')[]]> = {
  visible: ['toBeVisible'],
  hidden: ['toBeHidden'],
  text: ['toHaveText', 'expected'],
  containText: ['toContainText', 'expected'],
  value: ['toHaveValue', 'expected'],
  count: ['toHaveCount', 'expected'],
  enabled: ['toBeEnabled'],
  disabled: ['toBeDisabled'],
  checked: ['toBeChecked'],
  selected: ['toBeSelected'],
  focused: ['toBeFocused'],
  attribute: ['toHaveAttribute', 'attribute', 'expected'],
  // The other element, the value expected: a ref, id= or text= (iter-3)
  above: ['toBeAbove', 'expected'],
  below: ['toBeBelow', 'expected'],
  leftOf: ['toBeLeftOf', 'expected'],
  rightOf: ['toBeRightOf', 'expected'],
  inside: ['toBeInside', 'expected'],
  size: ['toHaveSize'],
  // The items' texts, a JSON array, and --item: a list read to its end, in one pass (stage 2)
  texts: ['toHaveTexts', 'expected'],
}

/** The other element of a layout matcher, as the session names it: a ref, id=testID or
 *  text=text (iter-3) */
function otherOf(
  given: string,
  matcher: string,
  screen: Screen,
  cwd: string,
  sessionId: string,
): Locator {
  if (/^e\d+$/.test(given)) return rebuild(screen, readRef(cwd, sessionId, given).locator)
  if (given.startsWith('id=') && given.length > 3) return screen.getByTestId(given.slice(3))
  if (given.startsWith('text=') && given.length > 5) return screen.getByText(given.slice(5))
  throw usage(
    `expect ${matcher} takes the other element as a ref, id=testID or text=text, not ${given}`,
  )
}

/** texts' --item: the id each item's text has, id=testID, as a ref or a text finds one item alone
 *  (final review) */
function itemOf(given: string, screen: Screen): Locator {
  if (given.startsWith('id=') && given.length > 3) return screen.getByTestId(given.slice(3))
  throw usage(
    `expect texts takes --item as id=testID, the id each item's text has, not ${given}: a ref or a text finds one item alone`,
  )
}

/** texts' value: the items' texts in order, a JSON array of strings (stage 2) */
function textsOf(given: string): string[] {
  let texts: unknown
  try {
    texts = JSON.parse(given)
  } catch {
    texts = undefined
  }
  if (!Array.isArray(texts) || !texts.every((text) => typeof text === 'string')) {
    throw usage(`expect texts takes the items' texts as a JSON array of strings, not ${given}`)
  }
  return texts
}

/** size's --min-width and --min-height, dp above 0, one at least (iter-3); pt on iOS */
function sizeOf({ minWidth, minHeight }: Omit<ExpectParams, 'sessionId'>) {
  const dp = (flag: string, given: number | string | undefined) => {
    if (given === undefined) return undefined
    const value = Number(given)
    if (!(Number.isFinite(value) && value > 0)) {
      throw usage(`expect size ${flag} takes dp above 0, not ${given}`)
    }
    return value
  }
  const size = { minWidth: dp('--min-width', minWidth), minHeight: dp('--min-height', minHeight) }
  if (size.minWidth === undefined && size.minHeight === undefined) {
    throw usage('expect size takes --min-width or --min-height, in dp, or both')
  }
  return Object.fromEntries(Object.entries(size).filter(([, value]) => value !== undefined))
}

/** The attributes an element has, which an attribute it does not have fails without naming
 *  (iter-3): its raw ones, as the platform reported them, which toHaveAttribute reads */
function attributesOf(node: ViewNode): string[] {
  return Object.keys(node.raw ?? {})
    .filter((name) => name !== 'children')
    .sort()
}

/** turtle's expect outside a run: Playwright's default timeout, as a case has it when the config
 *  sets none. A session asserts on refs, never softly, so neither Playwright's runner nor its
 *  expect is loaded. `log` takes what each matcher compared */
const expectOutsideRun = (log?: Runner['log']) =>
  createExpect({
    timeout: () => 5_000,
    failSoftly: (error) => {
      throw error
    },
    log,
  })
const outsideRun = expectOutsideRun()

/** expect --ai: the judge turtle.config.ts names, on the screen as it is now, as expect.ai() asks
 *  it in a case, in a task directory of the session's; the verdict, and the line of code. A verdict
 *  that is not holds is AI_ASSERTION_FAILED, as in a case */
async function expectAi(
  question: string,
  scopeRef: string | undefined,
  session: Session,
  device: () => Promise<Connection>,
  deps: Deps,
  more: Pick<Line, 'expect'>,
): Promise<Output> {
  const scope = scopeRef === undefined ? undefined : readRef(deps.cwd, session.id, scopeRef)
  const config = (await loadConfig(deps.cwd)).metadata.turtle.judge
  if (config === undefined) {
    throw new TurtleError(
      'JUDGE_UNAVAILABLE',
      'expect --ai takes a judge: turtle.config.ts has none',
      {
        hint:
          "judge: { mode: 'command', command: [...] } in turtle.config.ts: copy one from turtle's " +
          'package, assets/templates/ai-claude.txt or ai-codex.txt. turtle init writes one only ' +
          'into a config it creates',
      },
    )
  }
  const { screen, hook } = await device()
  const taskDir = join(sessionDir(deps.cwd, session.id), `ai-${Date.now()}`)
  // The part of the screen the judge is asked about, as a case scopes it (iter-2)
  const scoped = scope && rebuild(screen, scope.locator)
  const opts = scoped ? `, { scope: screen.${scoped.describe()} }` : ''
  const code = `await expect.ai(${literal(question)}${opts})`
  more.expect = { code, taskDir }
  const judged = await judge({
    config,
    project: deps.cwd,
    taskDir,
    question,
    read: () => screen.viewTree(),
    screenshot: (clip) => screen.screenshot(clip && { clip }),
    ...(scoped && { scope: scoped }),
  })
  if (judged.verdict !== 'holds') throw aiFailure(judged)
  const lines = [
    `${judged.verdict} (${judged.confidence}): ${judged.reason}`,
    code,
    ...seen(hook.handled),
  ]
  return {
    data: { code, verdict: judged, taskDir, interrupted: [...hook.handled] },
    text: `${lines.join('\n')}\n`,
  }
}

/** The session's tunnel, or CONFIG_INVALID: none in turtle.config.ts, or one that did not answer as
 *  the session opened */
function tunnelOf(session: Session): NonNullable<Session['network']> {
  const { network } = session
  if (network !== null) return network
  throw new TurtleError(
    'CONFIG_INVALID',
    `session ${session.id} has no tunnel to read requests from: turtle.config.ts names none, or it did not answer as the session opened`,
    {
      hint:
        "With no tunnel in turtle.config.ts, name one there: net: { adminUrl: 'http://127.0.0.1:8000' }. " +
        `With one that did not answer: turtle session close -s ${session.id}, then open a session again once turtle doctor says the tunnel is ok`,
    },
  )
}

/** net.redact, kept in session.json since the calls after open read no turtle.config.ts */
const redactOf = (net: NetConfig) => (net && net.redact ? { redact: net.redact } : {})

/** A net of the session's tunnel for one call: its rules, its faults and the names to redact */
function netOf(
  network: NonNullable<Session['network']>,
  cwd: string,
  since: number,
  faulted?: Touched,
): CaseNet {
  return new CaseNet(network.adminUrl, cwd, since, { faulted, redact: network.redact })
}

/** A network matcher on the requests tunnel logged since the session opened, or since its last
 *  verdict or finding: as a case's on net.request() or net.requests(), with the same message when
 *  it fails, and the line of code that makes it in a case. It reaches no device */
async function expectRequest(
  args: Omit<ExpectParams, 'sessionId'>,
  session: Session,
  deps: Deps,
  more: Pick<Line, 'expect'>,
): Promise<Output> {
  const [name, ...takes] = REQUEST_MATCHERS[args.matcher!]!
  const given = args.ref
  // On net.requests(): a count, and an item in any of the requests
  const many = args.matcher === 'requests' || args.matcher === 'item'
  // One request by its seq, as `turtle requests` lists them (iter-1): a count takes a key
  const bySeq = given !== undefined && SEQ.test(given) && !many
  if (given === undefined || !(KEY.test(given) || bySeq)) {
    throw usage(
      `expect ${args.matcher} takes a request key, METHOD:host/path as a scenario writes it` +
        `${many ? '' : ', or the seq of one request'}, not ${given ?? 'nothing'}`,
    )
  }
  const key = given
  const target = bySeq ? Number(given) : given
  if (takes.some((take) => args[take] === undefined)) {
    throw usage(`expect ${args.matcher} takes ${['a request key', ...takes].join(' and ')}`)
  }
  const values = takes.map((take) => {
    if (take === 'header') return args.header
    const expected = String(args.expected)
    if (args.matcher === 'json' || args.matcher === 'query' || args.matcher === 'item') {
      let parsed: unknown
      try {
        parsed = JSON.parse(expected)
      } catch {
        throw usage(`expect ${args.matcher} takes JSON, not ${expected}`)
      }
      // A query is its parameters by name: anything but an object would hold for every request
      if (
        args.matcher === 'query' &&
        (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
      ) {
        throw usage(`expect query takes a JSON object of the parameters, not ${expected}`)
      }
      return parsed
    }
    if (args.matcher === 'header') return expected
    const number = Number(expected)
    if (!Number.isInteger(number)) {
      throw usage(`expect ${args.matcher} takes a whole number, not ${expected}`)
    }
    return number
  })
  const network = tunnelOf(session)
  const net = netOf(network, deps.cwd, network.since ?? 0)
  // The seqs the matcher read last, passed or failed, rather than those of a read after it
  let seqs: number[] = []
  const requests = net.requests({ key })
  const matcherOf = many
    ? new NetRequests({ key }, requests.exchange, async () => (seqs = await requests.read()))
    : new NetRequest(target, async () => {
        const exchange = await net.request(target).read()
        seqs = exchange === null ? [] : [exchange.seq]
        return exchange
      })
  const on = many ? `net!.requests(${literal({ key })})` : `net!.request(${literal(target)})`
  const timeout = timeoutOf(args.timeout)
  values.push(...(timeout === undefined ? [] : [{ timeout }]))
  const code =
    `await expect(${on}).${name}(${values.map(literal).join(', ')})` +
    (bySeq ? ` // seq ${target}: this session's alone; a case names the request by its key` : '')
  more.expect = { code }
  // An item that holds is in one request of those read: the one the matcher logs
  let holdsIn: number | undefined
  const expectHere =
    args.matcher === 'item'
      ? expectOutsideRun(({ assertion }) => void (holdsIn = assertion?.seq))
      : outsideRun
  const matchers = expectHere(matcherOf as never) as unknown as Record<
    string,
    (...values: unknown[]) => Promise<void>
  >
  // A key that matches more than one request: request() read the newest, which may not be the one
  // meant (iter-1). Said, never refused, as the same key in a case reads the same one
  let matched: number[] | undefined
  try {
    await matchers[name]!(...values)
  } finally {
    if (holdsIn !== undefined) seqs = [holdsIn]
    if (typeof target === 'string' && !many) {
      const all = await net
        .requests({ key: target })
        .read()
        .catch(() => [])
      if (all.length > 1) matched = all
    }
    more.expect = { code, seqs, ...(matched && { matched }) }
  }
  const echoed = echo(code, undefined, [])
  const note = matched && [
    `matched ${matched.length} requests: seq ${matched.join(', ')}; read ${seqs.join(', ')}, ` +
      'the newest; give a seq to read another',
  ]
  return {
    text: note ? `${echoed.text}${note.join('\n')}\n` : echoed.text,
    data: { code, ambiguous: false, interrupted: [], seqs, ...(matched && { matched }) },
  }
}

/** expect: one assertion through turtle's expect, with the timeout it has outside a run, and the
 *  line of code that makes it in a case. A failure is the matcher's, with its Tier0Failure. With
 *  --ai, the judge's verdict instead; with a network matcher, on a request */
export function expect({ sessionId, ...args }: ExpectParams, deps: Deps): Promise<Output> {
  const more: Pick<Line, 'expect' | 'popup'> = {}
  return call(
    deps,
    sessionId,
    'expect',
    args,
    async (session, device) => {
      if (args.ai !== undefined) return expectAi(args.ai, args.scope, session, device, deps, more)
      if (args.scope !== undefined) {
        throw usage('expect --scope goes with --ai: a matcher takes a ref, --id or --text')
      }
      if (args.matcher === undefined)
        throw usage('expect takes a matcher, or --ai and its question')
      check('expect', args)
      if (Object.hasOwn(REQUEST_MATCHERS, args.matcher)) {
        if (args.id !== undefined || args.text !== undefined) {
          throw usage(`expect ${args.matcher} takes a request key, and no --id or --text`)
        }
        return expectRequest(args, session, deps, more)
      }
      const [name, ...takes] = MATCHERS[args.matcher!]!
      // A ref's locator finds its one element: a count of it is 1 whatever the screen (iter-2)
      if (args.matcher === 'count' && args.ref !== undefined) {
        throw usage(
          "expect count takes --id or --text: a ref's locator finds that one element, so it counts 1",
        )
      }
      const located = [args.ref, args.id, args.text].filter((given) => given !== undefined)
      // A value the matcher does not take: with --id or --text, a ref given as well
      const stray = args.expected !== undefined && !takes.includes('expected')
      if (located.length !== 1 || stray || takes.some((key) => args[key] === undefined)) {
        throw usage(
          `expect ${args.matcher} takes ${['one of a ref, --id and --text', ...takes].join(' and ')}`,
        )
      }
      const sizing = args.minWidth !== undefined || args.minHeight !== undefined
      if (sizing && args.matcher !== 'size') {
        throw usage(`expect ${args.matcher} takes no --min-width or --min-height: size does`)
      }
      const texts = args.matcher === 'texts'
      if (texts !== (args.item !== undefined)) {
        throw usage(
          texts
            ? "expect texts takes --item: the id each item's text has, id=testID"
            : `expect ${args.matcher} takes no --item: texts does`,
        )
      }
      if (texts && args.timeout !== undefined) {
        throw usage('expect texts takes no --timeout: it reads the list once, to its end')
      }
      const timeout = timeoutOf(args.timeout)
      const layout = (LAYOUT as readonly string[]).includes(args.matcher!)
      const values: unknown[] = takes.map((key) =>
        key === 'attribute'
          ? args.attribute
          : args.matcher === 'count'
            ? Number(args.expected)
            : String(args.expected),
      )
      if (args.matcher === 'count' && !Number.isInteger(values[0])) {
        throw usage(`expect count takes a whole number, not ${args.expected}`)
      }
      if (texts) values[0] = textsOf(String(args.expected))
      if (args.matcher === 'size') values.push(sizeOf(args))
      values.push(...(timeout === undefined ? [] : [{ timeout }]))
      const suggestion =
        args.ref === undefined ? undefined : readRef(deps.cwd, session.id, args.ref)
      const { screen, hook } = await device()
      const locator = suggestion
        ? rebuild(screen, suggestion.locator)
        : args.id !== undefined
          ? screen.getByTestId(args.id)
          : screen.getByText(args.text!)
      // The other element, in place of the value expected (iter-3)
      if (layout)
        values[0] = otherOf(String(args.expected), args.matcher!, screen, deps.cwd, session.id)
      // A list's item, the one option of texts (stage 2)
      if (texts) values.push({ item: itemOf(args.item!, screen) })
      const matchers = outsideRun(locator) as unknown as Record<
        string,
        (...values: unknown[]) => Promise<void>
      >
      // The other element as the case writes it, on the screen (iter-3); a list's item too
      const written = values.map((value, i) =>
        layout && i === 0
          ? `screen.${(value as Locator).describe()}`
          : texts && i === 1
            ? `{ item: screen.${(value as { item: Locator }).item.describe()} }`
            : literal(value),
      )
      const code = `await expect(screen.${locator.describe()}).${name}(${written.join(', ')})`
      more.expect = { code }
      try {
        await matchers[name]!(...values)
      } catch (error) {
        // An attribute the element does not have: the ones it has (iter-3)
        const failure = error instanceof TurtleError ? (error.data as Tier0Failure) : undefined
        if (
          args.matcher === 'attribute' &&
          failure?.kind === 'mismatch' &&
          failure.actual === null
        ) {
          const tree = hook.lastTree ?? []
          const matched = hook.matchIn(locator, tree)
          const node = matched.find(({ isVisible }) => isVisible) ?? matched[0]
          if (node !== undefined) {
            const attributes = attributesOf(node)
            Object.assign(error as TurtleError, {
              hint:
                `It has no ${args.attribute}: it has ${attributes.join(', ')}. On Android, label ` +
                'is its content-desc, identifier its resource-id, type its class, placeholder its hint',
              data: { ...failure, attributes },
            })
          }
        }
        // Nothing found, under a popup that keeps the screen behind it out of the tree (iter-3)
        const popup =
          error instanceof TurtleError &&
          (error.data as { kind?: string } | undefined)?.kind === 'not-found' &&
          hook.lastTree
            ? popupAlone(hook.lastTree, await hook.screenSize())
            : null
        if (popup !== null) {
          more.popup = popup
          Object.assign(error as TurtleError, { hint: popupSaid(popup, session.device.platform) })
        }
        throw error
      }
      // What the check that passed says less than it seems to (iter-2)
      const weak = weakness(args, suggestion, locator.describe(), deps.cwd, session.id)
      if (weak) more.expect = { code, weak: weak.kind }
      return echo(code, suggestion, hook.handled, weak ? [weak.said] : [])
    },
    more,
  )
}

/** The text a locator finds its element by, when that is all it finds it by: --text, or a ref
 *  whose locator is a text and nothing more */
function textOf(args: Omit<ExpectParams, 'sessionId'>, suggestion: Suggestion | undefined) {
  if (args.text !== undefined) return args.text
  const [level, ...more] = suggestion?.locator ?? []
  return level !== undefined && more.length === 0 && 'text' in level ? level.text : undefined
}

/** How a check that passed says less than it seems to (iter-2), with what to say of it. `self`: a
 *  text or containText that finds its element by the text it checks holds wherever that text is.
 *  `unseen`: hidden by --id or --text, where no check or action of the session found that locator
 *  before, holds as well for a locator that never matched, a typo in it say */
function weakness(
  args: Omit<ExpectParams, 'sessionId'>,
  suggestion: Suggestion | undefined,
  locator: string,
  cwd: string,
  id: string,
): { kind: 'self' | 'unseen'; said: string } | undefined {
  const text = textOf(args, suggestion)
  const expected = args.expected === undefined ? undefined : String(args.expected)
  if (
    (args.matcher === 'text' || args.matcher === 'containText') &&
    text !== undefined &&
    expected !== undefined &&
    (text.includes(expected) || expected.includes(text))
  ) {
    return {
      kind: 'self',
      said:
        'weak: it finds the element by the text it checks, so it holds wherever that text is on ' +
        "the screen: check it on a testID, the element's or its container's (containText --id <id>)",
    }
  }
  if (args.matcher !== 'hidden' || (args.id === undefined && args.text === undefined)) {
    return undefined
  }
  // The locator as code writes it, without the options a ref's may have
  const call =
    args.id !== undefined ? `getByTestId(${literal(args.id)}` : `getByText(${literal(args.text)}`
  const found = readTranscript(cwd, id).some(
    (line) =>
      line.ok &&
      // A hidden check that passed found nothing; one weak by its text found it all the same
      ((line.op === 'expect' &&
        line.expect?.code.includes(call) &&
        !line.expect.code.includes('.toBeHidden(')) ||
        (line.op === 'act' && line.act?.code.includes(call))),
  )
  if (found) return undefined
  return {
    kind: 'unseen',
    said:
      `unseen: no check or action of this session found ${locator} before, and hidden holds as ` +
      'well for a locator that never matched, a typo say: check it visible before the action ' +
      'that should take it away',
  }
}

export interface ScreenshotParams {
  sessionId?: string
  scope?: string
  output?: string
}

/** screenshot: the screen, or the element a ref locates, to `output`, or into the session */
export function screenshot({ sessionId, ...args }: ScreenshotParams, deps: Deps): Promise<Output> {
  const more: Pick<Line, 'screenshot'> = {}
  return call(
    deps,
    sessionId,
    'screenshot',
    args,
    async (session, device) => {
      const scope = args.scope === undefined ? undefined : readRef(deps.cwd, session.id, args.scope)
      const path = resolve(
        deps.cwd,
        args.output ?? join(sessionDir(deps.cwd, session.id), `screenshot-${Date.now()}.png`),
      )
      const { screen, hook } = await device()
      if (scope === undefined) {
        await screen.screenshot({ path })
      } else {
        const png = await rebuild(screen, scope.locator).screenshot()
        mkdirSync(dirname(path), { recursive: true })
        writeFileSync(path, png)
      }
      // Once it is there: an acceptance report shows it as evidence
      more.screenshot = path
      return {
        data: { path, interrupted: [...hook.handled] },
        text: `${[path, ...seen(hook.handled)].join('\n')}\n`,
      }
    },
    more,
  )
}

export interface RequestsParams {
  sessionId?: string
  /** One request to show and save, by its seq */
  seq?: string | number
  /** Only the requests this key matches */
  key?: string
  /** From the session's start, not the last verdict or finding */
  all?: boolean
  /** With a seq: the one field of its response's body to print, whole (iter-2) */
  path?: string
}

/** A field of a JSON body by its path, a.b[0].c or a.b.0.c, as `requests <seq> --path` reads it,
 *  or USAGE that says how far it went and what it found there (iter-2) */
function fieldOf(body: unknown, path: string, seq: number): unknown {
  const parts = path
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter((part) => part !== '')
  if (parts.length === 0) throw usage(`requests --path takes the path of a field, not ${path}`)
  let value = body
  for (const [index, part] of parts.entries()) {
    const at = parts.slice(0, index).join('.') || 'the body'
    if (typeof value !== 'object' || value === null) {
      throw usage(`seq ${seq}: ${at} is no object or list, so it has no ${part}`)
    }
    if (!Object.hasOwn(value, part)) {
      const keys = Array.isArray(value) ? `0 to ${value.length - 1}` : Object.keys(value).join(', ')
      throw usage(`seq ${seq}: ${at} has no ${part}; it has ${keys || 'nothing'}`)
    }
    value = (value as Record<string, unknown>)[part]
  }
  return value
}

/** At most this much of a body is printed: the saved file has all of it */
const BODY_CHARS = 2_000

/** A body as text, cut at BODY_CHARS */
function shown(body: unknown): string {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  if (text === undefined) return '(none)'
  return text.length > BODY_CHARS ? `${text.slice(0, BODY_CHARS)}… (${text.length} chars)` : text
}

/** requests (iter-1): the requests tunnel logged in the window the request matchers read, since the
 *  last verdict or finding, or since the session opened with --all; or one of them by its seq, its
 *  request and its response, redacted, which it saves in the session's requests/. It reaches no
 *  device */
export function requests({ sessionId, ...args }: RequestsParams, deps: Deps): Promise<Output> {
  const more: Pick<Line, 'requests'> = {}
  return call(
    deps,
    sessionId,
    'requests',
    args,
    async (session) => {
      const network = tunnelOf(session)
      const net = netOf(network, deps.cwd, network.since ?? 0)
      if (args.path !== undefined && args.seq === undefined) {
        throw usage('requests --path takes a seq: the request whose response it reads')
      }
      if (args.seq !== undefined) {
        if (!SEQ.test(String(args.seq)) || args.key !== undefined || args.all) {
          throw usage('requests takes a seq alone, or --key and --all without one')
        }
        const seq = Number(args.seq)
        const exchange = await net.request(seq).read()
        if (exchange === null) {
          throw new TurtleError('USAGE', `tunnel's log has no request ${seq}`, {
            hint: `turtle requests -s ${session.id} lists the seqs it has`,
          })
        }
        const saved = join(sessionDir(deps.cwd, session.id), 'requests', `${seq}.json`)
        mkdirSync(dirname(saved), { recursive: true })
        writeFileSync(saved, `${JSON.stringify(exchange, null, 2)}\n`)
        const { request, response } = exchange
        const head =
          `seq ${seq}  ${request.method} ${request.host}${request.path}  ${response?.status ?? 'no answer'}  ${exchange.matched_by ?? exchange.mode ?? ''}`.trimEnd()
        if (args.path !== undefined) {
          // One field of the response, whole, where the body printed is cut short (iter-2)
          if (response === null || response.body_encoding !== 'json') {
            throw usage(`seq ${seq}: its response has no JSON body for --path to read`)
          }
          const value = fieldOf(response.body, args.path, seq)
          more.requests = { seqs: [seq], saved, path: args.path }
          const field = JSON.stringify(value, null, 2) ?? 'undefined'
          return {
            data: { exchange, saved, path: args.path, value },
            text: `${head}\n${args.path}: ${field}\nsaved: ${saved}\n`,
          }
        }
        more.requests = { seqs: [seq], saved }
        const lines = [
          head,
          `request body: ${shown(request.body)}`,
          `response body: ${response === null ? '(none)' : shown(response.body)}`,
          `saved: ${saved}`,
        ]
        return { data: { exchange, saved }, text: `${lines.join('\n')}\n` }
      }
      const since = args.all ? (network.opened ?? 0) : (network.since ?? 0)
      const filter = { since, ...(args.key !== undefined && { key: args.key }) }
      const [rows, unmatched] = await Promise.all([
        net.log(filter),
        // What tunnel had no rule and no recording for, which a run would fail on (iter-2)
        net.log({ ...filter, unmatched: true }).then(
          (found) => new Set(found.map(({ seq }) => seq)),
          () => new Set<number>(),
        ),
      ])
      more.requests = { seqs: rows.map(({ seq }) => seq) }
      // The time tunnel logged each at, one clock for every listing of the session (iter-2)
      const lines = rows.map(({ seq, time, method, host, path, status, matched_by, mode }) =>
        [
          seq,
          time === undefined ? '-' : (/[T ](\d\d:\d\d:\d\d(?:\.\d+)?)/.exec(time)?.[1] ?? time),
          `${method} ${host}${path}`,
          status ?? '-',
          matched_by ?? mode ?? '',
          unmatched.has(seq) ? 'unmatched' : '',
        ]
          .join('  ')
          .trimEnd(),
      )
      const from = args.all ? 'since the session opened' : 'since the last verdict or finding'
      return {
        data: { requests: rows },
        text: `${rows.length === 0 ? `no requests ${from}` : lines.join('\n')}\n`,
      }
    },
    more,
  )
}

export interface FaultParams {
  sessionId?: string
  key?: string
  /** One of net.fault's kinds, or clear */
  kind?: string
  ms?: number | string
  status?: number | string
  /** The JSON body of a status fault */
  body?: string | object
}

/** A whole number option of fault, or none */
function wholeOf(name: string, given: number | string | undefined): number | undefined {
  if (given === undefined) return undefined
  const value = Number(given)
  if (!Number.isInteger(value) || value < 0) {
    throw usage(`fault --${name} takes a whole number, not ${given}`)
  }
  return value
}

/** fault (iter-1): makes an endpoint go wrong in the session, as net.fault() does in a case, and
 *  echoes that line of code; `clear` puts its rule back as it was before the session's fault, as
 *  net.unfault() does, and echoes that.
 *  session close puts back every rule the session changed. It reaches no device */
export function fault({ sessionId, ...args }: FaultParams, deps: Deps): Promise<Output> {
  const more: Pick<Line, 'fault'> = {}
  return call(
    deps,
    sessionId,
    'fault',
    args,
    async (session) => {
      check('fault', args)
      const { key, kind } = args
      if (key === undefined || !KEY.test(key)) {
        throw usage(`fault takes a rule key, METHOD:host/path, not ${key ?? 'nothing'}`)
      }
      const network = tunnelOf(session)
      // As session.json is now: another call may have changed it meanwhile
      const now = findSession(deps.cwd, session.id, { closed: true })
      const faults = { ...now.network?.faults }
      if (kind === 'clear') {
        // The faults are kept by the key as tunnel spells it
        const spelled = canonicalKey(key)
        if (!Object.hasOwn(faults, spelled)) {
          throw usage(`no fault of session ${session.id} on ${key} to clear`)
        }
        await restoreRules(network.adminUrl, { [spelled]: faults[spelled]! })
        delete faults[spelled]
        saveSession(deps.cwd, { ...now, network: now.network && { ...now.network, faults } })
        const code = `await net!.unfault(${literal(key)})`
        more.fault = { key, kind, code }
        return { data: { code, key, cleared: true }, text: `${code}\n` }
      }
      const opts = {
        ms: wholeOf('ms', args.ms),
        status: wholeOf('status', args.status),
        body: typeof args.body === 'string' ? jsonBody(args.body) : args.body,
      }
      const net = netOf(network, deps.cwd, network.since ?? 0, faults)
      await net.fault(key, kind as FaultKind, opts)
      const touched = { ...now.network?.touched }
      for (const [changed, before] of Object.entries(net.touched)) {
        if (!Object.hasOwn(touched, changed)) touched[changed] = before
        if (!Object.hasOwn(faults, changed)) faults[changed] = before
      }
      saveSession(deps.cwd, {
        ...now,
        network: now.network && { ...now.network, touched, faults },
      })
      const given = literal(opts)
      const code = `await net!.fault(${[key, kind].map(literal).join(', ')}${given === '' ? '' : `, ${given}`})`
      more.fault = { key, kind: kind!, code }
      return { data: { code, key, kind }, text: `${code}\n` }
    },
    more,
  )
}

export interface SettingsParams {
  sessionId?: string
  /** By name, as settings: has them */
  settings?: Settings
}

/** What a session's settings reach its device with */
const reach = ({ cwd, adb, exec = realExec }: Deps) => ({ cwd, adb, exec })

/** settings (settings-mid-case): changes device settings in the session, as device.settings() does
 *  in a case, over those it has, and echoes that line of code; session close puts back what they
 *  were. The App is left be. It reads no screen */
export function settings({ sessionId, ...args }: SettingsParams, deps: Deps): Promise<Output> {
  const more: Pick<Line, 'settings'> = {}
  return call(
    deps,
    sessionId,
    'settings',
    args,
    async ({ id, device: { platform } }) => {
      check('settings', args)
      const given = args.settings!
      const problems = settingsProblems(given)
      if (problems.length > 0) {
        throw usage(`settings: ${problems.map(settingsMessage).join('; ')}`)
      }
      const ios = platform === 'ios'
      await setInSession(id, given, reach(deps))
      const applied = ios ? setOnIos(given) : given
      const notSet = ios ? notSetOnIos(given) : []
      const code = `await device.settings(${literal(given)})`
      more.settings = { applied, code }
      const later = ios && Object.keys(applied).length > 0
      return {
        data: { code, applied, ...(notSet.length > 0 && { notSet }) },
        text: [
          code,
          ...(later
            ? ['The App takes it at its next launch on iOS: act launch starts it again']
            : []),
          ...notSet,
          '',
        ].join('\n'),
      }
    },
    more,
  )
}

export interface ScenarioParams {
  sessionId?: string
  file?: string
}

/** scenario (iter-2): the session's network on another scenario, mid-session. The rules the session
 *  changed so far go back first, the last scenario's and any fault's, since tunnel applies a
 *  scenario over the rules it has: one key of the last scenario left would mix the two. Then the
 *  file's rules, and tunnel's state starts over, as session open --scenario has them: the same file
 *  again starts its state over. The App is left be, which may hold what the last scenario gave
 *  till act launch. It reaches no device */
export function scenario({ sessionId, file }: ScenarioParams, deps: Deps): Promise<Output> {
  const more: Pick<Line, 'scenario'> = {}
  return call(
    deps,
    sessionId,
    'scenario',
    { file },
    async (session) => {
      if (file === undefined || file.trim() === '') throw usage('scenario takes a scenario file')
      const network = tunnelOf(session)
      // A file that is not there, or that a session may not apply, changes nothing
      loadScenario(deps.cwd, file)
      // As session.json is now: another call may have changed it meanwhile
      const now = findSession(deps.cwd, session.id, { closed: true })
      const touched = { ...now.network?.touched }
      await restoreRules(network.adminUrl, touched)
      // No scenario and no fault till the file's is on, whatever comes of it
      const between = now.network && { ...now.network, scenario: null, faults: {} }
      saveSession(deps.cwd, { ...now, network: between })
      const net = netOf(network, deps.cwd, network.since ?? 0)
      let rules: string[]
      try {
        rules = await net.apply(file)
      } catch (error) {
        // The rules went back already: the session is on no scenario now, which the report shows
        // and the failure says (review 10)
        more.scenario = { file, rules: [], off: true }
        if (!(error instanceof TurtleError)) throw error
        throw new TurtleError(
          error.code,
          `${error.message}; the rules the session changed are back as they were before it, and it is on no scenario now`,
          {
            hint: `turtle scenario <file> -s ${session.id} puts it on one again`,
            data: error.data,
          },
        )
      }
      // What a rule was before the session stays the one close puts back
      for (const [key, before] of Object.entries(net.touched)) {
        if (!Object.hasOwn(touched, key)) touched[key] = before
      }
      saveSession(deps.cwd, {
        ...now,
        network: between && { ...between, scenario: file, touched },
      })
      more.scenario = { file, rules }
      return {
        data: { file, rules },
        text:
          `network: ${file}, ${rules.length} rules, tunnel's state started over\n` +
          'The App may still hold what the last scenario gave: act launch starts it again\n',
      }
    },
    more,
  )
}

/** fault --body: a JSON object */
function jsonBody(text: string): object {
  try {
    const body: unknown = JSON.parse(text)
    if (typeof body === 'object' && body !== null && !Array.isArray(body)) return body
  } catch {
    // Said below
  }
  throw usage(`fault --body takes a JSON object, not ${text}`)
}

/** What a behavior of an intent comes to: it holds, it does not, or it could not be checked */
const RESULTS = ['holds', 'fails', 'unchecked'] as const
export type Result = (typeof RESULTS)[number]

/** A behavior is verified at a time, and its evidence is what the session did since the verdict
 *  or finding before: the requests of the next one count from here, tunnel's log as it is now. A
 *  tunnel that does not answer leaves them where they were */
async function nextBehavior(session: Session, deps: Deps): Promise<Line['window']> {
  const { network } = session
  // The App's log of the next one starts now, before this one's is read: a line logged while it
  // is read falls in one of them at least (review 13)
  const logFrom = Date.now()
  // What the window had that no check looked at, before the next one starts (iter-2)
  const [errors, unmatched] = await Promise.all([
    windowErrors(session, deps),
    windowUnmatched(session, deps),
  ])
  const since =
    network === null ? undefined : await lastSeq(network.adminUrl).catch(() => network.since)
  // As session.json is now, as each call is a process of its own
  const now = findSession(deps.cwd, session.id, { closed: true })
  saveSession(deps.cwd, {
    ...now,
    logFrom,
    network: now.network && { ...now.network, since: since ?? now.network.since },
  })
  return errors || unmatched
    ? {
        ...(errors && { errors: errors.errors, errorTotal: errors.total }),
        ...(unmatched && { unmatched }),
      }
    : undefined
}

/** A line of logcat's threadtime format at level E or F: its time, process, thread, tag and what
 *  it says */
const ERROR_LINE = /^(\d\d-\d\d \d\d:\d\d:\d\d\.\d+)\s+(\d+)\s+(\d+)\s+[EF]\s+(.*?)\s*: (.*)$/

/** The most tags of errors seen before that a verdict keeps, and the most of an example's
 *  characters: a new tag is always kept */
const ERROR_TAGS = 40
const EXAMPLE_CHARS = 160

/** The line of an error that says most: a stack trace's root cause, else its exception */
function tellingLine(lines: readonly string[]): string {
  return (
    [...lines].reverse().find((line) => /^\s*Caused by: /.test(line)) ??
    lines.find((line) => /\b[\w.$]+(?:Exception|Error)\b/.test(line)) ??
    lines[0]!
  )
}

/** The App's errors in its log since the window started, by tag, the most first, each with how
 *  many times it logged one: the lines of a stack trace, logged at once by one thread, are one
 *  (review 6). A tag no window of the session had before is `new`, with its most telling line,
 *  redacted with its tag, as a log is: the error the window brought, which an App that logs
 *  hundreds at each start would bury among the ones it always logs (iter-2). None with none, and
 *  none when the log cannot be read, which is no failure of the verdict */
async function windowErrors(
  session: Session,
  deps: Deps,
): Promise<
  { errors: NonNullable<NonNullable<Line['window']>['errors']>; total: number } | undefined
> {
  const read = logReader(session, deps)
  if (read === undefined || session.logSince === undefined) return undefined
  try {
    const now = findSession(deps.cwd, session.id, { closed: true })
    const since = now.logFrom ?? session.logSince
    const [log, redact] = await Promise.all([
      read(since, Number.POSITIVE_INFINITY),
      logRedaction(session, deps.cwd),
    ])
    const seen = new Set(
      readTranscript(deps.cwd, session.id).flatMap(
        (line) => line.window?.errors?.map(({ tag }) => tag) ?? [],
      ),
    )
    // One error a tag, process, thread and time: a stack trace's lines share them
    const events = new Map<string, { tag: string; lines: string[] }>()
    for (const line of log.split('\n')) {
      const [, time, pid, tid, tag, said] = ERROR_LINE.exec(line.trim()) ?? []
      if (tag === undefined) continue
      const key = [tag, pid, tid, time].join('\t')
      const event = events.get(key)
      if (event) event.lines.push(said!)
      else events.set(key, { tag, lines: [said!] })
    }
    const tags = new Map<string, { tag: string; count: number; first: string[] }>()
    for (const { tag, lines } of events.values()) {
      const known = tags.get(tag)
      if (known) known.count += 1
      else tags.set(tag, { tag, count: 1, first: lines })
    }
    const example = (tag: string, lines: string[]) => {
      const said = redact.text(`${tag}: ${tellingLine(lines)}`)
      return (said.startsWith(`${tag}: `) ? said.slice(tag.length + 2) : said)
        .trim()
        .slice(0, EXAMPLE_CHARS)
    }
    const sorted = [...tags.values()].sort((a, b) => b.count - a.count)
    // Every new one, and the ones seen before as many as ERROR_TAGS
    const before = sorted.filter(({ tag }) => seen.has(tag)).slice(0, ERROR_TAGS)
    const errors = sorted
      .filter((entry) => !seen.has(entry.tag) || before.includes(entry))
      .map(({ tag, count, first }) =>
        seen.has(tag)
          ? { tag, count }
          : { tag, count, new: true as const, example: example(tag, first) },
      )
    return errors.length === 0 ? undefined : { errors, total: events.size }
  } catch {
    return undefined
  }
}

/** The requests of the window tunnel had no rule and no recording for, by their key, which a run's
 *  matcher would call UNMATCHED_REQUEST: none with none, or no tunnel (iter-2) */
async function windowUnmatched(
  session: Session,
  deps: Deps,
): Promise<NonNullable<Line['window']>['unmatched']> {
  const { network } = session
  if (network === null) return undefined
  try {
    const net = netOf(network, deps.cwd, network.since ?? 0)
    const rows = await net.log({ since: network.since ?? 0, unmatched: true })
    const keys: Record<string, number> = {}
    for (const { method, host, path } of rows) {
      const key = `${method}:${host}${(path ?? '').split('?')[0]}`
      keys[key] = (keys[key] ?? 0) + 1
    }
    return rows.length === 0 ? undefined : keys
  } catch {
    return undefined
  }
}

export interface VerdictParams {
  sessionId?: string
  behavior?: string
  result?: string
  reason?: string
  /** Calls before this behavior's own, by their numbers in the transcript, that are its evidence
   *  too: a request an earlier behavior's action sent, say (iter-1). `12,14` or a list */
  cite?: string | number[]
  /** Of a behavior with a verdict: another try of it, or a correction of the last (iter-2) */
  again?: boolean
  amend?: boolean
  /** The part of a behavior that holds or fails that could not be checked (iter-2) */
  uncheckedPart?: string
}

/** --cite as transcript numbers, each a line there is before this verdict's */
function citeOf(given: string | number[] | undefined, lines: number): number[] | undefined {
  if (given === undefined) return undefined
  const words = Array.isArray(given) ? given.map(String) : given.split(',')
  const numbers = words.map((word) => Number(word.trim().replace(/^#/, '')))
  const wrong = words.find((_, i) => {
    const no = numbers[i]!
    return !Number.isInteger(no) || no < 1 || no > lines
  })
  if (wrong !== undefined || numbers.length === 0) {
    throw usage(
      `--cite takes the numbers of calls before this one in the transcript, 1 to ${lines}, not ${wrong ?? given}`,
    )
  }
  return [...new Set(numbers)].sort((a, b) => a - b)
}

/** verdict: behavior n of the session's intent holds, fails, or could not be checked, and why. It
 *  reaches no device: `session report` shows it with the calls since the verdict or finding before,
 *  its evidence (intent-acceptance) */
export function verdict({ sessionId, ...args }: VerdictParams, deps: Deps): Promise<Output> {
  const more: Pick<Line, 'verdict' | 'window'> = {}
  return call(
    deps,
    sessionId,
    'verdict',
    args,
    async (session) => {
      const { intent } = session
      if (intent === undefined) {
        throw usage(
          `session ${session.id} verifies no intent: session open --intent <file> opens one that does`,
        )
      }
      const n = Number(args.behavior)
      const behavior = intent.behaviors.find((each) => each.n === n)
      if (behavior === undefined) {
        throw usage(
          `${intent.id} has behaviors 1 to ${intent.behaviors.length}, not ${args.behavior ?? 'none'}`,
        )
      }
      const result = args.result as Result
      if (!RESULTS.includes(result)) {
        throw usage(`verdict takes ${RESULTS.join(', ')}, not ${args.result ?? 'nothing'}`)
      }
      const reason = args.reason?.trim() ?? ''
      if (reason === '') throw usage('verdict takes a reason: what the evidence shows')
      const { again, amend } = args
      const part = args.uncheckedPart?.trim()
      if (part !== undefined && (part === '' || result === 'unchecked')) {
        throw usage('verdict --unchecked-part takes the part of a behavior that holds or fails')
      }
      if (again && amend) throw usage('verdict takes --again or --amend, not both')
      const lines = readTranscript(deps.cwd, session.id)
      const cite = citeOf(args.cite, lines.length)
      // A behavior with a verdict takes another only as a try of its own or a correction (iter-2):
      // either read as the other would hide a failure that comes and goes, or count a slip as one
      const given = lines.flatMap((line, index) =>
        line.ok && line.verdict?.n === n ? [index + 1] : [],
      )
      const last = given.at(-1)
      if (last !== undefined && !again && !amend) {
        throw usage(
          `behavior ${n} has a verdict, #${last}: --again records another try of it, with the ` +
            'calls since the last verdict or finding as its evidence; --amend corrects that ' +
            'verdict, whose evidence it takes on',
        )
      }
      if (last === undefined && (again || amend)) {
        throw usage(`behavior ${n} has no verdict to try again or to correct: give it one first`)
      }
      more.verdict = {
        n,
        result,
        reason,
        ...(cite && { cite }),
        ...(again && { again: true as const }),
        ...(amend && { amend: true as const }),
        ...(part !== undefined && { uncheckedPart: part }),
      }
      more.window = await nextBehavior(session, deps)
      const tries = lines.filter((line) => line.ok && line.verdict?.n === n && !line.verdict.amend)
      const which = again
        ? ` (try ${tries.length + 1})`
        : amend
          ? ` (in place of the verdict at #${last})`
          : ''
      return {
        data: { behavior: n, result, reason, ...(part !== undefined && { uncheckedPart: part }) },
        text: `${n}. ${behavior.text}: ${result}${which}\n`,
      }
    },
    more,
  )
}

/** finding: what an exploration found, by its title, with the calls since the verdict or finding
 *  before as its evidence. No intent needed (intent-acceptance) */
export interface FindingParams {
  sessionId?: string
  title?: string
  /** What was found at length, which the report gives under the title (iter-2) */
  reason?: string
  /** Earlier calls that are its evidence too, as verdict --cite takes them (iter-2) */
  cite?: string | number[]
}

export function finding(
  { sessionId, title, reason, cite }: FindingParams,
  deps: Deps,
): Promise<Output> {
  const more: Pick<Line, 'finding' | 'window'> = {}
  return call(
    deps,
    sessionId,
    'finding',
    { title, ...(reason !== undefined && { reason }), ...(cite !== undefined && { cite }) },
    async (session) => {
      const text = title?.trim() ?? ''
      if (text === '') throw usage('finding takes a title: what was found')
      const why = reason?.trim()
      if (why === '') throw usage('finding --reason takes what was found, at length')
      // What a one-off action showed in an earlier window, cited rather than done again (iter-2)
      const cited = citeOf(cite, readTranscript(deps.cwd, session.id).length)
      more.finding = {
        title: text,
        ...(why !== undefined && { reason: why }),
        ...(cited && { cite: cited }),
      }
      more.window = await nextBehavior(session, deps)
      return { data: { title: text }, text: `finding: ${text}\n` }
    },
    more,
  )
}

export interface InterruptsParams {
  sessionId?: string
  /** off or on, or none to list the entries */
  action?: string
  name?: string
}

/** interrupts (iter-2): the registry's entries, and which the session turned off; `off <name>`
 *  turns one off for the session's calls after it, as interrupts.except() does in a case, so that a
 *  screen the entry would close can be checked, and `on <name>` turns it on again. It reaches no
 *  device */
export function interrupts({ sessionId, ...args }: InterruptsParams, deps: Deps): Promise<Output> {
  const more: Pick<Line, 'registry'> = {}
  return call(
    deps,
    sessionId,
    'interrupts',
    args,
    async (session) => {
      const { action, name } = args
      const entries = (
        await loadInterrupts(session.interrupts ?? undefined, session.device.platform)
      ).map((entry) => entry.name)
      // As session.json is now: another call may have changed it meanwhile
      const now = findSession(deps.cwd, session.id, { closed: true })
      const off = new Set(now.except ?? [])
      if (action === undefined) {
        if (name !== undefined) throw usage('interrupts takes off <name>, on <name>, or nothing')
        const lines = entries.map((entry) => `${entry}  ${off.has(entry) ? 'off' : 'on'}`)
        return {
          data: { entries: entries.map((entry) => ({ name: entry, on: !off.has(entry) })) },
          text: `${lines.length === 0 ? 'the registry has no entries' : lines.join('\n')}\n`,
        }
      }
      if (action !== 'off' && action !== 'on') {
        throw usage(`interrupts takes off <name> or on <name>, not ${action}`)
      }
      if (name === undefined || !entries.includes(name)) {
        throw usage(
          `the registry has ${entries.length === 0 ? 'no entries' : entries.join(', ')}, not ${name ?? 'nothing'}`,
        )
      }
      if (action === 'off') off.add(name)
      else off.delete(name)
      saveSession(deps.cwd, { ...now, except: [...off] })
      more.registry = { action, name }
      // A case turns an entry off for the whole case: on has no code of its own
      if (action === 'on') {
        return { data: { action, name }, text: `${name} handles its dialog again\n` }
      }
      const code = `interrupts.except(${literal(name)})`
      return { data: { action, name, code }, text: `${code}\n` }
    },
    more,
  )
}

export interface NoteParams {
  sessionId?: string
  text?: string
  /** A file to bring in as evidence, copied into the session's notes/ */
  file?: string
  /** A remark on the last verdict of this behavior, or on this finding, from 1 */
  behavior?: string | number
  finding?: string | number
}

/** Whether a file is text, as a person reads it: UTF-8 with no NUL in what is read of it. A
 *  character the end of what is read cuts in two is no sign of binary, so streamed (review 4) */
function isText(bytes: Buffer): boolean {
  const head = bytes.subarray(0, 8192)
  if (head.includes(0)) return false
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(head, { stream: true })
    return true
  } catch {
    return false
  }
}

/** note (iter-2): what came from outside the session, as evidence of the behavior under way: what
 *  a curl showed, a build record compared, and a file of it, copied into the session's notes/ and
 *  redacted when it is text. With --behavior or --finding, a remark on that behavior's last verdict
 *  or that finding instead, in no behavior's evidence, which a closed session takes too. It reaches
 *  no device and checks nothing */
export function note({ sessionId, ...given }: NoteParams, deps: Deps): Promise<Output> {
  const more: Pick<Line, 'note'> = {}
  const remark = given.behavior !== undefined || given.finding !== undefined
  // What the note says is a sentence: its tokens go, a word before a colon is no header's name, and
  // the transcript keeps what the report shows (iter-2)
  const args = given.text === undefined ? given : { ...given, text: tokens(given.text) }
  return call(
    deps,
    sessionId,
    'note',
    args,
    async (session, _device, no) => {
      const said = args.text?.trim() ?? ''
      if (said === '') throw usage('note takes what it says')
      if (args.behavior !== undefined && args.finding !== undefined) {
        throw usage('note takes --behavior or --finding, not both')
      }
      const lines = readTranscript(deps.cwd, session.id)
      const whole = (name: string, given: string | number) => {
        const n = Number(given)
        if (!Number.isInteger(n) || n < 1)
          throw usage(`note --${name} takes a number from 1, not ${given}`)
        return n
      }
      const behavior = args.behavior === undefined ? undefined : whole('behavior', args.behavior)
      const finding = args.finding === undefined ? undefined : whole('finding', args.finding)
      if (
        behavior !== undefined &&
        !lines.some((line) => line.ok && line.verdict?.n === behavior)
      ) {
        throw usage(`behavior ${behavior} has no verdict to remark on`)
      }
      const found = lines.filter((line) => line.ok && line.finding !== undefined).length
      if (finding !== undefined && finding > found) {
        throw usage(`session ${session.id} has ${found} findings, not F${finding}`)
      }
      const redact = await logRedaction(session, deps.cwd)
      let file: string | undefined
      if (args.file !== undefined) {
        const from = resolve(deps.cwd, args.file)
        let bytes: Buffer
        try {
          bytes = readFileSync(from)
        } catch (error) {
          throw usage(`note --file ${args.file}: ${(error as Error).message}`)
        }
        file = join(sessionDir(deps.cwd, session.id), 'notes', `${no}-${basename(from)}`)
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(file, isText(bytes) ? redact.text(bytes.toString('utf8')) : bytes)
      }
      const text = said
      more.note = {
        text,
        ...(file !== undefined && { file }),
        ...(behavior !== undefined && { behavior }),
        ...(finding !== undefined && { finding }),
      }
      const on =
        behavior !== undefined
          ? `a remark on behavior ${behavior}`
          : finding !== undefined
            ? `a remark on F${finding}`
            : 'noted'
      return {
        data: more.note,
        text: `${on}${file === undefined ? '' : `, with ${relative(deps.cwd, file)}`}\n`,
      }
    },
    more,
    { closed: remark },
  )
}

export interface LogsParams {
  sessionId?: string
  /** Only the lines this regular expression finds something in */
  grep?: string
  /** From the session's start, not the last verdict or finding */
  all?: boolean
  /** With grep: how long to wait for a line it finds, in ms, logged since the call before ended */
  wait?: number | string
}

/** At most this many lines of the App's log are printed: the saved file has them all */
const LOG_SHOWN = 200

/** How often logs --wait reads the App's log again */
const LOG_POLL_MS = 1_000

/** logs (iter-2): the App's log, by its uid as logs.txt has it, redacted, since the last verdict or
 *  finding, or since the session opened with --all: what the App said while the behavior under way
 *  was checked, a failure that showed on no screen say, as evidence in the session rather than an
 *  adb call outside it. --grep keeps the lines that match; --wait waits for one logged after the
 *  call starts, which is how to wait for something the App does that no screen shows. The lines go
 *  in the session's logs/ as well. It reads the device by adb, an iOS simulator by log show, and of a
 *  real iPhone what was heard since the session opened */
export function logs({ sessionId, ...args }: LogsParams, deps: Deps): Promise<Output> {
  const more: Pick<Line, 'logs'> = {}
  return call(
    deps,
    sessionId,
    'logs',
    args,
    async (session, _device, no) => {
      const reader = logReader(session, deps)
      if (reader === undefined || session.logSince === undefined) {
        throw usage(
          `logs reads an Android device's log, an iOS simulator's or an iPhone's, and session ${session.id} has none`,
        )
      }
      let pattern: RegExp | undefined
      if (args.grep !== undefined) {
        try {
          pattern = new RegExp(args.grep)
        } catch (error) {
          throw usage(`logs --grep takes a regular expression: ${(error as Error).message}`)
        }
      }
      const wait = args.wait === undefined ? undefined : Number(args.wait)
      if (wait !== undefined && (!Number.isInteger(wait) || wait <= 0)) {
        throw usage(`logs --wait takes a whole number of ms above 0, not ${args.wait}`)
      }
      if (wait !== undefined && pattern === undefined) {
        throw usage('logs --wait takes --grep: the line to wait for')
      }
      const redact = await logRedaction(session, deps.cwd)
      const read = async (since: number) =>
        redact
          .text(await reader(since, Number.POSITIVE_INFINITY))
          .split('\n')
          .filter((line) => line.trim() !== '' && (pattern === undefined || pattern.test(line)))
      let found: string[]
      if (wait === undefined) {
        // As session.json is now: the last verdict or finding moved where the window starts
        const now = findSession(deps.cwd, session.id, { closed: true })
        found = await read(args.all ? session.logSince : (now.logFrom ?? session.logSince))
      } else {
        const started = Date.now()
        // From the end of the call before, the action whose effect it waits for: a line the App
        // logged as that ended, before this call started, counts (review 5)
        const before = readTranscript(deps.cwd, session.id).at(-1)
        const from = before === undefined ? started : Date.parse(before.ts) + before.ms
        for (;;) {
          found = await read(from)
          if (found.length > 0) break
          const left = started + wait - Date.now()
          if (left <= 0) {
            throw new TurtleError(
              'ASSERTION_FAILED',
              `no line of the App's log matched ${args.grep} in ${wait} ms`,
              {
                hint: 'Is it the App that logs it, in these words? turtle logs reads what it did log',
                data: { kind: 'not-found', grep: args.grep, ms: wait },
              },
            )
          }
          await sleep(Math.min(LOG_POLL_MS, left))
        }
      }
      const saved = join(sessionDir(deps.cwd, session.id), 'logs', `${no}.txt`)
      mkdirSync(dirname(saved), { recursive: true })
      writeFileSync(saved, found.length === 0 ? '' : `${found.join('\n')}\n`)
      more.logs = {
        saved,
        lines: found.length,
        ...(args.grep !== undefined && { grep: args.grep }),
        ...(wait !== undefined && { waited: wait }),
      }
      const shown = found.slice(-LOG_SHOWN)
      const from = args.all ? 'since the session opened' : 'since the last verdict or finding'
      const lines = [
        ...(found.length === 0
          ? [`no line of the App's log ${from}${pattern ? ` matches ${args.grep}` : ''}`]
          : shown),
        ...(found.length > shown.length
          ? [`… and ${found.length - shown.length} lines before these, in the file`]
          : []),
        `saved: ${relative(deps.cwd, saved)}`,
      ]
      return {
        data: { saved, lines: found.length, shown },
        text: `${lines.join('\n')}\n`,
      }
    },
    more,
  )
}

/** session list: every session of the directory, open or closed */
export function list({ cwd }: Pick<Deps, 'cwd'>): Output {
  const sessions = listSessions(cwd)
  const lines = sessions.map(({ id, closedAt, project, device, startedAt }) => {
    const state = closedAt === null ? 'open' : 'closed'
    return `${id}  ${state.padEnd(6)}  ${project}  ${device.id}  ${startedAt}\n`
  })
  const text = lines.length === 0 ? 'no sessions: turtle session open opens one\n' : lines.join('')
  return { data: { sessions }, text }
}

/** session close: the rules the session's scenario changed go back, the session closes, and with
 *  no other session open, so does the mobilecli server, if turtle started it. One that would not
 *  stop, it names, for a person to stop */
export function close({ sessionId }: { sessionId?: string }, deps: Deps): Promise<Output> {
  const more: Pick<Line, 'app'> = {}
  return call(deps, sessionId, 'close', {}, closing(more, deps), more)
}

/** What close does, after which its line says whether the App's log has a crash */
function closing(more: Pick<Line, 'app'>, deps: Deps) {
  return async (session: Session): Promise<Output> => {
    const output = await closed(session, deps)
    // The App's log of the whole session, once its rules are back (iter-1): all of it, so that a
    // crash early in a long session is still found (review 2)
    const kept =
      session.executor === undefined
        ? await keepLog(session, deps, 'logs.txt', Number.POSITIVE_INFINITY)
        : undefined
    // What listens to a real iPhone's App ends once it has no file (ios-real-device). What it heard
    // goes with it, but for what logs.txt could not take
    const dir = sessionDir(deps.cwd, session.id)
    const heard = phoneLogFile(dir)
    let log: string | undefined
    if (kept === undefined && readKept(heard).length > 0) {
      renameSync(heard, keptLogFile(dir))
      const where = relative(deps.cwd, keptLogFile(dir))
      log =
        `logs.txt could not be written: what the App logged is in ${where}, not redacted: delete ` +
        'it once you have read it, as turtle does not'
    } else {
      rmSync(heard, { force: true })
      if (unanswered(kept?.log)) {
        log = 'the iPhone did not answer: logs.txt has what the App logged till then'
      }
    }
    const crash = crashIn(kept?.log, 'en')
    if (crash !== undefined) more.app = 'crash'
    if (log === undefined && crash === undefined) return output
    const data = { ...(output.data as object), ...(crash && { crash }), ...(log && { log }) }
    const said = [log, crash && `the App crashed in the session: logs.txt has ${crash}`]
    return { data, text: `${output.text}${said.map((line) => (line ? `${line}\n` : '')).join('')}` }
  }
}

async function closed(session: Session, deps: Deps): Promise<Output> {
  // The device settings first, as they were before the session (iter-1): a device that does not
  // answer keeps them, which close says, and doctor
  const { serial, platform, id } = session.device
  let settingsBack = ''
  let settingsRestored: { settingsRestored: boolean; settingsError?: string } | object = {}
  const kept = { id, by: { session: session.id, cwd: deps.cwd } }
  const opened =
    session.settings === undefined
      ? undefined
      : serial !== null
        ? () => restoreSettings(deps.adb, serial, session.settings!.previous, kept)
        : platform === 'ios'
          ? () => restoreIosSettings(deps.exec ?? realExec, id, session.settings!.previous, kept)
          : undefined
  // What it changed since it opened, before what it opened with; with the one not back, the other
  // is left too, all of it kept for doctor and device restore (settings-mid-case)
  const restore =
    changedIn(session, deps.cwd) === undefined
      ? opened
      : async () => {
          session = await restoreChanged(session.id, reach(deps))
          await opened?.()
        }
  if (restore !== undefined) {
    settingsBack = await restore().then(
      () => {
        settingsRestored = { settingsRestored: true }
        return ', put back the device settings'
      },
      (error: unknown) => {
        const said = error instanceof Error ? error.message : String(error)
        settingsRestored = { settingsRestored: false, settingsError: said }
        return `, but could not put back the device settings: ${said}`
      },
    )
  }
  // Then its proxy, where no other session or run holds it: a device that went away keeps it, which
  // close says, and doctor (net-no-app-change)
  let proxyBack = ''
  let proxyRestored: { proxyRestored: boolean; proxyError?: string } | object = {}
  if (serial !== null) {
    await releaseProxy(deps.adb, { id, serial }, kept.by).then(
      (done) => {
        if (done.length === 0) return
        proxyRestored = { proxyRestored: true }
        // The proxy goes back first: the port after it adb may forward no more, the cable out since
        proxyBack = done[0]!.changed
          ? ", put back the device's proxy"
          : ", left the device's proxy, which was changed since"
      },
      (error: unknown) => {
        const said = error instanceof Error ? error.message : String(error)
        proxyRestored = { proxyRestored: false, proxyError: said }
        const restore = `npx turtle device restore --project ${session.project} --device ${id}`
        proxyBack =
          `, but could not put back the device's proxy: ${said}; ${restore} does, once the ` +
          'device answers'
      },
    )
  }
  // What the session showed of the device and tunnel's CA, for doctor and device prepare
  await recordSession(deps.cwd, session)
  // With the tunnel gone, the session stays open, to close once it is back
  // A session that changed no rule, no scenario and no fault, closes with its tunnel gone as well
  const changed = Object.keys(session.network?.touched ?? {}).length > 0
  const network = changed ? session.network : null
  if (network) await restoreRules(network.adminUrl, network.touched)
  const restored = network ? { restored: Object.keys(network.touched) } : {}
  const putBack = !network
    ? ''
    : network.scenario !== null
      ? ', put back the rules of its scenario'
      : ', put back the rules its faults changed'
  // A real iPhone's forward ends once it has no file (ios-real-device)
  rmSync(forwardFile(sessionDir(deps.cwd, session.id)), { force: true })
  saveSession(deps.cwd, { ...session, closedAt: new Date().toISOString() })
  // An executor's session is on the server of the run, which goes on using it, and not on this one
  const others = listSessions(deps.cwd).some(
    ({ closedAt, executor }) => closedAt === null && executor === undefined,
  )
  const server =
    others || session.executor !== undefined
      ? 'none'
      : await (deps.server ?? SERVER).stop(turtleDir(deps.cwd))
  if (typeof server === 'object') {
    const pid = server.running
    const hint = `kill ${pid}, from outside any sandbox`
    return {
      data: {
        sessionId: session.id,
        serverStopped: false,
        serverRunning: { pid, hint },
        ...restored,
        ...settingsRestored,
        ...proxyRestored,
      },
      text: `closed ${session.id}${putBack}${settingsBack}${proxyBack}, but the mobilecli server turtle started still runs, pid ${pid}\nhint: ${hint}\n`,
    }
  }
  const serverStopped = server === 'stopped'
  const stopped = serverStopped ? ', and stopped the mobilecli server turtle started' : ''
  return {
    data: {
      sessionId: session.id,
      serverStopped,
      ...restored,
      ...settingsRestored,
      ...proxyRestored,
    },
    text: `closed ${session.id}${putBack}${settingsBack}${proxyBack}${stopped}\n`,
  }
}

function duration(ms: number): string {
  const seconds = Math.round(ms / 1000)
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`
}

/** session report: what the transcript says of the translation, closed sessions too. It is no
 *  call of the session, and records nothing */
export function report({ sessionId }: { sessionId?: string }, { cwd }: Pick<Deps, 'cwd'>): Output {
  const session = findSession(cwd, sessionId, { closed: true })
  const summary = summarize(readTranscript(cwd, session.id))
  const calls = Object.entries(summary.calls).map(([op, count]) => `${op} ${count}`)
  const firstRun =
    summary.firstRunPassed === null ? 'none yet' : summary.firstRunPassed ? 'passed' : 'failed'
  const lines = [
    `session ${session.id}: ${duration(summary.durationMs)} from the first call to the last`,
    `calls: ${calls.join(', ')}`,
    `first whole run (without --to-step): ${firstRun}`,
  ]
  // A session that verified an intent, or explored, has its acceptance written from the transcript
  const accepted = acceptanceReport(session, readTranscript(cwd, session.id), cwd)
  if (accepted === null) {
    return { data: { sessionId: session.id, ...summary }, text: `${lines.join('\n')}\n` }
  }
  const acceptance = join(sessionDir(cwd, session.id), 'acceptance.md')
  writeFileSync(acceptance, accepted)
  lines.push(`acceptance: ${acceptance}`)
  return {
    data: { sessionId: session.id, ...summary, acceptance },
    text: `${lines.join('\n')}\n`,
  }
}

/** turtle run -s S: the run, as `run` makes it with `launch`, recorded in the session's
 *  transcript with whether it started Playwright */
export function recordRun(
  { session, ...args }: RunOptions,
  run: (launch: Launch, options: RunOptions) => Promise<Output>,
  { launch, ...deps }: Deps & { launch: Launch },
): Promise<Output> {
  const more = { started: false }
  const starting: Launch = (...given) => {
    more.started = true
    return launch(...given)
  }
  return call(
    deps,
    session,
    'run',
    { ...args },
    async (opened) => run(starting, onSessionDevice({ session, ...args }, opened)),
    more,
  )
}

/** A run in a session goes on the session's device, and its project, where it names no device, no
 *  workers and no other project: a session open --device on one device, and its run on the first
 *  listed, would look at two (device-selection) */
function onSessionDevice(options: RunOptions, { project, device }: Session): RunOptions {
  const other = options.project !== undefined && options.project !== project
  const workers = options.workers !== undefined && options.workers !== '1'
  if (options.device !== undefined || workers || other) return options
  return { ...options, project, device: device.id }
}
