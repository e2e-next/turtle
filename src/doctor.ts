// turtle doctor (spec, CLI): whether turtle can work here, check by check. Each is ok; degraded,
// which works with a cost or a gap; or blocked, which does not work; and says what to do about it.
// doctor changes nothing: it stops no process and touches no setting or certificate. It only makes
// what the first run would, the library of an iOS simulator's proxy, in turtle's own directory. A
// device that is off is a check that says so, and the checks that need no device go on. turtle run
// makes three of them before it starts: whether another tool holds UiAutomation on the device,
// whether its screen is on and unlocked, and whether the device's language is the one the cases are
// written in.
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import {
  aloneOn,
  BUILD,
  compare,
  local,
  ON_ALREADY,
  refusalOf,
  refused,
  short,
  trustFile,
  trustOf,
  untrusted,
} from './ca-trust.ts'
import {
  type Adb,
  assertScreenReady,
  adb as realAdb,
  checkLocale,
  languageOf,
  onlineSerials,
  type Route,
  route,
  screenOf,
  screenProblem,
  serialOf,
  WAKE_UNLOCK,
} from './engine/android.ts'
import {
  type DeviceSpec,
  deviceNotReady,
  type Driver,
  type ListedDevice,
  listDevices,
  reportedName,
  mobilecliBinary,
  mobilecliVersion,
  theMobilecli,
} from './engine/mobilewright.ts'
import {
  appVersion,
  exec as realExec,
  type Exec,
  installed as installedOn,
  notInstalled,
  simulatorLanguage,
} from './engine/ios-app.ts'
import {
  agentOn,
  agentOwner,
  type AgentStatus,
  noSimulator,
  otherVersion,
  phoneAgent,
  type SimctlDevice,
  simctlDevices,
} from './engine/ios.ts'
import {
  dayOf,
  expiryOf,
  isLocked,
  listed,
  locked,
  notInstalled as notOnPhone,
  phoneProblem,
  stateOf,
} from './engine/ios-device.ts'
import { keptProxy, namesProxy, PROXY_KEY, trustsCa } from './engine/ios-net.ts'
import { type ErrorCode, TurtleError } from './errors.ts'
import { type LoadedConfig, loadConfig } from './load-config.ts'
import {
  type Health,
  INSTANCES_SINCE,
  type Instance,
  instancesOf,
  type Row,
  tunnelFor,
  tunnelHealth,
  tunnelSessions,
  tunnelsOf,
} from './net.ts'
import { proxyHolders, proxyLeftOn, simulatorLibrary } from './proxy.ts'
import {
  type Running,
  runningServers,
  type SessionProcess,
  serverState,
  sessionProcesses,
  startedIn,
} from './session/mobilecli.ts'
import { deviceOf, devicesOf } from './session/ops.ts'
import { listSessions } from './session/state.ts'
import { animationsOff, holderOf, keptSettings, SCALES } from './settings.ts'
import { compareVersions, readSkill, skillPlaces } from './skill.ts'
import { version } from './version.ts'
import { wifiProxy } from './wifi-proxy.ts'

const execFileAsync = promisify(execFile)

export type Status = 'ok' | 'degraded' | 'blocked'

/** A line of the table */
export interface Check {
  name: string
  status: Status
  /** What the check found */
  detail: string
  /** What to do about it, when it is not ok */
  fix?: string
}

export type Verdict = 'ready' | 'degraded' | 'blocked'

/** What doctor reads, which a test swaps for a fake */
export interface DoctorDeps {
  /** Where turtle.config.ts is, and .turtle */
  cwd: string
  adb: Adb
  /** How mobilecli lists the devices: Mobilewright's driver, unless a test fakes it */
  driver?: () => Driver
  /** process.version, unless a test gives another */
  node?: string
  /** mobilecli's executable, as Mobilewright finds it, and the state directory it writes */
  mobilecli?: () => string
  mobilecliHome?: string
  /** The port of the mobilecli server a pid file of before names: mobilecli's default, 12000 */
  legacyPort?: number
  /** The mobilecli servers on this machine, as its process table has them, unless a test fakes it */
  servers?: () => Promise<Running[] | null>
  /** What listens to real iPhones' Apps on it for a session, or forwards, unless a test fakes it */
  sessionProcesses?: () => Promise<SessionProcess[] | null>
  /** Where the user's skills are, the home directory unless a test gives another (iter-1) */
  home?: string
  /** What runs simctl and the commands on an iOS simulator's files: the real one unless a test
   *  fakes it (ios-net-simulator) */
  exec?: Exec
}

/** The code doctor fails with, by the first check blocked: the environment's, which CI retries,
 *  save where no retry would fix it */
const CODES: Record<string, ErrorCode> = {
  config: 'CONFIG_INVALID',
  node: 'CONFIG_INVALID',
  tunnel: 'TUNNEL_UNREACHABLE',
}

type Found = Omit<Check, 'name'>

type Project = LoadedConfig['projects'][number]

const ok = (detail: string): Found => ({ status: 'ok', detail })
const degraded = (detail: string, fix: string): Found => ({ status: 'degraded', detail, fix })
const blocked = (detail: string, fix: string | undefined): Found => ({
  status: 'blocked',
  detail,
  ...(fix !== undefined && { fix }),
})

/** One check, as what it found, or as what stopped it: blocked */
async function check(name: string, probe: () => Promise<Found>): Promise<Check> {
  try {
    return { name, ...(await probe()) }
  } catch (error) {
    if (!(error instanceof TurtleError)) throw error
    return { name, ...blocked(error.message, error.hint) }
  }
}

/** The Node versions turtle runs on, as its package.json has them */
const ENGINES = (
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    engines: { node: string }
  }
).engines.node

/** Whether a version is at least as new as `least`, both as 1.2.3 */
function atLeast(version: string, least: string): boolean {
  const [a, b] = [version, least].map((v) => v.replace(/^v/, '').split('.').map(Number))
  const i = a!.findIndex((n, at) => n !== b![at])
  return i === -1 || a![i]! > b![i]!
}

function node(version: string): Found {
  const [least = ''] = /\d+\.\d+\.\d+/.exec(ENGINES) ?? []
  return atLeast(version, least)
    ? ok(`${version}; turtle runs on ${ENGINES}`)
    : blocked(`${version}: turtle runs on ${ENGINES}`, `install Node ${least} or later`)
}

/** What lets mobilecli write ~/.mobilecli, where a sandbox keeps it out: Codex's, say */
const WRITABLE =
  'turtle drives the device through mobilecli, which keeps its lock and its daemon in ' +
  '~/.mobilecli: let it write there. Codex lets it with a permission profile: codex ' +
  '-c default_permissions="turtle" -c \'permissions.turtle.extends=":workspace"\' ' +
  "-c 'permissions.turtle.network.enabled=true' " +
  '-c \'permissions.turtle.filesystem={"~/.mobilecli"="write","~/.config/turtle"="write"}\''

