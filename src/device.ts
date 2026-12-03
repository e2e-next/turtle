// turtle device prepare (spec, CLI): a project's device made ready for tunnel. Its proxy is pointed
// at tunnel's where it is not already, and tunnel's CA is put in its Downloads, with the steps that
// install it from Settings, which a person takes. turtle does not drive Settings itself (plan,
// Rollback, the first thing cut): Android 11 and later may want a screen lock set first, a change
// to the system, and the one emulator turtle is tried on takes no change to its CA. Android only.
// A device turtle knows to trust the CA gets none, and no steps (ca-management): a CA is installed
// once, and a person is not asked for it again.
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  aloneOn,
  BUILD,
  compare,
  local,
  ON_ALREADY,
  refusalOf,
  refused,
  short,
  trustFile,
  trustOf,
  untrusted,
} from './ca-trust.ts'
import { type Adb, reverseOf, route, serialOf } from './engine/android.ts'
import { deviceNotReady, type Driver, listDevices } from './engine/mobilewright.ts'
import { TurtleError } from './errors.ts'
import { loadConfig } from './load-config.ts'
import { deviceTunnel, type Health, tunnelHealth } from './net.ts'
import { deviceOf, projectOf } from './session/ops.ts'

/** What the command ends with, as cli.ts prints it */
interface Output {
  data: unknown
  text: string
}

/** Where the CA goes: Downloads, where Settings' file picker opens. tunnel's own ca install
 *  --android puts it there under the same name */
const DOWNLOADS = '/sdcard/Download/tunnel-ca.pem'

/** How a person installs it from there, on a device whose system is in English */
const STEPS =
  'Settings > Security > Encryption & credentials > Install a certificate > CA certificate, and ' +
  'pick tunnel-ca.pem in Download.'
const ANDROID_13 =
  'On Android 13 and later, Security is Security & privacy > More security & privacy; Android ' +
  'may ask for a screen lock first.'
const INSTALL = [`Install it on the device: ${STEPS}`, ANDROID_13]

/** The proxy that sends a device's traffic through tunnel: an emulator reaches this machine at
 *  10.0.2.2, a phone at the machine's address on the network */
export function proxyFor(serial: string, { proxy }: Health): string {
  const host = serial.startsWith('emulator-') ? '10.0.2.2' : proxy.lan_ips[0]
  if (host === undefined) {
    throw new TurtleError(
      'DEVICE_NOT_READY',
      `this machine has no address on a network for ${serial} to reach tunnel at`,
      { hint: 'connect this machine to the network the phone is on' },
    )
  }
  return `${host}:${proxy.port}`
}

