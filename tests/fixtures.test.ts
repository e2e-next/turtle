// The public check: turtle's tree fixtures are Pond's. Every text, label, placeholder, value, id and
// class in tests/fixtures/trees/*.json is found in the source of Pond, turtle's demo App (demo/),
// or in tests/fixtures/system.json: Android's own ids and texts, and what is made at run time (a
// clock, a count, a date), each with the reason it is there. Pond's source is read as it stands, so
// a fixture and the page it was captured from that part ways fail in the same commit.
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DEMO = join(ROOT, 'demo')
const TREES = join(ROOT, 'tests', 'fixtures', 'trees')

/** What Pond's source can put on screen */
interface Pond {
  /** Pond's applicationId: the package of its Views' ids */
  app: string
  /** Strings, seed texts and numbers, as they show */
  texts: Set<string>
  /** Strings with format placeholders, `%1$s` or `%d` matched by what may stand there */
  patterns: RegExp[]
  /** Layout ids and Compose testTags, bare */
  ids: Set<string>
}

interface Allowed {
  why: string
}
/** tests/fixtures/system.json */
interface System {
  /** Packages of system UI: a node whose resource-id is in one is skipped whole */
  packages: (Allowed & { package: string })[]
  /** Ids Android gives an App's nodes, bare */
  ids: (Allowed & { id: string })[]
  texts: (Allowed & { text: string })[]
  /** Texts made at run time, matched whole */
  patterns: (Allowed & { pattern: string })[]
}

interface Node {
  type?: string
  identifier?: string
  children?: Node[]
  raw?: Record<string, unknown>
  [key: string]: unknown
}

interface Miss {
  file: string
  field: string
  value: string
}

const FIELDS = ['text', 'label', 'placeholder', 'value', 'paneTitle']
const FORMAT = /%(?:\d+\$)?[-#+ 0,(]*\d*(?:\.\d+)?([sdfx%])/g
const escape = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&')

function filesUnder(dir: string, match: (name: string) => boolean): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && match(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
}

/** A string resource's text as Android shows it: tags, entities, quotes and escapes undone */
function resourceText(xml: string): string {
  let text = xml
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim()
  if (text.length > 1 && text.startsWith('"') && text.endsWith('"')) text = text.slice(1, -1)
  else text = text.replace(/\s+/g, ' ')
  return text.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_, c: string) =>
    c === 'n'
      ? '\n'
      : c === 't'
        ? '\t'
        : c.length === 5
          ? String.fromCharCode(parseInt(c.slice(1), 16))
          : c,
  )
}

/** A string with placeholders as a pattern; none when it has no text of its own to match */
function formatPattern(text: string): RegExp | undefined {
  let source = ''
  let literal = ''
  let last = 0
  for (const spec of text.matchAll(FORMAT)) {
    const before = text.slice(last, spec.index)
    literal += before
    source += escape(before)
    const kind = spec[1]
    source +=
      kind === '%' ? '%' : kind === 's' ? '[\\s\\S]+' : kind === 'x' ? '[0-9a-f]+' : '-?[\\d,.]+'
    last = spec.index + spec[0].length
  }
  literal += text.slice(last)
  source += escape(text.slice(last))
  return literal.trim() ? new RegExp(`^${source}$`) : undefined
}

function seedValues(value: unknown, into: Set<string>): void {
  if (typeof value === 'string' || typeof value === 'number') into.add(String(value))
  else if (Array.isArray(value)) for (const item of value) seedValues(item, into)
  else if (value && typeof value === 'object')
    for (const item of Object.values(value)) seedValues(item, into)
}

