// The run's half of net (A§4.6): Playwright's globalSetup, after Mobilewright's device pool, when
// turtle.config.ts names a tunnel. It connects to each tunnel the run's devices go through, which
// has to be running already: a device's instance it makes the project's tunnel again first
// (per-device-tunnel), and each it sets to answer from the recordings of the config's session;
// the cases do the rest. Playwright run alone, whose devices turtle cannot tell, it does so for
// every instance the project's tunnel has opened. Under turtle run, each Android device's proxy is
// pointed at its tunnel as well, and what this resolves with puts it back: Playwright calls it once
// the workers are done, after a Ctrl-C too (net-no-app-change).
import { dirname } from 'node:path'
import type { NetConfig } from './config.ts'
import { type Adb, adb as realAdb } from './engine/android.ts'
import { TurtleError } from './errors.ts'
import {
  deviceTunnel,
  holdsRules,
  prepareTunnel,
  syncInstances,
  tunnelHealth,
  tunnelsOf,
} from './net.ts'
import { type Device, holdProxy, releaseProxy } from './proxy.ts'
import { RUN_ANDROID, RUN_DEVICES } from './run.ts'
import { listSessions } from './session/state.ts'

/** Where a failure of this setup leaves its code and hint, as JSON: Playwright hands its reporters
 *  the error as text alone, and turtle's reporter, in this process too, reads them here, for the
 *  exit code a tunnel out of reach has (A§7.7) */
export const SETUP_FAILURE = 'TURTLE_SETUP_FAILURE'

/** Playwright hands it the config, whose metadata holds turtle's own, and nothing else: `adb` is a
 *  test's */
export default async function setup(
  config: {
    configFile?: string
    projects?: readonly { use?: { platform?: string } }[]
    metadata: { turtle: { net: NetConfig } }
  },
  { adb = realAdb }: { adb?: Adb } = {},
): Promise<(() => Promise<void>) | undefined> {
  const { net } = config.metadata.turtle
  if (net === false) return undefined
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
  // The Android devices of the run, and those whose proxy it holds till it ends
  const android = JSON.parse(process.env[RUN_ANDROID] ?? '[]') as (Device & { project: string })[]
  const proxied: typeof android = []
  const by = { pid: process.pid }
  const release = async () => {
    for (const device of proxied) {
      // The run's result is the cases': a device that went away keeps its proxy, for doctor to name
      await releaseProxy(adb, device, by).catch((error: unknown) => {
        const restore = `npx turtle device restore --project ${device.project} --device ${device.id}`
        process.stderr.write(
          `turtle: the proxy of ${device.id} is not put back: ${(error as Error).message}. ` +
            `${restore} does, once the device answers\n`,
        )
      })
    }
  }
  try {
    if (run === undefined) {
      for (const adminUrl of tunnelsOf(net)) await prepareTunnel({ adminUrl, session })
      // And the instances the cases' devices go through, which ones turtle cannot tell
      for (const adminUrl of await syncInstances(net.adminUrl, held)) {
        await prepareTunnel({ adminUrl, session })
      }
      return undefined
    }
    // adminUrl's, where a device of the run goes through it: none of those turtle run hands over,
    // Android's and iOS simulators', each with an instance, or a project's on a real iOS device
    const others = (config.projects ?? []).some(({ use }) => use?.platform !== 'android')
    if (run.length === 0 || others) await prepareTunnel({ adminUrl: net.adminUrl, session })
    // Each device's from the project's tunnel as it is now, but where a session of this directory
    // is open on the device: its rules stay as the session left them
    for (const id of run) {
      const sync = !held.includes(id)
      const adminUrl = await deviceTunnel(net, id, { sync })
      await prepareTunnel({ adminUrl, session })
      const device = android.find((each) => each.id === id)
      if (device === undefined || proxied.includes(device)) continue
      await holdProxy(adb, device, await tunnelHealth(adminUrl), by)
      proxied.push(device)
    }
    return release
  } catch (error) {
    await release()
    if (error instanceof TurtleError) {
      const { code, message, hint } = error
      process.env[SETUP_FAILURE] = JSON.stringify({ code, message, hint })
    }
    throw error
  }
}
