// The engine against a real device (spec, Test strategy): Mobilewright 0.0.68 and mobilecli on an
// Android emulator, driving its own Settings App, which nobody has to keep up. The unit tests hold
// the façade to Mobilewright on synthetic trees; these hold both to what the device reports, and
// to the parts of Mobilewright turtle reaches past its API (spec, Risks): an upgrade that changes
// them fails here first. They connect as a session does, through a mobilecli server that outlives
// the calls, without Playwright; the last but one runs turtle run on a project of its own.
//
// Settings is the device's: the cases navigate, read, scroll and go back, cancel the one dialog
// they open, and must leave the settings and the third-party packages as they found them.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { after, before, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import type { LocatorStrategy, Locator as MwLocator } from '@mobilewright/core'
import { adb, serialOf } from '../../src/engine/android.ts'
import {
  type Connection,
  connect,
  type DeviceSpec,
  listDevices,
  mobilecliBinary,
} from '../../src/engine/mobilewright.ts'
import type { Interrupt, Locator, ViewNode } from '../../src/engine/types.ts'
import { TurtleError } from '../../src/errors.ts'
import { ensureServer, stopServer } from '../../src/session/mobilecli.ts'

const SETTINGS = 'com.android.settings'
/** The pilot's tunnel, spike's instance: its admin port */
const TUNNEL = 'http://127.0.0.1:8001'
const REPO = fileURLToPath(new URL('../../', import.meta.url))

const temp = mkdtempSync(join(tmpdir(), 'turtle-contract-'))
/** Where the server's pid and port go, as a session's .turtle has them */
const serverDir = join(temp, '.turtle')
let device: DeviceSpec
let connection: Connection
/** adb's name for the device */
let serial: string
/** The device as the cases found it */
let found: DeviceState

/** What the cases must not change: the three settings tables, and the packages a user installed */
const STATE = {
  global: ['settings', 'list', 'global'],
  secure: ['settings', 'list', 'secure'],
  system: ['settings', 'list', 'system'],
  packages: ['pm', 'list', 'packages', '-3'],
}

type DeviceState = Record<keyof typeof STATE, string[]>

async function deviceState(): Promise<DeviceState> {
  const state = {} as DeviceState
  for (const [name, command] of Object.entries(STATE)) {
    const lines = String(await adb(['-s', serial, 'shell', ...command])).split('\n')
    state[name as keyof DeviceState] = lines.map((line) => line.trim()).filter(Boolean)
  }
  return state
}

/** Each table's lines that one state has and the other has not, as - and +: none when they agree */
function changes(before: DeviceState, now: DeviceState): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(before).flatMap(([name, lines]) => {
      const after = now[name as keyof DeviceState]
      const changed = [
        ...lines.filter((line) => !after.includes(line)).map((line) => `- ${line}`),
        ...after.filter((line) => !lines.includes(line)).map((line) => `+ ${line}`),
      ]
      return changed.length === 0 ? [] : [[name, changed]]
    }),
  )
}

