// turtle run as Playwright's command line and environment, with Playwright's runner faked so that
// nothing starts.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative } from 'node:path'
import { test } from 'node:test'
import { parseCase } from '../src/case/load.ts'
import { type CaseSync, sync } from '../src/case/sync.ts'
import type { Driver } from '../src/engine/mobilewright.ts'
import { type ErrorCode, EXIT_CODES, TurtleError } from '../src/errors.ts'
import type { CaseEntry, RunRecord } from '../src/report/reporter.ts'
import {
  type Launch,
  type RunInfo,
  type RunOptions,
  run,
  type Selection,
  turtleGit,
} from '../src/run.ts'
import { FakeDriver } from './support/fake-driver.ts'
import { iphone, PHONE, phoneExec } from './support/fake-iphone.ts'
import { APP, fakeExec, simulator, UDID } from './support/fake-simulator.ts'
import { tempDir } from './support/temp.ts'

/** A second simulator */
const SIM_2 = '1A2B3C4D-0000-4000-8000-000000000003'

interface Launched {
  args: readonly string[]
  env: Readonly<Record<string, string>>
  stdoutToStderr: boolean
}

/** A directory to run turtle in, so that a run's directory goes nowhere else: turtle.config.ts as
 *  defineConfig returns it, as far as turtle run reads it before Playwright starts, its runs in
 *  `runs`, turtle's other fields `more`, and the files given */
function project(
  files: Record<string, string> = {},
  runs = 'runs',
  more: Record<string, unknown> = {},
  projects: { name: string; use: Record<string, unknown> }[] = [],
): string {
  const cwd = mkdtempSync(join(tmpdir(), 'turtle-run-'))
  const turtle = { cases: join(cwd, 'cases'), runs: join(cwd, runs), net: false, ...more }
  writeFileSync(join(cwd, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(
    join(cwd, 'turtle.config.ts'),
    `export default ${JSON.stringify({ testDir: join(cwd, 'tests'), metadata: { turtle }, projects })}\n`,
  )
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(cwd, name)), { recursive: true })
    writeFileSync(join(cwd, name), content)
  }
  return cwd
}

/** run() in `cwd` on a fake runner that exits with exitCode, having written `report` as run.json
 *  when there is one, as turtle's reporter does: what it returned, and what was launched */
async function runFaked(
  options: RunOptions,
  {
    json = false,
    exitCode = 0,
    cwd = project(),
    report,
  }: {
    json?: boolean
    exitCode?: number
    cwd?: string
    report?: (runDir: string) => RunRecord
  } = {},
) {
  const launched: Launched[] = []
  const launch: Launch = (args, env, stdoutToStderr) => {
    launched.push({ args, env, stdoutToStderr })
    const runDir = env.TURTLE_RUN_DIR!
    if (report !== undefined)
      writeFileSync(join(runDir, 'run.json'), JSON.stringify(report(runDir)))
    return exitCode
  }
  return { result: await run(options, { launch, json, cwd }), launched, cwd }
}

/** A ts that declares the case, as --case needs one */
const declaring = (id: string) => ({
  [`tests/${id}.test.ts`]: `import { test } from 'turtle-use'\ntest.case('${id}', async () => {})\n`,
})

/** The one launch of a run that got that far, and Playwright's test command on the
 *  turtle.config.ts of the directory it ran in */
async function launchOf(options: RunOptions): Promise<Launched & { config: string[] }> {
  const cwd = project(options.case === undefined ? {} : declaring(options.case))
  const { launched } = await runFaked(options, { cwd })
  assert.equal(launched.length, 1)
  return { ...launched[0]!, config: ['test', '-c', join(cwd, 'turtle.config.ts')] }
}

/** Whether Playwright's --grep picks a test: it reads the pattern with the flags gi, and matches
 *  the project, the file, the title and the tags, space separated */
function greps(pattern: string | undefined, title: string): boolean {
  return new RegExp(pattern!, 'gi').test(title)
}

test('--case picks the test with that id, as a whole word', async () => {
  const { args, config } = await launchOf({ case: 'APP-NAV-001' })

  assert.deepEqual(args.slice(0, 4), [...config, '--grep'])
  assert.equal(args.length, 5)
  assert.ok(greps(args[4], ' android-emu APP-NAV-001.test.ts APP-NAV-001 Screen A to Tab Two @p0'))
  assert.ok(!greps(args[4], ' android-emu APP-NAV-0012.test.ts APP-NAV-0012 Screen A @p0'))
  assert.ok(!greps(args[4], ' android-emu nav.test.ts X-APP-NAV-001 Screen A @p0'))
  // The binding is test.case(id), not the file name
  assert.ok(!greps(args[4], ' android-emu APP-NAV-001.test.ts APP-NAV-002 Tab Two @p0'))
})

test('an id is taken as written, not as a pattern', async () => {
  const { args } = await launchOf({ case: 'A.1' })

  assert.ok(greps(args[4], ' android-emu a.test.ts A.1 Title'))
  assert.ok(!greps(args[4], ' android-emu a.test.ts AX1 Title'))
})

test('--tags picks the tests with any of the tags', async () => {
  const { args, config } = await launchOf({ tags: 'p0,nav' })

  assert.deepEqual(args.slice(0, 4), [...config, '--grep'])
  assert.equal(args.length, 5)
  assert.ok(greps(args[4], ' android-emu a.test.ts A-1 Title @p0'))
  assert.ok(greps(args[4], ' android-emu a.test.ts A-1 Title @smoke @nav'))
  assert.ok(!greps(args[4], ' android-emu a.test.ts A-1 Title @p1'))
  assert.ok(!greps(args[4], ' android-emu a.test.ts A-1 Title'))
})

test('a tag is the whole tag, not the start of a longer one', async () => {
  for (const [tag, longer] of [
    ['beta', '@beta-two'],
    ['p1', '@p10'],
    ['smoke', '@smoke-extended'],
  ] as const) {
    const pattern = (await launchOf({ tags: tag })).args[4]

    assert.ok(!greps(pattern, ` android-emu a.test.ts A-1 Title ${longer}`), tag)
    assert.ok(greps(pattern, ` android-emu a.test.ts A-1 Title ${longer} @${tag}`), tag)
  }
})

