// turtle device prepare (spec, CLI): a project's device made ready for tunnel. Tunnel's CA is put in
// its Downloads, with the steps that install it from Settings, which a person takes. turtle does not
// drive Settings itself (plan, Rollback, the first thing cut): Android 11 and later may want a
// screen lock set first, a change to the system, and the one emulator turtle is tried on takes no
// change to its CA. Android only. A device turtle knows to trust the CA gets none, and no steps
// (ca-management): a CA is installed once, and a person is not asked for it again. Its proxy a run
// and a session set as they start and put back as they end (net-no-app-change): prepare says what
// it is, and changes nothing of it. On an iOS simulator (ios-net-simulator) turtle installs the CA
// itself, with simctl, and sets no proxy: each launch it makes sends the App's requests to its
// tunnel (src/proxy.ts). On a real iPhone (ios-real-device) it builds mobilecli's agent, signs it for
// the person's own team and puts it there; its CA is a person's to install (docs/ca.md).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  aloneOn,
  BUILD,
  compare,
  local,
  ON_ALREADY,
  refusalOf,
  refused,
  short,
  trustOf,
  untrusted,
} from './ca-trust.ts'
import { type Adb, route, serialOf } from './engine/android.ts'
import { exec, type Exec } from './engine/ios-app.ts'
import { addCa, forgetProxy, keptProxy, removeCa, trustsCa } from './engine/ios-net.ts'
import { prepareAgent } from './engine/ios-agent.ts'
import { dayOf } from './engine/ios-device.ts'
import {
  deviceNotReady,
  type Driver,
  listDevices,
  mobilecliBinary,
  mobilecliVersion,
} from './engine/mobilewright.ts'
import type { NetConfig } from './config.ts'
import { TurtleError } from './errors.ts'
import { loadConfig } from './load-config.ts'
import { deviceTunnel, tunnelFor, tunnelHealth } from './net.ts'
import { prepared, proxyHolders, proxyLeft, putBackLeft, writePrepared } from './proxy.ts'
import {
  forgetSettings,
  holderOf,
  type Kept,
  keptSettings,
  placeName,
  type PutBack,
  putBackIosSettings,
  putBackSettings,
} from './settings.ts'
import { deviceOf, projectOf } from './session/ops.ts'
import { wifiProxy } from './wifi-proxy.ts'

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

/** turtle device prepare|restore [--project p] [--device id] [--team t --prefix p], in the
 *  directory `cwd` */
