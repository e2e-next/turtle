// The tests leave nothing in $TMPDIR (tests-tmpdir): a directory a test makes there is tempDir()'s
// of tests/support/temp.ts, which removes it as the file's process exits, or one the file removes
// itself. This reads the text of the tests, not their code: a mkdtempSync(…tmpdir()…) passes where
// its line names it with const, let or var and the file has an rmSync of that name anywhere,
// whether or not that rmSync runs; one that reaches the temp directory another way, as
// process.env.TMPDIR, or is split over lines, is not seen
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const TESTS = fileURLToPath(new URL('.', import.meta.url))

/** Where a test makes a directory in $TMPDIR that nothing removes, as file:line */
function leftIn(dir: string): string[] {
  const left: string[] = []
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((name) =>
    name.endsWith('.ts'),
  )
  for (const file of files) {
    if (file === join('support', 'temp.ts') || file === 'temp-dirs.test.ts') continue
    const text = readFileSync(join(dir, file), 'utf8')
    for (const [i, line] of text.split('\n').entries()) {
      if (!/\bmkdtempSync\(.*\btmpdir\(\)/.test(line)) continue
      const name = /\b(?:const|let|var)\s+(\w+)\s*=/.exec(line)?.[1]
      if (name !== undefined && new RegExp(`\\brmSync\\(${name}\\b`).test(text)) continue
      left.push(`${file}:${i + 1}`)
    }
  }
  return left
}

test("a temp directory a test makes is tempDir()'s, or one its file removes with rmSync (tests-tmpdir)", () => {
  assert.deepEqual(leftIn(TESTS), [])
})
