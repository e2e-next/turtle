// agent.act in the step under way: the replay cache on a fake device, and live runs by fake
// executors, node scripts that do what a headless agent's session calls would leave: act lines in
// the session's transcript, a stop in session.json, and a result in $TURTLE_OUT.
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { agentAct, cacheKey, readCache, writeRecord } from '../../src/ai/act.ts'
import { AI_MARGIN, type AiStep, inStep, noteSoftFailure } from '../../src/ai/step.ts'
import { parseCase } from '../../src/case/load.ts'
import { wrap } from '../../src/engine/mobilewright.ts'
import { TurtleError } from '../../src/errors.ts'
import type { ActNote, Entry } from '../../src/evidence.ts'
import { fakeDevice, node, screenOf } from '../support/fake-driver.ts'

const MD = parseCase(`---
id: DEMO-002
title: 合成用例
---
## 前置
- 账号已登录

## 步骤
1. 打开会话设置
2. 关掉 Smart Replies 的开关
   期望：请求发出
`)

const GOAL = 'turn the Smart Replies switch off'

/** A screen with the switch, which no testID of its own would reach in the App */
const SETTINGS = screenOf(
  node({ identifier: 'com.example:id/switch', isChecked: true, clickable: true } as never),
)

/** An act line, as turtle act writes one in the session's transcript */
const TAP = {
  action: 'tap',
  locator: [{ testId: 'switch' }],
  code: "await screen.getByTestId('switch').tap()",
}

/** An executor that leaves these act lines in its session, stops it as the guards would, and
 *  answers this, as a headless agent driving the session would */
const executing = ({
  acts = [TAP],
  stopped,
  answer,
  hang = false,
}: {
  acts?: object[]
  stopped?: string
  answer?: object
  hang?: boolean
}) => `
  import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
  import { join } from 'node:path'
  const prompt = readFileSync(0, 'utf8')
  const dir = join(process.cwd(), '.turtle', 'sessions', process.env.TURTLE_SESSION)
  if (!prompt.includes(process.env.TURTLE_SESSION)) throw new Error('the prompt names no session')
  for (const act of ${JSON.stringify(acts)}) {
    appendFileSync(join(dir, 'transcript.jsonl'), JSON.stringify({ op: 'act', ok: true, act }) + '\\n')
  }
  ${stopped === undefined ? '' : `const file = join(dir, 'session.json'); const s = JSON.parse(readFileSync(file, 'utf8')); s.executor.stopped = '${stopped}'; writeFileSync(file, JSON.stringify(s))`}
  ${answer === undefined ? '' : `writeFileSync(process.env.TURTLE_OUT, JSON.stringify(${JSON.stringify(answer)}))`}
  ${hang ? 'setInterval(() => {}, 1000)' : ''}
`

/** Step 2 of DEMO-002 on a fake device, with this executor, or none */
async function stepOf(
  script: string | null,
  timeoutMs = 10_000,
  { project, platform }: Pick<AiStep, 'project' | 'platform'> = {
    project: 'android-emu',
    platform: 'android',
  },
) {
  const root = mkdtempSync(join(tmpdir(), 'turtle-act-'))
  writeFileSync(join(root, 'executor.mjs'), script ?? '')
  const { driver, device } = await fakeDevice(...Array(30).fill(SETTINGS))
  const { screen, hook } = wrap({ device })
  const logged: Entry[] = []
  const extended: number[] = []
  const step: AiStep = {
    id: 'DEMO-002',
    project,
    platform,
    md: MD,
    n: 2,
    root,
    runDir: root,
    dir: join(root, 'runs', 'DEMO-002', 'android-emu'),
    ...(script !== null && {
      executor: {
        name: 'command',
        command: [process.execPath, join(root, 'executor.mjs')],
        budget: { actions: 15, timeoutMs },
        env: {},
      },
    }),
    screen,
    hook,
    sources: { hook, logs: async () => '', screenshot: () => screen.screenshot() },
    startedAt: Date.now(),
    log: (entry) => void logged.push(entry),
    heldByAi: () => {},
    counts: { ai: 0, act: 0 },
    target: async () => ({
      project: 'android-emu',
      device: {
        id: 'Pixel_8_API_35',
        platform: 'android',
        type: 'emulator',
        serial: 'emulator-5554',
      },
      app: { bundleId: 'com.example.app', snapshots: join(root, '.turtle', 'snapshots') },
      interrupts: null,
    }),
    extendTimeout: (ms) => void extended.push(ms),
    versions: { app: '2.12.0', turtle: 'abc123' },
    pending: [],
  }
  const notes = () => logged.map((entry) => ('act' in entry ? entry.act : undefined))
  const calls = () =>
    existsSync(join(root, 'ai-calls.jsonl'))
      ? readFileSync(join(root, 'ai-calls.jsonl'), 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line))
      : []
  return { step, root, driver, logged, notes, calls, extended }
}

