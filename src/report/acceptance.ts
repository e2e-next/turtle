// acceptance.md (intent-acceptance): what a session that verified an intent, or explored, comes to,
// written by turtle from the session's transcript and nothing else, so that its evidence is what
// the session did and no agent's account of it. A behavior's evidence is the calls since the
// verdict or finding before its verdict; turtle points out a verdict the evidence does not carry: a
// behavior with none, `holds` with no check that passed, and `holds` after a check or an action
// failed and an entry was jumped to by a deeplink or a launch, which is how a detour looks.
import { existsSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { L, type Lang } from '../lang.ts'
import type { Session } from '../session/state.ts'
import type { Line } from '../session/transcript.ts'

const RESULTS = { holds: '成立', fails: '不成立', unchecked: '没查到' } as const

/** The system's dialog a call's screen had (iter-1) */
const APP_SAID = {
  anr: '屏幕上是系统报 App 无响应的弹窗',
  crash: '屏幕上是系统报 App 屡次停止运行的弹窗',
} as const

/** What a weak check says less than it seems to (iter-2) */
const WEAK = {
  self: '弱：按这段文字找到元素，又验同一段文字，只说明屏幕上有这段文字',
  unseen: '弱：会话里之前没有调用匹配到过这个定位器，从没匹配过的定位器 hidden 也会通过',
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
      // A remark on a verdict or a finding is no evidence of what comes next (iter-2)
      if (isRemark(line)) continue
      calls.push(numbered)
    }
  }
  if (calls.length > 0) result.push({ calls, end: null })
  return result
}

/** A note on a behavior's verdict or a finding, rather than evidence of the one under way: one
 *  refused as well, which a closed session's transcript may end with */
const isRemark = (line: Line) =>
  line.op === 'note' && (line.args['behavior'] !== undefined || line.args['finding'] !== undefined)

/** The remarks the notes made on behavior n, or on finding k */
function remarksOn(
  lines: readonly Line[],
  on: { behavior: number } | { finding: number },
  cwd: string,
): string[] {
  const said = lines.flatMap((line, index) => {
    const note = isRemark(line) && line.ok ? line.note! : undefined
    const mine = 'behavior' in on ? note?.behavior === on.behavior : note?.finding === on.finding
    if (!mine) return []
    const file = note!.file === undefined ? '' : `（文件 ${code(relative(cwd, note!.file))}）`
    return [`- #${index + 1} ${note!.text}${file}`]
  })
  return said.length === 0 ? [] : ['备注：', ...said, '']
}

const isEntry = ({ line }: Numbered) =>
  line.op === 'act' &&
  (line.act?.action === 'deeplink' ||
    // A resumed one brings the App back as it was: no start over (review 8)
    (line.act?.action === 'launch' && line.act.resume !== true))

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

/** The earlier calls a verdict or a finding cites as its evidence, by their numbers in the
 *  transcript */
function citedOf(span: Span, lines: readonly Line[]): Numbered[] {
  const end = span.end?.line
  return (end?.verdict?.cite ?? end?.finding?.cite ?? []).flatMap((no) => {
    const at = lines[no - 1]
    return at === undefined ? [] : [{ no, line: at }]
  })
}

/** A device as a person knows it, its name and its system, then mobilecli's id, which for a
 *  simulator is a udid that says nothing: iPhone 16, iOS 18.3 (1B47…) (ios-ai-triage) */
export function deviceSaid(
  {
    id,
    name,
    model,
    platform,
    osVersion,
  }: {
    id: string
    name?: string
    model?: string
    platform?: string
    osVersion?: string
  },
  lang: Lang,
): string {
  const system =
    osVersion === undefined ? undefined : `${platform === 'ios' ? 'iOS' : 'Android'} ${osVersion}`
  const known = [name || model, system].filter((part) => part)
  return known.length === 0
    ? id
    : L(lang, `${known.join(', ')} (${id})`, `${known.join('，')}（${id}）`)
}

/** A call's time, HH:MM:SS by this machine's clock, in its time zone (iter-2) */
function timeOf(ts: string): string {
  const at = new Date(ts)
  return Number.isNaN(at.getTime()) ? '' : at.toTimeString().slice(0, 8)
}

