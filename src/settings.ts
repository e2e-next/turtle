// Device settings (iter-1): what a case md or an intent asks of the device besides the App, by a
// name that says what it is rather than by a platform's key, so that an md Android and iOS share
// keeps it, and lint knows each one. Set before the App starts, put back as they were after: a run
// for each case, a session as it closes. animations: Android's three animation scales, which its
// accessibility setting "Remove animations" turns to 0 together; timeFormat, its 12 or 24 hours;
// timeZone, its zone, with the automatic one off, which would set it again (qa-pilot-issues).
// On an iOS simulator (ios-logs-locale-settings) each is done as near the App alone as iOS lets:
// timeFormat in the simulator's global defaults, which an App reads as it starts and launch
// arguments do not reach; timeZone as the App's TZ, which its launch takes, the simulator having
// this Mac's zone; animations not at all, which is said: iOS has no setting that turns them off.
// On a real iPhone (ios-real-device) the same, but for timeFormat: no command writes its defaults.
// What each place held is kept outside the device as it is set, and forgotten once put back, so
// that a run or a session stopped before it put them back leaves what doctor finds and device
// restore puts back (doctor-settings-leftover).
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { trustFile } from './ca-trust.ts'
import { type Adb, serialOf } from './engine/android.ts'
import type { Exec } from './engine/ios-app.ts'
import { TurtleError } from './errors.ts'
import { listSessions } from './session/state.ts'

/** Where Android keeps the time zone, which is no settings key: read from its property, set
 *  through the alarm service, as Settings > Date & time does */
const ZONE = 'zone'

/** A setting: the values it takes, a list, or `zone` for an IANA time zone; and what a value
 *  writes on Android, in order, each where, a settings key as namespace/key or ZONE, and what */
interface Setting {
  values: readonly string[] | typeof ZONE
  android: (value: string) => [string, string][]
  /** On an iOS simulator: the global defaults a value writes, each a bool; the App's environment
   *  it launches with; or why iOS has none of it */
  ios:
    | { defaults: (value: string) => [string, boolean][] }
    | { environment: (value: string) => Record<string, string> }
    | { none: string }
}

/** Android's three animation scales, which doctor reads too */
export const SCALES = [
  'animator_duration_scale',
  'transition_animation_scale',
  'window_animation_scale',
]

export const SETTINGS: Record<string, Setting> = {
  animations: {
    values: ['off', 'on'],
    android: (value) => SCALES.map((key) => [`global/${key}`, value === 'off' ? '0' : '1']),
    // Reduce Motion is no setting of this: the App's own animations go on, other ones in its place
    ios: {
      none: 'iOS has no setting that turns animations off; XCUITest waits for them to end',
    },
  },
  timeFormat: {
    values: ['12h', '24h'],
    android: (value) => [['system/time_12_24', value === '12h' ? '12' : '24']],
    // The one forced, the other not, which a simulator in another language may have. A real iPhone's
    // App has it from its launch arguments instead (withHours)
    ios: {
      defaults: (value) =>
        value === '24h'
          ? [
              ['AppleICUForce24HourTime', true],
              ['AppleICUForce12HourTime', false],
            ]
          : [
              ['AppleICUForce12HourTime', true],
              ['AppleICUForce24HourTime', false],
            ],
    },
  },
  timeZone: {
    values: ZONE,
    android: (value) => [
      ['global/auto_time_zone', '0'],
      [ZONE, value],
    ],
    ios: { environment: (value) => ({ TZ: value }) },
  },
}

/** The settings asked for, by name: `{ animations: 'off' }` */
export type Settings = Record<string, string>

/** What each key held before the settings were set, `global/animator_duration_scale` say, and the
 *  zone: null for a key that had no value, which the device reads as its default */
export type Previous = Record<string, string | null>

/** What is wrong with a `settings:` of the front matter */
export type SettingsProblem =
  | { kind: 'map' }
  | { kind: 'name'; name: string; known: string[] }
  | { kind: 'value'; name: string; given: string; values: string[] }
  | { kind: 'zone'; name: string; given: string }

