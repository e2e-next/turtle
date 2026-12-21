// What turtle does to the App on a real iPhone besides mobilecli's calls (ios-real-device), each
// as ios-app.ts does it on a simulator: it launches it with launch arguments and an environment,
// stops it, tells whether it runs, reads its version, and saves and puts back its data. Through
// Xcode's devicectl, which reaches the phone over its cable: its JSON, never its text, which Apple
// keeps for people. Seen with the devicectl of Xcode 27.3 on an iPhone with iOS 27.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { BlockList } from 'node:net'
import { networkInterfaces, tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { TurtleError } from '../errors.ts'
import { alive } from '../session/mobilecli.ts'
import { agentOn, phoneAgent } from './ios.ts'
import {
  CONTAINER_METADATA,
  type Exec,
  ExecFailed,
  type IosSnapshotFiles,
  type IosSnapshotMeta,
  type LaunchWith,
  plistValue,
  refuseOver,
} from './ios-app.ts'

/** An error of devicectl's JSON, with the one it nests under it */
interface ErrorJson {
  domain: string
  code: number
  userInfo?: {
    NSLocalizedDescription?: { string?: string }
    NSLocalizedFailureReason?: { string?: string }
    NSUnderlyingError?: { error?: ErrorJson }
  }
}

/** devicectl that failed: the domain and the code of each error it nests, the outermost first, and
 *  what they say, the first reason given, else the description */
export class DevicectlFailed extends Error {
  readonly codes: { domain: string; code: number }[]
  /** What the one nested deepest says: of an install, why, where those over it are general and in
   *  the iPhone's language */
  readonly deepest: string | undefined
  /** All they say: some of it is in the iPhone's language, which of it differs */
  readonly all: string
  constructor(errors: ErrorJson[]) {
    const reasons = errors.flatMap(
      ({ userInfo }) => userInfo?.NSLocalizedFailureReason?.string ?? [],
    )
    const said = errors.flatMap(({ userInfo }) => userInfo?.NSLocalizedDescription?.string ?? [])
    super(reasons[0] ?? said[0] ?? errors.map(({ domain, code }) => `${domain} ${code}`).join(', '))
    this.codes = errors.map(({ domain, code }) => ({ domain, code }))
    this.deepest = said.at(-1)
    this.all = [...reasons, ...said].join('\n')
  }
  has(domain: string, code: number): boolean {
    return this.codes.some((each) => each.domain === domain && each.code === code)
  }
}

/** How long a call of devicectl may take, in seconds, which it ends by itself after: a large App is
 *  minutes to install, and its data to copy, and what only asks the iPhone takes a moment */
const limitOf = ([, command]: readonly string[]): number =>
  command === 'install' || command === 'copy' ? 600 : command === 'process' ? 60 : 30

/** devicectl's result, from its JSON. One that fails rejects with DevicectlFailed, and one that
 *  wrote no JSON, as where there is no Xcode, as it is; one that came to its time limit says so */
export async function devicectl<T>(run: Exec, args: readonly string[]): Promise<T> {
  const kind = args.slice(0, 3)
  const limit = limitOf(args)
  const started = Date.now()
  let stdout: string
  try {
    stdout = await run('xcrun', [
      ...['devicectl', '--quiet', '--timeout', String(limit), '--json-output', '-'],
      ...args,
    ])
  } catch (error) {
    if (!(error instanceof ExecFailed)) throw error
    if (Date.now() - started >= limit * 1000) {
      const said = `devicectl ${kind.join(' ')} had not ended in ${limit} s, its time limit`
      throw new ExecFailed(error.line, error.status, said)
    }
    let outer: ErrorJson | undefined
    try {
      outer = (JSON.parse(error.stdout) as { error?: ErrorJson }).error
    } catch {
      throw error
    }
    if (outer === undefined) throw error
    const errors: ErrorJson[] = []
    for (let each: ErrorJson | undefined = outer; each !== undefined;) {
      errors.push(each)
      each = each.userInfo?.NSUnderlyingError?.error
    }
    throw new DevicectlFailed(errors)
  }
  return (JSON.parse(stdout) as { result: T }).result
}

/** A call of devicectl that failed, as DEVICE_NOT_READY with what it said; anything else as it is */
function failed(error: unknown, what: string, hint?: string): unknown {
  if (!(error instanceof DevicectlFailed) && !(error instanceof ExecFailed)) return error
  const said = error instanceof ExecFailed ? error.said : error.message
  return new TurtleError('DEVICE_NOT_READY', `${what}: ${said}`, {
    hint:
      hint ??
      'xcrun devicectl list devices says whether the iPhone is connected: it has to be on its ' +
        'cable and unlocked. devicectl comes with Xcode',
    data: { error: said, ...(error instanceof DevicectlFailed && { codes: error.codes }) },
  })
}

/** The App not on the iPhone, as DEVICE_NOT_READY that says so, as on a simulator */
export function notInstalled(udid: string, bundleId: string): TurtleError {
  return new TurtleError(
    'DEVICE_NOT_READY',
    `the App ${bundleId} is not installed on device ${udid}`,
    {
      hint:
        `Install a build of it signed for this iPhone: xcrun devicectl device install app ` +
        `--device ${udid} <the .app>. Or the project names another App: check its bundleId`,
      data: { device: udid, bundleId },
    },
  )
}

/** The App as devicectl lists it */
interface Listed {
  version: string
  bundleVersion: string
  /** Its bundle on the iPhone, a file: URL that ends with / */
  url: string
  /** Whether its data can be read and written from this Mac: a build signed for development's */
  containerAccessible: boolean
}

/** Where each App's bundle is on each iPhone, by udid and bundle id, as devicectl listed it last in
 *  this process: an install may move it */
const bundles = new Map<string, string>()

/** The App, asked for by its id alone: undefined where it is not on the iPhone */
export async function listed(
  run: Exec,
  udid: string,
  bundleId: string,
): Promise<Listed | undefined> {
  try {
    const { apps } = await devicectl<{ apps: Listed[] }>(run, [
      ...['device', 'info', 'apps', '--device', udid, '--bundle-id', bundleId],
    ])
    if (apps[0] === undefined) bundles.delete(`${udid} ${bundleId}`)
    else bundles.set(`${udid} ${bundleId}`, apps[0].url)
    return apps[0]
  } catch (error) {
    throw failed(error, `devicectl could not look for ${bundleId} on device ${udid}`)
  }
}

/** The App, whose data turtle is to reach: one not on the iPhone, and one whose data iOS keeps from
 *  this Mac, are DEVICE_NOT_READY */
async function withData(run: Exec, udid: string, bundleId: string): Promise<Listed> {
  const app = await listed(run, udid, bundleId)
  if (app === undefined) throw notInstalled(udid, bundleId)
  if (app.containerAccessible) return app
  throw new TurtleError(
    'DEVICE_NOT_READY',
    `the data of ${bundleId} on device ${udid} cannot be reached from this Mac`,
    {
      hint:
        'iOS lets a Mac at the data of a build signed for development alone: install one built ' +
        "with Xcode's Debug configuration and a development profile, not one of TestFlight, the " +
        'App Store or an enterprise profile',
      data: { device: udid, bundleId },
    },
  )
}

/** The App's process on the iPhone, its own and not an extension's, by the path of its executable;
 *  undefined for none, and where the App is not there */
async function pidOf(run: Exec, udid: string, bundleId: string): Promise<number | undefined> {
  const app = await listed(run, udid, bundleId)
  return app === undefined ? undefined : pidAt(run, udid, app.url)
}

/** The process of the App whose bundle is at `url`: another App's, of the same executable's name
 *  as its build for another server may have, is not */
async function pidAt(run: Exec, udid: string, url: string): Promise<number | undefined> {
  try {
    const { runningProcesses } = await devicectl<{
      runningProcesses: { executable?: string; processIdentifier: number }[]
    }>(run, ['device', 'info', 'processes', '--device', udid, '--search', url])
    return runningProcesses.find(
      ({ executable = '' }) =>
        executable.startsWith(url) && !executable.slice(url.length).includes('/'),
    )?.processIdentifier
  } catch (error) {
    throw failed(error, `devicectl could not list the processes of device ${udid}`)
  }
}

/** The name of the App's process: its bundle's, which Xcode gives the executable too unless a project
 *  says otherwise. devicectl names the executable of an App that runs alone */
export async function executableOf(run: Exec, udid: string, bundleId: string): Promise<string> {
  const app = await listed(run, udid, bundleId)
  if (app === undefined) throw notInstalled(udid, bundleId)
  return decodeURIComponent(basename(app.url, '.app'))
}

/** Whether the App's process runs */
export async function appRunning(run: Exec, udid: string, bundleId: string): Promise<boolean> {
  return (await pidOf(run, udid, bundleId)) !== undefined
}

/** The same, by one call where this process has listed the App, as a run's has: a step that the
 *  case's timeout cut short has 1.7 s for it and its log */
export async function appRuns(run: Exec, udid: string, bundleId: string): Promise<boolean> {
  const url = bundles.get(`${udid} ${bundleId}`)
  if (url === undefined) return appRunning(run, udid, bundleId)
  return (await pidAt(run, udid, url)) !== undefined
}

/** Puts an .app on the iPhone, over the one of its id there, whose data stays; `hint` is for one that
 *  does not go on */
export async function install(run: Exec, udid: string, app: string, hint: string): Promise<void> {
  try {
    await devicectl(run, ['device', 'install', 'app', '--device', udid, app])
  } catch (error) {
    const why = error instanceof DevicectlFailed && error.deepest ? ` (${error.deepest})` : ''
    throw failed(error, `devicectl could not install ${app} on device ${udid}${why}`, hint)
  }
}

/** Whether the iPhone is locked: an App starts behind the lock, but turtle cannot drive it there */
export async function locked(run: Exec, udid: string): Promise<boolean> {
  try {
    const { passcodeRequired } = await devicectl<{ passcodeRequired: boolean }>(run, [
      ...['device', 'info', 'lockState', '--device', udid],
    ])
    return passcodeRequired
  } catch (error) {
    throw failed(error, `devicectl could not read whether device ${udid} is locked`)
  }
}

/** A locked iPhone, as DEVICE_NOT_READY */
export const isLocked = (udid: string): TurtleError =>
  new TurtleError(
    'DEVICE_NOT_READY',
    `device ${udid} is locked: an App can start behind the lock, but turtle cannot drive it`,
    {
      hint:
        'Unlock it, and keep it so while it is driven: Settings > Display & Brightness > Auto-Lock > ' +
        'Never, while it is on its cable',
      data: { device: udid },
    },
  )

/** When the provisioning profile of an App on the iPhone runs out, which iOS starts it till:
 *  undefined where the iPhone has none of Xcode's for it: one of the App Store's, one made by hand,
 *  or one for any App. The iPhone is asked for this App's profile alone */
export async function expiryOf(
  run: Exec,
  udid: string,
  bundleId: string,
): Promise<Date | undefined> {
  type Profile = { name?: string; expirationDate?: string }
  let result: Record<string, unknown>
  try {
    result = await devicectl(run, [
      ...['device', 'profile', 'list', '--device', udid, '--type', 'provisioning'],
      ...['--search', bundleId],
    ])
  } catch (error) {
    throw failed(error, `devicectl could not list the profiles of device ${udid}`)
  }
  const times = Object.values(result)
    .flatMap((each) => (Array.isArray(each) ? (each as Profile[]) : []))
    // Xcode's own for it, iOS Team Provisioning Profile: <bundle id>. Its appIdentifier is the name
    // of the App ID, XC and the id with spaces, which a person may have changed
    .filter(({ name = '' }) => name.endsWith(`: ${bundleId}`))
    .map(({ expirationDate = '' }) => Date.parse(expirationDate))
    .filter((time) => !Number.isNaN(time))
  // One that a build since replaced stays till it runs out, and which the App has is not known:
  // the earliest that holds, as too early does no harm and too late does
  const holding = times.filter((time) => time > Date.now())
  if (holding.length > 0) return new Date(Math.min(...holding))
  return times.length === 0 ? undefined : new Date(Math.max(...times))
}

/** Why iOS would not start an App whose developer the iPhone does not trust, or whose profile ran
 *  out: it says the same of both, which expiryOf() tells apart */
const UNTRUSTED = /not been explicitly trusted by the user/

/** What else of the iPhone doctor reads: its system's version, whether Developer Mode is on, which
 *  starts no App of a person's own without it, and whether it is on its cable */
export async function stateOf(
  run: Exec,
  udid: string,
): Promise<{ osVersion: string; developerMode: boolean; wired: boolean }> {
  try {
    const { connectionProperties, deviceProperties } = await devicectl<{
      connectionProperties: { transportType?: string }
      deviceProperties: { osVersionNumber: string; developerModeStatus?: string }
    }>(run, ['device', 'info', 'details', '--device', udid])
    return {
      osVersion: deviceProperties.osVersionNumber,
      developerMode: deviceProperties.developerModeStatus === 'enabled',
      wired: connectionProperties.transportType === 'wired',
    }
  } catch (error) {
    throw failed(error, `devicectl could not read device ${udid}`)
  }
}

/** What keeps an App from starting */
export interface StartProblem {
  why: 'untrusted' | 'expired' | 'other'
  said: string
  /** What a person does about it on the iPhone */
  hint?: string
}

/** Which of the two it is */
async function unsigned(run: Exec, udid: string, bundleId: string): Promise<StartProblem> {
  const until = await expiryOf(run, udid, bundleId).catch(() => undefined)
  if (until !== undefined && until.getTime() <= Date.now()) {
    return { why: 'expired', said: `its profile ran out on ${dayOf(until)}` }
  }
  return {
    why: 'untrusted',
    said: 'the iPhone does not trust its developer yet',
    hint:
      'On the iPhone: Settings > General > VPN & Device Management, the Apple account under ' +
      'Developer App, Trust. It asks again once no App of that account is left on it',
  }
}

/** The day of a time, where this Mac is */
export function dayOf(time: Date): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${time.getFullYear()}-${two(time.getMonth() + 1)}-${two(time.getDate())}`
}

/** Whether an App starts on the iPhone, which mobilecli's agent is asked by itself, as mobilecli
 *  says only that it did not answer: undefined where it does, or what is in the way. `bundleId` is
 *  stopped again */
export async function startProblem(
  run: Exec,
  udid: string,
  bundleId: string,
): Promise<StartProblem | undefined> {
  try {
    await devicectl(run, [
      ...['device', 'process', 'launch', '--device', udid, '--terminate-existing'],
      ...['--', bundleId],
    ])
  } catch (error) {
    if (!(error instanceof DevicectlFailed)) throw error
    return UNTRUSTED.test(error.all)
      ? unsigned(run, udid, bundleId)
      : { why: 'other', said: error.message }
  }
  await terminate(run, udid, bundleId)
  return undefined
}

/** mobilecli, whose agent is to be on the iPhone */
export interface Mobilecli {
  binary: string
  version: string
}

/** mobilecli's agent on the iPhone, its profile run out, as DEVICE_NOT_READY */
const agentExpired = (udid: string, until: Date): TurtleError =>
  new TurtleError(
    'DEVICE_NOT_READY',
    `mobilecli's agent on device ${udid} was signed till ${dayOf(until)}: iOS starts it no more`,
    {
      hint: `npx turtle device prepare --project <its project> --device ${udid} puts a new one there`,
      data: { device: udid, until: until.toISOString() },
    },
  )