/** mobilecli runs, and can write its state directory, as it does on every call */
async function mobilecli(binary: () => string, home: string): Promise<Found> {
  let version: string
  try {
    version = (await execFileAsync(binary(), ['--version'])).stdout.trim()
  } catch (error) {
    return blocked(
      `mobilecli does not run: ${(error as Error).message}`,
      'npm i puts it back: it comes with turtle-use, through Mobilewright',
    )
  }
  try {
    mkdirSync(home, { recursive: true })
    rmdirSync(mkdtempSync(join(home, 'doctor-')))
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException
    return blocked(`mobilecli cannot write its state directory ${home}: ${code}`, WRITABLE)
  }
  return ok(`${version}; it can write ${home}`)
}

/** The mobilecli server of this directory's sessions, which spares each call half a second while it
 *  runs: a call that reaches the device starts it, and the last session to close stops it */
async function server(cwd: string, legacyPort: number | undefined): Promise<Found> {
  const state = await serverState(join(cwd, '.turtle'), legacyPort)
  const open = listSessions(cwd).filter(({ closedAt }) => closedAt === null)
  if (open.length === 0 && state.started !== null) {
    return degraded(
      `the mobilecli server turtle started, pid ${state.started}, runs with no session open`,
      `kill ${state.started}, from outside any sandbox: turtle session close stops it only as ` +
        'the last session open closes',
    )
  }
  if (state.started !== null) {
    return ok(`the sessions' mobilecli server, pid ${state.started}, on port ${state.port}`)
  }
  if (open.length > 0) {
    const sessions = `session${open.length === 1 ? '' : 's'} ${open.map(({ id }) => id).join(', ')}`
    return ok(`${sessions} open, and no mobilecli server: the next call to the device starts one`)
  }
  return ok('no mobilecli server, and no session open: turtle session open starts one')
}

/** Every mobilecli server on this machine, and whose it is: a directory's sessions', this one's or
 *  another's, as the .turtle of the directory it runs in records it; a run's, whose Playwright
 *  started it and runs; or no one's, which nothing will stop, a run's that was killed say. Each
 *  turtle has one of its own (concurrent-turtles) */
async function servers(cwd: string, read: () => Promise<Running[] | null>): Promise<Found> {
  const running = await read()
  if (running === null) {
    return ok(
      "cannot read this machine's processes here, as in a sandbox: doctor run outside it lists the mobilecli servers",
    )
  }
  if (running.length === 0) return ok('no mobilecli server runs on this machine')
  const here = realpathSync(cwd)
  const unowned: number[] = []
  const said = running.map(({ pid, port, parent, cwd: dir }) => {
    const server = `pid ${pid} on port ${port}`
    if (dir === null) return `${server}, in a directory the system does not say`
    const where = dir === here ? 'this directory' : dir
    let mine: number[]
    try {
      mine = startedIn(join(dir, '.turtle'))
    } catch {
      return `${server}, in ${where}, whose .turtle/mobilecli.json turtle cannot read`
    }
    if (mine.includes(pid)) return `${server}: the sessions' of ${where}`
    if (parent !== null) return `${server}: a run's, pid ${parent}'s, in ${where}`
    unowned.push(pid)
    return `${server}: no one's, in ${where}`
  })
  const detail = `${running.length} mobilecli server${running.length === 1 ? '' : 's'}: ${said.join('; ')}`
  if (unowned.length === 0) return ok(detail)
  return degraded(
    detail,
    `kill ${unowned.join(' ')}, from outside any sandbox, once sure no other tool uses ${unowned.length === 1 ? 'it' : 'them'}: no session or run of turtle's will stop ${unowned.length === 1 ? 'it' : 'them'}`,
  )
}

/** What still listens to the log of an App on a real iPhone, or forwards its way to tunnel, with no
 *  session open to end it: each ends by itself within a second of that, but for one that cannot, its
 *  listener killed say (ios-real-device) */
async function listeners(read: () => Promise<SessionProcess[] | null>): Promise<Found> {
  const left = (await read())?.filter(({ owned }) => !owned)
  if (left === undefined) return ok("cannot read this machine's processes here, as in a sandbox")
  if (left.length === 0) return ok("nothing listens to an iPhone's App with no session or run open")
  const what = {
    'phone-log': "listens to the App's log",
    forward: 'forwards to tunnel',
    mobilecli: "reads an App's log for no one",
  }
  const said = left.map((each) => {
    return `pid ${each.pid} ${what[each.what]}${each.dir === null ? '' : `, of ${each.dir}, not open`}`
  })
  return degraded(
    said.join('; '),
    `kill ${left.map(({ pid }) => pid).join(' ')}, from outside any sandbox: no session or run of turtle's will stop ${left.length === 1 ? 'it' : 'them'}`,
  )
}

/** The tools known by their instrumentation's package */
const TOOLS: [RegExp, string][] = [
  [/^com\.callstack\.agentdevice\./, 'agent-device'],
  [/^dev\.mobile\.maestro/, 'Maestro'],
  [/^io\.appium\./, 'Appium'],
]

/** The tool an instrumentation is, by its component as am names it: pkg/.Class for pkg/pkg.Class */
function named(component: string): string {
  const [, tool] = TOOLS.find(([pkg]) => pkg.test(component)) ?? []
  const instrumentation = `instrumentation ${component.replace(/^([^/]+)\/\1\./, '$1/.')}`
  return tool === undefined ? instrumentation : `${tool} (${instrumentation})`
}

/** Who holds UiAutomation on the device, which one process at a time can. mobilecli's DeviceServer
 *  is turtle's way to the device, an app_process. Another tool runs an instrumentation, as
 *  agent-device, Maestro, Appium and Espresso do, or is the uiautomator command */
async function occupancy(
  adb: Adb,
  serial: string,
): Promise<{ others: string[]; mobilecli: boolean }> {
  const shell = async (...command: string[]) =>
    String(await adb(['-s', serial, 'shell', ...command]))
  const [processes, activity] = await Promise.all([
    shell('ps', '-A', '-o', 'NAME,ARGS'),
    shell('dumpsys', 'activity', 'processes'),
  ])
  const rows = processes.split('\n').map((line) => line.trim().split(/\s+/))
  // The list of them, which names each once: its process's record names it as well
  const instrumentations = [
    ...activity.matchAll(
      /Instrumentation #\d+: ActiveInstrumentation\{\S+ \{([^}]+)\}(?! FINISHED)/g,
    ),
  ].map(([, component]) => named(component!))
  const uiautomator = rows.some((row) => row.slice(0, 2).includes('uiautomator'))
  return {
    others: [...instrumentations, ...(uiautomator ? ['the uiautomator command'] : [])],
    mobilecli: rows.some((row) => row.includes('com.mobilenext.mobilecli.DeviceServer')),
  }
}

/** The project's App is on its device, as what the cases launch. pm lists each package with the
 *  App's id in its own, the App's tests as well, so it is the line of that id alone */
async function app(adb: Adb, serial: string, { name, use }: Project): Promise<Found> {
  const listed = String(await adb(['-s', serial, 'shell', 'pm', 'list', 'packages', use.bundleId]))
  const installed = listed.split('\n').some((line) => line.trim() === `package:${use.bundleId}`)
  if (installed) return ok(`${name}: ${use.bundleId} on ${serial}`)
  return blocked(
    `${name}: ${use.bundleId} is not installed on ${serial}`,
    "change bundleId in turtle.config.ts to the App's, or install the App first",
  )
}

