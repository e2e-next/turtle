// turtle sync (spec case/): each row of the spec's table of checks, on a case with the problem and
// on one without, through main(), in process, on a project directory with its own turtle.config.ts;
// --accept, which writes the lock; and the states turtle run marks its cases with. The config is
// what turtle's defineConfig returns, written out, as lint's tests write it.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Writable } from 'node:stream'
import { test } from 'node:test'
import { setLogSink, startTunnel } from 'tunnel-use'
import { parseCase } from '../../src/case/load.ts'
import { type CaseSync, type Problem, syncStates } from '../../src/case/sync.ts'
import { main } from '../../src/cli.ts'
import type { NetConfig } from '../../src/config.ts'
import { caDirectory } from '../support/tunnel-ca.ts'

const ID = 'DEMO-001'
const MD_FILE = `cases/${ID}.md`
const TS_FILE = `tests/${ID}.test.ts`

const MD = [
  '---',
  `id: ${ID}`,
  'title: 合成用例',
  'tags: [demo]',
  'network: scenarios/demo.scenario.json',
  '---',
  '## 前置',
  '- 账号已登录',
  '',
  '## 步骤',
  '1. 点底部导航的 "Home"',
  '   期望：标题是 "Home"',
  '2. 点 "Alpha"',
  '   期望：详情页显示 "Alpha"',
  '3. 向上滑动列表',
  '',
  '## 网络期望',
  '- 发出 GET /items/alpha',
  '',
].join('\n')

const TS = [
  "import { expect, test } from 'turtle-use'",
  '',
  "const ALPHA = 'GET:api.example.test/items/alpha'",
  '',
  `test.case('${ID}', async ({ app, screen, step, net }) => {`,
  '  await step(1, async () => {',
  '    await app.launch()',
  "    await expect(screen.getByTestId('title')).toHaveText('Home')",
  '  })',
  '  await step(2, async () => {',
  "    await screen.getByText('Alpha').tap()",
  "    await expect(screen.getByTestId('title')).toHaveText('Alpha')",
  '    await expect(net!.request(ALPHA)).toHaveStatus(200)',
  '  })',
  '  await step(3, async () => {',
  "    await screen.getByTestId('list').swipe('up')",
  '  })',
  '})',
  '',
].join('\n')

/** The lock of a md as the spec spells it, written out here rather than taken from sync, so that
 *  sync cannot agree with itself on a wrong one */
function lockOf(md: string, id = ID): string {
  const { ctxHash, steps } = parseCase(md)
  const hashes = steps.map(({ hash }, i) => `s${i + 1}=${hash}`)
  return `// turtle-lock: ${id} ctx=${ctxHash} ${hashes.join(' ')}`
}

const LOCKED = `${lockOf(MD)}\n${TS}`

const scenario = (key: string) =>
  `${JSON.stringify({ mocks: [{ key, mode: 'json', json_response: {} }] })}\n`

/** A project directory: turtle.config.ts, the scenario the md names, and `files` by their paths */
function project(
  files: Record<string, string>,
  net: NetConfig = false,
  projects = ['android-emu'],
): string {
  const dir = mkdtempSync(join(tmpdir(), 'turtle-sync-'))
  const config = {
    testDir: join(dir, 'tests'),
    metadata: { turtle: { cases: join(dir, 'cases'), net } },
    projects: projects.map((name) => ({ name })),
  }
  writeFileSync(join(dir, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(join(dir, 'turtle.config.ts'), `export default ${JSON.stringify(config)}\n`)
  const scenarios = { 'scenarios/demo.scenario.json': scenario('GET:api.example.test/items/*') }
  for (const [file, text] of Object.entries({ ...scenarios, ...files })) {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), text)
  }
  return dir
}

/** The case translated and locked, and `files` besides */
const synced = (files: Record<string, string> = {}, net?: NetConfig) =>
  project({ [MD_FILE]: MD, [TS_FILE]: LOCKED, ...files }, net)

/** The md or the ts as the case `id` */
const as = (id: string, text: string) => text.replaceAll(ID, id)

/** An edit that has to apply: one that matched nothing would pass every "no problem" check */
function edit(source: string, from: string, to: string): string {
  assert.ok(source.includes(from), `not in the source: ${from}`)
  return source.replace(from, to)
}

/** The 1-based line of the first line of `source` that holds `text` */
function lineOf(source: string, text: string): number {
  const index = source.split('\n').findIndex((line) => line.includes(text))
  assert.ok(index >= 0, `not in the source: ${text}`)
  return index + 1
}

const read = (dir: string, file = TS_FILE) => readFileSync(join(dir, file), 'utf8')

/** main() in process, in `cwd`: its exit code, and what it wrote as text */
async function turtle(cwd: string, ...argv: string[]) {
  let out = ''
  let err = ''
  const collect = (keep: (text: string) => void): Writable =>
    new Writable({
      write(chunk, _encoding, callback) {
        keep(String(chunk))
        callback()
      },
    })
  const io = { stdout: collect((text) => (out += text)), stderr: collect((text) => (err += text)) }
  const code = await main(argv, io, { cwd })
  return { code, out, err }
}

/** turtle sync --check --json: its exit code, its cases, and each problem as
 *  `<file>:<line> <level> <rule>` */
async function check(dir: string) {
  const { code, out } = await turtle(dir, 'sync', '--check', '--json')
  const { data, error } = JSON.parse(out)
  const cases: CaseSync[] = (data ?? error.data).cases
  const problems = cases.flatMap((entry) => entry.problems)
  const found = problems.map(({ file, line, level, rule }) => `${file}:${line} ${level} ${rule}`)
  return { code, error, cases, problems, found }
}

/** Each problem as `<line> <rule> <code>`, for the checks that have a code */
const coded = (problems: readonly Problem[]) =>
  problems.map(({ line, rule, code }) => `${line} ${rule} ${code}`)

