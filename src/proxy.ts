// The proxy of an Android device (net-no-app-change): a run and a session set it as they start, to
// the device's own tunnel, and put it back as they end, so that a device no turtle is using keeps
// its own network, its tunnel stopped or its cable out. It is the global http_proxy: an emulator's
// 10.0.2.2, its way to this machine; a phone's 127.0.0.1, which adb reverse forwards to the
// tunnel's port on this machine. What each held before is kept outside the device before it
// changes, with who holds the device: the runs and the sessions of one project want the same proxy
// and share it, and the last of them to end puts it back. One stopped before it did leaves what the
// next run or session puts back first, doctor names and device restore puts back. So does a device
// prepare of before, which set the proxy for good, in proxies.json. A phone taken off its cable
// before any of them has no turtle to put it back: it does so itself (proxy-never-left).
// An iOS simulator shares this Mac's network and has no proxy to set: each launch turtle makes of
// the App takes its tunnel's, in the App's process alone, with nothing left to put back. So does one
// on a real iPhone, over its cable, for an App that reads it (ios-real-device).
import {
  mkdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { trustFile } from './ca-trust.ts'
import type { NetConfig } from './config.ts'
import { type Adb, reverseOf, route } from './engine/android.ts'
import type { Exec, LaunchWith } from './engine/ios-app.ts'
import { macAddress } from './engine/ios-device.ts'
import { proxyLibrary } from './engine/ios-net.ts'
import { TurtleError } from './errors.ts'
import { ensureForward, forwardHere, watchAddress } from './forward.ts'
import { deviceTunnel, type Health, PROXY_ARGUMENT, tunnelHealth } from './net.ts'
import { type Holder, holderOf, type PutBack } from './settings.ts'

/** Where the proxy is: the global setting */
const PROXY = 'global/http_proxy'
/** And the device's port adb reverse forwards, by its number */
const REVERSE = 'reverse/'

/** Each place turtle changed, in the order it did: what it held, null for nothing, and what turtle
 *  set */
type Places = Record<string, { was: string | null; set: string }>

/** What turtle set on a device, and who uses it: the last of them puts it back. No holder is what
 *  could not be put back */
interface Held {
  holders: { by: Holder; at: string }[]
  places: Places
}

/** The device, by the id mobilecli knows it by and adb's serial */
export interface Device {
  id: string
  serial: string
}

/** What device prepare changed on a device, by its id: on an iOS simulator, the fingerprint of the
 *  CA it installed, which it did not trust before (ios-net-simulator). The proxy and the port adb
 *  reverse forwarded are of a device prepare before runs and sessions set them
 *  (device-proxy-keep-restore) */
interface Changed {
  proxy?: { was: string; set: string }
  /** By the device's port adb reverse forwards */
  reverse?: Record<string, { was: number | null; set: number }>
  /** Each CA it installed: tunnel's, as it was then */
  cas?: string[]
}

/** The file of what device prepare changed: beside the one of what turtle saw devices decrypt */
export function proxiesFile(): string {
  return join(dirname(trustFile()), 'proxies.json')
}

export function prepared(): Record<string, Changed> {
  try {
    const read = JSON.parse(readFileSync(proxiesFile(), 'utf8')) as unknown
    return typeof read === 'object' && read !== null && !Array.isArray(read)
      ? (read as Record<string, Changed>)
      : {}
  } catch {
    return {}
  }
}

/** Whole or not at all, as devices.json is written */
function write(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}`
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`)
  renameSync(temporary, file)
}

export const writePrepared = (all: Record<string, Changed>): void => write(proxiesFile(), all)

/** A device's record: one file a device, as two runs may write theirs at once */
export function heldFile(id: string): string {
  return join(dirname(trustFile()), 'proxy', `${encodeURIComponent(id)}.json`)
}

