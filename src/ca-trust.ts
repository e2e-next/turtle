// ca-trust (ca-management, spec §3.2): what turtle has seen of a device and tunnel's CA. adb reads
// no user certificate of a phone's user build, so the one proof that a device trusts the CA is an
// HTTPS request tunnel decrypted while turtle drove it. A case as it ends and a session as it
// closes keep that here: the device by its id, with each CA's fingerprint and when it last
// decrypted through it, as a device keeps the CAs of several machines or tunnels side by side. One
// file a machine, as tunnel's CA is one a machine, so that another project finds what this one saw.
import { X509Certificate } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { NetConfig } from './config.ts'
import type { Adb } from './engine/android.ts'
import { decryptedSince, lastRefusal, type Row, tunnelFor, tunnelHealth } from './net.ts'
import { listSessions, type Session } from './session/state.ts'

/** A device seen decrypting through a CA */
export interface Seen {
  /** Of the CA, SHA-256 as AB:CD:… */
  fingerprint: string
  /** ISO 8601 */
  at: string
}

/** Where it is kept: the user's, not the project's */
export function trustFile(): string {
  const config = process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
  return join(config, 'turtle', 'devices.json')
}

/** The file: by device id, the time each CA was last seen, by its fingerprint */
type Kept = Record<string, Record<string, string>>

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const FINGERPRINT = /^[0-9A-F]{2}(:[0-9A-F]{2})+$/

/** The file as turtle wrote it: none yet, and whatever in it turtle did not write, is nothing seen */
function read(): Kept {
  let kept: unknown
  try {
    kept = JSON.parse(readFileSync(trustFile(), 'utf8'))
  } catch {
    return {}
  }
  if (!isRecord(kept)) return {}
  const devices = Object.entries(kept).flatMap(([device, cas]) => {
    if (!isRecord(cas)) return []
    const valid = Object.entries(cas).filter(
      ([fingerprint, at]) =>
        FINGERPRINT.test(fingerprint) && typeof at === 'string' && !Number.isNaN(Date.parse(at)),
    )
    return [[device, Object.fromEntries(valid) as Record<string, string>]]
  })
  return Object.fromEntries(devices)
}

/** The CAs turtle saw the device decrypt through, by the id mobilecli knows it by: the one seen
 *  last first */
export function seenOf(device: string): Seen[] {
  return Object.entries(read()[device] ?? {})
    .map(([fingerprint, at]) => ({ fingerprint, at }))
    .sort((a, b) => b.at.localeCompare(a.at))
}

/** Keeps that the device trusts the CA of the tunnel at adminUrl, where tunnel decrypted an HTTPS
 *  request after `since`, the last seq as the case or the session began. Each time, not once a
 *  day: a refusal counts only after the last time seen, on any tunnel. It fails nothing: a tunnel
 *  that does not answer, or a directory a sandbox keeps turtle out of, and nothing is kept */
export async function recordSeen(adminUrl: string, since: number, device: string): Promise<void> {
  try {
    const { ca_fingerprint: fingerprint } = await tunnelHealth(adminUrl)
    if (!(await decryptedSince(adminUrl, since))) return
    const at = new Date().toISOString()
    const file = trustFile()
    mkdirSync(dirname(file), { recursive: true })
    // Whole or not at all, for the turtle of another project that reads it meanwhile
    const temporary = `${file}.${process.pid}`
    const kept = read()
    const seen = { ...kept, [device]: { ...kept[device], [fingerprint]: at } }
    writeFileSync(temporary, `${JSON.stringify(seen, null, 2)}\n`)
    renameSync(temporary, file)
  } catch {
    // Nothing kept: the device stays one turtle cannot tell of
  }
}

/** As a case ends, on the net it had: kept unless another device of the run goes through the same
 *  tunnel, whose requests may be the ones tunnel decrypted (review I2). `devices`, the ids turtle
 *  run hands the run as TURTLE_DEVICES; without them, Playwright run alone say, turtle cannot tell
 *  which devices share the tunnel, and keeps nothing */
export async function recordCase(
  net: Exclude<NetConfig, false>,
  { adminUrl, since }: { adminUrl: string; since: number },
  device: string,
  devices: string | undefined,
): Promise<void> {
  let run: unknown
  try {
    run = JSON.parse(devices ?? '')
  } catch {
    return
  }
  if (!Array.isArray(run)) return
  const shared = run.some((other) => other !== device && tunnelFor(net, other) === adminUrl)
  if (!shared) await recordSeen(adminUrl, since, device)
}

/** As a session closes, from where it opened: kept unless another session of the directory had
 *  another device on the same tunnel while this one was open (review I2). A turtle of another
 *  directory on the same tunnel, it cannot see */
export async function recordSession(cwd: string, session: Session): Promise<void> {
  const { network } = session
  const since = network?.opened ?? network?.since
  if (!network || since === undefined) return
  const shared = listSessions(cwd).some(
    (other) =>
      other.id !== session.id &&
      other.device.id !== session.device.id &&
      other.network?.adminUrl === network.adminUrl &&
      (other.closedAt === null || other.closedAt > session.startedAt),
  )
  if (!shared) await recordSeen(network.adminUrl, since, session.device.id)
}

/** Where Android keeps the user's CA certificates, which a user build keeps adb out of */
const USER_CERTS = '/data/misc/user/0/cacerts-added'

/** What turtle knows of a device and the CA tunnel signs with, the surest first */
export type Trust =
  /** adb read the device's user certificates: the CA is among them, or it is not */
  | { by: 'read'; trusted: boolean }
  /** adb may not read them, and tunnel decrypted the device's HTTPS through this CA */
  | { by: 'seen'; at: string }
  /** Neither: turtle cannot tell. `was`, the CA it last decrypted through, where it did through
   *  others */
  | { by: 'nothing'; was?: Seen }

