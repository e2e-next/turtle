// What turtle does to the App on an iOS simulator besides mobilecli's calls (ios-app-snapshot): it
// launches it with simctl, which takes launch arguments, and waits for it in front; it reads its
// version; it grants it permissions with simctl privacy; and it saves and puts back its data. A
// simulator keeps an App's data on this Mac: its data container, and its rows of the simulator's
// keychain, which outlive the App and its container. Seen on an iPhone 16 simulator, iOS 18.3.
import { type ChildProcess, spawn } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import { TurtleError } from '../errors.ts'

/** A command that ended other than 0: its exit code, what it said, on stderr else stdout, and its
 *  stdout, which devicectl writes its JSON on (ios-real-device) */
export class ExecFailed extends Error {
  readonly line: string
  readonly status: number | null
  readonly said: string
  readonly stdout: string
  constructor(line: string, status: number | null, said: string, stdout = '') {
    super(`${line}: ${said || `exit ${status}`}`)
    this.line = line
    this.status = status
    this.said = said
    this.stdout = stdout
  }
}

/** Runs a command to its end, with `input` on its stdin: what it wrote to stdout. One that ends
 *  other than 0 rejects with ExecFailed. Tests fake it */
export type Exec = (
  file: string,
  args: readonly string[],
  input?: string,
  /** Variables the command gets besides this process's own */
  env?: Record<string, string>,
  /** Ends the command, where its answer is not waited for any more */
  signal?: AbortSignal,
) => Promise<string>

/** What exec() started that has not ended: ended with this process, as a Playwright worker that ends
 *  would leave a call of devicectl it gave up on running till its own time limit */
const running = new Set<ChildProcess>()

export const exec: Exec = (file, args, input, env, signal) =>
  new Promise((done, fail) => {
    // stdin for the input alone: written to a command that ends without reading it, as tar and
    // plutil do, it fails with EPIPE now and then
    const child = spawn(file, args, {
      stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      ...(env !== undefined && { env: { ...process.env, ...env } }),
      ...(signal !== undefined && { signal }),
    })
    if (running.size === 0) process.once('exit', endRunning)
    running.add(child)
    const out: Buffer[] = []
    const err: Buffer[] = []
    child.stdout!.on('data', (chunk: Buffer) => out.push(chunk))
    child.stderr!.on('data', (chunk: Buffer) => err.push(chunk))
    child.on('error', fail)
    child.on('close', (status) => {
      running.delete(child)
      if (running.size === 0) process.off('exit', endRunning)
      const stdout = Buffer.concat(out).toString('utf8')
      if (status === 0) return done(stdout)
      const said = Buffer.concat(err).toString('utf8').trim() || stdout.trim()
      fail(new ExecFailed([file, ...args].join(' '), status, said, stdout))
    })
    if (input === undefined) return
    // A command that ends before it reads all of it says why by its exit code
    child.stdin!.on('error', () => {})
    child.stdin!.end(input)
  })

function endRunning(): void {
  for (const child of running) child.kill()
}

const simctl = (run: Exec, ...args: string[]) => run('xcrun', ['simctl', ...args])

/** The App not on the simulator, as DEVICE_NOT_READY that says so, as turtle says it of mobilecli's
 *  "<bundle> not installed" */
export function notInstalled(udid: string, bundleId: string): TurtleError {
  return new TurtleError(
    'DEVICE_NOT_READY',
    `the App ${bundleId} is not installed on device ${udid}`,
    {
      hint:
        `Install the App's build on it: xcrun simctl install ${udid} <the .app>. Or the ` +
        'project names another App: check its bundleId',
      data: { device: udid, bundleId },
    },
  )
}

/** A simctl call that failed, as DEVICE_NOT_READY with what simctl said; anything else as it is */
function simctlFailed(error: unknown, what: string): unknown {
  if (!(error instanceof ExecFailed)) return error
  return new TurtleError('DEVICE_NOT_READY', `${what}: ${error.said}`, {
    hint: 'xcrun simctl list devices says which simulators are booted',
    data: { command: error.line, status: error.status },
  })
}

