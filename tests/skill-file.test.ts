// A Skill file as turtle reads it, its front matter by the one reader of every turtle md (iter-2)
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { compareVersions, readSkill } from '../src/skill.ts'
import { tempDir } from './support/temp.ts'

/** A Skill file with this content, in a directory of its own */
function skill(content: string): string {
  const path = join(tempDir('turtle-skill-'), 'SKILL.md')
  writeFileSync(path, content)
  return path
}

test('readSkill reads a version in quotes, and a file with CRLF line ends, as it says: a hand-edited Skill is not taken for an old one (iter-2)', () => {
  const quoted = skill('---\nname: turtle\nversion: "0.3.0"\n---\n# turtle\n\nThe guide.\n')
  const crlf = skill(
    '---\r\nname: turtle\r\nversion: 0.3.0\r\n---\r\nRun `npx turtle agents` and do as it says.\r\n',
  )
  const plain = skill('# no front matter\n')
  const other = skill("---\nname: 'other'\nversion: 1.0.0\n---\nbody\n")

  assert.deepEqual(readSkill(quoted), { turtle: true, kind: 'guide', version: '0.3.0' })
  assert.deepEqual(readSkill(crlf), { turtle: true, kind: 'pointer', version: '0.3.0' })
  assert.deepEqual(readSkill(plain), { turtle: false, kind: 'guide', version: null })
  assert.equal(readSkill(other)?.turtle, false)
  assert.equal(readSkill(join(tmpdir(), 'no-such-skill.md')), null)
})

test("init's pointer, which says where to run npx turtle agents, is read as a pointer (app-repo-layout)", () => {
  const pointer = fileURLToPath(new URL('../assets/templates/SKILL.md', import.meta.url))

  assert.equal(readSkill(pointer)?.kind, 'pointer')
  assert.match(
    readFileSync(pointer, 'utf8'),
    /^In the directory that holds `turtle\.config\.ts`, /m,
  )
})

test('compareVersions orders x.y.z, then a prerelease before its release, and prereleases by their numbers; none is the oldest (iter-2)', () => {
  assert.equal(compareVersions('0.3.0-rc.1', '0.3.0'), -1)
  assert.equal(compareVersions('0.3.0', '0.3.0-rc.1'), 1)
  assert.equal(compareVersions('0.3.0-rc.2', '0.3.0-rc.10'), -1)
  assert.equal(compareVersions('0.2.9', '0.3.0-rc.1'), -1)
  assert.equal(compareVersions('0.10.0', '0.9.1'), 1)
  assert.equal(compareVersions('0.3.0', '0.3.0'), 0)
  assert.equal(compareVersions(null, '0.1.0'), -1)
})
