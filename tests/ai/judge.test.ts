// expect.ai's judge on fake screens and fake commands, node scripts that answer as a headless agent
// would: what it is shown, how its answer is checked, and how a command that fails ends.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { aiFailure, checkVerdict, judge, type JudgeInput, settled } from '../../src/ai/judge.ts'
import type { Scene } from '../../src/contracts.ts'
import { wrap } from '../../src/engine/mobilewright.ts'
import { toText } from '../../src/engine/tree.ts'
import type { ViewNode } from '../../src/engine/types.ts'
import { TurtleError } from '../../src/errors.ts'
import { fakeDevice, node, screenOf } from '../support/fake-driver.ts'

const PHOTO = screenOf(
  node({ identifier: 'com.example:id/title', text: 'Profile' }),
  node({ identifier: 'com.example:id/photo', type: 'android.widget.ImageView' }),
)

const SCENE: Scene = {
  case: { id: 'DEMO-001', title: '合成用例' },
  step: { n: 2, title: '点头像', actions: [] },
  question: '头像是一只狗',
  tree: toText(PHOTO),
  net: [{ seq: 88 } as Scene['net'] extends (infer E)[] | undefined ? E : never],
  shots: [{ name: 'after', path: 'screenshot.png' }],
}

test('a verdict is taken as it is when it has the shape of one and cites only what the Scene has: a line of its tree, an exchange of its network, its screenshot', () => {
  const answer = {
    verdict: 'holds',
    confidence: 0.9,
    reason: '截图上是一只狗',
    evidence: ['shot:after', '#n2', 'net:88'],
  }
  assert.deepEqual(checkVerdict(answer, SCENE), { verdict: { tier: 1, ...answer } })
})

test('a verdict that cites a #n the Scene does not have is inconclusive, and says what it cited (AC 4)', () => {
  const { verdict, why } = checkVerdict(
    {
      verdict: 'holds',
      confidence: 0.95,
      reason: '有狗',
      evidence: ['#n41', 'net:7', 'shot:before'],
    },
    SCENE,
  )
  assert.deepEqual(verdict, {
    tier: 1,
    verdict: 'inconclusive',
    confidence: 0,
    reason: '有狗',
    evidence: [],
  })
  assert.equal(why, 'it cites what the Scene does not have: #n41, net:7, shot:before')
})

test('an answer without the shape of a verdict is inconclusive: a verdict it does not know, a confidence past 1, no evidence; a reason past 400 characters is cut', () => {
  const good = { verdict: 'fails', confidence: 0.5, reason: 'x', evidence: [] }
  for (const answer of [
    null,
    'holds',
    { ...good, verdict: 'passes' },
    { ...good, confidence: 1.5 },
    { ...good, evidence: undefined },
    { ...good, evidence: [3] },
  ]) {
    assert.equal(
      checkVerdict(answer, SCENE).verdict.verdict,
      'inconclusive',
      JSON.stringify(answer),
    )
  }
  assert.equal(checkVerdict({ ...good, reason: 'x'.repeat(500) }, SCENE).verdict.reason.length, 400)
})

test('the judge looks once the tree has stayed the same, positions aside, for the quiet time, or once the wait is over', async () => {
  const loading = screenOf(node({ text: 'Loading' }))
  const moved = screenOf(
    node({
      identifier: 'com.example:id/title',
      text: 'Profile',
      bounds: { x: 0, y: 9, width: 100, height: 40 },
    }),
    node({ identifier: 'com.example:id/photo', type: 'android.widget.ImageView' }),
  )
  const reads: ViewNode[][] = [loading, PHOTO, moved, PHOTO, PHOTO]
  let n = 0
  const read = async () => reads[Math.min(n++, reads.length - 1)]!
  assert.equal(await settled(read, { quietMs: 250, maxMs: 2000 }), PHOTO)
  assert.ok(n >= 4, `read ${n} times`)

  let flips = 0
  const flipping = async () => (flips++ % 2 === 0 ? loading : PHOTO)
  const started = Date.now()
  await settled(flipping, { quietMs: 250, maxMs: 400 })
  assert.ok(Date.now() - started < 1000)
})

/** A judge's task on the PHOTO screen, with a fake command */
function task(script: string, more: Partial<JudgeInput> = {}): JudgeInput {
  const project = mkdtempSync(join(tmpdir(), 'turtle-judge-'))
  writeFileSync(join(project, 'judge.mjs'), script)
  return {
    config: {
      mode: 'command',
      command: [process.execPath, join(project, 'judge.mjs')],
      timeoutMs: 10_000,
      env: {},
    },
    project,
    taskDir: join(project, 'step-2', 'ai-1'),
    question: '头像是一只狗',
    where: { case: 'DEMO-001', title: '合成用例', step: 2, action: '点头像' },
    read: async () => PHOTO,
    treeBefore: screenOf(node({ text: 'Home' })),
    exchanges: async () => [],
    logs: async () => 'liked, Authorization: Bearer abc.def.ghi\n',
    screenshot: async () => Buffer.from('png of now'),
    settle: { quietMs: 0, maxMs: 0 },
    ...more,
  }
}

