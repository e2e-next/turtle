// A temp directory a test makes, removed once the tests of its file are done: node --test runs
// each file in a process of its own, whose exit is that end. What the tests leave in $TMPDIR
// otherwise stays there, run after run
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const made: string[] = []

/** mkdtempSync in the temp directory, `prefix` and six characters, removed as the process exits */
export function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  if (made.length === 0) {
    process.once('exit', () => {
      // A process a test started may still write in one as it goes: tried again, and the others
      // removed whatever one does
      for (const each of made) {
        try {
          rmSync(each, { recursive: true, force: true, maxRetries: 3 })
        } catch {}
      }
    })
  }
  made.push(dir)
  return dir
}