/** What is wrong with a `settings:` of the front matter: not a map, a name turtle does not know, a
 *  value the setting does not take. None for a right one */
export function settingsProblems(value: unknown): SettingsProblem[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return [{ kind: 'map' }]
  return Object.entries(value).flatMap(([name, given]): SettingsProblem[] => {
    const setting = SETTINGS[name]
    if (setting === undefined) return [{ kind: 'name', name, known: Object.keys(SETTINGS) }]
    const value = String(given)
    if (setting.values === ZONE) return isZone(value) ? [] : [{ kind: 'zone', name, given: value }]
    const values = [...setting.values]
    return values.includes(value) ? [] : [{ kind: 'value', name, given: value, values }]
  })
}

/** An IANA time zone, as Android names one: Area/City or UTC, which Intl knows, each part in its
 *  capital. Not an offset, +08:00, which Intl takes and Android does not, nor asia/tokyo, which
 *  Intl takes in any case and Android in this one */
function isZone(value: string): boolean {
  if (!/^[A-Z][A-Za-z0-9_+-]*(\/[A-Z][A-Za-z0-9_+-]*)*$/.test(value)) return false
  try {
    new Intl.DateTimeFormat('en', { timeZone: value })
    return true
  } catch {
    return false
  }
}

/** A problem as English says it, for the errors outside lint */
export function settingsMessage(problem: SettingsProblem): string {
  switch (problem.kind) {
    case 'map':
      return "settings is a map of a setting's name to its value, as animations: off"
    case 'name':
      return `no setting ${problem.name}: turtle knows ${problem.known.join(', ')}`
    case 'value':
      return `${problem.name} takes ${problem.values.join(' or ')}, not ${problem.given}`
    case 'zone':
      return `${problem.name} takes an IANA time zone, as Europe/Paris, not ${problem.given}`
  }
}

const shell = (adb: Adb, serial: string, ...command: string[]) =>
  adb(['-s', serial, 'shell', ...command]).then((out) => String(out).trim())

/** Each place a setting writes, `namespace/key` or ZONE, and the value it writes there */
function writes(settings: Settings): [string, string][] {
  return Object.entries(settings).flatMap(([name, value]) => SETTINGS[name]!.android(value))
}

/** What a place holds: null for none */
async function read(adb: Adb, serial: string, at: string): Promise<string | null> {
  if (at === ZONE) {
    const zone = await shell(adb, serial, 'getprop', 'persist.sys.timezone')
    return zone === '' ? null : zone
  }
  const [namespace, key] = at.split('/') as [string, string]
  const was = await shell(adb, serial, 'settings', 'get', namespace, key)
  return was === 'null' ? null : was
}

/** Writes a value to a place, or, for null, takes the key's away: the zone has always one */
async function write(adb: Adb, serial: string, at: string, value: string | null): Promise<void> {
  if (at === ZONE) {
    if (value !== null) await shell(adb, serial, 'cmd', 'alarm', 'set-timezone', value)
    return
  }
  const [namespace, key] = at.split('/') as [string, string]
  if (value === null) await shell(adb, serial, 'settings', 'delete', namespace, key)
  else await shell(adb, serial, 'settings', 'put', namespace, key, value)
}

/** Who set what is kept: a run's worker by its pid, or `session open`'s; then the session it
 *  opened, by its id and the directory of its turtle.config.ts */
export type Holder = { pid: number } | { session: string; cwd: string }

/** What turtle set on a device, kept outside it as it sets it, till it puts it back */
export interface Kept {
  by: Holder
  /** ISO 8601, as it set them */
  at: string
  /** The settings set, by name */
  settings: Settings
  /** Each place set, in the order set: what it held, null for nothing, and what turtle set; of one
   *  set again (settings-mid-case), what it held before the first, and `before`, what turtle had set
   *  till then, which it holds still where turtle stopped before it wrote the new one */
  places: Record<string, { was: string | null; set: string; before?: string }>
}

