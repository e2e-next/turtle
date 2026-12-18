// turtle explain on a run made by hand and fake commands, node scripts that answer as a headless
// agent would: what the command is given, the network evidence slimmed, how its answer's places are
// checked, how a command that fails ends, and an explanation under way. The evidence is invented,
// of Pond's checkout.
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Writable } from 'node:stream'
import { test } from 'node:test'
import { checkAnswer, explain, type Explained, slimNet } from '../../src/ai/explain.ts'
import type { AiCall } from '../../src/ai/command.ts'
import { parseCase } from '../../src/case/load.ts'
import { main } from '../../src/cli.ts'
import { TurtleError } from '../../src/errors.ts'

/** A pid no process has */
const GONE = 999_999_999

const RUN = '2026-11-10T08-00-00'
const DIR = 'DEMO-001/android-emu'

const MD = [
  '---',
  'id: DEMO-001',
  'title: Checkout opens the address form',
  '---',
  '## Steps',
  '1. Tap "Cart" in the bottom bar',
  '   Expect: the title is "Cart"',
  '2. Tap "Checkout"',
  '   Expect: the title is "Delivery address"',
  '',
].join('\n')

/** The same case in Chinese: what turtle writes where no explanation came is in the md's language */
const MD_ZH = [
  '---',
  'id: DEMO-001',
  'title: 结算打开地址表单',
  '---',
  '## 步骤',
  '1. 点底栏的 "Cart"',
  '   期望：标题是 "Cart"',
  '2. 点 "Checkout"',
  '   期望：标题是 "Delivery address"',
  '',
].join('\n')

/** A text tree from its lines, each numbered #n in order as toText() does */
const tree = (...lines: string[]): string =>
  `${lines.map((line, i) => line.replace(/^(\s*)/, `$1#n${i + 1} `)).join('\n')}\n`

/** A line of net.jsonl: an exchange as turtle keeps it */
const exchange = (
  seq: number,
  path: string,
  status: number,
  response: { type?: string; body: unknown; encoding?: string },
  request: { type?: string; body: unknown } = { body: null },
) => ({
  seq,
  request: {
    method: request.body === null ? 'GET' : 'POST',
    host: 'api.example.test',
    path,
    query: {},
    url: path,
    headers: request.type === undefined ? {} : { 'content-type': request.type },
    body: request.body,
    body_encoding: request.body === null ? null : 'json',
  },
  response: {
    status,
    headers: response.type === undefined ? {} : { 'content-type': response.type },
    body: response.body,
    body_encoding: response.encoding ?? 'json',
  },
  matched_by: null,
  mode: 'passthrough',
  unmatched: false,
})

const NET = [
  exchange(11, '/cart', 200, { type: 'application/json', body: { items: 3 } }),
  exchange(12, '/checkout', 503, {
    type: 'application/json; charset=utf-8',
    body: { error: 'checkout is paused' },
  }),
]

/** A project with turtle.config.ts as far as turtle explain reads it, a case md, and a run whose
 *  one case failed in step 2, with its evidence. `judge` is the command, none for no judge */