/** Everything Pond's source can show, read from demo/ */
function readPond(): Pond {
  const android = join(DEMO, 'android', 'app', 'src', 'main')
  const gradle = readFileSync(join(DEMO, 'android', 'app', 'build.gradle.kts'), 'utf8')
  const app = /applicationId\s*=\s*"([^"]+)"/.exec(gradle)?.[1]
  assert.ok(app, 'demo/android/app/build.gradle.kts names no applicationId')
  const pond: Pond = { app, texts: new Set(), patterns: [], ids: new Set() }

  const res = join(android, 'res')
  for (const file of filesUnder(res, (name) => name.endsWith('.xml'))) {
    const xml = readFileSync(file, 'utf8')
    if (/[\\/]values[^\\/]*[\\/]strings[^\\/]*\.xml$/.test(file)) {
      for (const [, attrs = '', body = ''] of xml.matchAll(
        /<(?:string|item)\b([^>]*)>([\s\S]*?)<\/(?:string|item)>/g,
      )) {
        const text = resourceText(body)
        const pattern = /formatted\s*=\s*"false"/.test(attrs) ? undefined : formatPattern(text)
        if (pattern && text.match(FORMAT)) pond.patterns.push(pattern)
        else pond.texts.add(text)
      }
    }
    for (const [, id = ''] of xml.matchAll(/android:id="@\+?id\/(\w+)"/g)) pond.ids.add(id)
    for (const [, text = ''] of xml.matchAll(
      /android:(?:text|hint|contentDescription)="([^"@?][^"]*)"/g,
    ))
      pond.texts.add(resourceText(text))
  }

  for (const file of filesUnder(android, (name) => name.endsWith('.kt'))) {
    const kotlin = readFileSync(file, 'utf8')
    // testTag("…"), testTag = "…", titleTestTag = "…", and testTag = if (own) "…" else "…"
    for (const [, value = ''] of kotlin.matchAll(
      /\b\w*[tT]estTag\s*(?:=|\()\s*(if\s*\([^)]*\)\s*"[^"\\$]+"\s*else\s*"[^"\\$]+"|"[^"\\$]+")/g,
    ))
      for (const [, id = ''] of value.matchAll(/"([^"]+)"/g)) pond.ids.add(id)
    for (const [, text = ''] of kotlin.matchAll(/\bcontentDescription\s*=\s*"([^"\\$]+)"/g))
      pond.texts.add(text)
  }

  const seed = join(DEMO, 'server', 'seed')
  for (const file of filesUnder(seed, (name) => name.endsWith('.json')))
    seedValues(JSON.parse(readFileSync(file, 'utf8')), pond.texts)
  return pond
}

function readSystem(): System {
  return JSON.parse(readFileSync(join(ROOT, 'tests', 'fixtures', 'system.json'), 'utf8'))
}

/**
 * What in the fixtures of `dir` neither Pond nor system.json has. `used` collects the system.json
 * entries that let something through.
 */
function check(dir: string, pond: Pond, system: System, used = new Set<Allowed>()): Miss[] {
  const misses = new Map<string, Miss>()
  const packages = new Map(system.packages.map((entry) => [entry.package, entry]))
  const ids = new Map(system.ids.map((entry) => [entry.id, entry]))
  const texts = new Map(system.texts.map((entry) => [entry.text, entry]))
  const patterns = system.patterns.map((entry) => ({
    entry,
    re: new RegExp(`^(?:${entry.pattern})$`),
  }))

  function miss(file: string, field: string, value: string): void {
    misses.set(JSON.stringify([file, field, value]), { file, field, value })
  }

  function knownText(text: string): boolean {
    if (pond.texts.has(text) || pond.patterns.some((re) => re.test(text))) return true
    const entry = texts.get(text) ?? patterns.find(({ re }) => re.test(text))?.entry
    if (entry) used.add(entry)
    return entry !== undefined
  }

  function knownId(identifier: string): boolean {
    const at = identifier.indexOf(':id/')
    if (at >= 0 && identifier.slice(0, at) !== pond.app) return false
    const id = at >= 0 ? identifier.slice(at + 4) : identifier
    if (pond.ids.has(id)) return true
    const entry = ids.get(id)
    if (entry) used.add(entry)
    return entry !== undefined
  }

  function knownType(type: string): boolean {
    return /^androidx?\./.test(type) || type.startsWith(`${pond.app}.`)
  }

  function visit(file: string, node: Node): void {
    const identifier = node.identifier ?? ''
    const system = identifier.includes(':id/') && packages.get(identifier.split(':id/')[0] ?? '')
    if (system) used.add(system)
    else {
      for (const [where, fields] of [
        ['', node],
        ['raw.', node.raw ?? {}],
      ] as const) {
        for (const field of FIELDS) {
          const value = fields[field]
          if (typeof value === 'string' && value !== '' && !knownText(value))
            miss(file, where + field, value)
        }
        const id = fields.identifier
        if (typeof id === 'string' && id !== '' && !knownId(id))
          miss(file, `${where}identifier`, id)
        const type = fields.type
        if (typeof type === 'string' && !knownType(type)) miss(file, `${where}type`, type)
      }
    }
    for (const child of node.children ?? []) visit(file, child)
  }

  for (const file of readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()) {
    const tree: Node[] = JSON.parse(readFileSync(join(dir, file), 'utf8'))
    for (const node of tree) visit(file, node)
  }
  return [...misses.values()]
}