/** A device's, by the id mobilecli knows it by: beside proxies.json, what device prepare changed.
 *  One file a device, as the workers of a run set theirs at once */
export function keptFile(id: string): string {
  return join(dirname(trustFile()), 'settings', `${encodeURIComponent(id)}.json`)
}

const isObject = (value: unknown): value is object =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** What turtle keeps of the device: undefined for nothing, or a file turtle did not write */
export function keptSettings(id: string): Kept | undefined {
  try {
    const kept = JSON.parse(readFileSync(keptFile(id), 'utf8')) as Kept
    const valid =
      isObject(kept) &&
      isObject(kept.by) &&
      typeof kept.at === 'string' &&
      isObject(kept.settings) &&
      isObject(kept.places)
    return valid ? kept : undefined
  } catch {
    return undefined
  }
}

/** Whole or not at all, for the doctor that reads it meanwhile. It fails nothing, as recordSeen
 *  does not: a directory a sandbox keeps turtle out of, and nothing is kept, as before turtle kept
 *  them (review 1) */
function keep(id: string, kept: Kept): void {
  try {
    const file = keptFile(id)
    mkdirSync(dirname(file), { recursive: true })
    const temporary = `${file}.${process.pid}`
    writeFileSync(temporary, `${JSON.stringify(kept, null, 2)}\n`)
    renameSync(temporary, file)
  } catch {
    // Nothing kept: what is left, doctor cannot tell of
  }
}

const same = (a: Holder, b: Holder) => JSON.stringify(a) === JSON.stringify(b)

/** What turtle keeps of the device, where `by` keeps it */
export function keptBy(id: string, by: Holder): Kept | undefined {
  const kept = keptSettings(id)
  return kept !== undefined && same(kept.by, by) ? kept : undefined
}

/** Forgets what is kept of the device, where `by` keeps it: another's stays */
export function forgetSettings(id: string, by: Holder): void {
  const kept = keptSettings(id)
  if (kept === undefined || !same(kept.by, by)) return
  try {
    rmSync(keptFile(id), { force: true })
  } catch {
    // Left: device restore finds the places put back, and forgets them
  }
}

/** Hands what `from` keeps of the device over to `to`: session open's process to its session */
export function handSettings(id: string, from: Holder, to: Holder): void {
  const kept = keptSettings(id)
  if (kept !== undefined && same(kept.by, from)) keep(id, { ...kept, by: to })
}

/** When a process started, ms since the epoch, as ps says it: undefined where it cannot */
function startOf(pid: number): number | undefined {
  const ps = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], {
    encoding: 'utf8',
    env: { ...process.env, LC_ALL: 'C' },
  })
  const at = Date.parse(ps.stdout?.trim() ?? '')
  return Number.isNaN(at) ? undefined : at
}

/** Who holds what is kept, as it says it: a turtle running now, other than this one, which puts
 *  them back as it is done, or a session open still. Undefined for one stopped before it put them
 *  back, whose settings are left on the device. A pid the system gave another process since, one
 *  that started after they were set, holds nothing (review 3) */
export function holderOf({ by, at }: Pick<Kept, 'by' | 'at'>): string | undefined {
  if ('pid' in by) {
    if (by.pid === process.pid) return undefined
    try {
      process.kill(by.pid, 0)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EPERM') return undefined
    }
    // ps says the second it started: within it is the one that set them
    const started = startOf(by.pid)
    if (started !== undefined && started > Date.parse(at) + 1000) return undefined
    return `the turtle running now as pid ${by.pid}`
  }
  let open: boolean
  try {
    open = listSessions(by.cwd).some(({ id, closedAt }) => id === by.session && closedAt === null)
  } catch {
    // A session.json caught as it is written: one of the directory's is in use (review 6)
    return `a session in ${by.cwd}, whose state turtle cannot read now`
  }
  return open ? `session ${by.session}, open in ${by.cwd}` : undefined
}

/** A place as a person reads it: a simulator's global default by its key */
export const placeName = (at: string) =>
  at === ZONE ? 'the time zone' : at.startsWith(IOS) ? at.slice(IOS.length) : at