function project(
  { judge, md = MD }: { judge?: string[]; md?: string | null } = {},
  failure: object = {},
): { cwd: string; runDir: string; caseDir: string } {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'turtle-explain-')))
  const runs = join(cwd, 'runs')
  const cases = join(cwd, 'cases')
  mkdirSync(cases)
  if (md !== null) writeFileSync(join(cases, 'DEMO-001.md'), md)
  writeFileSync(join(cwd, 'package.json'), '{ "type": "module" }\n')
  const turtle = {
    runs,
    cases,
    ...(judge !== undefined && {
      judge: { mode: 'command', command: judge, timeoutMs: 120_000, env: {} },
    }),
  }
  writeFileSync(
    join(cwd, 'turtle.config.ts'),
    `export default ${JSON.stringify({ metadata: { turtle } })}\n`,
  )
  const runDir = join(runs, RUN)
  const caseDir = join(runDir, DIR)
  const step = join(caseDir, 'step-2')
  mkdirSync(step, { recursive: true })
  const failed = {
    step: 2,
    code: 'ASSERTION_FAILED',
    message: "expect(getByText('Delivery address')).toBeVisible() failed",
    action: 'Tap "Checkout"',
    expect: 'the title is "Delivery address"',
    triage: { category: 'test', reason: 'a rule of triage', patch: null },
    ...failure,
  }
  const entry = (id: string, more: object) => ({
    id,
    title: 'Checkout opens the address form',
    project: 'android-emu',
    device: 'emulator-5554',
    file: `tests/${id}.test.ts`,
    result: 'passed',
    status: 'passed',
    durationMs: 9_000,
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
  writeFileSync(
    join(runDir, 'run.json'),
    JSON.stringify({
      runDir,
      devices: { 'android-emu': { id: 'emulator-5554', platform: 'android' } },
      cases: [
        entry('DEMO-001', { result: 'failed', status: 'failed', failure: failed }),
        entry('DEMO-002', {}),
        entry('DEMO-003', {
          result: 'failed',
          status: 'failed',
          failure: { ...failed, step: null },
        }),
      ],
    }),
  )
  const { steps, ctxHash } = parseCase(MD)
  const lock = Object.fromEntries([
    ['ctx', ctxHash],
    ...steps.map(({ hash }, i) => [`s${i + 1}`, hash]),
  ])
  writeFileSync(join(caseDir, 'case.json'), JSON.stringify({ id: 'DEMO-001', lock }))
  writeFileSync(
    join(step, 'action.log'),
    '2. Tap "Checkout"\n' +
      "  0.00s  0.40s ok    getByText('Checkout').tap()\n" +
      "  0.40s  5.00s fail  expect(getByText('Delivery address')).toBeVisible()\n" +
      'step 2: 5.400s\n',
  )
  writeFileSync(
    join(step, 'tree.before.txt'),
    tree('frame', '  textview "Cart"', '  button "Checkout"'),
  )
  writeFileSync(
    join(step, 'tree.after.txt'),
    tree('frame', '  textview "Cart"', '  button "Checkout"', '  textview "Something went wrong"'),
  )
  writeFileSync(join(step, 'screenshot.png'), 'not a picture, but named one')
  writeFileSync(join(step, 'logs.txt'), 'I/Pond: checkout tapped\nW/Pond: checkout 503\n')
  writeFileSync(join(step, 'net.jsonl'), NET.map((one) => `${JSON.stringify(one)}\n`).join(''))
  return { cwd, runDir, caseDir }
}

/** A fake command: node running the script `name`, which `body` is the rest of, with the task's
 *  places in its environment */
function agent(cwd: string, body: string, name = 'agent'): string[] {
  const script = join(cwd, `${name}.mjs`)
  writeFileSync(
    script,
    `import { readFileSync, writeFileSync } from 'node:fs'\nconst out = process.env.TURTLE_OUT\n${body}\n`,
  )
  return [process.execPath, script]
}

/** An answer whose evidence is `refs` */
const answer = (...refs: string[]) => ({
  cause: 'The server answered the checkout with 503, and the address form never opened',
  category: 'environment',
  evidence: refs.map((ref) => ({ ref, says: `what ${ref} says` })),
  next: 'Start the checkout of the server again, and run the case again',
})

const GOOD = answer(
  'net:12',
  'tree.after:#n4',
  'tree.before:#n2',
  'action.log:3',
  'action.log:2-3',
  'logs.txt:2',
  'case.md:8-9',
  'screenshot',
)

const writes = (value: unknown) => `writeFileSync(out, ${JSON.stringify(JSON.stringify(value))})`

const readExplained = (caseDir: string) =>
  JSON.parse(readFileSync(join(caseDir, 'explain.json'), 'utf8')) as Explained

/** explain() on the project's run and its failed case, with the judge it has */
function explainIn(
  { cwd, runDir }: { cwd: string; runDir: string },
  command: string[],
  more: { dir?: string; timeoutMs?: number } = {},
) {
  return explain({
    runDir,
    dir: more.dir ?? DIR,
    judge: { command, env: {} },
    project: cwd,
    cases: join(cwd, 'cases'),
    ...(more.timeoutMs !== undefined && { timeoutMs: more.timeoutMs }),
  })
}

test('net.jsonl is slimmed for the command: a body that is binary, by its encoding or its content-type, or over 16 KB, is a line that says what it was; a small one of text, JSON, XML or a form stays as it is, and so does a line that is no JSON', () => {
  const big = { list: 'x'.repeat(17_000) }
  const lines = [
    exchange(1, '/images/7', 200, {
      type: 'image/jpeg',
      body: 'AAAA'.repeat(512),
      encoding: 'base64',
    }),
    exchange(2, '/export', 200, {
      type: 'application/zip',
      body: 'PK\u0003\u0004 not text',
      encoding: 'text',
    }),
    exchange(3, '/feed', 200, { type: 'application/json', body: big }),
    exchange(
      4,
      '/upload',
      201,
      { body: { id: 4 } },
      { type: 'text/plain', body: 'y'.repeat(16_385) },
    ),
    exchange(5, '/me', 200, { type: 'application/json', body: { name: 'Nora' } }),
    exchange(
      6,
      '/login',
      200,
      { type: 'text/html', body: '<p>ok</p>', encoding: 'text' },
      {
        type: 'application/x-www-form-urlencoded',
        body: 'user=u01',
      },
    ),
    exchange(7, '/feed.xml', 200, {
      type: 'application/rss+xml',
      body: '<rss/>',
      encoding: 'text',
    }),
    exchange(8, '/ping', 204, { body: null, encoding: 'text' }),
    exchange(9, '/edge', 200, { type: 'text/plain', body: 'z'.repeat(16_384), encoding: 'text' }),
    exchange(10, '/blob', 200, { body: 'AAAA', encoding: 'base64' }),
  ]
  const text = `${lines.map((one) => JSON.stringify(one)).join('\n')}\nnot json\n`
  const slim = slimNet(text).split('\n')
  assert.equal(slim.length, lines.length + 2)
  assert.equal(slim.at(-2), 'not json')
  assert.equal(slim.at(-1), '')
  const got = slim.slice(0, -2).map((line) => JSON.parse(line) as (typeof lines)[number])
  const bodies = got.map(({ request, response }) => [request.body, response.body])
  assert.deepEqual(bodies, [
    [null, '[turtle: 2.0 KB image/jpeg 未给出]'],
    [null, '[turtle: 13 B application/zip 未给出]'],
    [null, '[turtle: 16.6 KB application/json 未给出]'],
    ['[turtle: 16.0 KB text/plain 未给出]', { id: 4 }],
    [null, { name: 'Nora' }],
    ['user=u01', '<p>ok</p>'],
    [null, '<rss/>'],
    [null, null],
    [null, 'z'.repeat(16_384)],
    [null, '[turtle: 4 B 未知类型 未给出]'],
  ])
  // Nothing else of an exchange changes
  assert.deepEqual({ ...got[0]!, response: null }, { ...lines[0]!, response: null })
  assert.equal(got[0]!.response.status, 200)
})

test("the command is given the failure, the case's md, the evidence of the step it failed in with net.jsonl slimmed, and the prompt; not triage's classification. Its answer, each place it cites checked, is explain.json's, done, and the call is in the run's ai-calls.jsonl", async () => {
  const at = project()
  const command = agent(
    at.cwd,
    `const dir = process.env.TURTLE_TASK_DIR\n` +
      `const prompt = readFileSync(0, 'utf8')\n` +
      `writeFileSync(dir + '/seen.json', JSON.stringify({ prompt, argv: process.argv.slice(2) }))\n` +
      writes(GOOD),
  )
  const explained = await explainIn(at, [...command, '{taskDir}', '{out}'])

  const task = join(at.caseDir, 'explain')
  assert.deepEqual(readdirSync(task).sort(), [
    'action.log',
    'answer.json',
    'case.md',
    'command.stderr.log',
    'command.stdout.log',
    'failure.json',
    'logs.txt',
    'net.jsonl',
    'prompt.md',
    'screenshot.png',
    'seen.json',
    'tree.after.txt',
    'tree.before.txt',
  ])
  assert.deepEqual(JSON.parse(readFileSync(join(task, 'failure.json'), 'utf8')), {
    step: 2,
    code: 'ASSERTION_FAILED',
    message: "expect(getByText('Delivery address')).toBeVisible() failed",
    expect: 'the title is "Delivery address"',
  })
  assert.equal(readFileSync(join(task, 'case.md'), 'utf8'), MD)
  const step = join(at.caseDir, 'step-2')
  for (const file of ['action.log', 'tree.before.txt', 'tree.after.txt', 'logs.txt']) {
    assert.equal(readFileSync(join(task, file), 'utf8'), readFileSync(join(step, file), 'utf8'))
  }
  assert.equal(
    readFileSync(join(task, 'net.jsonl'), 'utf8'),
    slimNet(readFileSync(join(step, 'net.jsonl'), 'utf8')),
  )
  const seen = JSON.parse(readFileSync(join(task, 'seen.json'), 'utf8')) as {
    prompt: string
    argv: string[]
  }
  assert.deepEqual(seen.argv, [task, join(task, 'answer.json')])
  assert.equal(seen.prompt, readFileSync(join(task, 'prompt.md'), 'utf8'))
  assert.match(seen.prompt, /DEMO-001 Checkout opens the address form/)
  assert.match(seen.prompt, /step 2: "Tap "Checkout""/)
  assert.ok(seen.prompt.includes(task))
  assert.ok(
    !/a rule of triage/.test(
      readdirSync(task)
        .map((f) => readFileSync(join(task, f), 'utf8'))
        .join(''),
    ),
  )

  assert.equal(explained.status, 'done')
  assert.deepEqual(explained.answer, GOOD)
  assert.equal(explained.prompt, 'explain-v1')
  assert.equal(explained.pid, undefined)
  assert.ok(Date.parse(explained.endedAt!) >= Date.parse(explained.startedAt))
  assert.deepEqual(readExplained(at.caseDir), explained)

  const calls = readFileSync(join(at.runDir, 'ai-calls.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as AiCall)
  assert.equal(calls.length, 1)
  const { ms, ...call } = calls[0]!
  assert.equal(typeof ms, 'number')
  assert.deepEqual(call, {
    kind: 'explain',
    case: 'DEMO-001',
    project: 'android-emu',
    step: 2,
    k: 1,
    exitCode: 0,
    outcome: 'done',
  })
  // The run is as it was
  assert.match(readFileSync(join(at.runDir, 'run.json'), 'utf8'), /a rule of triage/)
})

test("failure.json says mdChanged where the md is not what the run's case.json locked; a case with no md has no case.md, and nothing said of it", async () => {
  const changed = project({ md: MD.replace('Tap "Checkout"', 'Tap "Check out"') })
  await explainIn(changed, agent(changed.cwd, writes(GOOD)))
  const failure = (caseDir: string) =>
    JSON.parse(readFileSync(join(caseDir, 'explain', 'failure.json'), 'utf8')) as {
      mdChanged?: boolean
    }
  assert.equal(failure(changed.caseDir).mdChanged, true)

  const none = project({ md: null })
  const explained = await explainIn(none, agent(none.cwd, writes(answer('net:12'))))
  assert.equal(failure(none.caseDir).mdChanged, undefined)
  assert.ok(!existsSync(join(none.caseDir, 'explain', 'case.md')))
  assert.equal(explained.status, 'done')
})

test('each place an answer cites is checked against what the command was given: a seq of net.jsonl, a node of either tree, a line or lines of action.log, logs.txt or case.md, the screenshot. One that is not there, or of any other form, makes it inconclusive, which keeps no cause', async () => {
  const at = project()
  await explainIn(at, agent(at.cwd, writes(GOOD)))
  const task = join(at.caseDir, 'explain')
  assert.deepEqual(checkAnswer(GOOD, task), { answer: GOOD })

  for (const [ref, why] of [
    ['net:13', 'net:13'],
    ['tree.after:#n5', 'tree.after:#n5'],
    ['tree.before:#n4', 'tree.before:#n4'],
    ['action.log:5', 'action.log:5'],
    ['action.log:3-9', 'action.log:3-9'],
    ['action.log:0', 'action.log:0'],
    ['action.log:3-2', 'action.log:3-2'],
    ['logs.txt:3', 'logs.txt:3'],
    ['case.md:10', 'case.md:10'],
    ['#n4', '#n4'],
    ['shot:after', 'shot:after'],
    ['net.jsonl:1', 'net.jsonl:1'],
  ]) {
    assert.deepEqual(
      checkAnswer(answer('net:12', ref!), task, 'zh'),
      { why: `答案引用了证据里没有的：${why}` },
      ref,
    )
  }
  assert.deepEqual(checkAnswer(answer('net:99', 'screenshot', '#n1'), task, 'zh'), {
    why: '答案引用了证据里没有的：net:99、#n1',
  })

  const good = answer('net:12')
  for (const wrong of [
    null,
    'environment',
    { ...good, category: 'network' },
    { ...good, cause: '' },
    { ...good, next: undefined },
    { ...good, evidence: [] },
    { ...good, evidence: ['net:12'] },
    { ...good, evidence: [{ ref: 'net:12' }] },
  ]) {
    assert.deepEqual(
      checkAnswer(wrong, task, 'zh'),
      { why: '答案不是 { cause, category, evidence: [{ ref, says }], next } 的格式，或者没有出处' },
      JSON.stringify(wrong),
    )
  }

  // Without a case.md, a line of it is not there either; and with no md to tell, it is said in English
  const none = project({ md: null })
  await explainIn(none, agent(none.cwd, writes(GOOD)))
  const explained = readExplained(none.caseDir)
  assert.equal(explained.status, 'inconclusive')
  assert.equal(explained.reason, 'the answer cites what the evidence does not have: case.md:8-9')
  assert.equal(explained.answer, undefined)
})

test('a command that did not start, that took longer than it may, or that wrote no answer, is an error, which says to read its stderr; so is an answer that is no JSON', async () => {
  // Said in Chinese, as the md is
  const at = project({ md: MD_ZH })
  const cases: [string, string[], { timeoutMs?: number }, RegExp][] = [
    [
      'not started',
      ['/no/such/program-turtle'],
      {},
      /^judge 的命令没启动：.*，见 explain\/command\.stderr\.log$/,
    ],
    [
      'timed out',
      agent(at.cwd, 'setTimeout(() => {}, 60_000)', 'slow'),
      { timeoutMs: 300 },
      /^judge 的命令超过 0\.3 秒没答完，被停了，见 explain\/command\.stderr\.log$/,
    ],
    [
      'no answer',
      agent(at.cwd, "console.error('out of credits'); process.exit(3)", 'silent'),
      {},
      /^judge 的命令退出码 3，没写出答案，见 explain\/command\.stderr\.log$/,
    ],
    [
      'not json',
      agent(at.cwd, "writeFileSync(out, 'the cause is the server')", 'prose'),
      {},
      /^judge 的命令退出码 0，写出的答案不是 JSON，见 explain\/command\.stderr\.log$/,
    ],
  ]
  for (const [name, command, more, reason] of cases) {
    const explained = await explainIn(at, command, more)
    assert.equal(explained.status, 'error', name)
    assert.match(explained.reason ?? '', reason, name)
    assert.equal(explained.answer, undefined, name)
    assert.deepEqual(readExplained(at.caseDir), explained, name)
    if (name === 'no answer') {
      const said = readFileSync(join(at.caseDir, 'explain', 'command.stderr.log'), 'utf8')
      assert.equal(said, 'out of credits\n')
    }
  }
  const outcomes = readFileSync(join(at.runDir, 'ai-calls.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => (JSON.parse(line) as AiCall).outcome)
  assert.deepEqual(outcomes, ['unavailable', 'timeout', 'unavailable', 'unavailable'])
})

test("what turtle says where no explanation came is in the language of the case's md: English for one in English, Chinese for one in Chinese", async () => {
  const at = project()
  const stderr = ', see explain/command\\.stderr\\.log$'
  const cases: [string, string[], { timeoutMs?: number }, RegExp][] = [
    [
      'not started',
      ['/no/such/program-turtle'],
      {},
      new RegExp(`^the judge's command did not start: .*${stderr}`),
    ],
    [
      'timed out',
      agent(at.cwd, 'setTimeout(() => {}, 60_000)', 'slow'),
      { timeoutMs: 300 },
      new RegExp(`^the judge's command did not answer within 0\\.3 s and was stopped${stderr}`),
    ],
    [
      'no answer',
      agent(at.cwd, 'process.exit(3)', 'silent'),
      {},
      new RegExp(`^the judge's command exited with code 3 and wrote no answer${stderr}`),
    ],
    [
      'not json',
      agent(at.cwd, "writeFileSync(out, 'the cause is the server')", 'prose'),
      {},
      new RegExp(
        `^the judge's command exited with code 0 and wrote an answer that is no JSON${stderr}`,
      ),
    ],
    [
      'no answer of the form',
      agent(at.cwd, writes({ ...GOOD, cause: '' }), 'shapeless'),
      {},
      /^the answer is not \{ cause, category, evidence: \[\{ ref, says \}\], next \}, or cites nothing$/,
    ],
    [
      'cites what is not there',
      agent(at.cwd, writes(answer('net:99', 'screenshot', '#n1')), 'unfounded'),
      {},
      /^the answer cites what the evidence does not have: net:99, #n1$/,
    ],
  ]
  for (const [name, command, more, reason] of cases) {
    assert.match((await explainIn(at, command, more)).reason ?? '', reason, name)
  }

  const zh = project({ md: MD_ZH })
  const unfounded = agent(zh.cwd, writes(answer('net:99', '#n1')), 'unfounded')
  assert.equal((await explainIn(zh, unfounded)).reason, '答案引用了证据里没有的：net:99、#n1')
})

test('an explanation under way is not started again while its process is there; one whose process is gone was cut short, and starts again. explain.json says running, with the process, while it is under way', async () => {
  const at = project()
  const file = join(at.caseDir, 'explain.json')
  const running = {
    status: 'running',
    startedAt: '2026-11-10T09:00:00.000Z',
    pid: process.pid,
    prompt: 'explain-v1',
  }
  writeFileSync(file, JSON.stringify(running))
  await assert.rejects(
    explainIn(at, agent(at.cwd, writes(GOOD))),
    (error: TurtleError) =>
      error.code === 'USAGE' &&
      error.message.includes(`under way already, by process ${process.pid}`),
  )
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), running)

  writeFileSync(file, JSON.stringify({ ...running, pid: GONE }))
  const command = agent(
    at.cwd,
    `writeFileSync(process.env.TURTLE_TASK_DIR + '/during.json', readFileSync(${JSON.stringify(file)}))\n` +
      writes(GOOD),
  )
  const explained = await explainIn(at, command)
  assert.equal(explained.status, 'done')
  const during = JSON.parse(
    readFileSync(join(at.caseDir, 'explain', 'during.json'), 'utf8'),
  ) as Explained
  assert.equal(during.status, 'running')
  assert.equal(during.pid, process.pid)
  assert.equal(during.prompt, 'explain-v1')
  assert.equal(during.startedAt, explained.startedAt)
})

test('only a case of the run that failed in a step is explained: one the run does not have, one that passed, and one that failed outside every step are USAGE, and nothing is written', async () => {
  const at = project()
  const command = agent(at.cwd, writes(GOOD))
  for (const [dir, said] of [
    ['DEMO-009/android-emu', 'is no case of'],
    ['DEMO-002/android-emu', 'did not fail'],
    ['DEMO-003/android-emu', 'failed outside every step'],
    ['../DEMO-001/android-emu', 'is no case of'],
  ]) {
    await assert.rejects(
      explainIn(at, command, { dir }),
      (error: TurtleError) => error.code === 'USAGE' && error.message.includes(said!),
      dir,
    )
  }
  assert.ok(!existsSync(join(at.runDir, 'ai-calls.jsonl')))
})

async function cli(argv: string[], cwd: string) {
  let out = ''
  let err = ''
  const sink = (keep: (text: string) => void) =>
    new Writable({
      write(chunk, _encoding, callback) {
        keep(String(chunk))
        callback()
      },
    })
  const code = await main(
    argv,
    { stdout: sink((t) => (out += t)), stderr: sink((t) => (err += t)) },
    { cwd },
  )
  return { code, out, err }
}

test('turtle explain <run> --case <dir> runs it with the config’s judge, and says the cause, the category and the evidence, as an inference; --last takes the newest run', async () => {
  const at = project()
  // The config is read before the agent's script is there: it only names it
  const command = [process.execPath, join(at.cwd, 'agent.mjs')]
  writeFileSync(
    join(at.cwd, 'turtle.config.ts'),
    readFileSync(join(at.cwd, 'turtle.config.ts'), 'utf8').replace(
      '"cases":',
      `"judge":${JSON.stringify({ mode: 'command', command, timeoutMs: 120_000, env: {} })},"cases":`,
    ),
  )
  agent(at.cwd, writes(answer('net:12', 'tree.after:#n4')))

  const { code, out } = await cli(['explain', join('runs', RUN), '--case', DIR], at.cwd)
  assert.equal(code, 0)
  assert.equal(
    out,
    [
      `${DIR}: done, environment (the AI's inference: check its evidence)`,
      '  The server answered the checkout with 503, and the address form never opened',
      '  net:12  what net:12 says',
      '  tree.after:#n4  what tree.after:#n4 says',
      '  next: Start the checkout of the server again, and run the case again',
      `explain.json: ${join('runs', RUN, DIR, 'explain.json')}`,
      '',
    ].join('\n'),
  )
  const last = await cli(['explain', '--last', '--case', DIR, '--json'], at.cwd)
  assert.equal(last.code, 0)
  assert.equal((JSON.parse(last.out) as { data: Explained }).data.status, 'done')

  const usage = await cli(['explain', '--case', DIR], at.cwd)
  assert.equal(usage.code, 2)
  assert.match(usage.err, /^USAGE: turtle explain takes a run directory, or --last, and --case/m)
  const noCase = await cli(['explain', '--last'], at.cwd)
  assert.equal(noCase.code, 2)
  const passed = await cli(['explain', '--last', '--case', 'DEMO-002/android-emu'], at.cwd)
  assert.equal(passed.code, 2)
  assert.match(passed.err, /did not fail/)
})

test('turtle explain where the config has no judge says so, and exits 0 having done nothing', async () => {
  const at = project()
  const { code, out, err } = await cli(['explain', '--last', '--case', DIR], at.cwd)
  assert.equal(code, 0)
  assert.equal(err, '')
  assert.equal(
    out,
    "turtle.config.ts has no judge: turtle explain runs the judge's command, and there is none\n",
  )
  assert.ok(!existsSync(join(at.caseDir, 'explain.json')))
})

test('turtle explain whose command failed exits as expect.ai would: JUDGE_UNAVAILABLE, with explain.json written', async () => {
  const at = project()
  writeFileSync(
    join(at.cwd, 'turtle.config.ts'),
    readFileSync(join(at.cwd, 'turtle.config.ts'), 'utf8').replace(
      '"cases":',
      `"judge":${JSON.stringify({ mode: 'command', command: ['/no/such/program-turtle'], timeoutMs: 120_000, env: {} })},"cases":`,
    ),
  )
  const { code, err } = await cli(['explain', '--last', '--case', DIR], at.cwd)
  assert.equal(code, 2)
  assert.match(err, /^JUDGE_UNAVAILABLE: /m)
  assert.equal(readExplained(at.caseDir).status, 'error')
})
