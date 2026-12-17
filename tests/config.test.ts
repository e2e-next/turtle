// turtle.config.ts as Playwright's config: what defineConfig hands Mobilewright for each field, and
// what it refuses; and the file as the commands load it, which a config written wrong fails as
// CONFIG_INVALID. Paths resolve against the directory the tests run in, as they do against the one
// turtle runs in.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { defineConfig, type ProjectConfig, type TurtleConfig } from '../src/config.ts'
import { TurtleError } from '../src/errors.ts'
import { loadConfig } from '../src/load-config.ts'

/** Playwright's own matcher of testIgnore, which takes a string for a glob */
const { createFileMatcher } = createRequire(import.meta.url)('playwright/lib/util') as {
  createFileMatcher: (patterns: string | RegExp | (string | RegExp)[]) => (file: string) => boolean
}

const PROJECT: ProjectConfig = {
  name: 'android-emu',
  platform: 'android',
  device: { type: 'emulator', name: /Pixel 8 API 35/ },
  bundleId: 'com.example.app',
}

const EVERYTHING: TurtleConfig = {
  cases: 'md',
  tests: 'ts',
  runs: 'out',
  interrupts: 'interrupts.ts',
  net: { adminUrl: 'http://127.0.0.1:8001', session: 'clean' },
  projects: [
    {
      ...PROJECT,
      launchActivity: '.ui.LoginActivity',
      locale: 'en-US',
    },
  ],
  timeouts: { action: 3_000, expect: 4_000, case: 120_000 },
  judge: { mode: 'command', command: ['claude', '-p'], env: { ANTHROPIC_API_KEY: null } },
  executor: { name: 'command', command: ['codex', 'exec', '-'], budget: { actions: 8 } },
  affected: { 'feature/cart/**': ['cart'], 'app/src/main/res/**': ['p0', 'ui'] },
}

test('each field lands where Playwright or Mobilewright reads it, and turtle keeps its own', () => {
  const { globalSetup, globalTeardown, reporter: _reporter, ...config } = defineConfig(EVERYTHING)

  assert.deepEqual(config, {
    testDir: resolve('ts'),
    outputDir: resolve('out', 'test-results'),
    workers: 1,
    expect: { timeout: 4_000 },
    use: { actionTimeout: 3_000 },
    metadata: {
      turtle: {
        cases: resolve('md'),
        runs: resolve('out'),
        snapshots: resolve('.turtle', 'snapshots'),
        interrupts: resolve('interrupts.ts'),
        net: { adminUrl: 'http://127.0.0.1:8001', session: 'clean' },
        projects: {
          'android-emu': {
            launchActivity: '.ui.LoginActivity',
            locale: 'en-US',
          },
        },
        judge: {
          mode: 'command',
          command: ['claude', '-p'],
          timeoutMs: 120_000,
          env: { ANTHROPIC_API_KEY: null },
        },
        executor: {
          name: 'command',
          command: ['codex', 'exec', '-'],
          budget: { actions: 8, timeoutMs: 300_000 },
          env: {},
        },
        affected: { 'feature/cart/**': ['cart'], 'app/src/main/res/**': ['p0', 'ui'] },
      },
    },
    projects: [
      {
        name: 'android-emu',
        timeout: 120_000,
        use: {
          platform: 'android',
          deviceType: 'emulator',
          deviceName: /Pixel 8 API 35/,
          deviceId: undefined,
          bundleId: 'com.example.app',
          autoAppLaunch: false,
        },
      },
    ],
  })
  // Mobilewright's defineConfig had it last: its device pool is what allocates the device. Then
  // turtle's, which connects to the tunnel
  assert.ok(Array.isArray(globalSetup), String(globalSetup))
  assert.match(String(globalSetup[0]), /device-pool[/\\]setup\.js$/)
  assert.equal(globalSetup[1], fileURLToPath(new URL('../src/net-setup.ts', import.meta.url)))
  // turtle's, which puts the devices' proxies back, then the device pool's
  assert.ok(Array.isArray(globalTeardown), String(globalTeardown))
  assert.equal(globalTeardown[0], fileURLToPath(new URL('../src/net-teardown.ts', import.meta.url)))
  assert.match(String(globalTeardown[1]), /device-pool[/\\]teardown\.js$/)
})

