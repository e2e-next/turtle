// turtle.config.ts as Playwright's config: what defineConfig hands Mobilewright for each field, and
// what it refuses. Paths resolve against the directory the tests run in, as they do against the one
// turtle runs in.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { defineConfig, type ProjectConfig, type TurtleConfig } from '../src/config.ts'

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
    { ...PROJECT, app: 'build/app-debug.apk', launchActivity: '.ui.LoginActivity' },
  ],
  timeouts: { action: 3_000, expect: 4_000, case: 120_000 },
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
            app: resolve('build/app-debug.apk'),
            launchActivity: '.ui.LoginActivity',
          },
        },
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
  assert.match(String(globalTeardown), /device-pool[/\\]teardown\.js$/)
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
  // No tunnel to connect to: Mobilewright's setup alone
  assert.match(String(config.globalSetup), /^[^,]*device-pool[/\\]setup\.js$/)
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

test('what this version cannot do is CONFIG_INVALID', () => {
  const projects = [PROJECT]
  const cases: [object, RegExp][] = [
    [{}, /no project/],
    [{ projects: [] }, /no project/],
    [{ projects: [{ ...PROJECT, platform: 'windows' }] }, /platform windows/],
    [{ judge: { mode: 'api' }, projects }, /judge/],
    [{ gate: 'strict', projects }, /gate/],
    [{ executor: 'builtin', projects }, /executor builtin/],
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

test("executor 'none' is the one there is", () => {
  assert.doesNotThrow(() => defineConfig({ executor: 'none', projects: [PROJECT] }))
})