/** The device's language is the one the project's cases are written in. One turtle cannot read
 *  stops nothing: a person can see it */
async function language(
  adb: Adb,
  serial: string,
  name: string,
  locale: string,
  pkg: string | undefined,
): Promise<Found> {
  // The App's own language, where it has one, which it shows rather than the device's (iter-3)
  const { tag: device, of } = await languageOf(adb, serial, pkg)
  if (device === '') {
    return degraded(
      `${name}: turtle could not read ${serial}'s language: persist.sys.locale and ` +
        'ro.product.locale are empty',
      `make sure ${serial}'s language is ${locale}: turtle run and session open go on without ` +
        'checking it',
    )
  }
  checkLocale(name, serial, locale, device, of === 'app' ? pkg : undefined)
  return ok(
    of === 'app'
      ? `${name}: its cases are written for ${locale}, and ${pkg} on ${serial} has ${device}, a language of its own`
      : `${name}: its cases are written for ${locale}, and ${serial}'s language is ${device}`,
  )
}

const STOP = "stop it, then check again: turtle stops no other tool's process"

const INSTALL_CA =
  "npx tunnel ca install --android puts tunnel's CA on the device; install it from Settings: " +
  'Security & privacy > More security & privacy > Encryption & credentials > Install a ' +
  'certificate > CA certificate'

/** Whether the device trusts tunnel's CA, by what turtle knows (ca-management): its user
 *  certificates where adb may read them, else what turtle saw tunnel decrypt of it. With neither
 *  turtle cannot tell, which is not that none is installed. Where turtle holds that it does, a
 *  refusal of tunnel's certificate since, the device's as `refusal` finds it, says otherwise; where
 *  it cannot tell, the device's refusal is what it knows (ca-refusal-unknown-trust) */
async function ca(
  adb: Adb,
  serial: string,
  device: string,
  { ca_fingerprint }: Health,
  refusal: (after?: string) => Promise<Row | undefined>,
): Promise<Found> {
  const trust = await trustOf(adb, serial, device, ca_fingerprint)
  if (trust.by === 'read') {
    if (!trust.trusted) {
      return degraded(
        `${serial}: tunnel's CA, ${short(ca_fingerprint)}, is not among its user certificates`,
        INSTALL_CA,
      )
    }
    const since = await refusal()
    return ok(
      `${serial}: tunnel's CA is installed` +
        (since === undefined ? '' : `; yet ${refused(since)}: ${ON_ALREADY}`),
    )
  }
  if (trust.by === 'seen') {
    const since = await refusal(trust.at)
    if (since !== undefined) {
      return degraded(
        `${serial}: tunnel decrypted its HTTPS through this CA, last at ${local(trust.at)}; ` +
          `since, ${refused(since)}: the device does not trust tunnel's CA any more, or ${BUILD}`,
        'npx turtle device prepare puts the CA on the device again, with the steps; the next ' +
          'HTTPS tunnel decrypts of it ends this',
      )
    }
    return ok(
      `${serial}: tunnel decrypted its HTTPS through this CA, ${short(ca_fingerprint)}, last on ` +
        `${local(trust.at).slice(0, 10)}; adb cannot read its certificates`,
    )
  }
  // Nothing seen through this CA, which nothing of the device then overrules: whenever it was
  const since = await refusal()
  if (since !== undefined) {
    return degraded(
      `${serial}: ${untrusted(since, ca_fingerprint, trust.was)}`,
      "npx turtle device prepare puts tunnel's CA in Download, with the steps; where it went on " +
        'after that refusal, the next HTTPS tunnel decrypts of it ends this',
    )
  }
  const why = trust.was
    ? `it decrypted HTTPS through other CAs, the last ${short(trust.was.fingerprint)} on ` +
      `${local(trust.was.at).slice(0, 10)}, and never through tunnel's, ${short(ca_fingerprint)}`
    : 'adb cannot read its certificates, and tunnel has decrypted no HTTPS of it on this machine yet'
  return degraded(
    `${serial}: turtle cannot tell whether it trusts tunnel's CA: ${why}`,
    `a case or a session whose App sends HTTPS through tunnel settles it, where turtle may ` +
      `write ${dirname(trustFile())}; or ` +
      `${compare(ca_fingerprint)}. Where it is not installed, npx turtle device prepare puts it ` +
      'on the device, with the steps',
  )
}

/** An iOS simulator's proxy (ios-net-simulator): none is set on it, each launch turtle makes sends
 *  the App's requests to its tunnel's, by a library made here where it is not yet, whatever the App
 *  is (net-no-app-change). A process started otherwise has none of that: it goes there where the App
 *  reads TurtleProxy, as far as turtle can tell: the proxy it kept from a launch, as
 *  docs/app-test-build.md has it, or its build that names it */
async function simulatorProxy(
  run: Exec,
  udid: string,
  bundleId: string | undefined,
  { proxy }: Health,
): Promise<Found> {
  try {
    await simulatorLibrary(run)
  } catch (error) {
    if (!(error instanceof TurtleError)) throw error
    return blocked(`${udid}: ${error.message}`, error.hint)
  }
  const sends = `${udid}: each launch turtle makes sends the App's requests to 127.0.0.1:${proxy.port}, its tunnel's`
  if (bundleId === undefined) return ok(sends)
  const otherwise = `${sends}; a process started otherwise, from its icon or by a link, goes`
  try {
    const kept = await keptProxy(run, udid, bundleId)
    if (kept !== null) return ok(`${otherwise} to ${kept}, the ${PROXY_KEY} the App kept from one`)
    if (await namesProxy(run, udid, bundleId)) {
      return ok(`${otherwise} there where the App reads ${PROXY_KEY}, which its build names`)
    }
  } catch (error) {
    // An App not installed, or a command on the simulator that failed
    if (!(error instanceof TurtleError)) throw error
    return degraded(`${udid}: ${error.message}`, error.hint ?? 'install the App on the simulator')
  }
  return ok(
    `${otherwise} past tunnel, unless the App reads ${PROXY_KEY}, which turtle cannot tell ` +
      '(docs/app-test-build.md)',
  )
}

/** Whether an iOS simulator trusts tunnel's CA, as its trust store says (ios-net-simulator) */
async function simulatorCa(
  run: Exec,
  udid: string,
  project: string,
  { ca_fingerprint }: Health,
): Promise<Found> {
  let trusts: boolean
  try {
    trusts = await trustsCa(run, udid, ca_fingerprint)
  } catch (error) {
    // Its trust store that cannot be read
    if (!(error instanceof TurtleError)) throw error
    return degraded(
      `${udid}: ${error.message}`,
      error.hint ?? 'xcrun simctl list devices lists the simulators',
    )
  }
  if (trusts) {
    return ok(`${udid}: tunnel's CA, ${short(ca_fingerprint)}, is among its trusted roots`)
  }
  return degraded(
    `${udid}: tunnel's CA, ${short(ca_fingerprint)}, is not among its trusted roots`,
    `npx turtle device prepare --project ${project} --device ${udid} installs it`,
  )
}