test("under turtle run, which gives the port of the run's mobilecli server in TURTLE_MOBILECLI_PORT, Mobilewright's driver is for that server, which its device pool starts and stops with the run; without, there is none, and Mobilewright's own is for 12000", (t) => {
  const was = process.env.TURTLE_MOBILECLI_PORT
  t.after(() => {
    if (was === undefined) delete process.env.TURTLE_MOBILECLI_PORT
    else process.env.TURTLE_MOBILECLI_PORT = was
  })
  process.env.TURTLE_MOBILECLI_PORT = '50777'

  const { driver } = defineConfig({ projects: [PROJECT] }) as { driver?: Record<string, unknown> }

  // Mobilewright's own: the device pool's globalSetup calls prepare() on the config's driver, its
  // teardown dispose(), and each worker connects through it (spec, Risks)
  assert.equal(driver?.serverUrl, 'ws://localhost:50777/ws')
  assert.equal(typeof driver?.prepare, 'function')
  assert.equal(typeof driver?.dispose, 'function')
  delete process.env.TURTLE_MOBILECLI_PORT
  assert.equal('driver' in defineConfig({ projects: [PROJECT] }), false)
})

test("under turtle run --device, which gives the device's id in TURTLE_DEVICE with the run's port, each project's deviceId is that id, an iOS simulator's as an Android device's, which Mobilewright's pool takes with the name; without the port, as in a person's shell, the project's own (device-selection, ios-doctor-run-checks)", (t) => {
  const was = [process.env.TURTLE_DEVICE, process.env.TURTLE_MOBILECLI_PORT]
  t.after(() => {
    for (const [name, value] of [
      ['TURTLE_DEVICE', was[0]],
      ['TURTLE_MOBILECLI_PORT', was[1]],
    ] as const) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  })
  const IOS: ProjectConfig = {
    name: 'ios-sim',
    platform: 'ios',
    device: { type: 'simulator', name: /iPhone/ },
    bundleId: 'com.example.app',
  }
  const uses = () =>
    (defineConfig({ projects: [PROJECT, IOS] }).projects as { use: Record<string, unknown> }[]).map(
      ({ use }) => use,
    )
  process.env.TURTLE_DEVICE = 'Pixel_8_API_35_2'
  process.env.TURTLE_MOBILECLI_PORT = '50777'
  const [android] = uses()
  assert.deepEqual(
    [android!.deviceId, android!.deviceName],
    ['Pixel_8_API_35_2', PROJECT.device.name],
  )
  process.env.TURTLE_DEVICE = '1A2B3C4D-0000-4000-8000-000000000001'
  const [, ios] = uses()
  assert.deepEqual([ios!.deviceId, ios!.deviceName], [process.env.TURTLE_DEVICE, /iPhone/])
  delete process.env.TURTLE_MOBILECLI_PORT
  assert.deepEqual(
    uses().map(({ deviceId }) => deviceId),
    [undefined, undefined],
  )
})

test("turtle's reporter in place of Playwright's list: the module beside config.ts, as source or as built", () => {
  for (const config of [EVERYTHING, { projects: [PROJECT] }]) {
    assert.deepEqual(defineConfig(config).reporter, [
      [fileURLToPath(new URL('../src/report/reporter.ts', import.meta.url))],
    ])
  }
})

test('a device by id', () => {
  const { projects } = defineConfig({
    projects: [{ ...PROJECT, device: { type: 'emulator', id: 'Pixel_8_API_35' } }],
  })

  assert.deepEqual(projects?.[0]?.use, {
    platform: 'android',
    deviceType: 'emulator',
    deviceName: undefined,
    deviceId: 'Pixel_8_API_35',
    bundleId: 'com.example.app',
    autoAppLaunch: false,
  })
})

test('left out: cases, tests and runs, no tunnel, a case timeout for a mobile App, and the rest Mobilewright and Playwright set', () => {
  const config = defineConfig({ projects: [PROJECT] })

  assert.equal(config.testDir, resolve('tests'))
  assert.equal(config.outputDir, resolve('runs', 'test-results'))
  assert.deepEqual(config.metadata?.turtle, {
    cases: resolve('cases'),
    runs: resolve('runs'),
    snapshots: resolve('.turtle', 'snapshots'),
    net: false,
    projects: { 'android-emu': {} },
  })
  assert.deepEqual(
    [config.projects?.[0]?.timeout, config.expect?.timeout, config.use?.actionTimeout],
    [300_000, undefined, undefined],
  )
  // No tunnel to connect to: Mobilewright's setup and teardown alone
  assert.match(String(config.globalSetup), /^[^,]*device-pool[/\\]setup\.js$/)
  assert.match(String(config.globalTeardown), /^[^,]*device-pool[/\\]teardown\.js$/)
})

