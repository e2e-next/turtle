// test.case, step and the fixtures, as far as they are turtle's own: what test.case hands
// Playwright, what step does with the md, and what the fixtures are made of. Playwright is a fake
// that records what it is handed; the run on a device is the pilot's.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { parseCase, readCase } from '../src/case/load.ts'
import type { TurtleMetadata } from '../src/config.ts'
import { TurtleError } from '../src/errors.ts'
import { CaseEvidence } from '../src/evidence.ts'
import { none } from '../src/executor.ts'
import type { Settings } from '../src/settings.ts'
import {
  agent,
  caseIdOf,
  createStep,
  declareCase,
  deviceFixture,
  facadeFirst,
  launchTarget,
  extendedTimeout,
  outsideSteps,
  pathInfo,
  stopStep,
} from '../src/test.ts'
import { fakeDevice, screenOf } from './support/fake-driver.ts'

const MD = `---
id: DEMO-001
title: 合成用例
tags: [demo, p0]
---
## 前置
- 账号已登录

## 步骤
1. 点底部导航的 "Home"
   期望：页面标题是 "Home"
2. 点 "Alpha" 这一行
3. 点左上角的返回按钮
`

/** A new directory with the files in it */
function dirWith(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'turtle-test-'))
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content)
  return dir
}

/** test.case on a Playwright that records what it is handed */
function declare(dir: string, id: string, fn: () => Promise<void> = async () => {}) {
  const declared: unknown[][] = []
  declareCase((...args) => declared.push(args), dir, id, fn)
  return declared
}

/** A failure with this code, for assert.throws and assert.rejects */
function failsWith(code: string, data?: unknown) {
  return (error: unknown) => {
    assert.ok(error instanceof TurtleError)
    assert.equal(error.code, code)
    if (data !== undefined) assert.deepEqual(error.data, data)
    return true
  }
}

test('test.case hands Playwright the id and the md title, the md tags, and the id to find the md by', () => {
  const [call] = declare(dirWith({ 'DEMO-001.md': MD }), 'DEMO-001')

  assert.deepEqual(call?.slice(0, 2), [
    'DEMO-001 合成用例',
    { tag: ['@demo', '@p0'], annotation: { type: 'turtle.case', description: 'DEMO-001' } },
  ])
})

test("the case's function goes to Playwright as it is, which reads the fixtures off its parameters", () => {
  const fn = async () => {}

  const [call] = declare(dirWith({ 'DEMO-001.md': MD }), 'DEMO-001', fn)

  assert.equal(call?.[2], fn)
})

test('an md without a title or tags gives the id alone, and no tags', () => {
  const bare = '---\nid: DEMO-002\n---\n## 步骤\n1. 点 "Home"\n'

  const [call] = declare(dirWith({ 'DEMO-002.md': bare }), 'DEMO-002')

  assert.deepEqual(call?.slice(0, 2), [
    'DEMO-002',
    { tag: [], annotation: { type: 'turtle.case', description: 'DEMO-002' } },
  ])
})

test("a case whose md has the tag flaky is declared in a group of its own, with retries.flaky's retries; any other, or one with no retries, as ever (stage 2)", () => {
  const calls: string[] = []
  const describe = Object.assign(
    (body: () => void) => {
      calls.push('describe')
      body()
    },
    { configure: ({ retries }: { retries: number }) => void calls.push(`retries ${retries}`) },
  )
  const record = (title: string) => void calls.push(`test ${title}`)
  const flaky = MD.replace('tags: [demo, p0]', 'tags: [demo, flaky]')
  const dir = dirWith({ 'DEMO-001.md': flaky, 'DEMO-002.md': MD.replace('DEMO-001', 'DEMO-002') })

  declareCase(record, dir, 'DEMO-001', async () => {}, { describe, retries: 2 })
  declareCase(record, dir, 'DEMO-002', async () => {}, { describe, retries: 2 })
  declareCase(record, dir, 'DEMO-001', async () => {}, { describe, retries: 0 })

  assert.deepEqual(calls, [
    'describe',
    'retries 2',
    'test DEMO-001 合成用例',
    'test DEMO-002 合成用例',
    'test DEMO-001 合成用例',
  ])
})