test('an empty tag is left out: p0, picks @p0 alone', async () => {
  const pattern = (await launchOf({ tags: 'p0,' })).args[4]

  assert.ok(greps(pattern, ' android-emu a.test.ts A-1 Title @p0'))
  assert.ok(!greps(pattern, ' android-emu a.test.ts A-1 Title @p1'))
})

test('--tags with no tag in it is a usage error, and nothing starts', async () => {
  for (const tags of ['', ',', ' , ']) {
    const launched: unknown[] = []
    await assert.rejects(
      () =>
        run({ tags }, { launch: (...args) => launched.push(args), json: false, cwd: project() }),
      { name: 'TurtleError', code: 'USAGE', message: /--tags/ },
      JSON.stringify(tags),
    )
    assert.deepEqual(launched, [])
  }
})

test('--all picks every test', async () => {
  const { args, config } = await launchOf({ all: true })

  assert.deepEqual(args, config)
})

/** The affected map of a turtle.config.ts: globs of the App's paths to tags */
const AFFECTED = {
  'feature/cart/**': ['cart'],
  'feature/gamma/**': ['gamma', 'p1'],
  'app/src/main/res/**': ['p0'],
}

/** The one launch of a run with --affected, in a project with the affected map given, and with
 *  `paths` in its file paths.txt */
async function affectedLaunch(paths: string, affected: object | undefined = AFFECTED) {
  const cwd = project({ 'paths.txt': paths }, 'runs', affected === undefined ? {} : { affected })
  const { launched } = await runFaked({ affected: 'paths.txt' }, { cwd })
  assert.equal(launched.length, 1)
  const { args, env } = launched[0]!
  return { args, cwd, selection: JSON.parse(env.TURTLE_SELECTION!) as Selection }
}

test('--affected picks the P0 tests and those with the tags its paths come to by the affected map, each tag a whole word; the reporter gets the tags', async () => {
  const { args, cwd, selection } = await affectedLaunch(
    'feature/cart/CartView.kt\n\n  feature/gamma/list/GammaList.kt  \r\nfeature/cart/Cart.kt\n',
  )

  assert.deepEqual(args.slice(0, 4), ['test', '-c', join(cwd, 'turtle.config.ts'), '--grep'])
  assert.equal(args.length, 5)
  for (const tag of ['p0', 'cart', 'gamma', 'p1']) {
    assert.ok(greps(args[4], ` android-emu a.test.ts A-1 Title @${tag}`), tag)
  }
  assert.ok(!greps(args[4], ' android-emu a.test.ts A-1 Title @nav'))
  assert.ok(!greps(args[4], ' android-emu a.test.ts A-1 Title @p10'))
  assert.ok(!greps(args[4], ' android-emu a.test.ts A-1 Title'))
  assert.deepEqual(selection, {
    affected: { tags: ['p0', 'cart', 'gamma', 'p1'], unmatched: [] },
  })
})

test('--affected lists the paths that no glob matches; where none matches, or there is no map, it picks the P0 tests alone', async () => {
  const some = await affectedLaunch('feature/cart/Cart.kt\nbuild.gradle\nREADME.md\n')
  assert.deepEqual(some.selection.affected, {
    tags: ['p0', 'cart'],
    unmatched: ['build.gradle', 'README.md'],
  })

  for (const affected of [AFFECTED, undefined]) {
    const { args, selection } = await affectedLaunch('build.gradle\nfeature/cartx/A.kt\n', affected)
    assert.ok(greps(args[4], ' android-emu a.test.ts A-1 Title @p0'))
    assert.ok(!greps(args[4], ' android-emu a.test.ts A-1 Title @cart'))
    assert.deepEqual(selection.affected, {
      tags: ['p0'],
      unmatched: ['build.gradle', 'feature/cartx/A.kt'],
    })
  }
})

test('--affected - reads the paths from stdin', async () => {
  const cwd = project({}, 'runs', { affected: AFFECTED })
  const launched: Record<string, string>[] = []
  const launch: Launch = (_args, env) => {
    launched.push({ ...env })
    return 0
  }

  await run(
    { affected: '-' },
    { launch, json: false, cwd, stdin: () => 'feature/gamma/Gamma.kt\n' },
  )

  const selection = JSON.parse(launched[0]!.TURTLE_SELECTION!) as Selection
  assert.deepEqual(selection.affected.tags, ['p0', 'gamma', 'p1'])
})

test('--affected of a file that cannot be read is a usage error, and nothing starts', async () => {
  const launched: unknown[] = []
  await assert.rejects(
    () =>
      run(
        { affected: 'no-such-paths.txt' },
        { launch: (...args) => launched.push(args), json: false, cwd: project() },
      ),
    { name: 'TurtleError', code: 'USAGE', message: /--affected cannot read no-such-paths\.txt/ },
  )
  assert.deepEqual(launched, [])
})

test('the other selectors hand the reporter no selection', async () => {
  for (const options of [{ all: true }, { tags: 'p0' }]) {
    assert.equal((await launchOf(options)).env.TURTLE_SELECTION, undefined)
  }
})

test('--project goes to Playwright as it is, and --stop-at-failure stops at the first failure', async () => {
  const { args, config } = await launchOf({
    all: true,
    project: 'android-emu',
    'stop-at-failure': true,
  })

  assert.deepEqual(args, [...config, '--project', 'android-emu', '-x', '--retries=0'])
})

test("--stop-at-failure runs no flaky case again: Playwright's --retries is the project's, so test.case is told on its own (stage 2)", async () => {
  assert.equal(
    (await launchOf({ all: true, 'stop-at-failure': true })).env.TURTLE_STOP_AT_FAILURE,
    '1',
  )
  assert.equal((await launchOf({ all: true })).env.TURTLE_STOP_AT_FAILURE, undefined)
})

