// engine-android (A§4.1): what turtle does with adb, which mobilecli does not do. mobilecli knows an
// emulator by its AVD name and adb by its serial, so a device is mapped from one to the other. A
// snapshot is the App's data as run-as reads it, which a debug build allows without root and
// without the account's credentials (spike-notes §4c).
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { TurtleError } from '../errors.ts'

/** Runs adb with these arguments, and resolves with its output as bytes. Tests swap it */
export type Adb = (args: readonly string[]) => Promise<Buffer>

const execFileAsync = promisify(execFile)

/** A call of adb's that failed, with what adb said, or with no adb to run, why not */
const failed = (args: readonly string[], said: string) =>
  new TurtleError('DEVICE_NOT_READY', `adb ${args.join(' ')}: ${said}`, {
    hint: 'adb devices lists the devices adb can reach',
  })

/** adb on the PATH. A call that fails is DEVICE_NOT_READY, with what adb said */
export const adb: Adb = async (args) => {
  try {
    // A snapshot is megabytes, past execFile's 1 MB default
    const output = await execFileAsync('adb', args, { encoding: 'buffer', maxBuffer: Infinity })
    return output.stdout
  } catch (error) {
    const { stderr, message } = error as { stderr?: Buffer; message: string }
    throw failed(args, String(stderr ?? '').trim() || message)
  }
}

/** How long adbApart gives a call, which takes well under a second */
const APART_WAIT = 10_000

/** adb in a process group of its own, which a Ctrl-C in the terminal does not reach: what puts a
 *  device back as a run is stopped goes on (net-no-app-change). So none but turtle ends a call the
 *  device never answers. execFile has no detached */
export const adbApart: Adb = (args) =>
  new Promise((resolve, reject) => {
    const child = spawn('adb', args, {
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: APART_WAIT,
      killSignal: 'SIGKILL',
    })
    // Nor does it outlive turtle, which another Ctrl-C may end before then
    const stop = () => child.kill('SIGKILL')
    process.once('exit', stop)
    const [out, err]: [Buffer[], Buffer[]] = [[], []]
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk))
    child.on('error', ({ message }) => reject(failed(args, message)))
    child.on('close', (code, signal) => {
      process.off('exit', stop)
      if (code === 0) return resolve(Buffer.concat(out))
      const why = child.killed
        ? `no answer in ${APART_WAIT / 1000} s`
        : `it ended with ${code ?? signal}`
      reject(failed(args, String(Buffer.concat(err)).trim() || why))
    })
  })

/** The serials of the devices adb has online */
export async function onlineSerials(adb: Adb): Promise<string[]> {
  return String(await adb(['devices']))
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter(([, state]) => state === 'device')
    .map(([serial]) => serial!)
}

/** The serial of the device mobilecli calls `id`: a real device's id is its serial, an emulator's
 *  is its AVD name, which its console tells */
export async function serialOf(adb: Adb, id: string): Promise<string> {
  const online = await onlineSerials(adb)
  if (online.includes(id)) return id
  for (const serial of online.filter((serial) => serial.startsWith('emulator-'))) {
    const [name] = String(await adb(['-s', serial, 'emu', 'avd', 'name'])).split(/\r?\n/)
    if (name === id) return serial
  }
  throw new TurtleError('DEVICE_NOT_READY', `adb has no device ${id} online`, {
    hint: 'adb devices lists the devices adb has online',
    data: { device: id, online },
  })
}

/** How long an App launched has to come to the front. Longer than Mobilewright's 20 s: the App it
 *  was measured on resumed its first activity 6 s after its launch on an idle host, and an
 *  estimated 11 to 12 s on one as loaded as the T23 runs were, where each read of the front took
 *  up to seconds itself */
const LAUNCH_TIMEOUT = 30_000
/** Between two reads of what is in front: a cold start takes seconds */
const LAUNCH_POLL = 250

/** The resumed activity on top, `com.example.app/.Main` say, and the id of its task */
interface OnTop {
  activity: string
  task: string
}

/** How the activity manager names a resumed activity, a line each, top to bottom: Android 12L (API
 *  32) and later the top one of each task, 12 and earlier, which have no such line, the one of each
 *  stack. So AOSP's source has it; only API 35 was seen on a device */