const failsWith = (code: string, reason?: string) => (error: unknown) => {
  assert.ok(error instanceof TurtleError, String(error))
  assert.equal(error.code, code)
  if (reason !== undefined) assert.equal((error.data as { reason: string }).reason, reason)
  return true
}

test('the cache key is the step, the how manyth act of the step, the goal, the format and the project: another goal is another act, and another project acts on its own', () => {
  const key = cacheKey(4, 1, GOAL, 'android-emu')
  assert.match(key, /^s4\.1\.[0-9a-f]{12}\.v1@android-emu$/)
  assert.equal(cacheKey(4, 1, GOAL, 'android-emu'), key)
  assert.notEqual(cacheKey(4, 2, GOAL, 'android-emu'), key)
  assert.notEqual(cacheKey(4, 1, `${GOAL}.`, 'android-emu'), key)
  assert.notEqual(cacheKey(4, 1, GOAL, 'ios-sim'), key)
  // A key from before projects, which every cache was settled on Android under
  assert.match(cacheKey(4, 1, GOAL), /^s4\.1\.[0-9a-f]{12}\.v1$/)
})

test("a key from before projects is replayed on an Android project, and not on an iOS one, whose act is its own: a hit settles nothing, a live act settles the project's key", async () => {
  const record = {
    goal: GOAL,
    actions: [TAP as never],
    settledAt: '2026-11-11T00:00:00.000Z',
    app: '2.12.0',
    turtle: 'abc123',
  }
  const android = await stepOf(null)
  writeRecord(android.root, 'DEMO-002', cacheKey(2, 1, GOAL), record)
  await inStep(android.step, () => agentAct(GOAL))
  assert.deepEqual(android.notes(), [{ goal: GOAL, cache: 'hit', actions: [TAP.code] }])
  assert.deepEqual(Object.keys(readCache(android.root, 'DEMO-002').entries), [cacheKey(2, 1, GOAL)])

  const ios = { project: 'ios-sim', platform: 'ios' } as const
  const none = await stepOf(null, 10_000, ios)
  writeRecord(none.root, 'DEMO-002', cacheKey(2, 1, GOAL), record)
  writeRecord(none.root, 'DEMO-002', cacheKey(2, 1, GOAL, 'android-emu'), record)
  await inStep(none.step, () => assert.rejects(agentAct(GOAL), failsWith('NO_EXECUTOR')))

  const live = await stepOf(executing({ answer: { status: 'done', summary: 'ok' } }), 10_000, ios)
  writeRecord(live.root, 'DEMO-002', cacheKey(2, 1, GOAL), record)
  await inStep(live.step, () => agentAct(GOAL))
  assert.deepEqual(Object.keys(readCache(live.root, 'DEMO-002').entries).sort(), [
    cacheKey(2, 1, GOAL),
    cacheKey(2, 1, GOAL, 'ios-sim'),
  ])
})