test('a ts that follows its md and carries its lock is synced, and turtle sync --check exits 0', async () => {
  const dir = synced()

  assert.deepEqual(await turtle(dir, 'sync', '--check'), {
    code: 0,
    out: '1 case, 0 errors, 0 warnings\n',
    err: '',
  })
  const { out } = await turtle(dir, 'sync', '--check', '--json')
  assert.deepEqual(JSON.parse(out), {
    ok: true,
    data: {
      cases: [
        {
          id: ID,
          md: MD_FILE,
          ts: TS_FILE,
          state: 'synced',
          projects: { 'android-emu': { ts: TS_FILE, state: 'synced' } },
          problems: [],
        },
      ],
      errors: 0,
      warnings: 0,
    },
    warnings: [],
  })
})

test('a md without a ts is an error at its id, unless it is a draft, whose ts is checked once there is one', async () => {
  const missing = await check(project({ [MD_FILE]: MD }))
  assert.deepEqual([missing.code, missing.found], [5, [`${MD_FILE}:2 error md-without-ts`]])
  assert.deepEqual(coded(missing.problems), ['2 md-without-ts SYNC_DRIFT'])
  assert.deepEqual(missing.cases[0]?.ts, null)

  const DRAFT = edit(MD, 'tags: [demo]', 'tags: [demo]\nstatus: draft')
  const draft = await check(project({ [MD_FILE]: DRAFT }))
  assert.deepEqual([draft.code, draft.found, draft.cases[0]?.state], [0, [], 'draft'])

  const translated = await check(project({ [MD_FILE]: DRAFT, [TS_FILE]: TS }))
  assert.deepEqual(translated.found, [`${TS_FILE}:1 error unlocked`])
})

test('a test.case without a md is an error at the test.case', async () => {
  const orphan = as('DEMO-404', TS)

  const { code, cases, found, problems } = await check(synced({ 'tests/orphan.test.ts': orphan }))

  assert.deepEqual([code, found], [5, ['tests/orphan.test.ts:5 error ts-without-md']])
  assert.deepEqual(coded(problems), ['5 ts-without-md SYNC_DRIFT'])
  assert.deepEqual(
    cases.map(({ id, md, ts }) => [id, md, ts]),
    [
      [ID, MD_FILE, TS_FILE],
      ['DEMO-404', null, 'tests/orphan.test.ts'],
    ],
  )
})

test('the test.case binds a ts, and not its name: any .test.ts or .spec.ts under testDir, at any depth', async () => {
  const dir = project({
    [MD_FILE]: MD,
    'tests/deep/er/anything.spec.ts': LOCKED,
    // Not a test file, so not read: it would be a second ts of the case
    'tests/helpers.ts': LOCKED,
  })

  const { code, cases } = await check(dir)

  assert.equal(code, 0)
  assert.deepEqual(
    cases.map(({ id, ts, state }) => [id, ts, state]),
    [[ID, 'tests/deep/er/anything.spec.ts', 'synced']],
  )
})

test('a case in two ts is an error at each test.case, and so is a second test.case in one ts', async () => {
  const twice = await check(synced({ 'tests/again.spec.ts': LOCKED }))
  assert.deepEqual(twice.found, [
    `${TS_FILE}:6 error one-ts-per-case`,
    'tests/again.spec.ts:6 error one-ts-per-case',
  ])
  assert.deepEqual(twice.problems[0]?.code, 'SYNC_DRIFT')

  const two = `${LOCKED}test.case('DEMO-002', async ({ step }) => {})\n`
  const both = await check(
    project({ [MD_FILE]: MD, 'cases/DEMO-002.md': as('DEMO-002', MD), [TS_FILE]: two }),
  )
  assert.deepEqual(
    both.found.filter((problem) => problem.endsWith(' one-case-per-ts')),
    [
      `${TS_FILE}:6 error one-case-per-ts`,
      `${TS_FILE}:${lineOf(two, 'DEMO-002')} error one-case-per-ts`,
    ],
  )
})

/** A project for Android and one for iOS, which may each have a ts of their own */
const TWO = ['android-emu', 'ios-sim']
const OWN = `tests/${ID}.ios-sim.test.ts`

test("a project's own ts, <id>.<project>.test.ts beside the shared one, is checked and locked as a ts of its own, and each project runs its own or the shared one", async () => {
  const both = await check(project({ [MD_FILE]: MD, [TS_FILE]: LOCKED, [OWN]: LOCKED }, false, TWO))
  assert.equal(both.code, 0)
  assert.deepEqual(both.found, [])
  assert.equal(both.cases[0]?.ts, TS_FILE)
  assert.deepEqual(both.cases[0]?.projects, {
    'android-emu': { ts: TS_FILE, state: 'synced' },
    'ios-sim': { ts: OWN, state: 'synced' },
  })

  // A project's own alone, and the md runs the case there alone
  const alone = await check(
    project(
      { [MD_FILE]: edit(MD, 'tags: [demo]', 'tags: [demo]\ndevices: [ios-sim]'), [OWN]: LOCKED },
      false,
      TWO,
    ),
  )
  assert.deepEqual(alone.found, [])
  assert.deepEqual(alone.cases[0]?.projects, { 'ios-sim': { ts: OWN, state: 'synced' } })

  // An unlocked own ts is its project's to say, and the other project's ts stays synced
  const unlocked = await check(project({ [MD_FILE]: MD, [TS_FILE]: LOCKED, [OWN]: TS }, false, TWO))
  assert.deepEqual(unlocked.found, [`${OWN}:1 error unlocked`])
  assert.deepEqual(unlocked.cases[0]?.projects, {
    'android-emu': { ts: TS_FILE, state: 'synced' },
    'ios-sim': { ts: OWN, state: 'unlocked' },
  })
})

