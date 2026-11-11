// path.md (local-ai-core, design 6): the execution path of one case in one project, passed or
// failed, for the coding agent that reviews a run against the md. Step by step, the md's sentence
// and what it expects, then what the ts did: the actions as code, each assertion with what it
// expected, what it read and the node it matched, the dialogs handled, and the screenshot. A step
// that did not run says so. Written with --evidence all alone, beside case.json.
import { existsSync } from 'node:fs'
import { join, sep } from 'node:path'
import type { ParsedCase } from '../case/load.ts'
import type { SyncState } from '../case/sync.ts'
import type { ActNote, AiNote, CaseRecord, Kept, StepPath } from '../evidence.ts'
import type { RunInfo } from '../run.ts'
import { RESULTS, seconds } from './trace.ts'

/** What path.md says of a case besides its steps */
export interface PathInfo {
  /** The md and the ts, from the directory of turtle.config.ts: no ts for a test.case outside one */
  md: string
  ts: string | null
  /** Where the case stood against its md as the run started: null outside turtle run */
  sync: SyncState | null
  /** The App of the case's project, as the device had it when the run started */
  app: RunInfo['apps'][string] | null
  turtle: RunInfo['turtle'] | null
}

/** How an agent.act was done */
const CACHE: Record<ActNote['cache'], string> = {
  hit: '缓存命中，重放',
  live: '实时',
  stale: '缓存失效，转实时',
}

/** Text in a table cell, on one line, where a | would end it */
const cell = (text: string) => text.replaceAll('|', '\\|').replaceAll('\n', ' ')

/** Code in a cell, in backticks that the code's own do not end */
const code = (text: string) => {
  const ticks = text.includes('`') ? '``' : '`'
  return `${ticks}${cell(text)}${ticks}`
}

/** Whether an entry is an assertion's: one turtle's matchers logged, expect.ai's, or a plain
 *  value's expect */
const isAssertion = (entry: Kept): boolean =>
  'code' in entry && (entry.read !== undefined || /^expect(\.soft|\.ai)?\(/.test(entry.code))

function head({ record, info }: { record: CaseRecord; info: PathInfo }): string[] {
  const { id, title, result, durationMs, lock } = record
  const { turtle, app } = info
  const sha = turtle?.sha ?? null
  return [
    `# ${title === null ? id : `${id} ${title}`}`,
    '',
    `- 结果：${RESULTS[result]}，用时 ${seconds(durationMs)}`,
    `- sync：${info.sync ?? '不在 turtle run 里'}；锁 ${Object.entries(lock)
      .map(([key, hash]) => `${key}=${hash}`)
      .join(' ')}`,
    `- md：\`${info.md}\`；ts：${info.ts === null ? '无' : `\`${info.ts}\``}`,
    `- App：${app === null ? '不知道' : `${app.versionName}（${app.versionCode}）`}`,
    `- turtle：${
      turtle === null
        ? '不知道'
        : `${turtle.version}，${sha === null ? '不在 git 里' : `\`${sha.slice(0, 12)}\``}${turtle.dirty ? '，有未提交的改动' : ''}`
    }`,
    '',
  ]
}

/** A step that ran: what the md says, what the ts did, and what it read */
function ran(
  n: number,
  md: ParsedCase,
  { entries }: StepPath,
  { record, dir }: { record: CaseRecord; dir: string },
): string[] {
  const step = record.steps.find((each) => each.n === n)!
  const { expect } = md.steps[n - 1] ?? {}
  const lines = [
    `## ${n}. ${step.title}：${step.ok ? '通过' : '失败'}，${seconds(step.durationMs)}`,
    '',
    `- 期望：${expect ?? '无'}`,
  ]
  const actions = entries.filter((entry) => 'code' in entry && !isAssertion(entry))
  lines.push(
    actions.length === 0 ? '- 动作：无' : '- 动作：',
    ...actions.map(
      (entry) =>
        `  - ${code(`await ${(entry as { code: string }).code}`)}${'error' in entry && entry.error !== undefined ? '：失败' : ''}`,
    ),
  )
  const assertions = entries.filter(isAssertion)
  if (assertions.length === 0) {
    lines.push('- 断言：无')
  } else {
    lines.push(
      '- 断言：',
      '',
      '  | 断言 | 结果 | 实际 | 匹配到的节点 |',
      '  | --- | --- | --- | --- |',
      ...assertions.map((entry) => {
        const {
          code: written,
          read,
          error,
          ai,
        } = entry as Kept & { code: string; error?: unknown; ai?: AiNote }
        const where = [
          read?.node && code(read.node),
          read?.seq !== undefined && `请求 seq ${read.seq}`,
          ai && 'AI 裁决，见下',
        ].filter(Boolean)
        const actual = read ? code(read.actual) : ai ? ai.verdict : '—'
        return `  | ${code(written)} | ${error === undefined ? '通过' : '失败'} | ${actual} | ${where.length === 0 ? '—' : where.join('，')} |`
      }),
      '',
    )
  }
  const judged = entries.flatMap((entry) => ('ai' in entry && entry.ai ? [entry.ai] : []))
  if (judged.length > 0) {
    lines.push(
      '- AI 裁决：',
      ...judged.map(
        ({ question, verdict, confidence, reason, evidence, dir }) =>
          `  - ${code(question)}：${verdict}（${confidence}），${cell(reason)}；引用 ${evidence.join('、') || '无'}；[${dir}](${dir.split(sep).join('/')}/verdict.json)`,
      ),
    )
  }
  const acts = entries.flatMap((entry) => ('act' in entry && entry.act ? [entry.act] : []))
  if (acts.length > 0) {
    lines.push(
      '- agent.act：',
      ...acts.map(({ goal, cache, actions, status, summary, dir }) => {
        const how = `${CACHE[cache]}${status === undefined ? '' : `，${status}`}${summary ? `：${cell(summary)}` : ''}`
        const done = actions.map(code).join(' → ') || '无'
        const link =
          dir === undefined ? '' : `；[${dir}](${dir.split(sep).join('/')}/transcript.jsonl)`
        return `  - ${code(goal)}：${how}；动作 ${done}${link}`
      }),
    )
  }
  if (step.interrupts.length > 0) lines.push(`- 处理过的弹窗：${step.interrupts.join('、')}`)
  if (record.failure?.step === n) {
    const { code: failed, message } = record.failure
    lines.push(`- 失败：${failed ?? '没有失败码'}：${cell(message)}`)
  }
  const shot = join(`step-${n}`, 'screenshot.png')
  lines.push(existsSync(join(dir, shot)) ? `- 截图：[${shot}](${shot})` : '- 截图：无', '')
  return lines
}

/** path.md of a case that is over */
export function pathMd({
  record,
  md,
  info,
  steps,
  dir,
}: {
  record: CaseRecord
  md: ParsedCase
  info: PathInfo
  steps: StepPath[]
  /** The case's evidence, which the screenshots are in */
  dir: string
}): string {
  const lines = head({ record, info })
  for (const [i, { action, expect }] of md.steps.entries()) {
    const n = i + 1
    const path = steps.find((each) => each.n === n)
    if (path !== undefined) lines.push(...ran(n, md, path, { record, dir }))
    else lines.push(`## ${n}. ${action}：没跑到`, '', `- 期望：${expect ?? '无'}`, '')
  }
  return `${lines.join('\n').trimEnd()}\n`
}
