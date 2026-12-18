// turtle explain (ai-failure-explain): why a case of a run failed, as the judge's command reads the
// evidence of the step it failed in. turtle copies that evidence into explain/ in the case's
// directory, net.jsonl with its binary and large bodies left out, with the failure and the case's
// md, and runs the command on it (command.ts). Its answer is an inference: each place it cites is
// checked against what explain/ holds, and an answer that cites anything else counts as none.
// explain.json, beside case.json, says how it stands: running, with its process, then done,
// inconclusive or error. Nothing else of the run changes: run.json, its triage and its exit code
// stay as they are.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { parseCase, type TemplateLanguage } from '../case/load.ts'
import { TurtleError } from '../errors.ts'
import type { CaseRecord } from '../evidence.ts'
import { loadConfig } from '../load-config.ts'
import type { RunRecord } from '../report/reporter.ts'
import { lastRun } from '../report/triage.ts'
import { alive } from '../session/mobilecli.ts'
import { type CommandConfig, recordCall, runCommand } from './command.ts'

/** The prompt's version, which explain.json records */
export const EXPLAIN_PROMPT = 'explain-v1'

const PROMPT = new URL(`../../assets/prompts/${EXPLAIN_PROMPT}.md`, import.meta.url)

/** How long the command may take, CLI start included, in ms */
const TIMEOUT = 300_000

/** A body larger than this, in UTF-8 bytes, is left out of the net.jsonl the command reads */
const BODY_LIMIT = 16 * 1024

/** The evidence of the step that is copied as it is, where the step has it */
const COPIED = ['action.log', 'tree.before.txt', 'tree.after.txt', 'screenshot.png', 'logs.txt']

const CATEGORIES: readonly string[] = ['app', 'test', 'environment', 'undecided']

/** What the command answers */
export interface ExplainAnswer {
  cause: string
  category: 'app' | 'test' | 'environment' | 'undecided'
  /** Each with what it says: net:<seq>, tree.after:#n<k>, tree.before:#n<k>, action.log:<line>,
   *  logs.txt:<line>, case.md:<line>, a line or a-b, or screenshot */
  evidence: { ref: string; says: string }[]
  next: string
}

/** explain.json */
export interface Explained {
  status: 'running' | 'done' | 'inconclusive' | 'error'
  startedAt: string
  endedAt?: string
  /** The process explaining, while it does */
  pid?: number
  prompt: string
  /** Why it is inconclusive, or an error */
  reason?: string
  /** A done one's */
  answer?: ExplainAnswer
}

const isText = (type: string): boolean =>
  /^text\/|json|xml|^application\/x-www-form-urlencoded/i.test(type)

function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** A body as the command reads it: one that is binary, by its encoding or its content-type, or
 *  larger than BODY_LIMIT, is a line that says what it was */
function slimBody(
  part: { headers?: Record<string, string>; body?: unknown; body_encoding?: unknown } | null,
): void {
  if (part === null || typeof part !== 'object' || part.body === null || part.body === undefined) {
    return
  }
  const type = part.headers?.['content-type']
  const bytes = Buffer.byteLength(
    typeof part.body === 'string' ? part.body : JSON.stringify(part.body),
  )
  const binary = part.body_encoding === 'base64' || (type !== undefined && !isText(type))
  if (binary || bytes > BODY_LIMIT) {
    part.body = `[turtle: ${size(bytes)} ${type ?? '未知类型'} 未给出]`
  }
}

/** net.jsonl as the command reads it: each body that is binary or large left out. A line that is
 *  no JSON stays as it is */
export function slimNet(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      let exchange: { request?: unknown; response?: unknown }
      try {
        exchange = JSON.parse(line) as typeof exchange
      } catch {
        return line
      }
      if (typeof exchange !== 'object' || exchange === null) return line
      slimBody(exchange.request as Parameters<typeof slimBody>[0])
      slimBody(exchange.response as Parameters<typeof slimBody>[0])
      return JSON.stringify(exchange)
    })
    .join('\n')
}

const read = (file: string): string | undefined =>
  existsSync(file) ? readFileSync(file, 'utf8') : undefined

