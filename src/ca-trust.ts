// ca-trust (ca-management, spec §3.2): what turtle has seen of a device and tunnel's CA. adb reads
// no user certificate of a phone's user build, so the one proof that a device trusts the CA is an
// HTTPS request tunnel decrypted while turtle drove it. A case as it ends and a session as it
// closes keep that here: the device by its id, with the CA's fingerprint and the time. One file a
// machine, as tunnel's CA is one a machine, so that another project finds what this one saw.
import { X509Certificate } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { Adb } from './engine/android.ts'
import { decryptedSince, tunnelHealth } from './net.ts'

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

/** The file, by device id: none yet, or one turtle did not write, is nothing seen */
function read(): Record<string, Partial<Seen>> {
  try {
    const kept: unknown = JSON.parse(readFileSync(trustFile(), 'utf8'))
    return kept !== null && typeof kept === 'object' && !Array.isArray(kept)
      ? (kept as Record<string, Partial<Seen>>)
      : {}
  } catch {
    return {}
  }
}

/** What turtle last saw the device decrypt through, by the id mobilecli knows it by */
export function seenOf(device: string): Seen | undefined {
  const { fingerprint, at } = read()[device] ?? {}
  return typeof fingerprint === 'string' && typeof at === 'string' ? { fingerprint, at } : undefined
}

/** Keeps that the device trusts the CA of the tunnel at adminUrl, where tunnel decrypted an HTTPS
 *  request after `since`, the last seq as the case or the session began. Once a day for a CA: a
 *  case costs one call of tunnel's health after the first. It fails nothing: a tunnel that does
 *  not answer, or a directory a sandbox keeps turtle out of, and nothing is kept */
export async function recordSeen(adminUrl: string, since: number, device: string): Promise<void> {
  try {
    const { ca_fingerprint: fingerprint } = await tunnelHealth(adminUrl)
    const at = new Date().toISOString()
    const had = seenOf(device)
    if (had?.fingerprint === fingerprint && had.at.slice(0, 10) === at.slice(0, 10)) return
    if (!(await decryptedSince(adminUrl, since))) return
    const file = trustFile()
    mkdirSync(dirname(file), { recursive: true })
    // Whole or not at all, for the turtle of another project that reads it meanwhile
    const temporary = `${file}.${process.pid}`
    const seen = { ...read(), [device]: { fingerprint, at } }
    writeFileSync(temporary, `${JSON.stringify(seen, null, 2)}\n`)
    renameSync(temporary, file)
  } catch {
    // Nothing kept: the device stays one turtle cannot tell of
  }
}

/** Where Android keeps the user's CA certificates, which a user build keeps adb out of */
const USER_CERTS = '/data/misc/user/0/cacerts-added'

/** What turtle knows of a device and the CA tunnel signs with, the surest first */
export type Trust =
  /** adb read the device's user certificates: the CA is among them, or it is not */
  | { by: 'read'; trusted: boolean }
  /** adb may not read them, and tunnel decrypted the device's HTTPS through this CA */
  | { by: 'seen'; at: string }
  /** Neither: turtle cannot tell. `was`, where what it last decrypted through is another CA */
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
  if (seen?.fingerprint === fingerprint) return { by: 'seen', at: seen.at }
  return { by: 'nothing', ...(seen && { was: seen }) }
}

/** A fingerprint as a line has room for it: its first four bytes */
export const short = (fingerprint: string) => `${fingerprint.slice(0, 11)}…`

/** How a person checks by eye, on a device whose system is in English: the whole fingerprint, and
 *  where the device shows that of each CA it has */
export const compare = (fingerprint: string) =>
  `compare tunnel's CA, SHA-256 ${fingerprint}, with the one the device shows in Settings: ` +
  'Security & privacy > More security & privacy > Encryption & credentials > Trusted ' +
  'credentials > User'
