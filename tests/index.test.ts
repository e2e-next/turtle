import assert from 'node:assert/strict'
import { test } from 'node:test'
import pkg from '../package.json' with { type: 'json' }
import { version } from '../src/index.ts'

test('version is the one in package.json', () => {
  assert.equal(version, pkg.version)
})
