// trace.md (A§6.9): a run, for people. Its head, the run in three lines and every case in a table,
// pastes into a PR as it is; a section for each failure follows, in the md's sentences, from what
// the step expected to the command that runs it again. The framework's words are Chinese for now
// (spec, non-goals), a case's are its md's. Machines read run.json: this is not for parsing.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { CaseResult } from '../contracts.ts'
import { escapeInvisible } from '../engine/mobilewright.ts'
import { deviceSaid } from './acceptance.ts'
import type { CaseEntry, RunError, RunRecord } from './reporter.ts'
import type { Category } from './triage.ts'

export const RESULTS: Record<CaseResult, string> = {
  passed: '通过',
  'passed-by-ai': 'AI 判定通过',
  failed: '失败',
  skipped: '没跑',
}

/** A§6.9's names of the categories */
const CATEGORIES: Record<Category, string> = {
  environment: '环境',
  app: 'App',
  test: '测试',
  undecided: '待定',
}

/** What a case whose ts was translated from an older md is marked with (AC 11) */
const BEHIND = 'ts 落后于 md'

/** What a case in quarantine is marked with (stage 2): its failure counts in no exit code */
export const QUARANTINED = '隔离中'

/** What a case that ran again after it failed is marked with (stage 2): passed then, or not */
export const retried = ({ result, retries }: CaseEntry): string =>
  // A run.json from before stage 2 has no retries
  !retries ? '' : result === 'failed' ? `重试 ${retries} 次仍失败` : `重试 ${retries} 次后通过`

/** The screen diff's lines a side: a step that went to another page changes most of a tree */
const DIFF_LINES = 20

/** Seconds, to a tenth: 15.2 s */
export const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`

/** How many of what, in English: 1 case, 2 cases */
export const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

/** Text in a table cell, where a | would end it */
export const cell = (text: string) => text.replaceAll('|', '\\|')

const fenced = (text: string, language: string) => ['```' + language, text, '```']

const code = (value: string | null) => (value === null ? '无' : `\`${value}\``)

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

function head(
  { startedAt, durationMs, runDir, totals, cases, devices }: RunRecord,
  root: string,
): string[] {
  const results = (['passed', 'failed', 'skipped', 'passed-by-ai'] as const).filter(
    (result) => result === 'passed' || result === 'failed' || totals[result] > 0,
  )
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
      `${RESULTS[result]}${status === 'timedOut' ? '（超时）' : ''}`,
      seconds(durationMs),
      [tsBehindMd ? BEHIND : '', retried(entry), entry.quarantined ? QUARANTINED : '']
        .filter((mark) => mark !== '')
        .join('，'),
      path(dir),
    ].join(' | ')
  }
  return [
    '# turtle run',
    '',
    `- 时间：${startedAt} 开始，用时 ${seconds(durationMs)}`,
    `- 目录：\`${relative(root, runDir)}\``,
    `- 结果：${totals.cases} 条用例，${results.map((result) => `${RESULTS[result]} ${totals[result]}`).join('，')}`,
    ...(Object.keys(devices ?? {}).length === 0
      ? []
      : [
          `- 设备：${Object.entries(devices)
            .filter(([, device]) => device.id !== undefined)
            .map(([project, device]) => `${project} ${deviceSaid(device as { id: string })}`)
            .join('；')}`,
        ]),
    '',
    '| 用例 | 标题 | project | 结果 | 耗时 | 标记 | 执行路径 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...cases.map((entry) => `| ${row(entry)} |`),
    '',
  ]
}

function outside(errors: RunError[]): string[] {
  if (errors.length === 0) return []
  return [
    '## 用例之外的错误',
    '',
    ...errors.flatMap(({ code: errorCode, message, hint }) => [
      `- 码：${code(errorCode)}`,
      ...(hint === undefined ? [] : [`- 提示：${hint}`]),
      '',
      ...fenced(message, 'text'),
      '',
    ]),
  ]
}

/** The steps that ran, and the one the case stopped in without its end, as a timeout stops it */
function stepList({ steps, failure }: CaseEntry): string[] {
  const lines = steps.map(({ n, title, ok, durationMs, interrupts }) => {
    const handled = interrupts.length > 0 ? `，处理了弹窗 ${interrupts.join('、')}` : ''
    return `${n}. ${ok ? '✓' : '✗'} ${title}（${seconds(durationMs)}${handled}）`
  })
  const step = failure?.step ?? null
  if (step !== null && !steps.some(({ n }) => n === step)) {
    lines.push(`${step}. ✗ ${failure?.action ?? ''}（没有跑完）`)
  }
  return lines.length > 0 ? lines : ['一步也没有跑完']
}