/** turtle device prepare|restore [--project p] [--device id], in the directory `cwd` */
export async function device(
  args: readonly string[],
  { project: name, device: named }: { project?: string; device?: string },
  { cwd, adb, driver }: { cwd: string; adb: Adb; driver?: () => Driver },
): Promise<Output> {
  if (args.length !== 1 || !['prepare', 'restore'].includes(args[0]!)) {
    throw new TurtleError(
      'USAGE',
      'turtle device takes prepare or restore [--project p] [--device id]',
      { hint: 'turtle --help lists the commands and options' },
    )
  }
  const config = await loadConfig(cwd)
  const project = projectOf(config, name)
  if (project.use.platform !== 'android') {
    throw new TurtleError(
      'USAGE',
      `project ${project.name} is ${project.use.platform}: device ${args[0]} is Android only in ` +
        'this version',
    )
  }
  if (args[0] === 'restore') return restore(project, named, { adb, driver })
  const { net } = config.metadata.turtle
  if (!net) {
    throw new TurtleError('CONFIG_INVALID', 'turtle.config.ts has no net: no tunnel to point at', {
      hint: "net: { adminUrl: 'http://127.0.0.1:8000' } names tunnel's admin port",
    })
  }
  const hint = 'mobilecli devices lists the devices it sees'
  const listed = await listDevices('android', driver?.()).catch((error) => {
    const said = `mobilecli cannot list the devices: ${(error as Error).message}`
    throw deviceNotReady(error, hint) ?? new TurtleError('DEVICE_NOT_READY', said, { hint })
  })
  const { id } = deviceOf(listed, project, named)
  // The device's own tunnel: the one net.devices gives it (stage 2), else its instance of the
  // project's, which prepare asks for, as it is: a session's rules stay (per-device-tunnel)
  const adminUrl = await deviceTunnel(net, { id, platform: 'android' })
  const health = await tunnelHealth(adminUrl)
  const serial = await serialOf(adb, id)
  const shell = (...command: string[]) => adb(['-s', serial, 'shell', ...command])

  // tunnel's already where doctor would say so: its port, at 10.0.2.2 or this machine's address,
  // or 127.0.0.1 that adb reverse forwards to it, the proxy for the whole device or its network's.
  // A 127.0.0.1 one adb forwards no more, as after the cable came out, is forwarded again: the
  // proxy is left, as the person set it (device-proxy-keep-restore)
  const own = health.proxy.port
  const projects =
    adminUrl === net.adminUrl
      ? undefined
      : await tunnelHealth(net.adminUrl).then(
          ({ proxy }) => proxy.port,
          () => undefined,
        )
  const at = await route(adb, serial, { own, project: projects, lanIps: health.proxy.lan_ips })
  const was = at.global
  const changed = at.via === 'other'
  const now = changed ? proxyFor(serial, health) : was
  const port = Number(at.proxy?.split(':').at(-1))
  // What it was, kept before it changes, for device restore to put back
  if (changed) keep(id, { proxy: { was, set: now } })
  if (at.via === 'reverse-lost') keep(id, { reverse: { port, was: at.reverse ?? null, set: own } })
  if (changed) await shell('settings', 'put', 'global', 'http_proxy', now)
  if (at.via === 'reverse-lost') await adb(['-s', serial, 'reverse', `tcp:${port}`, `tcp:${own}`])

  // What turtle knows of the device and this CA decides: installed once, it is not asked for again
  const fingerprint = health.ca_fingerprint
  const trust = await trustOf(adb, serial, id, fingerprint)
  // The device's refusal of tunnel's certificate since, where no other device online goes through
  // this tunnel (review I3)
  const alone = aloneOn(
    net,
    adminUrl,
    id,
    listed.filter(({ platform }) => platform === 'android').map((each) => each.id),
  )
  const refusalSince = (after?: string) =>
    // Through the proxy it had: the one its refusals were made through, not the one set just now
    alone ? refusalOf(adminUrl, serial, at.proxy ?? '', after) : Promise.resolve(undefined)
  // None where adb reads the CA is not there, which says it all; whenever it was where turtle
  // cannot tell (ca-refusal-unknown-trust)
  const refusal =
    trust.by === 'read'
      ? trust.trusted
        ? await refusalSince()
        : undefined
      : await refusalSince(trust.by === 'seen' ? trust.at : undefined)
  const onNetwork = at.where === 'network' ? ', on its network' : ''
  const forwarded = at.reverse === null ? 'nowhere' : `to port ${at.reverse}`
  const head = [
    `${project.name}: ${serial}`,
    changed
      ? `proxy: was ${was}; set to ${now}, tunnel's`
      : at.via === 'reverse'
        ? `proxy: ${at.proxy}${onNetwork}, through adb reverse to tunnel's, port ${own}: left as it is`
        : at.via === 'reverse-lost'
          ? `proxy: ${at.proxy}${onNetwork}, left as it is; adb reverse forwarded its port ` +
            `${forwarded}, now to tunnel's, port ${own}`
          : `proxy: ${at.proxy}, tunnel's already${onNetwork}: left as it is`,
    ...(changed || at.via === 'reverse-lost'
      ? [`Put it back: npx turtle device restore --device ${id}`]
      : []),
  ]
  const proxied = {
    was,
    now,
    changed,
    via: at.via,
    ...(at.via === 'reverse-lost' && { reverse: { port, was: at.reverse, now: own } }),
  }
  const output = (ca: object, lines: string[]): Output => ({
    data: { project: project.name, serial, proxy: proxied, ca },
    text: `${[...head, ...lines].join('\n')}\n`,
  })
  if (trust.by === 'read' && trust.trusted) {
    return output(
      { trusted: true, by: 'read', fingerprint, ...(refusal && { refused: refusal.host }) },
      [
        `ca: tunnel's CA, ${short(fingerprint)}, is among its user certificates: nothing to install`,
        ...(refusal ? [`Yet ${refused(refusal)}: ${ON_ALREADY}`] : []),
      ],
    )
  }
  if (trust.by === 'seen' && refusal === undefined) {
    return output({ trusted: true, by: 'seen', fingerprint, at: trust.at }, [
      `ca: tunnel decrypted its HTTPS through this CA, ${short(fingerprint)}, last on ` +
        `${local(trust.at).slice(0, 10)}: nothing to install`,
      // What turtle saw may be older than a wipe, which it cannot see (review I1)
      `Wiped, reset, or the certificate removed since? ANDROID_SERIAL=${serial} npx tunnel ca ` +
        `install --android --base ${adminUrl} puts the CA in Download, to install from Settings ` +
        'as a CA certificate',
    ])
  }

  // adb pushes a file, which lives no longer than the push
  const pem = Buffer.from(await (await fetch(`${adminUrl}/ca.pem`)).arrayBuffer())
  const dir = mkdtempSync(join(tmpdir(), 'turtle-ca-'))
  try {
    writeFileSync(join(dir, 'tunnel-ca.pem'), pem)
    await adb(['-s', serial, 'push', join(dir, 'tunnel-ca.pem'), DOWNLOADS])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }

  if (trust.by === 'seen') {
    return output(
      { trusted: false, pushed: DOWNLOADS, reason: 'refused', fingerprint, refused: refusal!.host },
      [
        `ca: tunnel decrypted its HTTPS through this CA, last at ${local(trust.at)}; since, ` +
          `${refused(refusal!)}: the device does not trust tunnel's CA any more, or ${BUILD}. ` +
          `The CA is in ${DOWNLOADS}`,
        `Not on the device any more? Install it: ${STEPS}`,
        ANDROID_13,
        'Then check with npx turtle doctor',
      ],
    )
  }
  if (trust.by === 'read') {
    return output({ trusted: false, pushed: DOWNLOADS, reason: 'missing', fingerprint }, [
      `ca: tunnel's CA is not among the device's user certificates: it is in ${DOWNLOADS}`,
      ...INSTALL,
      'Then check with npx turtle doctor',
    ])
  }
  // adb may not read the device's certificates, and turtle has not seen it decrypt through this
  // CA: it may have it all the same, installed before turtle kept what it saw, or by hand, where
  // the device did not refuse tunnel's certificate
  const { was: seen } = trust
  if (refusal !== undefined) {
    return output(
      {
        trusted: false,
        pushed: DOWNLOADS,
        reason: 'refused',
        fingerprint,
        refused: refusal.host,
        ...(seen && { was: seen }),
      },
      [
        `ca: ${untrusted(refusal, fingerprint, seen)}. The CA is in ${DOWNLOADS}`,
        ...INSTALL,
        'Where it went on after that refusal, the next HTTPS tunnel decrypts of it ends this',
        'Then check with npx turtle doctor',
      ],
    )
  }
  return output(
    {
      trusted: false,
      pushed: DOWNLOADS,
      reason: seen ? 'other' : 'unseen',
      fingerprint,
      ...(seen && { was: seen }),
    },
    [
      seen
        ? `ca: turtle saw the device decrypt HTTPS through other CAs, the last ` +
          `${short(seen.fingerprint)} on ${local(seen.at).slice(0, 10)}, and never through tunnel's, ` +
          short(fingerprint)
        : "ca: turtle cannot tell whether the device trusts tunnel's CA: adb cannot read its " +
          'certificates, and tunnel has decrypted no HTTPS of it on this machine yet',
      `Installed already? Then there is nothing to install: ${compare(fingerprint)}. The first ` +
        'case or session whose App sends HTTPS through tunnel has turtle know it',
      `Else install it on the device: ${STEPS}`,
      ANDROID_13,
      'npx turtle doctor says what turtle knows of it',
    ],
  )
}