/** The fingerprints of the device's user certificates; undefined where adb may not read them, a
 *  phone's user build and a Play image. No directory is none installed yet */
async function installed(adb: Adb, serial: string): Promise<string[] | undefined> {
  let names: string[]
  try {
    names = String(await adb(['-s', serial, 'shell', 'ls', USER_CERTS])).split(/\s+/)
  } catch (error) {
    return /No such file or directory/.test((error as Error).message) ? [] : undefined
  }
  return Promise.all(
    names
      .filter((name) => name !== '')
      .map(async (name) => {
        const der = await adb(['-s', serial, 'exec-out', 'cat', `${USER_CERTS}/${name}`])
        return new X509Certificate(der).fingerprint256
      }),
  )
}

/** Whether the device, `serial` to adb and `device` to mobilecli, trusts the CA of that
 *  fingerprint, as far as turtle knows: doctor's ca line and device prepare go by it */
export async function trustOf(
  adb: Adb,
  serial: string,
  device: string,
  fingerprint: string,
): Promise<Trust> {
  const fingerprints = await installed(adb, serial)
  if (fingerprints !== undefined) return { by: 'read', trusted: fingerprints.includes(fingerprint) }
  const seen = seenOf(device)
  const current = seen.find((each) => each.fingerprint === fingerprint)
  if (current) return { by: 'seen', at: current.at }
  return { by: 'nothing', ...(seen[0] && { was: seen[0] }) }
}

/** Why a device that has tunnel's CA may refuse its certificate all the same */
export const BUILD =
  "the App's test build trusts no user CA, or pins its server's certificate " +
  '(docs/app-test-build.md, section 1)'

/** What a refusal on a device whose certificates adb reads tunnel's CA among may be: one from before
 *  the CA went on, which prepare's proxy comes ahead of (review I2), or the App's */
export const ON_ALREADY =
  'where that was before the CA went on, the next HTTPS tunnel decrypts of it ends this; ' +
  `else ${BUILD}`

/** A time as a person here reads it, to the second: tunnel logs its own so, without a zone */
export function local(at: string | number): string {
  const time = new Date(at)
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())} ` +
    `${pad(time.getHours())}:${pad(time.getMinutes())}:${pad(time.getSeconds())}`
  )
}

/** A refusal tunnel logged, as the device's (review M1: the device refuses, for a host) */
export function refused({ host, time }: Row): string {
  return (
    `the device refused tunnel's certificate for ${host}` +
    (time === undefined ? '' : ` at ${local(time)}`) +
    ', and tunnel decrypted none of its HTTPS since'
  )
}

/** A refusal on a device turtle cannot tell of otherwise, as what turtle knows of it: it does not
 *  trust this CA, or the App does not, with the CA it saw it decrypt through, where it saw another
 *  (ca-refusal-unknown-trust) */
export function untrusted(refusal: Row, fingerprint: string, was?: Seen): string {
  return (
    `${refused(refusal)}: the device does not trust tunnel's CA, ${short(fingerprint)}, or ${BUILD}` +
    (was === undefined
      ? ''
      : `; turtle saw it decrypt HTTPS through another CA, the last ${short(was.fingerprint)} on ` +
        local(was.at).slice(0, 10))
  )
}

/** No other device online goes through the device's tunnel, so that what its log says is the
 *  device's: doctor and prepare alike, by the Android devices mobilecli lists (review I3) */
export function aloneOn(
  net: Exclude<NetConfig, false>,
  adminUrl: string,
  device: string,
  online: string[],
): boolean {
  return online.every((other) => other === device || tunnelFor(net, other) !== adminUrl)
}

const LOOPBACK = /^(127\.|::1$|::ffff:127\.)/

/** The device's refusal of tunnel's certificate, the last on its tunnel with no HTTPS decrypted
 *  since, after `after` where turtle saw the device decrypt then, through any tunnel (review I1).
 *  Of the clients where the device's requests come from, by `proxy`, the one in effect: this
 *  machine's loopback for 127.0.0.1 through adb reverse, or 10.0.2.2; the network for this
 *  machine's address (review I3) */
export async function refusalOf(
  adminUrl: string,
  serial: string,
  proxy: string,
  after?: string,
): Promise<Row | undefined> {
  // By the proxy's host: this machine's loopback, or an emulator's way to it, is what tunnel sees
  // loopback; another, this machine's address say, is not, an emulator's too. None: an emulator's
  // (device-proxy-keep-restore)
  const host = /^([^:]+):\d+$/.exec(proxy)?.[1]
  const loopback =
    host === undefined
      ? serial.startsWith('emulator-')
      : ['127.0.0.1', 'localhost', '10.0.2.2'].includes(host)
  const refusal = await lastRefusal(
    adminUrl,
    // tunnel's '' or none: a client it cannot tell
    ({ client }) => !client || LOOPBACK.test(client) === loopback,
  )
  if (refusal === undefined || after === undefined || refusal.time === undefined) return refusal
  return Date.parse(refusal.time) > Date.parse(after) ? refusal : undefined
}

/** A fingerprint as a line has room for it: its first four bytes */
export const short = (fingerprint: string) => `${fingerprint.slice(0, 11)}…`

/** How a person checks by eye, on a device whose system is in English: the whole fingerprint, and
 *  where the device shows that of each CA it has, on a Pixel and on a Galaxy */
export const compare = (fingerprint: string) =>
  `compare tunnel's CA, SHA-256 ${fingerprint}, with the one the device shows in Settings: on a ` +
  'Pixel, Security & privacy > More security & privacy > Encryption & credentials > Trusted ' +
  'credentials > User; on a Galaxy, Security and privacy > More security settings > View ' +
  'security certificates > User'