test('a live act opens a session of its own, gives the executor the goal, the step and its budget, extends the case by the budget, and leaves its task directory: prompt, screenshots, transcript, output, result', async () => {
  const at = await stepOf(executing({ answer: { status: 'done', summary: 'turned it off' } }))

  await inStep(at.step, () => agentAct(GOAL))

  assert.deepEqual(at.extended, [10_000 + AI_MARGIN])
  const dir = join(at.step.dir, 'step-2', 'act-1')
  assert.deepEqual(readdirSync(dir).sort(), [
    'command.stderr.log',
    'command.stdout.log',
    'end.png',
    'prompt.md',
    'result.json',
    'start.png',
    'transcript.jsonl',
  ])
  const prompt = readFileSync(join(dir, 'prompt.md'), 'utf8')
  assert.match(prompt, new RegExp(`^${GOAL}$`, 'm'))
  assert.match(prompt, /case DEMO-002 合成用例, step 2: "关掉 Smart Replies 的开关"/)
  assert.match(prompt, /: 请求发出/)
  assert.match(prompt, /You have 15 actions at most/)
  const sessions = readdirSync(join(at.root, '.turtle', 'sessions'))
  assert.equal(sessions.length, 1)
  assert.match(prompt, new RegExp(`npx turtle observe -s ${sessions[0]}`))
  const session = JSON.parse(
    readFileSync(join(at.root, '.turtle', 'sessions', sessions[0]!, 'session.json'), 'utf8'),
  )
  assert.notEqual(session.closedAt, null)
  assert.deepEqual(at.notes(), [
    {
      goal: GOAL,
      cache: 'live',
      actions: [TAP.code],
      status: 'done',
      summary: 'turned it off',
      dir: join('step-2', 'act-1'),
    } satisfies ActNote,
  ])
  assert.deepEqual(
    at.calls().map(({ kind, cache, outcome, exitCode }) => [kind, cache, outcome, exitCode]),
    [['act', 'live', 'done', 0]],
  )
})