const TOP_RESUMED = /topResumedActivity=ActivityRecord\{\S+ u\d+ (\S+\/\S+) t(\d+)/
const RESUMED = /mResumedActivity: ActivityRecord\{\S+ u\d+ (\S+\/\S+) t(\d+)/

/** The activity on top: the first resumed one the activity manager lists, top to bottom.
 *  Undefined when the read fails or names none */
async function onTop(adb: Adb, serial: string): Promise<OnTop | undefined> {
  // grep on the device: the dump is 30 kB, the line 100 B. It fails when no activity is resumed,
  // as while the App starts, once the one in front before it has paused
  const grep = 'dumpsys activity activities | grep -e topResumedActivity= -e mResumedActivity:'
  const lines = String(await adb(['-s', serial, 'shell', grep]).catch(() => ''))
  // A system that writes both is read as the newer ones are
  const [, activity, task] = TOP_RESUMED.exec(lines) ?? RESUMED.exec(lines) ?? []
  return activity === undefined ? undefined : { activity, task: task! }
}

/** Whether the activity on top is the App's: its own, or another package's in a task the App
 *  started, as the permission prompt an App asks for as it starts is, which the registry closes.
 *  am stack list names each task by its root, the activity that started it; a list that fails to
 *  read, or does not have the task, is not yet */
async function belongsToApp(adb: Adb, serial: string, pkg: string, top: OnTop): Promise<boolean> {
  if (top.activity.startsWith(`${pkg}/`)) return true
  const tasks = String(await adb(['-s', serial, 'shell', 'am', 'stack', 'list']).catch(() => ''))
  return new RegExp(`taskId=${top.task}: ([^\\s/]+)/`).exec(tasks)?.[1] === pkg
}

/** The line turtle reads the keyboard with: the window manager's insets source for the input
 *  method, which the screen's tree does not show */
export const KEYBOARD_READ = "dumpsys window | grep -e 'type=ime' -e ITYPE_IME"

/** The keyboard's inset source as the window manager writes it: API 35's `InsetsSource id=3
 *  type=ime frame=[0,1394][1080,2400] … visible=true`, and earlier ones' `InsetsSource: {mType=
 *  ITYPE_IME, mFrame=[…][…], mVisible=true}` */
const IME =
  /InsetsSource\b[^\n]*?\b(?:type|mType)=(?:ime|ITYPE_IME)\b[^\n]*?\b(?:frame|mFrame)=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\][^\n]*?\b(?:visible|mVisible)=(true|false)/

/** Where the keyboard is on the screen while it shows, in pixels: null while it does not, or where
 *  the read fails */
export async function keyboard(
  adb: Adb,
  serial: string,
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  const lines = String(await adb(['-s', serial, 'shell', KEYBOARD_READ]).catch(() => ''))
  for (const line of lines.split('\n')) {
    const [, left, top, right, bottom, visible] = IME.exec(line) ?? []
    if (visible === undefined) continue
    const [x, y] = [Number(left), Number(top)]
    const [width, height] = [Number(right) - x, Number(bottom) - y]
    return visible === 'true' && width > 0 && height > 0 ? { x, y, width, height } : null
  }
  return null
}

/** What is in front, when it is not the App: its activity, and whether the App's process runs,
 *  which a crash or a stop ends. Null when the App is in front, its own activity or one in a task
 *  it started, as a permission prompt it asked for; and when the read names none, as between two
 *  activities, when nothing can be told */
export async function away(
  adb: Adb,
  serial: string,
  pkg: string,
): Promise<{ front: string; running: boolean } | null> {
  const top = await onTop(adb, serial)
  if (top === undefined || (await belongsToApp(adb, serial, pkg, top))) return null
  const pid = await adb(['-s', serial, 'shell', 'pidof', pkg]).then(String, () => '')
  return { front: top.activity, running: pid.trim() !== '' }
}

/** Waits for the App launched to come to the front: the resumed activity on top is the App's. A
 *  read that fails or names none is not yet. Not in front in time is DEVICE_NOT_READY, which names
 *  what the last read to name one found in front */
export async function waitInFront(
  adb: Adb,
  serial: string,
  pkg: string,
  { timeout = LAUNCH_TIMEOUT, interval = LAUNCH_POLL } = {},
): Promise<void> {
  const deadline = performance.now() + timeout
  let front: string | undefined
  for (;;) {
    const top = await onTop(adb, serial)
    if (top !== undefined && (await belongsToApp(adb, serial, pkg, top))) return
    front = top?.activity ?? front
    if (performance.now() >= deadline) break
    await sleep(interval)
  }
  const said =
    front === undefined
      ? ', and turtle could not tell what was in front'
      : `: ${front} was in front`
  throw new TurtleError(
    'DEVICE_NOT_READY',
    `${pkg} did not come to the foreground in ${timeout / 1000} s${said}`,
    {
      hint:
        "What is in front tells why: another App's task left in the recents, which clearing the " +
        'recents removes; a browser or a store the App opened itself, to log in or for a forced ' +
        'update; the home screen, when the App died, with a crash in its log or without',
      data: { bundleId: pkg, foreground: front ?? null },
    },
  )
}

/** Whether the device's screen is on, by the power manager's wakefulness, and whether its lock
 *  screen shows, by the activity manager's keyguard: `Awake` and false on a device in use. A
 *  screen off is Asleep, Dozing as an always-on display is, or Dreaming as a screensaver is. Seen
 *  on Android 17 (API 37), a phone in use and one off and locked */
export interface Screen {
  wakefulness: string
  locked: boolean
}

/** The first line has its name, the next its number, which is not read */
const WAKEFULNESS = /mWakefulness=(\w+)/
/** API 37 writes isKeyguardShowing=, mKeyguardShowing= and KeyguardShowing=, the same each: the
 *  first is read */
const KEYGUARD = /KeyguardShowing=(true|false)/

/** The screen as the device says it. Undefined when it cannot be read, which stops nothing */
export async function screenOf(adb: Adb, serial: string): Promise<Screen | undefined> {
  // One call: the dumps are tens of kB, the lines tens of bytes. true, as grep finding none fails
  const read =
    'dumpsys power | grep mWakefulness=; dumpsys activity activities | grep KeyguardShowing=; true'
  const said = String(await adb(['-s', serial, 'shell', read]).catch(() => ''))
  const wakefulness = WAKEFULNESS.exec(said)?.[1]
  const keyguard = KEYGUARD.exec(said)?.[1]
  if (wakefulness === undefined || keyguard === undefined) return undefined
  return { wakefulness, locked: keyguard === 'true' }
}

/** What to do about a screen off or locked: a person does it */
export const WAKE_UNLOCK =
  'press its power button and unlock it: turtle neither wakes nor unlocks a device. Developer ' +
  'options > Stay awake keeps the screen on while the device charges'

/** What is wrong with the screen, for a message: undefined when it is on and unlocked */
export function screenProblem(serial: string, { wakefulness, locked }: Screen): string | undefined {
  const off = wakefulness !== 'Awake'
  if (!off && !locked) return undefined
  const what = off && locked ? 'off and locked' : off ? 'off' : 'locked'
  return `${serial}'s screen is ${what} (wakefulness ${wakefulness}, lock screen ${locked ? 'showing' : 'not showing'}): no App comes to the foreground`
}

/** A screen off or locked is DEVICE_NOT_READY, which says so: the App launched would not come to
 *  the foreground, and the wait for it would end 30 s later naming no cause */
export async function assertScreenReady(adb: Adb, serial: string): Promise<void> {
  const screen = await screenOf(adb, serial)
  const problem = screen && screenProblem(serial, screen)
  if (problem === undefined) return
  throw new TurtleError('DEVICE_NOT_READY', problem, {
    hint: `On ${serial}, ${WAKE_UNLOCK}`,
    data: { serial, ...screen },
  })
}

/** The device's language, a BCP 47 tag: the one a person picked, which the system keeps in
 *  persist.sys.locale, else the image's own, which is the language till someone picks one */
export async function deviceLocale(adb: Adb, serial: string): Promise<string> {
  const prop = async (name: string) =>
    String(await adb(['-s', serial, 'shell', 'getprop', name])).trim()
  return (await prop('persist.sys.locale')) || prop('ro.product.locale')
}

/** The device's density, pixels a dp, from `wm density` (iter-3): its override where one is set,
 *  as a display size other than the default sets one, else its physical density; dpi over 160 */
export async function density(adb: Adb, serial: string): Promise<number> {
  const said = String(await adb(['-s', serial, 'shell', 'wm', 'density']))
  const dpi = Number(
    /Override density: (\d+)/.exec(said)?.[1] ?? /Physical density: (\d+)/.exec(said)?.[1],
  )
  if (!(dpi > 0)) {
    throw new TurtleError(
      'DEVICE_NOT_READY',
      `turtle could not read ${serial}'s density: wm density said ${JSON.stringify(said.trim())}`,
    )
  }
  return dpi / 160
}

/** The proxy of the network the device's traffic takes by default, `host:port`, as `dumpsys
 *  connectivity` says it (iter-3): a phone's is set on its Wi-Fi network, which the global
 *  http_proxy does not show. '' for none; undefined where it cannot be read */
export async function networkProxy(adb: Adb, serial: string): Promise<string | undefined> {
  try {
    const said = String(await adb(['-s', serial, 'shell', 'dumpsys', 'connectivity']))
    const id = /Active default network: (\d+)/.exec(said)?.[1]
    if (id === undefined) return undefined
    const agent = said.split('\n').find((line) => line.includes(`NetworkAgentInfo{network{${id}}`))
    if (agent === undefined) return undefined
    const found = /HttpProxy: \[([^\]]*)\] (\d+)/.exec(agent)
    return found ? `${found[1]}:${found[2]}` : ''
  } catch {
    return undefined
  }
}