test('the environment: no telemetry, a directory under runs for this run, the evidence to keep, what ran it, the devices it found, the port of its mobilecli server, and the last step', async () => {
  const { env } = await launchOf({ all: true })

  assert.deepEqual(Object.keys(env), [
    'MOBILEWRIGHT_DISABLE_TELEMETRY',
    'TURTLE_RUN_DIR',
    'TURTLE_EVIDENCE',
    'TURTLE_RUN_INFO',
    'TURTLE_DEVICES',
    'TURTLE_ANDROID_DEVICES',
    'TURTLE_MOBILECLI_PORT',
  ])
  // No Android project here: none
  assert.equal(env.TURTLE_DEVICES, '[]')
  assert.equal(env.TURTLE_ANDROID_DEVICES, '[]')
  assert.equal(env.MOBILEWRIGHT_DISABLE_TELEMETRY, '1')
  assert.match(basename(env.TURTLE_RUN_DIR!), /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d$/)

  assert.equal((await launchOf({ case: 'APP-NAV-001', 'to-step': '2' })).env.TURTLE_TO_STEP, '2')
})

test("each run has a mobilecli server of its own, on a port of localhost nothing listens on, not mobilecli's 12000: another run, or a session, stops none of it, nor it theirs", async (t) => {
  const port = (launched: { env: Record<string, string | undefined> }) =>
    Number(launched.env.TURTLE_MOBILECLI_PORT)
  const first = port(await launchOf({ all: true }))
  assert.ok(Number.isInteger(first) && first > 0 && first !== 12_000, String(first))

  // The first run's server, still running, where mobilecli listens for localhost
  const running = createServer().listen(first, '127.0.0.1')
  await once(running, 'listening')
  t.after(() => running.close())
  const second = port(await launchOf({ all: true }))

  assert.notEqual(second, first)
})

test("turtle's commit is read from its own checkout alone: a turtle installed as a package inside another repo says it is in none", () => {
  const repo = mkdtempSync(join(tmpdir(), 'turtle-outer-'))
  spawnSync('git', ['init', '-q', repo])
  // With a commit of its own, which git would answer with for a package inside it
  const who = ['-c', 'user.name=t', '-c', 'user.email=t@example.com']
  spawnSync('git', ['-C', repo, ...who, 'commit', '-q', '--allow-empty', '-m', 'outer'])
  const inside = join(repo, 'node_modules', 'turtle-use')
  mkdirSync(join(inside, 'dist'), { recursive: true })
  assert.deepEqual(turtleGit(join(inside, 'dist')), { sha: null, dirty: null })
  assert.notEqual(turtleGit(join(import.meta.dirname, '..', 'src')).sha, null)
  // On a file system that ignores case, the checkout reached by another case is the same one
  const other = join(import.meta.dirname, '..', 'src').replace(/turtle/g, 'TURTLE')
  if (existsSync(other)) assert.notEqual(turtleGit(other).sha, null)
})

test('--evidence: all by default, every step of every case; failures, the failed steps alone; anything else is USAGE', async () => {
  assert.equal((await launchOf({ all: true })).env.TURTLE_EVIDENCE, 'all')
  assert.equal(
    (await launchOf({ all: true, evidence: 'failures' })).env.TURTLE_EVIDENCE,
    'failures',
  )
  await assert.rejects(
    run({ all: true, evidence: 'some' }, { launch: () => 0, json: false, cwd: project() }),
    (error: unknown) =>
      error instanceof TurtleError && error.code === 'USAGE' && /--evidence/.test(error.message),
  )
})

test("what ran the run goes to the workers and the reporter: turtle's version, its commit and whether it has changes not committed, from the git it is in; and the App of each project and the name of each device, none here", async () => {
  const info = JSON.parse((await launchOf({ all: true })).env.TURTLE_RUN_INFO!) as RunInfo
  const repo = join(import.meta.dirname, '..')
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim()

  assert.deepEqual(info, {
    turtle: {
      version: JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')).version,
      sha: git('rev-parse', 'HEAD'),
      dirty: git('status', '--porcelain') !== '',
    },
    apps: {},
    devices: {},
  })
})

test('a run makes a directory of its own under runs/ before Playwright starts, and names it whether it passes or not', async () => {
  const cwd = project()
  const made: boolean[] = []
  const exiting =
    (exitCode: number): Launch =>
    (_args, env) => {
      made.push(statSync(env.TURTLE_RUN_DIR!).isDirectory())
      return exitCode
    }

  const { runDir } = await run({ all: true }, { launch: exiting(0), json: false, cwd })
  await assert.rejects(
    () => run({ all: true }, { launch: exiting(1), json: false, cwd }),
    (error) => {
      assert.ok(error instanceof TurtleError)
      const failed = (error.data as { runDir: string }).runDir
      assert.deepEqual([dirname(failed), failed !== runDir], [join(cwd, 'runs'), true])
      return true
    },
  )

  assert.equal(dirname(runDir), join(cwd, 'runs'))
  assert.deepEqual(made, [true, true])
})

test("a run's directory is under the runs turtle.config.ts names", async () => {
  const cwd = project({}, join('out', 'runs'))

  const { runDir } = (await runFaked({ all: true }, { cwd })).result

  assert.equal(dirname(runDir), join(cwd, 'out', 'runs'))
})

test('--case of an md no ts declares yet is CASE_NOT_FOUND, exit code 2, before anything starts: Playwright would find no test, and fail with 1', async () => {
  const md = (id: string, more = '') => `---\nid: ${id}\n${more}---\n## 步骤\n1. 冷启动 App\n`
  const cwd = project({
    'cases/DEMO-001.md': md('DEMO-001'),
    'cases/DEMO-002.md': md('DEMO-002', 'status: draft\n'),
  })

  for (const id of ['DEMO-001', 'DEMO-002', 'DEMO-404']) {
    const launched: unknown[] = []
    const error = await thrown(
      run({ case: id }, { launch: (...args) => launched.push(args), json: false, cwd }),
    )

    assert.deepEqual([error.code, EXIT_CODES[error.code]], ['CASE_NOT_FOUND', 2], id)
    assert.match(error.message, new RegExp(id))
    assert.deepEqual(launched, [])
  }
  assert.deepEqual(readdirSync(cwd).sort(), ['cases', 'package.json', 'turtle.config.ts'])
})

