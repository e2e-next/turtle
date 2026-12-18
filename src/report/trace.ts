// trace.md (A§6.9): a run, for people. Its head, the run in three lines and every case in a table,
// pastes into a PR as it is; a section for each failure follows, in the md's sentences, from what
// the step expected to the command that runs it again. A failure's section is in the language of its
// case's md, the head and the errors outside the cases in the run's (report-english). Machines read
// run.json: this is not for parsing.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { CaseResult } from '../contracts.ts'
import { escapeInvisible } from '../engine/mobilewright.ts'
import { L, type Lang, languageOf, languageOfRun } from '../lang.ts'
import { deviceSaid } from './acceptance.ts'
import type { CaseEntry, RunError, RunRecord } from './reporter.ts'
import type { Category } from './triage.ts'

export const RESULTS: Record<CaseResult, [en: string, zh: string]> = {
  passed: ['Passed', '通过'],
  'passed-by-ai': ['Passed by AI', 'AI 判定通过'],
  failed: ['Failed', '失败'],
  skipped: ['Skipped', '没跑'],
}

/** A§6.9's names of the categories */
const CATEGORIES: Record<Category, [en: string, zh: string]> = {
  environment: ['Environment', '环境'],
  app: ['App', 'App'],
  test: ['Test', '测试'],
  undecided: ['Undecided', '待定'],
}

/** What a case whose ts was translated from an older md is marked with (AC 11) */
const behindSaid = (lang: Lang) => L(lang, 'ts behind its md', 'ts 落后于 md')

/** What a case in quarantine is marked with (stage 2): its failure counts in no exit code */
export const quarantinedSaid = (lang: Lang) => L(lang, 'quarantined', '隔离中')

/** What a case that ran again after it failed is marked with (stage 2): passed then, or not */
export const retried = ({ result, retries }: CaseEntry, lang: Lang): string =>
  // A run.json from before stage 2 has no retries
  !retries
    ? ''
    : result === 'failed'
      ? L(lang, `still failing after ${retriesSaid(retries)}`, `重试 ${retries} 次仍失败`)
      : L(lang, `passed after ${retriesSaid(retries)}`, `重试 ${retries} 次后通过`)

/** How many retries, in English */
export const retriesSaid = (n: number) => `${n} ${n === 1 ? 'retry' : 'retries'}`

/** The screen diff's lines a side: a step that went to another page changes most of a tree */
const DIFF_LINES = 20

/** Seconds, to a tenth: 15.2 s */
export const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`

/** How many of what, in English: 1 case, 2 cases */
export const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

/** Text in a table cell, where a | would end it */
export const cell = (text: string) => text.replaceAll('|', '\\|')

const fenced = (text: string, language: string) => ['```' + language, text, '```']

const code = (value: string | null, lang: Lang) =>
  value === null ? L(lang, 'none', '无') : `\`${value}\``

/** A value a matcher compared, as its message shows it */
export const shown = (value: string | number | null) =>
  typeof value === 'string' ? escapeInvisible(JSON.stringify(value)) : String(value)

/** The lines a tree has that the other has not, each as often as it has them more. A line is taken
 *  for what it says of its node: its #n number changes with every node added or gone above it */
