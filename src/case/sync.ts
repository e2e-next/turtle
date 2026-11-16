// turtle sync (spec case/, A§4.2): whether each case's ts still does what its md says. The lock on
// the first line of the ts holds the hashes of the md it was translated from, so a change to the md
// shows, step by step; the structure of the ts stands in for what no hash sees, such as a step it
// left out or one with no expect. --check reports; --accept writes the lock, once the structure
// holds. Nothing here runs a case or reaches a device: tunnel, if any, is asked about recordings.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import type { NetConfig } from '../config.ts'
import { TurtleError } from '../errors.ts'
import { loadConfig } from '../load-config.ts'
import { type Bound, bind, type CaseCall, readLock } from './bind.ts'
import { type CaseStep, networkFile, type ParsedCase, parseCase } from './load.ts'

/** Where a case stands. stale is a lock behind the md, the ts behind the md that turtle run marks
 *  (AC 11); invalid, a structure that does not hold; draft, a draft not translated yet */
export type SyncState = 'synced' | 'stale' | 'unlocked' | 'invalid' | 'draft'

export type Rule =
  | 'md-without-ts'
  | 'ts-without-md'
  | 'one-ts-per-case'
  | 'one-case-per-ts'
  | 'ts-parse'
  | 'step-calls'
  | 'direct-expect'
  | 'network-file'
  | 'unlocked'
  | 'lock-drift'
  | 'outside-step'
  | 'net-key'
  | 'ai-only'
  | 'act-unchecked'

export interface Problem {
  /** The md's or the ts's, whichever has the line, relative to the directory of turtle.config.ts */
  file: string
  line: number
  level: 'error' | 'warning'
  rule: Rule
  /** An error's, from the spec's table */
  code?: 'SYNC_DRIFT' | 'SYNC_UNLOCKED' | 'STEP_MISMATCH'
  message: string
}

export interface CaseSync {
  /** null for a ts that does not parse, whose case cannot be told */
  id: string | null
  md: string | null
  ts: string | null
  state: SyncState
  problems: Problem[]
}

/** The errors --accept puts right, which is why the structure it checks first leaves them out */
const LOCK_RULES: readonly Rule[] = ['unlocked', 'lock-drift']

interface Md {
  file: string
  md: ParsedCase
}

interface Ts {
  file: string
  path: string
  source: string
  bound: Bound
}

interface Project {
  /** The directory of turtle.config.ts */
  root: string
  /** The cases directory, relative to root */
  cases: string
  /** By the name of the file, which is the id test.case reads a md by */
  mds: Map<string, Md>
  tss: Ts[]
  net: NetConfig
}

/** The md files of the cases directory, as test.case reads them, and the case files under testDir,
 *  at any depth, as Playwright finds them */
async function loadProject(root: string): Promise<Project> {
  const config = await loadConfig(root)
  const { cases, net } = config.metadata.turtle
  const list = (dir: string, recursive: boolean) =>
    existsSync(dir)
      ? readdirSync(dir, { recursive, encoding: 'utf8' })
          .sort()
          .map((name) => join(dir, name))
      : []
  const mds = list(cases, false)
    .filter((path) => path.endsWith('.md'))
    .map((path): [string, Md] => [
      basename(path, '.md'),
      { file: relative(root, path), md: parseCase(readFileSync(path, 'utf8')) },
    ])
  const tss = list(config.testDir, true)
    .filter((path) => /\.(?:test|spec)\.ts$/.test(path))
    .map((path) => {
      const source = readFileSync(path, 'utf8')
      return { file: relative(root, path), path, source, bound: bind(source) }
    })
  return { root, cases: relative(root, cases), mds: new Map(mds), tss, net }
}

/** The test.case calls of the case `id`, with the ts of each */
const bindings = (id: string, { tss }: Project) =>
  tss.flatMap((ts) => ts.bound.cases.filter((call) => call.id === id).map((call) => ({ ts, call })))

const error = (
  file: string,
  line: number,
  rule: Rule,
  code: NonNullable<Problem['code']>,
  message: string,
): Problem => ({ file, line, level: 'error', rule, code, message })

const warning = (file: string, line: number, rule: Rule, message: string): Problem => ({
  file,
  line,
  level: 'warning',
  rule,
  message,
})

/** In the order of a compiler's: by file, then by line */
const byPlace = (a: Problem, b: Problem) =>
  a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1