/** What runs the simulators: Xcode's simctl, through xcrun, which lists them (ios-doctor-run-checks) */
async function xcode(run: Exec, found: (all: SimctlDevice[]) => void): Promise<Found> {
  let all: SimctlDevice[]
  try {
    all = await simctlDevices(run)
  } catch (error) {
    return blocked(
      `xcrun simctl does not list the simulators: ${(error as Error).message}`,
      "install Xcode, open it once for its simulators' tools, then make it xcrun's: sudo " +
        'xcode-select -s /Applications/Xcode.app',
    )
  }
  found(all)
  const booted = all.filter(({ state }) => state === 'Booted').length
  return ok(`xcrun simctl lists ${all.length} simulators, ${booted} booted`)
}

/** mobilecli's agent on the simulator, which every call to it goes through. A run and a session
 *  put it there where it is not, which takes a minute or two (ios-driver-errors), or where it is
 *  another mobilecli's (mobilewright-upgrade), and again on a clone, whose agent is the simulator's
 *  it was cloned from; they refuse a simulator whose clone's agent runs from its directory
 *  (ios-sim-agent-port) */
async function agent(run: Exec, binary: () => string, udid: string): Promise<Found> {
  let status: AgentStatus
  try {
    status = await agentOn(run, binary(), udid)
  } catch (error) {
    // mobilecli that does not run: its own line says why
    status = { ok: false, said: (error as Error).message }
  }
  if (!status.ok) {
    return degraded(
      `${udid}: mobilecli's agent does not answer: ${status.said}. turtle run and session open ` +
        'put it there first, which takes a minute or two',
      `npx mobilecli agent install --device ${udid} puts it there now; once there, it stays`,
    )
  }
  const { other, shared } = await agentOwner(run, udid, status)
  if (shared !== undefined) return blocked(`${udid}: ${shared.message}`, shared.hint)
  const version = mobilecliVersion(binary())
  const old = otherVersion(status, version)
  if (old !== undefined) {
    return degraded(
      `${udid}: mobilecli's agent is version ${old}, and this mobilecli's is ${version}. turtle run ` +
        'and session open put that one there first, which takes a minute or two',
      `npx mobilecli agent install --device ${udid} puts it there now; once there, it stays`,
    )
  }
  if (other !== undefined) {
    return degraded(
      `${udid}: a clone, with mobilecli's agent registered in simulator ${other}'s directory: ` +
        `what is sent to ${other} can reach it. turtle run and session open put the agent on it ` +
        'again first, which takes a minute or two',
      `npx mobilecli agent install --device ${udid} --force puts it there now; once there, it stays`,
    )
  }
  return ok(`${udid}: mobilecli's agent answers`)
}

/** Xcode's devicectl, which turtle reaches a real iPhone's App through (ios-real-device) */
async function devicectl(run: Exec): Promise<Found> {
  try {
    return ok(`xcrun devicectl ${(await run('xcrun', ['devicectl', '--version'])).trim()}`)
  } catch (error) {
    return blocked(
      `xcrun devicectl does not run: ${(error as Error).message}`,
      "install Xcode 27 or later, open it once, then make it xcrun's: sudo xcode-select -s " +
        '/Applications/Xcode.app',
    )
  }
}

/** A real iPhone as devicectl sees it (ios-real-device) */
async function iphone(run: Exec, udid: string): Promise<Found> {
  const { osVersion, developerMode, wired } = await stateOf(run, udid)
  const line = `${udid}: iOS ${osVersion}`
  if (!developerMode) {
    return blocked(
      `${line}, Developer Mode off: it starts no App built on this Mac`,
      'on the iPhone, Settings > Privacy & Security > Developer Mode, which restarts it',
    )
  }
  if (!wired) {
    return degraded(
      `${line}, not on its cable: turtle has been tried on the cable alone`,
      'put it on its cable',
    )
  }
  return ok(`${line}, on its cable, Developer Mode on`)
}

/** How long before a profile runs out doctor says so: a free account's lasts 7 days */
const SOON_MS = 2 * 24 * 60 * 60 * 1000

/** What is signed for a real iPhone, by when its profile runs out, `renew` being what signs it anew */
function signed(line: string, until: Date | undefined, renew: string): Found {
  if (until === undefined) return ok(`${line}; turtle could not read till when it is signed`)
  const left = until.getTime() - Date.now()
  if (left <= 0) {
    return blocked(`${line}, signed till ${dayOf(until)}: iOS starts it no more`, renew)
  }
  const said = `${line}, signed till ${dayOf(until)}`
  return left <= SOON_MS
    ? degraded(
        said,
        `built before then, it keeps that day, as Xcode keeps its profile: once it has passed, ${renew}`,
      )
    : ok(said)
}

/** mobilecli's agent on a real iPhone, which device prepare alone puts there. Whether the iPhone
 *  trusts its developer shows only as it starts, which doctor does not do (ios-real-device) */
async function phonesAgent(
  run: Exec,
  binary: () => string,
  udid: string,
  project: string,
): Promise<Found> {
  const status = await agentOn(run, binary(), udid)
  const version = mobilecliVersion(binary())
  const renew = `npx turtle device prepare --project ${project} --device ${udid} puts a new one there`
  const missing = phoneAgent(udid, status, version)
  if (missing !== undefined) return blocked(missing.message, renew)
  const until =
    status.bundleId === undefined
      ? undefined
      : await expiryOf(run, udid, status.bundleId).catch(() => undefined)
  return signed(`${udid}: mobilecli's agent ${version}`, until, renew)
}

/** The project's App on a real iPhone, its version, and what of turtle's snapshots it takes
 *  (ios-real-device) */
async function phonesApp(
  run: Exec,
  udid: string,
  { name, use }: Project,
  appPath: string | undefined,
): Promise<Found> {
  const app = await listed(run, udid, use.bundleId)
  if (app === undefined) throw notOnPhone(udid, use.bundleId)
  const line = `${name}: ${use.bundleId} ${app.version} (${app.bundleVersion}) on ${udid}`
  if (!app.containerAccessible) {
    return degraded(
      `${line}, its data out of this Mac's reach: no snapshot of it can be saved or put back`,
      "install a build signed for development, as Xcode's Debug configuration makes",
    )
  }
  const until = await expiryOf(run, udid, use.bundleId).catch(() => undefined)
  const found = signed(line, until, 'build it again, which signs it anew, and install it')
  if (appPath !== undefined) return found
  const without =
    "; a snapshot cannot be put back there: the project's appPath names no build of it on this Mac"
  return { ...found, detail: `${found.detail}${without}` }
}

/** The project's App on the simulator, and its version as its Info.plist says it */
async function simulatorApp(run: Exec, udid: string, { name, use }: Project): Promise<Found> {
  const { versionName, versionCode } = await appVersion(run, udid, use.bundleId)
  return ok(`${name}: ${use.bundleId} ${versionName} (${versionCode}) on ${udid}`)
}

/** The simulator's own language against the one the cases are written in. Each launch hands the
 *  App the project's (ios-logs-locale-settings): the simulator's is that of its system's alerts,
 *  which an interrupt may find by their text */