/** How the device reaches its tunnel: through 10.0.2.2, an emulator's way to this machine; through
 *  this machine's address on the network; or through adb reverse, its proxy 127.0.0.1 and the
 *  port forwarded to the tunnel's, whatever port. reverse-lost: a 127.0.0.1 proxy whose port adb
 *  forwards nowhere, as after a cable came out. other: no proxy, or one of no tunnel's
 *  (device-proxy-keep-restore) */
export interface Route {
  /** The global http_proxy as Android gives it: null or :0 for none */
  global: string
  /** The proxy in effect: the global one, else its network's; '' for none, undefined where the
   *  network's cannot be read */
  proxy: string | undefined
  where: 'global' | 'network' | 'none'
  via: 'emulator' | 'lan' | 'reverse' | 'reverse-lost' | 'other'
}

const NO_PROXY = ['null', ':0', '']

/** The device's route to its tunnel, whose proxy port is `own` */
export async function route(
  adb: Adb,
  serial: string,
  { own, lanIps }: { own: number; lanIps: readonly string[] },
): Promise<Route> {
  const global = String(
    await adb(['-s', serial, 'shell', 'settings', 'get', 'global', 'http_proxy']),
  ).trim()
  const network = NO_PROXY.includes(global) ? await networkProxy(adb, serial) : undefined
  const [proxy, where] = !NO_PROXY.includes(global)
    ? [global, 'global' as const]
    : network
      ? [network, 'network' as const]
      : [network, 'none' as const]
  const at = { global, proxy, where }
  if (proxy === `10.0.2.2:${own}`) return { ...at, via: 'emulator' }
  if (lanIps.some((ip) => proxy === `${ip}:${own}`)) return { ...at, via: 'lan' }
  const loop = /^(?:127\.0\.0\.1|localhost):(\d+)$/.exec(proxy ?? '')
  if (loop === null) return { ...at, via: 'other' }
  // No list, no rule turtle can count on
  const to = await reverseOf(adb, serial, Number(loop[1])).catch(() => null)
  return { ...at, via: to === own ? 'reverse' : to === null ? 'reverse-lost' : 'other' }
}

