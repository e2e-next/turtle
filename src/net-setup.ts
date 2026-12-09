// The run's half of net (A§4.6): Playwright's globalSetup, after Mobilewright's device pool, when
// turtle.config.ts names a tunnel. It connects to each tunnel the run's devices go through, which
// has to be running already: a device's instance it makes the project's tunnel again first
// (per-device-tunnel), and each it sets to answer from the recordings of the config's session;
// the cases do the rest. Playwright run alone, whose devices turtle cannot tell, it does so for
// every instance the project's tunnel has opened.
import { dirname } from 'node:path'
import type { NetConfig } from './config.ts'
import { TurtleError } from './errors.ts'
import { deviceTunnel, holdsRules, prepareTunnel, syncInstances, tunnelsOf } from './net.ts'
import { RUN_DEVICES } from './run.ts'
import { listSessions } from './session/state.ts'

/** Where a failure of this setup leaves its code and hint, as JSON: Playwright hands its reporters
 *  the error as text alone, and turtle's reporter, in this process too, reads them here, for the
 *  exit code a tunnel out of reach has (A§7.7) */
export const SETUP_FAILURE = 'TURTLE_SETUP_FAILURE'

/** Playwright hands it the config, whose metadata holds turtle's own */
export default async function setup(config: {
  configFile?: string
  projects?: readonly { use?: { platform?: string } }[]
  metadata: { turtle: { net: NetConfig } }
}): Promise<void> {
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
      const sync = !held.includes(id)
      const adminUrl = await deviceTunnel(net, id, { sync })
      await prepareTunnel({ adminUrl, session })
    }
  } catch (error) {
    if (error instanceof TurtleError) {
      const { code, message, hint } = error
      process.env[SETUP_FAILURE] = JSON.stringify({ code, message, hint })
    }
    throw error
  }
}