async function simulatorLocale(
  run: Exec,
  udid: string,
  name: string,
  locale: string,
): Promise<Found> {
  const own = await simulatorLanguage(run, udid)
  const hands = `${name}: its cases are written for ${locale}, which each launch hands the App`
  const set = `set ${udid}'s language to ${locale} in its Settings > General > Language & Region`
  if (own === '') {
    return degraded(
      `${hands}; turtle could not read ${udid}'s own, which its system's alerts are in`,
      `make sure it is ${locale}, else ${set}`,
    )
  }
  const primary = (tag: string) => tag.split(/[-_]/)[0]!.toLowerCase()
  if (primary(own) === primary(locale)) {
    return ok(`${hands}, and ${udid}'s own, which its system's alerts are in, is ${own}`)
  }
  return degraded(
    `${hands}, and ${udid}'s own is ${own}: its system's alerts, a permission's say, are in ` +
      `${own}, and an interrupt that finds one by its ${locale} text does not`,
    set,
  )
}

/** The turtle Skill the agents find here, the project's and the user's, each of the version of this
 *  turtle (iter-1): none, and the agent knows nothing of turtle; another version's, and it says
 *  commands this one has not, or not the ones it has */
function skill(cwd: string, home: string): Found {
  const found = skillPlaces(cwd, home).flatMap(({ where, agent, path }) => {
    const file = readSkill(path)
    return file?.turtle ? [{ where, agent, file }] : []
  })
  if (found.length === 0) {
    return degraded(
      'no turtle Skill for Claude Code or Codex, here or for the user: an agent will not know turtle',
      'turtle init --claude (or --codex) for this project, or turtle init --user --claude for every repository',
    )
  }
  // Claude Code takes the user's skill over a project's of the same name, as tried on 2.1.325 (iter-1)
  const userClaude = found.some(({ where, agent }) => where === 'user' && agent === 'claude')
  const said = found.map(
    ({ where, agent, file }) =>
      `${where} ${agent}: ${file.kind} ${file.version ?? 'without a version'}` +
      (file.link ? `, a link to ${file.link}` : '') +
      (where === 'project' && agent === 'claude' && userClaude ? ", which the user's shadows" : ''),
  )
  const off = found.filter(({ file }) => compareVersions(file.version, version) !== 0)
  if (off.length === 0) return ok(said.join('; '))
  const fixes = off.map(({ where, agent, file }) =>
    file.link !== undefined
      ? `update what ${file.link} is a link to`
      : where === 'user'
        ? `turtle init --user --${agent}`
        : `turtle init --${agent}`,
  )
  return degraded(
    `${said.join('; ')}: turtle is ${version}, and ${off.length === 1 ? 'that one is' : 'those are'} not`,
    [...new Set(fixes)].join(', then '),
  )
}

/** The device's animations are on, unless an open session turned them off: off with none open,
 *  a run or a session stopped before it put back the settings its case or intent asked for (iter-1).
 *  Off as turtle keeps them set, the settings line says the rest (doctor-settings-leftover) */
async function animations(adb: Adb, serial: string, id: string, cwd: string): Promise<Found> {
  if (!(await animationsOff(adb, serial))) return ok(`${serial}: on`)
  if (keptSettings(id)?.settings.animations === 'off') {
    return ok(`${serial}: off, as turtle set them: the settings line says whether they are back`)
  }
  if (listSessions(cwd).some(({ closedAt }) => closedAt === null)) {
    return ok(`${serial}: off, as a session open now may have set them`)
  }
  return degraded(
    `${serial}: off, and no session is open: a run or a session stopped before it put them back`,
    SCALES.map((key) => `adb -s ${serial} shell settings put global ${key} 1`).join(' && '),
  )
}

/** What a run or a session set on the device and did not put back, as turtle keeps it outside the
 *  device till it does: what a turtle running now or a session open holds is theirs to put back
 *  (doctor-settings-leftover) */
function settingsLeft(serial: string, id: string, restore: string): Found {
  const kept = keptSettings(id)
  if (kept === undefined) return ok(`${serial}: nothing turtle set is left`)
  const set = Object.entries(kept.settings)
    .map(([name, value]) => `${name} ${value}`)
    .join(', ')
  const holder = holderOf(kept)
  if (holder !== undefined) return ok(`${serial}: ${set}, set by ${holder}`)
  return degraded(
    `${serial}: ${set}, which a run or a session set at ${local(kept.at)} and did not put back`,
    restore,
  )
}

/** The device's screen is on and unlocked: off or locked, no App comes to the foreground, and
 *  session open and run fail. One turtle cannot read stops nothing */
async function screen(adb: Adb, serial: string): Promise<Found> {
  const found = await screenOf(adb, serial)
  if (found === undefined) {
    return degraded(
      `${serial}: turtle could not read whether its screen is on and unlocked`,
      `make sure it is: off or locked, session open and run fail as the App does not come to the foreground`,
    )
  }
  const problem = screenProblem(serial, found)
  return problem === undefined ? ok(`${serial}: on and unlocked`) : blocked(problem, WAKE_UNLOCK)
}

/** A proxy a run or a session that stopped left on the device, or a device prepare of before,
 *  whatever the tunnel does: stopped, the device has no network, which is when it matters most.
 *  undefined for none (net-no-app-change), or one the phone has put back itself */
async function leftProxy(
  adb: Adb,
  serial: string,
  id: string,
  restore: string,
): Promise<Found | undefined> {
  const left = await proxyLeftOn(adb, { id, serial })
  if (left === undefined) return undefined
  return degraded(
    `${serial}: ${left.set}, which ${left.whose} set and did not put back: with the tunnel ` +
      'stopped the device has no network. The next run or session puts it back first',
    restore,
  )
}

/** The device's proxy now: a run and a session set tunnel's as they start and put it back as they
 *  end, but for a person's that is tunnel's already. One that a run or a session holds says whose
 *  it is. Wrong is one of 127.0.0.1 whose port adb forwards nowhere, whoever set it: the device has
 *  no network (net-no-app-change) */
function proxy(serial: string, id: string, at: Route, { proxy: { port } }: Health): Found {
  const holders = proxyHolders(id)
  const held = `held by ${holders.join(', and by ')}, which puts it back as it ends`
  const on = at.where === 'global' ? 'for the whole device' : 'set on the network it is on'
  if (at.via === 'reverse-lost') {
    const theirs = at.proxy!.split(':').at(-1)
    const forward = `adb -s ${serial} reverse tcp:${theirs} tcp:${theirs}`
    const lost = 'which adb reverse forwards nowhere, as after the cable was out: the device has no'
    if (holders.length > 0) {
      return degraded(
        `${serial}: ${at.proxy}, ${lost} network, ${held}`,
        `${forward}, as the next run or session open does`,
      )
    }
    const off =
      at.where === 'global'
        ? `adb -s ${serial} shell settings put global http_proxy :0 takes it away`
        : "set the Wi-Fi network's proxy to None in its Settings"
    return degraded(
      `${serial}: ${at.proxy}, ${on}, ${lost} network, but where an App on it answers there`,
      `${forward}, for a proxy on this machine; or ${off}`,
    )
  }
  const tunnels =
    at.via === 'reverse'
      ? `through adb reverse to tunnel's, port ${port}`
      : at.via === 'emulator' || at.via === 'lan'
        ? "tunnel's"
        : undefined
  if (holders.length > 0) {
    return ok(
      `${serial}: ${at.proxy || 'none'}, ${tunnels ?? `not tunnel's, port ${port}`}, ${held}`,
    )
  }
  if (tunnels !== undefined) {
    return ok(
      `${serial}: ${at.proxy}, ${tunnels}, ${on}: a person's, which a run and a session leave as ` +
        'it is',
    )
  }
  const now =
    at.proxy === undefined
      ? 'none for the whole device, and turtle could not read the one of its network'
      : at.proxy === ''
        ? 'none'
        : `${at.proxy}, ${on}`
  return ok(
    `${serial}: ${now}; a run and a session set tunnel's as they start, and put it back as they end`,
  )
}