/** What keeps turtle from driving the App on the iPhone, read before anything starts there, as
 *  DEVICE_NOT_READY: an iPhone out of reach or locked; mobilecli's agent not there, another
 *  version's, or its profile run out; the App not there. Undefined for nothing. A developer the
 *  iPhone does not trust shows as the agent starts alone: agentTrouble() */
export async function phoneProblem(
  run: Exec,
  udid: string,
  { binary, version }: Mobilecli,
  bundleId?: string,
): Promise<TurtleError | undefined> {
  try {
    if (await locked(run, udid)) return isLocked(udid)
    const status = await agentOn(run, binary, udid)
    const missing = phoneAgent(udid, status, version)
    if (missing !== undefined) return missing
    // A profile that cannot be read stops nothing: agentTrouble() says what iOS does of it
    const until =
      status.bundleId === undefined
        ? undefined
        : await expiryOf(run, udid, status.bundleId).catch(() => undefined)
    if (until !== undefined && until.getTime() <= Date.now()) return agentExpired(udid, until)
    if (bundleId !== undefined && (await listed(run, udid, bundleId)) === undefined) {
      return notInstalled(udid, bundleId)
    }
    return undefined
  } catch (error) {
    if (error instanceof TurtleError) return error
    throw error
  }
}

/** Why mobilecli's agent did not come up or gave no answer, where mobilecli says only that: what
 *  phoneProblem() finds, else what iOS says as the agent is started by itself, which is done only
 *  where it does not run, as another may be using it. Undefined where it runs, or starts */