/** The port of this machine adb reverse forwards the device's `port` to; null for none. A line of
 *  `adb reverse --list` is `<transport> tcp:<device> tcp:<host>` */
export async function reverseOf(adb: Adb, serial: string, port: number): Promise<number | null> {
  const said = String(await adb(['-s', serial, 'reverse', '--list']))
  for (const line of said.split('\n')) {
    const found = /tcp:(\d+)\s+tcp:(\d+)/.exec(line)
    if (found !== null && Number(found[1]) === port) return Number(found[2])
  }
  return null
}

/** The language the App has of its own, which Android 13 and on let it have apart from the
 *  device's (iter-3): `cmd locale get-app-locales` lists it. '' when it has none, or the device
 *  cannot say, below Android 13 say */
export async function appLocale(adb: Adb, serial: string, pkg: string): Promise<string> {
  try {
    const said = String(
      await adb(['-s', serial, 'shell', 'cmd', 'locale', 'get-app-locales', pkg]),
    ).trim()
    const listed = /are \[([^\]]*)\]/.exec(said)?.[1] ?? ''
    return (
      listed
        .split(',')
        .map((tag) => tag.trim())
        .find((tag) => tag !== '') ?? ''
    )
  } catch {
    return ''
  }
}

/** The language the App shows, and whose it is: its own, else the device's (iter-3) */
export async function languageOf(
  adb: Adb,
  serial: string,
  pkg: string | undefined,
): Promise<{ tag: string; of: 'app' | 'system' }> {
  const own = pkg === undefined ? '' : await appLocale(adb, serial, pkg)
  if (own !== '') return { tag: own, of: 'app' }
  return { tag: await deviceLocale(adb, serial), of: 'system' }
}