/** Where the App is on this Mac: its bundle, `app`, or its data container, `data`. An App not
 *  installed is DEVICE_NOT_READY: simctl says "No such file or directory" of it */
export async function containerOf(
  run: Exec,
  udid: string,
  bundleId: string,
  kind: 'app' | 'data',
): Promise<string> {
  try {
    return (await simctl(run, 'get_app_container', udid, bundleId, kind)).trim()
  } catch (error) {
    if (error instanceof ExecFailed && NOT_INSTALLED.test(error.said)) {
      throw notInstalled(udid, bundleId)
    }
    throw simctlFailed(error, `simctl cannot find ${bundleId} on simulator ${udid}`)
  }
}

/** What simctl says of an App that is not installed */
const NOT_INSTALLED = /No such file or directory/

/** Whether the App is installed on the simulator: false where simctl says it is not, and a call
 *  that fails otherwise as it is (ios-doctor-run-checks) */
export async function installed(run: Exec, udid: string, bundleId: string): Promise<boolean> {
  try {
    await simctl(run, 'get_app_container', udid, bundleId, 'app')
    return true
  } catch (error) {
    if (error instanceof ExecFailed && NOT_INSTALLED.test(error.said)) return false
    throw error
  }
}

/** What the App starts with on a simulator besides itself (ios-logs-locale-settings): launch
 *  arguments, which iOS puts in the App's UserDefaults, -AppleLanguages say, and variables of its
 *  environment, TZ say */
export interface LaunchWith {
  arguments?: readonly string[]
  environment?: Readonly<Record<string, string>>
}

/** Launches the App: one already running comes to the front as it is, which a resume is. simctl
 *  exits 4 for an App not installed (FBSOpenApplicationServiceErrorDomain, code 4). simctl hands
 *  the App its own variables named SIMCTL_CHILD_<name>, as <name> */
export async function launch(
  run: Exec,
  udid: string,
  bundleId: string,
  { arguments: args = [], environment = {} }: LaunchWith = {},
): Promise<void> {
  const env = Object.fromEntries(
    Object.entries(environment).map(([name, value]) => [`SIMCTL_CHILD_${name}`, value]),
  )
  try {
    await run(
      'xcrun',
      ['simctl', 'launch', udid, bundleId, ...args],
      undefined,
      Object.keys(env).length > 0 ? env : undefined,
    )
  } catch (error) {
    if (error instanceof ExecFailed && error.status === 4) throw notInstalled(udid, bundleId)
    throw simctlFailed(error, `simctl could not launch ${bundleId} on simulator ${udid}`)
  }
}

/** How long an App launched has to come to the front, as on Android */
const LAUNCH_TIMEOUT = 30_000
/** Between two reads of what is in front */
const LAUNCH_POLL = 250

/** What mobilecli says is in front: the App's bundle id, and what of it, a view controller's class
 *  where it says one */
export interface Front {
  bundleId: string
  activity?: string
}

const SPRINGBOARD = 'com.apple.springboard'
/** SpringBoard's alert in front: a permission's the App asked for, say, over the App */
const SYSTEM_ALERT = '_SBAlertController'

/** Whether launchd on the simulator runs the App's process: a line of `launchctl list` is its pid,
 *  `-` for none, its status, and its label, UIKitApplication:<bundle>[…] for an App */
export async function appRunning(run: Exec, udid: string, bundleId: string): Promise<boolean> {
  const listed = await simctl(run, 'spawn', udid, 'launchctl', 'list')
  return listed.split('\n').some((line) => {
    const [pid, , label = ''] = line.split('\t')
    return /^\d+$/.test(pid ?? '') && label.startsWith(`UIKitApplication:${bundleId}[`)
  })
}

/** What is in front, when it is not the App, and whether the App's process runs, which a crash or
 *  a stop ends, as Android's away() says it (ios-logs-locale-settings). Null with the App in
 *  front, SpringBoard's alert over it with the App running, the App's own as on Android, and with
 *  nothing named in front, when nothing can be told */