/** How many lines a file has: none for one that is not there */
function lines(file: string): number {
  const text = read(file)
  if (text === undefined || text === '') return 0
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0)
}

/** Whether what `ref` cites is in the task's directory */
function cited(ref: string, taskDir: string): boolean {
  const net = /^net:(\d+)$/.exec(ref)
  if (net !== null) {
    const seqs = (read(join(taskDir, 'net.jsonl')) ?? '').split('\n').flatMap((line) => {
      try {
        return [(JSON.parse(line) as { seq?: unknown }).seq]
      } catch {
        return []
      }
    })
    return seqs.includes(Number(net[1]))
  }
  const node = /^(tree\.after|tree\.before):#n(\d+)$/.exec(ref)
  if (node !== null) {
    const tree = read(join(taskDir, `${node[1]}.txt`)) ?? ''
    return new RegExp(`^\\s*#n${node[2]} `, 'm').test(tree)
  }
  const line = /^(action\.log|logs\.txt|case\.md):(\d+)(?:-(\d+))?$/.exec(ref)
  if (line !== null) {
    const from = Number(line[2])
    const to = Number(line[3] ?? line[2])
    return from >= 1 && from <= to && to <= lines(join(taskDir, line[1]!))
  }
  return ref === 'screenshot' && existsSync(join(taskDir, 'screenshot.png'))
}

/** The command's answer, when it has the shape of one and each place it cites is in the task's
 *  directory; else why it is not, in the case md's language */
export function checkAnswer(
  answer: unknown,
  taskDir: string,
  language: TemplateLanguage = 'en',
): { answer: ExplainAnswer } | { why: string } {
  const given = answer as Partial<Record<keyof ExplainAnswer, unknown>> | null
  const shaped =
    typeof given === 'object' &&
    given !== null &&
    typeof given.cause === 'string' &&
    given.cause !== '' &&
    CATEGORIES.includes(given.category as string) &&
    typeof given.next === 'string' &&
    Array.isArray(given.evidence) &&
    given.evidence.length > 0 &&
    given.evidence.every(
      (one: unknown) =>
        typeof one === 'object' &&
        one !== null &&
        typeof (one as { ref?: unknown }).ref === 'string' &&
        typeof (one as { says?: unknown }).says === 'string',
    )
  if (!shaped) {
    return {
      why:
        language === 'zh'
          ? '答案不是 { cause, category, evidence: [{ ref, says }], next } 的格式，或者没有出处'
          : 'the answer is not { cause, category, evidence: [{ ref, says }], next }, or cites nothing',
    }
  }
  const evidence = (given.evidence as { ref: string; says: string }[]).map(({ ref, says }) => ({
    ref,
    says,
  }))
  const unknown = evidence.filter(({ ref }) => !cited(ref, taskDir)).map(({ ref }) => ref)
  if (unknown.length > 0) {
    return {
      why:
        language === 'zh'
          ? `答案引用了证据里没有的：${unknown.join('、')}`
          : `the answer cites what the evidence does not have: ${unknown.join(', ')}`,
    }
  }
  return {
    answer: {
      cause: given.cause as string,
      category: given.category as ExplainAnswer['category'],
      evidence,
      next: given.next as string,
    },
  }
}

/** What to explain, and with what */
export interface ExplainInput {
  runDir: string
  /** The case's directory in the run, as run.json names it */
  dir: string
  judge: CommandConfig
  /** The directory of turtle.config.ts, which the command runs in */
  project: string
  /** Where the cases' md are */
  cases: string
  /** For tests */
  timeoutMs?: number
  kill?: typeof process.kill
}

/** Whether the md is other than the one the run locked: undefined where that cannot be told */
function mdChanged(md: string, lock: Record<string, string> | undefined): boolean | undefined {
  if (lock === undefined || Object.keys(lock).length === 0) return undefined
  const { steps, ctxHash } = parseCase(md)
  const now: Record<string, string> = Object.fromEntries([
    ['ctx', ctxHash],
    ...steps.map(({ hash }, i) => [`s${i + 1}`, hash]),
  ])
  return Object.keys({ ...lock, ...now }).some((key) => lock[key] !== now[key])
}

