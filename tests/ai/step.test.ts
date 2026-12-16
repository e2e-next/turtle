// expect.ai in the step under way: on a fake device, with fake judges, node scripts that answer as
// a headless agent would, and the step's log, its evidence and the run's ai-calls.jsonl as fakes.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { AI_MARGIN, type AiStep, expectAi, inStep } from '../../src/ai/step.ts'
import { parseCase } from '../../src/case/load.ts'
import { wrap } from '../../src/engine/mobilewright.ts'
import { TurtleError } from '../../src/errors.ts'
import type { Entry } from '../../src/evidence.ts'
import { fakeDevice, node, screenOf } from '../support/fake-driver.ts'

const MD = parseCase(`---
id: DEMO-001
title: 合成用例
---
## 前置
- 账号已登录

## 步骤
1. 点头像
   期望：头像是一只狗
2. 点返回
`)

const PHOTO = screenOf(
  node({ identifier: 'com.example:id/photo', type: 'android.widget.ImageView' }),
)

/** A judge that answers this verdict */
const judging = (verdict: string) => `
  import { readFileSync, writeFileSync } from 'node:fs'
  const prompt = readFileSync(0, 'utf8')
  writeFileSync(process.env.TURTLE_OUT, JSON.stringify({
    verdict: '${verdict}', confidence: 0.9, reason: prompt.includes('头像是一只狗') ? 'asked' : 'other',
    evidence: ['shot:after'],
  }))
`

/** Step `n` of DEMO-001 on a fake device with the PHOTO screen, judged by `script` */
async function stepOf(n: number, script: string | null) {
  const root = mkdtempSync(join(tmpdir(), 'turtle-ai-step-'))
  writeFileSync(join(root, 'judge.mjs'), script ?? '')
  const { device } = await fakeDevice(...Array(20).fill(PHOTO))
  const { screen, hook } = wrap({ device })
  const logged: Entry[] = []
  const extended: number[] = []
  let held = 0
  const step: AiStep = {
    id: 'DEMO-001',
    project: 'android-emu',
    platform: 'android',
    md: MD,
    n,
    root,
    runDir: root,
    dir: join(root, 'DEMO-001', 'android-emu'),
    ...(script !== null && {
      judge: {
        mode: 'command',
        command: [process.execPath, join(root, 'judge.mjs')],
        timeoutMs: 10_000,
        env: {},
      },
    }),
    screen,
    hook,
    sources: {
      hook,
      logs: async () => '',
      screenshot: () => screen.screenshot(),
    },
    startedAt: Date.now(),
    log: (entry) => void logged.push(entry),
    heldByAi: () => void (held += 1),
    counts: { ai: 0, act: 0 },
    target: async () => assert.fail('expect.ai opens no session'),
    extendTimeout: (ms) => void extended.push(ms),
    versions: { app: null, turtle: null },
    pending: [],
  }
  const calls = () =>
    readFileSync(join(root, 'ai-calls.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))
  return { step, logged, held: () => held, calls, root, extended }
}

test("expect.ai() without a question asks the md's expectation of the step; a verdict that holds is logged, marks the case passed by AI, and goes to ai-calls.jsonl", async () => {
  const at = await stepOf(1, judging('holds'))

  await inStep(at.step, () => expectAi())

  // The case gets the judge's time, and some, as it waits for it
  assert.deepEqual(at.extended, [10_000 + AI_MARGIN])
  assert.equal(at.held(), 1)
  assert.equal(at.logged.length, 1)
  const [entry] = at.logged as [Entry & { code: string }]
  assert.equal(entry.code, "expect.ai('头像是一只狗')")
  assert.deepEqual('ai' in entry && entry.ai, {
    question: '头像是一只狗',
    verdict: 'holds',
    confidence: 0.9,
    reason: 'asked',
    evidence: ['shot:after'],
    dir: join('step-1', 'ai-1'),
  })
  const [call] = at.calls()
  assert.deepEqual(
    { ...call, ms: undefined },
    {
      kind: 'judge',
      case: 'DEMO-001',
      project: 'android-emu',
      step: 1,
      k: 1,
      ms: undefined,
      exitCode: 0,
      outcome: 'holds',
    },
  )
  const verdict = JSON.parse(
    readFileSync(join(at.step.dir, 'step-1', 'ai-1', 'verdict.json'), 'utf8'),
  )
  assert.equal(verdict.verdict, 'holds')
})

test('a verdict that fails or is inconclusive fails the step at its line with AI_ASSERTION_FAILED, exit 1, logged with the verdict; the next call in the step gets ai-2', async () => {
  const at = await stepOf(1, judging('fails'))
  await inStep(at.step, async () => {
    await assert.rejects(expectAi('头像是一只猫'), (error: unknown) => {
      assert.ok(error instanceof TurtleError)
      assert.equal(error.code, 'AI_ASSERTION_FAILED')
      assert.equal(error.message, "expect.ai('头像是一只猫'): fails: other")
      return true
    })
    await assert.rejects(expectAi(), /AI_ASSERTION_FAILED|fails/)
  })
  assert.equal(at.held(), 0)
  const dirs = at.logged.map((entry) => ('ai' in entry ? entry.ai?.dir : undefined))
  assert.deepEqual(dirs, [join('step-1', 'ai-1'), join('step-1', 'ai-2')])
  assert.ok(at.logged.every((entry) => 'error' in entry && entry.error instanceof TurtleError))
})

test('expect.ai() with no question in a step whose md expects nothing is USAGE; with no judge in turtle.config.ts, JUDGE_UNAVAILABLE; outside a step, USAGE; none of them calls a judge', async () => {
  const quiet = await stepOf(2, judging('holds'))
  await inStep(quiet.step, () =>
    assert.rejects(expectAi(), (error: unknown) => {
      assert.ok(error instanceof TurtleError)
      assert.equal(error.code, 'USAGE')
      assert.match(error.message, /step 2 has none/)
      return true
    }),
  )
  const none = await stepOf(1, null)
  await inStep(none.step, () =>
    assert.rejects(expectAi(), (error: unknown) => {
      assert.ok(error instanceof TurtleError)
      assert.equal(error.code, 'JUDGE_UNAVAILABLE')
      assert.match(error.hint!, /copy one from turtle's package, assets\/templates\/ai-claude\.txt/)
      assert.match(
        error.hint!,
        /ai-codex\.txt\. turtle init writes one only into a config it creates$/,
      )
      return true
    }),
  )
  await assert.rejects(expectAi('x'), /runs in a step/)
  assert.deepEqual([quiet.logged, none.logged], [[], []])
})

test('a judge that gives no verdict is logged as it failed, and goes to ai-calls.jsonl as unavailable', async () => {
  const at = await stepOf(1, 'process.exit(2)')
  await inStep(at.step, () =>
    assert.rejects(
      expectAi(),
      (error: unknown) => error instanceof TurtleError && error.code === 'JUDGE_UNAVAILABLE',
    ),
  )
  assert.equal(at.logged.length, 1)
  assert.deepEqual(
    at.calls().map(({ outcome, exitCode }) => [outcome, exitCode]),
    [['unavailable', undefined]],
  )
})
