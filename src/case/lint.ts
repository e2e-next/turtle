// turtle lint (A§6.11): what a case md needs for turtle to bind and run it, as errors, which fail
// lint with LINT_FAILED, and what tends to make a step hard to translate, or a case hold in one UI
// language alone, as warnings, which never do. A problem is worded in the language of the md's
// template, for the person who writes it, and named by its rule, for the tools that read the JSON.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { TurtleError } from '../errors.ts'
import { loadConfig } from '../load-config.ts'
import { type SettingsProblem, settingsMessage, settingsProblems } from '../settings.ts'
import { intentsIn, isFile, lintCoverage, REF } from './coverage.ts'
import { parseIntent } from './intent.ts'
import { networkFile, parseCase } from './load.ts'
import { projectOf, TS, tsFiles } from './project-ts.ts'

export type Rule =
  | 'front-matter'
  | 'id-matches-file'
  | 'id-project'
  | 'ts-project'
  | 'sections'
  | 'step-numbers'
  | 'devices'
  | 'network-file'
  | 'one-action'
  | 'vague-expect'
  | 'ui-copy'
  | 'settings'
  | 'open-questions'
  | 'intent'
  | 'coverage'
  | 'values'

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
  /** Those that name no locale, the UI language their cases are written in */
  withoutLocale: readonly string[]
  /** The directory of turtle.config.ts */
  root: string
  /** The intents of the intents directory, by id, and how many behaviors each has: what a case's
   *  intent: names (requirement-to-run). None without that directory */
  intents?: ReadonlyMap<string, number>
  /** The ts files under testDir, relative to the directory of turtle.config.ts, that no project
   *  takes for its own and no case for its shared one: one of them named <name>.<p>.test.ts is of a
   *  p that is no project */
  tss?: readonly string[]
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

/** Quoted text is what the App shows, and none of the author's own words: in straight or curly
 *  double quotes, curly single ones, or CJK brackets. Not in ', which is as often an apostrophe */
const QUOTED = /"[^"]*"|“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』/g

/** A value's name: a letter or _ first, then letters, digits and _. Not the JSON a step expects of
 *  a request, {"cursor": null}, nor {tab:all}, nor a pattern's {6} or {1,3} */
const NAME = String.raw`[\p{L}_][\p{L}\p{N}_]*`

/** A value a step records for the steps after it, by a name in braces: 记为 {A} or 记作 {A}, and in
 *  English (as {A}), in brackets, as "the same as {A}" uses one (stage 2) */
const RECORD = new RegExp(String.raw`(?:记[为作]\s*|[(（]\s*as\s+)\{(${NAME})\}`, 'giu')

/** A name in braces, which a later step uses as the value recorded: not one after a /, a path's
 *  parameter as in PUT /items/{id}, nor after a =, a query's as in ?cursor={cursor}. Quoted text
 *  is the App's, and its braces none either */
const BRACED = new RegExp(String.raw`(?<![/=])\{(${NAME})\}`, 'gu')

/** Vague words and nothing else: no quote, and no other word or number. An expect that has more
 *  says something to check, however vaguely */