/** What is kept of the device: undefined for nothing, or a file turtle did not write */
function heldOn(id: string): Held | undefined {
  try {
    const held = JSON.parse(readFileSync(heldFile(id), 'utf8')) as Held
    return Array.isArray(held.holders) && typeof held.places === 'object' && held.places !== null
      ? held
      : undefined
  } catch {
    return undefined
  }
}

/** How long one waits for another to be done with a device's proxy, which takes a second */
const WAIT = 15_000

/** `work` on the device's proxy and its record, with no other turtle at either: one that starts as
 *  another ends would take for its own the proxy that one is putting back, and lose it. The others
 *  wait. Who is at it is a link beside the record, made whole or not at all, its target no file but
 *  the pid and the time; one that stopped before it was done keeps no one waiting. Where turtle can
 *  write none it goes on without, as it can keep nothing there either */
async function alone<T>(id: string, work: () => Promise<T>): Promise<T> {
  const lock = `${heldFile(id)}.lock`
  const until = Date.now() + WAIT
  for (;;) {
    try {
      mkdirSync(dirname(lock), { recursive: true })
      symlinkSync(`${process.pid} ${new Date().toISOString()}`, lock)
      break
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') return work()
    }
    try {
      const [pid, at] = readlinkSync(lock).split(' ')
      const by = { pid: Number(pid) }
      if (by.pid !== process.pid && holderOf({ by, at: at! }) === undefined) unlinkSync(lock)
    } catch {
      // Done between the two
    }
    if (Date.now() > until) {
      throw new TurtleError(
        'DEVICE_NOT_READY',
        `another turtle has been at device ${id}'s proxy for ${WAIT / 1000} s, and is not done`,
        { hint: `adb may not answer it: end it, or where none runs remove ${lock}` },
      )
    }
    await sleep(50)
  }
  try {
    return await work()
  } finally {
    // rmSync leaves a link to no file where it is
    unlinkSync(lock)
  }
}

const same = (a: Holder, b: Holder) => JSON.stringify(a) === JSON.stringify(b)

/** Who holds the device's proxy now, each as a person reads it: none where it is as its own, or
 *  left by one that stopped */
export function proxyHolders(id: string): string[] {
  return (heldOn(id)?.holders ?? []).flatMap((each) => holderOf(each) ?? [])
}

/** Whose what is left is, where it is not a device prepare's of before */
export const RUN_OR_SESSION = 'a run or a session'

/** What is left on the device that no turtle puts back: a run's or a session's that stopped, or a
 *  device prepare's of before. Each with its places, who set them, and how to forget one put back;
 *  the last to set first */
function leftOn(id: string): { whose: string; places: Places; forget: (at: string) => void }[] {
  const left = []
  const change = prepared()[id]
  if (change?.proxy !== undefined || change?.reverse !== undefined) {
    const places: Places = {}
    for (const [port, { was, set }] of Object.entries(change.reverse ?? {})) {
      places[REVERSE + port] = { was: was === null ? null : String(was), set: String(set) }
    }
    if (change.proxy !== undefined) places[PROXY] = change.proxy
    const forget = (at: string) => {
      // As the file is now: it is every device's, and another turtle may have written it since
      const all = prepared()
      const change = all[id] ?? {}
      if (at === PROXY) delete change.proxy
      else delete change.reverse?.[at.slice(REVERSE.length)]
      if (Object.keys(change.reverse ?? {}).length === 0) delete change.reverse
      if (Object.keys(change).length === 0) delete all[id]
      writePrepared(all)
    }
    left.push({ whose: 'device prepare', places, forget })
  }
  const held = heldOn(id)
  if (held !== undefined && proxyHolders(id).length === 0) {
    const { places } = held
    left.push({ whose: RUN_OR_SESSION, places, forget: forgetting(id, places) })
  }
  return left
}

/** Forgets a place of the device's record, and the record with the last one */
function forgetting(id: string, places: Places): (at: string) => void {
  return (at) => {
    delete places[at]
    if (Object.keys(places).length === 0) rmSync(heldFile(id), { force: true })
    else write(heldFile(id), { holders: [], places } satisfies Held)
  }
}