test("--case of a case whose ts does not parse is SYNC_DRIFT, exit code 5, before anything starts: the ts, the line and the parser's message, as sync --check gives them; not that the case has no ts", async () => {
  const file = 'tests/DEMO-001.test.ts'
  const cwd = project({
    'cases/DEMO-001.md': '---\nid: DEMO-001\n---\n## 步骤\n1. 冷启动 App\n',
    // A { too many
    [file]: [
      "import { test } from 'turtle-use'",
      "test.case('DEMO-001', async ({ app, step }) => {",
      '  await step(1, async () => {',
      '  {',
      '    await app.launch()',
      '  })',
      '})',
      '',
    ].join('\n'),
  })
  const launched: unknown[] = []
  const launch: Launch = (...args) => launched.push(args)

  const error = await thrown(run({ case: 'DEMO-001' }, { launch, json: false, cwd }))

  const checked = await thrown(sync([], { check: true }, { cwd }))
  const [parse] = (checked.data as { cases: CaseSync[] }).cases
    .flatMap(({ problems }) => problems)
    .filter(({ rule }) => rule === 'ts-parse')
  assert.deepEqual([parse?.file, parse?.code], [file, 'SYNC_DRIFT'])
  assert.match(parse!.message, /^the ts does not parse: Unexpected token/)
  assert.deepEqual([error.code, EXIT_CODES[error.code]], ['SYNC_DRIFT', 5])
  assert.equal(error.message, `${file}:${parse!.line}: ${parse!.message}`)
  assert.deepEqual(error.data, { case: 'DEMO-001', file, line: parse!.line })
  assert.deepEqual(launched, [])
  assert.deepEqual(readdirSync(cwd).sort(), ['cases', 'package.json', 'tests', 'turtle.config.ts'])

  // A ts that does not parse is one case's: of another, whose id it does not name, there is no ts
  const other = await thrown(run({ case: 'DEMO-002' }, { launch, json: false, cwd }))
  assert.equal(other.code, 'CASE_NOT_FOUND')
})

test('a run that starts in the same second as one before gets a directory of its own', async () => {
  const cwd = project()
  // This second's runs and the next one's, whichever second this run starts in
  const now = Date.now()
  const stamps = [now, now + 1000].map((ms) =>
    new Date(ms).toISOString().slice(0, 19).replaceAll(':', '-'),
  )
  for (const stamp of stamps) {
    for (const name of [stamp, `${stamp}-2`])
      mkdirSync(join(cwd, 'runs', name), { recursive: true })
  }

  const { runDir } = (await runFaked({ all: true }, { cwd })).result

  assert.ok(
    stamps.some((stamp) => basename(runDir) === `${stamp}-3`),
    runDir,
  )
  assert.equal(readdirSync(join(cwd, 'runs')).length, 5)
})

test('without run.json, as when Playwright cannot load the config, a run that does not pass fails with exit code 1, whatever Playwright exited with', async () => {
  for (const exitCode of [1, 2, 130]) {
    await assert.rejects(
      () => runFaked({ all: true }, { exitCode }),
      (error) =>
        error instanceof TurtleError &&
        EXIT_CODES[error.code] === 1 &&
        error.message.includes(String(exitCode)),
    )
  }
})

test("with --json, Playwright's stdout goes to stderr, which leaves stdout to the envelope", async () => {
  assert.equal((await runFaked({ all: true }, { json: true })).launched[0]!.stdoutToStderr, true)
  assert.equal((await runFaked({ all: true })).launched[0]!.stdoutToStderr, false)
})

test('one selector it is: none, or two, is a usage error, and nothing starts', async () => {
  const cases: RunOptions[] = [
    {},
    { project: 'android-emu', 'to-step': '2', session: 'S' },
    { case: 'APP-NAV-001', all: true },
    { case: 'APP-NAV-001', tags: 'p0' },
    { affected: 'paths.txt', all: true },
    { affected: '-', tags: 'p0' },
  ]
  for (const options of cases) {
    const launched: unknown[] = []
    await assert.rejects(
      () => run(options, { launch: (...args) => launched.push(args), json: false, cwd: project() }),
      {
        name: 'TurtleError',
        code: 'USAGE',
        message: /--case <id>, --tags a,b, --affected <file> or --all/,
      },
      JSON.stringify(options),
    )
    assert.deepEqual(launched, [])
  }
})

test('--workers takes a number of devices, which goes to Playwright as it is; anything else is USAGE, and nothing starts', async () => {
  const { args, config } = await launchOf({ all: true, workers: '2' })
  assert.deepEqual(args, [...config, '--workers', '2'])

  for (const workers of ['0', 'two', '-1', '1.5', '']) {
    const launched: unknown[] = []
    await assert.rejects(
      () =>
        run(
          { all: true, workers },
          { launch: (...args) => launched.push(args), json: false, cwd: project() },
        ),
      { name: 'TurtleError', code: 'USAGE', message: /--workers takes a number of devices/ },
      workers,
    )
    assert.deepEqual(launched, [])
  }
})

test('--to-step takes a step number', async () => {
  for (const step of ['0', 'two', '-1', '1.5']) {
    await assert.rejects(() => runFaked({ all: true, 'to-step': step }), {
      name: 'TurtleError',
      code: 'USAGE',
      message: /--to-step/,
    })
  }
})

/** A case in run.json, passed */
const entry = (id: string, more: Partial<CaseEntry> = {}): CaseEntry => ({
  id,
  title: `合成用例 ${id}`,
  project: 'android-emu',
  device: 'Pixel_8_API_35',
  file: `tests/${id}.test.ts`,
  result: 'passed',
  status: 'passed',
  durationMs: 20_000,
  steps: [],
  interrupts: 0,
  sync: 'synced',
  tsBehindMd: false,
  retries: 0,
  quarantined: null,
  failure: null,
  dir: `${id}/android-emu`,
  ...more,
})

