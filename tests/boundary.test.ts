// engine/ is the one place that loads Mobilewright and Playwright (A§4.13): the rest of turtle gets
// what it needs from engine/index.ts, so that the engine stays one directory. An import type does
// not count, since it is gone before the code runs; an import with only inline types does, since
// the module still loads.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parse } from '@babel/parser'
import { defineConfig } from 'mobilewright'
import { test as mobilewrightTest } from '@mobilewright/test'
import * as engine from '../src/engine/index.ts'
import { wrap } from '../src/engine/mobilewright.ts'

const ENGINE_PACKAGES = /^(?:mobilewright|@mobilewright\/[^/]+|@playwright\/test)(?:\/|$)/

/** The parts of a Babel node the scan looks at */
interface AstNode {
  type?: string
  importKind?: string
  exportKind?: string
  source?: { value: string } | null
  callee?: { type: string }
  arguments?: { type: string; value?: string }[]
}

/** The modules a file loads when it runs: the imports and re-exports that are not type-only, and
 *  import() of a string */
function runtimeImports(source: string): string[] {
  const found: string[] = []
  const visit = (value: unknown): void => {
    if (typeof value !== 'object' || value === null) return
    const node = value as AstNode
    const declaration = /^(?:Import|ExportNamed|ExportAll)Declaration$/.test(node.type ?? '')
    if (declaration && node.source && node.importKind !== 'type' && node.exportKind !== 'type') {
      found.push(node.source.value)
    }
    const [first] = node.arguments ?? []
    if (node.type === 'CallExpression' && node.callee?.type === 'Import' && first?.value) {
      found.push(first.value)
    }
    for (const child of Object.values(value)) visit(child)
  }
  visit(parse(source, { sourceType: 'module', plugins: ['typescript'] }).program)
  return found
}

const SRC = new URL('../src/', import.meta.url)
const SOURCES = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.ts'))
  .map((file) => `src/${file}`)

test('only engine/ loads Mobilewright or Playwright', () => {
  const loads = SOURCES.flatMap((file) =>
    runtimeImports(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'))
      .filter((specifier) => ENGINE_PACKAGES.test(specifier))
      .map((specifier) => `${file}: ${specifier}`),
  )

  assert.deepEqual(
    loads.filter((load) => !load.startsWith('src/engine/')),
    [],
  )
  // Seeing engine's own imports is what shows that the scan would see anyone else's
  assert.ok(
    loads.some((load) => load.startsWith('src/engine/')),
    loads.join('\n'),
  )
})

test('the scan counts what loads a module, and not an import type', () => {
  const source = [
    "import type { Locator } from 'mobilewright'",
    "export type { Screen } from '@mobilewright/core'",
    "import { type Device } from '@mobilewright/test'",
    "export * from '@playwright/test'",
    "const later = await import('mobilewright')",
  ].join('\n')

  assert.deepEqual(runtimeImports(source), [
    '@mobilewright/test',
    '@playwright/test',
    'mobilewright',
  ])
})

test('engine/index.ts has the façade, and hands on what the rest takes from Mobilewright', () => {
  assert.equal(engine.wrap, wrap)
  assert.equal(engine.test, mobilewrightTest)
  assert.equal(engine.defineConfig, defineConfig)
})