test('a case without its md is CASE_NOT_FOUND as Playwright collects, and nothing is declared', () => {
  const dir = dirWith({ 'DEMO-001.md': MD })
  const declared: unknown[][] = []
  const record = (...args: unknown[]) => void declared.push(args)

  assert.throws(
    () => declareCase(record, dir, 'DEMO-404', async () => {}),
    failsWith('CASE_NOT_FOUND', { case: 'DEMO-404', file: join(dir, 'DEMO-404.md') }),
  )
  assert.deepEqual(declared, [])
})

test('without the cases directory turtle.config.ts sets, test.case is CASE_NOT_FOUND', () => {
  assert.throws(() => readCase(undefined, 'DEMO-001'), failsWith('CASE_NOT_FOUND'))
})

test('the fixtures find the case by the annotation test.case added', () => {
  const annotations = [
    { type: 'device.id', description: 'emulator-5554' },
    { type: 'turtle.case', description: 'DEMO-001' },
  ]

  assert.equal(caseIdOf(annotations), 'DEMO-001')
  assert.throws(() => caseIdOf([{ type: 'device.id' }]), failsWith('CASE_NOT_FOUND'))
})

/** step() on the md above, with a fake hook and a fake test.step that records the titles it ran */
function stepsOf(toStep?: string) {
  const ran: string[] = []
  const annotations: { type: string; description?: string }[] = []
  const hook = {
    resets: 0,
    resetStep: () => void (hook.resets += 1),
    stopped: undefined as Error | undefined,
  }
  const step = createStep({
    id: 'DEMO-001',
    md: parseCase(MD),
    hook,
    toStep,
    annotations,
    run: async (title, body) => {
      ran.push(title)
      await body()
    },
  })
  return { step, ran, annotations, hook }
}

test('step(n) is a Playwright step titled with the md sentence, and starts a step for the interrupts', async () => {
  const { step, ran, hook } = stepsOf()
  const done: number[] = []

  await step(1, async () => void done.push(1))
  await step(2, async () => void done.push(2))

  assert.deepEqual(ran, ['1. 点底部导航的 "Home"', '2. 点 "Alpha" 这一行'])
  assert.deepEqual(done, [1, 2])
  assert.equal(hook.resets, 2)
})

test('a step the md does not have is STEP_MISMATCH, and nothing runs', async () => {
  const { step, ran, hook } = stepsOf()

  for (const n of [0, 4, -1, 1.5]) {
    await assert.rejects(
      step(n, async () => assert.fail(`step ${n} ran`)),
      failsWith('STEP_MISMATCH', { case: 'DEMO-001', step: n, steps: 3 }),
    )
  }
  assert.deepEqual(ran, [])
  assert.equal(hook.resets, 0)
})

test('a step the md does not have goes to the evidence as the failure of that step, with its code: it is thrown outside every step recorded', async () => {
  const failed: unknown[] = []
  const step = createStep({
    id: 'DEMO-001',
    md: parseCase(MD),
    hook: { resetStep: () => {} },
    toStep: undefined,
    annotations: [],
    run: (_title, body) => body(),
    recordStep: (_n, body) => body(),
    failed: (error, n) => void failed.push([n, error]),
  })

  let thrown: unknown
  await step(4, async () => {}).catch((error: unknown) => {
    thrown = error
  })

  assert.ok(thrown instanceof TurtleError && thrown.code === 'STEP_MISMATCH')
  assert.deepEqual(failed, [[4, thrown]])
})

test('a TurtleError a fixture throws as it is set up or torn down goes to the evidence with its code, and on to Playwright as it was thrown', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'turtle-test-')), 'DEMO-001', 'android-emu')
  const md = parseCase(MD)
  const evidence = new CaseEvidence({ dir, id: 'DEMO-001', project: 'android-emu', md })
  const gone = new TurtleError('TUNNEL_UNREACHABLE', 'no tunnel answers at http://127.0.0.1:9')
  const fails = async () => {
    throw gone
  }

  assert.equal(await outsideSteps(evidence, async () => 7), 7)
  await assert.rejects(outsideSteps(evidence, fails), (error) => error === gone)
  // Outside turtle run there is no evidence to keep it
  await assert.rejects(outsideSteps(undefined, fails), (error) => error === gone)

  evidence.end({ passed: false, error: { message: `TurtleError: ${gone.message}` } })
  const { failure } = JSON.parse(readFileSync(join(dir, 'case.json'), 'utf8'))
  assert.deepEqual([failure.step, failure.code], [null, 'TUNNEL_UNREACHABLE'])
})