export async function away(
  front: () => Promise<Front>,
  bundleId: string,
  running: () => Promise<boolean>,
): Promise<{ front: string; running: boolean } | null> {
  const { bundleId: inFront, activity } = await front()
  if (inFront === '' || inFront === bundleId) return null
  const up = await running()
  if (up && inFront === SPRINGBOARD && activity === SYSTEM_ALERT) return null
  return { front: inFront, running: up }
}

/** Waits for the App launched to come to the front, as `front` reads it. A read that fails is not
 *  yet, where Mobilewright's own wait went on as if the App were. SpringBoard's alert in front,
 *  with the App `running`, is the App in front: a permission's alert the App asked for stays up
 *  over it, across its stop and its launch again, and the interrupts close it, as they close the
 *  prompt in the App's task on Android. Not in front in time is DEVICE_NOT_READY, which names what
 *  the last read found there */
export async function waitInFront(
  front: () => Promise<Front>,
  bundleId: string,
  {
    running,
    timeout = LAUNCH_TIMEOUT,
    interval = LAUNCH_POLL,
  }: { running: () => Promise<boolean>; timeout?: number; interval?: number },
): Promise<void> {
  const deadline = performance.now() + timeout
  let seen: string | undefined
  // Why the last read failed: what mobilecli said, which turtle keeps where no read came back
  let failed: unknown
  for (;;) {
    const now = await front().then(
      (read) => {
        failed = undefined
        return read
      },
      (error: unknown) => {
        failed = error
        return undefined
      },
    )
    if (now?.bundleId === bundleId) return
    const alert = now?.bundleId === SPRINGBOARD && now.activity === SYSTEM_ALERT
    if (alert && (await running().catch(() => false))) return
    if (now?.bundleId) {
      seen = now.activity ? `${now.bundleId} (${now.activity})` : now.bundleId
    }
    if (performance.now() >= deadline) break
    await sleep(interval)
  }
  // A device not ready, mobilecli's agent that did not get ready say, is what is wrong: no App was
  // seen in front or not
  if (seen === undefined && failed instanceof TurtleError && failed.code === 'DEVICE_NOT_READY') {
    throw failed
  }
  const why = failed instanceof Error ? `: ${failed.message}` : ''
  const said =
    seen === undefined
      ? `, and turtle could not tell what was in front${why}`
      : `: ${seen} was in front`
  throw new TurtleError(
    'DEVICE_NOT_READY',
    `${bundleId} did not come to the foreground in ${timeout / 1000} s${said}`,
    {
      hint:
        'What is in front tells why: com.apple.springboard, the home screen, when the App died ' +
        "as it started, which a crash report in Xcode's Devices window, or ~/Library/Logs/" +
        'DiagnosticReports, shows; a browser or another App the App opened itself',
      data: {
        bundleId,
        foreground: seen ?? null,
        ...(seen === undefined && failed instanceof Error && { error: failed.message }),
      },
    },
  )
}

/** A key of a plist, as text: '' where it has none */
export async function plistValue(run: Exec, plist: string, key: string): Promise<string> {
  return (await run('plutil', ['-extract', key, 'raw', '-o', '-', plist]).catch(() => '')).trim()
}

/** The version of the App installed, as its Info.plist says it: CFBundleShortVersionString and
 *  CFBundleVersion, which on iOS is a string, 1.2.3 as well as 45. When it was installed: when its
 *  bundle's container was made, a new one at each install */
export async function appVersion(
  run: Exec,
  udid: string,
  bundleId: string,
): Promise<{ versionName: string; versionCode: string; installedAt: string }> {
  return versionAt(run, await containerOf(run, udid, bundleId, 'app'))
}

async function versionAt(run: Exec, app: string) {
  const plist = join(app, 'Info.plist')
  return {
    versionName: await plistValue(run, plist, 'CFBundleShortVersionString'),
    versionCode: await plistValue(run, plist, 'CFBundleVersion'),
    installedAt: localTime(statSync(dirname(app)).birthtime),
  }
}

