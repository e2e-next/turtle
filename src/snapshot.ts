// turtle snapshot (A§6.6): the App's data, saved for app.launch({ snapshot }) to put back. The
// snapshots are .turtle/snapshots in the config's directory: list and rm read that alone, and save
// reads the App's data from the one Android device online, or from --serial.
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
// Not through engine/index.ts, which loads Mobilewright: the CLI does not (tests/boundary.test.ts)
import {
  type Adb,
  onlineSerials,
  saveSnapshot,
  type SnapshotMeta,
  snapshotFiles,
} from './engine/android.ts'
import { TurtleError } from './errors.ts'
import { type LoadedConfig, loadConfig } from './load-config.ts'

/** What the command ends with, as cli.ts prints it */
interface Output {
  data: unknown
  text: string
}

/** turtle snapshot's options, by the names of its flags */
export interface SnapshotOptions {
  serial?: string
  force?: boolean
}

/** turtle snapshot save <name> | list | rm <name>, in the directory `cwd` */
export async function snapshot(
  args: readonly string[],
  options: SnapshotOptions,
  { adb, cwd }: { adb: Adb; cwd: string },
): Promise<Output> {
  const [action, name, ...rest] = args
  if (rest.length === 0) {
    if (action === 'list' && name === undefined) return list(await loadConfig(cwd))
    if (action === 'rm' && name !== undefined) return remove(await loadConfig(cwd), name)
    if (action === 'save' && name !== undefined) {
      return save(await loadConfig(cwd), name, options, adb)
    }
  }
  throw new TurtleError('USAGE', 'turtle snapshot takes save <name>, list or rm <name>', {
    hint: 'turtle --help lists the commands and options',
  })
}

const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`

function list(config: LoadedConfig): Output {
  const dir = config.metadata.turtle.snapshots
  const names = existsSync(dir)
    ? readdirSync(dir)
        .filter((file) => file.endsWith('.tar'))
        .map((file) => file.slice(0, -'.tar'.length))
        .sort()
    : []
  const snapshots = names.map((name) => {
    const { tar, json } = snapshotFiles(dir, name)
    // A snapshot without its json was saved before turtle kept one
    const meta: Partial<SnapshotMeta> = existsSync(json)
      ? JSON.parse(readFileSync(json, 'utf8'))
      : {}
    return {
      name,
      size: statSync(tar).size,
      savedAt: meta.savedAt ?? null,
      versionName: meta.versionName ?? null,
      versionCode: meta.versionCode ?? null,
    }
  })
  if (snapshots.length === 0) {
    return {
      data: { dir, snapshots },
      text: `no snapshots in ${dir}: turtle snapshot save <name> saves one\n`,
    }
  }
  const rows = [
    ['name', 'size', 'saved', 'version'],
    ...snapshots.map(({ name, size, savedAt, versionName, versionCode }) => [
      name,
      megabytes(size),
      savedAt ?? 'unknown',
      versionName === null ? 'unknown' : `${versionName} (${versionCode})`,
    ]),
  ]
  const widths = rows[0]!.map((_, column) => Math.max(...rows.map((row) => row[column]!.length)))
  const lines = rows.map((row) =>
    row
      .map((cell, column) => cell.padEnd(widths[column]!))
      .join('  ')
      .trimEnd(),
  )
  return { data: { dir, snapshots }, text: `${lines.join('\n')}\n` }
}

function remove(config: LoadedConfig, name: string): Output {
  const dir = config.metadata.turtle.snapshots
  const { tar, json } = snapshotFiles(dir, name)
  if (!existsSync(tar)) {
    throw new TurtleError('USAGE', `no snapshot ${name} in ${dir}`, {
      hint: 'turtle snapshot list lists the snapshots',
    })
  }
  rmSync(tar)
  rmSync(json, { force: true })
  return { data: { name }, text: `removed ${name}\n` }
}

async function save(
  config: LoadedConfig,
  name: string,
  { serial, force }: SnapshotOptions,
  adb: Adb,
): Promise<Output> {
  // Snapshots are adb's: the App is the one the Android projects test
  const android = config.projects.filter(({ use }) => use.platform === 'android')
  const apps = [...new Set(android.map(({ use }) => use.bundleId))]
  if (apps.length !== 1) {
    throw new TurtleError('CONFIG_INVALID', `turtle.config.ts has ${apps.length} Android Apps`, {
      hint: 'turtle snapshot save takes the one Android App of turtle.config.ts',
      data: { apps },
    })
  }
  const pkg = apps[0]!
  const device = serial ?? (await onlyDevice(adb))
  const files = snapshotFiles(config.metadata.turtle.snapshots, name)
  const meta = await saveSnapshot(adb, device, pkg, files, { force })
  return {
    data: { name, serial: device, ...meta },
    text: `saved ${name} from ${device}: ${pkg} ${meta.versionName} (${meta.versionCode})\n`,
  }
}

/** The serial of the one device online */
async function onlyDevice(adb: Adb): Promise<string> {
  const online = await onlineSerials(adb)
  if (online.length === 0) {
    throw new TurtleError('DEVICE_NOT_READY', 'no Android device is online', {
      hint: 'adb devices lists the devices: start the emulator, or connect the device',
    })
  }
  if (online.length > 1) {
    throw new TurtleError('USAGE', `${online.length} devices are online: name one with --serial`, {
      hint: 'adb devices lists their serials',
      data: { online },
    })
  }
  return online[0]!
}