export async function agentTrouble(
  run: Exec,
  udid: string,
  mobilecli: Mobilecli,
): Promise<TurtleError | undefined> {
  const problem = await phoneProblem(run, udid, mobilecli)
  if (problem !== undefined) return problem
  const { bundleId } = await agentOn(run, mobilecli.binary, udid)
  if (bundleId === undefined || (await appRunning(run, udid, bundleId))) return undefined
  const found = await startProblem(run, udid, bundleId)
  if (found === undefined) return undefined
  return new TurtleError(
    'DEVICE_NOT_READY',
    `mobilecli's agent does not start on device ${udid}: ${found.said}`,
    {
      hint: found.hint ?? 'npx turtle doctor checks the iPhone and the agent on it',
      data: { device: udid, bundleId },
    },
  )
}

/** Ends mobilecli's agent on the iPhone, the process of the runner's bundle, which mobilecli starts
 *  anew at its next call: one that runs and never got ready (ios-real-device) */
export async function restartAgent(run: Exec, udid: string, mobilecli: Mobilecli): Promise<void> {
  const { bundleId } = await agentOn(run, mobilecli.binary, udid)
  if (bundleId === undefined) throw new Error(`mobilecli did not say which is its agent on ${udid}`)
  await terminate(run, udid, bundleId)
}

