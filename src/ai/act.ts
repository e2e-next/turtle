// agent.act (A§4.10; local-ai-core, design 5): a step done by its goal, where no locator reaches
// what it acts on. The replay cache first: the actions a live run settled, replayed through the
// façade, with the registry handling dialogs as for any action. Else live: a session of the
// executor's own is opened on the device the run is using, and the executor's command acts
// through it, observe and act, held to its budget and its loop guard by the session (ops.ts). Its
// actions, structured in the session's transcript, go to the cache once the step passes, its
// checks after them included; never before.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { literal } from '../engine/mobilewright.ts'
import { rebuild } from '../engine/tree.ts'
import { TurtleError } from '../errors.ts'
import { type ActNote, redactCode } from '../evidence.ts'
import { REDACTED, redaction } from '../redact.ts'
import { closeExecutor, openExecutor } from '../session/ops.ts'
import { type ActLine, type Line, readTranscript } from '../session/transcript.ts'
import { type CommandResult, recordCall, runCommand } from './command.ts'
import { AI_MARGIN, type AiStep, stepNow } from './step.ts'

/** The prompt's version */
export const ACT_PROMPT = 'act-v1'

/** The version of the façade actions the cache keeps: a cache of another is never replayed */
export const ACT_FORMAT = 1

const PROMPT = new URL(`../../assets/prompts/${ACT_PROMPT}.md`, import.meta.url)

/** An action as the cache keeps it: the transcript's act line */
export type CachedAction = ActLine

/** What a live run settled for one agent.act */
export interface CacheRecord {
  goal: string
  actions: CachedAction[]
  /** ISO 8601 */
  settledAt: string
  /** The App's versionName and turtle's sha that settled it, where the run knew them */
  app: string | null
  turtle: string | null
}

/** act-cache/<id>.json: a case's settled agent.act calls, by key */
export interface ActCache {
  entries: Record<string, CacheRecord>
}

/** One agent.act's key: its step, the how manyth of the step it is, its goal, the façade's format
 *  and the project: a goal that changes is another act, and the same goal on iOS other actions
 *  than on Android. Without a project, a key from before projects (ios-case-two-platforms) */
export function cacheKey(step: number, k: number, goal: string, project?: string): string {
  const hash = createHash('sha256').update(goal).digest('hex').slice(0, 12)
  return `s${step}.${k}.${hash}.v${ACT_FORMAT}${project === undefined ? '' : `@${project}`}`
}

const cacheFile = (root: string, id: string) => join(root, 'act-cache', `${id}.json`)

export function readCache(root: string, id: string): ActCache {
  const file = cacheFile(root, id)
  if (!existsSync(file)) return { entries: {} }
  try {
    const cache = JSON.parse(readFileSync(file, 'utf8')) as ActCache | null
    const { entries } = cache ?? {}
    if (typeof entries !== 'object' || entries === null || Array.isArray(entries)) {
      throw new Error('it has no entries by key')
    }
    return cache!
  } catch (error) {
    throw new TurtleError(
      'CONFIG_INVALID',
      `act-cache/${id}.json does not parse as a cache: ${(error as Error).message}`,
      {
        hint: 'A merge may have left its markers in it: resolve them, or delete the file, and the acts run live again',
      },
    )
  }
}

/** Puts a record in the case's cache, in place of the key's last, the keys sorted so that git
 *  shows what changed */
export function writeRecord(root: string, id: string, key: string, record: CacheRecord): void {
  const { entries } = readCache(root, id)
  entries[key] = record
  const sorted = Object.fromEntries(Object.entries(entries).sort(([a], [b]) => a.localeCompare(b)))
  mkdirSync(join(root, 'act-cache'), { recursive: true })
  writeFileSync(cacheFile(root, id), `${JSON.stringify({ entries: sorted }, null, 2)}\n`)
}

/** Whether a replay failed as a cache that no longer fits the App does: an element that is not
 *  there, not as it was, or not alone. A device that fails is no stale cache */
const isStale = (error: unknown) =>
  error instanceof TurtleError && ['ASSERTION_FAILED', 'AMBIGUOUS_LOCATOR'].includes(error.code)

/** Replays the actions through the façade, each logged to the step as any action is */
async function replay(step: AiStep, actions: CachedAction[]): Promise<void> {
  const { screen, app } = step
  for (const { action, locator, text, direction, button, url } of actions) {
    const target = locator && rebuild(screen, locator)
    switch (action) {
      case 'tap':
        await target!.tap()
        break
      case 'fill':
        await target!.fill(text!)
        break
      case 'swipe':
        await (target ?? screen).swipe(direction as 'up' | 'down' | 'left' | 'right')
        break
      case 'press':
        await screen.pressButton(button as Parameters<typeof screen.pressButton>[0])
        break
      case 'back':
        await screen.pressButton('BACK')
        break
      case 'deeplink':
        await app!.deeplink(url!)
        break
      default:
        throw new TurtleError(
          'USAGE',
          `agent.act's cache has an action turtle cannot replay: ${action}`,
        )
    }
  }
}

