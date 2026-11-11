// engine-android (A§4.1): what turtle does with adb, which mobilecli does not do. mobilecli knows an
// emulator by its AVD name and adb by its serial, so a device is mapped from one to the other. A
// snapshot is the App's data as run-as reads it, which a debug build allows without root and
// without the account's credentials (spike-notes §4c).
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { TurtleError } from '../errors.ts'

/** Runs adb with these arguments, and resolves with its output as bytes. Tests swap it */
export type Adb = (args: readonly string[]) => Promise<Buffer>

const execFileAsync = promisify(execFile)

/** adb on the PATH. A call that fails is DEVICE_NOT_READY, with what adb said */
export const adb: Adb = async (args) => {
  try {
    // A snapshot is megabytes, past execFile's 1 MB default
    const output = await execFileAsync('adb', args, { encoding: 'buffer', maxBuffer: Infinity })
    return output.stdout
  } catch (error) {
    // What adb said, or with no adb to run, why not
    const { stderr, message } = error as { stderr?: Buffer; message: string }
    const said = String(stderr ?? '').trim() || message
    throw new TurtleError('DEVICE_NOT_READY', `adb ${args.join(' ')}: ${said}`, {
      hint: 'adb devices lists the devices adb can reach',
    })
  }
}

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

/** The device's language, a BCP 47 tag: the one a person picked, which the system keeps in
 *  persist.sys.locale, else the image's own, which is the language till someone picks one */
export async function deviceLocale(adb: Adb, serial: string): Promise<string> {
  const prop = async (name: string) =>
    String(await adb(['-s', serial, 'shell', 'getprop', name])).trim()
  return (await prop('persist.sys.locale')) || prop('ro.product.locale')
}

/** A tag's subtags, case aside, and a _ taken for a -, as Java's Locale writes en_US */
const subtags = (tag: string) => tag.toLowerCase().split(/[-_]/)

/** The device's language is the one the project's cases are written in: the subtags of `locale`
 *  start the device's, so that en is en-US and en-GB, and en-US is not en-GB. A device in another
 *  is DEVICE_NOT_READY, which says both: the text the cases assert would match nothing on it */
export function checkLocale(project: string, serial: string, locale: string, device: string): void {
  const have = subtags(device)
  if (subtags(locale).every((subtag, i) => subtag === have[i])) return
  throw new TurtleError(
    'DEVICE_NOT_READY',
    `the cases of ${project} are written for ${locale}, and ${serial}'s language is ${device}`,
    {
      hint:
        `turtle does not change a device's language: switch ${serial} to ${locale}, or run ` +
        `the cases written for ${device}`,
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
async function installed(adb: Adb, serial: string, pkg: string): Promise<Version> {
  const dump = String(await adb(['-s', serial, 'shell', 'dumpsys', 'package', pkg]))
  return {
    versionName: /versionName=(\S+)/.exec(dump)?.[1] ?? '',
    versionCode: Number(/versionCode=(\d+)/.exec(dump)?.[1]),
  }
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
): Promise<string> {
  const shell = (...command: string[]) => adb(['-s', serial, 'shell', ...command])
  // pm lists each package with the App's name in its own: com.example.app.test as well
  const listed = String(await shell('pm', 'list', 'packages', '-U', pkg)).split('\n')
  const uid = listed
    .map((line) => /^package:(\S+) uid:(\d+)/.exec(line.trim()))
    .find((match) => match?.[1] === pkg)?.[2]
  const asked = Date.now()
  const deviceNow = Number(String(await shell('date', '+%s.%N'))) * 1000
  const behind = (asked + Date.now()) / 2 - deviceNow
  const from = ((since - behind) / 1000).toFixed(3)
  const log = String(await adb(['-s', serial, 'logcat', '-d', '-t', from, `--uid=${uid}`]))
  // The last of the split is what follows the final newline: nothing
  return log
    .split('\n')
    .slice(-(LOG_LINES + 1))
    .join('\n')
}