/** A case in run.json that failed at `step` with `code` */
const failedAt = (
  id: string,
  step: number | null,
  code: ErrorCode | null,
  more: Partial<CaseEntry> = {},
) =>
  entry(id, {
    result: 'failed',
    status: 'failed',
    failure: {
      step,
      action: null,
      expect: null,
      code,
      message: `${id} went wrong`,
      triage: { category: 'undecided', reason: '规则判断不了', patch: null },
    },
    ...more,
  })

/** A case in run.json whose failure triage put down to `category`, with the code it gave */
const triagedAs = (
  id: string,
  code: ErrorCode | null,
  category: 'app' | 'environment',
  triageCode: ErrorCode,
) => {
  const failed = failedAt(id, 1, code)
  return {
    ...failed,
    failure: {
      ...failed.failure!,
      triage: { category, reason: '…', patch: null, code: triageCode },
    },
  }
}

/** run.json as turtle's reporter writes it, of these cases, with the exit code the reporter gives
 *  them */
const report =
  (
    cases: CaseEntry[],
    {
      errors = [],
      exitCode,
      selection = null,
    }: Partial<Pick<RunRecord, 'errors' | 'exitCode' | 'selection'>> = {},
  ) =>
  (runDir: string): RunRecord => {
    const totals = { cases: cases.length, passed: 0, 'passed-by-ai': 0, failed: 0, skipped: 0 }
    for (const { result } of cases) totals[result] += 1
    return {
      startedAt: '2026-11-10T08:00:00.000Z',
      durationMs: 84_210,
      runDir,
      config: {
        projects: ['android-emu'],
        workers: 1,
        timeouts: { case: 300_000 },
        gate: 'strict',
      },
      devices: {},
      turtle: null,
      apps: {},
      selection,
      tunnel: null,
      cases,
      totals,
      errors,
      exitCode: exitCode ?? (totals.failed > 0 || errors.length > 0 ? 1 : 0),
      ai: { calls: [], verdicts: 0, act: { live: 0, hit: 0, stale: 0 }, ms: 0 },
    }
  }

/** What a run threw, which it has to have */
async function thrown(run: Promise<unknown>): Promise<TurtleError> {
  try {
    await run
  } catch (error) {
    assert.ok(error instanceof TurtleError, String(error))
    return error
  }
  assert.fail('the run passed')
}

/** Two projects whose devices no check reads: neither is Android's */
const TWO = [
  { name: 'android-emu', use: {} },
  { name: 'ios-sim', use: {} },
]

/** The lock of a md of DEMO-001, as sync --accept writes it */
function lockLine(md: string): string {
  const { ctxHash, steps } = parseCase(md)
  return [
    `// turtle-lock: DEMO-001 ctx=${ctxHash}`,
    ...steps.map(({ hash }, i) => `s${i + 1}=${hash}`),
  ].join(' ')
}

/** A ts of DEMO-001's one step, under `lock` */
const stepTs = (lock: string) =>
  [
    lock,
    "import { test } from 'turtle-use'",
    "test.case('DEMO-001', async ({ app, step }) => {",
    '  await step(1, async () => {',
    '    await app.launch()',
    '  })',
    '})',
    '',
  ].join('\n')

test("before Playwright starts, turtle run hands the reporter each case's sync state in the run's directory; a case whose ts is behind its md runs all the same", async () => {
  const cwd = project(
    {
      'cases/DEMO-001.md': '---\nid: DEMO-001\n---\n## 步骤\n1. 冷启动 App\n',
      // Locked to an md that has changed since
      'tests/DEMO-001.test.ts': stepTs('// turtle-lock: DEMO-001 ctx=000000 s1=000000'),
    },
    'runs',
    {},
    TWO,
  )
  let states: unknown
  const launch: Launch = (_args, env) => {
    states = JSON.parse(readFileSync(join(env.TURTLE_RUN_DIR!, 'sync.json'), 'utf8'))
    return 0
  }

  await run({ all: true }, { launch, json: false, cwd })

  assert.deepEqual(states, { 'DEMO-001': { 'android-emu': 'stale', 'ios-sim': 'stale' } })

  // A project's own ts, locked to the md as it is, is synced where the shared one is behind
  const md = '---\nid: DEMO-001\n---\n## 步骤\n1. 冷启动 App\n'
  writeFileSync(join(cwd, 'tests/DEMO-001.ios-sim.test.ts'), stepTs(lockLine(md)))
  await run({ all: true }, { launch, json: false, cwd })
  assert.deepEqual(states, { 'DEMO-001': { 'android-emu': 'stale', 'ios-sim': 'synced' } })
})

test('--case with --project of a project that has no ts of the case, or that its md leaves out, is CASE_NOT_FOUND before anything starts, which says why', async () => {
  const md = '---\nid: DEMO-001\n---\n## 步骤\n1. 冷启动 App\n'
  const cwd = project(
    { 'cases/DEMO-001.md': md, 'tests/DEMO-001.ios-sim.test.ts': stepTs(lockLine(md)) },
    'runs',
    {},
    TWO,
  )
  const launched: unknown[] = []
  const launch: Launch = (...args) => {
    launched.push(args)
    return 0
  }

  const none = await thrown(
    run({ case: 'DEMO-001', project: 'android-emu' }, { launch, json: false, cwd }),
  )
  assert.equal(none.code, 'CASE_NOT_FOUND')
  assert.match(none.message, /^android-emu has no ts of DEMO-001/)
  assert.match(none.hint!, /DEMO-001\.android-emu\.test\.ts/)
  assert.deepEqual(launched, [])

  writeFileSync(
    join(cwd, 'cases/DEMO-001.md'),
    md.replace('---\n## ', 'devices: [ios-sim]\n---\n## '),
  )
  const off = await thrown(
    run({ case: 'DEMO-001', project: 'android-emu' }, { launch, json: false, cwd }),
  )
  assert.equal(off.code, 'CASE_NOT_FOUND')
  assert.match(off.message, /^DEMO-001 does not run on android-emu: its md's devices names ios-sim/)
  assert.deepEqual(launched, [])

  // Its own project runs it
  await run({ case: 'DEMO-001', project: 'ios-sim' }, { launch, json: false, cwd })
  assert.equal(launched.length, 1)

  // A shared ts that does not parse is the reason, not that there is none
  writeFileSync(join(cwd, 'cases/DEMO-001.md'), md)
  writeFileSync(join(cwd, 'tests/DEMO-001.test.ts'), "test.case('DEMO-001', async () => {\n")
  const unparsed = await thrown(
    run({ case: 'DEMO-001', project: 'android-emu' }, { launch, json: false, cwd }),
  )
  assert.equal(unparsed.code, 'SYNC_DRIFT')
  assert.match(unparsed.message, /^tests\/DEMO-001\.test\.ts:\d+: the ts does not parse/)
  assert.equal(launched.length, 1)
})

test('without turtle.config.ts there is nothing to run: CONFIG_INVALID, before anything starts', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'turtle-run-'))
  const launched: unknown[] = []

  await assert.rejects(
    () => run({ all: true }, { launch: (...args) => launched.push(args), json: false, cwd }),
    { name: 'TurtleError', code: 'CONFIG_INVALID' },
  )
  assert.deepEqual([launched, readdirSync(cwd)], [[], []])
})