test("the executor's actions are its platform's: on iOS no press BACK and no back, which iOS has not, and how to go back there instead (ios-ai-triage)", async () => {
  const promptOf = async (at: Awaited<ReturnType<typeof stepOf>>) => {
    await inStep(at.step, () => agentAct(GOAL))
    return readFileSync(join(at.step.dir, 'step-2', 'act-1', 'prompt.md'), 'utf8')
  }
  const done = executing({ answer: { status: 'done', summary: 'ok' } })
  const android = await promptOf(await stepOf(done))
  assert.match(android, /`press BACK\|HOME\|ENTER`, `back`: one action/)
  const ios = await promptOf(await stepOf(done, 10_000, { project: 'ios-sim', platform: 'ios' }))
  assert.doesNotMatch(ios, /BACK\||`back`/)
  assert.match(ios, /`press HOME\|ENTER` \(iOS has no BACK: go back by the page's back button/)
})

test('what a live act did is settled in act-cache/<id>.json once its step passes, with the App and turtle that did it; a step that fails settles nothing', async () => {
  const done = executing({ answer: { status: 'done', summary: 'ok' } })
  const failing = await stepOf(done)
  await assert.rejects(
    inStep(failing.step, async () => {
      await agentAct(GOAL)
      throw new Error('the check after it failed')
    }),
    /the check after it failed/,
  )
  assert.ok(!existsSync(join(failing.root, 'act-cache')))

  const passing = await stepOf(done)
  await inStep(passing.step, () => agentAct(GOAL))
  const { entries } = readCache(passing.root, 'DEMO-002')
  const record = entries[cacheKey(2, 1, GOAL, 'android-emu')]
  assert.deepEqual(
    { ...record, settledAt: undefined },
    {
      goal: GOAL,
      actions: [TAP],
      settledAt: undefined,
      app: '2.12.0',
      turtle: 'abc123',
    },
  )
})

test('a cached act replays through the façade and calls no executor, even with none in the config: cache hit', async () => {
  const at = await stepOf(null)
  writeRecord(at.root, 'DEMO-002', cacheKey(2, 1, GOAL), {
    goal: GOAL,
    actions: [TAP as never],
    settledAt: '2026-11-11T00:00:00.000Z',
    app: '2.12.0',
    turtle: 'abc123',
  })

  await inStep(at.step, () => agentAct(GOAL))

  assert.deepEqual(
    at.driver.calls.filter(([call]) => call === 'tap'),
    [['tap', 50, 20]],
  )
  assert.deepEqual(at.notes(), [{ goal: GOAL, cache: 'hit', actions: [TAP.code] }])
  assert.deepEqual(
    at.calls().map(({ cache, outcome }) => [cache, outcome]),
    [['hit', 'done']],
  )
  assert.ok(!existsSync(join(at.root, '.turtle', 'sessions')))
})

test('a cached act whose element is gone is stale, and goes live; with no executor that is NO_EXECUTOR, which says the cache no longer fits', async () => {
  const gone = {
    goal: GOAL,
    actions: [{ ...TAP, locator: [{ testId: 'gone' }] } as never],
    settledAt: '2026-11-11T00:00:00.000Z',
    app: null,
    turtle: null,
  }
  const none = await stepOf(null)
  writeRecord(none.root, 'DEMO-002', cacheKey(2, 1, GOAL), gone)
  await inStep(none.step, () =>
    assert.rejects(agentAct(GOAL), (error: unknown) => {
      assert.ok(failsWith('NO_EXECUTOR')(error))
      assert.match((error as Error).message, /no longer fit the screen/)
      const { hint } = error as TurtleError
      assert.match(hint!, /copy one from turtle's package, assets\/templates\/ai-claude\.txt/)
      assert.match(hint!, /ai-codex\.txt\. turtle init writes one only into a config it creates$/)
      return true
    }),
  )

  const live = await stepOf(executing({ answer: { status: 'done', summary: 'ok' } }))
  writeRecord(live.root, 'DEMO-002', cacheKey(2, 1, GOAL), gone)
  await inStep(live.step, () => agentAct(GOAL))
  assert.equal(live.notes()[0]?.cache, 'stale')
  assert.deepEqual(
    readCache(live.root, 'DEMO-002').entries[cacheKey(2, 1, GOAL, 'android-emu')]?.actions,
    [TAP],
  )
})

test('an executor that says it is blocked, or that the guards stopped, or past its time, is ACT_FAILED with the reason, exit 1, logged with what it did; nothing is settled', async () => {
  const cases: [string, string, number?][] = [
    [executing({ answer: { status: 'blocked', summary: 'no such switch' } }), 'blocked'],
    [executing({ stopped: 'budget', answer: { status: 'done', summary: 'x' } }), 'budget'],
    [executing({ stopped: 'loop' }), 'loop'],
    [executing({ hang: true }), 'timeout', 500],
  ]
  for (const [script, reason, timeoutMs] of cases) {
    const at = await stepOf(script, timeoutMs)
    await assert.rejects(
      inStep(at.step, () => agentAct(GOAL)),
      failsWith('ACT_FAILED', reason),
    )
    assert.equal(at.notes()[0]?.status, reason, reason)
    assert.deepEqual(at.notes()[0]?.actions, [TAP.code], reason)
    assert.equal(at.calls()[0]?.outcome, reason)
    assert.ok(!existsSync(join(at.root, 'act-cache')), reason)
  }
  const blocked = await stepOf(
    executing({ answer: { status: 'blocked', summary: 'no such switch' } }),
  )
  await assert.rejects(
    inStep(blocked.step, () => agentAct(GOAL)),
    (error: unknown) => {
      assert.equal(
        (error as Error).message,
        `agent.act('${GOAL}'): the executor could not do it: no such switch`,
      )
      return true
    },
  )
})

test('an executor whose command does not start, or that writes no result, is NO_EXECUTOR, exit 2', async () => {
  const silent = await stepOf('process.exit(0)')
  await assert.rejects(
    inStep(silent.step, () => agentAct(GOAL)),
    failsWith('NO_EXECUTOR'),
  )

  const missing = await stepOf('')
  missing.step.executor!.command = ['turtle-no-such-agent']
  await assert.rejects(
    inStep(missing.step, () => agentAct(GOAL)),
    (error: unknown) => {
      assert.ok(failsWith('NO_EXECUTOR')(error))
      assert.match((error as Error).message, /did not start/)
      return true
    },
  )
})

test('agent.act takes a budget of its own over the config: the executor is told, and the case extended by it', async () => {
  const at = await stepOf(executing({ answer: { status: 'done', summary: 'ok' } }))
  await inStep(at.step, () => agentAct(GOAL, { budget: { actions: 3, timeoutMs: 60_000 } }))
  assert.deepEqual(at.extended, [60_000 + AI_MARGIN])
  const prompt = readFileSync(join(at.step.dir, 'step-2', 'act-1', 'prompt.md'), 'utf8')
  assert.match(prompt, /You have 3 actions at most/)
})

test("the executor's session is closed whatever fails after it opened: a screenshot the device does not give, say; the error is the device's", async () => {
  const at = await stepOf(executing({ answer: { status: 'done', summary: 'ok' } }))
  at.step.screen.screenshot = async () => {
    throw new Error('device offline')
  }
  await assert.rejects(
    inStep(at.step, () => agentAct(GOAL)),
    /device offline/,
  )
  const [id] = readdirSync(join(at.root, '.turtle', 'sessions'))
  const session = JSON.parse(
    readFileSync(join(at.root, '.turtle', 'sessions', id!, 'session.json'), 'utf8'),
  )
  assert.notEqual(session.closedAt, null)
})

test('a step that failed softly after its agent.act settles nothing in the cache: it did not pass', async () => {
  const at = await stepOf(executing({ answer: { status: 'done', summary: 'ok' } }))
  await inStep(at.step, async () => {
    await agentAct(GOAL)
    noteSoftFailure()
  })
  assert.ok(!existsSync(join(at.root, 'act-cache')))
})

test('an executor whose session has more acts than its budget, as a guard rolled back would let through, is ACT_FAILED, budget, all the same', async () => {
  const at = await stepOf(
    executing({ acts: [TAP, TAP, TAP], answer: { status: 'done', summary: 'ok' } }),
  )
  at.step.executor!.budget.actions = 2
  await assert.rejects(
    inStep(at.step, () => agentAct(GOAL)),
    failsWith('ACT_FAILED', 'budget'),
  )
})

test("what the executor typed is redacted wherever turtle writes it down, the act's note, ACT_FAILED's data and the transcript it copies; the cache keeps it, as the ts would", async () => {
  const FILL = {
    action: 'fill',
    locator: [{ testId: 'password' }],
    text: 'hunter2',
    code: "await screen.getByTestId('password').fill('hunter2')",
  }
  const blocked = await stepOf(
    executing({ acts: [FILL], answer: { status: 'blocked', summary: 'no login button' } }),
  )
  await assert.rejects(
    inStep(blocked.step, () => agentAct(GOAL)),
    (error: unknown) => {
      assert.deepEqual(
        (error as TurtleError).data && (error as { data: { actions: string[] } }).data.actions,
        ["await screen.getByTestId('password').fill('[REDACTED]')"],
      )
      return true
    },
  )
  assert.deepEqual(blocked.notes()[0]?.actions, [
    "await screen.getByTestId('password').fill('[REDACTED]')",
  ])
  const copied = readFileSync(join(blocked.step.dir, 'step-2', 'act-1', 'transcript.jsonl'), 'utf8')
  assert.doesNotMatch(copied, /hunter2/)

  const done = await stepOf(executing({ acts: [FILL], answer: { status: 'done', summary: 'ok' } }))
  await inStep(done.step, () => agentAct(GOAL))
  assert.doesNotMatch(JSON.stringify(done.notes()), /hunter2/)
  assert.deepEqual(
    readCache(done.root, 'DEMO-002').entries[cacheKey(2, 1, GOAL, 'android-emu')]?.actions,
    [FILL],
  )
})

test('a cache file that does not parse, a merge left in it say, is CONFIG_INVALID, which names it', async () => {
  const root = mkdtempSync(join(tmpdir(), 'turtle-act-cache-'))
  mkdirSync(join(root, 'act-cache'))
  writeFileSync(join(root, 'act-cache', 'DEMO-002.json'), '<<<<<<< HEAD\n{}\n')
  assert.throws(
    () => readCache(root, 'DEMO-002'),
    (error: unknown) => {
      assert.ok(failsWith('CONFIG_INVALID')(error))
      assert.match((error as Error).message, /act-cache\/DEMO-002\.json/)
      return true
    },
  )
})

test("what the executor typed is taken out, word for word, of its command's logs, its summary and ACT_FAILED's message, where Codex writes each command it runs", async () => {
  const FILL = {
    action: 'fill',
    locator: [{ testId: 'password' }],
    text: 'hunter2',
    code: "await screen.getByTestId('password').fill('hunter2')",
  }
  const script = executing({
    acts: [FILL],
    answer: { status: 'blocked', summary: 'typed hunter2, then found no login button' },
  }).replace(
    "const prompt = readFileSync(0, 'utf8')",
    "const prompt = readFileSync(0, 'utf8')\n  console.error('exec npx turtle act -s x fill e3 \"hunter2\"')\n  console.log('hunter2')",
  )
  const at = await stepOf(script)
  await assert.rejects(
    inStep(at.step, () => agentAct(GOAL)),
    (error: unknown) => {
      assert.doesNotMatch((error as Error).message, /hunter2/)
      assert.doesNotMatch(JSON.stringify((error as TurtleError).data), /hunter2/)
      return true
    },
  )
  const dir = join(at.step.dir, 'step-2', 'act-1')
  for (const file of ['command.stderr.log', 'command.stdout.log', 'transcript.jsonl']) {
    const text = readFileSync(join(dir, file), 'utf8')
    assert.doesNotMatch(text, /hunter2/, file)
  }
  assert.match(readFileSync(join(dir, 'command.stderr.log'), 'utf8'), /fill e3 "\[REDACTED\]"/)
  assert.doesNotMatch(JSON.stringify(at.notes()), /hunter2/)
})

test("the transcript the evidence copies keeps the session's id and what is no secret: only what was typed, and tokens, go", async () => {
  const at = await stepOf(executing({ answer: { status: 'done', summary: 'ok' } }))
  await inStep(at.step, () => agentAct(GOAL))
  const [id] = readdirSync(join(at.root, '.turtle', 'sessions'))
  const lines = readFileSync(join(at.step.dir, 'step-2', 'act-1', 'transcript.jsonl'), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
  const open = lines.find(({ op }) => op === 'open')
  assert.equal(open.session, id)
  assert.equal(lines.find(({ op }) => op === 'act').act.code, TAP.code)
})

test('a cache file that parses as something else than a cache, {} or null as a merge may leave, is CONFIG_INVALID as well', () => {
  for (const content of ['{}', 'null', '{"entries": []}']) {
    const root = mkdtempSync(join(tmpdir(), 'turtle-act-cache-'))
    mkdirSync(join(root, 'act-cache'))
    writeFileSync(join(root, 'act-cache', 'DEMO-002.json'), content)
    assert.throws(() => readCache(root, 'DEMO-002'), failsWith('CONFIG_INVALID'), content)
  }
})