/** A time as this Mac's clock shows it, which is the simulator's: 2026-12-08 14:05:31 */
export function localTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  )
}

/** The text of a section as `otool -X -s` writes it: each line an address, then 32-bit words, each
 *  written as a number, so the bytes of each in reverse on a little-endian Mac, the last one short */
export function sectionText(otool: string): string {
  const words = otool
    .split('\n')
    .flatMap((line) => (line.split('\t')[1] ?? '').trim().split(/\s+/))
    .filter((word) => /^[0-9a-f]+$/i.test(word))
  return Buffer.concat(words.map((word) => Buffer.from(word, 'hex').reverse())).toString('utf8')
}

/** The keychain access groups an entitlements plist gives the App: the ones it names, its App
 *  identifier, which is its default, and its App groups, which are keychain groups as well */
export function groupsOf(entitlements: string): string[] {
  const strings = (xml: string) => [...xml.matchAll(/<string>([^<]*)<\/string>/g)].map((m) => m[1]!)
  const arrays = [
    ...entitlements.matchAll(
      /<key>(?:keychain-access-groups|com\.apple\.security\.application-groups)<\/key>\s*<array>([\s\S]*?)<\/array>/g,
    ),
  ].flatMap((m) => strings(m[1]!))
  const id = /<key>application-identifier<\/key>\s*<string>([^<]*)<\/string>/.exec(entitlements)
  return [...new Set([...arrays, ...(id ? [id[1]!] : [])])]
}

/** The App's keychain access groups. A simulator build keeps its entitlements in the __TEXT,
 *  __entitlements section of its executable, as Xcode writes them: without them the App cannot use
 *  the keychain at all (errSecMissingEntitlement), and in its signature they keep it from launching.
 *  None where it has no such section */
async function keychainGroups(run: Exec, app: string): Promise<string[]> {
  const executable = await plistValue(run, join(app, 'Info.plist'), 'CFBundleExecutable')
  if (executable === '') return []
  const arch = process.arch === 'arm64' ? 'arm64' : 'x86_64'
  const section = ['-s', '__TEXT', '__entitlements']
  const said = await run('xcrun', ['otool', '-X', '-arch', arch, ...section, join(app, executable)])
    .then(String)
    .catch(() => '')
  return groupsOf(sectionText(said))
}

/** The simulator's keychain, beside its Containers: the data container is
 *  <device>/data/Containers/Data/Application/<uuid> */
const keychainOf = (data: string) =>
  resolve(data, '..', '..', '..', '..', 'Library', 'Keychains', 'keychain-2-debug.db')

/** The tables of the keychain whose rows are items, each with its access group in agrp */
const TABLES = ['genp', 'inet', 'cert', 'keys']

const sqlList = (groups: readonly string[]) =>
  groups.map((group) => `'${group.replaceAll("'", "''")}'`).join(', ')

/** securityd has the keychain open: wait for its lock rather than fail on it */
const WAIT = '.timeout 5000'

/** The App's rows of the keychain, as INSERTs that name their columns, all but rowid, which the
 *  keychain gives a row as it is written; and how many */
async function exportKeychain(run: Exec, db: string, groups: readonly string[]) {
  const columns = TABLES.map(
    (table) =>
      `SELECT '${table}', group_concat('"' || name || '"', ',') FROM pragma_table_info('${table}') WHERE name != 'rowid'`,
  ).join(' UNION ALL ')
  const listed = (await run('sqlite3', ['-separator', '|', db, columns]))
    .trim()
    .split('\n')
    // A table the keychain does not have has no columns
    .filter((line) => !line.endsWith('|'))
  const script = [
    WAIT,
    '.headers on',
    ...listed.flatMap((line) => {
      const [table, names] = line.split('|')
      return [
        `.mode insert ${table}`,
        `SELECT ${names} FROM ${table} WHERE agrp IN (${sqlList(groups)});`,
      ]
    }),
  ].join('\n')
  const sql = await run('sqlite3', [db], script)
  return { sql, items: sql.match(/^INSERT INTO /gm)?.length ?? 0 }
}