test("the case timeout is every project's and not the config's, which Mobilewright's fixture takes for the device's RPC timeout", () => {
  const two = [PROJECT, { ...PROJECT, name: 'android-emu-2' }]
  for (const [timeouts, timeout] of [
    [undefined, 300_000],
    [{ case: 120_000 }, 120_000],
  ] as const) {
    const config = defineConfig({ projects: two, timeouts })

    assert.equal(config.timeout, undefined)
    assert.deepEqual(
      config.projects?.map((project) => project.timeout),
      [timeout, timeout],
    )
  }
})

test("net.adminUrl is the admin port's URL, without a / at its end or tunnel's /__admin__: turtle adds that to each path", () => {
  for (const written of [
    'http://127.0.0.1:8001',
    'http://127.0.0.1:8001/',
    'http://127.0.0.1:8001/__admin__',
    'http://127.0.0.1:8001/__admin__/',
  ]) {
    const { metadata } = defineConfig({
      net: { adminUrl: written, session: 'clean' },
      projects: [PROJECT],
    })

    assert.deepEqual(
      metadata?.turtle.net,
      { adminUrl: 'http://127.0.0.1:8001', session: 'clean' },
      written,
    )
  }
})

test('TURTLE_CASES_DIR is the cases directory, for test.case to read the md before any fixture', () => {
  defineConfig({ cases: 'md', projects: [PROJECT] })
  assert.equal(process.env.TURTLE_CASES_DIR, resolve('md'))

  defineConfig({ projects: [PROJECT] })
  assert.equal(process.env.TURTLE_CASES_DIR, resolve('cases'))
})

test('metadata.turtle survives JSON, which is how Playwright hands it to its workers', () => {
  for (const config of [EVERYTHING, { projects: [PROJECT] }]) {
    const turtle = defineConfig(config).metadata?.turtle
    assert.deepEqual(JSON.parse(JSON.stringify(turtle)), turtle)
  }
})

test('a project may still say app, which nothing reads: the config loads, and turtle keeps none of it', () => {
  const config = { projects: [{ ...PROJECT, app: 'build/app-debug.apk', locale: 'en-US' }] }
  assert.deepEqual(defineConfig(config).metadata?.turtle.projects, {
    'android-emu': { locale: 'en-US' },
  })
})