function happened(failure: NonNullable<CaseEntry['failure']>): string[] {
  const { tier0 } = failure
  const lines = [`- 码：${code(failure.code)}`]
  if (tier0 === undefined) return [...lines, '', ...fenced(failure.message, 'text')]
  return [
    ...lines,
    `- 类型：\`${tier0.kind}\``,
    `- 匹配器：\`${tier0.matcher}\``,
    `- 定位器：\`${tier0.locator}\``,
    `- 期望：\`${shown(tier0.expected)}\``,
    `- 实际：\`${shown(tier0.actual)}\``,
    `- 用时：${seconds(tier0.elapsed)}`,
  ]
}

/** The screen as the step started against the screen as it was read last */
function screen(stepDir: string | undefined): string[] {
  const read = (name: string) =>
    stepDir !== undefined && existsSync(join(stepDir, name))
      ? readFileSync(join(stepDir, name), 'utf8')
      : undefined
  const [before, after] = [read('tree.before.txt'), read('tree.after.txt')]
  if (before === undefined || after === undefined) return ['没有这一步的树']
  const { removed, added } = screenDiff(before, after)
  if (removed.length + added.length === 0) return ['前后两棵树一样']
  const more = [removed, added].reduce((n, lines) => n + Math.max(0, lines.length - DIFF_LINES), 0)
  const lines = [
    ...removed.slice(0, DIFF_LINES).map((line) => `- ${line}`),
    ...added.slice(0, DIFF_LINES).map((line) => `+ ${line}`),
  ]
  return [
    '这一步开始时（`tree.before.txt`）和最后一次读到（`tree.after.txt`）的屏幕，只在一边出现的行，不计 `#n` 编号：',
    '',
    ...fenced(lines.join('\n'), 'diff'),
    ...(more > 0 ? ['', `另有 ${more} 行只在一边，见 tree.before.txt 和 tree.after.txt`] : []),
  ]
}

/** A link to each file the step left, from trace.md, which is in the run's directory */
function evidence(stepDir: string | undefined, runDir: string): string[] {
  if (stepDir === undefined || !existsSync(stepDir)) return ['无']
  return readdirSync(stepDir)
    .sort()
    .map((name) => {
      const path = relative(runDir, join(stepDir, name)).split(sep).join('/')
      return name.endsWith('.png') ? `- ![${name}](${path})` : `- [${name}](${path})`
    })
}

/** A failure's section, in A§6.9's order */
function section(entry: CaseEntry, runDir: string): string[] {
  const failure = entry.failure!
  const { step } = failure
  const stepDir = step === null ? undefined : join(runDir, entry.dir, `step-${step}`)
  const behind = `**${BEHIND}**：这份 ts 是从改动之前的 md 翻译的，跑的是旧的 ts，这里的句子是 md 现在的样子；\`turtle sync --check\` 指出改了哪一步`
  return [
    `## ${entry.id}${entry.title === null ? '' : ` ${entry.title}`}`,
    '',
    `project：${entry.project}，ts：\`${entry.file}\``,
    ...(entry.tsBehindMd ? ['', behind] : []),
    ...(entry.quarantined
      ? [
          '',
          `**${QUARANTINED}**（${entry.quarantined.since} 起）：${entry.quarantined.reason}。这条失败不算进退出码`,
        ]
      : []),
    '',
    `- 步骤：${step === null ? '不在任何一步里' : `${step}. ${failure.action ?? ''}`}`,
    `- md 期望：${failure.expect ?? '无'}`,
    `- 分类：${CATEGORIES[failure.triage.category]}。${failure.triage.reason}`,
    '',
    '### 发生了什么',
    '',
    ...stepList(entry),
    '',
    ...happened(failure),
    '',
    '### 屏幕差异',
    '',
    ...screen(stepDir),
    '',
    '### 证据',
    '',
    ...evidence(stepDir, runDir),
    '',
    '### 裁决链',
    '',
    '无',
    '',
    '### 建议补丁',
    '',
    ...(failure.triage.patch === null ? ['无'] : fenced(failure.triage.patch, 'ts')),
    '',
    '### 复现',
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
    ...outside(run.errors),
    ...failed.flatMap((entry) => section(entry, run.runDir)),
  ].join('\n')
}
