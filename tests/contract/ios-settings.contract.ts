// The engine against an iOS simulator (ios-engine-tree), as settings.contract.ts holds it against an
// Android emulator: Mobilewright and mobilecli driving the simulator's own Settings App, which
// nobody has to keep up, read through the façade as a session reads them. They hold turtle's reading
// of iOS's tree to what the simulator reports, and the parts of mobilecli turtle reaches past
// Mobilewright's API for: an upgrade that changes them fails here first.
//
// The simulator is TURTLE_CONTRACT_SIMULATOR's udid, else the one booted: with two booted and none
// named, the tests stop, as a simulator may be another person's. The cases navigate, scroll, focus
// the search field and type in it, and stop Settings at the end; they change no setting.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { after, before, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import {
  agentBusy,
  type Connection,
  connect,
  type DeviceSpec,
  listDevices,
  mobilecliBinary,
} from '../../src/engine/mobilewright.ts'
import { outline, shortId } from '../../src/engine/tree.ts'
import type { Locator, ViewNode } from '../../src/engine/types.ts'
import { TurtleError } from '../../src/errors.ts'
import { ensureServer, stopServer } from '../../src/session/mobilecli.ts'

const SETTINGS = 'com.apple.Preferences'
const GENERAL = 'com.apple.settings.general'
const ACCESSIBILITY = 'com.apple.settings.accessibility'

const run = promisify(execFile)
const temp = mkdtempSync(join(tmpdir(), 'turtle-contract-ios-'))
const serverDir = join(temp, '.turtle')
let device: DeviceSpec
let connection: Connection

before(async () => {
  const named = process.env.TURTLE_CONTRACT_SIMULATOR
  const booted = (await listDevices('ios')).filter(
    ({ state, type }) => state === 'online' && type === 'simulator',
  )
  const picked = named === undefined ? booted : booted.filter(({ id }) => id === named)
  assert.ok(
    picked.length === 1,
    named === undefined
      ? `the iOS contract tests take the one booted simulator, or TURTLE_CONTRACT_SIMULATOR's: ${booted.length} booted`
      : `TURTLE_CONTRACT_SIMULATOR ${named} is not a booted simulator`,
  )
  device = picked[0]!
  const port = await ensureServer(serverDir, mobilecliBinary())
  connection = await connect(
    device,
    { bundleId: SETTINGS, snapshots: join(temp, 'snapshots') },
    { port },
  )
})

after(async () => {
  await connection?.disconnect()
  await stopServer(serverDir)
  rmSync(temp, { recursive: true, force: true })
  if (device !== undefined) {
    await run('xcrun', ['simctl', 'terminate', device.id, SETTINGS]).catch(() => {})
  }
})

/** Reads until `check` holds, for 10 s at most */
async function until(what: string, check: () => Promise<boolean>): Promise<void> {
  const deadline = performance.now() + 10_000
  while (!(await check())) {
    if (performance.now() > deadline) assert.fail(`${what}: not in 10 s`)
    await sleep(200)
  }
}

const visible = (locator: Locator) =>
  until(`${locator.describe()} visible`, async () =>
    (await locator.nodes()).some((node) => node.isVisible),
  )

/** Settings from cold, on its home page at the top */
async function home(): Promise<void> {
  await run('xcrun', ['simctl', 'terminate', device.id, SETTINGS]).catch(() => {})
  await connection.app.launch()
  await visible(connection.screen.getByTestId(GENERAL))
}

/** The tree as the hook has it now: read again */
async function tree(): Promise<ViewNode[]> {
  await connection.screen.viewTree()
  return connection.hook.lastTree!
}

const everyNode = (nodes: ViewNode[]): ViewNode[] =>
  nodes.flatMap((node) => [node, ...everyNode(node.children)])

async function failure(call: Promise<unknown>): Promise<TurtleError> {
  const error = await call.then(
    () => assert.fail('it did not fail'),
    (error: unknown) => error,
  )
  assert.ok(error instanceof TurtleError, String(error))
  return error
}