/** What is left on the device, for doctor to say: who set it, and the proxy, or the port of adb
 *  reverse where the proxy is back; undefined for nothing */
export function proxyLeft(id: string): { whose: string; set: string } | undefined {
  const [left] = leftOn(id)
  if (left === undefined) return undefined
  const { whose, places } = left
  const ports = Object.keys(places).map((at) => at.slice(REVERSE.length))
  return { whose, set: places[PROXY]?.set ?? `adb reverse of port ${ports.join(', ')}` }
}

/** The same as the device holds it now, for doctor: undefined too for one the phone has put back
 *  itself since, or a person changed. Whatever the device does not say is as turtle kept it */
export async function proxyLeftOn(
  adb: Adb,
  { id, serial }: Device,
): Promise<{ whose: string; set: string } | undefined> {
  for (const { places } of leftOn(id)) {
    for (const [at, { set }] of Object.entries(places)) {
      if ((await read(adb, serial, at).catch(() => set)) === set) return proxyLeft(id)
    }
  }
  return undefined
}

const none = (proxy: string) => ['null', ''].includes(proxy)

/** What a place holds: null for none */
async function read(adb: Adb, serial: string, at: string): Promise<string | null> {
  if (at !== PROXY) {
    const to = await reverseOf(adb, serial, Number(at.slice(REVERSE.length)))
    return to === null ? null : String(to)
  }
  const get = ['-s', serial, 'shell', 'settings', 'get', 'global', 'http_proxy']
  return String(await adb(get)).trim()
}

async function set(adb: Adb, serial: string, at: string, value: string | null): Promise<void> {
  if (at === PROXY) {
    await adb(['-s', serial, 'shell', 'settings', 'put', 'global', 'http_proxy', value ?? ':0'])
    return
  }
  const port = `tcp:${at.slice(REVERSE.length)}`
  await adb(
    value === null
      ? ['-s', serial, 'reverse', '--remove', port]
      : ['-s', serial, 'reverse', port, `tcp:${value}`],
  )
}

/** What the proxy goes back to, as a phone that was off its cable has put it back itself */
const own = (was: string | null) => (none(was ?? '') ? ':0' : was!)

/** How often a phone looks whether its cable is there, in seconds, and how many times it is not
 *  before the phone puts its proxy back: adb started again, or a cable that slipped, is there again
 *  sooner */
const [LOOK, GONE] = [5, 3]

/** What a phone runs by itself from when turtle sets its proxy, 127.0.0.1 at `port`, till that is
 *  not its proxy any more (proxy-never-left). adbd listens at `port` for as long as adb reverse
 *  forwards it, which ends with the cable: from then on the proxy leads nowhere, the phone has no
 *  network, and no turtle reaches it to put `was` back, whether a run was killed, a session is open
 *  still or this Mac is off. So the phone does. Where it never saw adbd listen, it cannot tell, and
 *  changes nothing. In a session of its own, as adb ends what its shell started */
export function phoneWatch(port: number, was: string): string {
  const listening = `:${port.toString(16).toUpperCase().padStart(4, '0')} 0+:0000 0A `
  const watch = [
    'n=; while :; do',
    'p=$(settings get global http_proxy);',
    `[ -z "$p" ] || [ "$p" = 127.0.0.1:${port} ] || exit 0;`,
    `if grep -qE "${listening}" /proc/net/tcp /proc/net/tcp6; then n=0;`,
    `elif [ -n "$n" ]; then n=$((n+1)); [ $n -lt ${GONE} ] || settings put global http_proxy ${was}; fi;`,
    `sleep ${LOOK}; done`,
  ].join(' ')
  return `setsid sh -c '${watch}' </dev/null >/dev/null 2>&1 &`
}

