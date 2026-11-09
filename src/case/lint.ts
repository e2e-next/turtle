// turtle lint (A§6.11): what a case md needs for turtle to bind and run it, as errors, which fail
// lint with LINT_FAILED, and what tends to make a step hard to translate, as warnings, which never
// do. A problem is worded in the language of the md's template, for the person who writes it, and
// named by its rule, for the tools that read the JSON.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'
import { TurtleError } from '../errors.ts'
import { loadConfig } from '../load-config.ts'
import { networkFile, parseCase } from './load.ts'

export type Rule =
  | 'front-matter'
  | 'id-matches-file'
  | 'sections'
  | 'step-numbers'
  | 'devices'
  | 'network-file'
  | 'one-action'
  | 'vague-expect'

export interface Problem {
  /** 1-based, in the md */
  line: number
  level: 'error' | 'warning'
  rule: Rule
  message: string
}

/** What a md is checked against, besides itself */
export interface LintContext {
  /** Its file name without .md, which has to be its id */
  name: string
  /** The project names of turtle.config.ts */
  projects: readonly string[]
  /** The directory of turtle.config.ts */
  root: string
}

/** What each front matter field holds: load.ts reads a field of another kind as missing */
const KINDS = {
  id: 'text',
  title: 'text',
  tags: 'list',
  devices: 'list',
  network: 'text',
  status: 'text',
} as const

type Field = keyof typeof KINDS

/** The fields turtle cannot do without: the id binds the md to its ts, and the title is what a
 *  person sees of the case in a run and its report. The others mean something when left out: no
 *  tags to select by, every project, no scenario, not a draft */
const REQUIRED: readonly Field[] = ['id', 'title']

/** Words that join two actions. Words, and no parse of the sentence: a step without one of these is
 *  never flagged, which misses some, rather than flag steps that are fine */
const CONJUNCTION = /并且|然后|接着|\b(?:and then|then|after that)\b/i

/** Words that say a step went well, without saying what is seen */
const VAGUE = /正常|正确|成功|\b(?:works|correct|success|ok)\b/gi

/** Quoted text is what the App shows, and none of the author's own words */
const QUOTED = /"[^"]*"|“[^”]*”/g

/** Vague words and nothing else: no quote, and no other word or number. An expect that has more
 *  says something to check, however vaguely */