/** The device's buttons the executor may press, by platform: iOS has no BACK, and act back presses
 *  it, where a person goes back by the page's back button or a sheet's close button (ios-ai-triage) */
const BUTTONS: Record<AiStep['platform'], string> = {
  android: '`press BACK|HOME|ENTER`, `back`',
  ios: "`press HOME|ENTER` (iOS has no BACK: go back by the page's back button or a sheet's close button, by its ref)",
}

/** The prompt, with the goal, the step, the session and where to write */
function prompt(
  step: AiStep,
  values: { goal: string; taskDir: string; out: string; session: string; actions: number },
): string {
  const md = step.md.steps[step.n - 1]!
  const filled: Record<string, string> = {
    goal: values.goal,
    case: `${step.id} ${step.md.title ?? ''}`.trim(),
    step: String(step.n),
    action: md.action,
    expect: md.expect ?? 'nothing',
    project: step.root,
    session: values.session,
    taskDir: values.taskDir,
    out: values.out,
    actions: String(values.actions),
    buttons: BUTTONS[step.platform],
  }
  return readFileSync(PROMPT, 'utf8').replace(/\{\{(\w+)\}\}/g, (_, name: string) => filled[name]!)
}

/** What the executor answered: done or blocked, and what it said */
function resultOf(answer: unknown): { status: string; summary: string } | undefined {
  const given = answer as { status?: unknown; summary?: unknown } | null
  if (typeof given?.status !== 'string') return undefined
  return { status: given.status, summary: typeof given.summary === 'string' ? given.summary : '' }
}

/** A line of the session's transcript as the evidence keeps a copy of it: what fill typed goes,
 *  as from a case's code, and any token or secret */
function redactLine(line: Line): string {
  const redact = redaction()
  // A line from an older turtle, or another writer, may have no args. Each value of them as
  // free text, and what was typed whole; the line's own fields, its session say, are no secret
  const typed = line.op === 'act' && line.args?.action === 'fill'
  const args = Object.fromEntries(
    Object.entries(line.args ?? {}).map(([key, value]) => [
      key,
      typed && key === 'text' ? REDACTED : typeof value === 'string' ? redact.text(value) : value,
    ]),
  )
  const copy: Line = {
    ...line,
    args,
    ...(line.act !== undefined && {
      act: {
        ...line.act,
        ...(line.act.text !== undefined && { text: REDACTED }),
        code: redactCode(line.act.code),
      },
    }),
  }
  return `${JSON.stringify(copy)}\n`
}

/** What the executor typed in its session, which the transcript keeps: taken out, word for word,
 *  of what turtle writes down of it besides, its command's output and its summary. A character or
 *  two alone is left, which taking out would take out of every word */
function typedIn(transcript: Line[]): (text: string) => string {
  const typed = transcript.flatMap(({ op, args, act }) => {
    const text = act?.text ?? (op === 'act' && args?.action === 'fill' ? args.text : undefined)
    return typeof text === 'string' && text.length > 2 ? [text] : []
  })
  return (text) => typed.reduce((done, each) => done.replaceAll(each, REDACTED), text)
}

/** The reasons agent.act fails for, as data.reason and in its message */
const WHY: Record<string, string> = {
  blocked: 'the executor could not do it',
  budget: 'its budget of actions is spent',
  loop: 'it did the same action on the same element three times in a row',
  timeout: 'it took longer than its budget of time, and was stopped',
}

/** agent.act(goal, { budget? }) in a case: done from the replay cache, else live by the executor's
 *  command; ACT_FAILED, and the step's checks do not run, when it cannot be done */
