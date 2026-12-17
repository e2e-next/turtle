// turtle snapshot (A§6.6): the App's data, saved for app.launch({ snapshot }) to put back. The
// snapshots are .turtle/snapshots in the config's directory, iOS's in its ios/ (ios-app-snapshot):
// list and rm read that alone, and save reads the App's data from the one Android device online, the
// one iOS simulator booted or the one iPhone connected, or from --device.
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
// Not through engine/index.ts, which loads Mobilewright: the CLI does not (tests/boundary.test.ts)
import {
  type Adb,
  onlineSerials,
  saveSnapshot,
  serialOf,
  type SnapshotMeta,
  snapshotFiles,
} from './engine/android.ts'
import {
  bootedSimulators,
  type Exec,
  exec as realExec,
  type IosSnapshotMeta,
  iosSnapshotFiles,
  saveSnapshot as saveIosSnapshot,
} from './engine/ios-app.ts'
import { connectedPhones, saveSnapshot as savePhoneSnapshot } from './engine/ios-device.ts'
import { TurtleError } from './errors.ts'
import { type LoadedConfig, loadConfig } from './load-config.ts'

/** What the command ends with, as cli.ts prints it */
interface Output {
  data: unknown
  text: string
}

/** turtle snapshot's options, by the names of its flags */
export interface SnapshotOptions {
  /** An Android device's adb serial, from before --device took one */
  serial?: string
  force?: boolean
  /** The project whose App, and so whose platform: where the config has both */
  project?: string
  /** The device, where several are online: an Android device's id as mobilecli or as adb has it,
   *  an iOS simulator's or an iPhone's udid */
  device?: string
}

/** turtle snapshot save <name> | list | rm <name>, in the directory `cwd` */
export async function snapshot(
  args: readonly string[],
  options: SnapshotOptions,
  { adb, cwd, exec = realExec }: { adb: Adb; cwd: string; exec?: Exec },
): Promise<Output> {
  const [action, name, ...rest] = args
  if (rest.length === 0) {
    if (action === 'list' && name === undefined) return list(await loadConfig(cwd))
    if (action === 'rm' && name !== undefined) return remove(await loadConfig(cwd), name)
    if (action === 'save' && name !== undefined) {
      return save(await loadConfig(cwd), name, options, adb, exec)
    }
  }
  throw new TurtleError('USAGE', 'turtle snapshot takes save <name>, list or rm <name>', {
    hint: 'turtle --help lists the commands and options',
  })
}