/** Each place put back, with what it held and holds now */
export type PutBack = { at: string; was: string | null; now: string | null; changed: boolean }[]

/** Each place that holds what turtle set still put back, the last set first; one changed since is
 *  left. A zone the device had none of, Android takes none of back (review 5) */
async function putBack(
  { places }: Kept,
  read: (at: string) => Promise<string | null>,
  write: (at: string, was: string | null) => Promise<void>,
): Promise<PutBack> {
  const done = []
  for (const [at, { was, set, before }] of Object.entries(places).reverse()) {
    const now = await read(at)
    const back = (now === set || now === before) && !(at === ZONE && was === null)
    if (back) await write(at, was)
    done.push(
      back ? { at, was: now, now: was, changed: true } : { at, was: now, now, changed: false },
    )
  }
  return done
}

/** Puts back what a run or a session left on the device, as kept, as restoreSettings does */
export const putBackSettings = (adb: Adb, serial: string, kept: Kept): Promise<PutBack> =>
  putBack(
    kept,
    (at) => read(adb, serial, at),
    (at, was) => write(adb, serial, at, was),
  )

/** Whom the settings set on a device are kept for: the device by its id, and who sets them. With
 *  `more`, they go on from those the holder has set already (settings-mid-case), which it says
 *  itself: what is kept as its own may be what its last case could not put back */
interface Keeping {
  id: string
  by: Holder
  more?: true
}

/** What a run or a session stopped before left on the device put back, as device restore would,
 *  and forgotten, where no turtle holds it now; `held` says who does, which leaves it. `own` is
 *  what the holder keeps and goes on from, left as it is */
async function leftBefore(
  keeping: Keeping | undefined,
  back: (kept: Kept) => Promise<PutBack>,
): Promise<{ held?: string; own?: Kept }> {
  const left = keeping && keptSettings(keeping.id)
  if (left === undefined) return {}
  if (keeping!.more && same(left.by, keeping!.by)) return { own: left }
  const held = holderOf(left)
  if (held !== undefined) return { held }
  await back(left)
  forgetSettings(keeping!.id, left.by)
  return {}
}

/** Two turtles setting one device's settings: the one that ends first puts back what it read, and
 *  the other puts back the first one's, its own read of the device, which no one keeps then. The
 *  second refuses, as each would run its case in the other's settings besides */
function refuse(id: string, held: string): never {
  throw new TurtleError(
    'DEVICE_NOT_READY',
    `device ${id} has settings set by ${held}, which puts them back as it ends: two turtles cannot set one device's settings at once`,
    { hint: 'wait for that run to end or close that session, or use another device' },
  )
}

/** What is kept as settings are set, with no place yet, or, from the holder's `own`, its places */
const keptOf = ({ by }: Keeping, settings: Settings, own: Kept | undefined): Kept => ({
  by,
  at: own?.at ?? new Date().toISOString(),
  settings: { ...own?.settings, ...settings },
  places: { ...own?.places },
})

/** Keeps a place before it changes: a turtle stopped between the two leaves nothing unkept. What it
 *  held before the first time its holder set it stays */
function keepPlace(id: string, kept: Kept, at: string, was: string | null, set: string): void {
  const own = kept.places[at]
  kept.places[at] = own === undefined ? { was, set } : { was: own.was, set, before: own.set }
  keep(id, kept)
}

/** Puts back by `back` what a call that fails has set so far, before the failure is said (review
 *  4): what is kept is then what was before the call, the holder's `own` or nothing. The device may
 *  not take that either, which leaves the failure as it was, and them kept */
async function undo(
  keeping: Keeping | undefined,
  own: Kept | undefined,
  back: (kept: Keeping | undefined) => Promise<void>,
): Promise<void> {
  try {
    await back(own ? undefined : keeping)
    if (own) keep(keeping!.id, own)
  } catch {
    // Kept still
  }
}