test('run.json says how the run went: a run that passed hands on run.json in brief', async () => {
  const cases = [entry('DEMO-001'), entry('DEMO-002', { sync: 'stale', tsBehindMd: true })]

  const { result } = await runFaked({ all: true }, { report: report(cases) })

  const runDir = result.runDir
  assert.deepEqual(result, {
    runDir,
    trace: join(runDir, 'trace.md'),
    totals: { cases: 2, passed: 2, 'passed-by-ai': 0, failed: 0, skipped: 0 },
    failures: [],
    tsBehindMd: ['DEMO-002'],
    errors: [],
    exitCode: 0,
    selection: null,
  })
})

test('run.json in brief has how --affected picked the cases: the tags and the paths no glob matched', async () => {
  const selection = { affected: { tags: ['p0', 'cart'], unmatched: ['README.md'] } }

  const { result } = await runFaked({ all: true }, { report: report([], { selection }) })

  assert.deepEqual((result as { selection: Selection }).selection, selection)
})

test('a run that failed is ASSERTION_FAILED, naming each case that failed and its step; the hint is where trace.md is, the data run.json in brief', async () => {
  const cwd = project()
  const cases = [
    entry('DEMO-001'),
    failedAt('DEMO-002', 3, 'ASSERTION_FAILED'),
    failedAt('DEMO-003', null, null),
    entry('DEMO-004', { result: 'skipped', status: 'skipped' }),
  ]

  const error = await thrown(runFaked({ all: true }, { cwd, report: report(cases), exitCode: 1 }))

  const { runDir } = error.data as { runDir: string }
  assert.equal(error.code, 'ASSERTION_FAILED')
  assert.equal(error.message, '2 of 4 cases failed: DEMO-002 step 3, DEMO-003 outside its steps')
  assert.equal(
    error.hint,
    `trace.md has each failure, step by step: ${join(relative(cwd, runDir), 'trace.md')}`,
  )
  assert.deepEqual(error.data, {
    runDir,
    trace: join(runDir, 'trace.md'),
    totals: { cases: 4, passed: 1, 'passed-by-ai': 0, failed: 2, skipped: 1 },
    failures: [
      {
        id: 'DEMO-002',
        project: 'android-emu',
        step: 3,
        code: 'ASSERTION_FAILED',
        category: 'undecided',
        timedOut: false,
        message: 'DEMO-002 went wrong',
        quarantined: false,
      },
      {
        id: 'DEMO-003',
        project: 'android-emu',
        step: null,
        code: null,
        category: 'undecided',
        timedOut: false,
        message: 'DEMO-003 went wrong',
        quarantined: false,
      },
    ],
    tsBehindMd: [],
    errors: [],
    exitCode: 1,
    selection: null,
  })
  assert.equal(error.exitCode, 1)
})

test("exit code 4 has the environment's code: the one triage gave a case's failure, or that of the run's setup, with its hint", async () => {
  const cases = [
    failedAt('DEMO-001', 1, 'ASSERTION_FAILED'),
    triagedAs('DEMO-002', 'DEVICE_NOT_READY', 'environment', 'DEVICE_NOT_READY'),
  ]
  const device = await thrown(runFaked({ all: true }, { report: report(cases, { exitCode: 4 }) }))

  assert.deepEqual([device.code, device.exitCode], ['DEVICE_NOT_READY', 4])
  assert.equal(device.message, '2 of 2 cases failed: DEMO-001 step 1, DEMO-002 step 1')

  // A matcher that failed as tunnel could not reach the server: the environment's by its evidence
  const unreachable = [
    triagedAs('DEMO-001', 'ASSERTION_FAILED', 'environment', 'TUNNEL_UNREACHABLE'),
  ]
  const tunnelDown = await thrown(
    runFaked({ all: true }, { report: report(unreachable, { exitCode: 4 }) }),
  )
  assert.deepEqual([tunnelDown.code, tunnelDown.exitCode], ['TUNNEL_UNREACHABLE', 4])
  const [failure] = (tunnelDown.data as { failures: { code: string; category: string }[] }).failures
  assert.deepEqual([failure?.code, failure?.category], ['ASSERTION_FAILED', 'environment'])

  // A crash is the App's, a failure as an assertion's, which CI does not retry; an App not
  // responding may be a device too slow for it, which CI retries (A§7.7)
  const crashed = [triagedAs('DEMO-001', null, 'app', 'APP_CRASHED')]
  const crash = await thrown(runFaked({ all: true }, { report: report(crashed, { exitCode: 1 }) }))
  assert.deepEqual([crash.code, crash.exitCode], ['APP_CRASHED', 1])
  const frozen = [triagedAs('DEMO-001', 'ASSERTION_FAILED', 'app', 'APP_NOT_RESPONDING')]
  const anr = await thrown(runFaked({ all: true }, { report: report(frozen, { exitCode: 4 }) }))
  assert.deepEqual([anr.code, anr.exitCode], ['APP_NOT_RESPONDING', 4])

  // A judge or an executor that could not run is the call's, exit 2: no failure of the case's
  const judge = [failedAt('DEMO-001', 1, 'JUDGE_BUDGET_EXCEEDED')]
  const slow = await thrown(runFaked({ all: true }, { report: report(judge, { exitCode: 2 }) }))
  assert.deepEqual([slow.code, slow.exitCode], ['JUDGE_BUDGET_EXCEEDED', 2])

  const errors = [
    {
      code: 'TUNNEL_UNREACHABLE' as const,
      message: 'no tunnel answers at http://127.0.0.1:9',
      hint: 'start it',
    },
  ]
  const tunnel = await thrown(
    runFaked({ all: true }, { report: report([], { errors, exitCode: 4 }) }),
  )

  assert.deepEqual(
    [tunnel.code, tunnel.message, tunnel.hint, tunnel.exitCode],
    [
      'TUNNEL_UNREACHABLE',
      'the run failed outside its cases: no tunnel answers at http://127.0.0.1:9',
      'start it',
      4,
    ],
  )
})