/** Takes the App's rows out of the keychain, and puts `sql`'s in, at once: a failure leaves the
 *  keychain as it was */
async function restoreKeychain(run: Exec, db: string, groups: readonly string[], sql = '') {
  const script = [
    WAIT,
    'BEGIN;',
    ...TABLES.map((table) => `DELETE FROM ${table} WHERE agrp IN (${sqlList(groups)});`),
    sql,
    'COMMIT;',
  ].join('\n')
  await run('sqlite3', ['-bail', db], script)
}

/** The simulator's cfprefsd keeps what an App writes to its UserDefaults, and writes it to the
 *  plist in its container some seconds later, 6 to 7 s as seen: stopped, it writes it at once, and
 *  forgets what it read. launchd starts it again as the next App asks. One not running has nothing
 *  to write */
async function flushPreferences(run: Exec, udid: string): Promise<void> {
  const daemon = 'user/foreground/com.apple.cfprefsd.xpc.daemon'
  await simctl(run, 'spawn', udid, 'launchctl', 'kill', 'SIGTERM', daemon).catch(() => {})
}

/** An iOS snapshot's files: its own directory, apart from Android's, so that a case run on both
 *  puts back each platform's of the one name. The App's data container, as a tar; what it was
 *  saved from; and the App's rows of the keychain */
export interface IosSnapshotFiles {
  tar: string
  json: string
  keychain: string
}

export function iosSnapshotFiles(dir: string, name: string): IosSnapshotFiles {
  const at = join(dir, 'ios')
  return {
    tar: join(at, `${name}.tar`),
    json: join(at, `${name}.json`),
    keychain: join(at, `${name}.keychain.sql`),
  }
}

/** What an iOS snapshot's json holds: the simulator it was saved on, whose keys alone open its
 *  keychain items */
export interface IosSnapshotMeta {
  platform: 'ios'
  versionName: string
  versionCode: string
  /** ISO 8601 */
  savedAt: string
  device: string
  keychain: { groups: string[]; items: number }
}

/** A snapshot there already, saved over only with force, as USAGE */
export function refuseOver(files: IosSnapshotFiles, force: boolean): void {
  if (force || !existsSync(files.tar)) return
  const name = basename(files.tar, '.tar')
  throw new TurtleError('USAGE', `snapshot ${name} exists already`, {
    hint:
      `turtle snapshot save ${name} --force, or app.snapshot('${name}', { force: true }), ` +
      'overwrites it',
    data: { snapshot: files.tar },
  })
}

/** The simulator's own record of a data container, in it: which App's it is. A real iPhone's is not
 *  copied off it with the App's data */
export const CONTAINER_METADATA = '.com.apple.mobile_container_manager.metadata.plist'

/** Saves the App's data, as it is now, the App left running as on Android: its data container
 *  and its keychain items. Over a snapshot there already only with force */
export async function saveSnapshot(
  run: Exec,
  udid: string,
  bundleId: string,
  files: IosSnapshotFiles,
  { force = false }: { force?: boolean } = {},
): Promise<IosSnapshotMeta> {
  refuseOver(files, force)
  const data = await containerOf(run, udid, bundleId, 'data')
  const app = await containerOf(run, udid, bundleId, 'app')
  // What the App wrote to its UserDefaults in the last seconds, which the tar would miss
  await flushPreferences(run, udid)
  mkdirSync(dirname(files.tar), { recursive: true })
  // Beside it till whole: a tar that fails leaves the snapshot of that name as it was
  const part = `${files.tar}.part`
  await run('tar', ['-c', '-f', part, '-C', data, '.'])
  const groups = await keychainGroups(run, app)
  const { sql, items } =
    groups.length === 0
      ? { sql: '', items: 0 }
      : await exportKeychain(run, keychainOf(data), groups)
  const { versionName, versionCode } = await versionAt(run, app)
  const meta: IosSnapshotMeta = {
    platform: 'ios',
    versionName,
    versionCode,
    savedAt: new Date().toISOString(),
    device: udid,
    keychain: { groups, items },
  }
  renameSync(part, files.tar)
  writeFileSync(files.keychain, sql)
  writeFileSync(files.json, `${JSON.stringify(meta, null, 2)}\n`)
  return meta
}