test("once the hook is stopped, as the case's timeout stops it, step(n) fails with its error at once, and nothing runs", async () => {
  const { step, ran, hook } = stepsOf()
  const stopped = new Error("the case's timeout cut this step short")
  await step(1, async () => {})

  hook.stopped = stopped

  await assert.rejects(
    step(2, async () => assert.fail('step 2 ran')),
    (error) => error === stopped,
  )
  assert.deepEqual(ran, ['1. 点底部导航的 "Home"'])
  assert.equal(hook.resets, 1)
})

test("a step still under way as its case ended is stopped: by the case's timeout, which its evidence records as well, or as the run is, by a Ctrl-C say, whose proxy may be back before the worker is gone; one that ended by itself is not (net-no-app-change)", async () => {
  const done = async (status: 'passed' | 'failed' | 'timedOut' | 'interrupted') => {
    const did: string[] = []
    const hook = { stop: (error: Error) => did.push(error.message) }
    const evidence = { cut: async () => void did.push('cut') }
    await stopStep(status, hook, evidence)
    return did
  }

  assert.deepEqual(await done('timedOut'), ["the case's timeout cut this step short", 'cut'])
  assert.deepEqual(await done('interrupted'), ['the run was stopped as this step ran'])
  assert.deepEqual(await done('passed'), [])
  assert.deepEqual(await done('failed'), [])
})

test('past TURTLE_TO_STEP a step returns without running, and one annotation says where it stopped', async () => {
  const { step, ran, annotations } = stepsOf('1')

  await step(1, async () => {})
  await step(2, async () => assert.fail('step 2 ran'))
  await step(3, async () => assert.fail('step 3 ran'))

  assert.deepEqual(ran, ['1. 点底部导航的 "Home"'])
  assert.deepEqual(annotations, [
    { type: 'turtle.to-step', description: 'stopped after step 1 of 3' },
  ])
})

test('TURTLE_TO_STEP does not hide a step the md does not have, nor stop a case that ends sooner', async () => {
  await assert.rejects(
    stepsOf('1').step(4, async () => {}),
    failsWith('STEP_MISMATCH'),
  )

  const { step, ran, annotations } = stepsOf('9')
  for (const n of [1, 2, 3]) await step(n, async () => {})
  assert.equal(ran.length, 3)
  assert.deepEqual(annotations, [])
})

test('a step that runs first marks where its requests start, for the net fixture; one past --to-step does not', async () => {
  const order: string[] = []
  const step = createStep({
    id: 'DEMO-001',
    md: parseCase(MD),
    hook: { resetStep: () => {} },
    toStep: '2',
    annotations: [],
    run: async (title, body) => {
      order.push(title)
      await body()
    },
    begin: async () => void order.push('begin'),
  })

  await step(1, async () => void order.push('body 1'))
  await step(2, async () => void order.push('body 2'))
  await step(3, async () => void order.push('body 3'))

  assert.deepEqual(order, [
    'begin',
    '1. 点底部导航的 "Home"',
    'body 1',
    'begin',
    '2. 点 "Alpha" 这一行',
    'body 2',
  ])
})

test('a step that runs is recorded as a whole, the start of its requests in it; one past --to-step, or one the md does not have, is not', async () => {
  const order: string[] = []
  const step = createStep({
    id: 'DEMO-001',
    md: parseCase(MD),
    hook: { resetStep: () => void order.push('reset') },
    toStep: '2',
    annotations: [],
    run: async (title, body) => {
      order.push(title)
      await body()
    },
    begin: async () => void order.push('begin'),
    recordStep: async (n, body) => {
      order.push(`record ${n}`)
      await body()
      order.push(`recorded ${n}`)
    },
  })

  await step(1, async () => void order.push('body 1'))
  await step(3, async () => assert.fail('step 3 ran'))
  await assert.rejects(
    step(4, async () => {}),
    failsWith('STEP_MISMATCH'),
  )

  assert.deepEqual(order, [
    'reset',
    'record 1',
    'begin',
    '1. 点底部导航的 "Home"',
    'body 1',
    'recorded 1',
  ])
})

test('a step that fails fails as its body did, recorded or not', async () => {
  const failure = new TurtleError('ASSERTION_FAILED', 'got "Beta"')
  const recorded: unknown[] = []
  const step = createStep({
    id: 'DEMO-001',
    md: parseCase(MD),
    hook: { resetStep: () => {} },
    toStep: undefined,
    annotations: [],
    run: (_title, body) => body(),
    recordStep: (n, body) =>
      body().catch((error: unknown) => {
        recorded.push([n, error])
        throw error
      }),
  })

  await assert.rejects(
    step(2, async () => {
      throw failure
    }),
    (error) => error === failure,
  )
  assert.deepEqual(recorded, [[2, failure]])
})

