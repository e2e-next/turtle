import assert from 'node:assert/strict'
import { test } from 'node:test'
import { test as mobilewrightTest } from '@mobilewright/test'
import { defineConfig } from '../src/config.ts'
import * as entry from '../src/index.ts'

test("the package hands out turtle's defineConfig, and Mobilewright's test until turtle has its own", () => {
  assert.equal(entry.defineConfig, defineConfig)
  assert.equal(entry.test, mobilewrightTest)
})
