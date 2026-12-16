// expect.ai and agent.act in a case: the step under way, as the step fixture sets it, which the two
// work with. The case's own expect and agent fixture call in here; the device, the evidence and the
// config come from the fixtures, so that nothing here loads Playwright.
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import type { ParsedCase } from '../case/load.ts'
import type { TurtleMetadata } from '../config.ts'
import type { Hook } from '../engine/hook.ts'
import { literal } from '../engine/mobilewright.ts'
import type { App, Locator, Screen } from '../engine/types.ts'
import { TurtleError } from '../errors.ts'
import type { AiNote, Entry, StepSources } from '../evidence.ts'
import type { ExecutorTarget } from '../session/ops.ts'
import { type CacheRecord, writeRecord } from './act.ts'
import { recordCall } from './command.ts'
import { aiFailure, judge } from './judge.ts'

/** The step under way, as expect.ai and agent.act see it */
export interface AiStep {
  id: string
  project: string
  /** The project's, whose cached acts are its own */
  platform: 'android' | 'ios'
  md: ParsedCase
  n: number
  /** The directory of turtle.config.ts, which a command runs in */
  root: string
  /** The run's, for ai-calls.jsonl: none outside turtle run */
  runDir?: string
  /** The case's evidence, which each call's task directory goes in */
  dir: string
  judge?: TurtleMetadata['judge']
  executor?: TurtleMetadata['executor']
  screen: Screen
  hook: Pick<Hook, 'firstTree'>
  sources: StepSources
  /** ms since the epoch, which the App's log of the step is asked for since */
  startedAt: number
  /** Logs to the step under way, for action.log and path.md */
  log(entry: Entry): void
  /** A verdict held: a case that passes passed by AI */
  heldByAi(): void
  /** How many expect.ai and agent.act the step has called so far */
  counts: { ai: number; act: number }
  /** The App, for an agent.act that replays a deeplink */
  app?: App
  /** What an executor's session works on: the run's device, App and registry */
  target(): Promise<Omit<ExecutorTarget, 'actions'>>
  /** Gives the case more time, for an agent.act that runs live */
  extendTimeout(ms: number): void
  /** The App's versionName and turtle's sha, which a settled act keeps */
  versions: { app: string | null; turtle: string | null }
  /** The acts done live in the step, which go to the cache once it passes */
  pending: { key: string; record: CacheRecord }[]
  /** An expect.soft failed in it: it did not pass, though its body went on */
  softFailed?: boolean
}

/** What a case gets beside an AI call's own time: the screen settling, screenshots, the command
 *  starting and stopping, a stale replay */
export const AI_MARGIN = 15_000

let current: AiStep | undefined

/** An expect.soft failed in the step under way: what it did live settles nothing */
export function noteSoftFailure(): void {
  if (current !== undefined) current.softFailed = true
}

/** Runs a step's body as the step under way. Once it passes, the acts it did live are settled in
 *  the replay cache (A§4.10): one whose step fails stays in the evidence alone */
export async function inStep<T>(step: AiStep, body: () => Promise<T>): Promise<T> {
  current = step
  try {
    const result = await body()
    if (!step.softFailed) {
      for (const { key, record } of step.pending) writeRecord(step.root, step.id, key, record)
    }
    return result
  } finally {
    if (current === step) current = undefined
  }
}

/** The step under way: expect.ai and agent.act are a step's */
export function stepNow(call: string): AiStep {
  if (current === undefined) {
    throw new TurtleError('USAGE', `${call} runs in a step: step(n, async () => { … })`)
  }
  return current
}

/** expect.ai(question?, { scope? }) in a case (local-ai-core, design 4): the md's expectation of the
 *  step when no question is given. Holds, or fails at this line with AI_ASSERTION_FAILED */
export async function expectAi(question?: string, opts: { scope?: Locator } = {}): Promise<void> {
  const step = stepNow('expect.ai()')
  const { n, md } = step
  const asked = question ?? md.steps[n - 1]?.expect ?? undefined
  if (asked === undefined) {
    throw new TurtleError(
      'USAGE',
      `expect.ai() without a question asks the md's expectation, and step ${n} has none`,
      { hint: "Give it the question: expect.ai('…')" },
    )
  }
  if (step.judge === undefined) {
    throw new TurtleError(
      'JUDGE_UNAVAILABLE',
      'expect.ai() takes a judge: turtle.config.ts has none',
      {
        hint:
          "judge: { mode: 'command', command: [...] } in turtle.config.ts: copy one from turtle's " +
          'package, assets/templates/ai-claude.txt or ai-codex.txt. turtle init writes one only ' +
          'into a config it creates',
      },
    )
  }
  step.counts.ai += 1
  // The case waits for the judge: past its own timeout, Playwright would tear it down under it
  step.extendTimeout(step.judge.timeoutMs + AI_MARGIN)
  const task = join(`step-${n}`, `ai-${step.counts.ai}`)
  const code = `expect.ai(${literal(asked)})`
  const at = performance.now()
  const call = { kind: 'judge' as const, case: step.id, project: step.project, step: n }
  try {
    const judged = await judge({
      config: step.judge,
      project: step.root,
      taskDir: join(step.dir, task),
      question: asked,
      where: { case: step.id, title: md.title ?? '', step: n, action: md.steps[n - 1]!.action },
      read: () => step.screen.viewTree(),
      scope: opts.scope,
      treeBefore: step.hook.firstTree,
      exchanges: step.sources.net,
      logs: () => step.sources.logs(step.startedAt),
      redactor: step.sources.redactor,
      screenshot: (clip) => step.screen.screenshot(clip && { clip }),
    })
    const ms = performance.now() - at
    recordCall(step.runDir, {
      ...call,
      k: step.counts.ai,
      ms: Math.round(ms),
      exitCode: judged.exitCode,
      outcome: judged.verdict,
    })
    const ai: AiNote = {
      question: asked,
      verdict: judged.verdict,
      confidence: judged.confidence,
      reason: judged.downgraded ?? judged.reason,
      evidence: judged.evidence,
      dir: task,
    }
    if (judged.verdict === 'holds') {
      step.log({ at, code, ms, ai })
      step.heldByAi()
      return
    }
    const failure = aiFailure(judged)
    step.log({ at, code, ms, ai, error: failure })
    throw failure
  } catch (error) {
    if (error instanceof TurtleError && error.code === 'AI_ASSERTION_FAILED') throw error
    const ms = performance.now() - at
    step.log({ at, code, ms, error })
    // A judge that was run and gave no verdict: one that never ran, a scope that matched nothing
    // say, made no call
    const failed = error instanceof TurtleError ? error.code : null
    if (failed === 'JUDGE_BUDGET_EXCEEDED' || failed === 'JUDGE_UNAVAILABLE') {
      const outcome = failed === 'JUDGE_BUDGET_EXCEEDED' ? 'timeout' : 'unavailable'
      recordCall(step.runDir, { ...call, k: step.counts.ai, ms: Math.round(ms), outcome })
    }
    throw error
  }
}
