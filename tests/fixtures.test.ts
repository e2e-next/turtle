// The public check: turtle's tree fixtures are Pond's. Every text, label, placeholder, value, id and
// class in tests/fixtures/trees/*.json is found in the source of Pond, turtle's demo App (demo/),
// or in tests/fixtures/system.json: Android's own ids and texts, and what is made at run time (a
// clock, a count, a date), each with the reason it is there. The trees in trees/ios/ are Pond for
// iOS's: they are checked against demo/ios, and against system.json's "ios", iOS's own. Pond's
// source is read as it stands, so a fixture and the page it was captured from that part ways fail
// in the same commit.
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DEMO = join(ROOT, 'demo')
const TREES = join(ROOT, 'tests', 'fixtures', 'trees')
const IOS_TREES = join(TREES, 'ios')

/** What Pond's source can put on screen */
interface Pond {
  platform: 'android' | 'ios'
  /** Pond's applicationId: the package of its Views' ids. None on iOS, whose ids are bare */
  app: string
  /** Strings, seed texts and numbers, as they show */
  texts: Set<string>
  /** Strings with format placeholders, `%1$s` or `%d` matched by what may stand there */
  patterns: RegExp[]
  /** Layout ids and Compose testTags, bare; on iOS, accessibilityIdentifiers */
  ids: Set<string>
}

interface Allowed {
  why: string
}
/** What a platform puts on screen of its own, and what a run makes */
interface Rules {
  /** Packages of system UI: a node whose resource-id is in one is skipped whole */
  packages: (Allowed & { package: string })[]
  /** Ids the system gives an App's nodes, or its own (iOS's status bar), bare */
  ids: (Allowed & { id: string })[]
  texts: (Allowed & { text: string })[]
  /** Texts made at run time, matched whole */
  patterns: (Allowed & { pattern: string })[]
}

