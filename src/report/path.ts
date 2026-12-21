// path.md (local-ai-core, design 6): the execution path of one case in one project, passed or
// failed, for the coding agent that reviews a run against the md. Step by step, the md's sentence
// and what it expects, then what the ts did: the actions as code, each assertion with what it
// expected, what it read and the node it matched, the dialogs handled, and the screenshot. A step
// that did not run says so. Written with --evidence all alone, beside case.json, in the md's
// language (report-english).
import { existsSync } from 'node:fs'
import { join, sep } from 'node:path'
import type { ParsedCase } from '../case/load.ts'
import type { SyncState } from '../case/sync.ts'
import type { ActNote, AiNote, CaseRecord, Kept, StepPath } from '../evidence.ts'
import { L, type Lang } from '../lang.ts'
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
const CACHE: Record<ActNote['cache'], [en: string, zh: string]> = {
  hit: ['replayed from the cache', '缓存命中，重放'],
  live: ['live', '实时'],
  stale: ['live after a stale cache', '缓存失效，转实时'],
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

function head({ record, info }: { record: CaseRecord; info: PathInfo }, lang: Lang): string[] {
  const { id, title, result, durationMs, lock } = record
  const { turtle, app } = info
  const sha = turtle?.sha ?? null
  const [outcome, took] = [L(lang, ...RESULTS[result]), seconds(durationMs)]
  const unknown = L(lang, 'unknown', '不知道')
  const locked = Object.entries(lock)
    .map(([key, hash]) => `${key}=${hash}`)
    .join(' ')
  const sync = info.sync ?? L(lang, 'outside turtle run', '不在 turtle run 里')
  const ts = info.ts === null ? L(lang, 'none', '无') : `\`${info.ts}\``
  return [
    `# ${title === null ? id : `${id} ${title}`}`,
    '',
    L(lang, `- Result: ${outcome}, took ${took}`, `- 结果：${outcome}，用时 ${took}`),
    L(lang, `- sync: ${sync}; lock ${locked}`, `- sync：${sync}；锁 ${locked}`),
    L(lang, `- md: \`${info.md}\`; ts: ${ts}`, `- md：\`${info.md}\`；ts：${ts}`),
    L(lang, '- App: ', '- App：') +
      (app === null
        ? unknown
        : L(
            lang,
            `${app.versionName} (${app.versionCode})`,
            `${app.versionName}（${app.versionCode}）`,
          )),
    L(lang, '- turtle: ', '- turtle：') +
      (turtle === null
        ? unknown
        : [
            turtle.version,
            sha === null ? L(lang, 'not in git', '不在 git 里') : `\`${sha.slice(0, 12)}\``,
            ...(turtle.dirty ? [L(lang, 'uncommitted changes', '有未提交的改动')] : []),
          ].join(L(lang, ', ', '，'))),
    '',
  ]
}

/** A step that ran: what the md says, what the ts did, and what it read */
function ran(
  n: number,
  md: ParsedCase,
  { entries }: StepPath,
  { record, dir }: { record: CaseRecord; dir: string },
  lang: Lang,
): string[] {
  const step = record.steps.find((each) => each.n === n)!
  const outcome = (ok: boolean) => L(lang, ...RESULTS[ok ? 'passed' : 'failed'])
  const none = L(lang, 'none', '无')
  const [colon, comma, listed] = [L(lang, ': ', '：'), L(lang, ', ', '，'), L(lang, ', ', '、')]
  const lines = [
    `## ${n}. ${step.title}${colon}${outcome(step.ok)}${comma}${seconds(step.durationMs)}`,
    '',
    expected(md.steps[n - 1]?.expect ?? null, lang),
  ]
  const actions = entries.filter((entry) => 'code' in entry && !isAssertion(entry))
  lines.push(
    L(lang, '- Actions:', '- 动作：') + (actions.length === 0 ? L(lang, ' none', '无') : ''),
    ...actions.map(
      (entry) =>
        `  - ${code(`await ${(entry as { code: string }).code}`)}${'error' in entry && entry.error !== undefined ? L(lang, ': failed', '：失败') : ''}`,
    ),
  )
  const assertions = entries.filter(isAssertion)
  if (assertions.length === 0) {
    lines.push(L(lang, '- Assertions: none', '- 断言：无'))
  } else {
    lines.push(
      L(lang, '- Assertions:', '- 断言：'),
      '',
      L(
        lang,
        '  | Assertion | Result | Actual | Matched node |',
        '  | 断言 | 结果 | 实际 | 匹配到的节点 |',
      ),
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
          read?.seq !== undefined && L(lang, `request seq ${read.seq}`, `请求 seq ${read.seq}`),
          ai && L(lang, 'AI verdict, see below', 'AI 裁决，见下'),
        ].filter(Boolean)
        const actual = read ? code(read.actual) : ai ? ai.verdict : '—'
        return `  | ${code(written)} | ${outcome(error === undefined)} | ${actual} | ${where.length === 0 ? '—' : where.join(comma)} |`
      }),
      '',
    )
  }
  const judged = entries.flatMap((entry) => ('ai' in entry && entry.ai ? [entry.ai] : []))
  if (judged.length > 0) {
    lines.push(
      L(lang, '- AI verdicts:', '- AI 裁决：'),
      ...judged.map(({ question, verdict, confidence, reason, evidence, dir }) => {
        const cited = evidence.join(listed) || none
        const link = `[${dir}](${dir.split(sep).join('/')}/verdict.json)`
        // In English the reason, a sentence with its own full stop, comes last
        return L(
          lang,
          `  - ${code(question)}: ${verdict} (${confidence}), cites ${cited}, ${link}: ${cell(reason)}`,
          `  - ${code(question)}：${verdict}（${confidence}），${cell(reason)}；引用 ${cited}；${link}`,
        )
      }),
    )
  }
  const acts = entries.flatMap((entry) => ('act' in entry && entry.act ? [entry.act] : []))
  if (acts.length > 0) {
    lines.push(
      L(lang, '- agent.act:', '- agent.act：'),
      ...acts.map(({ goal, cache, actions, status, summary, dir }) => {
        const how = L(lang, ...CACHE[cache]) + (status === undefined ? '' : `${comma}${status}`)
        const said = summary ? `${colon}${cell(summary)}` : ''
        const done = actions.map(code).join(' → ') || none
        const link =
          dir === undefined
            ? ''
            : `${L(lang, '; ', '；')}[${dir}](${dir.split(sep).join('/')}/transcript.jsonl)`
        // The summary last in English, as a verdict's reason is
        return L(
          lang,
          `  - ${code(goal)}: ${how}; actions ${done}${link}${said}`,
          `  - ${code(goal)}：${how}${said}；动作 ${done}${link}`,
        )
      }),
    )
  }
  if (step.interrupts.length > 0) {
    lines.push(L(lang, '- Dialogs handled: ', '- 处理过的弹窗：') + step.interrupts.join(listed))
  }
  if (record.failure?.step === n) {
    const { code: failed, message } = record.failure
    lines.push(
      L(
        lang,
        failed === null ? '- Failure (no code): ' : `- Failure: ${failed}: `,
        `- 失败：${failed ?? '没有失败码'}：`,
      ) + cell(message),
    )
  }
  const shot = join(`step-${n}`, 'screenshot.png')
  const taken = existsSync(join(dir, shot)) ? `[${shot}](${shot})` : none
  lines.push(L(lang, '- Screenshot: ', '- 截图：') + taken, '')
  return lines
}

/** What the md expects of a step */
const expected = (expect: string | null, lang: Lang): string =>
  L(lang, '- Expect: ', '- 期望：') + (expect ?? L(lang, 'none', '无'))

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
  const lang = md.language ?? 'en'
  const lines = head({ record, info }, lang)
  for (const [i, { action, expect }] of md.steps.entries()) {
    const n = i + 1
    const path = steps.find((each) => each.n === n)
    if (path !== undefined) lines.push(...ran(n, md, path, { record, dir }, lang))
    else {
      const reached = L(lang, ': not reached', '：没跑到')
      lines.push(`## ${n}. ${action}${reached}`, '', expected(expect, lang), '')
    }
  }
  return `${lines.join('\n').trimEnd()}\n`
}