/** Sets the settings on the device, each place read first: what they held, for restoreSettings.
 *  With `keeping`, kept outside the device as it goes, the device by its id, for the holder to
 *  forget once put back; what a run or a session stopped before left there is put back first, as
 *  device restore would, and the device then read as it was before that one. What another turtle
 *  holds now it refuses, writing nothing (settings-two-turtles-one-device). With `more`, over those
 *  the holder has set already, which stay: what is kept has the places of both, and a call that
 *  fails undoes itself alone (settings-mid-case) */
export async function applySettings(
  adb: Adb,
  serial: string,
  settings: Settings,
  keeping?: Keeping,
): Promise<Previous> {
  const { held, own } = await leftBefore(keeping, (left) => putBackSettings(adb, serial, left))
  if (held !== undefined) refuse(keeping!.id, held)
  const kept = keeping && keptOf(keeping, settings, own)
  const previous: Previous = {}
  try {
    for (const [at, value] of writes(settings)) {
      previous[at] = await read(adb, serial, at)
      if (kept) keepPlace(keeping!.id, kept, at, previous[at], value)
      await write(adb, serial, at, value)
      // A zone the device does not know leaves its own: the case would run in it, and say nothing
      const now = at === ZONE ? await read(adb, serial, at) : value
      if (now !== value) {
        throw new TurtleError(
          'CONFIG_INVALID',
          `the device did not take timeZone: ${value}: its zone is ${now ?? 'none'}`,
          { hint: 'timeZone takes an IANA zone the device knows, as Settings > Date & time lists' },
        )
      }
    }
  } catch (error) {
    await undo(keeping, own, (kept) => restoreSettings(adb, serial, previous, kept))
    throw error
  }
  return previous
}

/** Whom what is put back was kept for. `rest` is what a session set as it opened, where what it
 *  changed since goes back alone: that stays set, and kept (settings-mid-case) */
interface KeptFor {
  id: string
  by: Holder
  rest?: { applied: Settings; previous: Previous }
}

/** Takes the places put back out of what their holder keeps of the device, and forgets it with none
 *  left: a place it set and was stopped before it said so stays, for doctor and device restore. One
 *  of `rest` stays too, holding what it was put back to */
function forgetPlaces(previous: Previous, { id, by, rest }: KeptFor): void {
  const kept = keptBy(id, by)
  if (kept === undefined) return
  const places = { ...kept.places }
  for (const [at, set] of Object.entries(previous)) {
    const place = places[at]
    const stays = rest !== undefined && Object.hasOwn(rest.previous, at)
    if (place && stays && set !== null) places[at] = { was: place.was, set }
    else delete places[at]
  }
  if (Object.keys(places).length === 0) forgetSettings(id, by)
  else keep(id, { ...kept, ...(rest && { settings: rest.applied }), places })
}

/** Puts the places back as they were, the last set first: the zone while the automatic one is off
 *  still, which may not take a zone once on. A key that had no value loses the one set. With
 *  `kept`, what its holder keeps of them is forgotten once they are all back */
export async function restoreSettings(
  adb: Adb,
  serial: string,
  previous: Previous,
  kept?: KeptFor,
): Promise<void> {
  for (const [at, was] of Object.entries(previous).reverse()) await write(adb, serial, at, was)
  if (kept) forgetPlaces(previous, kept)
}

/** Whether any of the animation scales is 0: a run or a session stopped before it put them back */
export async function animationsOff(adb: Adb, serial: string): Promise<boolean> {
  for (const key of SCALES) {
    if ((await shell(adb, serial, 'settings', 'get', 'global', key)) === '0') return true
  }
  return false
}

/** Where Previous keeps a global default of an iOS simulator's */
const IOS = 'ios/'

/** What `simctl spawn defaults` runs on the simulator */
const defaults = (run: Exec, udid: string, ...args: string[]) =>
  run('xcrun', ['simctl', 'spawn', udid, 'defaults', ...args])

/** A global default of the simulator, as defaults reads a bool, 1 or 0: null where it has none,
 *  which defaults says by failing so. Any other failure, a simulator shutting down, is thrown: read
 *  as none, device restore would take what turtle left for the person's and forget it (review) */