test("agent.act() is a step's, through the replay cache and the command executor; agent.explore() goes to executor none, which fails it at once with NO_EXECUTOR", async (t) => {
  const explore = t.mock.method(none, 'explore')

  await assert.rejects(agent.act('like the first profile'), failsWith('USAGE'))
  assert.throws(() => agent.explore('the settings page'), failsWith('NO_EXECUTOR'))
  assert.deepEqual(
    explore.mock.calls.map((call) => call.arguments),
    [['the settings page']],
  )
})

test("the device fixture's value has the façade's members first, and the rest from Mobilewright's device", () => {
  class MobilewrightDevice {
    readonly id = 'emulator-5554'
    get screen() {
      return `the screen of ${this.id}`
    }
    startRecording() {
      return `recording on ${this.id}`
    }
    info() {
      return 'not the façade'
    }
  }
  const info = () => ({ id: 'emulator-5554', platform: 'android' })

  const device = facadeFirst({ info }, new MobilewrightDevice())
  const { startRecording } = device

  assert.equal(device.info, info)
  assert.equal(device.screen, 'the screen of emulator-5554')
  // Bound to Mobilewright's device, as its own fixtures call them
  assert.equal(startRecording(), 'recording on emulator-5554')
})

test("the device fixture takes the façade off the driver once the case is done: a run's driver goes on to the worker's next case, which gets a façade and a hook of its own", async () => {
  const { device, driver } = await fakeDevice(screenOf())
  let during: boolean | undefined

  await deviceFixture({ device }, async () => {
    during = Object.hasOwn(driver, 'getViewHierarchy')
  })

  assert.equal(during, true)
  assert.equal(Object.hasOwn(driver, 'getViewHierarchy'), false)
})

test("the App is the project's bundleId, launched with the project's launchActivity, and its snapshots are the config's", () => {
  const turtle: TurtleMetadata = {
    cases: '/e2e/cases',
    runs: '/e2e/runs',
    snapshots: '/e2e/.turtle/snapshots',
    net: false,
    projects: { 'android-emu': { launchActivity: '.Login' }, 'android-release': {} },
  }

  assert.deepEqual(launchTarget(turtle, 'android-emu', 'com.example.app'), {
    bundleId: 'com.example.app',
    launchActivity: '.Login',
    snapshots: '/e2e/.turtle/snapshots',
  })
  assert.deepEqual(launchTarget(turtle, 'android-release', 'com.example.app'), {
    bundleId: 'com.example.app',
    launchActivity: undefined,
    snapshots: '/e2e/.turtle/snapshots',
  })
  assert.throws(() => launchTarget(turtle, 'android-emu', undefined), failsWith('CONFIG_INVALID'))
})

test("a run's App has the build its project names in appPath, which a snapshot is put back with on a real iPhone (ios-real-device)", () => {
  const turtle: TurtleMetadata = {
    cases: '/e2e/cases',
    runs: '/e2e/runs',
    snapshots: '/e2e/.turtle/snapshots',
    net: false,
    projects: { 'ios-real': { appPath: '/e2e/build/Example.app' } },
  }

  assert.equal(
    launchTarget(turtle, 'ios-real', 'com.example.app').appPath,
    '/e2e/build/Example.app',
  )
})

test("on an iOS simulator the App launches in the project's language, by launch arguments, and in the time zone of the case's settings, by its TZ: the simulator stays as it is (ios-logs-locale-settings)", () => {
  const turtle: TurtleMetadata = {
    cases: '/e2e/cases',
    runs: '/e2e/runs',
    snapshots: '/e2e/.turtle/snapshots',
    net: false,
    projects: { 'ios-sim': { locale: 'fr-FR' }, 'ios-plain': {} },
  }

  assert.deepEqual(launchTarget(turtle, 'ios-sim', 'com.example.app', { timeZone: 'Asia/Tokyo' }), {
    bundleId: 'com.example.app',
    launchActivity: undefined,
    snapshots: '/e2e/.turtle/snapshots',
    launchArguments: ['-AppleLanguages', '(fr-FR)', '-AppleLocale', 'fr_FR'],
    launchEnvironment: { TZ: 'Asia/Tokyo' },
  })
  assert.deepEqual(launchTarget(turtle, 'ios-plain', 'com.example.app', { animations: 'off' }), {
    bundleId: 'com.example.app',
    launchActivity: undefined,
    snapshots: '/e2e/.turtle/snapshots',
  })
})