export async function agentAct(
  goal: string,
  opts: { budget?: { actions?: number; timeoutMs?: number } } = {},
): Promise<void> {
  const step = stepNow('agent.act()')
  step.counts.act += 1
  const k = step.counts.act
  const key = cacheKey(step.n, k, goal, step.project)
  const task = join(`step-${step.n}`, `act-${k}`)
  const taskDir = join(step.dir, task)
  const code = `agent.act(${literal(goal)})`
  const at = performance.now()
  const call = { kind: 'act' as const, case: step.id, project: step.project, step: step.n, k }
  const ms = () => Math.round(performance.now() - at)

  const { entries } = readCache(step.root, step.id)
  // Every key from before projects was settled on Android, whose actions an Android project replays
  const cached =
    entries[key] ?? (step.platform === 'android' ? entries[cacheKey(step.n, k, goal)] : undefined)
  let cache: 'live' | 'stale' = 'live'
  if (cached !== undefined) {
    try {
      await replay(step, cached.actions)
      const act: ActNote = {
        goal,
        cache: 'hit',
        actions: cached.actions.map(({ code }) => redactCode(code)),
      }
      step.log({ at, code, ms: ms(), act })
      recordCall(step.runDir, { ...call, cache: 'hit', ms: ms(), outcome: 'done' })
      return
    } catch (error) {
      if (!isStale(error)) throw error
      cache = 'stale'
    }
  }
  if (step.executor === undefined) {
    const error = new TurtleError(
      'NO_EXECUTOR',
      `${code} takes an executor: turtle.config.ts has none${cache === 'stale' ? ", and the replay cache's actions no longer fit the screen" : ', and the replay cache has none of it'}`,
      {
        hint:
          "executor: { name: 'command', command: [...] } in turtle.config.ts: copy one from turtle's " +
          'package, assets/templates/ai-claude.txt or ai-codex.txt. turtle init writes one only ' +
          'into a config it creates',
      },
    )
    step.log({ at, code, ms: ms(), error })
    throw error
  }

  const budget = { ...step.executor.budget, ...opts.budget }
  step.extendTimeout(budget.timeoutMs + AI_MARGIN)
  mkdirSync(taskDir, { recursive: true })
  const session = openExecutor(step.root, { ...(await step.target()), actions: budget.actions })
  const out = join(taskDir, 'result.json')
  let result: CommandResult
  let guard: 'budget' | 'loop' | undefined
  try {
    const text = prompt(step, { goal, taskDir, out, session: session.id, actions: budget.actions })
    writeFileSync(join(taskDir, 'prompt.md'), text)
    writeFileSync(join(taskDir, 'start.png'), await step.screen.screenshot())
    result = await runCommand(
      step.executor,
      { taskDir, out, project: step.root, session: session.id },
      { prompt: text, timeoutMs: budget.timeoutMs },
    )
  } finally {
    // Closed whatever failed, or the session would stay open under the next case
    guard = closeExecutor(step.root, session.id).executor?.stopped
  }
  const transcript = readTranscript(step.root, session.id)
  writeFileSync(join(taskDir, 'transcript.jsonl'), transcript.map(redactLine).join(''))
  const end = await step.screen.screenshot().catch(() => undefined)
  if (end !== undefined) writeFileSync(join(taskDir, 'end.png'), end)
  const actions = transcript
    .filter(({ op, ok, act }) => op === 'act' && ok && act !== undefined)
    .map(({ act }) => act!)
  // The guard's count counted once more: a call that wrote session.json back as it had read it can
  // undo the session's own
  if (actions.length > budget.actions) guard ??= 'budget'
  const done = actions.map(({ code }) => redactCode(code))
  const untyped = typedIn(transcript)
  for (const name of ['command.stdout.log', 'command.stderr.log']) {
    const file = join(taskDir, name)
    if (existsSync(file)) writeFileSync(file, untyped(readFileSync(file, 'utf8')))
  }
  const given = resultOf(result.answer)
  const answered = given && { ...given, summary: redaction().text(untyped(given.summary)) }

  const fail = (reason: keyof typeof WHY, summary?: string) => {
    const error = new TurtleError(
      'ACT_FAILED',
      `${code}: ${WHY[reason]}${summary ? `: ${summary}` : ''}`,
      {
        hint: `What it saw and did is in ${task}: prompt.md, transcript.jsonl, start.png, end.png, command.stdout.log`,
        data: {
          reason,
          ...(summary && { summary }),
          taskDir,
          actions: done,
        },
      },
    )
    const act: ActNote = {
      goal,
      cache,
      actions: done,
      status: reason,
      ...(summary && { summary }),
      dir: task,
    }
    step.log({ at, code, ms: ms(), act, error })
    recordCall(step.runDir, {
      ...call,
      cache,
      ms: ms(),
      exitCode: result.exitCode,
      outcome: reason,
    })
    return error
  }
  if (result.timedOut) throw fail('timeout')
  if (guard !== undefined) throw fail(guard, answered?.summary)
  if (result.startError !== undefined || answered === undefined) {
    const why =
      result.startError !== undefined
        ? `its command did not start: ${result.startError}`
        : `its command exited ${result.exitCode} without writing its result`
    const error = new TurtleError('NO_EXECUTOR', `${code}: ${why}`, {
      hint:
        result.startError !== undefined
          ? 'executor.command in turtle.config.ts: is its program on the PATH?'
          : `What it said is in ${join(taskDir, 'command.stderr.log')} and command.stdout.log`,
      data: { taskDir, exitCode: result.exitCode },
    })
    step.log({ at, code, ms: ms(), error })
    recordCall(step.runDir, {
      ...call,
      cache,
      ms: ms(),
      exitCode: result.exitCode,
      outcome: 'unavailable',
    })
    throw error
  }
  if (answered.status !== 'done') throw fail('blocked', answered.summary)

  const act: ActNote = {
    goal,
    cache,
    actions: done,
    status: 'done',
    summary: answered.summary,
    dir: task,
  }
  step.log({ at, code, ms: ms(), act })
  recordCall(step.runDir, { ...call, cache, ms: ms(), exitCode: result.exitCode, outcome: 'done' })
  // Settled once the step passes, its checks after this included
  step.pending.push({
    key,
    record: {
      goal,
      actions,
      settledAt: new Date().toISOString(),
      app: step.versions.app,
      turtle: step.versions.turtle,
    },
  })
}
