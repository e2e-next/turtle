// turtle run as Playwright's command line and environment, with Playwright's runner faked so that
// nothing starts.
import assert from 'node:assert/strict'
import { basename, resolve } from 'node:path'
import { test } from 'node:test'
import { EXIT_CODES, TurtleError } from '../src/errors.ts'
import { type Launch, type RunOptions, run } from '../src/run.ts'

interface Launched {
  args: readonly string[]
  env: Readonly<Record<string, string>>
  stdoutToStderr: boolean
}

/** run() on a fake runner that exits with exitCode: what it returned, and what was launched */
function runFaked(options: RunOptions, { json = false, exitCode = 0 } = {}) {
  const launched: Launched[] = []
  const launch: Launch = (args, env, stdoutToStderr) => {
    launched.push({ args, env, stdoutToStderr })
    return exitCode
  }
  return { result: run(options, { launch, json }), launched }
}

/** The one launch of a run that got that far */
function launchOf(options: RunOptions): Launched {
  const { launched } = runFaked(options)
  assert.equal(launched.length, 1)
  return launched[0]!
}

const CONFIG = ['test', '-c', resolve('turtle.config.ts')]

/** Whether Playwright's --grep picks a test: it reads the pattern with the flags gi, and matches
 *  the project, the file, the title and the tags, space separated */
function greps(pattern: string | undefined, title: string): boolean {
  return new RegExp(pattern!, 'gi').test(title)
}

test('--case picks the test with that id, as a whole word', () => {
  const { args } = launchOf({ case: 'APP-NAV-001' })

  assert.deepEqual(args.slice(0, 4), [...CONFIG, '--grep'])
  assert.equal(args.length, 5)
  assert.ok(greps(args[4], ' android-emu APP-NAV-001.test.ts APP-NAV-001 Screen A to Tab Two @p0'))
  assert.ok(!greps(args[4], ' android-emu APP-NAV-0012.test.ts APP-NAV-0012 Screen A @p0'))
  assert.ok(!greps(args[4], ' android-emu nav.test.ts X-APP-NAV-001 Screen A @p0'))
  // The binding is test.case(id), not the file name
  assert.ok(!greps(args[4], ' android-emu APP-NAV-001.test.ts APP-NAV-002 Tab Two @p0'))
})

test('an id is taken as written, not as a pattern', () => {
  const { args } = launchOf({ case: 'A.1' })

  assert.ok(greps(args[4], ' android-emu a.test.ts A.1 Title'))
  assert.ok(!greps(args[4], ' android-emu a.test.ts AX1 Title'))
})

test('--tags picks the tests with any of the tags', () => {
  const { args } = launchOf({ tags: 'p0,nav' })

  assert.deepEqual(args.slice(0, 4), [...CONFIG, '--grep'])
  assert.equal(args.length, 5)
  assert.ok(greps(args[4], ' android-emu a.test.ts A-1 Title @p0'))
  assert.ok(greps(args[4], ' android-emu a.test.ts A-1 Title @smoke @nav'))
  assert.ok(!greps(args[4], ' android-emu a.test.ts A-1 Title @p1'))
  assert.ok(!greps(args[4], ' android-emu a.test.ts A-1 Title'))
})

test('a tag is the whole tag, not the start of a longer one', () => {
  for (const [tag, longer] of [
    ['beta', '@beta-two'],
    ['p1', '@p10'],
    ['smoke', '@smoke-extended'],
  ] as const) {
    const pattern = launchOf({ tags: tag }).args[4]

    assert.ok(!greps(pattern, ` android-emu a.test.ts A-1 Title ${longer}`), tag)
    assert.ok(greps(pattern, ` android-emu a.test.ts A-1 Title ${longer} @${tag}`), tag)
  }
})

test('an empty tag is left out: p0, picks @p0 alone', () => {
  const pattern = launchOf({ tags: 'p0,' }).args[4]

  assert.ok(greps(pattern, ' android-emu a.test.ts A-1 Title @p0'))
  assert.ok(!greps(pattern, ' android-emu a.test.ts A-1 Title @p1'))
})

test('--tags with no tag in it is a usage error, and nothing starts', () => {
  for (const tags of ['', ',', ' , ']) {
    const launched: unknown[] = []
    assert.throws(
      () => run({ tags }, { launch: (...args) => launched.push(args), json: false }),
      { name: 'TurtleError', code: 'USAGE', message: /--tags/ },
      JSON.stringify(tags),
    )
    assert.deepEqual(launched, [])
  }
})

test('--all picks every test', () => {
  assert.deepEqual(launchOf({ all: true }).args, CONFIG)
})

test('--project goes to Playwright as it is, and --stop-at-failure stops at the first failure', () => {
  assert.deepEqual(launchOf({ all: true, project: 'android-emu', 'stop-at-failure': true }).args, [
    ...CONFIG,
    '--project',
    'android-emu',
    '-x',
    '--retries=0',
  ])
})

test('the environment: no telemetry, a directory under runs for this run, and the last step', () => {
  const { env } = launchOf({ all: true })

  assert.deepEqual(Object.keys(env), ['MOBILEWRIGHT_DISABLE_TELEMETRY', 'TURTLE_RUN_DIR'])
  assert.equal(env.MOBILEWRIGHT_DISABLE_TELEMETRY, '1')
  const stamp = basename(env.TURTLE_RUN_DIR!)
  assert.equal(env.TURTLE_RUN_DIR, resolve('runs', stamp))
  assert.match(stamp, /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d$/)

  assert.equal(launchOf({ case: 'APP-NAV-001', 'to-step': '2' }).env.TURTLE_TO_STEP, '2')
})

test('a run names no directory, which nothing writes yet, though the cases are told where it goes', () => {
  const { result, launched } = runFaked({ all: true })

  assert.equal(result, undefined)
  assert.ok(launched[0]!.env.TURTLE_RUN_DIR)
  assert.throws(
    () => runFaked({ all: true }, { exitCode: 1 }),
    (error) => error instanceof TurtleError && error.data === undefined,
  )
})

test('a run that does not pass fails with exit code 1, whatever Playwright exited with', () => {
  for (const exitCode of [1, 2, 130]) {
    assert.throws(
      () => runFaked({ all: true }, { exitCode }),
      (error) =>
        error instanceof TurtleError &&
        EXIT_CODES[error.code] === 1 &&
        error.message.includes(String(exitCode)),
    )
  }
})

test("with --json, Playwright's stdout goes to stderr, which leaves stdout to the envelope", () => {
  assert.equal(runFaked({ all: true }, { json: true }).launched[0]!.stdoutToStderr, true)
  assert.equal(runFaked({ all: true }).launched[0]!.stdoutToStderr, false)
})

test('one selector it is: none, or two, is a usage error, and nothing starts', () => {
  const cases: RunOptions[] = [
    {},
    { project: 'android-emu', 'to-step': '2', session: 'S' },
    { case: 'APP-NAV-001', all: true },
    { case: 'APP-NAV-001', tags: 'p0' },
  ]
  for (const options of cases) {
    const launched: unknown[] = []
    assert.throws(
      () => run(options, { launch: (...args) => launched.push(args), json: false }),
      { name: 'TurtleError', code: 'USAGE', message: /--case <id>, --tags a,b or --all/ },
      JSON.stringify(options),
    )
    assert.deepEqual(launched, [])
  }
})

test('--to-step takes a step number', () => {
  for (const step of ['0', 'two', '-1', '1.5']) {
    assert.throws(() => runFaked({ all: true, 'to-step': step }), {
      name: 'TurtleError',
      code: 'USAGE',
      message: /--to-step/,
    })
  }
})