/** Explains why the case failed: explain.json as it ends. A case the run does not have, or that did
 *  not fail in a step, is USAGE, and so is one whose explanation is under way */
export async function explain(input: ExplainInput): Promise<Explained> {
  const { runDir, dir, judge, project, cases, kill = process.kill } = input
  const timeoutMs = input.timeoutMs ?? TIMEOUT
  const run = JSON.parse(readFileSync(join(runDir, 'run.json'), 'utf8')) as RunRecord
  const entry = run.cases.find((one) => one.dir === dir)
  if (entry === undefined) {
    throw new TurtleError('USAGE', `${dir} is no case of ${runDir}`, {
      hint: `run.json names ${run.cases.map((one) => one.dir).join(', ')}`,
    })
  }
  const { failure } = entry
  if (entry.result !== 'failed' || failure === null) {
    throw new TurtleError('USAGE', `${dir} did not fail in ${runDir}`, {
      hint: 'turtle explain explains a case that failed',
    })
  }
  if (failure.step === null) {
    throw new TurtleError('USAGE', `${dir} failed outside every step`, {
      hint: "No step's evidence is of it: run.json and trace.md say what failed it",
    })
  }
  const caseDir = join(runDir, dir)
  const file = join(caseDir, 'explain.json')
  const before = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Explained) : null
  if (before?.status === 'running' && before.pid !== undefined && alive(before.pid, kill)) {
    throw new TurtleError(
      'USAGE',
      `the explanation of ${dir} is under way already, by process ${before.pid}`,
      { hint: 'explain.json says how it ends' },
    )
  }
  const startedAt = new Date().toISOString()
  const write = (explained: Explained) =>
    writeFileSync(file, `${JSON.stringify(explained, null, 2)}\n`)
  write({ status: 'running', startedAt, pid: process.pid, prompt: EXPLAIN_PROMPT })

  // What a call before left there is no evidence of this one's
  const taskDir = join(caseDir, 'explain')
  rmSync(taskDir, { recursive: true, force: true })
  mkdirSync(taskDir, { recursive: true })
  const md = read(join(cases, `${entry.id}.md`))
  const record = read(join(caseDir, 'case.json'))
  const lock = record === undefined ? undefined : (JSON.parse(record) as CaseRecord).lock
  const changed = md === undefined ? undefined : mdChanged(md, lock)
  // What turtle says where no explanation came is in the md's language, as the AI's answer is
  const language = (md === undefined ? null : parseCase(md).language) ?? 'en'
  writeFileSync(
    join(taskDir, 'failure.json'),
    `${JSON.stringify(
      {
        step: failure.step,
        code: failure.code,
        message: failure.message,
        expect: failure.expect,
        ...(changed === true && { mdChanged: true }),
      },
      null,
      2,
    )}\n`,
  )
  if (md !== undefined) writeFileSync(join(taskDir, 'case.md'), md)
  const stepDir = join(caseDir, `step-${failure.step}`)
  for (const name of COPIED) {
    if (existsSync(join(stepDir, name))) copyFileSync(join(stepDir, name), join(taskDir, name))
  }
  const net = read(join(stepDir, 'net.jsonl'))
  if (net !== undefined) writeFileSync(join(taskDir, 'net.jsonl'), slimNet(net))

  const out = join(taskDir, 'answer.json')
  const values: Record<string, string> = {
    from:
      `Case ${`${entry.id} ${entry.title ?? ''}`.trim()} failed in step ${failure.step}` +
      `: "${failure.action ?? ''}".`,
    taskDir,
    out,
  }
  const prompt = readFileSync(PROMPT, 'utf8').replace(
    /\{\{(\w+)\}\}/g,
    (_, name: string) => values[name]!,
  )
  writeFileSync(join(taskDir, 'prompt.md'), prompt)
  const result = await runCommand(judge, { taskDir, out, project }, { prompt, timeoutMs })

  const zh = language === 'zh'
  const stderr = zh ? '见 explain/command.stderr.log' : 'see explain/command.stderr.log'
  let ended: Explained
  if (result.startError !== undefined) {
    ended = {
      status: 'error',
      startedAt,
      prompt: EXPLAIN_PROMPT,
      reason: zh
        ? `judge 的命令没启动：${result.startError}，${stderr}`
        : `the judge's command did not start: ${result.startError}, ${stderr}`,
    }
  } else if (result.timedOut) {
    const seconds = timeoutMs / 1000
    ended = {
      status: 'error',
      startedAt,
      prompt: EXPLAIN_PROMPT,
      reason: zh
        ? `judge 的命令超过 ${seconds} 秒没答完，被停了，${stderr}`
        : `the judge's command did not answer within ${seconds} s and was stopped, ${stderr}`,
    }
  } else if (result.noAnswer !== undefined) {
    const missing = result.noAnswer === 'missing'
    const what = {
      zh: missing ? '没写出答案' : '写出的答案不是 JSON',
      en: missing ? 'wrote no answer' : 'wrote an answer that is no JSON',
    }
    ended = {
      status: 'error',
      startedAt,
      prompt: EXPLAIN_PROMPT,
      reason: zh
        ? `judge 的命令退出码 ${result.exitCode}，${what.zh}，${stderr}`
        : `the judge's command exited with code ${result.exitCode} and ${what.en}, ${stderr}`,
    }
  } else {
    const checked = checkAnswer(result.answer, taskDir, language)
    ended =
      'why' in checked
        ? { status: 'inconclusive', startedAt, prompt: EXPLAIN_PROMPT, reason: checked.why }
        : { status: 'done', startedAt, prompt: EXPLAIN_PROMPT, answer: checked.answer }
  }
  ended = { ...ended, endedAt: new Date().toISOString() }
  write(ended)
  recordCall(runDir, {
    kind: 'explain',
    case: entry.id,
    project: entry.project,
    step: failure.step,
    k: 1,
    ms: result.ms,
    exitCode: result.exitCode,
    outcome: ended.status !== 'error' ? ended.status : result.timedOut ? 'timeout' : 'unavailable',
  })
  return ended
}