/** The ids of Settings' tasks: am stack list names a task by the activity it started with */
async function settingsTasks(): Promise<string[]> {
  const tasks = String(await adb(['-s', serial, 'shell', 'am', 'stack', 'list']))
  return [...tasks.matchAll(/taskId=(\d+): com\.android\.settings\//g)].map(([, id]) => id!)
}

before(async () => {
  // An emulator, never a phone: the cases drive Settings, and the teardown clears it from the
  // recents and stops it. mobilecli may list a phone plugged in first
  const [online] = (await listDevices('android')).filter(
    ({ state, type }) => state === 'online' && type === 'emulator',
  )
  assert.ok(
    online,
    'the contract tests take an Android emulator: mobilecli devices lists none online',
  )
  device = online
  const port = await ensureServer(serverDir, mobilecliBinary())
  connection = await connect(
    device,
    { bundleId: SETTINGS, snapshots: join(temp, 'snapshots') },
    { port },
  )
  serial = await serialOf(adb, device.id)
  await home()
  // After the first read: mobilecli's server on the device holds an accessibility connection, which
  // sets accessibility_enabled while it runs, and for half an hour idle after
  found = await deviceState()
})

after(async () => {
  await connection?.disconnect()
  await stopServer(serverDir)
  rmSync(temp, { recursive: true, force: true })
  // Settings last, so that the rest is done when this fails. A task of it left behind comes back to
  // the front when the App above it stops: a later run's cold start of that App waited under it,
  // 45 s, for its first element
  if (serial === undefined) return
  for (const id of await settingsTasks()) {
    await adb(['-s', serial, 'shell', 'am', 'stack', 'remove', id])
  }
  await adb(['-s', serial, 'shell', 'am', 'force-stop', SETTINGS])
  // A removed task can stay on the list a few seconds
  await until("Settings' tasks leave the recents", async () => (await settingsTasks()).length === 0)
})

/** Reads until `check` holds, for 10 s at most: a page takes a moment to come, or to go */
async function until(what: string, check: () => Promise<boolean>): Promise<void> {
  const deadline = performance.now() + 10_000
  while (!(await check())) {
    if (performance.now() > deadline) assert.fail(`${what}: not in 10 s`)
    await sleep(200)
  }
}

/** Until the locator has a visible match that reads `text`, its text or else its label */
const shown = (locator: Locator, text?: string) =>
  until(`${locator.describe()} shows ${text ?? ''}`, async () =>
    (await locator.nodes()).some(
      (node) => node.isVisible && (text === undefined || (node.text ?? node.label) === text),
    ),
  )

/** The page whose title, in the collapsing toolbar of a page under the home page, is `title` */
const page = (title: string) => shown(connection.screen.getByTestId('collapsing_toolbar'), title)

/** Settings from cold, on its home page, scrolled to the top */
async function home(): Promise<void> {
  await connection.app.launch()
  await shown(connection.screen.getByTestId('homepage_title'), 'Settings')
}

/** What the nodes say: each one's text, else its label */
const said = (nodes: ViewNode[]) => nodes.map((node) => node.text ?? node.label)

/** Every node of a tree */
const everyNode = (tree: ViewNode[]): ViewNode[] =>
  tree.flatMap((node) => [node, ...everyNode(node.children)])

/** What turtle reads past Mobilewright's API, as engine/mobilewright.ts does: a locator's driver,
 *  whose reads reach the hook, and the strategy queryAll matches */
interface Internals {
  driver: { getViewHierarchy(): Promise<ViewNode[]> }
  strategy: LocatorStrategy
}

/** The Mobilewright locator under a façade one */
const mobilewright = (locator: Locator) => (locator as unknown as { source: MwLocator }).source

const internals = (locator: MwLocator) => locator as unknown as Internals

/** A strategy as far as the façade reads and writes it: its kind, and the fields countedOnce() and
 *  an action's aim go through */
function shape(strategy: unknown): unknown {
  if (typeof strategy !== 'object' || strategy === null) return strategy
  const { kind, index, parent, left, right } = strategy as Record<string, unknown>
  const fields = { kind, index, parent: shape(parent), left: shape(left), right: shape(right) }
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))
}

/** How the call failed: it was to fail */
async function failure(call: Promise<unknown>): Promise<TurtleError> {
  const error = await call.then(
    () => assert.fail('it did not fail'),
    (error: unknown) => error,
  )
  assert.ok(error instanceof TurtleError, String(error))
  return error
}