export async function device(
  args: readonly string[],
  {
    project: name,
    device: named,
    ...signing
  }: { project?: string; device?: string; team?: string; prefix?: string },
  {
    cwd,
    adb,
    driver,
    exec: run = exec,
  }: { cwd: string; adb: Adb; driver?: () => Driver; exec?: Exec },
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
  const { net } = config.metadata.turtle
  const noNet = () =>
    new TurtleError('CONFIG_INVALID', 'turtle.config.ts has no net: no tunnel to point at', {
      hint: "net: { adminUrl: 'http://127.0.0.1:8000' } names tunnel's admin port",
    })
  const signs = Object.values(signing).some((each) => each !== undefined)
  const unsigned = () =>
    new TurtleError('USAGE', '--team and --prefix are for device prepare on a real iPhone', {
      hint: 'They sign the agent turtle builds for it: nothing else is signed',
    })
  if (project.use.platform === 'ios') {
    const { id, type } = await iosOf(project, named, driver)
    if (type !== 'simulator' && args[0] === 'prepare')
      return preparePhone(project, id, signing, run, net)
    if (signs) throw unsigned()
    if (type !== 'simulator') {
      throw new TurtleError(
        'USAGE',
        `${id} of project ${project.name} is a real iOS device: device restore works on an iOS ` +
          'simulator, and on Android',
        {
          hint:
            'turtle leaves nothing to put back on a real iPhone: what it sets there is in the ' +
            "App's launch. docs/ca.md says how to take tunnel's CA off it",
        },
      )
    }
    if (args[0] === 'restore') return restoreSimulator(project, id, run)
    if (!net) throw noNet()
    return prepareSimulator(project, id, net, run)
  }
  if (signs) throw unsigned()
  if (args[0] === 'restore') return restore(project, named, { adb, driver })
  if (!net) throw noNet()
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
  const own = health.proxy.port
  const at = await route(adb, serial, { own, lanIps: health.proxy.lan_ips })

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
    alone ? refusalOf(adminUrl, at.via, after) : Promise.resolve(undefined)
  // None where adb reads the CA is not there, which says it all; whenever it was where turtle
  // cannot tell (ca-refusal-unknown-trust)
  const refusal =
    trust.by === 'read'
      ? trust.trusted
        ? await refusalSince()
        : undefined
      : await refusalSince(trust.by === 'seen' ? trust.at : undefined)
  const onNetwork = at.where === 'network' ? ', on its network' : ''
  const head = [
    `${project.name}: ${serial}`,
    at.via === 'reverse'
      ? `proxy: ${at.proxy}${onNetwork}, through adb reverse to tunnel's, port ${own}: left as it is`
      : at.via === 'emulator' || at.via === 'lan'
        ? `proxy: ${at.proxy}, tunnel's already${onNetwork}: left as it is`
        : `proxy: ${at.proxy || 'none'}${onNetwork}; a run and a session set tunnel's as they ` +
          'start, and put it back as they end',
  ]
  const proxied = { was: at.global, now: at.global, changed: false, via: at.via }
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

/** The settings a run or a session left on the device, as turtle keeps them, put back by `back`
 *  and forgotten, each place said in `lines`: left where a turtle running now or a session open
 *  holds them, and undefined where none are kept (doctor-settings-leftover) */
async function settingsBack(
  id: string,
  lines: string[],
  back: (kept: Kept) => Promise<PutBack>,
): Promise<PutBack | { holder: string; changed: false } | undefined> {
  const left = keptSettings(id)
  if (left === undefined) return undefined
  const holder = holderOf(left)
  if (holder !== undefined) {
    const set = Object.entries(left.settings).map(([name, value]) => `${name} ${value}`)
    lines.push(
      `settings: ${set.join(', ')}, set by ${holder}, which puts them back: left as they are`,
    )
    return { holder, changed: false }
  }
  const done = await back(left)
  forgetSettings(id, left.by)
  for (const { at, was, now, changed } of done) {
    const { set } = left.places[at]!
    lines.push(
      changed
        ? `settings: ${placeName(at)} ${set}, put back to ${now ?? 'none, the default'}`
        : was === set
          ? `settings: ${placeName(at)} ${set}: the device had none before, which Android ` +
            'cannot set back: left as it is'
          : `settings: ${placeName(at)} ${was}, not the ${set} a run or a session set: left as it is`,
    )
  }
  return done
}

/** turtle device restore: puts back the settings and the proxy a run or a session left on the
 *  device, and the proxy a device prepare of before set for good, where each place holds what it set
 *  still (doctor-settings-leftover, net-no-app-change); what the person changed since is left, and
 *  said, and so is what a turtle running now or a session open holds */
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
  const left = keptSettings(id)
  const head = `${projectName}: ${serial}`
  const holders = proxyHolders(id)
  if (proxyLeft(id) === undefined && left === undefined && holders.length === 0) {
    return {
      data: { project: projectName, serial, restored: false },
      text:
        `${head}\nNothing to put back: no run or session left its proxy or settings on it, nor a ` +
        'device prepare its proxy\n',
    }
  }
  const lines = [head]
  const settings = await settingsBack(id, lines, (kept) => putBackSettings(adb, serial, kept))
  const proxies = await putBackLeft(adb, { id, serial })
  // Nothing done where they are another's still (review 4)
  const restored = proxies.length > 0 || (settings !== undefined && !('holder' in settings))
  const data: Record<string, unknown> = { project: projectName, serial, restored }
  if (settings !== undefined) data.settings = settings
  if (holders.length > 0) {
    const holder = holders.join(', and by ')
    lines.push(`proxy: held by ${holder}, which puts it back as it ends: left as it is`)
    data.proxy = { holder, changed: false }
  }
  const reverses: object[] = []
  for (const { port, was, now, changed, whose, set } of proxies) {
    if (port === undefined) {
      lines.push(
        changed
          ? `proxy: ${set}, put back to ${now}`
          : `proxy: ${was}, not the ${set} ${whose} set: left as it is`,
      )
      data.proxy = { was, now, changed }
      continue
    }
    const to = now === null ? 'nowhere' : `to ${now}`
    lines.push(
      changed
        ? `adb reverse: port ${port}, ${now === null ? 'forwarded no more' : `forwarded ${to} again`}`
        : String(now) === set
          ? `adb reverse: port ${port} forwarded ${to} still: the device's proxy goes through it`
          : `adb reverse: port ${port} forwarded ${to}, not as ${whose} set it: left as it is`,
    )
    reverses.push({
      port,
      was: was === null ? null : Number(was),
      now: now === null ? null : Number(now),
      changed,
    })
  }
  if (reverses.length > 0) data.reverse = reverses
  if (lines.length === 1) lines.push('Nothing to put back: the phone has done it itself')
  return { data, text: `${lines.join('\n')}\n` }
}