/** turtle explain <run> | --last --case <dir>: the case's failure explained, with the config's
 *  judge. A config without one is said, and nothing else done. `cwd` is where turtle.config.ts is */
export async function explainRun(
  args: string[],
  { last = false, case: dir }: { last?: boolean; case?: string },
  { cwd }: { cwd: string },
): Promise<{ data: Explained | null; text: string }> {
  if (args.length + (last ? 1 : 0) !== 1 || dir === undefined) {
    throw new TurtleError(
      'USAGE',
      'turtle explain takes a run directory, or --last, and --case <dir>',
      {
        hint: "turtle explain --last --case <id>/<project> explains that case's failure in the last run",
      },
    )
  }
  const { runs, cases, judge } = (await loadConfig(cwd)).metadata.turtle
  if (judge === undefined) {
    return {
      data: null,
      text: "turtle.config.ts has no judge: turtle explain runs the judge's command, and there is none\n",
    }
  }
  const runDir = last ? lastRun(runs) : resolve(cwd, args[0]!)
  if (!existsSync(join(runDir, 'run.json'))) {
    throw new TurtleError('USAGE', `${relative(cwd, runDir)} has no run.json`, {
      hint: 'turtle explain takes a directory turtle run wrote under runs/',
    })
  }
  const explained = await explain({ runDir, dir, judge, project: cwd, cases })
  const file = relative(cwd, join(runDir, dir, 'explain.json'))
  if (explained.status === 'error') {
    throw new TurtleError(
      'JUDGE_UNAVAILABLE',
      `the explanation of ${dir} did not come: ${explained.reason}`,
      {
        hint: `${file} has it, and explain/ beside it what the command was given and said`,
        data: explained,
      },
    )
  }
  const { answer } = explained
  const lines =
    answer === undefined
      ? [`${dir}: inconclusive: ${explained.reason}`]
      : [
          `${dir}: done, ${answer.category} (the AI's inference: check its evidence)`,
          `  ${answer.cause}`,
          ...answer.evidence.map(({ ref, says }) => `  ${ref}  ${says}`),
          `  next: ${answer.next}`,
        ]
  lines.push(`explain.json: ${file}`)
  return { data: explained, text: `${lines.join('\n')}\n` }
}