/** The processes terminate() ended, which did not die by themselves */
export const ended = new Set<number>()

/** Stops the App where it runs, and waits for its process to end: with SIGKILL, which an App that
 *  holds on at SIGTERM cannot */
export async function terminate(run: Exec, udid: string, bundleId: string): Promise<void> {
  const pid = await pidOf(run, udid, bundleId)
  if (pid === undefined) return
  ended.add(pid)
  try {
    await devicectl(run, [
      ...['device', 'process', 'terminate', '--device', udid, '--pid', String(pid)],
      ...['--kill', '--wait-timeout', '10'],
    ])
  } catch (error) {
    // Gone between the two
    if (error instanceof DevicectlFailed && error.has('NSPOSIXErrorDomain', 3)) return
    throw failed(error, `devicectl could not stop ${bundleId} on device ${udid}`)
  }
}

/** Launches the App with its arguments and environment: one already running comes to the front as
 *  it is, which a resume is */
export async function launch(
  run: Exec,
  udid: string,
  bundleId: string,
  { arguments: args = [], environment = {} }: LaunchWith = {},
): Promise<void> {
  const variables =
    Object.keys(environment).length > 0
      ? ['--environment-variables', JSON.stringify(environment)]
      : []
  try {
    await devicectl(run, [
      ...['device', 'process', 'launch', '--device', udid, ...variables],
      ...['--', bundleId, ...args],
    ])
  } catch (error) {
    // LaunchServices' kLSApplicationNotFoundErr
    if (error instanceof DevicectlFailed && error.has('NSOSStatusErrorDomain', -10814)) {
      throw notInstalled(udid, bundleId)
    }
    if (error instanceof DevicectlFailed && (await locked(run, udid).catch(() => false))) {
      throw isLocked(udid)
    }
    const what = `devicectl could not launch ${bundleId} on device ${udid}`
    if (error instanceof DevicectlFailed && UNTRUSTED.test(error.all)) {
      const { why, said, hint } = await unsigned(run, udid, bundleId)
      throw failed(
        error,
        `${what}, as ${said}`,
        why === 'expired' ? 'Build it again, which signs it anew, and install it' : hint,
      )
    }
    throw failed(error, what)
  }
}