/** The session the run replays has recordings: the config's, or the tunnel's own */
async function recordings(
  adminUrl: string,
  session: string | undefined,
  health: Health,
): Promise<Found> {
  const sessions = await tunnelSessions(adminUrl)
  const name = session ?? health.session
  const count = sessions[name] ?? 0
  if (count > 0) return ok(`session ${name}: ${count} recording${count === 1 ? '' : 's'}`)
  const others = Object.entries(sessions)
    .filter(([, n]) => n > 0)
    .map(([other, n]) => `${other} (${n})`)
  return degraded(
    `session ${name} has no recordings: under replay, the requests no rule answers get none, a ` +
      "case's with network: as well",
    others.length > 0
      ? `name one that has them as net.session in turtle.config.ts: ${others.join(', ')}`
      : `record some: npx tunnel record start --session ${name}`,
  )
}

/** The table, a line a check, and the verdict last. Without a newline at its end, as the text a
 *  failure prints before its code */
function table(checks: Check[], verdict: Verdict, names: string[]): string {
  const lines = checks.map(
    ({ status, name, detail, fix }) =>
      `${status.padEnd(9)}${name.padEnd(14)}${detail}${fix === undefined ? '' : `; fix: ${fix}`}`,
  )
  lines.push(verdict === 'ready' ? verdict : `${verdict}: ${[...new Set(names)].join(', ')}`)
  return lines.join('\n')
}

/** Runs the checks: ready and degraded resolve with them, and blocked throws them, with the code of
 *  the first check blocked */