/** Swipes the home page's list by `distance` points from the screen's lower half, slowly, so that
 *  it stops about where the finger lifts */
async function scroll(direction: 'up' | 'down', distance: number): Promise<void> {
  await connection.screen.swipe(direction, { distance, startY: 600, duration: 800 })
  await sleep(1200)
}

test("Settings' home page: a row is a Button labelled as the StaticText inside it, getByText finds the text alone, getByRole the row; the row takes a tap; the outline leaves the status bar out", async () => {
  const { screen } = connection
  await home()

  const row = (await screen.getByTestId(GENERAL).nodes())[0]!
  const [text] = await screen.getByText('General', { exact: true }).nodes()
  assert.equal(row.type, 'Button')
  assert.equal(row.label, 'General')
  assert.equal(text!.type, 'StaticText')
  assert.ok(
    row.children.some(
      (child) =>
        child.type === 'StaticText' &&
        child.label === 'General' &&
        child.bounds.y === text!.bounds.y,
    ),
    "the text is the row's child",
  )
  assert.equal(await screen.getByText('General', { exact: true }).count(), 1)
  assert.equal(await screen.getByLabel('General', { exact: true }).count(), 1)
  assert.deepEqual(await screen.getByRole('button', { name: 'General' }).nodes(), [row])
  const said = outline(await tree()).outline
  assert.match(said, /button label="General" id=com\.apple\.settings\.general clickable /)
  assert.doesNotMatch(said, /Wi-Fi bars/)

  await screen.getByText('General', { exact: true }).tap()
  await visible(screen.getByRole('button', { name: 'Settings' }))
  await screen.getByRole('button', { name: 'Settings' }).tap()
  await visible(screen.getByTestId(GENERAL))
})

test("Accessibility, UIKit's table: its cells below the screen are in the tree, hidden, and their children with them, at places that are not theirs; a tap on one fails as not visible and taps nothing; scrollIntoView brings one in", async () => {
  const { screen } = connection
  await home()
  await screen.getByTestId(ACCESSIBILITY).tap()
  await visible(screen.getByRole('button', { name: 'Settings' }))

  const height = (await connection.hook.screenSize()).height
  const nodes = everyNode(await tree())
  const below = nodes.filter((node) => node.type === 'Cell' && node.bounds.y >= height)
  assert.ok(below.length > 0, 'a cell below the screen')
  for (const cell of below) {
    assert.equal(cell.isVisible, false, cell.label)
    for (const child of everyNode(cell.children)) assert.equal(child.isVisible, false, child.label)
  }
  const last = below.at(-1)!
  const locator = screen.getByRole('listitem', { name: last.label! })
  const error = await failure(locator.tap({ timeout: 1000 }))
  assert.equal(error.code, 'ASSERTION_FAILED')
  assert.match(error.message, /not visible/)
  assert.ok((await screen.getByRole('listitem', { name: last.label! }).nodes()).length > 0)

  await locator.scrollIntoView()
  await visible(locator)
})