/** A tag as its language, its script, the four letters after the language where it names one, and
 *  the rest, case aside, a _ taken for a -, as Java's Locale writes en_US */
function parseTag(tag: string): { language: string; script?: string; rest: string[] } {
  const [language = '', ...rest] = tag.toLowerCase().split(/[-_]/)
  const script = /^[a-z]{4}$/.test(rest[0] ?? '') ? rest.shift() : undefined
  return { language, script, rest }
}

/** The device's language is the one the project's cases are written in: the same language, the
 *  rest of `locale`'s subtags starting the device's, so that en is en-US and en-GB, and en-US is not
 *  en-GB; and the same script where both name one: a device set to Chinese may say zh-Hans-CN where
 *  the project says zh-CN, and zh-Hant is not zh-Hans. A device in another is DEVICE_NOT_READY,
 *  which says both: the text the cases assert would match nothing on it */
export function checkLocale(
  project: string,
  serial: string,
  locale: string,
  device: string,
  /** The App's package, when the language is the App's own rather than the device's (iter-3) */
  app?: string,
): void {
  const want = parseTag(locale)
  const have = parseTag(device)
  const scripts =
    want.script === undefined || have.script === undefined || want.script === have.script
  if (
    want.language === have.language &&
    scripts &&
    want.rest.every((subtag, i) => subtag === have.rest[i])
  ) {
    return
  }
  if (app !== undefined) {
    throw new TurtleError(
      'DEVICE_NOT_READY',
      `the cases of ${project} are written for ${locale}, and ${app} on ${serial} has a language of its own, ${device}`,
      {
        hint:
          `turtle does not change a language: set the App's language on ${serial} to ${locale}, ` +
          "in the system's settings of the App, or run the cases written for " +
          `${device}; if the cases of ${project} are written for ${device}, set its locale in ` +
          `turtle.config.ts to ${device}`,
        data: { project, serial, locale, deviceLocale: device, of: 'app' },
      },
    )
  }
  throw new TurtleError(
    'DEVICE_NOT_READY',
    `the cases of ${project} are written for ${locale}, and ${serial}'s language is ${device}`,
    {
      hint:
        `turtle does not change a device's language: switch ${serial} to ${locale}, or run ` +
        `the cases written for ${device}; if the cases of ${project} are written for ${device}, ` +
        `set its locale in turtle.config.ts to ${device}`,
      data: { project, serial, locale, deviceLocale: device },
    },
  )
}

/** A snapshot's two files: the App's data, and what it was saved from */
export interface SnapshotFiles {
  tar: string
  json: string
}

export function snapshotFiles(dir: string, name: string): SnapshotFiles {
  return { tar: join(dir, `${name}.tar`), json: join(dir, `${name}.json`) }
}

/** What a snapshot's json holds */
export interface SnapshotMeta {
  versionName: string
  versionCode: number
  /** ISO 8601 */
  savedAt: string
}

type Version = Pick<SnapshotMeta, 'versionName' | 'versionCode'>

/** The version of the App installed on the device */
export async function installed(adb: Adb, serial: string, pkg: string): Promise<Version> {
  return versionOf(String(await adb(['-s', serial, 'shell', 'dumpsys', 'package', pkg])))
}

/** The version a package's dumpsys says */
function versionOf(dump: string): Version {
  return {
    versionName: /versionName=(\S+)/.exec(dump)?.[1] ?? '',
    versionCode: Number(/versionCode=(\d+)/.exec(dump)?.[1]),
  }
}

/** Which App a session verifies (iter-1): its version, and when it was installed or updated last,
 *  in the device's time as dumpsys writes it. null when the device has no version of it to say */
