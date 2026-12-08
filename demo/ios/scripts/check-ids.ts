// Compares the ids of Android's Pond with iOS's, page by page, from the sources:
//   Android: Kotlin testTag("x"), testTag = "x", <name>TestTag = "x"; layouts' android:id="@+id/x".
//   iOS: Swift accessibilityIdentifier("x"), accessibilityIdentifier = "x", testTag: "x",
//        <name>TestTag: "x"; xibs' accessibility identifier="x".
// A page is Android's ui/<page>/ with res/layout/<page>_*.xml, and iOS's Pond/UI/<Page>/; the
// components are a page of their own on both. Prints, per page, the ids missing on iOS and those
// only iOS has; exits 1 on any difference. `node scripts/check-ids.ts [--page <name>]`
import { readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { androidRes, iosDir, listFiles } from './common.ts'

/** Android ids iOS leaves out on purpose: every id set in these files, each with its reason. */
const EXPECTED_ABSENT: { file: string; reason: string }[] = [
  {
    file: 'ui/market/FilterSheet.kt',
    reason: 'TRAITS: the filter sheet shows no id at all, a page with no ids as real Apps ship one',
  },
]

const androidSrc = join(iosDir, '../android/app/src/main/java/io/github/e2e_next/pond')
const iosSrc = join(iosDir, 'Pond')

type Ids = Map<string, Map<string, Set<string>>> // page → id → files

function add(ids: Ids, page: string, id: string, file: string): void {
  if (!ids.has(page)) ids.set(page, new Map())
  const byId = ids.get(page)!
  if (!byId.has(id)) byId.set(id, new Set())
  byId.get(id)!.add(file)
}

function matches(text: string, patterns: RegExp[]): string[] {
  return patterns.flatMap((p) => [...text.matchAll(p)].map((m) => m[1]!))
}

/** The page of a source file: the folder under ui/ (UI/), else app or data. */
function pageOf(path: string): string {
  const parts = path.split(sep)
  if (parts[0]?.toLowerCase() === 'ui' && parts.length > 2) return parts[1]!.toLowerCase()
  if (parts[0]?.toLowerCase() === 'data') return 'data'
  return 'app'
}

function androidIds(): Ids {
  const ids: Ids = new Map()
  const kotlin = [
    /\btestTag\(\s*"([^"]*)"\s*\)/g,
    /\btagIf\(\s*"([^"]*)"\s*\)/g,
    /\b(?:testTag|\w+TestTag)\s*=\s*"([^"]*)"/g,
  ]
  for (const path of listFiles(androidSrc).filter((p) => p.endsWith('.kt'))) {
    for (const id of matches(readFileSync(join(androidSrc, path), 'utf8'), kotlin)) {
      add(ids, pageOf(path), id, path)
    }
  }
  const layouts = join(androidRes, 'layout')
  for (const name of listFiles(layouts).filter((p) => p.endsWith('.xml'))) {
    const page = name.split('_')[0]!
    for (const id of matches(readFileSync(join(layouts, name), 'utf8'), [
      /android:id="@\+id\/(\w+)"/g,
    ])) {
      add(ids, page, id, `res/layout/${name}`)
    }
  }
  return ids
}

function iosIds(): Ids {
  const ids: Ids = new Map()
  const swift = [
    /\baccessibilityIdentifier\(\s*"([^"]*)"\s*\)/g,
    /\baccessibilityIdentifier\s*=\s*"([^"]*)"/g,
    /\b(?:testTag|\w+TestTag):\s*"([^"]*)"/g,
  ]
  const xib = [/<accessibility\b[^>]*\bidentifier="([^"]*)"/g]
  for (const path of listFiles(iosSrc)) {
    const patterns = path.endsWith('.swift') ? swift : /\.(xib|storyboard)$/.test(path) ? xib : null
    if (!patterns) continue
    for (const id of matches(readFileSync(join(iosSrc, path), 'utf8'), patterns)) {
      add(ids, pageOf(path), id, path)
    }
  }
  return ids
}

const pageArg = process.argv.indexOf('--page')
const only = pageArg >= 0 ? process.argv[pageArg + 1]?.toLowerCase() : undefined
if (pageArg >= 0 && !only) {
  console.error('usage: node scripts/check-ids.ts [--page <name>]')
  process.exit(2)
}

const android = androidIds()
const ios = iosIds()
const absentFiles = new Map(EXPECTED_ABSENT.map((e) => [e.file, e.reason]))
const pages = [...new Set([...android.keys(), ...ios.keys()])]
  .sort()
  .filter((p) => !only || p === only)
if (only && pages.length === 0) {
  console.error(
    `check-ids: no page ${only}; pages: ${[...new Set([...android.keys(), ...ios.keys()])].sort().join(', ')}`,
  )
  process.exit(2)
}

let differences = 0
const same: string[] = []
for (const page of pages) {
  const a = android.get(page) ?? new Map<string, Set<string>>()
  const i = ios.get(page) ?? new Map<string, Set<string>>()
  const expectedAbsent = (id: string) => [...a.get(id)!].every((f) => absentFiles.has(f))
  const missing = [...a.keys()].filter((id) => !i.has(id) && !expectedAbsent(id)).sort()
  const absentButThere = [...a.keys()].filter((id) => i.has(id) && expectedAbsent(id)).sort()
  const onlyIos = [...i.keys()].filter((id) => !a.has(id)).sort()
  const skipped = [...a.keys()].filter(expectedAbsent).length
  const count = differences
  differences += missing.length + absentButThere.length + onlyIos.length
  if (differences === count) {
    same.push(`${page} (${a.size}${skipped ? `, ${skipped} left out` : ''})`)
    continue
  }
  const parts: [string, string[]][] = [
    ['missing on iOS', missing],
    ['only iOS', onlyIos],
    ['on iOS though EXPECTED_ABSENT leaves them out', absentButThere],
  ]
  const shown = parts.filter(([, ids]) => ids.length > 0)
  const line = `${page}: ` + shown.map(([what, ids]) => `${what}: ${ids.join(', ')}`).join('; ')
  if (line.length <= 120) {
    console.log(line)
  } else {
    console.log(`${page}:`)
    for (const [what, ids] of shown) console.log(`  ${what} (${ids.length}): ${ids.join(', ')}`)
  }
}
if (same.length > 0) console.log(`the same: ${same.join(', ')}`)
for (const e of EXPECTED_ABSENT) {
  if (!only || pageOf(e.file) === only) console.log(`left out on purpose: ${e.file}: ${e.reason}`)
}
if (differences > 0) {
  console.error(`check-ids: ${differences} differences`)
  process.exit(1)
}