/** The iOS device of the project that device prepare or restore works on */
async function iosOf(
  project: ReturnType<typeof projectOf>,
  named: string | undefined,
  driver: (() => Driver) | undefined,
): Promise<{ id: string; type: string }> {
  const hint = 'mobilecli devices lists the devices it sees'
  const listed = await listDevices('ios', driver?.()).catch((error) => {
    const said = `mobilecli cannot list the devices: ${(error as Error).message}`
    throw deviceNotReady(error, hint) ?? new TurtleError('DEVICE_NOT_READY', said, { hint })
  })
  return deviceOf(listed, project, named)
}

/** device prepare on a real iPhone: mobilecli's agent built for it, signed and put there. What is
 *  left is a person's, on the iPhone (ios-real-device) */
async function preparePhone(
  project: ReturnType<typeof projectOf>,
  id: string,
  signing: { team?: string; prefix?: string },
  run: Exec,
  net: NetConfig,
): Promise<Output> {
  const binary = mobilecliBinary()
  const done = await prepareAgent(run, id, signing, {
    binary,
    version: mobilecliVersion(binary),
    say: (line) => process.stderr.write(`${line}\n`),
  })
  const { bundleId, version, until, problem } = done
  const again = `npx turtle device prepare --project ${project.name}`
  const day = until && dayOf(until)
  // With its tunnel down, doctor says it once it is up
  const proxy =
    net === false
      ? undefined
      : await tunnelHealth(tunnelFor(net, id)).then(
          (tunnel) => wifiProxy(tunnel.proxy),
          () => undefined,
        )
  return {
    data: {
      project: project.name,
      device: id,
      agent: { bundleId, version, ...done.signing, ...(until && { until: until.toISOString() }) },
      starts: problem === undefined,
      ...(problem && { problem: problem.said }),
    },
    text:
      [
        `${project.name}: ${id}`,
        `agent: Turtle Runner ${version}, signed for team ${done.signing.team}` +
          (day === undefined
            ? ''
            : `, till ${day}, which a prepare before then keeps, as Xcode keeps its profile: once it has passed, ${again} puts a new one there`),
        ...(problem === undefined
          ? []
          : [
              `It does not start yet: ${problem.said}`,
              ...(problem.hint === undefined ? [] : [problem.hint]),
            ]),
        'On the iPhone, once: Settings > Developer > Enable UI Automation. Keep it on its cable and ' +
          'unlocked while turtle drives it',
        "Tunnel's CA is yours to install on it, once: docs/ca.md",
        ...(proxy === undefined ? [] : [`${proxy[0]!.toUpperCase()}${proxy.slice(1)}`]),
        'Then check with npx turtle doctor',
      ].join('\n') + '\n',
  }
}

/** device prepare on an iOS simulator: its own tunnel, an instance of the project's, made where
 *  there is none, which each launch turtle makes has the App go through; tunnel's CA installed as a
 *  trusted root where it is not one, which device restore takes out again */