/** The version of the App installed. devicectl does not say when it was: '' */
export async function appVersion(
  run: Exec,
  udid: string,
  bundleId: string,
): Promise<{ versionName: string; versionCode: string; installedAt: string }> {
  const app = await listed(run, udid, bundleId)
  if (app === undefined) throw notInstalled(udid, bundleId)
  return { versionName: app.version, versionCode: app.bundleVersion, installedAt: '' }
}

/** How long iOS may hold what an App wrote to its UserDefaults before it is in the App's files:
 *  its cfprefsd writes every 10 s, as measured, and no command has it write at once, as one does on
 *  a simulator */
const SETTLE = 11_000

/** The App's data on the iPhone, as devicectl names it */
const container = (bundleId: string) => [
  ...['--domain-type', 'appDataContainer', '--domain-identifier', bundleId],
]

/** Where the App's data is on its way now, its sign-in with it: gone whatever ends this process */
const underWay = new Set<string>()

const clear = (paths: Iterable<string>) => {
  for (const path of paths) {
    rmSync(path, { recursive: true, force: true })
    underWay.delete(path)
  }
}

let watching = false

/** A finally does not run where a signal ends the process, as Ctrl-C does */
function watchExit(): void {
  if (watching) return
  watching = true
  process.on('exit', () => clear(underWay))
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.once(signal, () => {
      clear(underWay)
      // As the signal would have, with no listener of turtle's: one of the runner's goes on
      if (process.listenerCount(signal) === 0) process.kill(process.pid, signal)
    })
  }
}

