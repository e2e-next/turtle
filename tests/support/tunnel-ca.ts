// The CA the tunnels of a test file sign with: a directory of its own, as TUNNEL_CA_DIR, so that a
// tunnel-use that keeps one CA a machine leaves the user's own alone (ca-management). It holds a
// private key, so it goes when the file's tests are done (review M7)
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after } from 'node:test'

/** A directory for a CA, gone after the file's tests */
export function caDirectory(): string {
  const dir = mkdtempSync(join(tmpdir(), 'turtle-tunnel-ca-'))
  after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

/** The test file's tunnels sign with a CA of its own */
export function ownTunnelCa(): void {
  process.env.TUNNEL_CA_DIR = caDirectory()
}