test('locators on the home page: by text, by resource id, by role, chained, nth(), filter() and or()', async () => {
  const { screen } = connection
  await home()

  assert.deepEqual(said(await screen.getByText('Network & internet').nodes()), [
    'Network & internet',
  ])
  // Android's resource id, short or in full
  assert.deepEqual(said(await screen.getByTestId('homepage_title').nodes()), ['Settings'])
  const full = screen.getByTestId('com.android.settings:id/homepage_title')
  assert.deepEqual(said(await full.nodes()), ['Settings'])
  assert.equal(await screen.getByRole('text', { name: 'Settings' }).getText(), 'Settings')
  // Two scroll views and the list in them
  assert.equal(await screen.getByRole('list').count(), 3)
  const titles = screen.getByTestId('title')
  assert.deepEqual(said(await screen.getByTestId('recycler_view').getByText('Apps').nodes()), [
    'Apps',
  ])
  assert.equal(await titles.first().getText(), 'Network & internet')
  assert.equal(await titles.nth(1).getText(), 'Connected devices')
  const rows = screen.getByTestId('text_frame')
  assert.deepEqual(said(await rows.filter({ hasText: 'Battery' }).getByTestId('title').nodes()), [
    'Battery',
  ])
  const storage = rows.filter({ has: screen.getByText('Storage') }).getByTestId('title')
  assert.deepEqual(said(await storage.nodes()), ['Storage'])
  assert.deepEqual(
    said(await screen.getByText('Storage').or(screen.getByText('Battery')).nodes()),
    ['Battery', 'Storage'],
  )
})

test('locators on a page under it, Network & internet, whose up button goes back', async () => {
  const { screen } = connection
  await home()
  await screen.getByText('Network & internet').tap()
  await page('Network & internet')

  assert.deepEqual(said(await screen.getByText('Private DNS').nodes()), ['Private DNS'])
  assert.equal(await screen.getByTestId('collapsing_toolbar').getText(), 'Network & internet')
  // Airplane mode's, which is only read
  assert.equal(await screen.getByRole('switch').count(), 1)
  const titles = screen.getByTestId('recycler_view').getByTestId('title')
  assert.equal(await titles.nth(1).getText(), 'SIMs')
  // Of the rows' widget frames, only Airplane mode's holds a switch
  const frames = screen.getByTestId('widget_frame')
  assert.ok((await frames.count()) > 1)
  assert.equal(await frames.filter({ has: screen.getByRole('switch') }).count(), 1)
  assert.deepEqual(
    said(await screen.getByText('VPN').or(screen.getByText('Private DNS')).nodes()),
    ['VPN', 'Private DNS'],
  )
  const up = screen.getByRole('button', { name: 'Navigate up' })
  assert.equal(await up.count(), 1)
  await up.tap()
  await shown(screen.getByTestId('homepage_title'), 'Settings')
})

test('tap opens a page and BACK leaves it; the screen swipes the list one way and back', async () => {
  const { screen } = connection
  await home()

  await screen.getByText('Connected devices').tap()
  await page('Connected devices')
  await screen.pressButton('BACK')
  await shown(screen.getByTestId('homepage_title'), 'Settings')

  const network = screen.getByText('Network & internet')
  await screen.swipe('up')
  await until('the list scrolls Network & internet away', async () => (await network.count()) === 0)
  await screen.swipe('down')
  await shown(network)
})

test('nodes() as mobilecli reports the screen: an entry off it is not in the tree at all, every node in the tree is visible, and scrollIntoView brings the entry in', async () => {
  const { screen, hook } = connection
  await home()
  const about = screen.getByText('About emulated device')
  const hidden = () => everyNode(hook.lastTree!).filter(({ isVisible }) => !isVisible)

  // mobilecli leaves out what nobody can see: there is no invisible match to report, or to skip
  assert.deepEqual(await about.nodes(), [])
  assert.equal(await about.count(), 0)
  assert.equal(await about.isVisible(), false)
  assert.equal(await about.getText(), null)
  assert.deepEqual(hidden(), [])

  await about.scrollIntoView()
  const [node, ...more] = await about.nodes()
  const content = (await screen.getByTestId('content').boundingBox())!
  assert.deepEqual([node?.isVisible, more], [true, []])
  assert.ok(node!.bounds.y >= content.y, JSON.stringify(node!.bounds))
  assert.ok(node!.bounds.y + node!.bounds.height <= content.y + content.height)
  assert.deepEqual(hidden(), [])
})