/** Where the App's data is on its way, in a directory of each process's: one of turtle's own in this
 *  Mac's temp directory, which it reads alone, as the temp directory may have hundreds of thousands
 *  of entries, a minute's reading. One of another user's there, as /tmp is shared on Linux, or a
 *  link, would let someone else at the data */
function passingRoot(): string {
  const root = join(tmpdir(), 'turtle-snapshot')
  try {
    mkdirSync(root, { mode: 0o700 })
  } catch {
    // There already: whose, it says next
  }
  const there = lstatSync(root)
  if (there.isDirectory() && there.uid === process.getuid?.()) return root
  throw new TurtleError('DEVICE_NOT_READY', `${root} is not a directory of this user's`, {
    hint: "turtle puts the App's data there on its way: remove it, or set TMPDIR to a directory of your own",
  })
}

/** The directories there of processes gone, which had no time to clear them, or whose devicectl went
 *  on writing after them */
const abandoned = (root: string) =>
  readdirSync(root)
    .filter((name) => !alive(Number.parseInt(name, 10), process.kill))
    .map((name) => join(root, name))

/** `work` with a directory for the App's data on its way, gone after it, and `part`, the file
 *  `work` writes it to, where that is still there */
async function passing<T>(work: (dir: string) => Promise<T>, part?: string): Promise<T> {
  const root = passingRoot()
  clear(abandoned(root))
  watchExit()
  const dir = mkdtempSync(join(root, `${process.pid}-`))
  const mine = part === undefined ? [dir] : [dir, part]
  for (const path of mine) underWay.add(path)
  try {
    return await work(dir)
  } finally {
    clear(mine)
  }
}

/** Saves the App's data, as it is now, the App left running: its data container, in the files and
 *  the form of a simulator's snapshot, which one is put back from as well. Its keychain items are
 *  not in it: no command reads a real iPhone's keychain. It first waits `settle` ms, for what the
 *  App wrote to its UserDefaults just before, a sign-in's token say */