/** Puts the snapshot in place of the App's data, the App stopped first by the caller: its data
 *  container, emptied first, and its keychain items, the App's rows of the keychain taken out
 *  first. A keychain item opens on the simulator it was saved on alone: on another, the App's rows
 *  are taken out, and none put in. Resolves with what the case should know: another version of the
 *  App, a keychain not put back */
export async function restoreSnapshot(
  run: Exec,
  udid: string,
  bundleId: string,
  files: IosSnapshotFiles,
): Promise<string[]> {
  const name = basename(files.tar, '.tar')
  const saved = JSON.parse(readFileSync(files.json, 'utf8')) as IosSnapshotMeta
  const data = await containerOf(run, udid, bundleId, 'data')
  const app = await containerOf(run, udid, bundleId, 'app')
  const warnings: string[] = []
  const now = await versionAt(run, app)
  if (saved.versionName !== now.versionName || saved.versionCode !== now.versionCode) {
    warnings.push(
      `snapshot ${name} was saved from ${bundleId} ${saved.versionName} (${saved.versionCode}), ` +
        `and the simulator has ${now.versionName} (${now.versionCode})`,
    )
  }
  // What cfprefsd still holds of the App's would land on the plist put back, a few seconds on
  await flushPreferences(run, udid)
  for (const entry of readdirSync(data)) {
    // The tar has the simulator's record of the container, but for one saved on a real iPhone
    if (entry === CONTAINER_METADATA) continue
    rmSync(join(data, entry), { recursive: true, force: true })
  }
  await run('tar', ['-x', '-f', files.tar, '-C', data])
  const groups = [...new Set([...(await keychainGroups(run, app)), ...saved.keychain.groups])]
  if (groups.length > 0) {
    const here = saved.device === udid
    const sql = here && existsSync(files.keychain) ? readFileSync(files.keychain, 'utf8') : ''
    await restoreKeychain(run, keychainOf(data), groups, sql)
    if (!here && saved.keychain.items > 0) {
      warnings.push(
        `snapshot ${name} was saved on simulator ${saved.device}, and its keychain items, ` +
          `${saved.keychain.items}, open on that simulator alone: ${bundleId} starts on ${udid} ` +
          'with no keychain items, the rest of its data put back',
      )
    }
  }
  return warnings
}

/** The simulators booted on this Mac, by udid */
export async function bootedSimulators(run: Exec): Promise<string[]> {
  const { devices } = JSON.parse(await simctl(run, 'list', 'devices', 'booted', '--json')) as {
    devices: Record<string, { udid: string; state: string }[]>
  }
  return Object.values(devices)
    .flat()
    .filter(({ state }) => state === 'Booted')
    .map(({ udid }) => udid)
}

/** Grants the App the services of simctl privacy, the App installed: simctl grants one not
 *  installed without a word. Some grants stop the App where it runs, photos' as seen */
export async function grantServices(
  run: Exec,
  udid: string,
  bundleId: string,
  services: readonly string[],
): Promise<void> {
  await containerOf(run, udid, bundleId, 'app')
  for (const service of services) {
    try {
      await simctl(run, 'privacy', udid, 'grant', service, bundleId)
    } catch (error) {
      throw simctlFailed(error, `simctl could not grant ${service} to ${bundleId}`)
    }
  }
}

/** The launch arguments that put the App alone in a language, the simulator left in its own
 *  (ios-logs-locale-settings): AppleLanguages, a list of the tag, which Bundle picks the App's
 *  strings by, and AppleLocale, which Locale.current is, its region after an underscore as
 *  Foundation's identifiers have it: zh-Hans-CN is zh-Hans_CN. mobilecli's --locale sets the
 *  first alone, and Locale.current stays the simulator's (ios-sim-spike) */