export async function doctor(
  deps: DoctorDeps,
): Promise<{ data: { verdict: Verdict; checks: Check[] }; text: string }> {
  const { cwd, adb } = deps
  const checks: Check[] = []
  let config: LoadedConfig | undefined
  checks.push(
    await check('config', async () => {
      config = await loadConfig(cwd)
      return ok(`turtle.config.ts: ${config.projects.map(({ name }) => name).join(', ')}`)
    }),
  )
  checks.push({ name: 'node', ...node(deps.node ?? process.version) })
  checks.push({ name: 'skill', ...skill(cwd, deps.home ?? homedir()) })
  // adb for the Android projects, and the config that cannot be read; Xcode's simctl for the iOS
  // ones (ios-doctor-run-checks)
  const platforms = new Set(config?.projects.map(({ use }) => use.platform))
  if (config === undefined || [...platforms].some((platform) => platform !== 'ios')) {
    checks.push(
      await check('adb', async () => {
        let online: string[]
        try {
          online = await onlineSerials(adb)
        } catch (error) {
          if (!(error instanceof TurtleError)) throw error
          return blocked(
            error.message,
            "put adb on the PATH: it comes with Android's platform-tools",
          )
        }
        return ok(online.length === 0 ? 'no device online' : `online: ${online.join(', ')}`)
      }),
    )
  }
  const run = deps.exec ?? realExec
  // Every simulator on this Mac, booted or not, as simctl lists them
  let simctl: SimctlDevice[] | undefined
  if (platforms.has('ios')) {
    checks.push(await check('xcode', () => xcode(run, (all) => (simctl = all))))
  }
  // The devices of the projects, by their serials, each to its id, which names its tunnel: what
  // the checks of a device look at. Every device a project's cases may run on (stage 2)
  const serials = new Map<string, string>()
  // Every Android device mobilecli lists, whose tunnel a device's may be (review I3)
  const online = new Set<string>()
  // The iOS simulators of the projects, by their udids, each to its App (ios-net-simulator)
  const simulators = new Map<string, Project>()
  // The real iPhones of every project
  const iphones = new Set<string>()
  for (const project of config?.projects ?? []) {
    const found: string[] = []
    // The project's simulators online
    const booted: string[] = []
    // Its real iPhones connected
    const phones: string[] = []
    checks.push(
      await check('device', async () => {
        const hint = 'mobilecli devices lists the devices it sees'
        const listed = await listDevices(project.use.platform, deps.driver?.()).catch((error) => {
          const said = `mobilecli cannot list the devices: ${(error as Error).message}`
          throw deviceNotReady(error, hint) ?? new TurtleError('DEVICE_NOT_READY', said, { hint })
        })
        for (const each of listed) if (each.platform === 'android') online.add(each.id)
        // A simulator that is not booted, or not on this Mac, says which, as simctl lists them
        const { platform, deviceType } = project.use
        if (platform === 'ios' && deviceType === 'simulator' && simctl !== undefined) {
          if (devicesOf(listed, project).length === 0) {
            const down = noSimulator(project, simctl)
            if (down !== undefined) throw down
          }
        }
        // None online says so
        deviceOf(listed, project)
        const said: string[] = []
        for (const device of devicesOf(listed, project)) {
          if (device.platform !== 'android') {
            if (device.type === 'simulator') {
              simulators.set(device.id, project)
              booted.push(device.id)
            } else {
              phones.push(device.id)
              iphones.add(device.id)
            }
            said.push(device.id)
            continue
          }
          const serial = await serialOf(adb, device.id)
          serials.set(serial, device.id)
          found.push(serial)
          said.push(serial === device.id ? device.id : `${device.id}, adb's ${serial}`)
        }
        return ok(`${project.name}: ${said.join('; ')}`)
      }),
    )
    // Where a device is online: none, the device check says so
    const locale = config?.metadata.turtle.projects[project.name]?.locale
    for (const online of found) {
      checks.push(await check('app', () => app(adb, online, project)))
      if (locale !== undefined) {
        checks.push(
          await check('locale', () =>
            language(adb, online, project.name, locale, project.use.bundleId),
          ),
        )
      }
      const id = serials.get(online)!
      checks.push(await check('animations', () => animations(adb, online, id, cwd)))
      const named = config!.projects.length > 1 ? `--project ${project.name} ` : ''
      const restore = `npx turtle device restore ${named}--device ${id}`
      checks.push(await check('settings', async () => settingsLeft(online, id, restore)))
      const proxy = await leftProxy(adb, online, id, restore)
      if (proxy !== undefined) checks.push({ name: 'proxy', ...proxy })
      checks.push(await check('screen', () => screen(adb, online)))
    }
    // A simulator has no screen to lock, animations turtle sets, or UiAutomation to share
    const binary = deps.mobilecli ?? mobilecliBinary
    for (const udid of booted) {
      checks.push(await check('agent', () => agent(run, binary, udid)))
      checks.push(await check('app', () => simulatorApp(run, udid, project)))
      // Its global defaults, timeFormat's, outlast the App as Android's settings do
      const named = config!.projects.length > 1 ? `--project ${project.name} ` : ''
      const restore = `npx turtle device restore ${named}--device ${udid}`
      checks.push(await check('settings', async () => settingsLeft(udid, udid, restore)))
      if (locale !== undefined) {
        checks.push(await check('locale', () => simulatorLocale(run, udid, project.name, locale)))
      }
    }
    if (phones.length > 0) {
      checks.push(await check('devicectl', () => devicectl(run)))
      checks.push(
        await check('listeners', () => listeners(deps.sessionProcesses ?? sessionProcesses)),
      )
    }
    for (const udid of phones) {
      checks.push(await check('iphone', () => iphone(run, udid)))
      checks.push(
        await check('screen', async () => {
          if (await locked(run, udid)) throw isLocked(udid)
          return ok(`${udid}: unlocked`)
        }),
      )
      checks.push(await check('agent', () => phonesAgent(run, binary, udid, project.name)))
      const { appPath } = config!.metadata.turtle.projects[project.name] ?? {}
      checks.push(await check('app', () => phonesApp(run, udid, project, appPath)))
    }
  }
  checks.push(
    await check('mobilecli', () =>
      mobilecli(
        deps.mobilecli ?? mobilecliBinary,
        // The engine sets it as it loads, but where it cannot: mobilecli's own then
        deps.mobilecliHome ??
          (process.env.MOBILECLI_HOME || join(deps.home ?? homedir(), '.mobilecli')),
      ),
    ),
  )
  checks.push(await check('server', () => server(cwd, deps.legacyPort)))
  checks.push(await check('servers', () => servers(cwd, deps.servers ?? runningServers)))
  for (const serial of serials.keys()) {
    checks.push(
      await check('uiautomation', async () => {
        const { others, mobilecli } = await occupancy(adb, serial)
        if (others.length === 0) {
          return ok(`${serial}: ${mobilecli ? "mobilecli's DeviceServer, turtle's own" : 'free'}`)
        }
        const holds = `${others.join(', ')} holds UiAutomation`
        return blocked(`${serial}: ${holds}, which turtle drives the device through`, STOP)
      }),
    )
  }
  const net = config?.metadata.turtle.net
  if (net) {
    // The tunnel of each device found, and each device against its own: one whose device is off
    // is not checked (stage 2). The project's tunnel's instances read, none made (per-device-tunnel)
    const healths = new Map<string, Health>()
    const ids = [...serials.values(), ...simulators.keys()]
    let instances: Map<string, Instance> | null | undefined
    for (const adminUrl of tunnelsOf(net, [...ids, ...iphones])) {
      let health: Health | undefined
      checks.push(
        await check('tunnel', async () => {
          health = await tunnelHealth(adminUrl)
          const line = `tunnel ${health.version} at ${adminUrl}`
          if (adminUrl !== net.adminUrl) return ok(line)
          instances = await instancesOf(adminUrl, ids)
          if (instances !== null) return ok(line)
          return degraded(
            `${line} opens no tunnel for each device: its devices share it, one at a time`,
            `upgrade tunnel-use to ${INSTANCES_SINCE} or later where tunnel runs, and start it ` +
              'again',
          )
        }),
      )
      if (health !== undefined) {
        const tunnel = health
        healths.set(adminUrl, tunnel)
        checks.push(await check('recordings', () => recordings(adminUrl, net.session, tunnel)))
      }
    }
    // What an App on a real iPhone may need a person to set there, which no command reads: said,
    // and never a fault. A tunnel that does not answer has its own line
    for (const udid of iphones) {
      const tunnel = healths.get(tunnelFor(net, udid))
      if (tunnel === undefined) continue
      checks.push(await check('proxy', async () => ok(`${udid}: ${wifiProxy(tunnel.proxy)}`)))
    }
    // An Android device by its serial, a simulator by its udid
    const named = [...serials, ...[...simulators.keys()].map((udid) => [udid, udid] as const)]
    for (const [serial, id] of named) {
      // The device's own tunnel; the project's, where it does not answer, says so itself
      const given = net.devices?.[id]
      if (given === undefined && instances === undefined) continue
      const its: { adminUrl?: string } = {}
      checks.push(
        await check('tunnel', async () => {
          if (given !== undefined) {
            its.adminUrl = given
            return ok(`${serial}: ${given}, its own, by net.devices`)
          }
          if (instances === null) {
            its.adminUrl = net.adminUrl
            return ok(`${serial}: ${net.adminUrl}, the project's, which its devices share`)
          }
          const instance = instances!.get(id)
          const on = simulators.get(id)
          const prepare = `npx turtle device prepare${on ? ` --project ${on.name}` : ''} --device ${id}`
          if (instance === undefined) {
            return degraded(`${serial} has no tunnel of its own yet`, `${prepare} makes it`)
          }
          if (instance.adminUrl === null) {
            return degraded(`${serial}'s tunnel did not start: ${instance.error}`, `${prepare}`)
          }
          healths.set(instance.adminUrl, await tunnelHealth(instance.adminUrl))
          its.adminUrl = instance.adminUrl
          return ok(`${serial}: ${instance.adminUrl}, its instance of the project's tunnel`)
        }),
      )
      // A tunnel that does not answer: its own check says so
      const { adminUrl } = its
      const tunnel = adminUrl === undefined ? undefined : healths.get(adminUrl)
      if (adminUrl === undefined || tunnel === undefined) continue
      if (simulators.has(id)) {
        checks.push(
          await check('proxy', () =>
            simulatorProxy(run, id, simulators.get(id)!.use.bundleId, tunnel),
          ),
        )
        checks.push(await check('ca', () => simulatorCa(run, id, simulators.get(id)!.name, tunnel)))
        continue
      }
      // A refusal in its log is this device's where no other device online goes through it
      const alone = aloneOn(net, adminUrl, id, [...online])
      // How it reaches its tunnel, which the refusal's clients go by
      let reached: Route | undefined
      const refusal = async (after?: string) =>
        alone ? refusalOf(adminUrl, reached?.via, after) : undefined
      // One left on the device has its line already
      if ((await proxyLeftOn(adb, { id, serial })) === undefined) {
        checks.push(
          await check('proxy', async () => {
            const ports = { own: tunnel.proxy.port, lanIps: tunnel.proxy.lan_ips }
            reached = await route(adb, serial, ports)
            return proxy(serial, id, reached, tunnel)
          }),
        )
      }
      checks.push(await check('ca', () => ca(adb, serial, id, tunnel, refusal)))
    }
  }

  const names = (status: Status) =>
    checks.filter((found) => found.status === status).map(({ name }) => name)
  const verdict: Verdict =
    names('blocked').length > 0 ? 'blocked' : names('degraded').length > 0 ? 'degraded' : 'ready'
  const data = { verdict, checks }
  const text = table(checks, verdict, names(verdict === 'blocked' ? 'blocked' : 'degraded'))
  const first = checks.find(({ status }) => status === 'blocked')
  if (first === undefined) return { data, text: `${text}\n` }
  throw new TurtleError(CODES[first.name] ?? 'DEVICE_NOT_READY', `${first.name}: ${first.detail}`, {
    ...(first.fix !== undefined && { hint: first.fix }),
    data,
    text,
  })
}

