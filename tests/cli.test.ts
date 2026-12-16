import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, relative } from 'node:path'
import { Writable } from 'node:stream'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { main } from '../src/cli.ts'
import { EXIT_CODES, TurtleError } from '../src/errors.ts'
import type { CaseEntry, RunRecord } from '../src/report/reporter.ts'
import type { Launch } from '../src/run.ts'
import { TOOLS } from '../src/tools.ts'
import { version } from '../src/version.ts'

const GUIDE = readFileSync(new URL('../assets/SKILL.md', import.meta.url), 'utf8')

interface Launched {
  args: readonly string[]
  env: Readonly<Record<string, string>>
  stdoutToStderr: boolean
}

/** A directory to run turtle in: turtle.config.ts as defineConfig returns it, as far as turtle run
 *  reads it before Playwright starts, and the ts of APP-NAV-001, which --case asks for */
function project(): string {
  const cwd = mkdtempSync(join(tmpdir(), 'turtle-cli-'))
  const turtle = { cases: join(cwd, 'cases'), runs: join(cwd, 'runs'), net: false }
  writeFileSync(join(cwd, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(
    join(cwd, 'turtle.config.ts'),
    `export default ${JSON.stringify({ testDir: join(cwd, 'tests'), metadata: { turtle }, projects: [] })}\n`,
  )
  mkdirSync(join(cwd, 'tests'))
  writeFileSync(
    join(cwd, 'tests', 'APP-NAV-001.test.ts'),
    "import { test } from 'turtle-use'\ntest.case('APP-NAV-001', async () => {})\n",
  )
  return cwd
}

/** main() in process, in a directory of its own, on a fake Playwright that exits with
 *  playwrightExit, and writes `report` as run.json when there is one, as turtle's reporter does:
 *  its exit code, what it wrote as text, and what it launched */
async function cli(argv: string[], playwrightExit = 0, report?: (runDir: string) => RunRecord) {
  let out = ''
  let err = ''
  // The callback is called at once, so everything written is here by the time main() resolves
  const collect = (keep: (text: string) => void): Writable =>
    new Writable({
      write(chunk, _encoding, callback) {
        keep(String(chunk))
        callback()
      },
    })
  const launched: Launched[] = []
  const launch: Launch = (args, env, stdoutToStderr) => {
    launched.push({ args, env, stdoutToStderr })
    const runDir = env.TURTLE_RUN_DIR!
    if (report !== undefined)
      writeFileSync(join(runDir, 'run.json'), JSON.stringify(report(runDir)))
    return playwrightExit
  }
  const cwd = project()
  const code = await main(
    argv,
    { stdout: collect((text) => (out += text)), stderr: collect((text) => (err += text)) },
    { launch, cwd },
  )
  return { code, out, err, launched, cwd }
}

/** main() in process: its exit code, and what it wrote as text */
async function turtle(...argv: string[]): Promise<{ code: number; out: string; err: string }> {
  const { code, out, err } = await cli(argv)
  return { code, out, err }
}

test('--version prints the version', async () => {
  assert.deepEqual(await turtle('--version'), { code: 0, out: `${version}\n`, err: '' })
})

test('agents prints the guide as it is', async () => {
  assert.deepEqual(await turtle('agents'), { code: 0, out: GUIDE, err: '' })
})

test('--help lists the commands and the global flags', async () => {
  const { code, out, err } = await turtle('--help')

  assert.deepEqual([code, err], [0, ''])
  assert.match(out, /^ +agents +\S/m)
  assert.match(out, /^ +run +.*--case <id> \| --tags a,b \| --affected <file\|-> \| --all/m)
  for (const flag of ['--json', '-q', '--help', '--version']) assert.ok(out.includes(flag), flag)
})

test('the help says how each command is called, as the command takes it: session open with --snapshot or --attach, logs --wait with --grep, requests a seq alone, sync --accept with an id or none, snapshot save --force', async () => {
  const { out } = await turtle('--help')

  assert.match(out, /^ +session +open .*\[--snapshot name \| --attach\] \| list/m)
  assert.match(out, /^ +logs +\[-s S\] \[--grep re \[--wait ms\]\] \[--all\]: /m)
  assert.match(
    out,
    /^ +requests +\[-s S\] \[--key METHOD:host\/path\] \[--all\] \| <seq> \[--path a\.b\[0\]\.c\]: /m,
  )
  assert.match(
    out,
    /^ +sync +--check \| --accept \[id\]: .* the lock of that case, or of every case/m,
  )
  assert.match(out, /^ +snapshot +.*--force over one of that name/m)
})

test('monitor is a command, whose --idle takes minutes: anything else is USAGE; and a run through main() starts none, which only the command line does (run-monitor)', async () => {
  assert.match((await turtle('--help')).out, /^ +monitor +\[--idle min\]: a page of the runs here/m)

  const { code, out, err } = await turtle('monitor', '--idle', 'soon')
  assert.deepEqual([code, out], [2, ''])
  assert.match(err, /^USAGE: --idle takes a number of minutes, not soon\n/)

  const ran = await cli(['run', '--all'])
  assert.deepEqual([ran.code, ran.err, ran.launched.length], [0, '', 1])
})

test('--json wraps a success in the envelope, on either side of the command', async () => {
  for (const argv of [
    ['agents', '--json'],
    ['--json', 'agents'],
  ]) {
    const { code, out, err } = await turtle(...argv)

    assert.deepEqual([code, err], [0, ''])
    assert.deepEqual(JSON.parse(out), { ok: true, data: { guide: GUIDE }, warnings: [] })
  }
})

test('--json says what the text says', async () => {
  const data = async (...argv: string[]): Promise<unknown> =>
    JSON.parse((await turtle(...argv, '--json')).out).data

  assert.deepEqual(await data('--version'), { version })
  assert.deepEqual(await data('--help'), { help: (await turtle('--help')).out })
})

test('an unknown command exits 2, and says so on stderr', async () => {
  const { code, out, err } = await turtle('bogus')

  assert.deepEqual([code, out], [2, ''])
  assert.match(err, /^USAGE: unknown command: bogus\n/)
})

test('--json puts a failure in the envelope, on stdout', async () => {
  const { code, out, err } = await turtle('bogus', '--json')
  const envelope = JSON.parse(out)

  assert.deepEqual([code, err], [2, ''])
  assert.deepEqual(Object.keys(envelope), ['ok', 'error'])
  assert.equal(envelope.ok, false)
  assert.deepEqual(Object.keys(envelope.error), ['code', 'message', 'hint', 'data'])
  assert.equal(envelope.error.code, 'USAGE')
  assert.equal(envelope.error.message, 'unknown command: bogus')
  assert.ok(envelope.error.data.commands.includes('agents'))
})

test('the text of a failure has all that the envelope has', async () => {
  const { error } = JSON.parse((await turtle('bogus', '--json')).out)

  assert.equal(
    (await turtle('bogus')).err,
    `USAGE: ${error.message}\nhint: ${error.hint}\ndata: ${JSON.stringify(error.data)}\n`,
  )
})

test('a flag nobody declared and a missing command are usage errors too', async () => {
  for (const argv of [['--bogus'], ['agents', '--bogus'], ['--json=1'], []]) {
    const { code, err } = await turtle(...argv)
    const { out } = await turtle(...argv, '--json')

    assert.equal(code, 2, argv.join(' '))
    assert.match(err, /^USAGE: /)
    assert.equal(JSON.parse(out).error.code, 'USAGE')
  }
})

test('-q drops the text of a success and nothing else', async () => {
  assert.deepEqual(await turtle('agents', '-q'), { code: 0, out: '', err: '' })
  assert.deepEqual(await turtle('--version', '-q'), { code: 0, out: '', err: '' })
  assert.equal(JSON.parse((await turtle('agents', '-q', '--json')).out).ok, true)

  const failure = await turtle('bogus', '-q')
  assert.equal(failure.code, 2)
  assert.match(failure.err, /^USAGE: /)
})

test('run hands its flags to Playwright', async () => {
  const { code, out, err, launched } = await cli([
    'run',
    '--case',
    'APP-NAV-001',
    '--project',
    'android-emu',
    '--to-step',
    '2',
    '--stop-at-failure',
  ])

  assert.deepEqual([code, out, err], [0, '', ''])
  assert.equal(launched.length, 1)
  const [{ args, env, stdoutToStderr }] = launched as [Launched]
  assert.deepEqual(args.slice(3), [
    '--grep',
    '(?<!\\S)APP-NAV-001(?!\\S)',
    '--project',
    'android-emu',
    '-x',
    '--retries=0',
  ])
  assert.equal(env.TURTLE_TO_STEP, '2')
  assert.equal(stdoutToStderr, false)
})

test("run --json: Playwright's output goes to stderr, and stdout has the envelope alone", async () => {
  for (const argv of [
    ['run', '--all', '--json'],
    ['--json', 'run', '--all'],
  ]) {
    const { code, out, launched } = await cli(argv)
    const [{ env, stdoutToStderr }] = launched as [Launched]

    assert.deepEqual([code, stdoutToStderr], [0, true])
    assert.deepEqual(JSON.parse(out), {
      ok: true,
      data: { runDir: env.TURTLE_RUN_DIR },
      warnings: [],
    })
  }
})

test('a run that fails exits 1, and names its directory all the same', async () => {
  const text = await cli(['run', '--all'], 1)
  assert.deepEqual([text.code, text.out], [1, ''])
  const runDir = text.launched[0]!.env.TURTLE_RUN_DIR
  assert.equal(
    text.err,
    'ASSERTION_FAILED: playwright test exited with 1\n' +
      "hint: Playwright's output says which test failed, and why\n" +
      `data: ${JSON.stringify({ runDir })}\n`,
  )

  const json = await cli(['run', '--all', '--json'], 1)
  assert.equal(json.code, 1)
  const { error } = JSON.parse(json.out)
  assert.equal(error.code, 'ASSERTION_FAILED')
  assert.deepEqual(error.data, { runDir: json.launched[0]!.env.TURTLE_RUN_DIR })
})

/** run.json of a run of DEMO-001, which passed, and DEMO-002, whose ts is behind its md: passed,
 *  or failed in step 2, or stopped there by its timeout */
function runOf(how: 'passed' | 'failed' | 'timedOut') {
  return (runDir: string): RunRecord => {
    const demo2: CaseEntry = {
      id: 'DEMO-002',
      title: '合成用例二',
      project: 'android-emu',
      device: 'Pixel_8_API_35',
      file: 'tests/DEMO-002.test.ts',
      result: how === 'passed' ? 'passed' : 'failed',
      status: how,
      durationMs: 18_300,
      steps: [],
      interrupts: 0,
      sync: 'stale',
      tsBehindMd: true,
      retries: 0,
      quarantined: null,
      failure:
        how === 'passed'
          ? null
          : {
              step: 2,
              action: '点 "Alpha" 这一行',
              expect: '详情页标题是 "Alpha"',
              code: how === 'failed' ? 'ASSERTION_FAILED' : null,
              message:
                how === 'failed'
                  ? 'got "Beta" after 5000 ms'
                  : 'Test timeout of 300000ms exceeded.',
              triage: { category: 'undecided', reason: '规则判断不了', patch: null },
            },
      dir: 'DEMO-002/android-emu',
    }
    const demo1: CaseEntry = {
      ...demo2,
      id: 'DEMO-001',
      title: '合成用例一',
      file: 'tests/DEMO-001.test.ts',
      result: 'passed',
      status: 'passed',
      sync: 'synced',
      tsBehindMd: false,
      retries: 0,
      quarantined: null,
      failure: null,
      dir: 'DEMO-001/android-emu',
    }
    const failed = how === 'passed' ? 0 : 1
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
      selection: null,
      tunnel: null,
      cases: [demo1, demo2],
      totals: { cases: 2, passed: 2 - failed, 'passed-by-ai': 0, failed, skipped: 0 },
      errors: [],
      exitCode: { passed: 0, failed: 1, timedOut: 3 }[how],
      ai: { calls: [], verdicts: 0, act: { live: 0, hit: 0, stale: 0 }, ms: 0 },
    }
  }
}

test('run --json, a run that passed: the envelope has run.json in brief', async () => {
  const { code, out, launched } = await cli(['run', '--all', '--json'], 0, runOf('passed'))
  const runDir = launched[0]!.env.TURTLE_RUN_DIR!

  assert.equal(code, 0)
  assert.deepEqual(JSON.parse(out), {
    ok: true,
    data: {
      runDir,
      trace: join(runDir, 'trace.md'),
      totals: { cases: 2, passed: 2, 'passed-by-ai': 0, failed: 0, skipped: 0 },
      failures: [],
      tsBehindMd: ['DEMO-002'],
      errors: [],
      exitCode: 0,
      selection: null,
    },
    warnings: [],
  })
})

test('run --json, a run that failed: the envelope says which case failed where, and where trace.md is', async () => {
  const { code, out, launched, cwd } = await cli(['run', '--all', '--json'], 1, runOf('failed'))
  const runDir = launched[0]!.env.TURTLE_RUN_DIR!

  assert.equal(code, 1)
  assert.deepEqual(JSON.parse(out), {
    ok: false,
    error: {
      code: 'ASSERTION_FAILED',
      message: '1 of 2 cases failed: DEMO-002 step 2',
      hint: `trace.md has each failure, step by step: ${join(relative(cwd, runDir), 'trace.md')}`,
      data: {
        runDir,
        trace: join(runDir, 'trace.md'),
        totals: { cases: 2, passed: 1, 'passed-by-ai': 0, failed: 1, skipped: 0 },
        failures: [
          {
            id: 'DEMO-002',
            project: 'android-emu',
            step: 2,
            code: 'ASSERTION_FAILED',
            category: 'undecided',
            timedOut: false,
            message: 'got "Beta" after 5000 ms',
            quarantined: false,
          },
        ],
        tsBehindMd: ['DEMO-002'],
        errors: [],
        exitCode: 1,
        selection: null,
      },
    },
  })
})

test('a case its timeout stopped exits 3, which has no code of its own: the envelope says ASSERTION_FAILED', async () => {
  const json = await cli(['run', '--all', '--json'], 1, runOf('timedOut'))
  const { error } = JSON.parse(json.out)

  assert.deepEqual(
    [json.code, error.code, error.message],
    [3, 'ASSERTION_FAILED', '1 of 2 cases failed: DEMO-002 step 2 (timed out)'],
  )
  assert.equal((await cli(['run', '--all'], 1, runOf('timedOut'))).code, 3)
})

test('run without a selector exits 2 and starts nothing', async () => {
  const { code, err, launched } = await cli(['run'])

  assert.deepEqual([code, launched], [2, []])
  assert.match(
    err,
    /^USAGE: turtle run takes one of --case <id>, --tags a,b, --affected <file> or --all\n/,
  )
})

test("a command's flags are its own, and an argument it does not take is a usage error", async () => {
  for (const argv of [
    ['agents', '--all'],
    ['run', '--all', '--bogus'],
    ['run', '--case'],
    ['--case', 'APP-NAV-001', 'run'],
    ['agents', 'extra'],
    ['run', 'APP-NAV-001'],
  ]) {
    const { code, err, launched } = await cli(argv)

    assert.equal(code, 2, argv.join(' '))
    assert.match(err, /^USAGE: /)
    assert.deepEqual(launched, [])
  }
})

test('every error code has the exit code of its category', () => {
  assert.deepEqual(EXIT_CODES, {
    ASSERTION_FAILED: 1,
    AI_ASSERTION_FAILED: 1,
    AMBIGUOUS_LOCATOR: 1,
    STEP_MISMATCH: 1,
    INTERRUPT_LOOP: 1,
    APP_CRASHED: 1,
    ACT_FAILED: 1,

    USAGE: 2,
    CONFIG_INVALID: 2,
    CASE_NOT_FOUND: 2,
    STALE_REF: 2,
    SESSION_NOT_FOUND: 2,
    JUDGE_BUDGET_EXCEEDED: 2,
    JUDGE_UNAVAILABLE: 2,
    NO_EXECUTOR: 2,

    DEVICE_NOT_READY: 4,
    TUNNEL_UNREACHABLE: 4,
    UNMATCHED_REQUEST: 4,
    APP_NOT_RESPONDING: 4,

    SYNC_DRIFT: 5,
    SYNC_UNLOCKED: 5,
    LINT_FAILED: 5,
  })
})

test('a TurtleError carries its code, message, hint and data', () => {
  const error = new TurtleError('STALE_REF', 'e12 is gone', {
    hint: 'observe again',
    data: { ref: 'e12' },
  })

  assert.ok(error instanceof Error)
  assert.equal(error.name, 'TurtleError')
  assert.equal(error.code, 'STALE_REF')
  assert.equal(error.message, 'e12 is gone')
  assert.equal(error.hint, 'observe again')
  assert.deepEqual(error.data, { ref: 'e12' })
})

test('the tool table holds the session commands, each requiring only what it declares, and taking a session that may be left out', () => {
  assert.deepEqual(
    TOOLS.map(({ name }) => name),
    [
      'observe',
      'act',
      'expect',
      'requests',
      'fault',
      'scenario',
      'settings',
      'screenshot',
      'verdict',
      'logs',
      'note',
      'interrupts',
      'finding',
    ],
  )
  for (const { name, description, parameters } of TOOLS) {
    assert.notEqual(description, '', name)
    const { sessionId } = parameters.properties as { sessionId?: { description: string } }
    assert.match(sessionId!.description, /may be left out while only one session is open/, name)
    assert.ok(!parameters.required.includes('sessionId'), name)
    for (const key of parameters.required) {
      assert.ok(Object.hasOwn(parameters.properties, key), `${name}: ${key}`)
    }
  }
  // expect with ai takes no matcher, and a request's matcher a seq in place of its key
  const { required, properties } = TOOLS.find(({ name }) => name === 'expect')!.parameters
  const said = (key: string) => (properties[key] as { description: string }).description
  assert.deepEqual(required, [])
  assert.match(said('ai'), /in place of a matcher/)
  assert.match(said('ref'), /or the seq of one request, for status, json, header and query/)
})

/** What Node emits, once, the first time it strips the types of a .ts file */
const TYPE_STRIPPING = 'Type Stripping is an experimental feature and might change at any time'

/** The stderr of a Node process that emits, with Node's handler in place as when the CLI starts,
 *  the warning of type stripping when `typeStripping`, then two others: an experimental feature's,
 *  and one with a code. The CLI's filter goes in front of Node's handler when `drop`. Node's
 *  handler is set aside while cli.ts loads, since its own load warns of type stripping, at a time of
 *  Node's choosing */
function warnings({ drop, typeStripping }: { drop: boolean; typeStripping: boolean }): string {
  const script = [
    "const node = process.listeners('warning')",
    "process.removeAllListeners('warning')",
    `const { dropTypeStrippingWarning } = await import('${new URL('../src/cli.ts', import.meta.url)}')`,
    'await new Promise((resolve) => setTimeout(resolve))',
    "for (const handler of node) process.on('warning', handler)",
    drop ? 'dropTypeStrippingWarning()' : '',
    typeStripping ? `process.emitWarning('${TYPE_STRIPPING}', 'ExperimentalWarning')` : '',
    "process.emitWarning('WASI is an experimental feature and might change at any time', 'ExperimentalWarning')",
    "process.emitWarning('still here', { type: 'TurtleWarning', code: 'TURTLE001' })",
  ].join('\n')
  const { stderr } = spawnSync(process.execPath, ['--input-type=module', '--eval', script], {
    encoding: 'utf8',
  })
  return stderr.replaceAll(/\(node:\d+\)/g, '(node:PID)')
}

test("the CLI drops Node's warning that type stripping is experimental, and Node prints every other warning as ever", () => {
  const noisy = warnings({ drop: false, typeStripping: true })
  const quiet = warnings({ drop: true, typeStripping: true })
  const plain = warnings({ drop: false, typeStripping: false })

  // Without the filter, Node prints it
  assert.match(noisy, /^\(node:PID\) ExperimentalWarning: Type Stripping is an experimental/)
  // With it, Node prints the others as it does when there is no warning of type stripping at all
  assert.equal(quiet, plain)
  assert.equal(
    plain,
    [
      '(node:PID) ExperimentalWarning: WASI is an experimental feature and might change at any time',
      '(Use `node --trace-warnings ...` to show where the warning was created)',
      '(node:PID) [TURTLE001] TurtleWarning: still here',
      '',
    ].join('\n'),
  )
})

/** A package of its own whose package.json names no "type", with one ESM module in it: Node warns
 *  that it parsed the module twice, once a package */
function typeless(name: string, source: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'turtle-typeless-'))
  writeFileSync(join(dir, 'package.json'), '{}\n')
  writeFileSync(join(dir, name), source)
  return dir
}