test('a tap on two visible matches is AMBIGUOUS_LOCATOR on its first read, and taps nothing', async () => {
  const { screen, hook } = connection
  await home()
  const dumps = hook.dumps

  const error = await failure(screen.getByTestId('title').tap())

  assert.equal(error.code, 'AMBIGUOUS_LOCATOR')
  assert.match(error.message, /^getByTestId\('title'\) matches \d+ visible elements$/)
  assert.ok((error.data as { count: number }).count > 1)
  assert.equal(hook.dumps, dumps + 1)
  // Still the home page, a while after
  await sleep(1000)
  assert.equal(await screen.getByTestId('homepage_title').isVisible(), true)
})

test("a tap on what is not there is ASSERTION_FAILED, not-found, once Mobilewright's wait is over", async () => {
  const error = await failure(connection.screen.getByTestId('nope').tap({ timeout: 1000 }))

  assert.equal(error.code, 'ASSERTION_FAILED')
  assert.equal(error.message, "getByTestId('nope').tap(): no matching element after 1000 ms")
  const { elapsed, ...data } = error.data as { elapsed: number }
  assert.deepEqual(data, {
    kind: 'not-found',
    action: 'tap',
    locator: "getByTestId('nope')",
    reason: 'Locator: no matching element found after 1000ms',
  })
  assert.ok(elapsed >= 950, String(elapsed))
})

test("every read of the tree goes through the hook, the façade's and Mobilewright's own: counted, and kept as lastTree", async () => {
  const { screen, hook } = connection
  await home()
  const battery = screen.getByText('Battery')
  const reads: [string, () => Promise<unknown>][] = [
    ['screen.viewTree()', () => screen.viewTree()],
    ['nodes()', () => battery.nodes()],
    ["Mobilewright's count()", () => mobilewright(battery).count()],
  ]

  for (const [name, read] of reads) {
    const [dumps, last] = [hook.dumps, hook.lastTree]
    await read()
    assert.equal(hook.dumps, dumps + 1, name)
    assert.notEqual(hook.lastTree, last, name)
  }
  assert.equal(await screen.viewTree(), hook.lastTree)
})

test("a tap reads the tree no more often than Mobilewright's own tap of the same element", async () => {
  const { screen, hook } = connection
  await home()
  const network = screen.getByText('Network & internet')
  /** The reads a tap takes from the home page once it has settled, as Mobilewright's check that
   *  the element stays put wants it; then back to it */
  const reads = async (tap: () => Promise<void>) => {
    await sleep(1000)
    const dumps = hook.dumps
    await tap()
    const taken = hook.dumps - dumps
    await page('Network & internet')
    await screen.pressButton('BACK')
    await shown(screen.getByTestId('homepage_title'), 'Settings')
    return taken
  }

  const ours = await reads(() => network.tap())
  const theirs = await reads(() => mobilewright(network).tap())

  assert.ok(ours <= theirs, `the façade's tap read ${ours} times, Mobilewright's ${theirs}`)
})

test("an interrupt is handled on the read that finds it on screen: Settings' Private DNS dialog, cancelled", async () => {
  const { screen, hook } = connection
  await home()
  await screen.getByText('Network & internet').tap()
  await shown(screen.getByText('Private DNS'))
  const dialog = screen.getByTestId('private_dns_radio_group')
  const privateDns: Interrupt = {
    name: 'private-dns',
    when: (s) => s.getByTestId('private_dns_radio_group'),
    handle: (_, s) => s.getByText('Cancel', { exact: true }).tap(),
  }
  const handled = hook.handled.length

  hook.install([privateDns])
  try {
    await screen.getByText('Private DNS').tap()
    await until('a read handles the dialog', async () => {
      await screen.viewTree()
      return hook.handled.length > handled
    })
  } finally {
    // Once is the case: a dialog still on its way out must not be cancelled twice
    hook.install([])
  }

  assert.deepEqual(hook.handled.slice(handled), ['private-dns'])
  await until('the dialog goes', async () => (await dialog.count()) === 0)
  await shown(screen.getByText('Private DNS'))
})