test('a md that changed is behind both locks, each said at its line with the ts whose lock it is', async () => {
  const md = edit(MD, '详情页显示 "Alpha"', '详情页显示 "Beta"')
  const { found, problems, cases } = await check(
    project({ [MD_FILE]: md, [TS_FILE]: LOCKED, [OWN]: LOCKED }, false, TWO),
  )
  const line = lineOf(md, '"Beta"') - 1
  assert.deepEqual(found, [
    `${MD_FILE}:${line} error lock-drift`,
    `${MD_FILE}:${line} error lock-drift`,
  ])
  assert.deepEqual(
    problems.map(({ message }) => message.replace(/^.*?(?= \(the lock)/, '')),
    [` (the lock of ${OWN})`, ` (the lock of ${TS_FILE})`],
  )
  assert.deepEqual(cases[0]?.projects, {
    'android-emu': { ts: TS_FILE, state: 'stale' },
    'ios-sim': { ts: OWN, state: 'stale' },
  })
})

test('a project the case runs on with neither the shared ts nor its own is md-without-ts, which names the project and the files it may have', async () => {
  const { found, problems, cases } = await check(
    project({ [MD_FILE]: MD, [OWN]: LOCKED }, false, TWO),
  )
  assert.deepEqual(found, [`${MD_FILE}:2 error md-without-ts`])
  assert.match(problems[0]!.message, /android-emu has no ts of DEMO-001/)
  assert.match(
    problems[0]!.message,
    /tests\/DEMO-001\.test\.ts.*tests\/DEMO-001\.android-emu\.test\.ts/,
  )
  assert.equal(problems[0]!.project, 'android-emu')
  assert.deepEqual(cases[0]?.projects, {
    'android-emu': { ts: null, state: 'invalid' },
    'ios-sim': { ts: OWN, state: 'synced' },
  })
})

test("a project's own ts is ts-project where its project is no project, does not run the case, or it is not beside the shared one", async () => {
  // A name that reads as the case's and a project that is not one
  const typo = await check(
    project(
      { [MD_FILE]: MD, [TS_FILE]: LOCKED, [`tests/${ID}.ios-simm.test.ts`]: LOCKED },
      false,
      TWO,
    ),
  )
  assert.deepEqual(typo.found, [`tests/${ID}.ios-simm.test.ts:6 error ts-project`])
  assert.match(typo.problems[0]!.message, /ios-simm is not a project.*android-emu, ios-sim/)

  const off = await check(
    project(
      {
        [MD_FILE]: edit(MD, 'tags: [demo]', 'tags: [demo]\ndevices: [android-emu]'),
        [TS_FILE]: LOCKED,
        [OWN]: LOCKED,
      },
      false,
      TWO,
    ),
  )
  assert.deepEqual(off.found, [`${OWN}:6 error ts-project`])
  assert.match(
    off.problems[0]!.message,
    /ios-sim does not run DEMO-001: its md's devices names android-emu/,
  )

  const apart = `tests/ios/${ID}.ios-sim.test.ts`
  const away = await check(
    project({ [MD_FILE]: MD, [TS_FILE]: LOCKED, [apart]: LOCKED }, false, TWO),
  )
  assert.deepEqual(away.found, [`${apart}:6 error ts-project`])
  assert.match(away.problems[0]!.message, new RegExp(`name this one ${OWN.replaceAll('.', '\\.')}`))
})

test("a file named as a project's own ts is its case's alone: one of another case, beside a shared ts of another case, or of no case at all is ts-project, as the config leaves the shared one out of that project whatever it declares", async () => {
  const other = (id: string, devices = '') =>
    as(id, devices === '' ? MD : edit(MD, 'tags: [demo]', `tags: [demo]\ndevices: [${devices}]`))
  // DEMO-002's own ts for ios-sim, named as DEMO-001's
  const named = await check(
    project(
      {
        [MD_FILE]: MD,
        [TS_FILE]: LOCKED,
        'cases/DEMO-002.md': other('DEMO-002', 'ios-sim'),
        [OWN]: as('DEMO-002', LOCKED),
      },
      false,
      TWO,
    ),
  )
  assert.deepEqual(named.found, [`${OWN}:6 error ts-project`])
  assert.match(
    named.problems[0]!.message,
    /ios-sim's own ts of DEMO-002 is DEMO-002\.ios-sim\.test\.ts/,
  )

  // DEMO-001's own ts beside a shared one of DEMO-002's
  const beside = await check(
    project(
      {
        [MD_FILE]: MD,
        'cases/DEMO-002.md': other('DEMO-002'),
        [TS_FILE]: as('DEMO-002', LOCKED),
        [OWN]: LOCKED,
      },
      false,
      TWO,
    ),
  )
  assert.deepEqual(
    beside.found.filter((problem) => problem.endsWith('ts-project')),
    [`${OWN}:6 error ts-project`],
  )
  assert.match(
    beside.problems.find(({ rule }) => rule === 'ts-project')!.message,
    /declares DEMO-002/,
  )

  // A file of ios-sim's own name that declares no case
  const none = await check(
    project(
      { [MD_FILE]: MD, [TS_FILE]: LOCKED, [OWN]: "import { test } from 'turtle-use'\n" },
      false,
      TWO,
    ),
  )
  assert.deepEqual(none.found, [`${OWN}:1 error ts-project`])
  assert.equal(none.code, 5)
})

test('a project with no ts of the case is never synced: draft for a draft md, invalid otherwise', async () => {
  const draft = edit(MD, 'tags: [demo]', 'tags: [demo]\nstatus: draft')
  const { cases } = await check(project({ [MD_FILE]: draft, [OWN]: LOCKED }, false, TWO))
  assert.deepEqual(cases[0]?.projects, {
    'android-emu': { ts: null, state: 'draft' },
    'ios-sim': { ts: OWN, state: 'synced' },
  })
})

test("two of a project's own ts of one case are one-ts-per-case, as two shared ones are", async () => {
  const { found } = await check(
    project(
      { [MD_FILE]: MD, [OWN]: LOCKED, [`tests/again.ios-sim.test.ts`]: LOCKED, [TS_FILE]: LOCKED },
      false,
      TWO,
    ),
  )
  assert.deepEqual(
    found.filter((problem) => problem.endsWith('one-ts-per-case')),
    [`${OWN}:6 error one-ts-per-case`, 'tests/again.ios-sim.test.ts:6 error one-ts-per-case'],
  )
})

test('--accept locks the shared ts and each own one of the case', async () => {
  const dir = project({ [MD_FILE]: MD, [TS_FILE]: TS, [OWN]: TS }, false, TWO)
  const { code } = await turtle(dir, 'sync', '--accept', ID)
  assert.equal(code, 0)
  assert.equal(read(dir), LOCKED)
  assert.equal(read(dir, OWN), LOCKED)
  assert.equal((await check(dir)).code, 0)
})

/** Step 3 of TS, its lines whole */
const STEP_3 = [
  '  await step(3, async () => {',
  "    await screen.getByTestId('list').swipe('up')",
  '  })',
  '',
].join('\n')

test('step calls are the md steps, each once, in order, written as numbers: STEP_MISMATCH at the call', async () => {
  const missing = edit(LOCKED, STEP_3, '')
  const extra = edit(LOCKED, '})\n', `${STEP_3.replace('step(3', 'step(4')}})\n`)
  const swapped = edit(edit(LOCKED, 'step(1,', 'step(X,'), 'step(2,', 'step(1,').replace(
    'step(X,',
    'step(2,',
  )
  const again = edit(LOCKED, 'step(3,', 'step(1,')
  const computed = edit(LOCKED, 'step(3,', 'step(1 + 2,')
  for (const [ts, expected] of [
    [missing, [`6 step-calls STEP_MISMATCH`]],
    [extra, [`${lineOf(extra, 'step(4')} step-calls STEP_MISMATCH`]],
    [swapped, [`${lineOf(swapped, 'step(1,')} step-calls STEP_MISMATCH`]],
    [
      again,
      [`6 step-calls STEP_MISMATCH`, `${lineOf(again, 'swipe') - 1} step-calls STEP_MISMATCH`],
    ],
    [
      computed,
      [`6 step-calls STEP_MISMATCH`, `${lineOf(computed, 'step(1 + 2')} step-calls STEP_MISMATCH`],
    ],
  ] as const) {
    const { code, problems } = await check(project({ [MD_FILE]: MD, [TS_FILE]: ts }))

    assert.equal(code, 5)
    assert.deepEqual(coded(problems.filter(({ rule }) => rule === 'step-calls')), expected, ts)
  }
  // What each says, at the test.case for the step not called
  const { problems } = await check(project({ [MD_FILE]: MD, [TS_FILE]: missing }))
  assert.deepEqual(
    problems.map(({ message }) => message),
    ['no step(3) for step 3 of the md: 向上滑动列表'],
  )
})

test('a step whose md has an expect calls expect itself: SYNC_DRIFT at the step without one', async () => {
  const STEP_2_EXPECTS = [
    "    await expect(screen.getByTestId('title')).toHaveText('Alpha')",
    '    await expect(net!.request(ALPHA)).toHaveStatus(200)',
    '',
  ].join('\n')
  const none = edit(LOCKED, STEP_2_EXPECTS, '')
  const helper = edit(
    edit(LOCKED, STEP_2_EXPECTS, '    await seesAlpha(screen)\n'),
    '\nconst ALPHA',
    "\nconst seesAlpha = (screen) => expect(screen.getByTestId('title')).toHaveText('Alpha')\nconst ALPHA",
  )
  for (const ts of [none, helper]) {
    const { code, problems } = await check(project({ [MD_FILE]: MD, [TS_FILE]: ts }))

    assert.equal(code, 5)
    assert.deepEqual(coded(problems), [`${lineOf(ts, 'step(2,')} direct-expect SYNC_DRIFT`])
    assert.deepEqual(
      problems.map(({ message }) => message),
      ['step(2) calls no expect of its own, and the md expects: 详情页显示 "Alpha"'],
    )
  }
  // expect.soft is an expect; step 3 expects nothing, and calls nothing
  const soft = edit(
    LOCKED,
    STEP_2_EXPECTS,
    "    await expect.soft(screen.getByText('Alpha')).toBeVisible()\n",
  )
  assert.deepEqual((await check(project({ [MD_FILE]: MD, [TS_FILE]: soft }))).found, [])
})

test('a ts without a lock is SYNC_UNLOCKED at its first line, and turtle sync fails with SYNC_UNLOCKED when that is all', async () => {
  const dir = project({ [MD_FILE]: MD, [TS_FILE]: TS })

  assert.deepEqual(await turtle(dir, 'sync', '--check'), {
    code: 5,
    out: '',
    err: [
      `${ID}: unlocked`,
      `${TS_FILE}:1: error no lock on the first line: turtle sync --accept ${ID} writes it, once the case passes [unlocked]`,
      'SYNC_UNLOCKED: 1 case, 1 error, 0 warnings',
      '',
    ].join('\n'),
  })
  const { error } = await check(dir)
  assert.deepEqual([error.code, error.message], ['SYNC_UNLOCKED', '1 case, 1 error, 0 warnings'])
  assert.deepEqual(error.data.cases[0].problems, [
    {
      file: TS_FILE,
      line: 1,
      level: 'error',
      rule: 'unlocked',
      code: 'SYNC_UNLOCKED',
      message: `no lock on the first line: turtle sync --accept ${ID} writes it, once the case passes`,
    },
  ])

  // With any other error, it fails with SYNC_DRIFT
  const other = project({
    [MD_FILE]: MD,
    [TS_FILE]: TS,
    'tests/orphan.test.ts': as('DEMO-404', TS),
  })
  assert.deepEqual([(await check(other)).error.code, (await check(other)).code], ['SYNC_DRIFT', 5])
})

test('a lock that disagrees with the md is SYNC_DRIFT at each md line that changed, with its text now', async () => {
  for (const [md, line, message] of [
    [
      edit(MD, '详情页显示 "Alpha"', '详情页显示 "Beta"'),
      13,
      'step 2 changed since the lock: 点 "Alpha"; expect: 详情页显示 "Beta"',
    ],
    [
      edit(MD, '- 账号已登录', '- 账号已登录，有两张照片'),
      7,
      'the context changed since the lock: network: scenarios/demo.scenario.json; ' +
        'preconditions: - 账号已登录，有两张照片; network expectations: - 发出 GET /items/alpha',
    ],
    [
      edit(MD, '- 发出 GET /items/alpha', '- 没有请求'),
      7,
      'the context changed since the lock: network: scenarios/demo.scenario.json; ' +
        'preconditions: - 账号已登录; network expectations: - 没有请求',
    ],
  ] as const) {
    const { code, problems } = await check(project({ [MD_FILE]: md, [TS_FILE]: LOCKED }))

    assert.equal(code, 5)
    assert.deepEqual(problems, [
      { file: MD_FILE, line, level: 'error', rule: 'lock-drift', code: 'SYNC_DRIFT', message },
    ])
  }
  // A lock copied from another case is that case's
  const other = await check(
    synced({ [TS_FILE]: LOCKED.replace(`turtle-lock: ${ID}`, 'turtle-lock: DEMO-009') }),
  )
  assert.deepEqual(
    other.problems.map(({ file, line, rule, message }) => [file, line, rule, message]),
    [[TS_FILE, 1, 'lock-drift', `the lock is DEMO-009's, and this ts declares ${ID}`]],
  )
})

test('changing the title, tags, status or devices of the md keeps the lock (AC 10)', async () => {
  const relabeled = edit(
    edit(MD, 'title: 合成用例', 'title: 换了标题的合成用例'),
    'tags: [demo]',
    'tags: [demo, p0]\nstatus: draft\ndevices: [android-emu]',
  )

  const { code, found, cases } = await check(project({ [MD_FILE]: relabeled, [TS_FILE]: LOCKED }))

  assert.deepEqual([code, found, cases[0]?.state], [0, [], 'synced'])
})

test('a network file that is not there is SYNC_DRIFT at network:', async () => {
  const md = edit(MD, 'scenarios/demo.scenario.json', 'scenarios/missing.json')

  const { code, problems } = await check(
    project({ [MD_FILE]: md, [TS_FILE]: `${lockOf(md)}\n${TS}` }),
  )

  assert.equal(code, 5)
  assert.deepEqual(
    problems.filter(({ level }) => level === 'error'),
    [
      {
        file: MD_FILE,
        line: 5,
        level: 'error',
        rule: 'network-file',
        code: 'SYNC_DRIFT',
        message:
          'the network file scenarios/missing.json does not exist: ' +
          'the path is relative to the directory of turtle.config.ts',
      },
    ],
  )
})

test('a net key matches a scenario rule as tunnel matches keys, and one in no rule nor recording is a warning', async () => {
  // ts key, rule key, whether the rule takes it
  for (const [key, rule, taken] of [
    ['GET:api.example.test/items/alpha', 'GET:api.example.test/items/alpha', true],
    ['GET:api.example.test/items/alpha', 'GET:api.example.test/items/*', true],
    ['GET:api.example.test/items/alpha/photos', 'GET:api.example.test/items/*', true],
    ['GET:api.example.test/items/*', 'GET:api.example.test/items/alpha', true],
    ['GET:api.example.test/items/alpha', 'GET:/items/alpha', true],
    ['GET:api.example.test/items/alpha', 'GET:*.example.test/items/alpha', true],
    ['get:API.example.test/items/alpha', 'GET:api.example.test/items/alpha', true],
    ['POST:api.example.test/items/alpha', 'GET:api.example.test/items/*', false],
    ['GET:other.test/items/alpha', 'GET:api.example.test/items/*', false],
    ['GET:api.example.test/Items/alpha', 'GET:api.example.test/items/*', false],
  ] as const) {
    const dir = synced({
      'scenarios/demo.scenario.json': scenario(rule),
      [TS_FILE]: edit(LOCKED, 'GET:api.example.test/items/alpha', key),
    })

    const { code, problems } = await check(dir)

    assert.equal(code, 0, key)
    assert.deepEqual(
      problems,
      taken
        ? []
        : [
            {
              file: TS_FILE,
              line: lineOf(LOCKED, 'net!.request(ALPHA)'),
              level: 'warning',
              rule: 'net-key',
              message: `net key ${key} is in neither the scenario nor the recordings`,
            },
          ],
      `${key} ${rule}`,
    )
  }
})

/** An admin URL nothing answers on: a port that was free a moment ago */
async function closedUrl(): Promise<string> {
  const server = createServer().listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const { port } = server.address() as { port: number }
  await new Promise((resolve) => server.close(resolve))
  return `http://127.0.0.1:${port}`
}

test("a net key outside the scenario is looked up in the recordings of the config's session; with no tunnel, one warning says they were not", async (t) => {
  setLogSink(() => {})
  // Its CA, a directory of this test's own: a tunnel-use that keeps one CA a machine signs with
  // that one otherwise, the user's own (ca-management)
  const tunnel = await startTunnel({
    proxyHost: '127.0.0.1',
    caDir: caDirectory(),
  })
  t.after(() => tunnel.stop())
  const RECORDED = 'GET:api.example.test/users/me'
  await tunnel.setRule({ key: RECORDED, mode: 'json', json_response: { id: 1 } })
  await tunnel.check('GET', 'http://api.example.test/users/me')
  const { last_seq } = await tunnel.listRequests({})
  await tunnel.importRecordings([await tunnel.getRequest(last_seq)], { session: 'acct_a' })
  await tunnel.deleteRule(RECORDED)
  const ts = edit(LOCKED, 'GET:api.example.test/items/alpha', RECORDED)
  const { adminUrl } = tunnel

  const recorded = await check(synced({ [TS_FILE]: ts }, { adminUrl, session: 'acct_a' }))
  assert.deepEqual([recorded.code, recorded.found], [0, []])

  const elsewhere = await check(synced({ [TS_FILE]: ts }, { adminUrl, session: 'acct_b' }))
  assert.deepEqual(elsewhere.found, [`${TS_FILE}:14 warning net-key`])

  // Two cases with a key outside their scenario, and one warning for the run
  const nowhere = await closedUrl()
  const unanswered = await check(
    synced(
      {
        [TS_FILE]: ts,
        'cases/DEMO-002.md': as('DEMO-002', MD),
        'tests/DEMO-002.test.ts': as('DEMO-002', ts),
      },
      { adminUrl: nowhere },
    ),
  )
  assert.deepEqual([unanswered.code, unanswered.found], [0, [`${TS_FILE}:14 warning net-key`]])
  assert.deepEqual(
    unanswered.problems.map(({ message }) => message),
    [
      `no tunnel answers at ${nowhere}: the recordings were not checked for the net keys outside the scenario`,
    ],
  )
})

test('a step whose only assertion is expect.ai, and an agent.act no tier 0 expect checks, are warnings: neither stops the case, and the case stays synced', async () => {
  const ai = edit(
    edit(
      LOCKED,
      "    await expect(screen.getByTestId('title')).toHaveText('Home')",
      "    await expect.ai('the home page shows a photo')",
    ),
    "    await screen.getByText('Alpha').tap()",
    "    await agent.act('open Alpha')",
  )
  const acted = edit(
    edit(ai, '({ app, screen, step, net })', '({ app, screen, step, net, agent })'),
    '    await expect(net!.request(ALPHA)).toHaveStatus(200)\n',
    "    await expect(net!.request(ALPHA)).toHaveStatus(200)\n    await agent.act('go back')\n",
  )
  const { code, found, problems, cases } = await check(project({ [MD_FILE]: MD, [TS_FILE]: acted }))

  assert.equal(code, 0)
  assert.equal(cases[0]?.state, 'synced')
  assert.deepEqual(found, [`${TS_FILE}:7 warning ai-only`, `${TS_FILE}:15 warning act-unchecked`])
  assert.deepEqual(
    problems.map(({ message }) => message),
    [
      "step(1)'s only assertion is expect.ai: assert what a tier 0 matcher can as well, and leave expect.ai what it cannot",
      'agent.act() with no tier 0 expect after it in its step: check what it did, a state or the request it sent',
    ],
  )
})

test('an await outside every step is a warning, since --to-step does not stop it; building locators and except() are not', async () => {
  const early = edit(
    LOCKED,
    '  await step(1, async () => {\n    await app.launch()\n',
    '  await app.launch()\n  await step(1, async () => {\n',
  )
  const before = await check(project({ [MD_FILE]: MD, [TS_FILE]: early }))
  assert.deepEqual([before.code, before.found], [0, [`${TS_FILE}:7 warning outside-step`]])
  assert.deepEqual(
    before.problems.map(({ message }) => message),
    ['an await outside every step: --to-step does not stop it'],
  )

  const quiet = edit(
    LOCKED,
    'async ({ app, screen, step, net }) => {\n',
    "async ({ app, screen, step, net, interrupts }) => {\n  interrupts.except('popup-a')\n  const title = screen.getByTestId('title')\n",
  )
  assert.deepEqual((await check(project({ [MD_FILE]: MD, [TS_FILE]: quiet }))).found, [])
})

test('a ts that does not parse is SYNC_DRIFT at the line Babel names, and binds no case', async () => {
  const broken = edit(LOCKED, 'await app.launch()', 'await app.launch())')

  const { code, cases, problems } = await check(project({ [MD_FILE]: MD, [TS_FILE]: broken }))

  assert.equal(code, 5)
  assert.deepEqual(
    cases.map(({ id, md, ts, state, problems }) => [
      id,
      md,
      ts,
      state,
      problems.map(({ rule }) => rule),
    ]),
    [
      [ID, MD_FILE, null, 'invalid', ['md-without-ts']],
      [null, null, TS_FILE, 'invalid', ['ts-parse']],
    ],
  )
  assert.deepEqual(problems[1], {
    file: TS_FILE,
    line: lineOf(broken, 'launch())'),
    level: 'error',
    rule: 'ts-parse',
    code: 'SYNC_DRIFT',
    message: 'the ts does not parse: Missing semicolon.',
  })
})

test('--accept <id> on a ts that does not parse and names the id in quotes says so at its line, as --check does, and writes nothing', async () => {
  for (const quoted of [`'${ID}'`, `"${ID}"`, `\`${ID}\``]) {
    const broken = edit(edit(TS, `'${ID}'`, quoted), 'await app.launch()', 'await app.launch())')
    const dir = project({ [MD_FILE]: MD, [TS_FILE]: broken })

    const { code, err } = await turtle(dir, 'sync', '--accept', ID)

    assert.equal(code, 5, quoted)
    assert.ok(
      err.includes(
        `${TS_FILE}:${lineOf(broken, 'launch())')}: error the ts does not parse: Missing semicolon. [ts-parse]\n`,
      ),
      err,
    )
    assert.equal(read(dir), broken)
  }
})

test('--accept <id> passes over a ts that does not parse and does not name the id: --check reports it all the same', async () => {
  const other = 'tests/DEMO-002.test.ts'
  const dir = project({
    [MD_FILE]: MD,
    [TS_FILE]: TS,
    'cases/DEMO-002.md': as('DEMO-002', MD),
    // DEMO-001 unquoted, as a comment may name it
    [other]: `// after ${ID}\n${edit(as('DEMO-002', TS), 'await app.launch()', 'await app.launch())')}`,
  })

  assert.deepEqual(await turtle(dir, 'sync', '--accept', ID), {
    code: 0,
    out: '1 case, 0 errors, 0 warnings, 1 lock written\n',
    err: '',
  })
  assert.equal(read(dir), LOCKED)
  const { code, found } = await check(dir)
  assert.equal(code, 5)
  assert.ok(
    found.includes(`${other}:${lineOf(read(dir, other), 'launch())')} error ts-parse`),
    found.join('\n'),
  )
})

test('turtle sync --check without --json names each case that is not synced by its state, and no synced one (iter-1)', async () => {
  const dir = project({
    [MD_FILE]: MD,
    [TS_FILE]: LOCKED,
    'cases/DEMO-002.md': as('DEMO-002', MD),
    'tests/DEMO-002.test.ts': as('DEMO-002', TS),
    'cases/DEMO-003.md': as('DEMO-003', edit(MD, 'tags: [demo]', 'tags: [demo]\nstatus: draft')),
    'cases/DEMO-004.md': as('DEMO-004', edit(MD, '向上滑动列表', '向下滑动列表')),
    'tests/DEMO-004.test.ts': `${lockOf(as('DEMO-004', MD), 'DEMO-004')}\n${as('DEMO-004', TS)}`,
  })

  const { code, err } = await turtle(dir, 'sync', '--check')

  assert.equal(code, 5)
  const states = err.split('\n').filter((line) => /^DEMO-\d+: /.test(line))
  assert.deepEqual(states, ['DEMO-002: unlocked', 'DEMO-003: draft', 'DEMO-004: stale'])
})

test('a project with no case yet has nothing out of sync: --check and --accept exit 0, as lint does', async () => {
  const dir = project({})

  assert.deepEqual(await turtle(dir, 'sync', '--check'), {
    code: 0,
    out: '0 cases, 0 errors, 0 warnings\n',
    err: '',
  })
  assert.deepEqual(await turtle(dir, 'sync', '--accept'), {
    code: 0,
    out: '0 cases, 0 errors, 0 warnings, 0 locks written\n',
    err: '',
  })
})

test('turtle sync --check catches the three drifts, each at its step, and --accept locks none of them that breaks the structure (AC 9)', async () => {
  // A step taken out of the md, and the one after it renumbered
  const fewer = synced({
    [MD_FILE]: edit(edit(MD, '2. 点 "Alpha"\n   期望：详情页显示 "Alpha"\n', ''), '3. ', '2. '),
  })
  assert.deepEqual(await turtle(fewer, 'sync', '--check'), {
    code: 5,
    out: '',
    err: [
      `${ID}: stale`,
      `${MD_FILE}:10: error step 3 is gone from the md since the lock [lock-drift]`,
      `${MD_FILE}:13: error step 2 changed since the lock: 向上滑动列表 [lock-drift]`,
      `${TS_FILE}:16: error step(3): the md has no step 3, its steps are 1 to 2 [step-calls]`,
      'SYNC_DRIFT: 1 case, 3 errors, 0 warnings',
      '',
    ].join('\n'),
  })

  // A step's expect changed in the md
  const changed = synced({
    [MD_FILE]: edit(MD, '详情页显示 "Alpha"', '详情页显示 "Alpha" 和 "Beta"'),
  })
  assert.deepEqual(await turtle(changed, 'sync', '--check'), {
    code: 5,
    out: '',
    err: [
      `${ID}: stale`,
      `${MD_FILE}:13: error step 2 changed since the lock: 点 "Alpha"; expect: 详情页显示 "Alpha" 和 "Beta" [lock-drift]`,
      'SYNC_DRIFT: 1 case, 1 error, 0 warnings',
      '',
    ].join('\n'),
  })

  // An expect taken out of the ts: step 1's one
  const unchecked = synced({
    [TS_FILE]: edit(
      LOCKED,
      "    await expect(screen.getByTestId('title')).toHaveText('Home')\n",
      '',
    ),
  })
  assert.deepEqual(await turtle(unchecked, 'sync', '--check'), {
    code: 5,
    out: '',
    err: [
      `${ID}: invalid`,
      `${TS_FILE}:7: error step(1) calls no expect of its own, and the md expects: 标题是 "Home" [direct-expect]`,
      'SYNC_DRIFT: 1 case, 1 error, 0 warnings',
      '',
    ].join('\n'),
  })

  // The structure does not hold in two of them: --accept writes nothing
  for (const dir of [fewer, unchecked]) {
    const before = read(dir)
    const { code, err } = await turtle(dir, 'sync', '--accept')

    assert.equal(code, 5)
    assert.match(err, /\nSYNC_DRIFT: 1 case, \d errors?, 0 warnings; no lock written\n$/)
    assert.equal(read(dir), before)
  }
})

test('--check and --accept: one of them and not both, and only --accept takes an id', async () => {
  const dir = synced()

  for (const argv of [
    ['sync'],
    ['sync', '--check', '--accept'],
    ['sync', '--check', ID],
    ['sync', '--accept', ID, 'DEMO-002'],
  ]) {
    const { code, out, err } = await turtle(dir, ...argv)

    assert.deepEqual([code, out], [2, ''], argv.join(' '))
    assert.match(err, /^USAGE: sync /, argv.join(' '))
  }
})

test('--accept writes the lock as the first line, in place of the lock there or above the rest, and nothing else', async () => {
  const dir = project({ [MD_FILE]: MD, [TS_FILE]: TS })

  assert.deepEqual(await turtle(dir, 'sync', '--accept'), {
    code: 0,
    out: '1 case, 0 errors, 0 warnings, 1 lock written\n',
    err: '',
  })
  assert.equal(read(dir), LOCKED)

  // The md moved on: the lock is written again, in place
  const md = edit(MD, '详情页显示 "Alpha"', '详情页显示 "Beta"')
  writeFileSync(join(dir, MD_FILE), md)
  const { code, out } = await turtle(dir, 'sync', '--accept', '--json')
  assert.equal(code, 0)
  assert.deepEqual(JSON.parse(out).data, {
    cases: [
      {
        id: ID,
        md: MD_FILE,
        ts: TS_FILE,
        state: 'synced',
        projects: { 'android-emu': { ts: TS_FILE, state: 'synced' } },
        problems: [],
      },
    ],
    errors: 0,
    warnings: 0,
    locked: [ID],
  })
  assert.equal(read(dir), `${lockOf(md)}\n${TS}`)

  // Up to date, it is not written
  assert.equal(
    (await turtle(dir, 'sync', '--accept')).out,
    '1 case, 0 errors, 0 warnings, 0 locks written\n',
  )
  assert.equal((await turtle(dir, 'sync', '--check')).code, 0)
})

/** DEMO-001 unlocked and fine, and DEMO-002 unlocked and without its step 3 */
const twoCases = () =>
  project({
    [MD_FILE]: MD,
    [TS_FILE]: TS,
    'cases/DEMO-002.md': as('DEMO-002', MD),
    'tests/DEMO-002.test.ts': edit(as('DEMO-002', TS), STEP_3, ''),
  })

test('--accept <id> locks that case alone; an id with neither md nor ts is CASE_NOT_FOUND', async () => {
  const dir = twoCases()
  const other = read(dir, 'tests/DEMO-002.test.ts')

  assert.deepEqual(await turtle(dir, 'sync', '--accept', ID), {
    code: 0,
    out: '1 case, 0 errors, 0 warnings, 1 lock written\n',
    err: '',
  })
  assert.equal(read(dir), LOCKED)
  assert.equal(read(dir, 'tests/DEMO-002.test.ts'), other)

  assert.deepEqual(await turtle(dir, 'sync', '--accept', 'DEMO-002'), {
    code: 5,
    out: '',
    err: [
      'DEMO-002: invalid',
      'tests/DEMO-002.test.ts:1: error no lock on the first line: turtle sync --accept DEMO-002 writes it, once the case passes [unlocked]',
      'tests/DEMO-002.test.ts:5: error no step(3) for step 3 of the md: 向上滑动列表 [step-calls]',
      'SYNC_DRIFT: 1 case, 2 errors, 0 warnings; no lock written',
      '',
    ].join('\n'),
  })
  assert.equal(read(dir, 'tests/DEMO-002.test.ts'), other)

  const unknown = await turtle(dir, 'sync', '--accept', 'NOPE')
  assert.equal(unknown.code, 2)
  assert.match(unknown.err, /^CASE_NOT_FOUND: /)
})

test('--accept without an id locks every case or none: one structure that does not hold, and nothing is written', async () => {
  const dir = twoCases()

  const { code, err } = await turtle(dir, 'sync', '--accept')

  assert.equal(code, 5)
  assert.equal(
    err,
    [
      `${ID}: unlocked`,
      'DEMO-002: invalid',
      `${TS_FILE}:1: error no lock on the first line: turtle sync --accept ${ID} writes it, once the case passes [unlocked]`,
      'tests/DEMO-002.test.ts:1: error no lock on the first line: turtle sync --accept DEMO-002 writes it, once the case passes [unlocked]',
      'tests/DEMO-002.test.ts:5: error no step(3) for step 3 of the md: 向上滑动列表 [step-calls]',
      'SYNC_DRIFT: 2 cases, 3 errors, 0 warnings; no lock written',
      '',
    ].join('\n'),
  )
  assert.equal(read(dir), TS)

  // A warning does not stand in the way
  const warned = project({
    [MD_FILE]: MD,
    [TS_FILE]: edit(
      TS,
      '  await step(1, async () => {\n    await app.launch()\n',
      '  await app.launch()\n  await step(1, async () => {\n',
    ),
    'cases/DEMO-002.md': as('DEMO-002', MD),
    'tests/DEMO-002.test.ts': as('DEMO-002', TS),
  })
  const accepted = await turtle(warned, 'sync', '--accept')
  assert.deepEqual(accepted, {
    code: 0,
    out: [
      `${TS_FILE}:6: warning an await outside every step: --to-step does not stop it [outside-step]`,
      '2 cases, 0 errors, 1 warning, 2 locks written',
      '',
    ].join('\n'),
    err: '',
  })
})

test('syncStates gives each case its state, which tells turtle run whose ts is behind its md (AC 11), and its ts, which an md not translated yet has none of', async () => {
  const dir = project({
    'cases/SYNCED.md': as('SYNCED', MD),
    'tests/SYNCED.test.ts': as('SYNCED', LOCKED),
    'cases/STALE.md': as('STALE', edit(MD, '详情页显示 "Alpha"', '详情页显示 "Beta"')),
    'tests/STALE.test.ts': as('STALE', LOCKED),
    'cases/UNLOCKED.md': as('UNLOCKED', MD),
    'tests/UNLOCKED.test.ts': as('UNLOCKED', TS),
    'cases/INVALID.md': as('INVALID', MD),
    'tests/INVALID.test.ts': as('INVALID', edit(LOCKED, STEP_3, '')),
    'cases/DRAFT.md': as('DRAFT', edit(MD, 'tags: [demo]', 'tags: [demo]\nstatus: draft')),
    'cases/BARE.md': as('BARE', MD),
  })

  const ts = (id: string) => `tests/${id}.test.ts`
  // The one project runs the one ts
  const state = (value: string, file: string | null) => ({
    state: value,
    ts: file,
    projects: { 'android-emu': { ts: file, state: value } },
  })
  assert.deepEqual(
    await syncStates(dir),
    new Map([
      ['BARE', state('invalid', null)],
      ['DRAFT', state('draft', null)],
      ['INVALID', state('invalid', ts('INVALID'))],
      ['STALE', state('stale', ts('STALE'))],
      ['SYNCED', state('synced', ts('SYNCED'))],
      ['UNLOCKED', state('unlocked', ts('UNLOCKED'))],
    ]),
  )
})
