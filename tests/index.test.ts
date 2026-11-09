import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defineConfig } from '../src/config.ts'
import { expect } from '../src/expect.ts'
import * as entry from '../src/index.ts'
import { test as turtleTest } from '../src/test.ts'

test("the package hands out turtle's defineConfig, test and expect", () => {
  assert.equal(entry.defineConfig, defineConfig)
  assert.equal(entry.test, turtleTest)
  assert.equal(entry.expect, expect)
})
