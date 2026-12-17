// The command backend (local-ai-core, design 3): what expect.ai and agent.act run a model through.
// turtle writes a task directory, prompt.md and the inputs; starts a headless command, `claude -p` or
// `codex exec`, by its argv and never through a shell, in the project's directory, with the prompt
// on its stdin; and reads the answer the command writes, as JSON, to $TURTLE_OUT. turtle reads
// nothing of the CLI's own output, which it keeps redacted beside the task, so that any agent that
// writes a file answers the same way. A command past its time is killed with every process it
// started. Each call goes to the run's ai-calls.jsonl, which run.json sums up.
import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { redaction } from '../redact.ts'

/** A command as turtle.config.ts gives it, judge's or executor's */
export interface CommandConfig {
  /** argv: the program, then its arguments, where {taskDir}, {out}, {session} and {project} are
   *  replaced, so that a permission rule can name the task's paths */
  command: string[]
  /** The command's environment, over turtle's: a variable set to null is taken out, an API key say,
   *  which sends the command to its subscription */
  env?: Record<string, string | null>
}

/** Where a call works: its task directory, the answer's file, the project's directory, and for an
 *  executor the session it acts through */
export interface CallPlaces {
  taskDir: string
  out: string
  project: string
  session?: string
}

/** How a command ended */
export interface CommandResult {
  /** null for one killed, or one that never started */
  exitCode: number | null
  ms: number
  timedOut: boolean
  /** Why it did not start: its program is not there, say */
  startError?: string
  /** What it wrote to $TURTLE_OUT, parsed: undefined for nothing there, or nothing that parses */
  answer?: unknown
  /** Why there is no answer: no file, or one that is not JSON */
  noAnswer?: 'missing' | 'not-json'
}

/** How long a command killed for its time gets to stop before it is killed outright, in ms */
const GRACE = 3_000

const PLACES = ['taskDir', 'out', 'session', 'project'] as const

/** The argv with each place it names filled in */
export function argvFor(command: readonly string[], places: CallPlaces): string[] {
  return command.map((arg) =>
    PLACES.reduce((done, place) => done.replaceAll(`{${place}}`, places[place] ?? ''), arg),
  )
}

/** The environment the command runs in: turtle's, the config's over it, a null taking a variable
 *  out, and where the task is */
export function envFor(
  env: CommandConfig['env'],
  { taskDir, out, session }: CallPlaces,
  base: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = { ...base }
  for (const [name, value] of Object.entries(env ?? {})) {
    if (value === null) delete result[name]
    else result[name] = value
  }
  result.TURTLE_TASK_DIR = taskDir
  result.TURTLE_OUT = out
  if (session !== undefined) result.TURTLE_SESSION = session
  return result
}

/** The JSON in an answer: as it is, or inside one ``` fence, as a model may write it */
export function parseAnswer(text: string): unknown {
  const fenced = /^\s*```[a-z]*\n([\s\S]*?)\n```\s*$/.exec(text)
  return JSON.parse(fenced === null ? text : fenced[1]!)
}

/** Kills the process group the command leads: whatever it started goes with it */
function killGroup(pid: number | undefined, signal: NodeJS.Signals): void {
  if (pid === undefined) return
  try {
    process.kill(-pid, signal)
  } catch {
    // Gone already
  }
}

/** The process groups of the commands running now. They are detached, so that a timeout kills
 *  each whole, and so nothing kills them with turtle's process: this does, as it exits, or as a
 *  signal ends it, a worker torn down or a run stopped. Else an executor would go on acting on the
 *  device under the next case */
const running = new Set<number>()

function killRunning(): void {
  for (const pid of running) killGroup(pid, 'SIGKILL')
  running.clear()
}

let watching = false

function watchExit(): void {
  if (watching) return
  watching = true
  process.on('exit', killRunning)
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.once(signal, () => {
      killRunning()
      // As the signal would have, with no listener of turtle's: one of the runner's goes on
      if (process.listenerCount(signal) === 0) process.kill(process.pid, signal)
    })
  }
}

/** Runs the command on the prompt, and reads its answer. Its stdout and stderr go, redacted, to
 *  command.stdout.log and command.stderr.log in the task directory */
