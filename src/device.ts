// turtle device prepare (spec, CLI): a project's device made ready for tunnel. Its proxy is pointed
// at tunnel's where it is not already, and tunnel's CA is put in its Downloads, with the steps that
// install it from Settings, which a person takes. turtle does not drive Settings itself (plan,
// Rollback, the first thing cut): Android 11 and later may want a screen lock set first, a change
// to the system, and the one emulator turtle is tried on takes no change to its CA. Android only.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Adb, serialOf } from './engine/android.ts'
import { deviceNotReady, type Driver, listDevices } from './engine/mobilewright.ts'
import { TurtleError } from './errors.ts'
import { loadConfig } from './load-config.ts'
import { type Health, tunnelFor, tunnelHealth } from './net.ts'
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
const INSTALL = [
  'Install it on the device: Settings > Security > Encryption & credentials > Install a ' +
    'certificate > CA certificate, and pick tunnel-ca.pem in Download.',
  'On Android 13 and later, Security is Security & privacy > More security & privacy; Android ' +
    'may ask for a screen lock first.',
]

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

/** turtle device prepare [--project p], in the directory `cwd` */
export async function device(
  args: readonly string[],
  { project: name }: { project?: string },
  { cwd, adb, driver }: { cwd: string; adb: Adb; driver?: () => Driver },
): Promise<Output> {
  if (args.length !== 1 || args[0] !== 'prepare') {
    throw new TurtleError('USAGE', 'turtle device takes prepare [--project p]', {
      hint: 'turtle --help lists the commands and options',
    })
  }
  const config = await loadConfig(cwd)
  const project = projectOf(config, name)
  if (project.use.platform !== 'android') {
    throw new TurtleError(
      'USAGE',
      `project ${project.name} is ${project.use.platform}: device prepare is Android only in ` +
        'this version',
    )
  }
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
  const { id } = deviceOf(listed, project)
  // The device's own tunnel, where net.devices gives it one (stage 2)
  const adminUrl = tunnelFor(net, id)
  const health = await tunnelHealth(adminUrl)
  const serial = await serialOf(adb, id)
  const shell = (...command: string[]) => adb(['-s', serial, 'shell', ...command])

  // tunnel's already where doctor would say so: its port, at 10.0.2.2 or this machine's address
  const was = String(await shell('settings', 'get', 'global', 'http_proxy')).trim()
  const tunnels = ['10.0.2.2', ...health.proxy.lan_ips].map(
    (host) => `${host}:${health.proxy.port}`,
  )
  const changed = !tunnels.includes(was)
  const now = changed ? proxyFor(serial, health) : was
  if (changed) await shell('settings', 'put', 'global', 'http_proxy', now)

  // adb pushes a file, which lives no longer than the push
  const pem = Buffer.from(await (await fetch(`${adminUrl}/ca.pem`)).arrayBuffer())
  const dir = mkdtempSync(join(tmpdir(), 'turtle-ca-'))
  try {
    writeFileSync(join(dir, 'tunnel-ca.pem'), pem)
    await adb(['-s', serial, 'push', join(dir, 'tunnel-ca.pem'), DOWNLOADS])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }

  const lines = [
    `${project.name}: ${serial}`,
    changed
      ? `proxy: was ${was}; set to ${now}, tunnel's`
      : `proxy: ${now}, tunnel's already: left as it is`,
    `ca: tunnel's CA is in ${DOWNLOADS}`,
    ...INSTALL,
    'Then check with npx turtle doctor',
  ]
  return {
    data: {
      project: project.name,
      serial,
      proxy: { was, now, changed },
      ca: { pushed: DOWNLOADS },
    },
    text: `${lines.join('\n')}\n`,
  }
}