export async function saveSnapshot(
  run: Exec,
  udid: string,
  bundleId: string,
  files: IosSnapshotFiles,
  { force = false, settle = SETTLE }: { force?: boolean; settle?: number } = {},
): Promise<IosSnapshotMeta> {
  refuseOver(files, force)
  const app = await withData(run, udid, bundleId)
  await sleep(settle)
  mkdirSync(dirname(files.tar), { recursive: true })
  // Beside it till whole: a copy or a tar that fails leaves the snapshot of that name as it was
  const part = `${files.tar}.part`
  await passing(async (dir) => {
    try {
      await devicectl(run, [
        ...['device', 'copy', 'from', '--device', udid, ...container(bundleId)],
        ...['--source', '.', '--destination', dir],
      ])
    } catch (error) {
      throw failed(error, `devicectl could not copy the data of ${bundleId} off device ${udid}`)
    }
    await run('tar', ['-c', '-f', part, '-C', dir, '.'])
    renameSync(part, files.tar)
  }, part)
  const meta: IosSnapshotMeta = {
    platform: 'ios',
    versionName: app.version,
    versionCode: app.bundleVersion,
    savedAt: new Date().toISOString(),
    device: udid,
    keychain: { groups: [], items: 0 },
  }
  writeFileSync(files.keychain, '')
  writeFileSync(files.json, `${JSON.stringify(meta, null, 2)}\n`)
  return meta
}

/** A build of the App on this Mac, its .app and its version */
export interface Build {
  path: string
  versionName: string
  versionCode: string
}

/** The build the project's appPath names, which restoreSnapshot() installs, read before anything on
 *  the iPhone changes: none named is USAGE, and one that is not the project's App for an iPhone
 *  CONFIG_INVALID. Whether the iPhone takes its signature, the install says */
export async function buildAt(
  run: Exec,
  appPath: string | undefined,
  bundleId: string,
): Promise<Build> {
  const hint =
    "appPath of the project in turtle.config.ts is the path of the App's .app, the build for an " +
    "iPhone, signed for this one: …/Build/Products/Debug-iphoneos/<App>.app in Xcode's derived data"
  if (appPath === undefined) {
    throw new TurtleError(
      'USAGE',
      "putting a snapshot back on a real iPhone takes the App's build, and the project names none: " +
        'until one is installed over the App, iOS gives it the UserDefaults it had',
      { hint },
    )
  }
  const invalid = (message: string) =>
    new TurtleError('CONFIG_INVALID', message, { hint, data: { appPath, bundleId } })
  const plist = join(appPath, 'Info.plist')
  if (!existsSync(plist)) throw invalid(`appPath has no App: ${appPath}`)
  const platform = await plistValue(run, plist, 'CFBundleSupportedPlatforms.0')
  if (platform !== 'iPhoneOS') {
    throw invalid(`appPath's App is built for ${platform}, not for an iPhone: ${appPath}`)
  }
  const id = await plistValue(run, plist, 'CFBundleIdentifier')
  if (id !== bundleId) {
    throw invalid(`appPath's App is ${id}, and the project's bundleId ${bundleId}: ${appPath}`)
  }
  return {
    path: appPath,
    versionName: await plistValue(run, plist, 'CFBundleShortVersionString'),
    versionCode: await plistValue(run, plist, 'CFBundleVersion'),
  }
}

/** Puts the snapshot in place of the App's data, the App stopped first by the caller: its data
 *  container whole, what is not in the snapshot taken out. Resolves with what the case should know:
 *  another version of the App, a simulator's keychain items, which stay out.
 *
 *  It installs `build` over the App first, which keeps its permissions, where an uninstall would
 *  not. iOS's cfprefsd has the App's UserDefaults in memory, gives the App those whatever its files
 *  say, and writes them back over what was put there; an install has it forget them. On a simulator
 *  turtle stops cfprefsd: on a phone it serves every other App too. Launched with
 *  __CFPREFERENCES_AVOID_DAEMON=1 the App does read its files, but has no accessibility tree, so
 *  that turtle sees nothing of it: tried on iOS 27, not worth another try */