/** What device prepare changed on a device, by its id, with what it was: the global proxy, and
 *  the port adb reverse forwarded (device-proxy-keep-restore) */
interface Changed {
  proxy?: { was: string; set: string }
  /** By the device's port adb reverse forwards */
  reverse?: Record<string, { was: number | null; set: number }>
}

/** The file of what device prepare changed: beside the one of what turtle saw devices decrypt */
export function proxiesFile(): string {
  return join(dirname(trustFile()), 'proxies.json')
}

function kept(): Record<string, Changed> {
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
function write(all: Record<string, Changed>): void {
  const file = proxiesFile()
  mkdirSync(dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}`
  writeFileSync(temporary, `${JSON.stringify(all, null, 2)}\n`)
  renameSync(temporary, file)
}

/** Keeps what prepare is about to change. A proxy still what prepare set before, which reads as
 *  another now that this machine's address or the tunnel's port moved, keeps what it was then, the
 *  person's own; one the person changed since is what it was. A port adb reverse forwards keeps
 *  what it was the first time: a cable out leaves it forwarded nowhere, which is not the person's */
function keep(
  id: string,
  change: {
    proxy?: { was: string; set: string }
    reverse?: { port: number; was: number | null; set: number }
  },
): void {
  const all = kept()
  const before = all[id] ?? {}
  if (change.proxy) {
    const ours = before.proxy !== undefined && before.proxy.set === change.proxy.was
    before.proxy = { was: ours ? before.proxy!.was : change.proxy.was, set: change.proxy.set }
  }
  if (change.reverse) {
    const { port, was, set } = change.reverse
    const first = before.reverse?.[port]
    before.reverse = { ...before.reverse, [port]: { was: first ? first.was : was, set } }
  }
  all[id] = before
  write(all)
}

/** turtle device restore: puts back what device prepare changed on the device, where it is still
 *  what prepare set; what the person changed since is left, and said */
async function restore(
  project: ReturnType<typeof projectOf>,
  named: string | undefined,
  { adb, driver }: { adb: Adb; driver?: () => Driver },
): Promise<Output> {
  const projectName = project.name
  const hint = 'mobilecli devices lists the devices it sees'
  const listed = await listDevices('android', driver?.()).catch((error) => {
    const said = `mobilecli cannot list the devices: ${(error as Error).message}`
    throw deviceNotReady(error, hint) ?? new TurtleError('DEVICE_NOT_READY', said, { hint })
  })
  const { id } = deviceOf(listed, project, named)
  const serial = await serialOf(adb, id)
  const all = kept()
  const change = all[id]
  const head = `${projectName}: ${serial}`
  if (change === undefined) {
    return {
      data: { project: projectName, serial, restored: false },
      text: `${head}\nNothing to put back: device prepare changed nothing on it\n`,
    }
  }
  const lines = [head]
  const data: Record<string, unknown> = { project: projectName, serial, restored: true }
  // What is put back is forgotten as it goes: a failure after leaves the rest to do again
  const forget = (piece: () => void) => {
    piece()
    if (change.proxy === undefined && Object.keys(change.reverse ?? {}).length === 0) delete all[id]
    write(all)
  }
  if (change.proxy !== undefined) {
    const { was, set } = change.proxy
    const get = ['-s', serial, 'shell', 'settings', 'get', 'global', 'http_proxy']
    const now = String(await adb(get)).trim()
    const back = ['null', ''].includes(was) ? ':0' : was
    if (now === set) {
      await adb(['-s', serial, 'shell', 'settings', 'put', 'global', 'http_proxy', back])
      lines.push(`proxy: ${set}, put back to ${back}`)
      data.proxy = { was: now, now: back, changed: true }
    } else {
      lines.push(`proxy: ${now}, not the ${set} device prepare set: left as it is`)
      data.proxy = { was: now, now, changed: false }
    }
    forget(() => delete change.proxy)
  }
  const reverses: object[] = []
  for (const [at, { was, set }] of Object.entries(change.reverse ?? {})) {
    const port = Number(at)
    const now = await reverseOf(adb, serial, port)
    if (now === set) {
      await adb(
        was === null
          ? ['-s', serial, 'reverse', '--remove', `tcp:${port}`]
          : ['-s', serial, 'reverse', `tcp:${port}`, `tcp:${was}`],
      )
      lines.push(
        `adb reverse: port ${port}, ${was === null ? 'forwarded no more' : `forwarded to ${was} again`}`,
      )
      reverses.push({ port, was: now, now: was, changed: true })
    } else {
      const to = now === null ? 'nowhere' : `to ${now}`
      lines.push(
        `adb reverse: port ${port} forwarded ${to}, not as device prepare set it: left as it is`,
      )
      reverses.push({ port, was: now, now, changed: false })
    }
    forget(() => delete change.reverse![at])
  }
  if (reverses.length > 0) data.reverse = reverses
  return { data, text: `${lines.join('\n')}\n` }
}
