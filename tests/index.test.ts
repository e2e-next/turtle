import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defineConfig } from '../src/config.ts'
import * as entry from '../src/index.ts'
import { test as turtleTest } from '../src/test.ts'

test("the package hands out turtle's defineConfig and test", () => {
  assert.equal(entry.defineConfig, defineConfig)
  assert.equal(entry.test, turtleTest)
})