test('a judge of another mode is told the one there is, and where to copy it from: init leaves the config the project has as it is', () => {
  const config = { judge: { mode: 'api' }, projects: [PROJECT] } as never
  assert.throws(
    () => defineConfig(config),
    (error: unknown) => {
      const { hint } = error as TurtleError
      assert.match(hint!, /copy one from turtle's package, assets\/templates\/ai-claude\.txt/)
      assert.match(hint!, /ai-codex\.txt\. turtle init writes one only into a config it creates$/)
      return true
    },
  )
})

test('what this version cannot do is CONFIG_INVALID', () => {
  const projects = [PROJECT]
  const cases: [object, RegExp][] = [
    [{}, /no project/],
    [{ projects: [] }, /no project/],
    [{ projects: [{ ...PROJECT, platform: 'windows' }] }, /platform windows/],
    [{ judge: { mode: 'api' }, projects }, /judge mode api is not in this version/],
    [{ judge: { mode: 'file' }, projects }, /judge mode file is not in this version/],
    [{ judge: { mode: 'command' }, projects }, /judge: command is the argv/],
    [{ judge: { mode: 'command', command: [] }, projects }, /judge: command is the argv/],
    [{ judge: { mode: 'command', command: 'claude -p' }, projects }, /judge: command is the argv/],
    [{ judge: { mode: 'command', command: ['claude'], timeoutMs: 0 }, projects }, /timeoutMs/],
    [{ gate: 'strict', projects }, /gate/],
    [{ executor: 'builtin', projects }, /executor builtin is not in this version/],
    [{ executor: { name: 'acp' }, projects }, /executor acp is not in this version/],
    [{ executor: { name: 'command' }, projects }, /executor: command is the argv/],
    [
      { executor: { name: 'command', command: ['codex'], budget: { actions: 0 } }, projects },
      /budget/,
    ],
    [{ net: { session: 'clean' }, projects }, /net/],
    [{ net: true, projects }, /net/],
    [{ net: 'http://127.0.0.1:8001', projects }, /net/],
  ]
  for (const [config, message] of cases) {
    assert.throws(() => defineConfig(config as TurtleConfig), {
      name: 'TurtleError',
      code: 'CONFIG_INVALID',
      message,
    })
  }
})

test("net.devices maps a device's id to its own tunnel, each admin port's URL as adminUrl's: any other is CONFIG_INVALID, which says how to write one (stage 2)", () => {
  const { metadata } = defineConfig({
    net: {
      adminUrl: 'http://127.0.0.1:8001/',
      devices: { Pixel_8_API_35_2: 'http://127.0.0.1:8002/__admin__/' },
    },
    projects: [PROJECT],
  })
  assert.deepEqual(metadata?.turtle.net, {
    adminUrl: 'http://127.0.0.1:8001',
    devices: { Pixel_8_API_35_2: 'http://127.0.0.1:8002' },
  })

  for (const devices of [[], 'Pixel_8_API_35_2', null, { Pixel_8_API_35_2: 8002 }, { '': 'x' }]) {
    assert.throws(
      () =>
        defineConfig({
          net: { adminUrl: 'http://127.0.0.1:8001', devices },
          projects: [PROJECT],
        } as unknown as TurtleConfig),
      (error: TurtleError) =>
        error.code === 'CONFIG_INVALID' &&
        /^net\.devices/.test(error.message) &&
        /'Pixel_8_API_35_2': 'http:\/\/127\.0\.0\.1:8002'/.test(error.hint ?? ''),
      JSON.stringify(devices),
    )
  }
})

test('net.redact names the JSON keys, headers and query parameters turtle redacts on top of its own: a list of names, or CONFIG_INVALID', () => {
  const { metadata } = defineConfig({
    net: { adminUrl: 'http://127.0.0.1:8001', redact: ['code', 'pin'] },
    projects: [PROJECT],
  })
  assert.deepEqual(metadata?.turtle.net, {
    adminUrl: 'http://127.0.0.1:8001',
    redact: ['code', 'pin'],
  })
  for (const redact of ['code', [1], [''], null]) {
    assert.throws(
      () =>
        defineConfig({
          net: { adminUrl: 'http://127.0.0.1:8001', redact },
          projects: [PROJECT],
        } as unknown as TurtleConfig),
      (error: TurtleError) => error.code === 'CONFIG_INVALID' && /^net\.redact/.test(error.message),
      JSON.stringify(redact),
    )
  }
})

test("a case runs only on the projects its md's devices names, every project where it names none: each project leaves out the cases that do not name it", () => {
  const cases = mkdtempSync(join(tmpdir(), 'turtle-cases-'))
  const md = (id: string, devices?: string) =>
    writeFileSync(
      join(cases, `${id}.md`),
      `---\nid: ${id}\n${devices === undefined ? '' : `devices: ${devices}\n`}---\n# ${id}\n`,
    )
  md('DEMO-001', '[android-emu]')
  md('DEMO-002', '[android-emu, android-emu-b]')
  md('DEMO-003')
  md('DEMO-0010', '[android-emu-b]')

  const { projects } = defineConfig({
    cases,
    projects: [PROJECT, { ...PROJECT, name: 'android-emu-b' }],
  })

  const [a, b] = projects as { name: string; grepInvert?: RegExp }[]
  const left = (project: { grepInvert?: RegExp } | undefined) =>
    ['DEMO-001', 'DEMO-002', 'DEMO-003', 'DEMO-0010', 'DEMO-00100'].filter((id) =>
      project?.grepInvert?.test(`android-emu tests/${id}.test.ts ${id} A title @p0`),
    )
  assert.deepEqual(left(a), ['DEMO-0010'])
  assert.deepEqual(left(b), ['DEMO-001'])
  // No cases directory, or none that names devices: nothing left out
  const plain = defineConfig({ cases: join(cases, 'none'), projects: [PROJECT] })
  assert.equal((plain.projects?.[0] as { grepInvert?: RegExp }).grepInvert, undefined)
})

test("a project runs its own ts of a case, tests/<id>.<project>.test.ts, in place of the shared one beside it, and no other project's", () => {
  // A directory a glob would not match itself in
  const dir = join(mkdtempSync(join(tmpdir(), 'turtle-own-ts-')), 'proj [wip]')
  const ts = (file: string) => {
    mkdirSync(join(dir, file, '..'), { recursive: true })
    writeFileSync(join(dir, file), '')
    return join(dir, file)
  }
  const shared = ts('DEMO-001.test.ts')
  const own = ts('DEMO-001.ios-sim.test.ts')
  const nested = ts('cart/DEMO-002.test.ts')
  const nestedOwn = ts('cart/DEMO-002.android-emu.test.ts')
  // A name that is not a project's is a shared ts's, dots and all
  const dotted = ts('DEMO-003.smoke.test.ts')
  // Two names that fit: the longer is the project
  const longer = ts('DEMO-004.b.ios-sim.test.ts')

  const { projects } = defineConfig({
    tests: dir,
    projects: [
      PROJECT,
      { ...PROJECT, name: 'ios-sim', platform: 'ios', device: { type: 'simulator', name: /16/ } },
      { ...PROJECT, name: 'b.ios-sim' },
    ],
  })
  // As Playwright matches them
  const ignored = (name: string) => {
    const matches = createFileMatcher(projects!.find((each) => each.name === name)!.testIgnore!)
    return [shared, own, nested, nestedOwn, dotted, longer].filter((file) => matches(file))
  }
  assert.deepEqual(ignored('android-emu'), [own, nested, longer])
  assert.deepEqual(ignored('ios-sim'), [shared, nestedOwn, longer])
  assert.deepEqual(ignored('b.ios-sim'), [own, nestedOwn])
  // A file of another name's case is not left out: the match is exact, case and all
  const upper = ts('demo-001.test.ts')
  assert.equal(createFileMatcher(projects![1]!.testIgnore!)(upper), false)
  // No ts of a project's own: nothing left out
  const plain = defineConfig({ tests: join(dir, 'none'), projects: [PROJECT] })
  assert.equal(plain.projects?.[0]?.testIgnore, undefined)
})

test('retries.flaky is how often a flaky case runs again, 1 by default, which test.case reads as Playwright collects; a number not whole or below 0 is CONFIG_INVALID (stage 2)', () => {
  defineConfig({ projects: [PROJECT] })
  assert.equal(process.env.TURTLE_FLAKY_RETRIES, '1')
  defineConfig({ projects: [PROJECT], retries: { flaky: 3 } })
  assert.equal(process.env.TURTLE_FLAKY_RETRIES, '3')
  defineConfig({ projects: [PROJECT], retries: { flaky: 0 } })
  assert.equal(process.env.TURTLE_FLAKY_RETRIES, '0')

  for (const flaky of [-1, 1.5, '2', null]) {
    assert.throws(
      () => defineConfig({ projects: [PROJECT], retries: { flaky } } as unknown as TurtleConfig),
      { name: 'TurtleError', code: 'CONFIG_INVALID', message: /^retries\.flaky is a whole number/ },
      JSON.stringify(flaky),
    )
  }
})

test('stats: window and staleDays as given land in metadata.turtle, each a whole number above 0, else CONFIG_INVALID (stage 2)', () => {
  const { metadata } = defineConfig({ projects: [PROJECT], stats: { window: 30, staleDays: 7 } })
  assert.deepEqual(metadata?.turtle.stats, { window: 30, staleDays: 7 })
  assert.equal(defineConfig({ projects: [PROJECT] }).metadata?.turtle.stats, undefined)

  for (const stats of [{ window: 0 }, { staleDays: -1 }, { window: 2.5 }, { staleDays: '14' }]) {
    assert.throws(
      () => defineConfig({ projects: [PROJECT], stats } as unknown as TurtleConfig),
      {
        name: 'TurtleError',
        code: 'CONFIG_INVALID',
        message: /^stats\.(window|staleDays) is a whole number above 0/,
      },
      JSON.stringify(stats),
    )
  }
})

test("retries and stats are objects of their own fields: Playwright's retries: 2, or a field turtle does not have, is CONFIG_INVALID, not ignored (review M5)", () => {
  for (const [config, message] of [
    [{ retries: 2 }, /^retries is an object of flaky, not 2/],
    [{ retries: { flaky: 1, all: 2 } }, /^retries is an object of flaky/],
    [{ stats: 5 }, /^stats is an object of window and staleDays, not 5/],
    [{ stats: { window: 5, days: 3 } }, /^stats is an object of window and staleDays/],
  ] as const) {
    assert.throws(
      () => defineConfig({ projects: [PROJECT], ...config } as unknown as TurtleConfig),
      { name: 'TurtleError', code: 'CONFIG_INVALID', message },
      JSON.stringify(config),
    )
  }
})

test('affected maps each glob to a tag at least: any other is CONFIG_INVALID, which names the glob and says how to write one', () => {
  for (const affected of [
    [],
    'feature/**',
    null,
    { 'feature/cart/**': [] },
    { 'feature/cart/**': 'cart' },
    { 'feature/cart/**': ['cart', ''] },
    { 'feature/cart/**': [1] },
    { '': ['cart'] },
  ]) {
    assert.throws(
      () => defineConfig({ affected, projects: [PROJECT] } as unknown as TurtleConfig),
      (error: TurtleError) =>
        error.code === 'CONFIG_INVALID' &&
        /^affected/.test(error.message) &&
        /'feature\/cart\/\*\*': \['cart'\]/.test(error.hint ?? ''),
      JSON.stringify(affected),
    )
  }
  assert.throws(() => defineConfig({ affected: { 'feature/cart/**': [] }, projects: [PROJECT] }), {
    message: "affected: 'feature/cart/**' maps to [], not to tags",
  })
})

test("a project's locale is a BCP 47 tag, subtags of letters and digits joined by -: any other is CONFIG_INVALID, which names the project and says how to write one", () => {
  for (const locale of ['en', 'en-US', 'zh-Hans-CN', 'es-419']) {
    assert.doesNotThrow(() => defineConfig({ projects: [{ ...PROJECT, locale }] }), locale)
  }
  for (const locale of ['', 'en_US', 'en-', '-en', 'en--US', 'en US', 'en.US', 1, null]) {
    assert.throws(
      () => defineConfig({ projects: [{ ...PROJECT, locale } as ProjectConfig] }),
      (error) => {
        assert.ok(error instanceof TurtleError, String(error))
        assert.equal(error.code, 'CONFIG_INVALID')
        assert.match(error.message, /^project android-emu: locale /)
        assert.match(error.hint ?? '', /'en-US'/)
        return true
      },
      String(locale),
    )
  }
})

test("executor 'none', and no judge, leave the run as stage 1's: none in metadata", () => {
  const { turtle } = defineConfig({ executor: 'none', projects: [PROJECT] }).metadata!
  assert.deepEqual([turtle.judge, turtle.executor], [undefined, undefined])
})

test('a project without its device or its bundleId is CONFIG_INVALID, which names the project and the field', () => {
  const { device: _device, ...noDevice } = PROJECT
  const { bundleId: _bundleId, ...noBundleId } = PROJECT
  for (const [project, message] of [
    [noDevice, /project android-emu has no device/],
    [noBundleId, /project android-emu has no bundleId/],
  ] as const) {
    assert.throws(() => defineConfig({ projects: [project as ProjectConfig] }), {
      name: 'TurtleError',
      code: 'CONFIG_INVALID',
      message,
    })
  }
})

/** A directory of its own with this turtle.config.ts, which imports turtle's defineConfig from the
 *  source, where a project's would import it from turtle-use, and a package.json of the type given */
function configDir(source: string, type = 'module'): string {
  const dir = mkdtempSync(join(tmpdir(), 'turtle-config-'))
  writeFileSync(join(dir, 'package.json'), `{ "type": "${type}" }\n`)
  writeFileSync(join(dir, 'turtle.config.ts'), source)
  return dir
}

const CONFIG_TS = fileURLToPath(new URL('../src/config.ts', import.meta.url))

const PROJECT_TS =
  "{ name: 'android-emu', platform: 'android', device: { type: 'emulator' }, bundleId: 'com.example.app' }"

test('loadConfig hands on what turtle.config.ts exports', async () => {
  const dir = configDir(
    `import { defineConfig } from '${CONFIG_TS}'\nexport default defineConfig({ projects: [${PROJECT_TS}] })\n`,
  )

  const config = await loadConfig(dir)

  assert.deepEqual(
    config.projects.map(({ name, use }) => [name, use.bundleId]),
    [['android-emu', 'com.example.app']],
  )
})

/** What loadConfig threw, which has to be CONFIG_INVALID */
async function invalid(dir: string): Promise<TurtleError> {
  try {
    await loadConfig(dir)
  } catch (error) {
    assert.ok(error instanceof TurtleError, String(error))
    assert.equal(error.code, 'CONFIG_INVALID')
    return error
  }
  assert.fail('loadConfig loaded it')
}

test('a turtle.config.ts Node cannot load is CONFIG_INVALID that says why, and where, and how to fix it: an enum, a syntax error, turtle-use not installed', async () => {
  for (const [source, said] of [
    ['enum Kind { Emulator }\nexport default { kind: Kind.Emulator }\n', /enum is not supported/],
    ['export default {\n  projects: [\n}\n', /Expression expected, at \S+turtle\.config\.ts:3$/],
    [
      "import { defineConfig } from 'turtle-use'\nexport default defineConfig({ projects: [] })\n",
      /Cannot find package 'turtle-use'/,
    ],
  ] as const) {
    const error = await invalid(configDir(source))

    assert.match(error.message, /^cannot load turtle\.config\.ts: /)
    assert.match(error.message, said)
    for (const advice of [/enum/, /import type/, /npm i -D turtle-use/]) {
      assert.match(error.hint ?? '', advice)
    }
  }
})

test('a turtle.config.ts under a package.json that says "type": "commonjs", as npm 11\'s npm init -y writes it, is CONFIG_INVALID whose hint names that package.json and says to set "type": "module"', async () => {
  const sources = [
    `import { defineConfig } from '${CONFIG_TS}'\nexport default defineConfig({ projects: [${PROJECT_TS}] })\n`,
    // An export alone fails as well
    'export default {}\n',
  ]
  for (const source of sources) {
    const error = await invalid(configDir(source, 'commonjs'))

    assert.match(error.message, /^cannot load turtle\.config\.ts: /)
    assert.match(
      error.hint ?? '',
      /^package\.json says "type": "commonjs", .*: set "type": "module" in it/,
    )
  }

  // The package.json Node goes by is the nearest: above, where there is none beside
  const root = configDir('', 'commonjs')
  mkdirSync(join(root, 'e2e'))
  writeFileSync(join(root, 'e2e', 'turtle.config.ts'), sources[0]!)
  const above = await invalid(join(root, 'e2e'))
  assert.match(above.hint ?? '', /^\.\.\/package\.json says "type": "commonjs", /)
})

test('a turtle.config.ts without a default export is CONFIG_INVALID', async () => {
  const error = await invalid(
    configDir(
      `import { defineConfig } from '${CONFIG_TS}'\nexport const config = defineConfig({ projects: [${PROJECT_TS}] })\n`,
    ),
  )

  assert.match(error.message, /no default export/)
  assert.match(error.hint ?? '', /export default defineConfig/)
})

test("a config that turtle's defineConfig did not make, as Mobilewright's own makes, is CONFIG_INVALID", async () => {
  const mobilewright = import.meta.resolve('mobilewright')
  const error = await invalid(
    configDir(
      `import { defineConfig } from '${mobilewright}'\nexport default defineConfig({ projects: [{ name: 'android-emu', use: { platform: 'android' } }] })\n`,
    ),
  )

  assert.match(error.message, /defineConfig/)
  assert.match(error.hint ?? '', /from 'turtle-use'/)
})

test("what defineConfig refuses reaches loadConfig's caller as defineConfig said it", async () => {
  const error = await invalid(
    configDir(
      `import { defineConfig } from '${CONFIG_TS}'\nexport default defineConfig({ projects: [{ name: 'android-emu', platform: 'android', bundleId: 'com.example.app' }] })\n`,
    ),
  )

  assert.equal(error.message, 'project android-emu has no device')
})

test("appPath, the App's build a real iPhone's snapshots are put back with, is relative to the config file, as its other paths are (ios-real-device)", () => {
  const project = { ...PROJECT, appPath: 'build/Example.app' }

  const { metadata } = defineConfig({ projects: [project] })

  assert.deepEqual(metadata?.turtle.projects, {
    'android-emu': { appPath: resolve('build/Example.app') },
  })
})