test('the error a failed run throws takes its code from a case that counts: not from one in quarantine (review M2)', async () => {
  const crashed = failedAt('DEMO-001', 1, 'APP_CRASHED', {
    quarantined: { reason: 'crashes', since: '2026-11-19' },
  })
  const cases = [crashed, failedAt('DEMO-002', 2, 'ASSERTION_FAILED')]

  const error = await thrown(runFaked({ all: true }, { report: report(cases, { exitCode: 1 }) }))

  assert.deepEqual([error.code, error.exitCode], ['ASSERTION_FAILED', 1])
  assert.match(error.message, /DEMO-001 step 1 \(quarantined\), DEMO-002 step 2$/)
})

test('exit code 3, a case its timeout stopped, has no code of its own (A§7.7): ASSERTION_FAILED, with exit code 3', async () => {
  const cases = [failedAt('DEMO-001', 2, null, { status: 'timedOut' })]

  const error = await thrown(runFaked({ all: true }, { report: report(cases, { exitCode: 3 }) }))

  assert.deepEqual(
    [error.code, error.message, error.exitCode],
    ['ASSERTION_FAILED', '1 of 1 cases failed: DEMO-001 step 2 (timed out)', 3],
  )
})

test('exit code 6, every failure the case’s own, has no code of its own either: ASSERTION_FAILED, with exit code 6 (stage 2)', async () => {
  const own = failedAt('DEMO-001', 2, 'STEP_MISMATCH')
  const cases = [
    {
      ...own,
      failure: { ...own.failure!, triage: { category: 'test', reason: '…', patch: null } },
    },
  ] as CaseEntry[]

  const error = await thrown(runFaked({ all: true }, { report: report(cases, { exitCode: 6 }) }))

  assert.deepEqual(
    [error.code, error.message, error.exitCode],
    ['ASSERTION_FAILED', '1 of 1 cases failed: DEMO-001 step 2', 6],
  )
})

test("a run starts its events.jsonl before Playwright does, with its process and the options it was given; where the command line gives it one, it has the directory's monitor started, and says on stderr where the run is live; a monitor that does not start is said there too, and takes nothing from the run (run-monitor)", async (t) => {
  let err = ''
  t.mock.method(process.stderr, 'write', (chunk: string | Uint8Array) => {
    err += String(chunk)
    return true
  })
  const started: string[] = []
  const launch: Launch = (_args, env) => {
    // As Playwright starts, the run's first event is there already, for the monitor
    started.push(readFileSync(join(env.TURTLE_RUN_DIR!, 'events.jsonl'), 'utf8'))
    return 0
  }
  const cwd = project()
  const asked: string[] = []

  const result = await run(
    { all: true, workers: '2' },
    {
      launch,
      json: true,
      cwd,
      monitor: async (dir) => {
        asked.push(dir)
        return 'http://127.0.0.1:8878'
      },
    },
  )

  assert.deepEqual(asked, [cwd])
  assert.equal(err, 'turtle: the run is live at http://127.0.0.1:8878\n')
  const [first, ...rest] = started[0]!.trimEnd().split('\n')
  assert.deepEqual(rest, [])
  const { at, ...event } = JSON.parse(first!) as { at: string }
  assert.ok(!Number.isNaN(Date.parse(at)))
  assert.deepEqual(event, {
    type: 'run-start',
    pid: process.pid,
    options: { all: true, workers: '2' },
  })

  err = ''
  const without = await run(
    { all: true },
    {
      launch,
      json: false,
      cwd,
      monitor: () => Promise.reject(new Error('it stopped as it started')),
    },
  )
  assert.equal(err, 'turtle: no monitor for the run: it stopped as it started\n')
  assert.equal(started.length, 2)
  assert.ok('runDir' in result && 'runDir' in without)

  // Without one, as in every other test here: nothing is started, and nothing said
  err = ''
  await run({ all: true }, { launch, json: false, cwd })
  assert.equal(err, '')
})