/** This machine's time zone as the report's times are in, UTC+08:00 say */
function zoneOf(ts: string): string {
  const minutes = -new Date(ts).getTimezoneOffset()
  const sign = minutes < 0 ? '-' : '+'
  const pad = (n: number) => String(Math.floor(n)).padStart(2, '0')
  return `UTC${sign}${pad(Math.abs(minutes) / 60)}:${pad(Math.abs(minutes) % 60)}`
}

/** The seqs of requests a call listed or read: a long list as how many and their range (iter-2) */
function seqsSaid(seqs: readonly number[]): string {
  if (seqs.length <= 10) return `seq ${seqs.join('、')}`
  return `${seqs.length} 条，seq ${Math.min(...seqs)}–${Math.max(...seqs)}`
}

/** One call as a line of evidence: its number, its time, what it did, and the dialogs the registry
 *  closed during it (iter-2) */
function evidence(call: Numbered, cwd: string, lines: readonly Line[]): string {
  const { no, line } = call
  const closed = line.interrupts?.length
    ? `；登记表关掉了 ${line.interrupts.map((name) => code(name)).join('、')}`
    : ''
  // A popup alone in the tree, which left the screen behind it out (iter-3)
  const popup = line.popup
    ? `；只读得到一个弹出窗口（${line.popup.width}×${line.popup.height}，在 (${line.popup.x},${line.popup.y})），它后面的界面不在树里`
    : ''
  const said = evidenceOf(call, cwd, lines)
  const time = timeOf(line.ts)
  return `- #${no} ${time === '' ? '' : `${time} `}${said.slice(`- #${no} `.length)}${closed}${popup}`
}

/** One call as a line of evidence, what it did */
function evidenceOf({ no, line }: Numbered, cwd: string, lines: readonly Line[]): string {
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
    if (line.expect?.weak) parts.push(WEAK[line.expect.weak])
    if (line.expect?.seqs?.length) parts.push(`请求 ${seqsSaid(line.expect.seqs)}`)
    if (line.expect?.taskDir) parts.push(`裁决 ${where(line.expect.taskDir)}`)
    return parts.join('；')
  }
  if (line.op === 'observe') {
    // The screen it read, by its hash, and when it was one an observe read before, which (iter-2)
    const before =
      line.treeHash === null
        ? -1
        : lines
            .slice(0, no - 1)
            .findLastIndex(({ op, treeHash }) => op === 'observe' && treeHash === line.treeHash)
    const parts = [
      `- #${no} observe${line.treeHash === null ? '' : `：屏幕 ${code(line.treeHash)}${before >= 0 ? `（和 #${before + 1} 相同）` : ''}`}`,
      ...(line.outline ? [`大纲 ${where(line.outline)}`] : []),
      ...(line.screenshot ? [`截图 ${where(line.screenshot)}`] : []),
    ]
    return `${parts.join('；')}${mark}`
  }
  if (line.op === 'screenshot') {
    return `- #${no} 截图 ${line.screenshot ? where(line.screenshot) : '（没有）'}${mark}`
  }
  if (line.op === 'requests' && line.requests) {
    const { seqs, saved, path } = line.requests
    if (saved !== undefined && path !== undefined) {
      return `- #${no} 请求 seq ${seqs.join('、')} 的 ${code(path)}：${where(saved)}${mark}`
    }
    if (saved !== undefined) return `- #${no} 请求 seq ${seqs.join('、')}：${where(saved)}${mark}`
    return `- #${no} 列出请求：${seqs.length === 0 ? '没有' : seqsSaid(seqs)}${mark}`
  }
  if (line.op === 'fault' && line.fault) {
    const { key, kind, code: made } = line.fault
    // clear has net.unfault's line since net-fault-undo, and none before
    return made && kind !== 'clear'
      ? `- #${no} 故障 ${code(made)}${mark}`
      : `- #${no} 撤掉 ${code(key)} 的故障（${kind}）${mark}`
  }
  if (line.op === 'settings' && line.settings) {
    return `- #${no} 设置 ${code(line.settings.code)}${mark}`
  }
  if (line.op === 'logs' && line.logs) {
    const { saved, lines, grep, waited } = line.logs
    const what =
      grep === undefined ? '' : `（--grep ${code(grep)}${waited ? `，等了最多 ${waited} ms` : ''}）`
    return `- #${no} App 的日志${what}：${lines} 行 ${where(saved)}${mark}`
  }
  if (line.op === 'note' && line.note) {
    const { text, file } = line.note
    return `- #${no} 备注：${text}${file === undefined ? '' : `（文件 ${where(file)}）`}${mark}`
  }
  if (line.op === 'scenario' && line.scenario) {
    const { file, rules } = line.scenario
    return `- #${no} 换场景 ${code(file)}：${rules.length} 条规则，tunnel 的状态从头开始${mark}`
  }
  if (line.op === 'interrupts' && !line.registry) return `- #${no} 列出登记表的条目${mark}`
  if (line.op === 'interrupts' && line.registry) {
    const { action, name } = line.registry
    return `- #${no} 登记表的 ${code(name)}：${action === 'off' ? '关掉，之后的调用不再处理它' : '重新打开'}${mark}`
  }
  if (line.op === 'run') return `- #${no} run${line.runDir ? ` ${where(line.runDir)}` : ''}${mark}`
  return `- #${no} ${line.op}${mark}`
}