export function localeArguments(locale: string): string[] {
  const appleLocale = locale.replace(/-([A-Za-z]{2}|\d{3})$/, '_$1')
  return ['-AppleLanguages', `(${locale})`, '-AppleLocale', appleLocale]
}

/** The App's launch arguments with its clock in the hours of timeFormat, 24h or 12h, and with the
 *  locale's own for undefined (ios-real-device): no command sets a real iPhone's 24-Hour Time, and
 *  there the keyword of AppleLocale gives the App alone its hours, where -AppleICUForce24HourTime
 *  does nothing. The App's Locale.current has the keyword in its identifier. Arguments with no
 *  AppleLocale have no place for it, and stay as they are */
export function withHours(launchArguments: string[], timeFormat: string | undefined): string[] {
  const at = launchArguments.indexOf('-AppleLocale') + 1
  if (at === 0) return launchArguments
  const locale = launchArguments[at]!.replace(/@hours=h\d+$/, '')
  const hours = { '24h': '@hours=h23', '12h': '@hours=h12' }[timeFormat ?? ''] ?? ''
  return launchArguments.with(at, `${locale}${hours}`)
}

/** The simulator's own first language, as its global AppleLanguages lists them, which its system's
 *  alerts are in: '' where it has none */
export async function simulatorLanguage(run: Exec, udid: string): Promise<string> {
  const listed = await simctl(run, 'spawn', udid, 'defaults', 'read', '-g', 'AppleLanguages')
    .then(String)
    .catch(() => '')
  // A plist's array as defaults writes it: ( en, "zh-Hans-SG" ), a tag with a - quoted
  const tags = listed.replace(/[()"]/g, '').split(/[,\s]+/)
  return tags.find((tag) => tag !== '') ?? ''
}

/** The most lines of the App's log that a failure keeps, as on Android */
export const LOG_LINES = 1000

/** Who else logs in the App's process what is the App's: NSLog, Foundation's; Swift's runtime, its
 *  fatal errors; an Objective-C exception no one caught, CoreFoundation's. The rest of Apple's
 *  frameworks log hundreds of lines at each start, which would bury the App's */
const OWN_SENDERS = '{"Foundation", "libswiftCore.dylib"}'
export const UNCAUGHT = 'Terminating app due to uncaught exception'

/** An event of `log show --style ndjson` */
interface LogEvent {
  timestamp?: string
  messageType?: string
  eventMessage?: string
  subsystem?: string
  category?: string
  processID?: string | number
  threadID?: string | number
  senderImagePath?: string
}

/** logcat's letter for a level of the unified log's: Default is its notice */
export const LEVEL: Record<string, string> = {
  Fault: 'F',
  Error: 'E',
  Default: 'I',
  Info: 'I',
  Debug: 'D',
}

/** A time as log show's --start takes it, to the second, in UTC */
function logStart(ms: number): string {
  const iso = new Date(Math.floor(ms / 1000) * 1000).toISOString()
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)}+0000`
}

/** log show's timestamp, 2026-12-08 19:26:48.324667+0800, in ms since the epoch */
function eventMs(timestamp: string): number {
  const [, date, time, ms = '', sign, hours, minutes] =
    /^(\S+) (\d\d:\d\d:\d\d)(?:\.(\d+))?([+-])(\d\d)(\d\d)$/.exec(timestamp) ?? []
  if (date === undefined) return Number.NaN
  return Date.parse(`${date}T${time}.${ms.padEnd(3, '0').slice(0, 3)}${sign}${hours}:${minutes}`)
}

/** An event as logcat's threadtime format writes a line, one for each line of its message: its
 *  time as the simulator's clock shows it, which is this Mac's, the process, the thread, the
 *  level and a tag, the subsystem and category, else the sender. The App's process ending on a
 *  signal, launchd's line, and Swift's fatal error and an uncaught exception, which come before
 *  it, are F: the App died */
function threadtime(event: LogEvent, bundleId: string, exe: string): string[] {
  const { timestamp = '', eventMessage = '', subsystem = '', category = '' } = event
  const time = /^\d{4}-(\d\d-\d\d) (\d\d:\d\d:\d\d)(\.\d{3})?/.exec(timestamp)
  const sender = event.senderImagePath?.split('/').at(-1) ?? ''
  const died = /^exited due to SIG/.test(eventMessage) && /\/UIKitApplication:/.test(subsystem)
  const fatal =
    died ||
    (sender === 'libswiftCore.dylib' && / Fatal error: /.test(eventMessage)) ||
    eventMessage.includes(UNCAUGHT)
  const level = fatal ? 'F' : (LEVEL[event.messageType ?? ''] ?? 'I')
  const pid = died ? (/\[(\d+)\]$/.exec(subsystem)?.[1] ?? event.processID) : event.processID
  const tag = died
    ? 'launchd'
    : subsystem !== ''
      ? [subsystem, category].filter(Boolean).join(':')
      : sender === exe || sender === ''
        ? exe
        : sender
  const said = died ? `${bundleId} ${eventMessage}` : eventMessage
  const head = `${time?.[1] ?? ''} ${time?.[2] ?? ''}${time?.[3] ?? '.000'} ${pid} ${event.threadID} ${level} ${tag}`
  return said.split('\n').map((line) => `${head}: ${line}`)
}

/**
 * The App's lines of the simulator's log since `since`, ms since the epoch, which the simulator's
 * clock shares with this Mac's, the last LOG_LINES of them, as logcat writes lines, so that what
 * reads Android's App log reads it (ios-logs-locale-settings). log show reads the unified log: the
 * lines the App's process logged that its bundle sent, the App and its frameworks, with Logger,
 * os_log or NSLog, and Swift's runtime's and an uncaught exception's, without Apple's frameworks'
 * own; and launchd's line of the App's process ending on a signal, which a crash is. What the App
 * prints is not in it: print() writes to its stdout, which no log keeps. Info and Debug lines are,
 * which log show leaves out unless asked
 */
export async function appLog(
  run: Exec,
  udid: string,
  bundleId: string,
  since: number,
  /** How many of the last lines: all with Infinity, as a session's close reads them */
  lines = LOG_LINES,
): Promise<string> {
  const app = await containerOf(run, udid, bundleId, 'app')
  const exe =
    (await plistValue(run, join(app, 'Info.plist'), 'CFBundleExecutable')) || basename(app, '.app')
  const own =
    `process == "${exe}" AND (senderImagePath BEGINSWITH "${app}/" OR sender IN ${OWN_SENDERS} ` +
    `OR (sender == "CoreFoundation" AND eventMessage CONTAINS "${UNCAUGHT}")) AND NOT ` +
    // What the system says of the process in its name, an assertion of libxpc's at each start
    'subsystem BEGINSWITH "com.apple."'
  const died =
    `process == "launchd_sim" AND subsystem CONTAINS "/UIKitApplication:${bundleId}[" AND ` +
    'eventMessage BEGINSWITH "exited due to SIG"'
  const out = await simctl(
    run,
    'spawn',
    udid,
    'log',
    'show',
    '--start',
    logStart(since),
    '--info',
    '--debug',
    '--style',
    'ndjson',
    '--predicate',
    `(${own}) OR (${died})`,
  )
  const kept = out.split('\n').flatMap((line) => {
    let event: LogEvent
    try {
      event = JSON.parse(line) as LogEvent
    } catch {
      return []
    }
    // --start is to the second
    if (event.timestamp === undefined || !(eventMs(event.timestamp) >= since)) return []
    return threadtime(event, bundleId, exe)
  })
  const last = Number.isFinite(lines) ? kept.slice(-lines) : kept
  return last.length > 0 ? `${last.join('\n')}\n` : ''
}