test("an iOS simulator's App is run.json's as well, as its bundle says it, read on the simulators the run takes, --workers of them; of different versions it is DEVICE_NOT_READY, each named (ios-app-snapshot)", async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'turtle-run-'))
  const turtle = { cases: join(cwd, 'cases'), runs: join(cwd, 'runs'), net: false, projects: {} }
  const use = { platform: 'ios', deviceType: 'simulator', bundleId: APP }
  writeFileSync(join(cwd, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(
    join(cwd, 'turtle.config.ts'),
    `export default ${JSON.stringify({ testDir: join(cwd, 'tests'), metadata: { turtle }, projects: [{ name: 'ios-sim', use }] })}\n`,
  )
  // A case the project runs, and its ts: the run checks its devices
  mkdirSync(join(cwd, 'cases'))
  writeFileSync(join(cwd, 'cases', 'APP-001.md'), '---\ntitle: A case\n---\n')
  mkdirSync(join(cwd, 'tests'))
  writeFileSync(
    join(cwd, 'tests', 'APP-001.test.ts'),
    "import { test } from 'turtle-use'\ntest.case('APP-001', async () => {})\n",
  )
  const driver = new FakeDriver()
  const iPhone = { name: 'iPhone 16', platform: 'ios', state: 'online' } as const
  driver.devices = [
    { ...iPhone, id: UDID, type: 'simulator' },
    { ...iPhone, id: '00008101-000A', type: 'real' },
    { ...iPhone, id: SIM_2, type: 'simulator' },
  ]
  const infos: string[] = []
  const launch: Launch = (_args, env) => {
    infos.push(env.TURTLE_RUN_INFO!)
    return 0
  }
  const sim = simulator()
  const older = simulator()
  writeFileSync(
    join(older.app, 'Info.plist'),
    readFileSync(join(older.app, 'Info.plist'), 'utf8')
      .replace('2.11.0', '2.10.0')
      .replace('1130', '1100'),
  )
  const on = (second: ReturnType<typeof simulator>) =>
    fakeExec(sim, { [`xcrun simctl get_app_container ${SIM_2} ${APP} app`]: `${second.app}\n` })
      .exec
  const go = (workers: string, second = sim) =>
    run(
      { all: true, workers },
      { launch, json: false, cwd, driver: () => driver as unknown as Driver, exec: on(second) },
    )

  await go('2')
  assert.deepEqual((JSON.parse(infos[0]!) as RunInfo).apps, {
    'ios-sim': { versionName: '2.11.0', versionCode: '1130' },
  })
  await assert.rejects(go('2', older), (error) => {
    assert.ok(error instanceof TurtleError, String(error))
    assert.equal(error.code, 'DEVICE_NOT_READY')
    assert.equal(
      error.message,
      `the devices of project ios-sim have different Apps: ${UDID} 2.11.0 (1130), ${SIM_2} 2.10.0 (1100)`,
    )
    return true
  })
  // One worker reads the first simulator alone
  await go('1', older)
  assert.equal(infos.length, 2)
})

test("a real iPhone's App is run.json's as well, as devicectl lists it; it has no tunnel of its own for the run's setup (ios-real-device)", async () => {
  const cwd = tempDir('turtle-run-')
  const turtle = { cases: join(cwd, 'cases'), runs: join(cwd, 'runs'), net: false, projects: {} }
  const use = { platform: 'ios', deviceType: 'real', bundleId: APP }
  writeFileSync(join(cwd, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(
    join(cwd, 'turtle.config.ts'),
    `export default ${JSON.stringify({ testDir: join(cwd, 'tests'), metadata: { turtle }, projects: [{ name: 'ios-real', use }] })}\n`,
  )
  mkdirSync(join(cwd, 'cases'))
  writeFileSync(join(cwd, 'cases', 'APP-001.md'), '---\ntitle: A case\n---\n')
  mkdirSync(join(cwd, 'tests'))
  writeFileSync(
    join(cwd, 'tests', 'APP-001.test.ts'),
    "import { test } from 'turtle-use'\ntest.case('APP-001', async () => {})\n",
  )
  const driver = new FakeDriver()
  driver.devices = [
    {
      ...{ id: PHONE, name: "Ada's iPhone", model: 'iPhone14,3' },
      ...{ platform: 'ios', type: 'real', state: 'online' },
    },
  ]
  const handed: Record<string, string>[] = []
  const launch: Launch = (_args, env) => {
    handed.push(env)
    return 0
  }

  await run(
    { all: true },
    {
      launch,
      json: false,
      cwd,
      driver: () => driver as unknown as Driver,
      exec: phoneExec(iphone()).exec,
    },
  )

  assert.equal(handed.length, 1)
  const info = JSON.parse(handed[0]!.TURTLE_RUN_INFO!) as RunInfo
  assert.deepEqual(info.apps, {
    'ios-real': { versionName: '2.11.0', versionCode: '1130' },
  })
  // For run.json and trace.md: not its own name, often its owner's (S6 of the review)
  assert.deepEqual(info.devices, { [PHONE]: 'iPhone14,3' })
  assert.deepEqual(JSON.parse(handed[0]!.TURTLE_DEVICES!), [])
})

test("turtle run hands the run's setup the iOS simulators it takes, as Android's devices, whose instances of the project's tunnel it readies; not a real iOS device (ios-net-simulator)", async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'turtle-run-'))
  const turtle = { cases: join(cwd, 'cases'), runs: join(cwd, 'runs'), net: false, projects: {} }
  const use = { platform: 'ios', deviceType: 'simulator', bundleId: APP }
  writeFileSync(join(cwd, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(
    join(cwd, 'turtle.config.ts'),
    `export default ${JSON.stringify({ testDir: join(cwd, 'tests'), metadata: { turtle }, projects: [{ name: 'ios-sim', use }] })}\n`,
  )
  // A case the project runs, and its ts: the run checks its devices
  mkdirSync(join(cwd, 'cases'))
  writeFileSync(join(cwd, 'cases', 'APP-001.md'), '---\ntitle: A case\n---\n')
  mkdirSync(join(cwd, 'tests'))
  writeFileSync(
    join(cwd, 'tests', 'APP-001.test.ts'),
    "import { test } from 'turtle-use'\ntest.case('APP-001', async () => {})\n",
  )
  const driver = new FakeDriver()
  const iPhone = { name: 'iPhone 16', platform: 'ios', state: 'online' } as const
  driver.devices = [
    { ...iPhone, id: '00008101-000A', type: 'real' },
    { ...iPhone, id: UDID, type: 'simulator' },
  ]
  const handed: string[] = []
  const launch: Launch = (_args, env) => {
    handed.push(env.TURTLE_DEVICES!)
    return 0
  }
  const { exec } = fakeExec(simulator())

  await run(
    { all: true },
    { launch, json: false, cwd, driver: () => driver as unknown as Driver, exec },
  )

  assert.deepEqual(
    handed.map((devices) => JSON.parse(devices)),
    [[UDID]],
  )
})
