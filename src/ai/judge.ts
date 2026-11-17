// expect.ai (A§5.3; local-ai-core, design 4): a judge's verdict on the screen, one rung, a headless
// command. turtle waits for the screen to settle, makes a Scene of it, the tree (or the subtree of a
// scope), the tree as the step started, the step's network and log, and a screenshot, writes it
// with the prompt in the task's directory, and runs the judge's command (command.ts). What comes
// back is checked: a verdict of the wrong shape, or that cites what the Scene does not have, is
// inconclusive. Nothing is cached, and nothing is polled: what a case waits for, tier 0 waits for.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import type { JudgeConfig } from '../config.ts'
import type { Exchange, Scene, Verdict } from '../contracts.ts'
import { literal } from '../engine/mobilewright.ts'
import { outline, toText } from '../engine/tree.ts'
import type { Bounds, Locator, ViewNode } from '../engine/types.ts'
import { TurtleError } from '../errors.ts'
import { type Redaction, redaction } from '../redact.ts'
import { runCommand } from './command.ts'

/** The prompt's version, which verdict.json records: a change of prompt is a change of judge */
export const JUDGE_PROMPT = 'judge-v1'

const PROMPT = new URL(`../../assets/prompts/${JUDGE_PROMPT}.md`, import.meta.url)

/** How long the tree has to stay the same before the judge looks, and how long turtle waits for
 *  that at most, in ms */
const QUIET = 300
const SETTLE = 2_000

/** What a verdict says at most */
const REASON = 400

/** What the judge is asked about, and what it is shown */
export interface JudgeInput {
  config: Required<JudgeConfig>
  /** The directory of turtle.config.ts, which the command runs in */
  project: string
  taskDir: string
  question: string
  /** The case and the step, as the prompt names them: none in a session */
  where?: { case: string; title: string; step: number; action: string; actions?: string[] }
  /** One read of the screen, through the hook, which handles any interrupt on it */
  read: () => Promise<ViewNode[]>
  /** The part of the screen the question is about */
  scope?: Locator
  /** The screen as the step started */
  treeBefore?: ViewNode[] | null
  exchanges?: () => Promise<Exchange[]>
  logs?: () => Promise<string>
  redactor?: () => Promise<Redaction>
  /** The screen, or the part of it `clip` bounds: a scope's (iter-2) */
  screenshot: (clip?: Bounds) => Promise<Buffer>
  /** For tests: how long the screen has to stay as it is, and how long to wait for that */
  settle?: { quietMs: number; maxMs: number }
}

/** verdict.json: the verdict as turtle takes it, and where it comes from */
export interface Judged extends Verdict {
  prompt: string
  question: string
  ms: number
  exitCode: number | null
  /** Why turtle made the judge's answer inconclusive, and the answer it gave */
  downgraded?: string
  answer?: unknown
}

/** The screen once its tree has stayed the same, positions aside, for `quietMs`, or as it is after
 *  `maxMs`: a screen that animates or loads is judged as it ends, not half way */
export async function settled(
  read: () => Promise<ViewNode[]>,
  { quietMs, maxMs }: { quietMs: number; maxMs: number } = { quietMs: QUIET, maxMs: SETTLE },
): Promise<ViewNode[]> {
  const started = performance.now()
  let tree = await read()
  let hash = outline(tree).hash
  let since = performance.now()
  while (performance.now() - since < quietMs && performance.now() - started < maxMs) {
    await sleep(Math.min(100, quietMs))
    tree = await read()
    const now = outline(tree).hash
    if (now !== hash) {
      hash = now
      since = performance.now()
    }
  }
  return tree
}

const VERDICTS: readonly string[] = ['holds', 'fails', 'inconclusive']

/** What a judge may cite, and whether the Scene has it */
function cited(ref: string, scene: Scene): boolean {
  const node = /^#n(\d+)$/.exec(ref)
  if (node !== null) return new RegExp(`^\\s*#n${node[1]} `, 'm').test(scene.tree)
  const net = /^net:(\d+)$/.exec(ref)
  if (net !== null) return scene.net?.some(({ seq }) => seq === Number(net[1])) ?? false
  const shot = /^shot:(\w+)$/.exec(ref)
  return shot !== null && (scene.shots?.some(({ name }) => name === shot[1]) ?? false)
}

/** The judge's answer as a verdict: as it is, when it has the shape of one and cites only what the
 *  Scene has; else inconclusive, with why */
export function checkVerdict(answer: unknown, scene: Scene): { verdict: Verdict; why?: string } {
  const given = answer as Partial<Record<keyof Verdict, unknown>> | null
  const shaped =
    typeof given === 'object' &&
    given !== null &&
    VERDICTS.includes(given.verdict as string) &&
    typeof given.confidence === 'number' &&
    given.confidence >= 0 &&
    given.confidence <= 1 &&
    typeof given.reason === 'string' &&
    Array.isArray(given.evidence) &&
    given.evidence.every((ref) => typeof ref === 'string')
  const inconclusive = (why: string, reason = '') => ({
    verdict: { tier: 1, verdict: 'inconclusive' as const, confidence: 0, reason, evidence: [] },
    why,
  })
  if (!shaped) {
    return inconclusive(
      'the answer is not a verdict: { verdict, confidence, reason, evidence } as the prompt asks',
    )
  }
  const evidence = given.evidence as string[]
  const reason = (given.reason as string).slice(0, REASON)
  const unknown = evidence.filter((ref) => !cited(ref, scene))
  if (unknown.length > 0) {
    return inconclusive(`it cites what the Scene does not have: ${unknown.join(', ')}`, reason)
  }
  return {
    verdict: {
      tier: 1,
      verdict: given.verdict as Verdict['verdict'],
      confidence: given.confidence as number,
      reason,
      evidence,
    },
  }
}

