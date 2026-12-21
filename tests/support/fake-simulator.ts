// A simulator laid out in a temporary directory as CoreSimulator lays one out on a Mac, for what
// turtle does to the App on an iOS simulator (ios-app-snapshot): the App's data container, its
// bundle, and the simulator's keychain, a SQLite database of its own. simctl and otool are faked,
// with what they said on an iPhone 16 simulator, iOS 18.3; tar, sqlite3 and plutil are the Mac's
// own, which every Mac that runs a simulator has.
import { execFileSync } from 'node:child_process'
import { createHash, X509Certificate } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Exec, ExecFailed, exec as realExec } from '../../src/engine/ios-app.ts'
import { tempDir } from './temp.ts'

export const UDID = '1A2B3C4D-0000-4000-8000-000000000001'
export const OTHER = '1A2B3C4D-0000-4000-8000-000000000002'
export const APP = 'com.example.app'
export const GROUP = 'ABCDE12345.com.example.app'
/** mobilecli's agent, and where it is in a simulator's directory on this Mac */
export const AGENT = 'com.mobilenext.devicekit-iosUITests.xctrunner'
export const agentIn = (udid: string) =>
  `/Users/someone/Library/Developer/CoreSimulator/Devices/${udid}/data/Containers/Bundle/Application/2C3D4E5F-0000-4000-8000-000000000001/devicekit-iosUITests-Runner.app`

export const ENTITLEMENTS = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>application-identifier</key><string>${GROUP}</string>
<key>keychain-access-groups</key><array><string>${GROUP}</string><string>ABCDE12345.shared</string></array>
<key>com.apple.security.application-groups</key><array><string>group.com.example.app</string></array>
</dict></plist>
`

/** A section as `otool -X -s` writes it: an address, then four 32-bit words a line, each the
 *  number its bytes make on a little-endian Mac, the last one short */
export function otoolSection(text: string): string {
  const bytes = Buffer.from(text, 'utf8')
  const lines: string[] = []
  for (let at = 0; at < bytes.length; at += 16) {
    const words: string[] = []
    for (let word = at; word < Math.min(at + 16, bytes.length); word += 4) {
      words.push(
        Buffer.from(bytes.subarray(word, word + 4))
          .reverse()
          .toString('hex'),
      )
    }
    lines.push(`${(0x10000fc7e + at).toString(16).padStart(16, '0')}\t${words.join(' ')} `)
  }
  return `${lines.join('\n')}\n`
}

/** The keychain's item tables as iOS 18.3's has them, the columns that matter here: rowid, which
 *  the keychain gives, a column of SQL's own name, and the item */
export const KEYCHAIN = ['genp', 'inet', 'cert', 'keys']
  .map(
    (table) =>
      `CREATE TABLE ${table}(rowid INTEGER PRIMARY KEY AUTOINCREMENT, "desc" BLOB, acct BLOB NOT NULL DEFAULT '', data BLOB, agrp TEXT NOT NULL, UNIQUE(acct, agrp));`,
  )
  .join('\n')

/** The trust store's table as iOS 18.3's has it: a certificate's SHA-256, its subject, its trust
 *  settings, the certificate, and a uuid (ios-net-simulator) */
export const TRUST_STORE =
  "CREATE TABLE tsettings(sha256 BLOB NOT NULL DEFAULT '',subj BLOB NOT NULL DEFAULT '',tset BLOB,data BLOB,uuid BLOB NOT NULL DEFAULT '',UNIQUE(sha256,uuid));"

/** A simulator on this Mac with the App installed: its data container with a file and the App's
 *  preferences in it, its bundle, its keychain, empty, and its trust store, with a CA of a
 *  person's own in it */
export function simulator() {
  const root = tempDir('turtle-simulator-')
  const data = join(root, 'data', 'Containers', 'Data', 'Application', 'D1')
  const bundle = join(root, 'data', 'Containers', 'Bundle', 'Application', 'B1')
  const app = join(bundle, 'Example.app')
  const keychains = join(root, 'data', 'Library', 'Keychains')
  for (const dir of [join(data, 'Documents'), join(data, 'Library', 'Preferences'), app, keychains])
    mkdirSync(dir, { recursive: true })
  writeFileSync(join(data, 'Documents', 'token.txt'), 'logged-in')
  writeFileSync(join(data, 'Library', 'Preferences', `${APP}.plist`), 'prefs')
  writeFileSync(
    join(app, 'Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>Example</string><key>CFBundleShortVersionString</key><string>2.11.0</string><key>CFBundleVersion</key><string>1130</string></dict></plist>`,
  )
  // The keychain a booted simulator has, with its tables and no item yet
  const db = join(keychains, 'keychain-2-debug.db')
  execFileSync('sqlite3', [db], { input: KEYCHAIN })
  const trustd = join(root, 'data', 'private', 'var', 'protected', 'trustd', 'private')
  mkdirSync(trustd, { recursive: true })
  const trust = join(trustd, 'TrustStore.sqlite3')
  execFileSync('sqlite3', [trust], {
    input: `${TRUST_STORE}\nINSERT INTO tsettings VALUES (X'${'AB'.repeat(32)}', X'00', NULL, X'00', X'01');`,
  })
  return { root, data, app, db, trust }
}

