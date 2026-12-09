// What turtle does on an iOS simulator for tunnel (ios-net-simulator). Its trust store, where simctl
// keychain add-root-cert puts tunnel's CA as a root, read and taken back by the certificate's
// SHA-256, which tunnel's ca_fingerprint is; and the proxy the App keeps from turtle's launches,
// TurtleProxy, in its own UserDefaults. Seen on an iPhone 16 simulator, iOS 18.3: a row of the
// trust store added or deleted counts at the App's next TLS handshake, the simulator running and
// the App too.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TurtleError } from '../errors.ts'
import { containerOf, type Exec, ExecFailed } from './ios-app.ts'

/** The name the App reads its proxy by: turtle's launch argument is -TurtleProxy */
export const PROXY_KEY = 'TurtleProxy'

/** A command on the simulator that failed, as DEVICE_NOT_READY with what it said */
async function on<T>(udid: string, what: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (!(error instanceof ExecFailed)) throw error
    throw new TurtleError('DEVICE_NOT_READY', `${what} on simulator ${udid}: ${error.said}`, {
      hint: 'xcrun simctl list devices says which simulators are booted',
      data: { command: error.line, status: error.status },
    })
  }
}

/** tunnel's ca_fingerprint, AB:CD:…, as the trust store keeps it, in hex: ABCD… */
function hexOf(fingerprint: string): string {
  const hex = fingerprint.replaceAll(':', '').toUpperCase()
  if (!/^[0-9A-F]{64}$/.test(hex)) {
    throw new TurtleError(
      'TUNNEL_UNREACHABLE',
      `tunnel's CA fingerprint ${fingerprint} is no SHA-256`,
    )
  }
  return hex
}

/** The simulator's trust store, in its data on this Mac as simctl lists it */
async function trustStore(run: Exec, udid: string): Promise<string> {
  const { devices } = JSON.parse(
    await on(udid, 'simctl cannot list the simulators', () =>
      run('xcrun', ['simctl', 'list', 'devices', '--json']),
    ),
  ) as {
    devices: Record<string, { udid: string; dataPath: string }[]>
  }
  const device = Object.values(devices)
    .flat()
    .find((each) => each.udid === udid)
  if (device === undefined) {
    throw new TurtleError('DEVICE_NOT_READY', `simctl lists no simulator ${udid}`, {
      hint: 'xcrun simctl list devices lists them',
    })
  }
  return join(device.dataPath, 'private/var/protected/trustd/private/TrustStore.sqlite3')
}

/** Whether the simulator trusts the CA of this fingerprint as a root. One never booted has no
 *  trust store yet, and trusts none */
export async function trustsCa(run: Exec, udid: string, fingerprint: string): Promise<boolean> {
  const store = await trustStore(run, udid)
  if (!existsSync(store)) return false
  const sql = `.timeout 5000\nSELECT count(*) FROM tsettings WHERE hex(sha256) = '${hexOf(fingerprint)}';\n`
  const said = await on(udid, 'its trust store cannot be read', () => run('sqlite3', [store], sql))
  return Number(said.trim()) > 0
}

/** Has the simulator trust the CA, a PEM, as a root: simctl keychain, the simulator booted */
export async function addCa(run: Exec, udid: string, pem: Buffer): Promise<void> {
  // simctl reads a file, which lives no longer than the call
  const dir = mkdtempSync(join(tmpdir(), 'turtle-ca-'))
  try {
    const file = join(dir, 'tunnel-ca.pem')
    writeFileSync(file, pem)
    await on(udid, "simctl keychain cannot add tunnel's CA", () =>
      run('xcrun', ['simctl', 'keychain', udid, 'add-root-cert', file]),
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Takes the CA of this fingerprint out of the simulator's trust store */
export async function removeCa(run: Exec, udid: string, fingerprint: string): Promise<void> {
  const store = await trustStore(run, udid)
  if (!existsSync(store)) return
  const sql = `.timeout 5000\nDELETE FROM tsettings WHERE hex(sha256) = '${hexOf(fingerprint)}';\n`
  await on(udid, "tunnel's CA cannot be taken out of its trust store", () =>
    run('sqlite3', ['-bail', store], sql),
  )
}

/** The App's own preferences, in its data container */
async function preferencesOf(run: Exec, udid: string, bundleId: string): Promise<string> {
  const data = await containerOf(run, udid, bundleId, 'data')
  return join(data, 'Library', 'Preferences', `${bundleId}.plist`)
}

/** The proxy the App kept from a launch of turtle's, host:port; null where it kept none. What the
 *  App has not written yet, cfprefsd holding it a few seconds, is not read */
export async function keptProxy(run: Exec, udid: string, bundleId: string): Promise<string | null> {
  const plist = await preferencesOf(run, udid, bundleId)
  if (!existsSync(plist)) return null
  const said = await run('plutil', ['-extract', PROXY_KEY, 'raw', '-o', '-', plist]).catch(() => '')
  return said.trim() === '' ? null : said.trim()
}

/** Takes the proxy the App kept out of its UserDefaults, through cfprefsd, which the App reads
 *  them from: by the plist's path, as the App's domain by its bundle id is not its container's */
export async function forgetProxy(run: Exec, udid: string, bundleId: string): Promise<void> {
  const plist = await preferencesOf(run, udid, bundleId)
  await on(udid, "the App's TurtleProxy cannot be deleted", () =>
    run('xcrun', ['simctl', 'spawn', udid, 'defaults', 'delete', plist, PROXY_KEY]),
  )
}

/** Whether the App's build names TurtleProxy: its executable, and the debug dylib Xcode builds
 *  beside it for a Debug build. A Swift literal this short may be compiled into the code, not the
 *  binary's strings, in a Release build: false says only that turtle cannot tell */
export async function namesProxy(run: Exec, udid: string, bundleId: string): Promise<boolean> {
  const app = await containerOf(run, udid, bundleId, 'app')
  const plist = join(app, 'Info.plist')
  const executable = (
    await on(udid, "the App's Info.plist cannot be read", () =>
      run('plutil', ['-extract', 'CFBundleExecutable', 'raw', '-o', '-', plist]),
    )
  ).trim()
  return [executable, `${executable}.debug.dylib`].some((name) => {
    const file = join(app, name)
    return existsSync(file) && readFileSync(file).includes(PROXY_KEY)
  })
}