const report = (misses: Miss[]): string =>
  misses.map(({ file, field, value }) => `${file}: ${field} ${JSON.stringify(value)}`).join('\n')

test("every text, id and class of the tree fixtures is Pond's or Android's", () => {
  const misses = check(TREES, readPond(), readSystem())
  assert.deepEqual(misses, [], `not in demo/ nor in tests/fixtures/system.json:\n${report(misses)}`)
})

test('every entry of system.json says why, and some fixture needs it', () => {
  const system = readSystem()
  const used = new Set<Allowed>()
  check(TREES, readPond(), system, used)
  const entries = [...system.packages, ...system.ids, ...system.texts, ...system.patterns]
  assert.deepEqual(
    entries.filter((entry) => !entry.why?.trim()),
    [],
    'entries without a why',
  )
  assert.deepEqual(
    entries.filter((entry) => !used.has(entry)),
    [],
    'entries no fixture needs: take them out',
  )
})

test("the check fails on a text, an id or a package Pond doesn't have", () => {
  const dir = mkdtempSync(join(tmpdir(), 'turtle-fixtures-'))
  try {
    cpSync(TREES, dir, { recursive: true })
    const file = join(dir, 'conversations.json')
    const tree: Node[] = JSON.parse(readFileSync(file, 'utf8'))
    const find = (nodes: Node[], id: string): Node | undefined => {
      for (const node of nodes) {
        const found = node.identifier?.endsWith(`:id/${id}`) ? node : find(node.children ?? [], id)
        if (found) return found
      }
      return undefined
    }
    const name = find(tree, 'messages_row_name')
    const title = find(tree, 'messages_title')
    const reply = find(tree, 'messages_row_reply')
    assert.ok(name && title && reply)
    name.text = 'Harbor Lantern Bakery'
    title.identifier = 'io.github.e2e_next.pond:id/lantern_title'
    reply.identifier = 'org.example.shop:id/messages_row_reply'
    writeFileSync(file, JSON.stringify(tree))

    const pond = readPond()
    assert.deepEqual(check(TREES, pond, readSystem()), [], 'the fixtures as they are pass')
    assert.deepEqual(check(dir, pond, readSystem()), [
      {
        file: 'conversations.json',
        field: 'identifier',
        value: 'io.github.e2e_next.pond:id/lantern_title',
      },
      { file: 'conversations.json', field: 'text', value: 'Harbor Lantern Bakery' },
      {
        file: 'conversations.json',
        field: 'identifier',
        value: 'org.example.shop:id/messages_row_reply',
      },
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a string with placeholders matches what stands in for them, and only that', () => {
  const pattern = formatPattern('%1$d items, %2$s in all.')
  assert.ok(pattern)
  assert.ok(pattern.test('3 items, ¥258.00 in all.'))
  assert.ok(!pattern.test('3 items in all.'))
  assert.equal(formatPattern('%1$s'), undefined)
  assert.equal(resourceText("Pond\\'s \\@%1$s &amp; \n  more"), "Pond's @%1$s & more")
})