function onlyVague(expect: string): boolean {
  const rest = expect.replace(VAGUE, '')
  return rest !== expect && !/["“”\p{L}\p{N}]/u.test(rest)
}

interface Messages {
  unreadable(reason: string): string
  missing(field: Field): string
  kind(field: Field): string
  id(id: string, name: string): string
  section(section: 'preconditions' | 'steps'): string
  noSteps: string
  number(expected: number, found: number): string
  device(device: string, projects: readonly string[]): string
  network(file: string): string
  conjunction(word: string): string
  vague(expect: string): string
}

const ZH: Messages = {
  unreadable: (reason) => `front matter 读不出来：${reason}`,
  missing: (field) => `front matter 缺少 ${field}`,
  kind: (field) =>
    KINDS[field] === 'list'
      ? `front matter 的 ${field} 要写成列表，比如 [a, b]`
      : `front matter 的 ${field} 要写成一段文字`,
  id: (id, name) => `id 是 ${id}，文件名是 ${name}.md：两者要一致`,
  section: (section) => `缺少 "## ${section === 'steps' ? '步骤' : '前置'}" 一节`,
  noSteps: '"## 步骤" 下没有步骤：每步写成 "1. 动作" 这样的一行',
  number: (expected, found) => `第 ${expected} 步的编号写成了 ${found}：步骤从 1 起连续编号`,
  device: (device, projects) =>
    `devices 里的 ${device} 不是 turtle.config.ts 的 project：可选的有 ${projects.join('、')}`,
  network: (file) => `network 的文件 ${file} 不存在：路径相对 turtle.config.ts 所在的目录`,
  conjunction: (word) => `动作里有"${word}"，像是两个动作：一步只写一个动作`,
  vague: (expect) => `期望只写了"${expect}"：写出要看到的文字、元素或状态`,
}

const EN: Messages = {
  unreadable: (reason) => `the front matter does not parse: ${reason}`,
  missing: (field) => `the front matter has no ${field}`,
  kind: (field) =>
    `${field} in the front matter takes ${KINDS[field] === 'list' ? 'a list, as [a, b]' : 'text'}`,
  id: (id, name) => `the id is ${id} and the file is ${name}.md: they must be the same`,
  section: (section) => `no "## ${section === 'steps' ? 'Steps' : 'Preconditions'}" section`,
  noSteps: 'no step under "## Steps": write each as a line like "1. <action>"',
  number: (expected, found) =>
    `step ${expected} is numbered ${found}: number the steps 1, 2, 3 and on`,
  device: (device, projects) =>
    `${device} in devices is not a project of turtle.config.ts: they are ${projects.join(', ')}`,
  network: (file) =>
    `the network file ${file} does not exist: ` +
    'the path is relative to the directory of turtle.config.ts',
  conjunction: (word) => `"${word}" in the action reads as two actions: one step takes one action`,
  vague: (expect) => `the expect says only "${expect}": name the text, element or state to see`,
}

/** The problems of one md, in the order of their lines */
export function lintCase(markdown: string, { name, projects, root }: LintContext): Problem[] {
  const md = parseCase(markdown)
  // Without a steps heading there is no template to follow: Chinese is the default one
  const say = md.language === 'en' ? EN : ZH
  const problems: Problem[] = []
  const error = (rule: Rule, line: number, message: string) =>
    problems.push({ line, level: 'error', rule, message })
  const warning = (rule: Rule, line: number, message: string) =>
    problems.push({ line, level: 'warning', rule, message })

  if (md.problem) {
    error('front-matter', md.problem.line, say.unreadable(md.problem.message))
  } else {
    for (const field of Object.keys(KINDS) as Field[]) {
      const line = md.lines[field]
      if (md[field] !== null) continue
      if (line !== undefined) error('front-matter', line, say.kind(field))
      else if (REQUIRED.includes(field)) error('front-matter', 1, say.missing(field))
    }
  }
  if (md.id !== null && md.id !== name) error('id-matches-file', md.lines.id!, say.id(md.id, name))

  if (md.preconditions === null) error('sections', 1, say.section('preconditions'))
  if (md.lines.steps === undefined) error('sections', 1, say.section('steps'))
  else if (md.steps.length === 0) error('step-numbers', md.lines.steps, say.noSteps)
  // By its place in the list, rather than the step before: renumbering what is reported is then
  // the whole fix, where a gap would show again one step on
  for (const [i, step] of md.steps.entries()) {
    if (step.number !== i + 1) {
      error('step-numbers', step.actionLine, say.number(i + 1, step.number))
    }
  }

  for (const device of md.devices ?? []) {
    if (!projects.includes(device)) {
      error('devices', md.lines.devices!, say.device(device, projects))
    }
  }
  if (md.network !== null && !existsSync(networkFile(root, md.network))) {
    error('network-file', md.lines.network!, say.network(md.network))
  }

  for (const step of md.steps) {
    // The action alone: an expect with two things to see in it is still one step
    const conjunction = CONJUNCTION.exec(step.action.replace(QUOTED, ''))?.[0]
    if (conjunction) warning('one-action', step.actionLine, say.conjunction(conjunction))
    if (step.expect !== null && onlyVague(step.expect)) {
      warning('vague-expect', step.expectLine!, say.vague(step.expect))
    }
  }
  return problems.sort((a, b) => a.line - b.line)
}

/** What the command ends with, as cli.ts prints it */
interface Output {
  data: unknown
  text: string
}

/** The md files at `paths`: a file as it is, and the .md files of a directory. Not those of its
 *  subdirectories: test.case reads `<id>.md` in the cases directory itself */
function mdFiles(paths: readonly string[], cwd: string): string[] {
  return paths.flatMap((path) => {
    const stat = statSync(path, { throwIfNoEntry: false })
    if (stat === undefined) {
      throw new TurtleError('CASE_NOT_FOUND', `no such file or directory: ${relative(cwd, path)}`, {
        hint:
          'turtle lint takes paths relative to the directory of turtle.config.ts, and checks ' +
          'its cases directory without one',
      })
    }
    if (!stat.isDirectory()) return [path]
    return readdirSync(path)
      .filter((file) => file.endsWith('.md'))
      .sort()
      .map((file) => join(path, file))
  })
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

/** turtle lint [paths], in `cwd`, the directory of turtle.config.ts: each md at the paths, or in
 *  the cases directory without any. An error fails it with LINT_FAILED; warnings alone do not */
export async function lint(paths: readonly string[], { cwd }: { cwd: string }): Promise<Output> {
  const config = await loadConfig(cwd)
  const projects = config.projects.map(({ name }) => name)
  const targets =
    paths.length > 0 ? paths.map((path) => resolve(cwd, path)) : [config.metadata.turtle.cases]
  const files = mdFiles(targets, cwd).map((path) => ({
    file: relative(cwd, path),
    problems: lintCase(readFileSync(path, 'utf8'), {
      name: basename(path, '.md'),
      projects,
      root: cwd,
    }),
  }))
  const problems = files.flatMap((file) => file.problems)
  const errors = problems.filter(({ level }) => level === 'error').length
  const data = { files, errors, warnings: problems.length - errors }
  // A compiler's lines, so that an editor or a terminal can take a person to each
  const lines = files.flatMap(({ file, problems }) =>
    problems.map(
      ({ line, level, message, rule }) => `${file}:${line}: ${level} ${message} [${rule}]`,
    ),
  )
  const summary = [
    count(files.length, 'file'),
    count(errors, 'error'),
    count(data.warnings, 'warning'),
  ].join(', ')
  if (errors > 0) throw new TurtleError('LINT_FAILED', summary, { data, text: lines.join('\n') })
  return { data, text: [...lines, summary, ''].join('\n') }
}