test("R1a: a chain counts a node once on the real tree, where Mobilewright's list has it once for each ancestor its parent matches", async () => {
  const { screen } = connection
  await home()
  // listitem is any LinearLayout or RelativeLayout: Apps' row, its text frame, and the containers
  // the list is in
  const apps = screen.getByRole('listitem').getByText('Apps')

  assert.ok((await mobilewright(apps).count()) > 1)
  assert.equal(await apps.count(), 1)
  assert.deepEqual(said(await apps.nodes()), ['Apps'])
  // So does nth(): there is no second Apps, where Mobilewright's nth(1) is the first again
  assert.equal(await apps.nth(1).count(), 0)
  assert.equal(await mobilewright(apps.nth(1)).count(), 1)
  await apps.tap()
  await page('Apps')
})

test('R1a: a tap that starts on the page before its element re-aims on each read, and taps its own match on the page that comes, not the first', async () => {
  const { screen, hook } = connection
  await home()
  await screen.getByText('Network & internet').tap()
  await page('Network & internet')
  // Storage is the second on the home page: an aim kept from the first read, which matches
  // neither, would take Mobilewright's first match, Apps
  const both = /^(Apps|Storage)$/
  const storage = screen.getByText(both).nth(1)
  const dumps = hook.dumps

  const tapped = storage.tap({ timeout: 15_000 })
  await until('the tap reads the screen', async () => hook.dumps > dumps)
  assert.deepEqual(
    everyNode(hook.lastTree!).filter(({ text }) => text !== undefined && both.test(text)),
    [],
  )
  await screen.pressButton('BACK')
  await tapped

  await page('Storage')
})

test("R1a: Mobilewright's internals the façade reads and writes are there, in the shape it knows", async () => {
  const { screen, device: facade, hook } = connection
  await home()
  const titles = mobilewright(screen.getByTestId('title'))

  // The driver whose reads are the hook's
  const dumps = hook.dumps
  const tree = await internals(titles).driver.getViewHierarchy()
  assert.equal(hook.dumps, dumps + 1)
  assert.equal(hook.lastTree, tree)
  // The strategy of each kind the façade goes through
  const composed = screen
    .getByTestId('text_frame')
    .filter({ hasText: 'Apps' })
    .getByText('Apps')
    .or(screen.getByText('Battery'))
    .nth(0)
  const chain = { kind: 'chain', parent: { kind: 'root' } }
  assert.deepEqual(shape(internals(mobilewright(composed)).strategy), {
    kind: 'nth',
    index: 0,
    parent: {
      kind: 'or',
      left: { kind: 'chain', parent: { kind: 'filter', parent: chain } },
      right: chain,
    },
  })
  // An nth()'s index and parent, which an action's aim writes: Mobilewright reads them afresh
  // on each query
  const target = titles.nth(0)
  const aimed = internals(target).strategy as Extract<LocatorStrategy, { kind: 'nth' }>
  assert.equal(aimed.parent, internals(titles).strategy)
  aimed.index = 1
  assert.equal(await target.getText(), 'Connected devices')
  aimed.parent = internals(mobilewright(screen.getByText('Battery'))).strategy
  aimed.index = 0
  assert.equal(await target.getText(), 'Battery')
  // The platform, which Mobilewright keeps in the session connect() returned
  assert.deepEqual(facade.info(), { id: device.id, platform: 'android' })
})

/** A turtle project on Settings, in `dir`: its one case applies a scenario with one rule, checks
 *  in step 1 that the rule is on the tunnel, and fails in step 2 */