/** Before turtle run starts anything: a device of the run's projects that is not online, that
 *  another tool holds UiAutomation on, whose screen is off or locked, or whose language is not the
 *  one the project's cases are written in, is DEVICE_NOT_READY, which says so. The run
 *  would fail on each later, with an error that names none of them: for no device, once
 *  Mobilewright's wait for one is over; for the other tool, after the App's cold start; for the
 *  language, at the first text a case asserts. The screen each case's launch names, and the run
 *  stops before the first case all the same. On an iOS simulator (ios-doctor-run-checks): one that
 *  is not booted says so, by simctl's list, and an App not installed on it; mobilecli's agent the
 *  run puts there itself, and the App gets the cases' language at each launch. These are the
 *  checks: what else is wrong with a device, the run says as it does. They are the checks of the
 *  devices the run takes, of the projects its cases run on, `projects`: `workers` of each one's,
 *  the first ones listed, as Mobilewright's pool gives them, or the one `device` names, --device's,
 *  which has to be one of each project's (device-selection): a device beside them that is not
 *  ready stops nothing (stage 2). Fewer online than `workers` is USAGE. Resolves with each Android
 *  project's devices the run takes that adb could read, by mobilecli's id and adb's serial, and
 *  each iOS project's simulators it takes
 */
export async function assertDevicesReady(
  config: LoadedConfig,
  projects: readonly string[],
  {
    adb = realAdb,
    driver,
    exec: run = realExec,
  }: { adb?: Adb; driver?: () => Driver; exec?: Exec },
  workers = 1,
  device?: string,
): Promise<{
  android: Record<string, { id: string; serial: string }[]>
  simulators: Record<string, string[]>
  /** The real iPhones, which have no tunnel of their own (ios-real-device) */
  phones: Record<string, string[]>
  /** The name of each device online for the run's projects, by its id, as mobilecli lists it:
   *  iPhone 16. Each, as the device pool may take any of them */
  names: Record<string, string>
}> {
  const serials: Record<string, { id: string; serial: string }[]> = {}
  const simulators: Record<string, string[]> = {}
  const phones: Record<string, string[]> = {}
  const names: Record<string, string> = {}
  // A project of no platform drives no device: a plain Playwright one's
  const taken = config.projects.filter(
    ({ name, use }) => projects.includes(name) && ['android', 'ios'].includes(use.platform),
  )
  // As doctor's device check has it: a listing that failed says nothing of the devices, and what
  // mobilecli said, in data.error, tells a sandbox that keeps it out from no mobilecli at all
  const hint = 'mobilecli devices lists the devices it sees. turtle doctor checks the rest'
  const listings = new Map<string, Promise<ListedDevice[]>>()
  const list = (platform: 'android' | 'ios') => {
    if (!listings.has(platform)) {
      const listing = listDevices(platform, driver?.()).catch((error) => {
        const said = (error as Error).message
        throw (
          deviceNotReady(error, hint) ??
          new TurtleError('DEVICE_NOT_READY', `mobilecli cannot list the devices: ${said}`, {
            hint,
            data: { error: said },
          })
        )
      })
      // Read where it is awaited
      listing.catch(() => {})
      listings.set(platform, listing)
    }
    return listings.get(platform)!
  }
  const online = async (each: Project) => {
    const { platform, deviceType } = each.use
    const listed = await list(platform === 'ios' ? 'ios' : 'android')
    for (const each of listed) {
      const name = reportedName(each)
      if (name) names[each.id] = name
    }
    // A simulator that is not booted, or not on this Mac: simctl says which. One it cannot list
    // leaves mobilecli's word
    if (platform === 'ios' && deviceType === 'simulator' && devicesOf(listed, each).length === 0) {
      const all = await simctlDevices(run).catch(() => undefined)
      const down = all === undefined ? undefined : noSimulator(each, all)
      if (down !== undefined) throw down
    }
    let named: DeviceSpec
    try {
      // None online is what this says, and one --device names that is not of them
      named = deviceOf(listed, each, device)
    } catch (error) {
      const { message, data, hint } = error as TurtleError
      throw new TurtleError('DEVICE_NOT_READY', message, {
        hint:
          device === undefined && platform === 'ios' && deviceType === 'real'
            ? hint
            : device === undefined
              ? `Start the device the project names${platform === 'ios' ? '' : ', as its emulator'}, or run turtle doctor`
              : "turtle doctor lists each project's devices online, by the id --device takes; " +
                'name the project with --project where the run has several',
        data,
      })
    }
    return device === undefined ? devicesOf(listed, each) : [named]
  }
  const held = async (id: string) => {
    const serial = await serialOf(adb, id)
    return { serial, others: (await occupancy(adb, serial)).others }
  }
  for (const each of taken) {
    const devices = await online(each)
    // Each worker takes a device of its own: more workers than devices only wait for one
    if (devices.length < workers) {
      const ids = devices.map(({ id }) => id)
      throw new TurtleError(
        'USAGE',
        `--workers ${workers} runs ${workers} devices at once, and project ${each.name} has ` +
          `${devices.length} online: ${ids.join(', ')}`,
        {
          hint: `Start more of the devices the project names, or run with --workers ${devices.length}`,
          data: { project: each.name, devices: ids },
        },
      )
    }
    if (each.use.platform === 'ios') {
      simulators[each.name] = []
      phones[each.name] = []
      for (const { id, type } of devices.slice(0, workers)) {
        if (type !== 'simulator') {
          phones[each.name]!.push(id)
          const problem = await phoneProblem(run, id, theMobilecli(), each.use.bundleId)
          if (problem !== undefined) throw problem
          continue
        }
        simulators[each.name]!.push(id)
        // simctl that fails here leaves the run to say so as it launches the App
        if ((await installedOn(run, id, each.use.bundleId).catch(() => true)) === false) {
          throw notInstalled(id, each.use.bundleId)
        }
        // What each launch takes for the App's requests to go through tunnel: a run has it first
        if (config.metadata.turtle.net !== false) await simulatorLibrary(run)
      }
      continue
    }
    serials[each.name] = []
    for (const { id } of devices.slice(0, workers)) {
      // adb that fails here fails the run as well, which says so itself
      const found = await held(id).catch(() => undefined)
      if (found === undefined) continue
      const { serial, others } = found
      serials[each.name]!.push({ id, serial })
      if (others.length > 0) {
        const holds = `${others.join(', ')} holds UiAutomation on ${serial}`
        throw new TurtleError(
          'DEVICE_NOT_READY',
          `${holds}, which turtle drives the device through`,
          {
            hint: `${STOP}. turtle doctor checks the rest`,
            data: { project: each.name, serial, others },
          },
        )
      }
      await assertScreenReady(adb, serial)
      const { locale } = config.metadata.turtle.projects[each.name] ?? {}
      if (locale === undefined) continue
      // Here as well: adb that fails leaves the run to say so. A language turtle cannot read,
      // which doctor says, stops nothing either
      const { bundleId } = each.use
      const { tag: device, of } = await languageOf(adb, serial, bundleId).catch(() => ({
        tag: '',
        of: 'system' as const,
      }))
      if (device !== '')
        checkLocale(each.name, serial, locale, device, of === 'app' ? bundleId : undefined)
    }
  }
  return { android: serials, simulators, phones, names }
}