export async function runCommand(
  config: CommandConfig,
  places: CallPlaces,
  { prompt, timeoutMs }: { prompt: string; timeoutMs: number },
): Promise<CommandResult> {
  const [program, ...args] = argvFor(config.command, places)
  mkdirSync(places.taskDir, { recursive: true })
  // An answer a call before left there is no answer of this one's
  rmSync(places.out, { force: true })
  watchExit()
  const started = performance.now()
  const child = spawn(program!, args, {
    cwd: places.project,
    env: envFor(config.env, places),
    // A group of its own, which a timeout kills whole
    detached: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  if (child.pid !== undefined) running.add(child.pid)
  const stdout: Buffer[] = []
  const stderr: Buffer[] = []
  child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk))
  child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk))
  // A command that does not read its stdin closes it under turtle's write
  child.stdin.on('error', () => {})
  child.stdin.end(prompt)

  let timedOut = false
  const timers: NodeJS.Timeout[] = []
  const ended = new Promise<{ code: number | null; error?: Error }>((resolve) => {
    child.once('error', (error) => resolve({ code: null, error }))
    child.once('close', (code) => resolve({ code }))
  })
  timers.push(
    setTimeout(() => {
      timedOut = true
      killGroup(child.pid, 'SIGTERM')
      timers.push(setTimeout(() => killGroup(child.pid, 'SIGKILL'), GRACE))
    }, timeoutMs),
  )
  const { code, error } = await ended
  for (const timer of timers) clearTimeout(timer)
  // What it left running in its group goes too
  killGroup(child.pid, 'SIGKILL')
  if (child.pid !== undefined) running.delete(child.pid)
  const ms = Math.round(performance.now() - started)

  const redact = redaction()
  const logs = { stdout, stderr }
  for (const [name, chunks] of Object.entries(logs)) {
    writeFileSync(
      join(places.taskDir, `command.${name}.log`),
      redact.text(Buffer.concat(chunks).toString('utf8')),
    )
  }
  const result: CommandResult = { exitCode: timedOut ? null : code, ms, timedOut }
  if (error !== undefined) return { ...result, startError: error.message }
  if (!existsSync(places.out)) return { ...result, noAnswer: 'missing' }
  try {
    return { ...result, answer: parseAnswer(readFileSync(places.out, 'utf8')) }
  } catch {
    return { ...result, noAnswer: 'not-json' }
  }
}

/** A call of a model, as ai-calls.jsonl has it and run.json sums it up */
export interface AiCall {
  kind: 'judge' | 'act' | 'explain'
  case: string
  project: string
  step: number
  /** The step's how manyth expect.ai or agent.act */
  k: number
  /** act's: whether the replay cache had it, it was stale, or it ran live */
  cache?: 'hit' | 'stale' | 'live'
  ms: number
  /** The command's, for a call that ran one */
  exitCode?: number | null
  /** holds, fails, inconclusive; done, blocked; an explanation's done or inconclusive; or what
   *  stopped it: budget, loop, timeout, unavailable */
  outcome: string
}

/** Adds a call to the run's ai-calls.jsonl: none outside turtle run */
export function recordCall(runDir: string | undefined, call: AiCall): void {
  if (runDir === undefined) return
  appendFileSync(join(runDir, 'ai-calls.jsonl'), `${JSON.stringify(call)}\n`)
}

/** run.json's ai: each call, and in brief, the verdicts, the act calls by how each ran, and the
 *  time they took */
export interface AiUsage {
  calls: AiCall[]
  verdicts: number
  act: { live: number; hit: number; stale: number }
  ms: number
}

/** The run's ai-calls.jsonl, summed up */
export function aiUsage(runDir: string): AiUsage {
  const file = join(runDir, 'ai-calls.jsonl')
  const calls = existsSync(file)
    ? readFileSync(file, 'utf8')
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line) as AiCall)
    : []
  const acts = calls.filter(({ kind }) => kind === 'act')
  const count = (cache: AiCall['cache']) => acts.filter((call) => call.cache === cache).length
  return {
    calls,
    verdicts: calls.filter(({ kind }) => kind === 'judge').length,
    act: { live: count('live'), hit: count('hit'), stale: count('stale') },
    ms: calls.reduce((sum, { ms }) => sum + ms, 0),
  }
}