function onlyVague(expect: string): boolean {
  const rest = expect.replace(VAGUE, '')
  return rest !== expect && !/["“”‘’「」『』\p{L}\p{N}]/u.test(rest)
}

/** A count: a Chinese numeral and a classifier, as 三张 or 两个, but not 一, as often next or an
 *  article as one, 下一张 or 一个提示, nor an ordinal, 第三张; one to ten before an English word, but
 *  not one of */
const COUNT =
  /(?<![第一二两三四五六七八九十])[二两三四五六七八九十][一二三四五六七八九十]*[个张条项位名次页行件颗]|\b(?:one|two|three|four|five|six|seven|eight|nine|ten) (?!of\b)[a-z]/i

/** A state: 开启、关闭、选中、勾选、置灰、禁用、不可点、消失、隐藏、前台; checked, unchecked, selected,
 *  unselected, enabled, disabled, greyed, grayed, hidden, gone, disappear, disappears, disappeared,
 *  foreground, as whole words; on or off after is, are, still, stays, remains, turned or switched,
 *  and before no article. A bare on is a preposition, and so is the on of "is on the screen" */
const STATE =
  /开启|关闭|选中|勾选|置灰|禁用|不可点|消失|隐藏|前台|\b(?:un)?(?:checked|selected)\b|\b(?:en|dis)abled\b|\bgr[ae]yed\b|\b(?:hidden|gone|disappear(?:s|ed)?|foreground)\b|\b(?:is|are|still|stays|remains|turned|switched) (?:on|off)\b(?! (?:the|a|an)\b)/i

/** An expect that quotes a text with a letter in it, which may be the App's wording, and has nothing
 *  outside those quotes that holds in another UI language: no digit, count or state. A quote with
 *  no letter in it, "7", is a number */
function onlyCopy(expect: string): boolean {
  const rest = expect.replace(QUOTED, (quote) => (/\p{L}/u.test(quote) ? ' ' : quote))
  return rest !== expect && !/\p{Nd}/u.test(rest) && !COUNT.test(rest) && !STATE.test(rest)
}

interface Messages {
  unreadable(reason: string): string
  missing(field: Field): string
  kind(field: Field): string
  id(id: string, name: string): string
  /** An id whose ts would read as a project's own of another case */
  idProject(id: string, project: string): string
  /** A ts named as a project's own of the case `id`, of a project turtle.config.ts does not have */
  tsProject(file: string, id: string, project: string, projects: readonly string[]): string
  section(section: 'preconditions' | 'steps'): string
  noSteps: string
  number(expected: number, found: number): string
  device(device: string, projects: readonly string[]): string
  network(file: string): string
  conjunction(word: string): string
  vague(expect: string): string
  copy(steps: readonly number[], projects: readonly string[]): string
  settings(problem: SettingsProblem): string
  openQuestions(count: number): string
  intent(problem: string): string
  /** A case's intent: that is no ID#n, the text it says, or no text at all */
  intentForm(given: string | null): string
  noIntent(id: string): string
  noBehavior(id: string, n: number, count: number): string
  status(status: string): string
  /** A value used where no step records it, or only a later one does */
  unrecorded(name: string, step: number, recordedIn: number | undefined): string
  recordedTwice(name: string, first: number, again: number): string
}

const ZH: Messages = {
  unreadable: (reason) => `front matter 读不出来：${reason}`,
  missing: (field) => `front matter 缺少 ${field}`,
  kind: (field) =>
    KINDS[field] === 'list'
      ? `front matter 的 ${field} 要写成列表，比如 [a, b]`
      : `front matter 的 ${field} 要写成一段文字`,
  id: (id, name) => `id 是 ${id}，文件名是 ${name}.md：两者要一致`,
  idProject: (id, project) =>
    `id ${id} 以 .${project} 结尾：它的 ts ${id}.test.ts 会被当成 project ${project} 另写的一份，换一个 id`,
  tsProject: (file, id, project, projects) =>
    `${file} 按名字是 project ${project} 另写的一份 ts，可 turtle.config.ts 里没有 project ${project}：` +
    '没有哪个 project 把它当作自己的那份，这个用例跑的每个 project 都把它当普通的 ts 跑；' +
    `按 turtle.config.ts 的一个 project（${projects.join('、')}）改名为 ${id}.<project>.test.ts，` +
    `或者在 turtle.config.ts 里加上 project ${project}`,
  section: (section) => `缺少 "## ${section === 'steps' ? '步骤' : '前置'}" 一节`,
  noSteps: '"## 步骤" 下没有步骤：每步写成 "1. 动作" 这样的一行',
  number: (expected, found) => `第 ${expected} 步的编号写成了 ${found}：步骤从 1 起连续编号`,
  device: (device, projects) =>
    `devices 里的 ${device} 不是 turtle.config.ts 的 project：可选的有 ${projects.join('、')}`,
  network: (file) => `network 的文件 ${file} 不存在：路径相对 turtle.config.ts 所在的目录`,
  conjunction: (word) => `动作里有"${word}"，像是两个动作：一步只写一个动作`,
  vague: (expect) => `期望只写了"${expect}"：写出要看到的文字、元素或状态`,
  copy: (steps, projects) =>
    `第 ${steps.join('、')} 步的期望只靠引号里的文字，它只在一种界面语言下成立，` +
    `而 project ${projects.join('、')} 没写是哪一种：在 turtle.config.ts 里用 locale 写上`,
  settings: (problem) =>
    problem.kind === 'map'
      ? 'settings 要写成"设置名: 值"的映射，比如 animations: off'
      : problem.kind === 'name'
        ? `没有叫 ${problem.name} 的设置：turtle 认得的有 ${problem.known.join('、')}`
        : problem.kind === 'zone'
          ? `${problem.name} 要写 IANA 时区名，比如 Europe/Paris，不能是 ${problem.given}`
          : `${problem.name} 只能是 ${problem.values.join(' 或 ')}，不能是 ${problem.given}`,
  openQuestions: (count) =>
    `不是草稿，"## 待确认" 下还有 ${count} 个问题：答完写进正文后删掉，或者标上 status: draft`,
  intent: (problem) => `意图读不出来：${problem}`,
  intentForm: (given) =>
    `intent ${given === null ? '' : `写成了 "${given}"：`}要写成 ID#n，比如 APP-X-I01#2；` +
    '出自几条行为的，写成列表 [APP-X-I01#2, APP-X-I02#1]',
  noIntent: (id) => `没有意图 ${id}：intents/ 下没有这个 id 的意图`,
  noBehavior: (id, n, count) => `${id} 没有第 ${n} 条预期行为：它有 ${count} 条`,
  status: (status) => `status 只能写 draft，或者不写，不能是 ${status}`,
  unrecorded: (name, step, recordedIn) =>
    recordedIn === undefined
      ? `第 ${step} 步用了 {${name}}，可没有哪一步"记为 {${name}}"`
      : `第 ${step} 步用了 {${name}}，它到第 ${recordedIn} 步才记下：先记再用`,
  recordedTwice: (name, first, again) =>
    `{${name}} 第 ${first} 步记了，第 ${again} 步又记：一个名字只记一次，另起一个名字`,
}

/** Two or more, as a, b and c */
const and = (items: readonly (string | number)[]) =>
  `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`

const EN: Messages = {
  unreadable: (reason) => `the front matter does not parse: ${reason}`,
  missing: (field) => `the front matter has no ${field}`,
  kind: (field) =>
    `${field} in the front matter takes ${KINDS[field] === 'list' ? 'a list, as [a, b]' : 'text'}`,
  id: (id, name) => `the id is ${id} and the file is ${name}.md: they must be the same`,
  idProject: (id, project) =>
    `the id ${id} ends in .${project}: its ts, ${id}.test.ts, would read as project ${project}'s own ts of another case; choose another id`,
  tsProject: (file, id, project, projects) =>
    `${file} is named as project ${project}'s own ts, and turtle.config.ts has no project ${project}: ` +
    'no project runs it as its own, and every project the case runs on runs it as a plain ts; ' +
    `name it ${id}.<project>.test.ts after a project of turtle.config.ts (${projects.join(', ')}), ` +
    `or add project ${project} there`,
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
  copy: (steps, projects) =>
    (steps.length === 1
      ? `the expectation of step ${steps[0]} rests`
      : `the expectations of steps ${and(steps)} rest`) +
    ' on quoted text, which holds in one UI language, and ' +
    (projects.length === 1
      ? `project ${projects[0]} names none`
      : `projects ${and(projects)} name none`) +
    ': name it with locale in turtle.config.ts',
  settings: settingsMessage,
  openQuestions: (count) =>
    `not a draft, and ${count === 1 ? '1 question remains' : `${count} questions remain`} under ` +
    '"## Open questions": answer them into the md and take them out, or mark it status: draft',
  intent: (problem) => `the intent does not parse: ${problem}`,
  intentForm: (given) =>
    `intent ${given === null ? 'takes' : `says "${given}": write`} ID#n, as APP-X-I01#2, ` +
    'and a list for several, [APP-X-I01#2, APP-X-I02#1]',
  noIntent: (id) => `no intent ${id}: intents/ has no intent of that id`,
  noBehavior: (id, n, count) => `${id} has no behavior ${n}: it has ${count}`,
  status: (status) => `status takes draft, or nothing, not ${status}`,
  unrecorded: (name, step, recordedIn) =>
    recordedIn === undefined
      ? `step ${step} uses {${name}}, which no step records "as {${name}}"`
      : `step ${step} uses {${name}}, which step ${recordedIn} records only later: record it first`,
  recordedTwice: (name, first, again) =>
    `{${name}} is recorded in step ${first} and again in step ${again}: record a name once, and give another value another`,
}

/** The problems of one md, in the order of their lines */
export function lintCase(
  markdown: string,
  { name, projects, withoutLocale, root, intents = new Map(), tss = [] }: LintContext,
): Problem[] {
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
  const clash = projects.find((project) => md.id?.endsWith(`.${project}`))
  if (clash !== undefined) error('id-project', md.lines.id!, say.idProject(md.id!, clash))
  // A ts named as its own of a project the config does not have: no project leaves it out, and each
  // runs it as a ts of the case (ios-case-two-platforms)
  for (const ts of tss) {
    const stem = basename(ts).replace(TS, '')
    if (stem.startsWith(`${name}.`)) {
      warning('ts-project', 1, say.tsProject(ts, name, stem.slice(name.length + 1), projects))
    }
  }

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
  if (md.settings !== null) {
    for (const problem of settingsProblems(md.settings)) {
      error('settings', md.lines.settings!, say.settings(problem))
    }
  }
  // The behaviors it comes from are there (requirement-to-run)
  const at = md.lines.intent
  if (at !== undefined) {
    const refs = md.intent ?? []
    if (refs.length === 0) error('intent', at, say.intentForm(null))
    for (const ref of refs) {
      const [, id, number] = REF.exec(ref) ?? []
      const count = id === undefined ? undefined : intents.get(id)
      if (id === undefined) error('intent', at, say.intentForm(ref))
      else if (count === undefined) error('intent', at, say.noIntent(id))
      else if (Number(number) < 1 || Number(number) > count) {
        error('intent', at, say.noBehavior(id, Number(number), count))
      }
    }
  }
  // Questions a draft keeps for its author: a case past its draft has them answered (iter-1)
  if (md.status !== 'draft' && md.openQuestions.length > 0) {
    warning('open-questions', md.openQuestions[0]!.line, say.openQuestions(md.openQuestions.length))
  }

  for (const step of md.steps) {
    // The action alone: an expect with two things to see in it is still one step
    const conjunction = CONJUNCTION.exec(step.action.replace(QUOTED, ''))?.[0]
    if (conjunction) warning('one-action', step.actionLine, say.conjunction(conjunction))
    if (step.expect !== null && onlyVague(step.expect)) {
      warning('vague-expect', step.expectLine!, say.vague(step.expect))
    }
  }
  // The values steps record and use, by name (stage 2): one used is recorded in its step or one
  // before, and a name is recorded once
  const recorded = new Map<string, number>()
  const uses: { name: string; step: number; line: number }[] = []
  for (const [i, step] of md.steps.entries()) {
    const texts: [string | null, number | null][] = [
      [step.action, step.actionLine],
      [step.expect, step.expectLine],
    ]
    for (const [text, line] of texts) {
      if (text === null || line === null) continue
      const records = new Set<number>()
      for (const { 1: name, index } of text.matchAll(RECORD)) {
        // The brace of the record, which is no use of the name
        records.add(index + text.slice(index).indexOf('{'))
        const first = recorded.get(name!)
        if (first !== undefined) error('values', line, say.recordedTwice(name!, first, i + 1))
        else recorded.set(name!, i + 1)
      }
      const unquoted = text.replace(QUOTED, (quoted) => ' '.repeat(quoted.length))
      for (const { 1: name, index } of unquoted.matchAll(BRACED)) {
        if (!records.has(index)) uses.push({ name: name!, step: i + 1, line })
      }
    }
  }
  for (const { name, step, line } of uses) {
    const at = recorded.get(name)
    if (at === undefined || at > step) error('values', line, say.unrecorded(name, step, at))
  }
  // One warning a md, at the first of its steps, naming each by its place as step-numbers does: a
  // warning a step would bury the others under a case of titles. Only for the projects it runs on,
  // its devices or all, that name no locale: doctor, run and session open check that the device of
  // one that names it is in that language
  const on = md.devices ?? projects
  const unnamed = withoutLocale.filter((project) => on.includes(project))
  const copy = md.steps.filter(({ expect }) => expect !== null && onlyCopy(expect))
  const [first] = copy
  if (first && unnamed.length > 0) {
    const steps = copy.map((step) => md.steps.indexOf(step) + 1)
    warning('ui-copy', first.expectLine!, say.copy(steps, unnamed))
  }
  return problems.sort((a, b) => a.line - b.line)
}

/** The problems of one intent md (iter-1): what session open --intent would refuse, its id not the
 *  file's, a status other than draft, a scenario that is not there, settings turtle does not know,
 *  as errors; questions left open past its draft, as a warning. In the language of its headings */
export function lintIntent(
  markdown: string,
  { name, root }: Pick<LintContext, 'name' | 'root'>,
): Problem[] {
  const say = /^##\s+(?:预期行为|场景|目标|待确认)\s*$/m.test(markdown) ? ZH : EN
  const { intent, problem } = parseIntent(markdown)
  if (problem !== null) {
    return [
      { line: problem.line, level: 'error', rule: 'intent', message: say.intent(problem.message) },
    ]
  }
  const problems: Problem[] = []
  const error = (rule: Rule, line: number, message: string) =>
    problems.push({ line, level: 'error', rule, message })
  const at = (field: string) => intent.lines[field] ?? 1
  if (intent.id !== name) error('id-matches-file', at('id'), say.id(intent.id, name))
  if (intent.status !== null && intent.status !== 'draft') {
    error('front-matter', at('status'), say.status(intent.status))
  }
  if (intent.network !== null && !existsSync(networkFile(root, intent.network))) {
    error('network-file', at('network'), say.network(intent.network))
  }
  if (intent.settings !== null) {
    for (const each of settingsProblems(intent.settings)) {
      error('settings', at('settings'), say.settings(each))
    }
  }
  if (intent.status !== 'draft' && intent.openQuestions.length > 0) {
    problems.push({
      line: intent.openQuestions[0]!.line,
      level: 'warning',
      rule: 'open-questions',
      message: say.openQuestions(intent.openQuestions.length),
    })
  }
  return problems.sort((a, b) => a.line - b.line)
}

/** What the command ends with, as cli.ts prints it */
interface Output {
  data: unknown
  text: string
}

/** The md files at `paths`: a file as it is, and the .md files of a directory. Not those of its
 *  subdirectories: test.case reads `<id>.md` in the cases directory itself. The intents directory
 *  is read one level down as well, where a requirement keeps its intents and its coverage */
function mdFiles(paths: readonly string[], cwd: string): string[] {
  return paths.flatMap((path) => {
    if (isIntents(cwd, path) && statSync(path, { throwIfNoEntry: false })?.isDirectory()) {
      return readdirSync(path, { withFileTypes: true })
        .flatMap((entry) =>
          entry.isDirectory()
            ? readdirSync(join(path, entry.name))
                .filter((file) => file.endsWith('.md'))
                .map((file) => join(path, entry.name, file))
            : entry.name.endsWith('.md')
              ? [join(path, entry.name)]
              : [],
        )
        .sort()
    }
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

/** Where the intents are, beside the cases: a directory of the project's root (roadmap §5) */
const INTENTS = 'intents'

/** Whether `path` is a directory: an intents or a cases that is a file holds nothing (review) */
const isDirectory = (path: string) =>
  statSync(path, { throwIfNoEntry: false })?.isDirectory() === true

/** The intents of the intents directory `dir`, at its top and in each requirement's directory in it,
 *  by id, and how many behaviors each has (requirement-to-run): an id two requirements have has the
 *  behaviors of either */
function behaviorsIn(dir: string): Map<string, number> {
  const found = new Map<string, number>()
  if (!isDirectory(dir)) return found
  const requirements = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(dir, entry.name))
  for (const each of [dir, ...requirements]) {
    for (const [id, count] of intentsIn(each)) found.set(id, Math.max(count, found.get(id) ?? 0))
  }
  return found
}

/** The behaviors the cases of `dir` name in their intent:, `APP-X-I01#2` (requirement-to-run) */
function casedIn(dir: string): Set<string> {
  const found = new Set<string>()
  if (!isDirectory(dir)) return found
  for (const file of readdirSync(dir).filter((file) => file.endsWith('.md'))) {
    if (!isFile(join(dir, file))) continue
    for (const ref of parseCase(readFileSync(join(dir, file), 'utf8')).intent ?? []) {
      const [, id, number] = REF.exec(ref) ?? []
      if (id !== undefined) found.add(`${id}#${Number(number)}`)
    }
  }
  return found
}

/** Whether a path is the intents directory or in it */
function isIntents(cwd: string, path: string): boolean {
  const inside = relative(join(cwd, INTENTS), path)
  return inside === '' || (!inside.startsWith('..') && !isAbsolute(inside))
}

/** turtle lint [paths], in `cwd`, the directory of turtle.config.ts: each md at the paths, or in
 *  the cases directory without any. An error fails it with LINT_FAILED; warnings alone do not */
export async function lint(paths: readonly string[], { cwd }: { cwd: string }): Promise<Output> {
  const config = await loadConfig(cwd)
  const projects = config.projects.map(({ name }) => name)
  const withoutLocale = projects.filter(
    (name) => config.metadata.turtle.projects[name]?.locale === undefined,
  )
  // Without paths, the intents directory as well, where there is one (iter-1)
  const intents = join(cwd, INTENTS)
  const targets =
    paths.length > 0
      ? paths.map((path) => resolve(cwd, path))
      : [config.metadata.turtle.cases, ...(existsSync(intents) ? [intents] : [])]
  // What a case's intent: names, and what the cases name, whichever files lint checks
  const behaviors = behaviorsIn(intents)
  const cased = casedIn(config.metadata.turtle.cases)
  // The ts no project takes for its own and no case for its shared one
  const { cases } = config.metadata.turtle
  const ids = new Set(
    isDirectory(cases)
      ? readdirSync(cases)
          .filter((file) => file.endsWith('.md'))
          .map((file) => basename(file, '.md'))
      : [],
  )
  const tss = tsFiles(config.testDir)
    .filter(
      (path) => projectOf(path, projects) === null && !ids.has(basename(path).replace(TS, '')),
    )
    .map((path) => relative(cwd, path))
  // Each a case's, the longest id it starts with: of the cases A and A.v2, A.v2.android.test.ts is
  // A.v2's, not A's of a project v2.android
  const tssOf = (name: string) =>
    tss.filter((ts) => {
      const stem = basename(ts).replace(TS, '')
      return ![...ids].some((id) => id.length > name.length && stem.startsWith(`${id}.`))
    })
  const files = mdFiles(targets, cwd).map((path) => {
    const markdown = readFileSync(path, 'utf8')
    const name = basename(path, '.md')
    return {
      file: relative(cwd, path),
      problems: !isIntents(cwd, path)
        ? lintCase(markdown, {
            name,
            projects,
            withoutLocale,
            root: cwd,
            intents: behaviors,
            tss: tssOf(name),
          })
        : name === 'coverage'
          ? lintCoverage(markdown, { dir: dirname(path), cased })
          : lintIntent(markdown, { name, root: cwd }),
    }
  })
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