test("the CLI drops Node's warning of a package.json without a type for turtle.config.ts and the interrupt registry, which turtle loads itself, and for no other module", () => {
  const config = typeless('turtle.config.ts', 'export default { metadata: { turtle: {} } }\n')
  const registry = join(typeless('registry.ts', 'export const interrupts = []\n'), 'registry.ts')
  const other = join(typeless('other.ts', 'export const other = 1\n'), 'other.ts')
  const src = (module: string) => new URL(`../src/${module}`, import.meta.url).href
  const stderr = (drop: boolean) => {
    const script = [
      "const node = process.listeners('warning')",
      "process.removeAllListeners('warning')",
      `const { dropTypeStrippingWarning } = await import('${src('cli.ts')}')`,
      `const { loadConfig } = await import('${src('load-config.ts')}')`,
      `const { loadInterrupts } = await import('${src('interrupts.ts')}')`,
      'await new Promise((resolve) => setTimeout(resolve))',
      "for (const handler of node) process.on('warning', handler)",
      drop ? 'dropTypeStrippingWarning()' : '',
      `await loadConfig(${JSON.stringify(config)})`,
      `await loadInterrupts(${JSON.stringify(registry)})`,
      `await import(${JSON.stringify(pathToFileURL(other).href)})`,
    ].join('\n')
    return spawnSync(process.execPath, ['--input-type=module', '--eval', script], {
      encoding: 'utf8',
    }).stderr
  }
  const warned = (text: string) =>
    [...text.matchAll(/\[MODULE_TYPELESS_PACKAGE_JSON\] Warning: Module type of (\S+)/g)].map(
      ([, url]) => basename(fileURLToPath(url!)),
    )

  // Without the filter, Node warns of each, as their packages are three
  assert.deepEqual(warned(stderr(false)), ['turtle.config.ts', 'registry.ts', 'other.ts'])
  assert.deepEqual(warned(stderr(true)), ['other.ts'])
})

test('the turtle command ends once its output is out, whatever it leaves open', () => {
  // A server listening and a connection to it, as Mobilewright's driver leaves its connection to
  // mobilecli when it fails to connect: either would keep the process alive
  const leftOpen = [
    "import { connect, createServer } from 'node:net'",
    'const server = createServer().listen(0, () => connect(server.address().port))',
  ].join('\n')
  const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url))
  const { status, stdout } = spawnSync(
    process.execPath,
    ['--import', `data:text/javascript,${encodeURIComponent(leftOpen)}`, cli, '--version'],
    { encoding: 'utf8', timeout: 10_000 },
  )

  assert.deepEqual([status, stdout], [0, `${version}\n`])
})
