import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import pkg from '../package.json' with { type: 'json' }
import { version } from '../src/version.ts'

test('version is the one in package.json', () => {
  assert.equal(version, pkg.version)
})

test('both Skills, the guide and the pointer init writes, carry the version too: init upgrades and doctor checks by it (iter-1)', () => {
  const versionOf = (path: string) =>
    /^---\n[\s\S]*?^version: (\S+)$[\s\S]*?^---$/m.exec(
      readFileSync(new URL(path, import.meta.url), 'utf8'),
    )?.[1]

  assert.equal(versionOf('../assets/SKILL.md'), pkg.version)
  assert.equal(versionOf('../assets/templates/SKILL.md'), pkg.version)
})