async function readGlobal(run: Exec, udid: string, key: string): Promise<string | null> {
  return defaults(run, udid, 'read', '-g', key).then(
    (value) => value.trim(),
    (error: unknown) => {
      if (/does not exist/.test(String((error as Error).message))) return null
      throw error
    },
  )
}

/** Writes a bool of the global defaults, or takes the key away for null */
async function writeGlobal(run: Exec, udid: string, key: string, was: string | null) {
  if (was === null) await defaults(run, udid, 'delete', '-g', key)
  else await defaults(run, udid, 'write', '-g', key, '-bool', was === '0' ? 'NO' : 'YES')
}

/** Puts back what a run or a session left on the simulator, as kept, as restoreIosSettings does:
 *  its global defaults, which outlast the App (doctor-settings-leftover) */
export const putBackIosSettings = (run: Exec, udid: string, kept: Kept): Promise<PutBack> =>
  putBack(
    kept,
    (at) => readGlobal(run, udid, at.slice(IOS.length)),
    (at, was) => writeGlobal(run, udid, at.slice(IOS.length), was),
  )

/** The settings that stay on the simulator: timeZone is the App's, and iOS has no animations */
const lastingOnIos = (settings: Settings): Settings =>
  Object.fromEntries(Object.entries(settings).filter(([name]) => 'defaults' in SETTINGS[name]!.ios))

/** Sets the settings that are the simulator's global defaults, each key read first: what they
 *  held, for restoreIosSettings. An App reads them as it starts, so before the launch. With
 *  `keeping`, kept outside the simulator as applySettings keeps Android's, refused where another
 *  turtle holds them, and with `more` set over the holder's */
export async function applyIosSettings(
  run: Exec,
  udid: string,
  settings: Settings,
  keeping?: Keeping,
): Promise<Previous> {
  const { held, own } = await leftBefore(keeping, (left) => putBackIosSettings(run, udid, left))
  const lasting = lastingOnIos(settings)
  // A case that sets nothing on the simulator, a timeZone alone, changes nothing another holds
  if (held !== undefined && Object.keys(lasting).length > 0) refuse(keeping!.id, held)
  const kept = keeping && keptOf(keeping, lasting, own)
  const previous: Previous = {}
  try {
    for (const [name, value] of Object.entries(lasting)) {
      const { ios } = SETTINGS[name]!
      if (!('defaults' in ios)) continue
      for (const [key, on] of ios.defaults(value)) {
        const at = `${IOS}${key}`
        previous[at] = await readGlobal(run, udid, key)
        if (kept) keepPlace(keeping!.id, kept, at, previous[at], on ? '1' : '0')
        await writeGlobal(run, udid, key, on ? '1' : '0')
      }
    }
  } catch (error) {
    await undo(keeping, own, (kept) => restoreIosSettings(run, udid, previous, kept))
    throw error
  }
  return previous
}

/** Puts the simulator's global defaults back as they were, the last set first. With `kept`, what
 *  its holder keeps of them is forgotten once they are all back */
export async function restoreIosSettings(
  run: Exec,
  udid: string,
  previous: Previous,
  kept?: KeptFor,
): Promise<void> {
  for (const [at, was] of Object.entries(previous).reverse()) {
    if (at.startsWith(IOS)) await writeGlobal(run, udid, at.slice(IOS.length), was)
  }
  if (kept === undefined) return
  const { rest } = kept
  forgetPlaces(previous, {
    ...kept,
    ...(rest && { rest: { ...rest, applied: lastingOnIos(rest.applied) } }),
  })
}

/** On a real iPhone timeFormat is the App's own, in the locale its launch takes (withHours), as no
 *  command sets the phone's: without a locale to put it in, USAGE, before anything is set
 *  (ios-real-device) */