/** Has the phone look after the proxy turtle set on it: nothing for an emulator, which has no
 *  cable. One that cannot keeps the proxy as it did before: the run or the session puts it back */
async function watched(adb: Adb, serial: string, places: Places): Promise<void> {
  const proxy = places[PROXY]
  const port = /^127\.0\.0\.1:(\d+)$/.exec(proxy?.set ?? '')?.[1]
  const was = own(proxy?.was ?? null)
  // It goes in a command of the phone's shell: a host and a port, and nothing else
  if (port === undefined || !/^[\w.:[\]-]+$/.test(was)) return
  await adb(['-s', serial, 'shell', phoneWatch(Number(port), was)]).catch(() => {})
}

/** What a run and a session say where renewProxy() set the proxy again */
export const CABLE_WAS_OUT =
  "the phone's cable was out, and the phone put its own proxy back: what the App asked since went " +
  "to its real backend. The proxy is tunnel's again"

/** For a run or a session that holds a phone's proxy, before it goes on: the phone's cable was out,
 *  and adb forwards its port no more. It is forwarded again, and the proxy the phone has put back
 *  since is tunnel's again: true for that, as the App's requests went to its real backend
 *  meanwhile. A person's proxy is left */
export async function renewProxy(adb: Adb, { id, serial }: Device): Promise<boolean> {
  const port = /^127\.0\.0\.1:(\d+)$/.exec(heldOn(id)?.places[PROXY]?.set ?? '')?.[1]
  if (port === undefined || proxyHolders(id).length === 0) return false
  if ((await read(adb, serial, REVERSE + port)) !== null) return false
  return alone(id, async () => {
    const places = heldOn(id)?.places
    const proxy = places?.[PROXY]
    if (places === undefined || proxy?.set !== `127.0.0.1:${port}`) return false
    const now = await read(adb, serial, PROXY)
    const back = now === own(proxy.was)
    if (!back && now !== proxy.set) return false
    await set(adb, serial, REVERSE + port, port)
    if (!back) return false
    await set(adb, serial, PROXY, proxy.set)
    await watched(adb, serial, places)
    return true
  })
}

/** Puts back each place that holds what turtle set still, the last set first; one changed since is
 *  the person's, and left, and so is one `inUse`; one the phone has put back itself is done. Each is
 *  forgotten as it goes: a failure after leaves the rest to do again */
async function putBack(
  adb: Adb,
  serial: string,
  places: Places,
  forget: (at: string) => void,
  inUse: (at: string) => Promise<boolean> = async () => false,
): Promise<PutBack> {
  const done: PutBack = []
  for (const [at, { was, set: ours }] of Object.entries(places).reverse()) {
    const now = await read(adb, serial, at)
    const back = at === PROXY ? own(was) : was
    if (now === ours && !(await inUse(at))) {
      await set(adb, serial, at, back)
      done.push({ at, was: now, now: back, changed: true })
    } else if (now !== back) done.push({ at, was: now, now, changed: false })
    forget(at)
  }
  return done
}

/** A place put back, or left, as device restore says it */
export interface Restored {
  /** The device's port adb reverse forwards; none for the proxy */
  port?: number
  was: string | null
  now: string | null
  changed: boolean
  /** Who set it, and what */
  whose: string
  set: string
}

/** Puts back what is left on the device that no turtle puts back, and forgets it */
export const putBackLeft = (adb: Adb, device: Device): Promise<Restored[]> =>
  alone(device.id, () => backLeft(adb, device))

async function backLeft(adb: Adb, { id, serial }: Device): Promise<Restored[]> {
  const restored: Restored[] = []
  for (const { whose, places, forget } of leftOn(id)) {
    const kept = { ...places }
    // A port prepare forwarded for a proxy the person set: without it the device has no network
    const inUse = async (at: string) => {
      if (whose !== 'device prepare' || at === PROXY) return false
      const { proxy } = await route(adb, serial, { own: Number(kept[at]!.set), lanIps: [] })
      const port = at.slice(REVERSE.length)
      return proxy === `127.0.0.1:${port}` || proxy === `localhost:${port}`
    }
    for (const { at, ...each } of await putBack(adb, serial, places, forget, inUse)) {
      const port = at === PROXY ? {} : { port: Number(at.slice(REVERSE.length)) }
      restored.push({ ...port, ...each, whose, set: kept[at]!.set })
    }
  }
  return restored
}