test('on the home page scrolled, a tap whose point is under the status bar, or under the navigation bar, fails as covered and taps nothing', async () => {
  const { screen } = connection
  await home()
  const rows = () =>
    screen
      .getByRole('button')
      .nodes()
      .then((nodes) => nodes.filter((node) => shortId(node)?.startsWith('com.apple.settings.')))
  const centre = ({ bounds: { y, height } }: ViewNode) => y + height / 2
  const navigation = async () =>
    everyNode(await tree()).find((node) => node.type === 'NavigationBar')
  // Each as soon as a place of the list shows it
  let status: TurtleError | undefined
  let bar: TurtleError | undefined
  // From the top each time, one quick swipe of its own length: a slow drag of a few points moves
  // the list by less, and the rows it brings up to the status bar leave the tree
  for (const distance of [400, 380, 420, 360, 440, 340, 300, 460]) {
    if (status !== undefined && bar !== undefined) break
    await home()
    await connection.screen.swipe('up', { distance, startY: 700 })
    await sleep(1500)
    const nav = await navigation()
    const all = await rows()
    const top = all.find((row) => centre(row) > 2 && centre(row) < 50)
    if (status === undefined && top !== undefined) {
      status = await failure(screen.getByTestId(shortId(top)!).tap())
    }
    const behind = all.find(
      (row) =>
        nav !== undefined &&
        centre(row) > nav.bounds.y + 2 &&
        centre(row) < nav.bounds.y + nav.bounds.height - 2,
    )
    if (bar === undefined && behind !== undefined) {
      bar = await failure(screen.getByTestId(shortId(behind)!).tap())
    }
  }
  assert.ok(status, 'a row under the status bar')
  assert.ok(bar, 'a row under the navigation bar')
  assert.match(status.message, /covered: .* under the status bar \(0,0,\d+,\d+\)$/)
  assert.match(bar.message, /covered: .* under navigationbar .*, a bar iOS draws over the page$/)
  // Still on the home page
  assert.equal((await navigation())?.identifier, 'Settings')
})

test("with the search field focused, the keyboard's nodes are roots of the tree, which the outline leaves out; a tap on a result under the keyboard fails as covered by its frame", async () => {
  const { screen } = connection
  await home()
  const field = screen.getByPlaceholder('Search', { exact: true })
  await scroll('down', 200)
  await visible(field)
  await field.fill('ac')
  await until('the keyboard', async () =>
    (await tree()).some((root) => root.identifier === 'UIKeyboardLayoutStar Preview'),
  )
  const roots = await tree()
  const keyboard = roots.find((root) => root.identifier === 'UIKeyboardLayoutStar Preview')!
  assert.doesNotMatch(outline(roots).outline, /UIKeyboardLayoutStar|SystemInputAssistantView/)

  await until('results under the keyboard', async () =>
    everyNode(await tree()).some(
      (node) => node.type === 'Button' && node.isVisible && node.bounds.y > keyboard.bounds.y + 10,
    ),
  )
  const hidden = everyNode(connection.hook.lastTree!).find(
    (node) =>
      node.type === 'Button' &&
      node.isVisible &&
      node.bounds.y > keyboard.bounds.y + 10 &&
      node.bounds.y + node.bounds.height < keyboard.bounds.y + keyboard.bounds.height,
  )!
  const error = await failure(screen.getByRole('button', { name: hidden.label! }).tap())
  assert.match(error.message, /covered: .* under the keyboard \(0,\d+,\d+,\d+\)$/)
  await screen.getByRole('button', { name: 'Cancel' }).tap()
})

test("what turtle reads past Mobilewright's API on iOS: the platform, mobilecli's raw dump with the status bar as a StatusBar, elementType 25, its frame in points, and the agent answering mobilecli's CLI while nothing holds it up", async () => {
  await home()
  assert.deepEqual(connection.device.info(), { id: device.id, platform: 'ios' })
  type Raw = { elementType?: number; frame?: Record<string, number>; children?: Raw[] }
  // The driver under a locator, as engine/mobilewright.ts reaches it
  const { driver } = (
    connection.screen.getByTestId(GENERAL) as unknown as {
      source: { driver: { call(method: string, params: object): Promise<{ rawData: Raw }> } }
    }
  ).source
  const { rawData } = await driver.call('device.dump.ui', { format: 'raw' })
  const bars: Raw[] = []
  const visit = (node: Raw) => {
    if (node.elementType === 25) bars.push(node)
    for (const child of node.children ?? []) visit(child)
  }
  visit(rawData)
  assert.ok(bars.length > 0, 'a StatusBar')
  const { width } = await connection.hook.screenSize()
  const frame = bars[0]!.frame!
  assert.deepEqual(Object.keys(frame).sort(), ['Height', 'Width', 'X', 'Y'])
  assert.equal(frame.Width, width)
  assert.ok(frame.Height! > 0 && frame.Height! <= 60)
  assert.equal(await agentBusy(device.id), false)
})
