// The run's half of net (A§4.6): Playwright's globalSetup, after Mobilewright's device pool, when
// turtle.config.ts names a tunnel. It connects to each tunnel the run's devices go through, which
// has to be running already: a device's instance it makes the project's tunnel again first
// (per-device-tunnel), and each it sets to answer from the recordings of the config's session;
// the cases do the rest. Playwright run alone, whose devices turtle cannot tell, it does so for
// every instance the project's tunnel has opened. Under turtle run, each Android device's proxy is
// pointed at its tunnel as well, and net-teardown puts it back as the run ends, a Ctrl-C among its
// ends (net-no-app-change), and so any signal that asks it to stop (proxy-never-left).
import { dirname } from 'node:path'
import type { NetConfig } from './config.ts'
import { type Adb, adbApart } from './engine/android.ts'
import { TurtleError } from './errors.ts'
import {
  deviceTunnel,
  holdsRules,
  prepareTunnel,
  syncInstances,
  tunnelHealth,
  tunnelsOf,
} from './net.ts'
import { type Device, holdProxy, proxyLeft, releaseProxy, RUN_OR_SESSION } from './proxy.ts'
import { RUN_ANDROID, RUN_DEVICES } from './run.ts'
import { listSessions } from './session/state.ts'

/** Where a failure of this setup leaves its code and hint, as JSON: Playwright hands its reporters
 *  the error as text alone, and turtle's reporter, in this process too, reads them here, for the
 *  exit code a tunnel out of reach has (A§7.7) */
export const SETUP_FAILURE = 'TURTLE_SETUP_FAILURE'

/** An Android device of the run */
type Phone = Device & { project: string }

/** What the setup has of the run's end: the devices whose proxy it set, or is setting; the setup
 *  itself, which the end waits for where a Ctrl-C caught it; and the end, once it has begun */
let phones: Phone[] = []
let setting: Promise<void> | undefined
let ending: Promise<void> | undefined
let adb: Adb = adbApart

/** Playwright hands it the config, whose metadata holds turtle's own, and nothing else: `adb` is a
 *  test's */
export default function setup(config: RunConfig, deps: { adb?: Adb } = {}): Promise<void> {
  ;({ adb = adbApart } = deps)
  phones = []
  ending = undefined
  setting = ready(config)
  return setting
}

/** What else asks a run to stop: kill, a CI job cancelled and a coding agent's stop send SIGTERM, the
 *  last with a SIGKILL a second or so after; a terminal that is closed sends SIGHUP. Playwright
 *  listens to none of them, and the run ended there and then, its proxies left (proxy-never-left) */
const STOPS = ['SIGTERM', 'SIGHUP'] as const

/** Has the run end as at a Ctrl-C, Playwright's teardown and the cases' with it. One more, once
 *  nobody listens to a Ctrl-C either, ends it as it would have */
function stop(signal: NodeJS.Signals): void {
  // A terminal that is closed takes no more of what the run says, which would end it here
  for (const stream of [process.stdout, process.stderr]) stream.on('error', () => {})
  if (process.emit('SIGINT')) return
  for (const each of STOPS) process.off(each, stop)
  process.kill(process.pid, signal)
}

/** Puts each device's proxy back. A Ctrl-C has it begin at once: Playwright ends its teardown, and
 *  this with it, at another a second or more later */
export function release(): Promise<void> {
  ending ??= (async () => {
    process.off('SIGINT', release)
    await setting?.catch(() => {})
    const by = { pid: process.pid }
    await Promise.all(
      phones.map(async (phone) => {
        let why = ''
        await releaseProxy(adb, phone, by).catch((error: unknown) => {
          why = `: ${(error as Error).message}`
        })
        // One the setup failed on and could not put back is left too, with nothing to release
        if (why === '' && proxyLeft(phone.id)?.whose !== RUN_OR_SESSION) return
        // The run's result is the cases': a device that went away keeps its proxy, for doctor to name
        const restore = `npx turtle device restore --project ${phone.project} --device ${phone.id}`
        process.stderr.write(
          `turtle: the proxy of ${phone.id} is not put back${why}. ${restore} does, once the ` +
            'device answers\n',
        )
      }),
    )
  })()
  return ending
}

interface RunConfig {
  configFile?: string
  projects?: readonly { use?: { platform?: string } }[]
  metadata: { turtle: { net: NetConfig } }
}

async function ready(config: RunConfig): Promise<void> {
  const { net } = config.metadata.turtle
  if (net === false) return
  const { session } = net
  // Without the devices turtle run found, as when Playwright runs alone, every tunnel the config
  // names is the run's
  const devices = process.env[RUN_DEVICES]
  const run = devices === undefined ? undefined : (JSON.parse(devices) as string[])
  const cwd = config.configFile === undefined ? process.cwd() : dirname(config.configFile)
  // A session of this directory open on a device keeps its rules there: no sync for its device
  const held = listSessions(cwd)
    .filter(holdsRules)
    .map(({ device }) => device.id)
  const android = JSON.parse(process.env[RUN_ANDROID] ?? '[]') as Phone[]
  if (android.length > 0) {
    process.once('SIGINT', release)
    for (const signal of STOPS) process.on(signal, stop)
  }
  try {
    if (run === undefined) {
      for (const adminUrl of tunnelsOf(net)) await prepareTunnel({ adminUrl, session })
      // And the instances the cases' devices go through, which ones turtle cannot tell
      for (const adminUrl of await syncInstances(net.adminUrl, held)) {
        await prepareTunnel({ adminUrl, session })
      }
      return
    }
    // adminUrl's, where a device of the run goes through it: none of those turtle run hands over,
    // Android's and iOS simulators', each with an instance, or a project's on a real iOS device
    const others = (config.projects ?? []).some(({ use }) => use?.platform !== 'android')
    if (run.length === 0 || others) await prepareTunnel({ adminUrl: net.adminUrl, session })
    // Each device's from the project's tunnel as it is now, but where a session of this directory
    // is open on the device: its rules stay as the session left them
    for (const id of run) {
      // Stopped as it set the last one's
      if (ending !== undefined) return
      const sync = !held.includes(id)
      const adminUrl = await deviceTunnel(net, id, { sync })
      await prepareTunnel({ adminUrl, session })
      const phone = android.find((each) => each.id === id)
      if (phone === undefined || phones.includes(phone)) continue
      const health = await tunnelHealth(adminUrl)
      phones.push(phone)
      await holdProxy(adb, phone, health, { pid: process.pid })
    }
  } catch (error) {
    if (error instanceof TurtleError) {
      const { code, message, hint } = error
      process.env[SETUP_FAILURE] = JSON.stringify({ code, message, hint })
    }
    throw error
  }
}