/** Keeps the device's record. It fails what would change the device: a proxy with nothing kept of
 *  what it was, no one could put back */
function keep(id: string, held: Held): void {
  try {
    write(heldFile(id), held)
  } catch (error) {
    throw new TurtleError(
      'DEVICE_NOT_READY',
      `turtle cannot keep what ${id}'s proxy was before it sets its own: ${(error as Error).message}`,
      { hint: 'let turtle write in ~/.config/turtle, which a sandbox may keep it out of' },
    )
  }
}

/** Points the device's proxy at its own tunnel, by its `health`, for `by`, who lets go of it with
 *  releaseProxy. What one stopped before left there is put back first. A proxy the person set that
 *  reaches the tunnel already is left as it is, and not kept; any other is put back after. One
 *  another turtle holds, at another tunnel, is DEVICE_NOT_READY */
export const holdProxy = (adb: Adb, device: Device, health: Health, by: Holder): Promise<void> =>
  alone(device.id, () => hold(adb, device, health, by))

async function hold(
  adb: Adb,
  device: Device,
  { proxy: { port, lan_ips: lanIps } }: Health,
  by: Holder,
): Promise<void> {
  const { id, serial } = device
  await backLeft(adb, device)
  const emulator = serial.startsWith('emulator-')
  const ours = emulator ? `10.0.2.2:${port}` : `127.0.0.1:${port}`
  // adb reverse first: the proxy sends to nowhere without it
  const wanted: [string, string][] = [
    ...(emulator ? [] : [[REVERSE + port, String(port)] as [string, string]]),
    [PROXY, ours],
  ]
  const me = { by, at: new Date().toISOString() }
  const { global, proxy, via } = await route(adb, serial, { own: port, lanIps })
  const held = heldOn(id)
  if (held !== undefined && global === ours) {
    const holders = held.holders.filter((each) => holderOf(each) !== undefined)
    keep(id, { ...held, holders: [...holders, me] })
    // adb forwards the port no more after the cable was out, the proxy still there
    if (!emulator && via !== 'reverse') await set(adb, serial, REVERSE + port, String(port))
    return
  }
  if (via === 'emulator' || via === 'lan' || via === 'reverse') return
  if (held !== undefined) {
    throw new TurtleError(
      'DEVICE_NOT_READY',
      `device ${id}'s proxy is held by ${proxyHolders(id).join(', and by ')}, which puts it back ` +
        `as it ends: it is ${proxy || 'none'} now, another project's tunnel or this one's before ` +
        `it was started again, and the device's own is at port ${port} now`,
      { hint: 'wait for that run to end or close that session, or use another device' },
    )
  }
  // Kept before the device changes: a turtle stopped between the two leaves nothing unkept
  const places: Places = {}
  for (const [at, value] of wanted) {
    const was = at === PROXY ? global : await read(adb, serial, at)
    if (was !== value) places[at] = { was, set: value }
  }
  keep(id, { holders: [me], places })
  try {
    for (const [at, { set: value }] of Object.entries(places)) await set(adb, serial, at, value)
    await watched(adb, serial, places)
  } catch (error) {
    // The failure is the one said: a device that does not take this either keeps it, as left
    await release(adb, device, by).catch(() => {})
    throw error
  }
}

/** `by` is done with the device: its proxy goes back as it was, but where another holds it still,
 *  whose end does that. What was put back, or left as a person changed it since; none where `by`
 *  held nothing or another holds it. A device that does not answer keeps it, as left by one that
 *  stopped */