async function prepareSimulator(
  project: ReturnType<typeof projectOf>,
  id: string,
  net: Exclude<NetConfig, false>,
  run: Exec,
): Promise<Output> {
  const adminUrl = await deviceTunnel(net, { id, platform: 'ios', type: 'simulator' })
  const health = await tunnelHealth(adminUrl)
  const proxy = `127.0.0.1:${health.proxy.port}`
  const fingerprint = health.ca_fingerprint
  const head = [
    `${project.name}: ${id}`,
    `proxy: none set on the simulator; each launch turtle makes sends the App's ` +
      `requests to ${proxy}, its tunnel's, ${adminUrl}`,
  ]
  const data = { project: project.name, device: id, adminUrl, proxy: { argument: proxy } }
  if (await trustsCa(run, id, fingerprint)) {
    return {
      data: { ...data, ca: { trusted: true, installed: false, fingerprint } },
      text:
        [
          ...head,
          `ca: tunnel's CA, ${short(fingerprint)}, is among its trusted roots: nothing to install`,
        ].join('\n') + '\n',
    }
  }
  const pem = Buffer.from(await (await fetch(`${adminUrl}/ca.pem`)).arrayBuffer())
  // Kept before it changes, for device restore to take out
  const all = prepared()
  const cas = all[id]?.cas ?? []
  if (!cas.includes(fingerprint)) {
    writePrepared({ ...all, [id]: { ...all[id], cas: [...cas, fingerprint] } })
  }
  await addCa(run, id, pem)
  if (!(await trustsCa(run, id, fingerprint))) {
    throw new TurtleError(
      'DEVICE_NOT_READY',
      `simctl keychain added tunnel's CA, ${short(fingerprint)}, and ${id} does not trust it`,
      {
        hint: `${compare(fingerprint)}; xcrun simctl keychain ${id} reset starts its keychain over`,
      },
    )
  }
  return {
    data: { ...data, ca: { trusted: true, installed: true, fingerprint } },
    text:
      [
        ...head,
        `ca: tunnel's CA, ${short(fingerprint)}, installed as a trusted root`,
        `Take it out: npx turtle device restore --project ${project.name} --device ${id}`,
      ].join('\n') + '\n',
  }
}

/** device restore on an iOS simulator: the CA device prepare installed taken out, and the proxy
 *  the App kept from turtle's launches forgotten, so that a launch of a person's goes past tunnel;
 *  the global defaults a run or a session left on it put back, as restore puts Android's settings
 *  back (doctor-settings-leftover) */
async function restoreSimulator(
  project: ReturnType<typeof projectOf>,
  id: string,
  run: Exec,
): Promise<Output> {
  const { bundleId } = project.use
  const lines = [`${project.name}: ${id}`]
  const data: Record<string, unknown> = { project: project.name, device: id }
  // Each CA taken out is forgotten as it goes: a failure after leaves the rest to do again
  const all = prepared()
  const cas = all[id]?.cas ?? []
  for (const ca of cas) {
    await removeCa(run, id, ca)
    all[id]!.cas = all[id]!.cas!.filter((each) => each !== ca)
    if (all[id]!.cas!.length === 0) delete all[id]!.cas
    if (Object.keys(all[id]!).length === 0) delete all[id]
    writePrepared(all)
    lines.push(`ca: tunnel's CA, ${short(ca)}, which device prepare installed: taken out`)
  }
  data.ca = { removed: cas }
  // An App not installed kept none
  const proxy = bundleId === undefined ? null : await keptProxy(run, id, bundleId).catch(() => null)
  if (proxy !== null) {
    await forgetProxy(run, id, bundleId!)
    lines.push(`proxy: the App kept ${proxy} from turtle's launches: forgotten`)
  }
  data.proxy = { forgotten: proxy }
  const settings = await settingsBack(id, lines, (left) => putBackIosSettings(run, id, left))
  if (settings !== undefined) data.settings = settings
  if (proxy === null && cas.length === 0 && settings === undefined)
    lines.push('Nothing to put back')
  return { data, text: `${lines.join('\n')}\n` }
}