export async function appIdentity(
  adb: Adb,
  serial: string,
  pkg: string,
): Promise<(Version & { installedAt: string }) | null> {
  const dump = String(await adb(['-s', serial, 'shell', 'dumpsys', 'package', pkg]))
  const version = versionOf(dump)
  if (version.versionName === '') return null
  return { ...version, installedAt: /lastUpdateTime=(.+)/.exec(dump)?.[1]?.trim() ?? '' }
}

const dataDir = (pkg: string) => `/data/data/${pkg}`

/** Saves the App's data, as it is now, to `files`. Over a snapshot there already only with force:
 *  the login a snapshot holds may take a person and a code sent to a phone to make again */
export async function saveSnapshot(
  adb: Adb,
  serial: string,
  pkg: string,
  files: SnapshotFiles,
  { force = false }: { force?: boolean } = {},
): Promise<SnapshotMeta> {
  if (!force && existsSync(files.tar)) {
    const name = basename(files.tar, '.tar')
    throw new TurtleError('USAGE', `snapshot ${name} exists already`, {
      hint:
        `turtle snapshot save ${name} --force, or app.snapshot('${name}', { force: true }), ` +
        'overwrites it',
      data: { snapshot: files.tar },
    })
  }
  // exec-out hands the bytes on as they are, but has no exit status: when run-as cannot read the
  // App, what it says comes back as the output, which tar's magic tells from an archive
  const tar = await adb([
    ...['-s', serial, 'exec-out', 'run-as', pkg],
    ...['tar', '-c', '-C', dataDir(pkg), '.'],
  ])
  if (tar.toString('latin1', 257, 262) !== 'ustar') {
    const said = String(tar).trim()
    throw new TurtleError('DEVICE_NOT_READY', `cannot read the data of ${pkg}: ${said}`, {
      hint: 'run-as reads the data of a debug build only',
    })
  }
  const meta: SnapshotMeta = {
    ...(await installed(adb, serial, pkg)),
    savedAt: new Date().toISOString(),
  }
  mkdirSync(dirname(files.tar), { recursive: true })
  writeFileSync(files.tar, tar)
  writeFileSync(files.json, `${JSON.stringify(meta, null, 2)}\n`)
  return meta
}

/** Where a snapshot waits for run-as to unpack it: adb can write there, and run-as read */
const ON_DEVICE = '/data/local/tmp/turtle-snapshot.tar'

/** Puts the snapshot in place of the App's data, with the App stopped. Resolves with a warning
 *  when the snapshot was saved from another version of the App than the one installed */
export async function restoreSnapshot(
  adb: Adb,
  serial: string,
  pkg: string,
  files: SnapshotFiles,
): Promise<string | undefined> {
  if (!existsSync(files.tar)) {
    throw new TurtleError('USAGE', `no snapshot ${files.tar}`, {
      hint: 'turtle snapshot list lists the snapshots; app.snapshot(name) saves one',
    })
  }
  let warning: string | undefined
  // A snapshot without its json was saved before turtle kept one: there is nothing to compare
  if (existsSync(files.json)) {
    const saved = JSON.parse(readFileSync(files.json, 'utf8')) as SnapshotMeta
    const now = await installed(adb, serial, pkg)
    if (saved.versionName !== now.versionName || saved.versionCode !== now.versionCode) {
      warning =
        `snapshot ${basename(files.tar, '.tar')} was saved from ${pkg} ` +
        `${saved.versionName} (${saved.versionCode}), and the device has ` +
        `${now.versionName} (${now.versionCode})`
    }
  }
  const shell = (...command: string[]) => adb(['-s', serial, 'shell', ...command])
  // First: a push that fails leaves the App's data as it was
  await adb(['-s', serial, 'push', files.tar, ON_DEVICE])
  await shell('am', 'force-stop', pkg)
  // Emptied rather than pm clear, which would revoke the App's runtime permissions as well, and the
  // App would ask for them again. lib is not the App's: it is the system's link to its native code
  await shell(
    ...['run-as', pkg, 'find', dataDir(pkg), '-mindepth', '1', '-maxdepth', '1'],
    ...['!', '-name', 'lib', '-exec', 'rm', '-rf', '{}', '+'],
  )
  await shell('run-as', pkg, 'tar', '-x', '-f', ON_DEVICE, '-C', dataDir(pkg))
  await shell('rm', ON_DEVICE)
  return warning
}

