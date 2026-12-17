// Captures what a device shows now as a tree fixture, from Pond (demo/), turtle's own demo App:
//
//   node scripts/capture-tree.ts <name> --serial emulator-5554 --page "Messages" \
//     --state "u01, seeded" --reached "signed in from the snapshot u01, the Messages tab"
//
// An Android device by its adb serial, an iOS one, a simulator or a phone, by its udid with
// --device; an iOS tree goes to tests/fixtures/trees/ios/, as tests/fixtures.test.ts checks it
// against demo/ios.
//
// It reads the screen the way turtle does, through Mobilewright's driver and its getViewHierarchy
// (src/engine/mobilewright.ts), with no interrupt handled, and writes the tree to
// tests/fixtures/trees/<name>.json as it came, but for each raw's children: mobilecli's element
// whole, whose children are the node's own again, and which no attribute of turtle's reads. It
// puts the file's row in tests/fixtures/trees/SOURCES.md, in place of the one it had: the device,
// the page, its state, how it was reached, the turtle commit and the date, and what the tests rely on in the
// file, which --notes gives and a row captured again keeps without it. Nothing on the device is
// touched: bring the page up first.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { adb, serialOf } from '../src/engine/android.ts'
import { connect, listDevices, type ListedDevice } from '../src/engine/mobilewright.ts'
import type { ViewNode } from '../src/engine/types.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const TREES = join(ROOT, 'tests', 'fixtures', 'trees')
const SOURCES = join(TREES, 'SOURCES.md')
const HEADER = [
  '# Where the tree fixtures come from',
  '',
  "Each file is a screen of Pond (`demo/`), turtle's demo App, as `scripts/capture-tree.ts` read it " +
    'through Mobilewright\'s driver, the way turtle reads a tree. "Has" lists what the tests rely ' +
    'on in it. A file is captured again, in the same commit, when its page of Pond changes. Those in ' +
    "`ios/` are Pond for iOS's.",
  '',
  '| File | Device | Pond page | State | Reached | turtle commit | Date | Has |',
  '|---|---|---|---|---|---|---|---|',
]

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    serial: { type: 'string' },
    device: { type: 'string' },
    page: { type: 'string' },
    state: { type: 'string' },
    reached: { type: 'string' },
    notes: { type: 'string' },
  },
})
const [name] = positionals
const { serial, device: udid, page, state, reached } = values
if (
  positionals.length !== 1 ||
  !/^[a-z0-9-]+$/.test(name ?? '') ||
  !serial === !udid ||
  !page ||
  !state ||
  !reached
) {
  console.error(
    'usage: node scripts/capture-tree.ts <name> --serial <adb serial> | --device <iOS udid> ' +
      '--page <Pond page> ' +
      '--state <state> --reached <how it was reached> [--notes <what the tests rely on>]',
  )
  process.exit(2)
}

// mobilecli knows an emulator by its AVD name, adb by its serial: the device mobilecli lists whose
// serial this is. An iOS device it knows by its udid
let device: ListedDevice | undefined
if (udid) {
  device = (await listDevices('ios')).find(
    (listed) => listed.state === 'online' && listed.id === udid,
  )
} else {
  for (const listed of await listDevices('android')) {
    if (listed.state === 'online' && (await serialOf(adb, listed.id).catch(() => '')) === serial) {
      device = listed
    }
  }
}
if (device === undefined) {
  console.error(
    udid
      ? `mobilecli lists no iOS device online with the udid ${udid}`
      : `mobilecli lists no Android device online with the serial ${serial}`,
  )
  process.exit(1)
}
const ios = device.platform === 'ios'
/** The device in SOURCES.md, as "iOS 18.3, iPhone 16 simulator": the system, the model, what it is */
const model = (device.model ?? device.name)
  .replace(/^com\.apple\.CoreSimulator\.SimDeviceType\./, '')
  .replaceAll('-', ' ')
const kind =
  device.type === 'simulator' ? ' simulator' : device.type === 'emulator' ? ' emulator' : ''
const described = `${ios ? 'iOS' : 'Android'} ${device.osVersion ?? ''}, ${model}${kind}`

// No App is launched: the screen is read as it is
const connection = await connect(device, { bundleId: '', snapshots: '' })
let tree: ViewNode[]
try {
  tree = await connection.screen.viewTree()
} finally {
  await connection.disconnect()
}

/** The node with its raw's children left out, and its own children so */
function kept(node: ViewNode): ViewNode {
  const { raw, children } = node
  if (raw === undefined) return { ...node, children: children.map(kept) }
  const { children: _, ...attributes } = raw
  return { ...node, children: children.map(kept), raw: attributes }
}

const file = ios ? `ios/${name}.json` : `${name}.json`
// Two spaces, as the fixtures were written, each bounds and rect on one line
const json = JSON.stringify(tree.map(kept), null, 2).replace(
  /"(bounds|rect)": \{\s*"x": (-?\d+),\s*"y": (-?\d+),\s*"width": (-?\d+),\s*"height": (-?\d+)\s*\}/g,
  '"$1": { "x": $2, "y": $3, "width": $4, "height": $5 }',
)
mkdirSync(join(TREES, 'ios'), { recursive: true })
writeFileSync(join(TREES, file), `${json}\n`)

const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
  cwd: ROOT,
  encoding: 'utf8',
})
const date = new Date().toLocaleDateString('sv') // YYYY-MM-DD, local
const cell = (text: string) => text.replaceAll('\n', ' ').replace(/(?<!\\)\|/g, '\\|')
const lines = existsSync(SOURCES) ? readFileSync(SOURCES, 'utf8').trimEnd().split('\n') : HEADER
const at = lines.findIndex((line) => line.startsWith(`| \`${file}\` |`))
// The notes a row had, unless new ones are given: the last cell
const notes =
  values.notes ?? (at === -1 ? '' : (lines[at]!.match(/ \| ((?:[^|\\]|\\.)*) \|$/)?.[1] ?? ''))
const row = `| \`${file}\` | ${[described, page, state, reached, commit.trim(), date, notes].map(cell).join(' | ')} |`
if (at === -1) lines.push(row)
else lines[at] = row
writeFileSync(SOURCES, `${lines.join('\n')}\n`)

const count = (nodes: ViewNode[]): number =>
  nodes.reduce((sum, node) => sum + 1 + count(node.children), 0)
console.log(
  `${file}: ${count(tree)} nodes in ${tree.length} roots, from ${serial ?? udid} (${device.id})`,
)
