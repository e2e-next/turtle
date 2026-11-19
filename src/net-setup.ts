// The run's half of net (A§4.6): Playwright's globalSetup, after Mobilewright's device pool, when
// turtle.config.ts names a tunnel. It connects to each tunnel the run's devices go through, which
// has to be running already, and sets it to answer from the recordings of the config's session;
// the cases do the rest.
import type { NetConfig } from './config.ts'
import { TurtleError } from './errors.ts'
import { prepareTunnel, tunnelsOf } from './net.ts'

/** Where a failure of this setup leaves its code and hint, as JSON: Playwright hands its reporters
 *  the error as text alone, and turtle's reporter, in this process too, reads them here, for the
 *  exit code a tunnel out of reach has (A§7.7) */
export const SETUP_FAILURE = 'TURTLE_SETUP_FAILURE'

/** The devices turtle run found for the run, as a JSON array of ids: without it, as when Playwright
 *  runs alone, every tunnel the config names is the run's (stage 2) */
export const RUN_DEVICES = 'TURTLE_DEVICES'

/** Playwright hands it the config, whose metadata holds turtle's own */
export default async function setup(config: {
  metadata: { turtle: { net: NetConfig } }
}): Promise<void> {
  const { net } = config.metadata.turtle
  if (net === false) return
  const devices = process.env[RUN_DEVICES]
  const run = devices === undefined ? undefined : (JSON.parse(devices) as string[])
  try {
    for (const adminUrl of tunnelsOf(net, run)) {
      await prepareTunnel({ adminUrl, session: net.session })
    }
  } catch (error) {
    if (error instanceof TurtleError) {
      const { code, message, hint } = error
      process.env[SETUP_FAILURE] = JSON.stringify({ code, message, hint })
    }
    throw error
  }
}