/** Grants runtime permissions, by their full names. pm grant takes one at a time */
export async function grantPermissions(
  adb: Adb,
  serial: string,
  pkg: string,
  perms: readonly string[],
): Promise<void> {
  for (const perm of perms) await adb(['-s', serial, 'shell', 'pm', 'grant', pkg, perm])
}

/** The permissions the App's manifest asks for, as dumpsys lists them under `requested
 *  permissions:`, one a line, some with `: restricted=true` after (ios-app-snapshot) */
export async function requestedPermissions(
  adb: Adb,
  serial: string,
  pkg: string,
): Promise<string[]> {
  const lines = String(await adb(['-s', serial, 'shell', 'dumpsys', 'package', pkg])).split('\n')
  const start = lines.findIndex((line) => line.trim() === 'requested permissions:')
  if (start === -1) return []
  const perms: string[] = []
  for (const line of lines.slice(start + 1)) {
    const perm = /^\s+([\w.]+)(?::\s.*)?$/.exec(line)?.[1]
    // The next list starts with its heading, `install permissions:` say
    if (perm === undefined || line.trimEnd().endsWith(':')) break
    perms.push(perm)
  }
  return perms
}

/** How many ms the device's clock is behind this machine's, a negative number when it is ahead:
 *  the emulator's runs some seconds behind. null when the device does not say its time */
export async function clockBehind(adb: Adb, serial: string): Promise<number | null> {
  const asked = Date.now()
  const said = Number(String(await adb(['-s', serial, 'shell', 'date', '+%s.%N'])).trim())
  if (!Number.isFinite(said) || said <= 0) return null
  return Math.round((asked + Date.now()) / 2 - said * 1000)
}

/** The device's time as a person sees it there (iter-2): its time zone, whether it shows 12 or 24
 *  hours, null for the language's way, and how far its clock is behind this machine's. A field the
 *  device does not say is null; null for all of them when it says none */
export interface DeviceTime {
  timeZone: string | null
  hours: '12' | '24' | null
  behindMs: number | null
}

export async function deviceTime(adb: Adb, serial: string): Promise<DeviceTime | null> {
  const shell = async (...command: string[]) =>
    String(await adb(['-s', serial, 'shell', ...command])).trim()
  const [zone, hours, behindMs] = await Promise.all([
    shell('getprop', 'persist.sys.timezone').catch(() => ''),
    shell('settings', 'get', 'system', 'time_12_24').catch(() => ''),
    clockBehind(adb, serial).catch(() => null),
  ])
  const time: DeviceTime = {
    timeZone: zone === '' ? null : zone,
    hours: hours === '12' || hours === '24' ? hours : null,
    behindMs,
  }
  return time.timeZone === null && time.hours === null && time.behindMs === null ? null : time
}

/** The most lines of the App's log that a failure keeps: the last ones, nearest the failure */
const LOG_LINES = 1000

/** The App's lines of the device's log since `since`, ms since the epoch by the host's clock, the
 *  last LOG_LINES of them. By the App's uid, which every process of it logs under, so that one that
 *  died, as a crash's does, is in it too. The device keeps a clock of its own, the emulator's 19 s
 *  behind the host's, so `since` is moved to it */
export async function appLog(
  adb: Adb,
  serial: string,
  pkg: string,
  since: number,
  /** How many of the last lines: all with Infinity, as a session's close reads them (iter-1) */
  lines = LOG_LINES,
): Promise<string> {
  const shell = (...command: string[]) => adb(['-s', serial, 'shell', ...command])
  // pm lists each package with the App's name in its own: com.example.app.test as well
  const listed = String(await shell('pm', 'list', 'packages', '-U', pkg)).split('\n')
  const uid = listed
    .map((line) => /^package:(\S+) uid:(\d+)/.exec(line.trim()))
    .find((match) => match?.[1] === pkg)?.[2]
  const behind = (await clockBehind(adb, serial)) ?? 0
  const from = ((since - behind) / 1000).toFixed(3)
  const log = String(await adb(['-s', serial, 'logcat', '-d', '-t', from, `--uid=${uid}`]))
  // The last of the split is what follows the final newline: nothing
  return log
    .split('\n')
    .slice(-(lines + 1))
    .join('\n')
}
