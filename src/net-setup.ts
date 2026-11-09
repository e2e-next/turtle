// The run's half of net (A§4.6): Playwright's globalSetup, after Mobilewright's device pool, when
// turtle.config.ts names a tunnel. It connects to the tunnel, which has to be running already, and
// sets it to answer from the recordings of the config's session; the cases do the rest.
import type { NetConfig } from './config.ts'
import { prepareTunnel } from './net.ts'

/** Playwright hands it the config, whose metadata holds turtle's own */
export default async function setup(config: {
  metadata: { turtle: { net: NetConfig } }
}): Promise<void> {
  const { net } = config.metadata.turtle
  if (net !== false) await prepareTunnel(net)
}