/** The SHA-256s of the trust store's certificates, in hex, as it keeps them */
export async function trusted(trust: string): Promise<string[]> {
  return (await sql(trust, 'SELECT hex(sha256) FROM tsettings;')).trim().split('\n').filter(Boolean)
}

export async function sql(db: string, statements: string): Promise<string> {
  return realExec('sqlite3', [db], statements)
}

/** The keychain's items, as `table|agrp|acct|data` lines, the data in hex, sorted */
export async function items(db: string): Promise<string[]> {
  const all = await sql(
    db,
    ['genp', 'inet', 'cert', 'keys']
      .map((table) => `SELECT '${table}', agrp, acct, hex(data) FROM ${table};`)
      .join('\n'),
  )
  return all.trim().split('\n').filter(Boolean).sort()
}

/** An exec that answers simctl and otool as the simulator would, runs tar, sqlite3 and plutil for
 *  real, and records each line, the real ones by their command and first argument */
export function fakeExec(
  sim: ReturnType<typeof simulator>,
  answers: Record<string, string | ExecFailed> = {},
) {
  const lines: string[] = []
  const exec: Exec = async (file, args, input) => {
    if (file === 'tar' || file === 'sqlite3' || file === 'plutil') {
      lines.push(`${file} ${args[0]}`)
      return realExec(file, args, input)
    }
    const line = [file, ...args].join(' ')
    lines.push(line)
    const answer =
      answers[line] ??
      {
        [`xcrun simctl get_app_container ${UDID} ${APP} data`]: `${sim.data}\n`,
        [`xcrun simctl get_app_container ${UDID} ${APP} app`]: `${sim.app}\n`,
        [`xcrun simctl get_app_container ${OTHER} ${APP} data`]: `${sim.data}\n`,
        [`xcrun simctl get_app_container ${OTHER} ${APP} app`]: `${sim.app}\n`,
      }[line]
    if (answer instanceof ExecFailed) throw answer
    if (answer !== undefined) return answer
    if (line.startsWith('xcrun otool ')) return otoolSection(ENTITLEMENTS)
    // The simulators simctl lists, each with its data on this Mac (ios-net-simulator)
    if (line === 'xcrun simctl list devices --json') {
      const dataPath = join(sim.root, 'data')
      const devices = [UDID, OTHER].map((udid) => ({
        udid,
        name: 'iPhone 16',
        state: 'Booted',
        isAvailable: true,
        dataPath,
      }))
      return JSON.stringify({ devices: { 'com.apple.CoreSimulator.SimRuntime.iOS-18-3': devices } })
    }
    // simctl keychain puts a root in the trust store, by its certificate's SHA-256
    const root = /^xcrun simctl keychain \S+ add-root-cert (.+)$/.exec(line)
    if (root !== null) {
      const der = new X509Certificate(readFileSync(root[1]!)).raw
      const hash = createHash('sha256').update(der).digest('hex').toUpperCase()
      await sql(
        sim.trust,
        `INSERT INTO tsettings VALUES (X'${hash}', X'00', NULL, X'${der.toString('hex')}', X'02');`,
      )
      return ''
    }
    // defaults, through cfprefsd, on a plist by its path
    const forget = /^xcrun simctl spawn \S+ defaults delete (\S+) (\S+)$/.exec(line)
    if (forget !== null) return realExec('plutil', ['-remove', forget[2]!, forget[1]!])
    // mobilecli's agent, on every simulator (ios-doctor-run-checks), each its own, and none
    // running, which pgrep exits 1 on (ios-sim-agent-port)
    if (/ agent status --device \S+$/.test(line)) {
      return `{ "status": "ok", "data": { "agent": { "bundleId": "${AGENT}" } } }\n`
    }
    const own = /^xcrun simctl get_app_container (\S+) (\S+)$/.exec(line)
    if (own?.[2] === AGENT) return `${agentIn(own[1]!)}\n`
    if (file === 'pgrep') throw new ExecFailed(line, 1, '')
    // Xcode's compiler, which makes the library an App loads for its proxy (net-no-app-change):
    // never in the user's own directory, whose library an App of theirs would load
    const made = /^xcrun --sdk iphonesimulator clang .* -o (\S+) /.exec(line)?.[1]
    if (made !== undefined) {
      if (!made.startsWith(tmpdir())) throw new Error(`set XDG_CONFIG_HOME: ${made}`)
      writeFileSync(made, 'compiled')
      return ''
    }
    // launchctl kill, simctl launch and privacy grant write nothing that is read
    if (/^xcrun simctl (spawn|launch|privacy) /.test(line)) return ''
    throw new Error(`no answer for ${line}`)
  }
  return { exec, lines }
}

export const FLUSH = (udid: string) =>
  `xcrun simctl spawn ${udid} launchctl kill SIGTERM user/foreground/com.apple.cfprefsd.xpc.daemon`

/** A simulator whose keychain has the App's item, one of its shared group, and another App's */
export async function withKeychain() {
  const sim = simulator()
  await sql(
    sim.db,
    [
      `INSERT INTO genp(acct, data, agrp) VALUES ('token', X'0101', '${GROUP}');`,
      `INSERT INTO inet(acct, data, agrp) VALUES ('site', X'0202', 'ABCDE12345.shared');`,
      `INSERT INTO genp(acct, data, agrp) VALUES ('token', X'0303', 'OTHER.com.example.other');`,
    ].join('\n'),
  )
  return sim
}