export async function restoreSnapshot(
  run: Exec,
  udid: string,
  bundleId: string,
  files: IosSnapshotFiles,
  build: Build,
): Promise<string[]> {
  const name = basename(files.tar, '.tar')
  const saved = JSON.parse(readFileSync(files.json, 'utf8')) as IosSnapshotMeta
  const app = await withData(run, udid, bundleId)
  await install(
    run,
    udid,
    build.path,
    "appPath's build has to be signed for this iPhone, by the team of the App it is installed " +
      'over, and the iPhone on its cable and unlocked',
  )
  // Where the install put it
  await listed(run, udid, bundleId)
  await passing(async (dir) => {
    await run('tar', ['-x', '-f', files.tar, '-C', dir])
    // A simulator's own record of the container, which its snapshots have: not the App's
    rmSync(join(dir, CONTAINER_METADATA), { force: true })
    try {
      await devicectl(run, [
        ...['device', 'copy', 'to', '--device', udid, ...container(bundleId)],
        ...['--source', dir, '--destination', '.', '--remove-existing-content', 'true'],
      ])
    } catch (error) {
      throw failed(
        error,
        `devicectl could not put the data of ${bundleId} on device ${udid}, where it may be half ` +
          'replaced now',
        'Before anything else, launch the App with the snapshot again, the iPhone on its cable and ' +
          'unlocked: that puts the whole of it back',
      )
    }
  })
  const warnings: string[] = []
  const { versionName, versionCode } = build
  if (app.version !== versionName || app.bundleVersion !== versionCode) {
    warnings.push(
      `the iPhone had ${bundleId} ${app.version} (${app.bundleVersion}), and appPath's ` +
        `${versionName} (${versionCode}) is installed over it`,
    )
  }
  if (saved.versionName !== versionName || saved.versionCode !== versionCode) {
    warnings.push(
      `snapshot ${name} was saved from ${bundleId} ${saved.versionName} (${saved.versionCode}), ` +
        `and the iPhone has ${versionName} (${versionCode})`,
    )
  }
  if (saved.keychain.items > 0) {
    warnings.push(
      `snapshot ${name} was saved on simulator ${saved.device}, and its keychain items, ` +
        `${saved.keychain.items}, open on that simulator alone: ${bundleId} starts on ${udid} ` +
        'with the keychain items it had, the rest of its data put back',
    )
  }
  return warnings
}

/** The udids of the iPhones connected to this Mac by a cable */
export async function connectedPhones(run: Exec): Promise<string[]> {
  try {
    const { devices } = await devicectl<{
      devices: {
        connectionProperties?: { transportType?: string }
        hardwareProperties?: { deviceType?: string; reality?: string; udid?: string }
      }[]
    }>(run, ['list', 'devices'])
    return devices.flatMap(({ connectionProperties, hardwareProperties }) => {
      const { deviceType, reality, udid } = hardwareProperties ?? {}
      const wired = connectionProperties?.transportType === 'wired'
      return wired && deviceType === 'iPhone' && reality === 'physical' && udid ? [udid] : []
    })
  } catch (error) {
    throw failed(error, 'devicectl could not list the devices')
  }
}

/** This Mac's address on the network it has with the iPhone over the cable, the CoreDevice tunnel:
 *  the iPhone's App reaches this Mac there. Asked for at each launch, as a cable put back may bring
 *  another */
export async function macAddress(run: Exec, udid: string): Promise<string> {
  let phone: string | undefined
  try {
    const { connectionProperties } = await devicectl<{
      connectionProperties?: { tunnelIPAddress?: string }
    }>(run, ['device', 'info', 'details', '--device', udid])
    phone = connectionProperties?.tunnelIPAddress
  } catch (error) {
    throw failed(error, `devicectl could not reach device ${udid}`)
  }
  const near = new BlockList()
  if (phone !== undefined) near.addSubnet(phone, 64, 'ipv6')
  const mine = Object.values(networkInterfaces())
    .flatMap((each) => each ?? [])
    .find(({ family, address }) => family === 'IPv6' && near.check(address, 'ipv6'))
  if (mine !== undefined) return mine.address
  throw new TurtleError(
    'DEVICE_NOT_READY',
    `this Mac has no network with device ${udid} over a cable`,
    {
      hint:
        "The App's requests go to tunnel over the cable: connect the iPhone with one, unlock it, " +
        'and check that xcrun devicectl list devices has it as connected',
      data: { device: udid, address: phone ?? null },
    },
  )
}