/** The step calls against the md's steps: 1 to N, each once, in order (STEP_MISMATCH); and each
 *  step the md expects something of calls expect itself */
function stepProblems({ file }: Ts, call: CaseCall, { steps }: ParsedCase): Problem[] {
  const problems: Problem[] = []
  const mismatch = (line: number, message: string) =>
    problems.push(error(file, line, 'step-calls', 'STEP_MISMATCH', message))
  const called = new Set<number>()
  let last = 0
  for (const { n, line, expects, aiOnly, unchecked = [] } of call.steps) {
    if (aiOnly) {
      const message =
        `step(${n})'s only assertion is expect.ai: assert what a tier 0 matcher can as well, ` +
        'and leave expect.ai what it cannot'
      problems.push(warning(file, line, 'ai-only', message))
    }
    for (const at of unchecked) {
      const message =
        'agent.act() with no tier 0 expect after it in its step: check what it did, a state or ' +
        'the request it sent'
      problems.push(warning(file, at, 'act-unchecked', message))
    }
    const step = n === null ? undefined : steps[n - 1]
    if (n === null) {
      mismatch(line, "step() takes the md step's number, written as a number")
    } else if (step === undefined) {
      mismatch(line, `step(${n}): the md has no step ${n}, its steps are 1 to ${steps.length}`)
    } else if (called.has(n)) {
      mismatch(line, `step(${n}) again: each step of the md has one step()`)
    } else {
      if (n < last) mismatch(line, `step(${n}) after step(${last}): the steps go in the md's order`)
      called.add(n)
      last = Math.max(last, n)
      if (step.expect !== null && !expects) {
        const message = `step(${n}) calls no expect of its own, and the md expects: ${step.expect}`
        problems.push(error(file, line, 'direct-expect', 'SYNC_DRIFT', message))
      }
    }
  }
  for (const [i, { action }] of steps.entries()) {
    const n = i + 1
    if (!called.has(n)) mismatch(call.line, `no step(${n}) for step ${n} of the md: ${action}`)
  }
  return problems
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/** What `ctx` covers, as the md has it now */
function contextText({ network, preconditions, networkExpectations }: ParsedCase): string {
  const parts: [string, string | null][] = [
    ['network', network],
    ['preconditions', preconditions],
    ['network expectations', networkExpectations],
  ]
  return parts
    .flatMap(([name, text]) => (text === null ? [] : `${name}: ${oneLine(text)}`))
    .join('; ')
}

const stepText = ({ action, expect }: CaseStep) =>
  expect === null ? action : `${action}; expect: ${expect}`

/** The lock against the md: each part that changed since --accept wrote it, at its line in the md
 *  and with its text now, since the lock keeps hashes and not what they were made of */
function lockProblems(ts: Ts, id: string, { file, md }: Md): Problem[] {
  const { lock } = ts.bound
  if (lock === null) {
    const message =
      `no lock on the first line: turtle sync --accept ${id} writes it, ` + 'once the case passes'
    return [error(ts.file, 1, 'unlocked', 'SYNC_UNLOCKED', message)]
  }
  if (lock.id !== id) {
    const message = `the lock is ${lock.id}'s, and this ts declares ${id}`
    return [error(ts.file, 1, 'lock-drift', 'SYNC_DRIFT', message)]
  }
  const drift = (line: number, message: string) =>
    error(file, line, 'lock-drift', 'SYNC_DRIFT', message)
  const problems: Problem[] = []
  if (lock.hashes.ctx !== md.ctxHash) {
    const message = `the context changed since the lock: ${contextText(md)}`
    problems.push(drift(md.lines.preconditions ?? 1, message))
  }
  const locked = Object.keys(lock.hashes).map((name) => Number(/^s(\d+)$/.exec(name)?.[1] ?? 0))
  for (let n = 1; n <= Math.max(md.steps.length, ...locked); n++) {
    const was = lock.hashes[`s${n}`]
    const step = md.steps[n - 1]
    if (step === undefined) {
      const message = `step ${n} is gone from the md since the lock`
      if (was !== undefined) problems.push(drift(md.lines.steps ?? 1, message))
    } else if (was === undefined) {
      problems.push(drift(step.actionLine, `step ${n} is new since the lock: ${stepText(step)}`))
    } else if (was !== step.hash) {
      problems.push(drift(step.actionLine, `step ${n} changed since the lock: ${stepText(step)}`))
    }
  }
  return problems
}

function stateOf(problems: readonly Problem[], draft: boolean): SyncState {
  const errors = problems.flatMap(({ level, rule }) => (level === 'error' ? rule : []))
  if (errors.includes('lock-drift')) return 'stale'
  if (errors.some((rule) => !LOCK_RULES.includes(rule))) return 'invalid'
  if (errors.length > 0) return 'unlocked'
  return draft ? 'draft' : 'synced'
}

function checkCase(id: string, project: Project): CaseSync {
  const md = project.mds.get(id)
  const bound = bindings(id, project)
  const problems: Problem[] = []
  for (const { ts, call } of bound) {
    if (md === undefined) {
      const message = `test.case('${id}') has no md: there is no ${join(project.cases, `${id}.md`)}`
      problems.push(error(ts.file, call.line, 'ts-without-md', 'SYNC_DRIFT', message))
      continue
    }
    const others = bound.filter((other) => other.ts !== ts).map((other) => other.ts.file)
    if (others.length > 0) {
      const message = `test.case('${id}') is in ${others.join(', ')} as well: a case has one ts`
      problems.push(error(ts.file, call.line, 'one-ts-per-case', 'SYNC_DRIFT', message))
    }
    if (ts.bound.cases.length > 1) {
      const message =
        `this ts declares ${ts.bound.cases.length} cases: ` +
        "it holds one test.case, as its lock is one case's"
      problems.push(error(ts.file, call.line, 'one-case-per-ts', 'SYNC_DRIFT', message))
    }
    problems.push(...stepProblems(ts, call, md.md), ...lockProblems(ts, id, md))
    for (const line of call.outside) {
      const message = 'an await outside every step: --to-step does not stop it'
      problems.push(warning(ts.file, line, 'outside-step', message))
    }
  }
  if (md !== undefined) {
    const { network, lines, status } = md.md
    if (bound.length === 0 && status !== 'draft') {
      const message =
        `no ts declares test.case('${id}'): ` + 'translate the case, or mark it status: draft'
      problems.push(error(md.file, lines.id ?? 1, 'md-without-ts', 'SYNC_DRIFT', message))
    }
    if (network !== null && !existsSync(networkFile(project.root, network))) {
      const message =
        `the network file ${network} does not exist: ` +
        'the path is relative to the directory of turtle.config.ts'
      problems.push(error(md.file, lines.network!, 'network-file', 'SYNC_DRIFT', message))
    }
  }
  return {
    id,
    md: md?.file ?? null,
    ts: bound[0]?.ts.file ?? null,
    state: stateOf(problems, md?.md.status === 'draft' && bound.length === 0),
    problems: problems.sort(byPlace),
  }
}

/** Whether a ts that does not parse, and so declares no case anyone can tell, may be the case
 *  `id`'s: its source has the id in quotes, as test.case takes it */
function namesId({ tss }: Project, file: string | null, id: string): boolean {
  const source = tss.find((ts) => ts.file === file)?.source ?? ''
  return ["'", '"', '`'].some((quote) => source.includes(`${quote}${id}${quote}`))
}

/** Every case, by id, and then each ts that does not parse */
function checkAll(project: Project): CaseSync[] {
  const declared = project.tss.flatMap(({ bound }) => bound.cases.map(({ id }) => id))
  const ids = [...new Set([...project.mds.keys(), ...declared])].sort()
  const unparsed = project.tss.flatMap(({ file, bound }): CaseSync[] => {
    if (bound.error === null) return []
    const message = `the ts does not parse: ${bound.error.message}`
    const problems = [error(file, bound.error.line, 'ts-parse', 'SYNC_DRIFT', message)]
    return [{ id: null, md: null, ts: file, state: 'invalid', problems }]
  })
  return [...ids.map((id) => checkCase(id, project)), ...unparsed]
}

/** A rule key in its parts, read as tunnel reads it: METHOD:[host[:port]]/path, the method in upper
 *  case, the host in lower case and empty for any host */
function readKey(key: string) {
  const [, method, authority, path] = /^([^:]*):([^/]*)(\/.*)$/.exec(key) ?? []
  if (method === undefined || authority === undefined || path === undefined) return undefined
  const [, host = authority, port] = /^(.*):(\d+)$/.exec(authority) ?? []
  return { method: method.toUpperCase(), host: host === '*' ? '' : host.toLowerCase(), port, path }
}

type Key = NonNullable<ReturnType<typeof readKey>>

/** tunnel's one wildcard: `*` is any run of characters, a / included */
const glob = (pattern: string, value: string) =>
  new RegExp(
    `^${pattern
      .split('*')
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')}$`,
    's',
  ).test(value)

/** Whether the rule `rule` answers a request to `request`, its host and path taken as written */
const answers = (rule: Key, request: Key) =>
  rule.method === request.method &&
  (rule.port === undefined || request.port === undefined || rule.port === request.port) &&
  (rule.host === '' || glob(rule.host, request.host)) &&
  glob(rule.path, request.path)

/** Whether two keys reach the same request: a key in a case can be a pattern as well, since it
 *  filters the log */
function overlaps(a: string, b: string): boolean {
  const [one, other] = [readKey(a), readKey(b)]
  return one !== undefined && other !== undefined && (answers(one, other) || answers(other, one))
}

/** The rule keys of the scenario a md names: none from a file that is not there, which is an error
 *  of its own, or one that does not read */
function scenarioKeys(root: string, network: string | null): string[] {
  if (network === null) return []
  try {
    const { mocks } = JSON.parse(readFileSync(networkFile(root, network), 'utf8')) as {
      mocks: { key?: unknown }[]
    }
    return mocks.flatMap(({ key }) => (typeof key === 'string' ? key : []))
  } catch {
    return []
  }
}

/** Whether tunnel holds a recording the key matches, in the session turtle.config.ts names, or in
 *  any without one: undefined when no tunnel answers */
async function recorded(
  { adminUrl, session }: Exclude<NetConfig, false>,
  key: string,
): Promise<boolean | undefined> {
  const query = new URLSearchParams({ key, ...(session !== undefined && { session }) })
  try {
    const response = await fetch(`${adminUrl}/__admin__/recordings?${query}`)
    // A key tunnel cannot read is refused: it is in no recording
    const { count } = (await response.json()) as { count?: number }
    return response.ok && (count ?? 0) > 0
  } catch {
    return undefined
  }
}

/** A warning for each net key in neither the scenario of its md nor the recordings, once per key
 *  and case. With no tunnel answering, the recordings are not looked at, and one warning says so */
async function keyWarnings(found: readonly CaseSync[], project: Project): Promise<void> {
  const { net, root } = project
  // Read where net is known to be a tunnel's: a tunnel that did not answer is one turtle.config.ts
  // names
  const adminUrl = net === false ? undefined : net.adminUrl
  const answers = new Map<string, boolean | undefined>()
  /** Asked once for each key */
  const lookUp = async (key: string) => {
    if (net === false) return false
    if (!answers.has(key)) answers.set(key, await recorded(net, key))
    return answers.get(key)
  }
  let unanswered = false
  for (const entry of found) {
    const md = entry.id === null ? undefined : project.mds.get(entry.id)
    if (entry.id === null || md === undefined) continue
    const rules = scenarioKeys(root, md.md.network)
    const seen = new Set<string>()
    for (const { ts, call } of bindings(entry.id, project)) {
      for (const { key, line } of call.keys) {
        if (unanswered || seen.has(key) || rules.some((rule) => overlaps(rule, key))) continue
        seen.add(key)
        const answer = await lookUp(key)
        if (answer === true) continue
        unanswered = answer === undefined
        const message = unanswered
          ? `no tunnel answers at ${adminUrl}: ` +
            'the recordings were not checked for the net keys outside the scenario'
          : `net key ${key} is in neither the scenario nor the recordings`
        entry.problems.push(warning(ts.file, line, 'net-key', message))
      }
    }
    entry.problems.sort(byPlace)
  }
}

/** The lock of a md, as --accept writes it */
function lockLine(id: string, { ctxHash, steps }: ParsedCase): string {
  const hashes = steps.map(({ hash }, i) => `s${i + 1}=${hash}`)
  return [`// turtle-lock: ${id}`, `ctx=${ctxHash}`, ...hashes].join(' ')
}

/** The source with `lock` as its first line: in place of the lock there, or above the rest */
function withLock(source: string, lock: string): string {
  const first = source.split('\n', 1)[0]!
  return readLock(first) === null ? `${lock}\n${source}` : lock + source.slice(first.length)
}

/** What the command ends with, as cli.ts prints it */
interface Output {
  data: unknown
  text: string
}

export interface SyncOptions {
  check?: boolean
  accept?: boolean
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

const usage = (message: string) =>
  new TurtleError('USAGE', message, { hint: 'turtle sync --check | --accept [id]' })

/** turtle sync --check | --accept [id], in `cwd`, the directory of turtle.config.ts. An error fails
 *  it, with SYNC_UNLOCKED when every error is a missing lock and SYNC_DRIFT otherwise. --accept
 *  writes the lock of each case only when the structure of every case it was given holds */
export async function sync(
  args: readonly string[],
  { check, accept }: SyncOptions,
  { cwd }: { cwd: string },
): Promise<Output> {
  if (Boolean(check) === Boolean(accept)) throw usage('sync takes one of --check and --accept')
  if (check && args.length > 0) throw usage('sync --check takes no id: it checks every case')
  if (args.length > 1) throw usage('sync --accept takes one id at most')
  const project = await loadProject(cwd)
  const [id] = args
  const found = checkAll(project).filter(
    (entry) =>
      id === undefined || entry.id === id || (entry.id === null && namesId(project, entry.ts, id)),
  )
  if (id !== undefined && found.length === 0) {
    throw new TurtleError('CASE_NOT_FOUND', `no md and no ts of ${id}`, {
      hint: 'A case is <id>.md in the cases directory, and the ts whose test.case has its id',
    })
  }
  await keyWarnings(found, project)

  const broken = found.some(({ problems }) =>
    problems.some(({ level, rule }) => level === 'error' && !LOCK_RULES.includes(rule)),
  )
  const locked: string[] = []
  if (accept && !broken) {
    for (const entry of found) {
      const md = entry.id === null ? undefined : project.mds.get(entry.id)
      // At most one: a second is an error of the structure
      const [binding] = entry.id === null ? [] : bindings(entry.id, project)
      if (md === undefined || binding === undefined) continue
      const source = withLock(binding.ts.source, lockLine(binding.call.id, md.md))
      if (source !== binding.ts.source) {
        writeFileSync(binding.ts.path, source)
        locked.push(binding.call.id)
      }
      entry.problems = entry.problems.filter(({ rule }) => !LOCK_RULES.includes(rule))
      entry.state = stateOf(entry.problems, false)
    }
  }

  const problems = found.flatMap((entry) => entry.problems)
  const errors = problems.filter(({ level }) => level === 'error')
  const written = accept && !broken
  const data = {
    cases: found,
    errors: errors.length,
    warnings: problems.length - errors.length,
    ...(written && { locked }),
  }
  // Each case that is not synced by its state, as --json has it (iter-1), then a compiler's lines,
  // so that an editor or a terminal can take a person to each problem
  const lines = [
    ...found
      .filter(({ state }) => state !== 'synced')
      .map(({ id, ts, state }) => `${id ?? ts}: ${state}`),
    ...problems.map(
      ({ file, line, level, message, rule }) => `${file}:${line}: ${level} ${message} [${rule}]`,
    ),
  ]
  const summary = [
    count(found.length, 'case'),
    count(errors.length, 'error'),
    count(data.warnings, 'warning'),
    ...(written ? [`${count(locked.length, 'lock')} written`] : []),
  ].join(', ')
  if (errors.length > 0) {
    const code = errors.every((problem) => problem.code === 'SYNC_UNLOCKED')
      ? 'SYNC_UNLOCKED'
      : 'SYNC_DRIFT'
    const message = accept ? `${summary}; no lock written` : summary
    throw new TurtleError(code, message, { data, text: lines.join('\n') })
  }
  return { data, text: [...lines, summary, ''].join('\n') }
}

/** Each case's state and its ts, by its id: turtle run marks a case whose ts is behind its md
 *  (AC 11), and has no ts to run for one not translated yet */
export async function syncStates(
  cwd: string,
): Promise<Map<string, Pick<CaseSync, 'state' | 'ts'>>> {
  const found = checkAll(await loadProject(cwd))
  return new Map(
    found.flatMap(({ id, state, ts }) => (id === null ? [] : [[id, { state, ts }] as const])),
  )
}

/** Why the case `id` has no ts, where a ts that may be its own does not parse: the problem sync
 *  --check reports at the line the parser names. turtle run says it in place of "no ts" */
export async function unparsedTs(cwd: string, id: string): Promise<Problem | undefined> {
  const project = await loadProject(cwd)
  const found = checkAll(project).find(
    (entry) => entry.id === null && namesId(project, entry.ts, id),
  )
  return found?.problems[0]
}