export function needLocale(settings: Settings, locale: boolean): void {
  if (locale || settings.timeFormat === undefined) return
  throw new TurtleError(
    'USAGE',
    'timeFormat on a real iPhone takes a project with a locale: the App has its hours from the ' +
      'locale turtle launches it in',
    {
      hint: "Give the project in turtle.config.ts the locale its cases are in, locale: 'en-US' say",
      data: { setting: 'timeFormat' },
    },
  )
}

/** The App's environment the settings ask for, which its launch on iOS takes */
export function iosLaunchEnvironment(settings: Settings): Record<string, string> {
  return Object.assign(
    {},
    ...Object.entries(settings).map(([name, value]) => {
      const { ios } = SETTINGS[name]!
      return 'environment' in ios ? ios.environment(value) : {}
    }),
  ) as Record<string, string>
}

/** Each setting iOS has none of, said with why: a case that asks for it runs without it */
export function notSetOnIos(settings: Settings): string[] {
  return Object.entries(settings).flatMap(([name, value]) => {
    const { ios } = SETTINGS[name]!
    return 'none' in ios
      ? [`${name}: ${value} is not set on iOS, which ${ios.none.replace(/^iOS /, '')}`]
      : []
  })
}

/** The settings iOS has, which a session says it set: notSetOnIos() says the rest */
export function setOnIos(settings: Settings): Settings {
  return Object.fromEntries(
    Object.entries(settings).filter(([name]) => !('none' in SETTINGS[name]!.ios)),
  )
}

/** The device a case's settings go on, by its id, and what reaches it */
export interface CaseDevice {
  id: string
  platform: 'android' | 'ios'
  /** On iOS: a simulator, not a real iPhone, which is no simulator's defaults to keep */
  simulator: boolean
  /** The project's, which timeFormat takes on a real iPhone */
  locale?: string
  adb: Adb
  exec: Exec
}

/** A case's settings (settings-mid-case): those of its settings: and those its steps set */
export interface CaseSettings {
  /** Sets these over the ones set before */
  set(settings: Settings): Promise<void>
  /** Those the device has so far, by name, the session's of a run in one among them: on iOS the App
   *  launches in their time zone */
  readonly applied: Settings
  /** Puts all of them back, as the case ends */
  restore(): Promise<void>
}

/** What each place held before any of its holder's settings: what was read first stays, and a place
 *  read since comes after */
export const heldFirst = (before: Previous, since: Previous): Previous => ({
  ...before,
  ...since,
  ...before,
})

/** A case's settings, kept by this process: each place goes back to what it held as the case first
 *  set it, whether its settings: did or a step */
export function caseSettings(device: CaseDevice): CaseSettings {
  const { id, platform, simulator, locale, adb, exec } = device
  const by = { pid: process.pid }
  // A real iPhone's are all the App's own, at its launch: nothing is set on it, and nothing kept
  const phone = platform === 'ios' && !simulator
  const kept = phone ? undefined : { id, by }
  let applied: Settings = {}
  let previous: Previous = {}
  let under: Promise<void> = Promise.resolve()
  const set = async (settings: Settings) => {
    if (phone) {
      needLocale(settings, locale !== undefined)
      applied = { ...applied, ...settings }
      return
    }
    const more = Object.keys(applied).length > 0
    const keeping = kept && { ...kept, ...(more && { more }) }
    const held =
      platform === 'ios'
        ? await applyIosSettings(exec, id, settings, keeping)
        : await applySettings(adb, await serialOf(adb, id), settings, keeping)
    applied = { ...applied, ...settings }
    previous = heldFirst(previous, held)
  }
  return {
    // One after the other, whether a step awaits it or not: each goes on from what the last left
    set: (settings) => (under = under.catch(() => {}).then(() => set(settings))),
    get applied() {
      return applied
    },
    async restore() {
      // One a step the case's timeout cut short has under way: it ends first, and goes back too
      await under.catch(() => {})
      if (Object.keys(applied).length === 0) return
      if (platform === 'ios') await restoreIosSettings(exec, id, previous, kept)
      else await restoreSettings(adb, await serialOf(adb, id), previous, kept)
    },
  }
}