/** A judge that answers this, as the prompt asks: to the path in it, and as its last message */
const answering = (answer: object) => `
  import { readFileSync, writeFileSync } from 'node:fs'
  const prompt = readFileSync(0, 'utf8')
  const out = /to \`([^\`]+answer\\.json)\`/.exec(prompt)[1]
  if (out !== process.env.TURTLE_OUT) throw new Error('the prompt names another file')
  writeFileSync(out, JSON.stringify(${JSON.stringify(answer)}))
`

test('the judge gets the prompt with the question, the step and where to write; its task directory keeps the prompt, the Scene, the screenshot, its output and the verdict, with the prompt version', async () => {
  const input = task(
    answering({
      verdict: 'holds',
      confidence: 0.9,
      reason: '是狗',
      evidence: ['shot:after', '#n2'],
    }),
  )

  const judged = await judge(input)

  assert.deepEqual(
    { ...judged, ms: undefined },
    {
      tier: 1,
      verdict: 'holds',
      confidence: 0.9,
      reason: '是狗',
      evidence: ['shot:after', '#n2'],
      prompt: 'judge-v1',
      question: '头像是一只狗',
      ms: undefined,
      exitCode: 0,
    },
  )
  assert.deepEqual(readdirSync(input.taskDir).sort(), [
    'answer.json',
    'command.stderr.log',
    'command.stdout.log',
    'prompt.md',
    'scene.json',
    'screenshot.png',
    'verdict.json',
  ])
  const prompt = readFileSync(join(input.taskDir, 'prompt.md'), 'utf8')
  assert.match(prompt, /^头像是一只狗$/m)
  assert.match(prompt, /case DEMO-001 合成用例, step 2: "点头像"/)
  const scene = JSON.parse(readFileSync(join(input.taskDir, 'scene.json'), 'utf8')) as Scene
  assert.equal(scene.tree, toText(PHOTO))
  assert.equal(scene.treeBefore, toText(screenOf(node({ text: 'Home' }))))
  assert.doesNotMatch(scene.logs ?? '', /abc\.def\.ghi/)
  assert.deepEqual(JSON.parse(readFileSync(join(input.taskDir, 'verdict.json'), 'utf8')), judged)
})

test('with a scope, the judge is shown that part of the screen alone; a scope that matches nothing fails the assertion', async () => {
  const { device } = await fakeDevice(PHOTO, PHOTO, PHOTO)
  const { screen } = wrap({ device })
  const clips: unknown[] = []
  const input = task(
    answering({ verdict: 'fails', confidence: 0.8, reason: '是猫', evidence: [] }),
    {
      scope: screen.getByTestId('photo'),
      screenshot: async (clip) => {
        clips.push(clip)
        return Buffer.from('png of the photo')
      },
    },
  )
  const judged = await judge(input)
  const scene = JSON.parse(readFileSync(join(input.taskDir, 'scene.json'), 'utf8')) as Scene
  assert.equal(scene.tree, toText([PHOTO[0]!.children[1]!]))
  // Its screenshot is of that part alone too (iter-2)
  assert.deepEqual(clips, [PHOTO[0]!.children[1]!.bounds])
  assert.equal(readFileSync(join(input.taskDir, 'screenshot.png'), 'utf8'), 'png of the photo')

  const error = aiFailure(judged)
  assert.equal(error.code, 'AI_ASSERTION_FAILED')
  assert.equal(error.message, "expect.ai('头像是一只狗'): fails: 是猫")

  await assert.rejects(
    judge(task(answering({}), { scope: screen.getByTestId('none') })),
    (error: unknown) => error instanceof TurtleError && error.code === 'ASSERTION_FAILED',
  )
})

test('a judge whose command did not start, or ended with no verdict, is JUDGE_UNAVAILABLE; one past its time, JUDGE_BUDGET_EXCEEDED (AC 4); neither leaves a verdict.json', async () => {
  const failsWith = (code: string, message: RegExp) => (error: unknown) => {
    assert.ok(error instanceof TurtleError, String(error))
    assert.equal(error.code, code)
    assert.match(error.message, message)
    return true
  }
  const silent = task('process.exit(1)')
  await assert.rejects(
    judge(silent),
    failsWith('JUDGE_UNAVAILABLE', /exited 1 without writing its verdict/),
  )
  assert.ok(!existsSync(join(silent.taskDir, 'verdict.json')))

  const missing = task('')
  missing.config.command = ['turtle-no-such-judge']
  await assert.rejects(judge(missing), failsWith('JUDGE_UNAVAILABLE', /did not start/))

  const slow = task('setInterval(() => {}, 1000)')
  slow.config.timeoutMs = 300
  await assert.rejects(judge(slow), failsWith('JUDGE_BUDGET_EXCEEDED', /longer than 300 ms/))
})

test('a verdict made inconclusive keeps why and the answer it came from, and fails the assertion with both', async () => {
  const input = task(
    answering({ verdict: 'holds', confidence: 1, reason: '是狗', evidence: ['#n99'] }),
  )
  const judged = await judge(input)
  assert.equal(judged.verdict, 'inconclusive')
  assert.equal(judged.downgraded, 'it cites what the Scene does not have: #n99')
  assert.deepEqual(judged.answer, {
    verdict: 'holds',
    confidence: 1,
    reason: '是狗',
    evidence: ['#n99'],
  })
  assert.equal(
    aiFailure(judged).message,
    "expect.ai('头像是一只狗'): inconclusive: it cites what the Scene does not have: #n99; 是狗",
  )
})