test("on an iOS simulator the App launches with what sends its requests through the simulator's own tunnel: -TurtleProxy, after its language, and the library and its TURTLE_PROXY in its environment, beside the TZ of the case's settings; with no language and no settings, the proxy's alone (ios-net-simulator, net-no-app-change)", () => {
  const turtle: TurtleMetadata = {
    cases: '/e2e/cases',
    runs: '/e2e/runs',
    snapshots: '/e2e/.turtle/snapshots',
    net: { adminUrl: 'http://127.0.0.1:8000' },
    projects: { 'ios-sim': { locale: 'fr-FR' }, 'ios-plain': {} },
  }
  const proxy = {
    arguments: ['-TurtleProxy', '127.0.0.1:53000'],
    environment: {
      DYLD_INSERT_LIBRARIES: '/config/turtle/ios/turtle-proxy.dylib',
      TURTLE_PROXY: '127.0.0.1:53000',
    },
  }
  const target = (project: string, settings: Settings | null) => {
    const { launchArguments, launchEnvironment } = launchTarget(
      turtle,
      project,
      'com.example.app',
      settings,
      proxy,
    )
    return { launchArguments, launchEnvironment }
  }

  assert.deepEqual(target('ios-sim', { timeZone: 'Asia/Tokyo' }), {
    launchArguments: ['-AppleLanguages', '(fr-FR)', '-AppleLocale', 'fr_FR', ...proxy.arguments],
    launchEnvironment: { TZ: 'Asia/Tokyo', ...proxy.environment },
  })
  assert.deepEqual(target('ios-plain', null), {
    launchArguments: proxy.arguments,
    launchEnvironment: proxy.environment,
  })
})

test("pathInfo: path.md's head from what turtle run left for the run, the sync state of each case and TURTLE_RUN_INFO, with the md and the ts from the directory of turtle.config.ts", (t) => {
  const root = mkdtempSync(join(tmpdir(), 'turtle-path-'))
  const runDir = join(root, 'runs', 'r1')
  mkdirSync(runDir, { recursive: true })
  // Each project's: the one that runs a ts of its own has the state of that ts
  writeFileSync(
    join(runDir, 'sync.json'),
    JSON.stringify({ 'DEMO-001': { 'android-emu': 'stale', ios: 'synced' } }),
  )
  const info = {
    turtle: { version: '0.1.0', sha: 'abc', dirty: false },
    apps: { 'android-emu': { versionName: '2.12.0', versionCode: 1140 } },
  }
  const env = { cases: process.env.TURTLE_CASES_DIR, info: process.env.TURTLE_RUN_INFO }
  t.after(() => {
    for (const [key, value] of [
      ['TURTLE_CASES_DIR', env.cases],
      ['TURTLE_RUN_INFO', env.info],
    ] as const) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  process.env.TURTLE_CASES_DIR = join(root, 'cases')
  process.env.TURTLE_RUN_INFO = JSON.stringify(info)

  const ts = join(root, 'tests', 'DEMO-001.test.ts')
  assert.deepEqual(pathInfo(runDir, root, { id: 'DEMO-001', project: 'android-emu', ts }), {
    md: join('cases', 'DEMO-001.md'),
    ts: join('tests', 'DEMO-001.test.ts'),
    sync: 'stale',
    app: info.apps['android-emu'],
    turtle: info.turtle,
  })
  const own = join(root, 'tests', 'DEMO-001.ios.test.ts')
  assert.equal(pathInfo(runDir, root, { id: 'DEMO-001', project: 'ios', ts: own }).sync, 'synced')
  delete process.env.TURTLE_RUN_INFO
  assert.deepEqual(pathInfo(runDir, root, { id: 'DEMO-002', project: 'ios', ts: undefined }), {
    md: join('cases', 'DEMO-002.md'),
    ts: null,
    sync: null,
    app: null,
    turtle: null,
  })
})

test("a case's timeout given more for an AI call: added to, and 0, no timeout at all, left as it is", () => {
  assert.equal(extendedTimeout(300_000, 135_000), 435_000)
  assert.equal(extendedTimeout(0, 135_000), 0)
})