export function screenDiff(before: string, after: string): { removed: string[]; added: string[] } {
  const lines = (tree: string) => tree.split('\n').filter((line) => line !== '')
  const node = (line: string) => line.replace(/#n\d+ /, '')
  const without = (these: string[], those: string[]) => {
    const left = new Map<string, number>()
    for (const line of those) left.set(node(line), (left.get(node(line)) ?? 0) + 1)
    return these.filter((line) => {
      const n = left.get(node(line)) ?? 0
      left.set(node(line), n - 1)
      return n <= 0
    })
  }
  return {
    removed: without(lines(before), lines(after)),
    added: without(lines(after), lines(before)),
  }
}

/** How many cases, and how many of each result: passed and failed always, the others where there
 *  are some */
export function totalsSaid({ totals }: RunRecord, lang: Lang): string {
  const results = (['passed', 'failed', 'skipped', 'passed-by-ai'] as const)
    .filter((result) => result === 'passed' || result === 'failed' || totals[result] > 0)
    .map((result) => {
      const name = L(lang, ...RESULTS[result])
      const n = totals[result]
      return L(lang, `${n} ${name[0]!.toLowerCase()}${name.slice(1)}`, `${name} ${n}`)
    })
  return L(
    lang,
    `${count(totals.cases, 'case')}, ${results.join(', ')}`,
    `${totals.cases} 条用例，${results.join('，')}`,
  )
}

function head(run: RunRecord, root: string): string[] {
  const { startedAt, durationMs, runDir, cases } = run
  const lang = languageOfRun(cases)
  // --evidence all leaves each case its path.md, which the agent reviewing the run reads
  const path = (dir: string) => {
    const file = join(dir, 'path.md')
    return existsSync(join(runDir, file)) ? `[path.md](${file.split(sep).join('/')})` : ''
  }
  const row = (entry: CaseEntry) => {
    const { id, title, project, result, status, durationMs, tsBehindMd, dir } = entry
    return [
      id,
      cell(title ?? ''),
      project,
      L(lang, ...RESULTS[result]) +
        (status === 'timedOut' ? L(lang, ' (timed out)', '（超时）') : ''),
      seconds(durationMs),
      [
        tsBehindMd ? behindSaid(lang) : '',
        retried(entry, lang),
        entry.quarantined ? quarantinedSaid(lang) : '',
      ]
        .filter((mark) => mark !== '')
        .join(L(lang, ', ', '，')),
      path(dir),
    ].join(' | ')
  }
  const devices = Object.entries(run.devices ?? {})
    .filter(([, device]) => device.id !== undefined)
    .map(([project, device]) => `${project} ${deviceSaid(device as { id: string }, lang)}`)
  return [
    '# turtle run',
    '',
    L(
      lang,
      `- Started: ${startedAt}, took ${seconds(durationMs)}`,
      `- 时间：${startedAt} 开始，用时 ${seconds(durationMs)}`,
    ),
    `${L(lang, '- Directory: ', '- 目录：')}\`${relative(root, runDir)}\``,
    L(lang, '- Result: ', '- 结果：') + totalsSaid(run, lang),
    ...(Object.keys(run.devices ?? {}).length === 0
      ? []
      : [
          L(lang, devices.length === 1 ? '- Device: ' : '- Devices: ', '- 设备：') +
            devices.join(L(lang, '; ', '；')),
        ]),
    '',
    L(
      lang,
      '| Case | Title | Project | Result | Duration | Notes | Execution path |',
      '| 用例 | 标题 | project | 结果 | 耗时 | 标记 | 执行路径 |',
    ),
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...cases.map((entry) => `| ${row(entry)} |`),
    '',
  ]
}

function outside(errors: RunError[], lang: Lang): string[] {
  if (errors.length === 0) return []
  return [
    L(lang, '## Errors outside the cases', '## 用例之外的错误'),
    '',
    ...errors.flatMap(({ code: errorCode, message, hint }) => [
      L(lang, '- Code: ', '- 码：') + code(errorCode, lang),
      ...(hint === undefined ? [] : [L(lang, '- Hint: ', '- 提示：') + hint]),
      '',
      ...fenced(message, 'text'),
      '',
    ]),
  ]
}

/** The steps that ran, and the one the case stopped in without its end, as a timeout stops it */
function stepList({ steps, failure }: CaseEntry, lang: Lang): string[] {
  const lines = steps.map(({ n, title, ok, durationMs, interrupts }) => {
    const handled =
      interrupts.length > 0
        ? L(
            lang,
            `, handled the ${interrupts.length === 1 ? 'dialog' : 'dialogs'} ${interrupts.join(', ')}`,
            `，处理了弹窗 ${interrupts.join('、')}`,
          )
        : ''
    const took = `${seconds(durationMs)}${handled}`
    return `${n}. ${ok ? '✓' : '✗'} ${title}${L(lang, ` (${took})`, `（${took}）`)}`
  })
  const step = failure?.step ?? null
  if (step !== null && !steps.some(({ n }) => n === step)) {
    const cut = L(lang, ' (did not finish)', '（没有跑完）')
    lines.push(`${step}. ✗ ${failure?.action ?? ''}${cut}`)
  }
  return lines.length > 0 ? lines : [L(lang, 'No step finished', '一步也没有跑完')]
}

function happened(failure: NonNullable<CaseEntry['failure']>, lang: Lang): string[] {
  const { tier0 } = failure
  const lines = [L(lang, '- Code: ', '- 码：') + code(failure.code, lang)]
  if (tier0 === undefined) return [...lines, '', ...fenced(failure.message, 'text')]
  return [
    ...lines,
    `${L(lang, '- Kind: ', '- 类型：')}\`${tier0.kind}\``,
    `${L(lang, '- Matcher: ', '- 匹配器：')}\`${tier0.matcher}\``,
    `${L(lang, '- Locator: ', '- 定位器：')}\`${tier0.locator}\``,
    `${L(lang, '- Expected: ', '- 期望：')}\`${shown(tier0.expected)}\``,
    `${L(lang, '- Actual: ', '- 实际：')}\`${shown(tier0.actual)}\``,
    L(lang, '- Took: ', '- 用时：') + seconds(tier0.elapsed),
  ]
}

/** The screen as the step started against the screen as it was read last */
function screen(stepDir: string | undefined, lang: Lang): string[] {
  const read = (name: string) =>
    stepDir !== undefined && existsSync(join(stepDir, name))
      ? readFileSync(join(stepDir, name), 'utf8')
      : undefined
  const [before, after] = [read('tree.before.txt'), read('tree.after.txt')]
  if (before === undefined || after === undefined) {
    return [L(lang, 'No screen trees for this step', '没有这一步的树')]
  }
  const { removed, added } = screenDiff(before, after)
  if (removed.length + added.length === 0) {
    return [L(lang, 'The two trees are the same', '前后两棵树一样')]
  }
  const more = [removed, added].reduce((n, lines) => n + Math.max(0, lines.length - DIFF_LINES), 0)
  const lines = [
    ...removed.slice(0, DIFF_LINES).map((line) => `- ${line}`),
    ...added.slice(0, DIFF_LINES).map((line) => `+ ${line}`),
  ]
  return [
    L(
      lang,
      'Lines on one side only: `-` from the screen as the step started (`tree.before.txt`), `+` from the last one read (`tree.after.txt`). The `#n` numbers are not compared:',
      '这一步开始时（`tree.before.txt`）和最后一次读到（`tree.after.txt`）的屏幕，只在一边出现的行，不计 `#n` 编号：',
    ),
    '',
    ...fenced(lines.join('\n'), 'diff'),
    ...(more > 0
      ? [
          '',
          L(
            lang,
            `${count(more, 'more line')} on one side only: see tree.before.txt and tree.after.txt`,
            `另有 ${more} 行只在一边，见 tree.before.txt 和 tree.after.txt`,
          ),
        ]
      : []),
  ]
}

/** A link to each file the step left, from trace.md, which is in the run's directory */
function evidence(stepDir: string | undefined, runDir: string, lang: Lang): string[] {
  if (stepDir === undefined || !existsSync(stepDir)) return [L(lang, 'None', '无')]
  return readdirSync(stepDir)
    .sort()
    .map((name) => {
      const path = relative(runDir, join(stepDir, name)).split(sep).join('/')
      return name.endsWith('.png') ? `- ![${name}](${path})` : `- [${name}](${path})`
    })
}

/** A failure's section, in A§6.9's order, in its case's language */
function section(entry: CaseEntry, runDir: string): string[] {
  const lang = languageOf(entry)
  const failure = entry.failure!
  const { step } = failure
  const stepDir = step === null ? undefined : join(runDir, entry.dir, `step-${step}`)
  const none = L(lang, 'None', '无')
  return [
    `## ${entry.id}${entry.title === null ? '' : ` ${entry.title}`}`,
    '',
    L(
      lang,
      `Project: ${entry.project}, ts: \`${entry.file}\``,
      `project：${entry.project}，ts：\`${entry.file}\``,
    ),
    ...(entry.tsBehindMd
      ? [
          '',
          `**${behindSaid(lang)}**` +
            L(
              lang,
              ': the run used the old ts, translated from the md before it changed, while the sentences here are the md as it is now. `turtle sync --check` says which step changed',
              '：这份 ts 是从改动之前的 md 翻译的，跑的是旧的 ts，这里的句子是 md 现在的样子；`turtle sync --check` 指出改了哪一步',
            ),
        ]
      : []),
    ...(entry.quarantined
      ? [
          '',
          L(
            lang,
            `**Quarantined** since ${entry.quarantined.since}, so this failure does not count in the exit code: ${entry.quarantined.reason}`,
            `**${quarantinedSaid(lang)}**（${entry.quarantined.since} 起）：${entry.quarantined.reason}。这条失败不算进退出码`,
          ),
        ]
      : []),
    '',
    L(lang, '- Step: ', '- 步骤：') +
      (step === null
        ? L(lang, 'outside every step', '不在任何一步里')
        : `${step}. ${failure.action ?? ''}`),
    L(lang, '- md expectation: ', '- md 期望：') + (failure.expect ?? L(lang, 'none', '无')),
    L(lang, '- Classification: ', '- 分类：') +
      L(lang, ...CATEGORIES[failure.triage.category]) +
      L(lang, '. ', '。') +
      failure.triage.reason,
    '',
    L(lang, '### What happened', '### 发生了什么'),
    '',
    ...stepList(entry, lang),
    '',
    ...happened(failure, lang),
    '',
    L(lang, '### Screen difference', '### 屏幕差异'),
    '',
    ...screen(stepDir, lang),
    '',
    L(lang, '### Evidence', '### 证据'),
    '',
    ...evidence(stepDir, runDir, lang),
    '',
    L(lang, '### Verdicts', '### 裁决链'),
    '',
    none,
    '',
    L(lang, '### Suggested patch', '### 建议补丁'),
    '',
    ...(failure.triage.patch === null ? [none] : fenced(failure.triage.patch, 'ts')),
    '',
    L(lang, '### Reproduce', '### 复现'),
    '',
    ...fenced(
      `turtle run --case ${entry.id}${step === null ? '' : ` --to-step ${step}`} --stop-at-failure`,
      'sh',
    ),
    '',
  ]
}

/** trace.md of the run; `root` is the directory of turtle.config.ts, which paths are shown from */
export function traceMd(run: RunRecord, root: string): string {
  const failed = run.cases.filter(({ failure }) => failure !== null)
  return [
    ...head(run, root),
    ...outside(run.errors, languageOfRun(run.cases)),
    ...failed.flatMap((entry) => section(entry, run.runDir)),
  ].join('\n')
}