/** The span's evidence: its calls, each observe with the screen it read (iter-2) */
function body(span: Span, cwd: string, lines: readonly Line[]): string[] {
  const entries = span.calls.filter(isEntry)
  return [
    ...(span.calls.length === 0
      ? ['- 没有调用']
      : span.calls.map((call) => evidence(call, cwd, lines))),
    ...(entries.length > 0
      ? [`- 入口：${entries.map(({ no, line }) => `#${no} ${code(line.act!.code)}`).join('；')}`]
      : []),
  ]
}

/** A reason as the table gives it: its first sentence, cut short, the whole of it under its
 *  behavior (review: a report printed each reason two or three times) */
function gist(reason: string): string {
  // A line break is a space in a cell, as it was before (review M1)
  const flat = reason.replace(/\s*\n\s*/g, ' ').trim()
  const first = (/^.*?[。！？]|^.*?[.!?](?=\s)/.exec(flat)?.[0] ?? flat).trim()
  return first.length > 80 ? `${first.slice(0, 79)}…` : first
}

/** A scenario the session's network was on from a call, by its number, or from the open: null */
interface OnScenario {
  file: string | null
  at: number | null
}

/** The scenarios the session's network was on, in order: the one it opened on, none being null,
 *  then each scenario call's (iter-2) */
function scenariosOf(session: Session, lines: readonly Line[]): OnScenario[] {
  // One tunnel refused after the rules went back left the session on none (review 10)
  const calls = lines.flatMap((line, index) =>
    line.op === 'scenario' && line.scenario && (line.ok || line.scenario.off)
      ? [{ file: line.scenario.off ? null : line.scenario.file, at: index + 1 }]
      : [],
  )
  // A session.json from before iter-2 has no initial: it never changed its scenario
  const initial =
    session.network?.initial ?? (calls.length === 0 ? session.network?.scenario : null)
  return [{ file: initial ?? null, at: null }, ...calls]
}

const scenarioName = (file: string | null) => (file === null ? '无' : code(file))

/** The device's time as the session opened (iter-2): what a time on its screen is read against */
function deviceTimeSaid({ timeZone, hours, behindMs }: NonNullable<Session['deviceTime']>): string {
  const clock =
    behindMs === null
      ? '钟和本机差多少不知道'
      : Math.abs(behindMs) < 500
        ? '钟和本机一致'
        : `钟比本机${behindMs > 0 ? '慢' : '快'} ${(Math.abs(behindMs) / 1000).toFixed(1)} s`
  return [
    `时区 ${timeZone ?? '不知道'}`,
    hours === null ? '12 还是 24 小时制跟语言走' : `${hours} 小时制`,
    clock,
  ].join('，')
}

/** Where the scenario an intent's session opened on came from (iter-2): the intent, or the command
 *  line, in place of what the intent names, if it names one */
function openedOn(session: Session, lines: readonly Line[]): string {
  const { intent } = session
  if (intent === undefined) return ''
  const given = lines.find(({ op }) => op === 'open')?.args['scenario']
  if (typeof given === 'string' && given !== intent.network) {
    return intent.network === undefined
      ? '（命令行给的）'
      : `（命令行给的；意图写的是 ${code(intent.network)}）`
  }
  return intent.network === undefined ? '' : '（意图的）'
}

/** The scenarios of a span: the one on as it started, then the calls in it that changed it */
function spanScenarios(span: Span, timeline: readonly OnScenario[]): string {
  const from = span.calls[0]?.no ?? span.end?.no ?? Number.POSITIVE_INFINITY
  // The changes among its own calls: a corrected try's span joins two windows, with other
  // behaviors' calls between them (review 7)
  const changed = timeline.filter(({ at }) => at !== null && span.calls.some(({ no }) => no === at))
  const on = timeline.filter(({ at }) => at === null || at < from).at(-1)!
  // A span that starts with a change ran nothing on the scenario before it
  const first = changed[0]?.at === from ? [] : [on]
  return [...first, ...changed]
    .map(({ file, at }, index) =>
      index === 0 && first.length > 0
        ? `${scenarioName(file)}${at === null ? '' : `（#${at} 起的那次）`}`
        : `#${at} 起 ${scenarioName(file)}`,
    )
    .join('，')
}

/** One try of a behavior (iter-2): the span of the verdict that counts for it, with the calls of
 *  the verdicts it corrected; those verdicts, `amended`, oldest first; and `earlier`, the verdicts
 *  a transcript from before iter-2 gave the behavior before its last, which counted as that one */
interface Try {
  span: Span
  amended: Numbered[]
  earlier: Numbered[]
}

/** A behavior's verdicts as tries: a first verdict, or one --again, starts one; one --amend
 *  corrects the try's last, taking on its calls; one with neither, which a transcript from before
 *  iter-2 has, counted as the last, its calls alone, as it did then */
function tries(verdicts: readonly Span[]): Try[] {
  const result: Try[] = []
  for (const span of verdicts) {
    const verdict = span.end!.line.verdict!
    const last = result.at(-1)
    if (last === undefined || verdict.again) {
      result.push({ span, amended: [], earlier: [] })
    } else if (verdict.amend) {
      result[result.length - 1] = {
        span: { calls: [...last.span.calls, ...span.calls], end: span.end },
        amended: [...last.amended, last.span.end!],
        earlier: last.earlier,
      }
    } else {
      result[result.length - 1] = {
        span,
        amended: [],
        earlier: [...last.earlier, ...last.amended, last.span.end!],
      }
    }
  }
  return result
}

/** What a behavior comes to over its tries (iter-2): a failure that comes and goes is a failure,
 *  and says how often; tries that could not be checked count for nothing while one could */
function overall(given: readonly Try[]): string {
  const verdicts = given.map(({ span }) => span.end!.line.verdict!)
  const checked = verdicts.filter(({ result }) => result !== 'unchecked')
  const failing = checked.filter(({ result }) => result === 'fails').length
  const unchecked = verdicts.length - checked.length
  const word =
    checked.length === 0
      ? RESULTS.unchecked
      : failing > 0 && failing < checked.length
        ? `${RESULTS.fails}（偶发：${checked.length} 次里 ${failing} 次）`
        : `${failing > 0 ? RESULTS.fails : RESULTS.holds}${checked.length > 1 ? `（${checked.length} 次）` : ''}`
  const part = checked.some(({ uncheckedPart }) => uncheckedPart !== undefined)
  return [
    word,
    ...(unchecked > 0 && checked.length > 0 ? [`另有 ${unchecked} 次没查到`] : []),
    ...(part ? ['部分没查到'] : []),
  ].join('，')
}

/** At most this many tags or keys a line of the window names, the rest counted */
const WINDOW_SHOWN = 5

/** Names, `A ×2、B ×1`, the first WINDOW_SHOWN of them, and how many more */
function named(entries: readonly [string, number][], quote = false): string {
  const shown = entries
    .slice(0, WINDOW_SHOWN)
    .map(([name, count]) => `${quote ? code(name) : name} ×${count}`)
  const more = entries.length - shown.length
  return `${shown.join('、')}${more > 0 ? ` 等 ${entries.length} 种` : ''}`
}

/** The keys of the requests tunnel could not answer that no window before `line`'s had */
function newUnmatched(line: Line, lines: readonly Line[]): [string, number][] {
  const at = lines.indexOf(line)
  const seen = new Set(
    lines
      .slice(0, at < 0 ? lines.length : at)
      .flatMap((each) => Object.keys(each.window?.unmatched ?? {})),
  )
  return Object.entries(line.window?.unmatched ?? {}).filter(([key]) => !seen.has(key))
}

/** The errors of the App's log and the requests tunnel could not answer in a verdict's or a
 *  finding's window, which it read as it was given (iter-2): those new in the session first, with
 *  an example, then how many of the ones it had before */
function windowOf(line: Line): string[] {
  const { errors, unmatched, errorTotal } = line.window ?? {}
  const fresh = (errors ?? []).filter((error) => error.new)
  const known = (errors ?? []).filter((error) => !error.new)
  const total = errorTotal ?? (errors ?? []).reduce((sum, { count }) => sum + count, 0)
  return [
    ...(errors?.length
      ? [
          `- App 的报错：${total} 次` +
            (fresh.length > 0
              ? `；会话里新出现的：${fresh
                  .slice(0, WINDOW_SHOWN)
                  .map(
                    ({ tag, count, example }) =>
                      `${code(tag)} ×${count}（例：${cell(example ?? '')}）`,
                  )
                  .join('；')}${fresh.length > WINDOW_SHOWN ? ` 等 ${fresh.length} 种` : ''}`
              : '') +
            (known.length > 0
              ? `；之前出现过的：${named(
                  known.map(({ tag, count }) => [tag, count]),
                  true,
                )}`
              : ''),
        ]
      : []),
    ...(unmatched
      ? [`- tunnel 没有规则也没有录制、答了 404 的请求：${named(Object.entries(unmatched), true)}`]
      : []),
  ]
}

/** The reminders of a verdict's window: what the App said and tunnel could not answer while the
 *  behavior was checked, the first time the session had it, which a check of it may not have seen */
function windowWarnings(which: string, line: Line, lines: readonly Line[]): string[] {
  const fresh = (line.window?.errors ?? []).filter((error) => error.new)
  const unanswered = newUnmatched(line, lines)
  return [
    ...(fresh.length > 0
      ? [
          `${which} 的窗口里，App 第一次打出这些报错（${named(fresh.map(({ tag, count }) => [tag, count]))}）：` +
            '看看和这条行为有没有关系',
        ]
      : []),
    ...(unanswered.length > 0
      ? [
          `${which} 的窗口里有 tunnel 第一次答不了的请求（${named(unanswered)}）：App 的表现可能受它们左右`,
        ]
      : []),
  ]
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
    `- 会话：${session.id}，${session.project}，设备 ${deviceSaid(session.device, 'zh')}`,
    `- App：${session.app.bundleId ?? ''} ${
      session.appVersion
        ? `${session.appVersion.versionName}（${session.appVersion.versionCode}），安装于 ${session.appVersion.installedAt}`
        : '不知道版本'
    }`,
    ...(session.deviceTime ? [`- 设备的时间：${deviceTimeSaid(session.deviceTime)}`] : []),
    `- 开始：${session.startedAt}${session.closedAt === null ? '，还开着' : `，结束：${session.closedAt}`}`,
    ...(intent
      ? [
          `- 意图：${code(relative(cwd, resolve(cwd, intent.file)))}${intent.status === 'draft' ? '，草稿' : ''}`,
        ]
      : []),
    // What a draft left open as the session opened (iter-2)
    ...(intent?.questions?.length || intent?.moreQuestions
      ? [
          '- 待确认（打开会话时）：',
          ...(intent.questions ?? []).map(
            ({ from, text }) => `  - ${from === 'coverage' ? 'coverage.md：' : ''}${text}`,
          ),
          // Those no behavior of the intent waits on, as coverage.md says (iter-3)
          ...(intent.moreQuestions
            ? [
                `  - coverage.md 里还有 ${intent.moreQuestions} 个待确认问题，这条意图的预期行为都不依赖它们`,
              ]
            : []),
        ]
      : []),
    `- 场景：${timeline
      .map(({ file, at }) =>
        at === null
          ? `${scenarioName(file)}${openedOn(session, lines)}`
          : `#${at} 起 ${scenarioName(file)}`,
      )
      .join('；')}`,
    ...(existsSync(join(cwd, '.turtle', 'sessions', session.id, 'logs.txt'))
      ? [`- App 的日志：${code(`.turtle/sessions/${session.id}/logs.txt`)}`]
      : []),
    `- 证据的编号是 ${code(relative(cwd, `${cwd}/.turtle/sessions/${session.id}/transcript.jsonl`))} 的行号，时刻是本机时间（${zoneOf(session.startedAt)}）`,
    '',
  )

  if (intent) {
    const verdicts = all.filter(({ end }) => end?.line.verdict !== undefined)
    const triesOf = (n: number) => tries(verdicts.filter(({ end }) => end!.line.verdict!.n === n))
    out.push('## 结论', '', '| 预期行为 | 结论 | 理由 |', '| --- | --- | --- |')
    for (const { n, text } of intent.behaviors) {
      const given = triesOf(n)
      const last = given.at(-1)?.span.end?.line.verdict
      out.push(
        `| ${n}. ${cell(text)} | ${last ? overall(given) : '**没有结论**'} | ${cell(gist(last?.reason ?? ''))} |`,
      )
    }
    out.push('')
    for (const { n, text } of intent.behaviors) {
      const given = triesOf(n)
      if (given.length === 0) {
        warnings.push(`预期行为 ${n} 没有结论`)
        continue
      }
      out.push(`## ${n}. ${text}：${overall(given)}`, '')
      // A failure that comes and goes is one, and says how often (iter-2)
      const results = given.map(({ span }) => span.end!.line.verdict!.result)
      const failing = given.filter(({ span }) => span.end!.line.verdict!.result === 'fails')
      if (failing.length > 0 && results.includes('holds')) {
        const checked = results.filter((result) => result !== 'unchecked').length
        warnings.push(
          `预期行为 ${n} 偶发：${checked} 次里 ${failing.length} 次不成立（${failing.map(({ span }) => `#${span.end!.no}`).join('、')}）`,
        )
      }
      for (const [index, attempt] of given.entries()) {
        const { span } = attempt
        const { result, reason, uncheckedPart } = span.end!.line.verdict!
        // A behavior tried once reads as it did before there were tries
        const which = given.length === 1 ? `预期行为 ${n}` : `预期行为 ${n} 第 ${index + 1} 次`
        if (given.length > 1) {
          out.push(
            `### 第 ${index + 1} 次：${RESULTS[result]}${uncheckedPart === undefined ? '' : '，部分没查到'}`,
            '',
          )
        }
        out.push(`理由：${reason}`, '')
        if (uncheckedPart !== undefined) {
          out.push(`没查到的部分：${uncheckedPart}`, '')
          warnings.push(`${which} 有没查到的部分（#${span.end!.no}）：${uncheckedPart}`)
        }
        if (changed) out.push(`场景：${spanScenarios(span, timeline)}`, '')
        if (attempt.earlier.length > 0) {
          const before = attempt.earlier.map(
            ({ no, line }) => `${RESULTS[line.verdict!.result]}（#${no}）`,
          )
          out.push(`之前的结论：${before.join('，')}`, '')
        }
        if (attempt.amended.length > 0) {
          // The latest first; their reasons are in the transcript (review 8)
          const before = [...attempt.amended]
            .reverse()
            .map(({ no, line }) => `${RESULTS[line.verdict!.result]}（#${no}）`)
          out.push(`改过：原来是 ${before.join('，再之前是 ')}`, '')
        }
        out.push(...body(span, cwd, lines))
        // Earlier calls the verdicts cite as their evidence too (iter-1), a corrected one's as well
        const verdicts = [...attempt.amended, span.end!]
        const cited = verdicts
          .flatMap((end) => citedOf({ calls: [], end }, lines))
          // A call two of them cite is one piece of evidence (review 12)
          .filter((call, index, all) => all.findIndex(({ no }) => no === call.no) === index)
        if (cited.length > 0) {
          out.push('- 引用：', ...cited.map((call) => `  ${evidence(call, cwd, lines)}`))
        }
        // The window of each verdict of the try, a corrected one's too (review 2)
        out.push(...verdicts.flatMap(({ line }) => windowOf(line)), '')
        warnings.push(...verdicts.flatMap(({ line }) => windowWarnings(which, line, lines)))
        const evidenceOf = [...span.calls, ...cited]
        const passed = evidenceOf.filter(passedCheck)
        if (result === 'holds' && passed.length === 0) {
          warnings.push(`${which} 判了成立，但证据里没有一条通过的检查`)
        }
        // A holds that rests on weak checks alone (iter-2)
        if (
          result === 'holds' &&
          passed.length > 0 &&
          passed.every(({ line }) => line.expect?.weak)
        ) {
          warnings.push(
            `${which} 判了成立，但通过的检查都是弱的（${passed.map(({ no }) => `#${no}`).join('、')}）：` +
              '它们证明不了这条行为，理由里要说明靠什么判的',
          )
        }
        const failedChecks = evidenceOf.filter(
          (call) => call.line.op === 'expect' && failedOnApp(call),
        )
        if (result === 'holds' && failedChecks.length > 0) {
          warnings.push(
            `${which} 判了成立，但证据里有失败的检查（${failedChecks.map(({ no }) => `#${no}`).join('、')}）：` +
              '理由里要说明它为什么不算',
          )
        }
        // The verdict's evidence, its own calls and those it cites (review 5)
        const troubled = evidenceOf.filter(({ line }) => line.app !== undefined)
        if (troubled.length > 0) {
          warnings.push(
            `${which} 的证据里，App 没有响应或崩溃了（${troubled.map(({ no }) => `#${no}`).join('、')}）：` +
              '这条结论可能是环境造成的，不是 App 的行为',
          )
        }
        if (result === 'holds' && detour(span.calls)) {
          warnings.push(
            `${which} 判了成立，但证据里先有检查或操作失败，后面又用了 deeplink 或 launch：可能绕路`,
          )
        }
      }
      out.push(...remarksOn(lines, { behavior: n }, cwd))
    }
  }

  if (findings.length > 0) {
    out.push('## 发现', '')
    for (const [index, span] of findings.entries()) {
      const { title, reason } = span.end!.line.finding!
      // Its evidence, its own calls and those it cites, a one-off action's say (iter-2)
      const cited = citedOf(span, lines)
      out.push(
        `### F${index + 1}. ${title}`,
        '',
        ...(reason === undefined ? [] : [reason, '']),
        ...body(span, cwd, lines),
        ...(cited.length > 0
          ? ['- 引用：', ...cited.map((call) => `  ${evidence(call, cwd, lines)}`)]
          : []),
        ...windowOf(span.end!.line),
        '',
        ...remarksOn(lines, { finding: index + 1 }, cwd),
      )
      if (span.calls.length === 0 && cited.length === 0) {
        warnings.push(
          `发现 F${index + 1} 没有证据：记发现之前，先用 observe 或检查把它再现一次，或者用 --cite 引用之前的调用`,
        )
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

  // The dialogs the registry closed on the way, which no screenshot shows (iter-2)
  const closedBy = new Map<string, number[]>()
  for (const [index, line] of lines.entries()) {
    for (const name of line.interrupts ?? []) {
      closedBy.set(name, [...(closedBy.get(name) ?? []), index + 1])
    }
  }
  if (closedBy.size > 0) {
    warnings.push(
      `登记表在会话里关掉了弹窗：${[...closedBy]
        .map(([name, nos]) => `${code(name)}（${nos.map((no) => `#${no}`).join('、')}）`)
        .join('、')}：它们出现在用户的路径上，被关掉的那一屏没有截图`,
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