export const releaseProxy = async (adb: Adb, device: Device, by: Holder): Promise<PutBack> =>
  holds(device.id, by) ? alone(device.id, () => release(adb, device, by)) : []

const holds = (id: string, by: Holder) =>
  heldOn(id)?.holders.some((each) => same(each.by, by)) ?? false

async function release(adb: Adb, { id, serial }: Device, by: Holder): Promise<PutBack> {
  const held = heldOn(id)
  if (held === undefined || !holds(id, by)) return []
  const { places } = held
  const holders = held.holders.filter((each) => !same(each.by, by) && holderOf(each) !== undefined)
  keep(id, { holders, places })
  if (holders.length > 0) return []
  passOn(id, places)
  return putBack(adb, serial, places, forgetting(id, places))
}

/** A device prepare of before, another project's, run while turtle's proxy was there, set its own
 *  over it and kept turtle's as what the device had: it is given what the device did have, which
 *  this record alone knows, and which its restore puts back */
function passOn(id: string, places: Places): void {
  const all = prepared()
  const change = all[id]?.proxy
  const ours = places[PROXY]
  if (change === undefined || ours === undefined || change.was !== ours.set) return
  change.was = ours.was ?? ''
  writePrepared(all)
}

/** Hands the hold of the device's proxy from `from` to `to`: session open's process to its
 *  session */
export async function handProxy(id: string, from: Holder, to: Holder): Promise<void> {
  if (!holds(id, from)) return
  await alone(id, async () => {
    const held = heldOn(id)!
    const holders = held.holders.map((each) => (same(each.by, from) ? { ...each, by: to } : each))
    keep(id, { ...held, holders })
  })
}

/** The library an App on an iOS simulator loads as turtle launches it, made on this Mac where it is
 *  not yet: beside what turtle keeps of devices */
export const simulatorLibrary = (run: Exec): Promise<string> =>
  proxyLibrary(run, join(dirname(trustFile()), 'ios'))

/** What each launch of the App on an iOS simulator takes for its requests to go through the proxy at
 *  `port` on this Mac, its tunnel's: the library, which sends them there whatever the App is, and
 *  -TurtleProxy, which iOS puts in the App's UserDefaults, where an App that reads it keeps it for
 *  a process turtle does not start (docs/app-test-build.md) */
export async function launchThrough(port: number, run: Exec): Promise<LaunchWith> {
  const proxy = `127.0.0.1:${port}`
  return {
    arguments: [PROXY_ARGUMENT, proxy],
    environment: { DYLD_INSERT_LIBRARIES: await simulatorLibrary(run), TURTLE_PROXY: proxy },
  }
}

/** The same through the simulator's own tunnel, its instance (deviceTunnel); nothing without a
 *  tunnel (ios-net-simulator) */
export async function proxyLaunch(net: NetConfig, udid: string, run: Exec): Promise<LaunchWith> {
  if (net === false) return {}
  const adminUrl = await deviceTunnel(net, { id: udid, platform: 'ios', type: 'simulator' })
  return launchThrough((await tunnelHealth(adminUrl)).proxy.port, run)
}

/** What each launch of the App on a real iPhone takes for its requests to go through the tunnel at
 *  `adminUrl`: -TurtleProxy alone, as no library goes into an App there, with the address of a
 *  forward this Mac has on the iPhone's cable; the host is an IPv6 one, with no brackets. The
 *  forward is a session's, in a process `file` names, or this process's own (ios-real-device) */
export async function phoneProxy(
  adminUrl: string,
  udid: string,
  run: Exec,
  file?: string,
): Promise<string[]> {
  const { proxy } = await tunnelHealth(adminUrl)
  const host = await macAddress(run, udid)
  const at =
    file === undefined
      ? await forwardHere(host, proxy.port, udid)
      : await ensureForward(file, host, proxy.port, udid)
  watchAddress(host)
  return [PROXY_ARGUMENT, at]
}
