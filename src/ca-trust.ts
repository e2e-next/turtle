// ca-trust (ca-management, spec §3.2): what turtle has seen of a device and tunnel's CA. adb reads
// no user certificate of a phone's user build, so the one proof that a device trusts the CA is an
// HTTPS request tunnel decrypted while turtle drove it. A case as it ends and a session as it
// closes keep that here: the device by its id, with the CA's fingerprint and the time. One file a
// machine, as tunnel's CA is one a machine, so that another project finds what this one saw.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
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