/** The prompt, with the task's places and the question in it */
function prompt(input: JudgeInput, out: string): string {
  const { question, where, taskDir } = input
  const values: Record<string, string> = {
    question,
    from:
      where === undefined
        ? 'It comes from a session, where a case is being translated.'
        : `It comes from case ${`${where.case} ${where.title}`.trim()}, step ${where.step}: "${where.action}".`,
    taskDir,
    out,
  }
  return readFileSync(PROMPT, 'utf8').replace(/\{\{(\w+)\}\}/g, (_, name: string) => values[name]!)
}

/** Judges the question on the screen as it is now: the verdict, as verdict.json has it. A judge
 *  whose command did not start, or ended without a verdict, is JUDGE_UNAVAILABLE; one past its
 *  time, JUDGE_BUDGET_EXCEEDED */
export async function judge(input: JudgeInput): Promise<Judged> {
  const { config, taskDir, question, where } = input
  const tree = await settled(input.read, input.settle)
  let shown = tree
  // The screenshot of a scope is of its part alone, as its tree is (iter-2)
  let clip: Bounds | undefined
  if (input.scope !== undefined) {
    const nodes = await input.scope.nodes()
    const node = nodes.find(({ isVisible }) => isVisible) ?? nodes[0]
    if (node === undefined) {
      throw new TurtleError(
        'ASSERTION_FAILED',
        `expect.ai(${literal(question)}): its scope ${input.scope.describe()} matches nothing`,
        { data: { kind: 'not-found', locator: input.scope.describe() } },
      )
    }
    shown = [node]
    if (node.bounds.width > 0 && node.bounds.height > 0) clip = node.bounds
  }
  const [exchanges, logs, redact, shot] = await Promise.all([
    input.exchanges?.().catch(() => undefined),
    input.logs?.().catch(() => undefined),
    input.redactor?.().catch(() => undefined),
    input.screenshot(clip),
  ])
  const scene: Scene = {
    case: { id: where?.case ?? '', title: where?.title ?? '' },
    step: { n: where?.step ?? 0, title: where?.action ?? '', actions: where?.actions ?? [] },
    question,
    tree: toText(shown),
    ...(input.treeBefore && { treeBefore: toText(input.treeBefore) }),
    ...(exchanges !== undefined && { net: exchanges }),
    ...(logs !== undefined && { logs: (redact ?? redaction()).text(logs) }),
    shots: [{ name: 'after', path: 'screenshot.png' }],
  }
  const out = join(taskDir, 'answer.json')
  const text = prompt(input, out)
  mkdirSync(taskDir, { recursive: true })
  writeFileSync(join(taskDir, 'prompt.md'), text)
  writeFileSync(join(taskDir, 'scene.json'), `${JSON.stringify(scene, null, 2)}\n`)
  writeFileSync(join(taskDir, 'screenshot.png'), shot)
  const result = await runCommand(
    config,
    { taskDir, out, project: input.project },
    { prompt: text, timeoutMs: config.timeoutMs },
  )
  const call = `expect.ai(${literal(question)})`
  const data = { taskDir, exitCode: result.exitCode, ms: result.ms }
  if (result.startError !== undefined) {
    throw new TurtleError(
      'JUDGE_UNAVAILABLE',
      `${call}: the judge's command did not start: ${result.startError}`,
      { hint: 'judge.command in turtle.config.ts: is its program on the PATH?', data },
    )
  }
  if (result.timedOut) {
    throw new TurtleError(
      'JUDGE_BUDGET_EXCEEDED',
      `${call}: the judge took longer than ${config.timeoutMs} ms, and was stopped`,
      { hint: 'judge.timeoutMs in turtle.config.ts gives it more', data },
    )
  }
  if (result.noAnswer !== undefined) {
    const what =
      result.noAnswer === 'missing' ? 'without writing its verdict' : 'with no JSON in its verdict'
    throw new TurtleError(
      'JUDGE_UNAVAILABLE',
      `${call}: the judge's command exited ${result.exitCode} ${what}`,
      {
        hint: `What it said is in ${join(taskDir, 'command.stderr.log')} and command.stdout.log`,
        data,
      },
    )
  }
  const { verdict, why } = checkVerdict(result.answer, scene)
  const judged: Judged = {
    ...verdict,
    prompt: JUDGE_PROMPT,
    question,
    ms: result.ms,
    exitCode: result.exitCode,
    ...(why !== undefined && { downgraded: why, answer: result.answer }),
  }
  writeFileSync(join(taskDir, 'verdict.json'), `${JSON.stringify(judged, null, 2)}\n`)
  return judged
}

/** A verdict that is not holds, as the case fails on it: at its line, with the verdict */
export function aiFailure(judged: Judged): TurtleError {
  const { question, verdict, reason, downgraded } = judged
  const why = downgraded === undefined ? reason : `${downgraded}${reason ? `; ${reason}` : ''}`
  return new TurtleError(
    'AI_ASSERTION_FAILED',
    `expect.ai(${literal(question)}): ${verdict}: ${why}`,
    {
      hint: "verdict.json, scene.json and screenshot.png in the step's ai-k/ say what the judge saw",
      data: judged,
    },
  )
}
