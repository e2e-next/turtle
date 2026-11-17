// acceptance.md (intent-acceptance): what a session that verified an intent, or explored, comes to,
// written by turtle from the session's transcript and nothing else, so that its evidence is what
// the session did and no agent's account of it. A behavior's evidence is the calls since the
// verdict or finding before its verdict; turtle points out a verdict the evidence does not carry: a
// behavior with none, `holds` with no check that passed, and `holds` after a check or an action
// failed and an entry was jumped to by a deeplink or a launch, which is how a detour looks.
import { existsSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import type { Session } from '../session/state.ts'
import type { Line } from '../session/transcript.ts'

const RESULTS = { holds: '成立', fails: '不成立', unchecked: '没查到' } as const

/** The system's dialog a call's screen had (iter-1) */
const APP_SAID = {
  anr: '屏幕上是系统报 App 无响应的弹窗',
  crash: '屏幕上是系统报 App 屡次停止运行的弹窗',
} as const

/** Code in Markdown, with a backtick in it fenced by two */
const code = (text: string) => (text.includes('`') ? `\`\` ${text} \`\`` : `\`${text}\``)

/** Text in a table cell: a | would end the cell, and a line break the row */
const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ')

/** A transcript line with its number, from 1, as a person finds it in transcript.jsonl */
interface Numbered {
  no: number
  line: Line
}

/** The calls between two verdicts or findings, and the verdict or finding that ends them */
interface Span {
  calls: Numbered[]
  end: Numbered | null
}

/** The calls, split at each verdict or finding that was given: what came before one is its
 *  evidence. The open and the close are no evidence, nor is a verdict or finding refused */
function spans(lines: readonly Line[]): Span[] {
  const result: Span[] = []
  let calls: Numbered[] = []
  for (const [index, line] of lines.entries()) {
    const numbered = { no: index + 1, line }
    if (line.ok && (line.verdict !== undefined || line.finding !== undefined)) {
      result.push({ calls, end: numbered })
      calls = []
    } else if (line.op !== 'open' && line.op !== 'close') {
      if ((line.op === 'verdict' || line.op === 'finding') && !line.ok) continue
      calls.push(numbered)
    }
  }
  if (calls.length > 0) result.push({ calls, end: null })
  return result
}

const isEntry = ({ line }: Numbered) =>
  line.op === 'act' && (line.act?.action === 'deeplink' || line.act?.action === 'launch')

const passedCheck = ({ line }: Numbered) => line.op === 'expect' && line.ok

/** What failed on the App: a check that did not hold, or an action that found nothing to act on,
 *  the user's path broken as much. A stale ref or a wrong command is the agent's, and no sign */
const failedOnApp = ({ line }: Numbered) =>
  (line.op === 'expect' || line.op === 'act') &&
  (line.code === 'ASSERTION_FAILED' || line.code === 'AI_ASSERTION_FAILED')

/** Whether a check or an action failed on the App, and an entry was jumped to after it: a detour,
 *  perhaps */
function detour(calls: readonly Numbered[]): boolean {
  const failed = calls.findIndex(failedOnApp)
  return failed >= 0 && calls.slice(failed + 1).some(isEntry)
}

/** The earlier calls a verdict cites as its evidence, by their numbers in the transcript */
function citedOf(span: Span, lines: readonly Line[]): Numbered[] {
  return (span.end?.line.verdict?.cite ?? []).flatMap((no) => {
    const at = lines[no - 1]
    return at === undefined ? [] : [{ no, line: at }]
  })
}

/** One call as a line of evidence */
function evidence({ no, line }: Numbered, cwd: string): string {
  const where = (path: string) => code(relative(cwd, path))
  const app =
    line.app === undefined
      ? ''
      : `；${APP_SAID[line.app]}${line.log ? `，日志 ${where(line.log)}` : ''}`
  const mark = (line.ok ? '' : `：失败${line.code === null ? '' : `（${line.code}）`}`) + app
  if (line.op === 'act')
    return `- #${no} ${code(line.act?.code ?? `act ${JSON.stringify(line.args)}`)}${mark}`
  if (line.op === 'expect') {
    const parts = [
      `- #${no} ${line.expect ? code(line.expect.code) : code(`expect ${JSON.stringify(line.args)}`)}${line.ok ? '：通过' : mark}`,
    ]
    if (line.expect?.seqs?.length) parts.push(`请求 seq ${line.expect.seqs.join('、')}`)
    if (line.expect?.taskDir) parts.push(`裁决 ${where(line.expect.taskDir)}`)
    return parts.join('；')
  }
  if (line.op === 'screenshot' || (line.op === 'observe' && line.screenshot)) {
    return `- #${no} ${line.op === 'observe' ? 'observe，' : ''}截图 ${line.screenshot ? where(line.screenshot) : '（没有）'}${mark}`
  }
  if (line.op === 'requests' && line.requests) {
    const { seqs, saved } = line.requests
    if (saved !== undefined) return `- #${no} 请求 seq ${seqs.join('、')}：${where(saved)}${mark}`
    return `- #${no} 列出请求：${seqs.length === 0 ? '没有' : `seq ${seqs.join('、')}`}${mark}`
  }
  if (line.op === 'fault' && line.fault) {
    const { key, kind, code: made } = line.fault
    return made
      ? `- #${no} 故障 ${code(made)}${mark}`
      : `- #${no} 撤掉 ${code(key)} 的故障（${kind}）${mark}`
  }
  if (line.op === 'scenario' && line.scenario) {
    const { file, rules } = line.scenario
    return `- #${no} 换场景 ${code(file)}：${rules.length} 条规则，tunnel 的状态从头开始${mark}`
  }
  if (line.op === 'interrupts' && line.registry) {
    const { action, name } = line.registry
    return `- #${no} 登记表的 ${code(name)}：${action === 'off' ? '关掉，之后的调用不再处理它' : '重新打开'}${mark}`
  }
  if (line.op === 'run') return `- #${no} run${line.runDir ? ` ${where(line.runDir)}` : ''}${mark}`
  return `- #${no} ${line.op}${mark}`
}

/** The span's evidence: its calls, observes without a screenshot counted rather than listed */
function body(span: Span, cwd: string): string[] {
  const shown = span.calls.filter(({ line }) => line.op !== 'observe' || line.screenshot)
  const observed = span.calls.length - shown.length
  const entries = span.calls.filter(isEntry)
  return [
    ...(shown.length === 0 ? ['- 没有调用'] : shown.map((call) => evidence(call, cwd))),
    ...(observed > 0 ? [`- 读屏 ${observed} 次`] : []),
    ...(entries.length > 0
      ? [`- 入口：${entries.map(({ no, line }) => `#${no} ${code(line.act!.code)}`).join('；')}`]
      : []),
  ]
}

/** A scenario the session's network was on from a call, by its number, or from the open: null */
interface OnScenario {
  file: string | null
  at: number | null
}

/** The scenarios the session's network was on, in order: the one it opened on, none being null,
 *  then each scenario call's (iter-2) */
function scenariosOf(session: Session, lines: readonly Line[]): OnScenario[] {
  const calls = lines.flatMap((line, index) =>
    line.op === 'scenario' && line.ok && line.scenario
      ? [{ file: line.scenario.file, at: index + 1 }]
      : [],
  )
  // A session.json from before iter-2 has no initial: it never changed its scenario
  const initial =
    session.network?.initial ?? (calls.length === 0 ? session.network?.scenario : null)
  return [{ file: initial ?? null, at: null }, ...calls]
}

const scenarioName = (file: string | null) => (file === null ? '无' : code(file))

/** The scenarios of a span: the one on as it started, then the calls in it that changed it */
function spanScenarios(span: Span, timeline: readonly OnScenario[]): string {
  const from = span.calls[0]?.no ?? span.end?.no ?? Number.POSITIVE_INFINITY
  const to = span.end?.no ?? Number.POSITIVE_INFINITY
  const on = timeline.filter(({ at }) => at === null || at < from).at(-1)!
  const changed = timeline.filter(({ at }) => at !== null && at >= from && at < to)
  return [
    scenarioName(on.file),
    ...changed.map(({ file, at }) => `#${at} 起 ${scenarioName(file)}`),
  ].join('，')
}

/** acceptance.md of a session with an intent, or with findings: null for one with neither */
export function acceptanceReport(
  session: Session,
  lines: readonly Line[],
  cwd: string,
): string | null {
  const all = spans(lines)
  const findings = all.filter(({ end }) => end?.line.finding !== undefined)
  if (session.intent === undefined && findings.length === 0) return null
  const out: string[] = []
  const warnings: string[] = []
  const { intent } = session
  const timeline = scenariosOf(session, lines)
  // Each behavior says its scenario once the session changed it (iter-2)
  const changed = timeline.length > 1
  out.push(
    `# 验收：${intent?.id ?? `会话 ${session.id}`}`,
    '',
    `- 会话：${session.id}，${session.project}，设备 ${session.device.id}`,
    `- App：${session.app.bundleId ?? ''} ${
      session.appVersion
        ? `${session.appVersion.versionName}（${session.appVersion.versionCode}），安装于 ${session.appVersion.installedAt}`
        : '不知道版本'
    }`,
    `- 开始：${session.startedAt}${session.closedAt === null ? '，还开着' : `，结束：${session.closedAt}`}`,
    ...(intent ? [`- 意图：${code(relative(cwd, resolve(cwd, intent.file)))}`] : []),
    `- 场景：${timeline
      .map(({ file, at }) => (at === null ? scenarioName(file) : `#${at} 起 ${scenarioName(file)}`))
      .join('；')}`,
    ...(existsSync(join(cwd, '.turtle', 'sessions', session.id, 'logs.txt'))
      ? [`- App 的日志：${code(`.turtle/sessions/${session.id}/logs.txt`)}`]
      : []),
    `- 证据的编号是 ${code(relative(cwd, `${cwd}/.turtle/sessions/${session.id}/transcript.jsonl`))} 的行号`,
    '',
  )

  if (intent) {
    const verdicts = all.filter(({ end }) => end?.line.verdict !== undefined)
    const last = (n: number) => verdicts.filter(({ end }) => end!.line.verdict!.n === n)
    out.push('## 结论', '', '| 预期行为 | 结论 | 理由 |', '| --- | --- | --- |')
    for (const { n, text } of intent.behaviors) {
      const given = last(n).at(-1)?.end?.line.verdict
      out.push(
        `| ${n}. ${cell(text)} | ${given ? RESULTS[given.result] : '**没有结论**'} | ${cell(given?.reason ?? '')} |`,
      )
    }
    out.push('')
    for (const { n, text } of intent.behaviors) {
      const given = last(n)
      const span = given.at(-1)
      if (span === undefined) {
        warnings.push(`预期行为 ${n} 没有结论`)
        continue
      }
      const { result, reason } = span.end!.line.verdict!
      out.push(`## ${n}. ${text}：${RESULTS[result]}`, '', `理由：${reason}`, '')
      if (changed) out.push(`场景：${spanScenarios(span, timeline)}`, '')
      if (given.length > 1) {
        const before = given
          .slice(0, -1)
          .map(({ end }) => `${RESULTS[end!.line.verdict!.result]}（#${end!.no}）`)
        out.push(`之前的结论：${before.join('，')}`, '')
      }
      out.push(...body(span, cwd))
      // Earlier calls the verdict cites as its evidence too (iter-1)
      const cited = citedOf(span, lines)
      if (cited.length > 0) {
        out.push('- 引用：', ...cited.map((call) => `  ${evidence(call, cwd)}`))
      }
      out.push('')
      if (result === 'holds' && ![...span.calls, ...cited].some(passedCheck)) {
        warnings.push(`预期行为 ${n} 判了成立，但证据里没有一条通过的检查`)
      }
      const failedChecks = [...span.calls, ...cited].filter(
        (call) => call.line.op === 'expect' && failedOnApp(call),
      )
      if (result === 'holds' && failedChecks.length > 0) {
        warnings.push(
          `预期行为 ${n} 判了成立，但证据里有失败的检查（${failedChecks.map(({ no }) => `#${no}`).join('、')}）：` +
            '理由里要说明它为什么不算',
        )
      }
      // The verdict's evidence, its own calls and those it cites (review 5)
      const evidenceOf = [...span.calls, ...citedOf(span, lines)]
      const troubled = evidenceOf.filter(({ line }) => line.app !== undefined)
      if (troubled.length > 0) {
        warnings.push(
          `预期行为 ${n} 的证据里，App 没有响应或崩溃了（${troubled.map(({ no }) => `#${no}`).join('、')}）：` +
            '这条结论可能是环境造成的，不是 App 的行为',
        )
      }
      if (result === 'holds' && detour(span.calls)) {
        warnings.push(
          `预期行为 ${n} 判了成立，但证据里先有检查或操作失败，后面又用了 deeplink 或 launch：可能绕路`,
        )
      }
    }
  }

  if (findings.length > 0) {
    out.push('## 发现', '')
    for (const [index, span] of findings.entries()) {
      out.push(`### F${index + 1}. ${span.end!.line.finding!.title}`, '', ...body(span, cwd), '')
      if (span.calls.length === 0) {
        warnings.push(`发现 F${index + 1} 没有证据：记发现之前，先用 observe 或检查把它再现一次`)
      }
    }
  }

  // A key that matched several requests read the newest, which may not be the one meant (iter-1)
  for (const [index, { expect }] of lines.entries()) {
    if (!expect?.matched) continue
    warnings.push(
      `#${index + 1} 的 key 匹配了 ${expect.matched.length} 条请求（seq ${expect.matched.join('、')}），` +
        `读的是最新的 seq ${expect.seqs?.join('、') ?? ''}：要验的是另一条，就用它的 seq 再查一次`,
    )
  }

  // A crash the App's log has, which close found (iter-1)
  for (const [index, line] of lines.entries()) {
    if (line.op === 'close' && line.app === 'crash') {
      warnings.push(`会话里 App 崩溃过：#${index + 1} 关闭会话时，App 的日志里有崩溃（logs.txt）`)
    }
  }

  const rest = all.find(({ end }) => end === null)
  if (rest !== undefined) {
    warnings.push(`最后一条结论或发现之后还有 ${rest.calls.length} 个调用，没有归到任何一条`)
  }
  out.push(
    '## 提醒',
    '',
    ...(warnings.length === 0 ? ['无'] : warnings.map((each) => `- ${each}`)),
    '',
  )
  return out.join('\n')
}