/** tests/fixtures/system.json: Android's, and iOS's under "ios" */
interface System extends Rules {
  ios: Omit<Rules, 'packages'>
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
// Android's %1$s and %d, and iOS's %1$@ and %ld
const FORMAT = /%(?:\d+\$)?[-#+ 0,(]*\d*(?:\.\d+)?(?:ll|l|q|z)?([sdfx%@u])/g
/** XCUIElement.ElementType's names, as mobilecli gives an iOS node's type */
const XCUI_TYPES = new Set(
  (
    'Any Other Application Group Window Sheet Drawer Alert Dialog Button RadioButton RadioGroup ' +
    'CheckBox DisclosureTriangle PopUpButton ComboBox MenuButton ToolbarButton Popover Keyboard ' +
    'Key NavigationBar TabBar TabGroup Toolbar StatusBar Table TableRow TableColumn Outline ' +
    'OutlineRow Browser CollectionView Slider PageIndicator ProgressIndicator ' +
    'ActivityIndicator SegmentedControl Picker PickerWheel Switch Toggle Link Image Icon ' +
    'SearchField ScrollView ScrollBar StaticText TextField SecureTextField DatePicker TextView ' +
    'Menu MenuItem MenuBar MenuBarItem Map WebView IncrementArrow DecrementArrow Timeline ' +
    'RatingIndicator ValueIndicator SplitGroup Splitter RelevanceIndicator ColorWell HelpTag ' +
    'Matte DockItem Ruler RulerMarker Grid LevelIndicator Cell LayoutArea LayoutItem Handle ' +
    'Stepper Tab TouchBar StatusItem'
  ).split(' '),
)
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
      kind === '%'
        ? '%'
        : kind === 's' || kind === '@'
          ? '[\\s\\S]+'
          : kind === 'x'
            ? '[0-9a-f]+'
            : '-?[\\d,.]+'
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
  const pond: Pond = { platform: 'android', app, texts: new Set(), patterns: [], ids: new Set() }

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

  readSeed(pond)
  return pond
}

/** The server's seed: names, captions, prices, as the App shows them */
function readSeed(pond: Pond): void {
  const seed = join(DEMO, 'server', 'seed')
  for (const file of filesUnder(seed, (name) => name.endsWith('.json')))
    seedValues(JSON.parse(readFileSync(file, 'utf8')), pond.texts)
}

/** A text of Pond for iOS, a string or a pattern of one with format arguments */
function addText(pond: Pond, text: string): void {
  const pattern = formatPattern(text)
  if (pattern && text.match(FORMAT)) pond.patterns.push(pattern)
  else pond.texts.add(text)
}

/** A .strings value's text: its escapes undone */
function stringsText(quoted: string): string {
  return quoted.replace(/\\(U[0-9a-fA-F]{4}|.)/g, (_, c: string) =>
    c === 'n'
      ? '\n'
      : c === 't'
        ? '\t'
        : c.length === 5
          ? String.fromCharCode(parseInt(c.slice(1), 16))
          : c,
  )
}

/** Everything Pond for iOS can show, read from demo/ios: its .strings and .stringsdict, its
 *  Text(verbatim:)s, what its Info.plist tells the system's permission alerts, the names of its
 *  images (an image with no label of its own is labelled by its name), its
 *  accessibilityIdentifiers, and the server's seed */
function readPondIos(): Pond {
  const ios = join(DEMO, 'ios', 'Pond')
  const pond: Pond = { platform: 'ios', app: '', texts: new Set(), patterns: [], ids: new Set() }
  for (const file of filesUnder(ios, (name) => name.endsWith('.strings'))) {
    for (const [, value = ''] of readFileSync(file, 'utf8').matchAll(
      /^"(?:[^"\\]|\\.)*"\s*=\s*"((?:[^"\\]|\\.)*)";/gm,
    ))
      addText(pond, stringsText(value))
  }
  for (const file of filesUnder(ios, (name) => name.endsWith('.stringsdict'))) {
    for (const [, value = ''] of readFileSync(file, 'utf8').matchAll(
      /<string>([^<]*)<\/string>/g,
    )) {
      const text = resourceText(value)
      // The plural's rule and type, and the key that names the variable, are not texts
      if (!text.startsWith('NSString') && !text.includes('%#@') && !/^l?[d@u]$/.test(text))
        addText(pond, text)
    }
  }
  for (const entry of readdirSync(ios, { recursive: true, withFileTypes: true }))
    if (entry.isDirectory() && entry.name.endsWith('.imageset'))
      pond.texts.add(entry.name.slice(0, -'.imageset'.length))
  for (const [, value = ''] of readFileSync(join(DEMO, 'ios', 'Info.plist'), 'utf8').matchAll(
    /<key>\w+UsageDescription<\/key>\s*<string>([^<]*)<\/string>/g,
  ))
    pond.texts.add(resourceText(value))
  for (const file of filesUnder(ios, (name) => name.endsWith('.swift'))) {
    const swift = readFileSync(file, 'utf8')
    for (const [, text = ''] of swift.matchAll(/\bText\(verbatim:\s*"([^"\\]+)"\)/g))
      pond.texts.add(text)
    // .accessibilityIdentifier("…"), and the ids a component takes, testTag: "…", titleTestTag: "…"
    for (const [, id = '', tag = ''] of swift.matchAll(
      /\baccessibilityIdentifier(?:\(\s*|\s*=\s*)"([^"\\]+)"|\b(?:testTag|\w+TestTag):\s*"([^"\\]+)"/g,
    ))
      pond.ids.add(id || tag)
  }
  readSeed(pond)
  return pond
}

function readSystem(): System {
  return JSON.parse(readFileSync(join(ROOT, 'tests', 'fixtures', 'system.json'), 'utf8'))
}

/**
 * What in the fixtures of `dir` neither Pond nor system.json has. `used` collects the system.json
 * entries that let something through.
 */
function check(
  dir: string,
  pond: Pond,
  system: Omit<Rules, 'packages'> & Partial<Rules>,
  used = new Set<Allowed>(),
): Miss[] {
  const misses = new Map<string, Miss>()
  const packages = new Map((system.packages ?? []).map((entry) => [entry.package, entry]))
  const ids = new Map(system.ids.map((entry) => [entry.id, entry]))
  const texts = new Map(system.texts.map((entry) => [entry.text, entry]))
  const patterns = system.patterns.map((entry) => ({
    entry,
    re: new RegExp(`^(?:${entry.pattern})$`),
  }))

  function miss(file: string, field: string, value: string): void {
    misses.set(JSON.stringify([file, field, value]), { file, field, value })
  }

  function pondText(text: string): boolean {
    return pond.texts.has(text) || pond.patterns.some((re) => re.test(text))
  }

  // A label SwiftUI makes of Texts put together with a space between, as a caption's author, its
  // text and "more": each part Pond's own
  const tails = new Map<string, boolean>()
  function joined(text: string): boolean {
    const known = tails.get(text)
    if (known !== undefined) return known
    let found = false
    for (let at = text.indexOf(' '); at > 0 && !found; at = text.indexOf(' ', at + 1))
      found =
        pondText(text.slice(0, at)) && (pondText(text.slice(at + 1)) || joined(text.slice(at + 1)))
    tails.set(text, found)
    return found
  }

  function knownText(text: string): boolean {
    // Pond for iOS's components put a space around a text of its own, as Text("\(prompt) ")
    const own = pond.platform === 'ios' ? text.trim() : text
    if (pondText(own)) return true
    if (pond.platform === 'ios' && joined(own)) return true
    const entry = texts.get(text) ?? patterns.find(({ re }) => re.test(text))?.entry
    if (entry) used.add(entry)
    return entry !== undefined
  }

  function knownId(identifier: string): boolean {
    const at = pond.platform === 'ios' ? -1 : identifier.indexOf(':id/')
    if (at >= 0 && identifier.slice(0, at) !== pond.app) return false
    const id = at >= 0 ? identifier.slice(at + 4) : identifier
    if (pond.ids.has(id)) return true
    const entry = ids.get(id)
    if (entry) used.add(entry)
    return entry !== undefined
  }

  function knownType(type: string): boolean {
    if (pond.platform === 'ios') return XCUI_TYPES.has(type)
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
        // mobilecli's name of an iOS node: its identifier, else its label
        const name = where === 'raw.' && pond.platform === 'ios' ? fields.name : undefined
        if (typeof name === 'string' && name !== '' && !knownId(name) && !knownText(name))
          miss(file, `${where}name`, name)
        const type = fields.type
        if (typeof type === 'string' && !knownType(type)) miss(file, `${where}type`, type)
      }
    }
    for (const child of node.children ?? []) visit(file, child)
  }

  for (const file of readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => entry.name)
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

test("every text, id and type of the iOS tree fixtures is Pond for iOS's or iOS's", () => {
  const misses = check(IOS_TREES, readPondIos(), readSystem().ios)
  assert.deepEqual(
    misses,
    [],
    `not in demo/ios nor in tests/fixtures/system.json's ios:\n${report(misses)}`,
  )
})

test('every entry of system.json says why, and some fixture needs it', () => {
  const system = readSystem()
  const used = new Set<Allowed>()
  check(TREES, readPond(), system, used)
  check(IOS_TREES, readPondIos(), system.ios, used)
  const { ios } = system
  const entries = [
    ...system.packages,
    ...system.ids,
    ...system.texts,
    ...system.patterns,
    ...ios.ids,
    ...ios.texts,
    ...ios.patterns,
  ]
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

test("the check of the iOS trees fails on a text, an id, a name or a type Pond for iOS doesn't have, and on a label of Pond's texts joined with one that is not", () => {
  const dir = mkdtempSync(join(tmpdir(), 'turtle-fixtures-'))
  try {
    cpSync(IOS_TREES, dir, { recursive: true })
    const file = join(dir, 'tabs.json')
    const tree: Node[] = JSON.parse(readFileSync(file, 'utf8'))
    const find = (nodes: Node[], id: string): Node | undefined => {
      for (const node of nodes) {
        const found = node.identifier === id ? node : find(node.children ?? [], id)
        if (found) return found
      }
      return undefined
    }
    const badge = find(tree, 'tab_badge')
    const me = find(tree, 'tab_me')
    assert.ok(badge?.raw && me)
    badge.label = 'Harbor Lantern Bakery'
    badge.raw.name = 'lantern_badge'
    // Pond's texts joined by a space are Pond's; one of them and another not are not
    me.label = 'Andre Wallace Harbor Lantern'
    me.identifier = 'lantern_tab'
    me.type = 'UILabel'
    writeFileSync(file, JSON.stringify(tree))

    const pond = readPondIos()
    const { ios } = readSystem()
    assert.deepEqual(check(IOS_TREES, pond, ios), [], 'the fixtures as they are pass')
    assert.deepEqual(check(dir, pond, ios), [
      { file: 'tabs.json', field: 'label', value: 'Harbor Lantern Bakery' },
      { file: 'tabs.json', field: 'raw.name', value: 'lantern_badge' },
      { file: 'tabs.json', field: 'label', value: 'Andre Wallace Harbor Lantern' },
      { file: 'tabs.json', field: 'identifier', value: 'lantern_tab' },
      { file: 'tabs.json', field: 'type', value: 'UILabel' },
    ])
    // Android's ids and texts let nothing of an iOS tree through, nor iOS's an Android one's
    const android = readSystem()
    assert.notDeepEqual(check(IOS_TREES, pond, { ...android, ios: undefined } as never), [])
    assert.notDeepEqual(check(TREES, readPond(), ios), [])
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