const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`

/** The names of the snapshots in `dir`, by their tars */
const namesIn = (dir: string) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((file) => file.endsWith('.tar'))
        .map((file) => file.slice(0, -'.tar'.length))
        .sort()
    : []

function list(config: LoadedConfig): Output {
  const dir = config.metadata.turtle.snapshots
  const snapshots: Record<string, unknown>[] = namesIn(dir).map((name) => {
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
  // iOS's, apart: Android's above are as they were before there were any
  const ios = namesIn(join(dir, 'ios')).map((name) => {
    const { tar, json } = iosSnapshotFiles(dir, name)
    const meta = JSON.parse(readFileSync(json, 'utf8')) as IosSnapshotMeta
    return {
      name,
      platform: 'ios',
      size: statSync(tar).size,
      savedAt: meta.savedAt,
      versionName: meta.versionName,
      versionCode: meta.versionCode,
      device: meta.device,
    }
  })
  snapshots.push(...ios)
  if (snapshots.length === 0) {
    return {
      data: { dir, snapshots },
      text: `no snapshots in ${dir}: turtle snapshot save <name> saves one\n`,
    }
  }
  const platform = ios.length > 0
  const rows = [
    ['name', ...(platform ? ['platform'] : []), 'size', 'saved', 'version'],
    ...snapshots.map((each) => [
      String(each.name),
      ...(platform ? [String(each.platform ?? 'android')] : []),
      megabytes(each.size as number),
      (each.savedAt as string | null) ?? 'unknown',
      each.versionName === null ? 'unknown' : `${each.versionName} (${each.versionCode})`,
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
  // Each platform's of the name
  const files = [snapshotFiles(dir, name), iosSnapshotFiles(dir, name)].filter(({ tar }) =>
    existsSync(tar),
  )
  if (files.length === 0) {
    throw new TurtleError('USAGE', `no snapshot ${name} in ${dir}`, {
      hint: 'turtle snapshot list lists the snapshots',
    })
  }
  for (const each of files) {
    for (const file of Object.values(each)) rmSync(file, { force: true })
  }
  return { data: { name }, text: `removed ${name}\n` }
}

async function save(
  config: LoadedConfig,
  name: string,
  { serial, force, project, device }: SnapshotOptions,
  adb: Adb,
  exec: Exec,
): Promise<Output> {
  if (serial !== undefined && device !== undefined) {
    throw new TurtleError(
      'USAGE',
      '--serial and --device both name the device: give --device alone',
      { hint: 'turtle --help lists the commands and options' },
    )
  }
  const platform = platformOf(config, project, serial)
  // The App is the one the platform's projects, or the project named, test
  const projects = config.projects.filter(
    ({ name: each, use }) =>
      use.platform === platform && (project === undefined || each === project),
  )
  const apps = [...new Set(projects.map(({ use }) => use.bundleId))]
  const which = platform === 'ios' ? 'iOS' : 'Android'
  if (apps.length !== 1) {
    throw new TurtleError('CONFIG_INVALID', `turtle.config.ts has ${apps.length} ${which} Apps`, {
      hint: `turtle snapshot save takes the one ${which} App of turtle.config.ts`,
      data: { apps },
    })
  }
  const pkg = apps[0]!
  if (platform === 'ios') {
    // With a simulator's project beside it, the iPhone's is picked by --project or by its udid
    const phones = projects.filter(({ use }) => use.deviceType === 'real')
    const named = phones.some(({ use }) => device !== undefined && use.deviceId === device)
    const phone = named || phones.length === projects.length
    const udid =
      device ??
      (phone ? (phones[0]!.use.deviceId ?? (await onlyPhone(exec))) : await onlySimulator(exec))
    const files = iosSnapshotFiles(dir(config), name)
    const meta = await (phone ? savePhoneSnapshot : saveIosSnapshot)(exec, udid, pkg, files, {
      force,
    })
    return {
      data: { name, ...meta },
      text: `saved ${name} from ${udid}: ${pkg} ${meta.versionName} (${meta.versionCode})\n`,
    }
  }
  const at = serial ?? (device === undefined ? await onlyDevice(adb) : await serialOf(adb, device))
  const files = snapshotFiles(dir(config), name)
  const meta = await saveSnapshot(adb, at, pkg, files, { force })
  return {
    data: { name, serial: at, ...meta },
    text: `saved ${name} from ${at}: ${pkg} ${meta.versionName} (${meta.versionCode})\n`,
  }
}

const dir = (config: LoadedConfig) => config.metadata.turtle.snapshots

/** The platform whose App save takes: the named project's; else the config's one platform, or
 *  Android where --serial names an adb device. A config of both, with neither, is USAGE */
function platformOf(
  config: LoadedConfig,
  project: string | undefined,
  serial: string | undefined,
): 'android' | 'ios' {
  if (project !== undefined) {
    const named = config.projects.find(({ name }) => name === project)
    if (named === undefined) {
      throw new TurtleError('USAGE', `turtle.config.ts has no project ${project}`, {
        hint: `Its projects: ${config.projects.map(({ name }) => name).join(', ')}`,
      })
    }
    return named.use.platform === 'ios' ? 'ios' : 'android'
  }
  const platforms = new Set(config.projects.map(({ use }) => use.platform))
  if (serial !== undefined || !platforms.has('ios')) return 'android'
  if (!platforms.has('android')) return 'ios'
  throw new TurtleError('USAGE', 'turtle.config.ts tests an App on Android and on iOS: name one', {
    hint:
      'turtle snapshot save <name> --project <project> saves the App of that project, on its ' +
      `platform: ${config.projects.map(({ name }) => name).join(', ')}`,
    data: { projects: config.projects.map(({ name }) => name) },
  })
}

/** The udid of the one iOS simulator booted */
async function onlySimulator(exec: Exec): Promise<string> {
  const booted = await bootedSimulators(exec)
  if (booted.length === 0) {
    throw new TurtleError('DEVICE_NOT_READY', 'no iOS simulator is booted', {
      hint: "xcrun simctl list devices lists the simulators: boot one, in Xcode's Simulator say",
    })
  }
  if (booted.length > 1) {
    throw new TurtleError(
      'USAGE',
      `${booted.length} simulators are booted: name one with --device`,
      {
        hint: 'xcrun simctl list devices booted lists their udids',
        data: { booted },
      },
    )
  }
  return booted[0]!
}

/** The udid of the one iPhone connected */
async function onlyPhone(exec: Exec): Promise<string> {
  const connected = await connectedPhones(exec)
  if (connected.length === 0) {
    throw new TurtleError('DEVICE_NOT_READY', 'no iPhone is connected by a cable', {
      hint: 'xcrun devicectl list devices lists them: connect it, unlock it and trust this Mac',
    })
  }
  if (connected.length > 1) {
    throw new TurtleError(
      'USAGE',
      `${connected.length} iPhones are connected: name one with --device`,
      { hint: 'npx mobilecli devices lists their udids', data: { connected } },
    )
  }
  return connected[0]!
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
    throw new TurtleError('USAGE', `${online.length} devices are online: name one with --device`, {
      hint: 'adb devices lists their serials: --device takes one, or an AVD name',
      data: { online },
    })
  }
  return online[0]!
}