function failingProject(dir: string): void {
  const key = 'GET:turtle-contract.invalid/rule'
  const { type, id } = device
  const settings = {
    name: 'contract',
    platform: 'android',
    device: { type, id },
    bundleId: SETTINGS,
  }
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ private: true, type: 'module' }),
    'turtle.config.ts': [
      "import { defineConfig } from 'turtle-use'",
      'export default defineConfig({',
      `  net: { adminUrl: '${TUNNEL}' },`,
      `  projects: [${JSON.stringify(settings)}],`,
      '})',
    ].join('\n'),
    'cases/CONTRACT-NET-001.md': [
      '---',
      'id: CONTRACT-NET-001',
      'title: A case that fails leaves no rule of its scenario on the tunnel',
      'network: scenarios/contract.json',
      '---',
      '## Steps',
      '1. Open Settings',
      "   Expect: its home page shows, the scenario's rule on the tunnel",
      '2. Look for what Settings does not have',
      '   Expect: it shows, which it never does',
    ].join('\n'),
    'scenarios/contract.json': JSON.stringify({
      mocks: [{ key, mode: 'json', status_code: 200, json_response: { contract: true } }],
    }),
    'tests/CONTRACT-NET-001.test.ts': [
      "import { expect, test } from 'turtle-use'",
      "test.case('CONTRACT-NET-001', async ({ app, screen, step, net }) => {",
      '  await step(1, async () => {',
      '    await app.launch()',
      "    await expect(screen.getByTestId('homepage_title')).toBeVisible({ timeout: 20_000 })",
      "    const rules = await (await fetch(net!.adminUrl + '/__admin__/mocks')).json()",
      `    expect(rules.mocks.map((rule: { key: string }) => rule.key)).toContain('${key}')`,
      '  })',
      '  await step(2, async () => {',
      "    await expect(screen.getByText('Not in Settings')).toBeVisible({ timeout: 1000 })",
      '  })',
      '})',
    ].join('\n'),
  }
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), `${content}\n`)
  }
  // As npm i turtle-use would, onto this checkout: its dist, which npm run test:contract builds
  mkdirSync(join(dir, 'node_modules'))
  symlinkSync(REPO, join(dir, 'node_modules', 'turtle-use'))
}

/** turtle run, built, with --json in `cwd`: its exit code, the envelope it prints, and what went to
 *  stderr, Playwright's report among it */
function turtleRun(cwd: string, ...args: string[]) {
  const child = spawn(process.execPath, [join(REPO, 'dist', 'cli.js'), 'run', ...args, '--json'], {
    cwd,
  })
  let [stdout, stderr] = ['', '']
  child.stdout.on('data', (chunk) => (stdout += chunk))
  child.stderr.on('data', (chunk) => (stderr += chunk))
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) =>
    child.on('close', (code) => resolve({ code, stdout, stderr })),
  )
}

const rulesOnTunnel = async () =>
  ((await (await fetch(`${TUNNEL}/__admin__/mocks`)).json()) as { mocks: unknown[] }).mocks

test('review T1: a case that fails under turtle run leaves no rule of its scenario on the tunnel, and case.json has the failure', async (t) => {
  const health = await fetch(`${TUNNEL}/__admin__/health`).catch((error: Error) => error)
  if (health instanceof Error) {
    const why = (health.cause as Error | undefined)?.message ?? health.message
    return t.skip(`no tunnel answers at ${TUNNEL} (${why}): the case applies its scenario there`)
  }
  assert.deepEqual(await rulesOnTunnel(), [], `${TUNNEL} has rules already: none must be left`)
  const project = join(temp, 'project')
  failingProject(project)

  const { code, stdout, stderr } = await turtleRun(project, '--case', 'CONTRACT-NET-001')

  const { error } = JSON.parse(stdout || '{}') as { error?: { data?: { runDir?: string } } }
  const runDir = error?.data?.runDir
  assert.ok(code !== 0 && runDir !== undefined, `exit ${code}: ${stdout}${stderr.slice(-2000)}`)
  const record = JSON.parse(
    readFileSync(join(runDir, 'CONTRACT-NET-001', 'contract', 'case.json'), 'utf8'),
  )
  assert.equal(record.result, 'failed')
  // Step 1 saw the scenario's rule on the tunnel
  assert.deepEqual(
    record.steps.map(({ n, ok }: { n: number; ok: boolean }) => [n, ok]),
    [
      [1, true],
      [2, false],
    ],
  )
  assert.deepEqual([record.failure.step, record.failure.code], [2, 'ASSERTION_FAILED'])
  assert.deepEqual(await rulesOnTunnel(), [])
})

test('the cases leave the settings and the third-party packages as they found them', async () => {
  assert.deepEqual(changes(found, await deviceState()), {})
})
