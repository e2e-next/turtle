// acceptance.md (intent-acceptance): what a session that verified an intent, or explored, comes to,
// written by turtle from the session's transcript and nothing else, so that its evidence is what
// the session did and no agent's account of it. A behavior's evidence is the calls since the
// verdict or finding before its verdict; turtle points out a verdict the evidence does not carry: a
// behavior with none, `holds` with no check that passed, and `holds` after a check or an action
// failed and an entry was jumped to by a deeplink or a launch, which is how a detour looks. It is in
// the intent's language, or the findings' where there is no intent (report-english).
import { existsSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { L, type Lang, languageOf } from '../lang.ts'
import type { Session } from '../session/state.ts'
import type { Line } from '../session/transcript.ts'

const RESULTS: Record<'holds' | 'fails' | 'unchecked', [en: string, zh: string]> = {
  holds: ['holds', '成立'],
  fails: ['fails', '不成立'],
  unchecked: ['unchecked', '没查到'],
}

/** The system's dialog a call's screen had (iter-1) */
const APP_SAID: Record<NonNullable<Line['app']>, [en: string, zh: string]> = {
  anr: ["the system's dialog says the App is not responding", '屏幕上是系统报 App 无响应的弹窗'],
  crash: [
    "the system's dialog says the App keeps stopping",
    '屏幕上是系统报 App 屡次停止运行的弹窗',
  ],
}

/** What a weak check says less than it seems to (iter-2) */
const WEAK: Record<'self' | 'unseen', [en: string, zh: string]> = {
  self: [
    'weak: it finds the element by the text it checks, so it holds wherever that text is on the screen',
    '弱：按这段文字找到元素，又验同一段文字，只说明屏幕上有这段文字',
  ],
  unseen: [
    'weak: no call of this session matched this locator before, and toBeHidden passes for a locator that matches nothing',
    '弱：会话里之前没有调用匹配到过这个定位器，从没匹配过的定位器 hidden 也会通过',
  ],
}

/** A count of English things: 1 rule, 2 rules */
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

/** Calls by their numbers in the transcript */
const numbered = (calls: readonly { no: number }[], lang: Lang) =>
  calls.map(({ no }) => `#${no}`).join(L(lang, ', ', '、'))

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
  lang: Lang,
): string[] {
  const said = lines.flatMap((line, index) => {
    const note = isRemark(line) && line.ok ? line.note! : undefined
    const mine = 'behavior' in on ? note?.behavior === on.behavior : note?.finding === on.finding
    if (!mine) return []
    const file = note!.file === undefined ? undefined : code(relative(cwd, note!.file))
    const attached = file === undefined ? '' : L(lang, ` (file ${file})`, `（文件 ${file}）`)
    return [`- #${index + 1} ${note!.text}${attached}`]
  })
  return said.length === 0 ? [] : [L(lang, 'Notes:', '备注：'), ...said, '']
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
function seqsSaid(seqs: readonly number[], lang: Lang): string {
  if (seqs.length <= 10) return `seq ${seqs.join(L(lang, ', ', '、'))}`
  const range = `seq ${Math.min(...seqs)}–${Math.max(...seqs)}`
  return L(lang, `${seqs.length}, ${range}`, `${seqs.length} 条，${range}`)
}

/** One call as a line of evidence: its number, its time, what it did, and the dialogs the registry
 *  closed during it (iter-2) */
function evidence(call: Numbered, cwd: string, lines: readonly Line[], lang: Lang): string {
  const { no, line } = call
  const registry = line.interrupts?.map((name) => code(name)).join(L(lang, ', ', '、'))
  const closed = registry
    ? L(lang, `; the registry closed ${registry}`, `；登记表关掉了 ${registry}`)
    : ''
  // A popup alone in the tree, which left the screen behind it out (iter-3)
  const at = line.popup && `(${line.popup.x},${line.popup.y})`
  const popup = line.popup
    ? L(
        lang,
        `; only a popup could be read (${line.popup.width}×${line.popup.height} at ${at}): the screen behind it is not in the tree`,
        `；只读得到一个弹出窗口（${line.popup.width}×${line.popup.height}，在 ${at}），它后面的界面不在树里`,
      )
    : ''
  const said = evidenceOf(call, cwd, lines, lang)
  const time = timeOf(line.ts)
  return `- #${no} ${time === '' ? '' : `${time} `}${said.slice(`- #${no} `.length)}${closed}${popup}`
}

/** One call as a line of evidence, what it did */
function evidenceOf(
  { no, line }: Numbered,
  cwd: string,
  lines: readonly Line[],
  lang: Lang,
): string {
  const where = (path: string) => code(relative(cwd, path))
  const next = L(lang, '; ', '；')
  const app =
    line.app === undefined
      ? ''
      : `${next}${L(lang, ...APP_SAID[line.app])}${line.log ? L(lang, `, log ${where(line.log)}`, `，日志 ${where(line.log)}`) : ''}`
  const failed =
    L(lang, ': failed', '：失败') +
    (line.code === null ? '' : L(lang, ` (${line.code})`, `（${line.code}）`))
  const mark = (line.ok ? '' : failed) + app
  if (line.op === 'act')
    return `- #${no} ${code(line.act?.code ?? `act ${JSON.stringify(line.args)}`)}${mark}`
  if (line.op === 'expect') {
    const parts = [
      `- #${no} ${line.expect ? code(line.expect.code) : code(`expect ${JSON.stringify(line.args)}`)}${line.ok ? L(lang, ': passed', '：通过') : mark}`,
    ]
    if (line.expect?.weak) parts.push(L(lang, ...WEAK[line.expect.weak]))
    if (line.expect?.seqs?.length) {
      parts.push(L(lang, 'requests: ', '请求 ') + seqsSaid(line.expect.seqs, lang))
    }
    if (line.expect?.taskDir) {
      parts.push(L(lang, 'AI verdict ', '裁决 ') + where(line.expect.taskDir))
    }
    return parts.join(next)
  }
  if (line.op === 'observe') {
    // The screen it read, by its hash, and when it was one an observe read before, which (iter-2)
    const before =
      line.treeHash === null
        ? -1
        : lines
            .slice(0, no - 1)
            .findLastIndex(({ op, treeHash }) => op === 'observe' && treeHash === line.treeHash)
    const same =
      before >= 0 ? L(lang, ` (the same as #${before + 1})`, `（和 #${before + 1} 相同）`) : ''
    const parts = [
      `- #${no} observe${line.treeHash === null ? '' : `${L(lang, ': screen ', '：屏幕 ')}${code(line.treeHash)}${same}`}`,
      ...(line.outline ? [L(lang, 'outline ', '大纲 ') + where(line.outline)] : []),
      ...(line.screenshot ? [L(lang, 'screenshot ', '截图 ') + where(line.screenshot)] : []),
    ]
    return `${parts.join(next)}${mark}`
  }
  if (line.op === 'screenshot') {
    const shot = line.screenshot ? where(line.screenshot) : L(lang, '(none)', '（没有）')
    return `- #${no} ${L(lang, 'screenshot', '截图')} ${shot}${mark}`
  }
  if (line.op === 'requests' && line.requests) {
    const { seqs, saved, path } = line.requests
    const which = `seq ${seqs.join(L(lang, ', ', '、'))}`
    if (saved !== undefined && path !== undefined) {
      return `- #${no} ${L(lang, `${code(path)} of request ${which}: `, `请求 ${which} 的 ${code(path)}：`)}${where(saved)}${mark}`
    }
    if (saved !== undefined) {
      return `- #${no} ${L(lang, `request ${which}: `, `请求 ${which}：`)}${where(saved)}${mark}`
    }
    const listed = seqs.length === 0 ? L(lang, 'none', '没有') : seqsSaid(seqs, lang)
    return `- #${no} ${L(lang, 'listed requests: ', '列出请求：')}${listed}${mark}`
  }
  if (line.op === 'fault' && line.fault) {
    const { key, kind, code: made } = line.fault
    // clear has net.unfault's line since net-fault-undo, and none before
    return made && kind !== 'clear'
      ? `- #${no} ${L(lang, 'fault', '故障')} ${code(made)}${mark}`
      : `- #${no} ${L(lang, `cleared the fault on ${code(key)}`, `撤掉 ${code(key)} 的故障（${kind}）`)}${mark}`
  }
  if (line.op === 'settings' && line.settings) {
    return `- #${no} ${L(lang, 'settings', '设置')} ${code(line.settings.code)}${mark}`
  }
  if (line.op === 'logs' && line.logs) {
    const { saved, lines, grep, waited } = line.logs
    const what =
      grep === undefined
        ? ''
        : L(
            lang,
            ` (--grep ${code(grep)}${waited ? `, waited up to ${waited} ms` : ''})`,
            `（--grep ${code(grep)}${waited ? `，等了最多 ${waited} ms` : ''}）`,
          )
    return `- #${no} ${L(lang, `App log${what}: ${count(lines, 'line')}`, `App 的日志${what}：${lines} 行`)} ${where(saved)}${mark}`
  }
  if (line.op === 'note' && line.note) {
    const { text, file } = line.note
    const attached = file === undefined ? undefined : where(file)
    return `- #${no} ${L(
      lang,
      `note${attached === undefined ? '' : ` (file ${attached})`}: ${text}`,
      `备注：${text}${attached === undefined ? '' : `（文件 ${attached}）`}`,
    )}${mark}`
  }
  if (line.op === 'scenario' && line.scenario) {
    const { file, rules } = line.scenario
    return `- #${no} ${L(
      lang,
      `switched to the scenario ${code(file)}: ${count(rules.length, 'rule')}, tunnel's state started over`,
      `换场景 ${code(file)}：${rules.length} 条规则，tunnel 的状态从头开始`,
    )}${mark}`
  }
  if (line.op === 'interrupts' && !line.registry) {
    return `- #${no} ${L(lang, "listed the registry's entries", '列出登记表的条目')}${mark}`
  }
  if (line.op === 'interrupts' && line.registry) {
    const { action, name } = line.registry
    return `- #${no} ${
      action === 'off'
        ? L(
            lang,
            `turned off ${code(name)} in the registry: later calls do not handle it`,
            `登记表的 ${code(name)}：关掉，之后的调用不再处理它`,
          )
        : L(
            lang,
            `turned on ${code(name)} in the registry again`,
            `登记表的 ${code(name)}：重新打开`,
          )
    }${mark}`
  }
  if (line.op === 'run') return `- #${no} run${line.runDir ? ` ${where(line.runDir)}` : ''}${mark}`
  return `- #${no} ${line.op}${mark}`
}

/** The span's evidence: its calls, each observe with the screen it read (iter-2) */
function body(span: Span, cwd: string, lines: readonly Line[], lang: Lang): string[] {
  const entries = span.calls.filter(isEntry)
  return [
    ...(span.calls.length === 0
      ? [L(lang, '- No calls', '- 没有调用')]
      : span.calls.map((call) => evidence(call, cwd, lines, lang))),
    ...(entries.length > 0
      ? [
          L(lang, '- Entry: ', '- 入口：') +
            entries
              .map(({ no, line }) => `#${no} ${code(line.act!.code)}`)
              .join(L(lang, '; ', '；')),
        ]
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

const scenarioName = (file: string | null, lang: Lang) =>
  file === null ? L(lang, 'none', '无') : code(file)

/** A scenario from the call that changed to it */
const scenarioFrom = ({ file, at }: OnScenario, lang: Lang) =>
  L(lang, `from #${at} ${scenarioName(file, lang)}`, `#${at} 起 ${scenarioName(file, lang)}`)

/** The device's time as the session opened (iter-2): what a time on its screen is read against */
function deviceTimeSaid(
  { timeZone, hours, behindMs }: NonNullable<Session['deviceTime']>,
  lang: Lang,
): string {
  const off = behindMs === null ? '' : `${(Math.abs(behindMs) / 1000).toFixed(1)} s`
  const clock =
    behindMs === null
      ? L(lang, 'its clock unknown', '钟和本机差多少不知道')
      : Math.abs(behindMs) < 500
        ? L(lang, "its clock in step with this machine's", '钟和本机一致')
        : L(
            lang,
            `its clock ${off} ${behindMs > 0 ? 'behind' : 'ahead of'} this machine's`,
            `钟比本机${behindMs > 0 ? '慢' : '快'} ${off}`,
          )
  return [
    L(lang, timeZone ?? 'time zone unknown', `时区 ${timeZone ?? '不知道'}`),
    hours === null
      ? L(lang, '12- or 24-hour by its language', '12 还是 24 小时制跟语言走')
      : L(lang, `${hours}-hour`, `${hours} 小时制`),
    clock,
  ].join(L(lang, ', ', '，'))
}

/** Where the scenario an intent's session opened on came from (iter-2): the intent, or the command
 *  line, in place of what the intent names, if it names one */
function openedOn(session: Session, lines: readonly Line[], lang: Lang): string {
  const { intent } = session
  if (intent === undefined) return ''
  const given = lines.find(({ op }) => op === 'open')?.args['scenario']
  if (typeof given === 'string' && given !== intent.network) {
    return intent.network === undefined
      ? L(lang, ' (from the command line)', '（命令行给的）')
      : L(
          lang,
          ` (from the command line; the intent names ${code(intent.network)})`,
          `（命令行给的；意图写的是 ${code(intent.network)}）`,
        )
  }
  return intent.network === undefined ? '' : L(lang, " (the intent's)", '（意图的）')
}

/** The scenarios of a span: the one on as it started, then the calls in it that changed it */
function spanScenarios(span: Span, timeline: readonly OnScenario[], lang: Lang): string {
  const from = span.calls[0]?.no ?? span.end?.no ?? Number.POSITIVE_INFINITY
  // The changes among its own calls: a corrected try's span joins two windows, with other
  // behaviors' calls between them (review 7)
  const changed = timeline.filter(({ at }) => at !== null && span.calls.some(({ no }) => no === at))
  const on = timeline.filter(({ at }) => at === null || at < from).at(-1)!
  // A span that starts with a change ran nothing on the scenario before it
  const first = changed[0]?.at === from ? [] : [on]
  return [...first, ...changed]
    .map((scenario, index) => {
      if (index > 0 || first.length === 0) return scenarioFrom(scenario, lang)
      const { file, at } = scenario
      const since = at === null ? '' : L(lang, ` (since #${at})`, `（#${at} 起的那次）`)
      return `${scenarioName(file, lang)}${since}`
    })
    .join(L(lang, ', ', '，'))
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
function overall(given: readonly Try[], lang: Lang): string {
  const verdicts = given.map(({ span }) => span.end!.line.verdict!)
  const checked = verdicts.filter(({ result }) => result !== 'unchecked')
  const failing = checked.filter(({ result }) => result === 'fails').length
  const unchecked = verdicts.length - checked.length
  const word =
    checked.length === 0
      ? L(lang, ...RESULTS.unchecked)
      : failing > 0 && failing < checked.length
        ? L(
            lang,
            `fails (intermittent: ${failing} of ${checked.length} tries)`,
            `${RESULTS.fails[1]}（偶发：${checked.length} 次里 ${failing} 次）`,
          )
        : L(lang, ...RESULTS[failing > 0 ? 'fails' : 'holds']) +
          (checked.length > 1
            ? L(lang, ` (${checked.length} tries)`, `（${checked.length} 次）`)
            : '')
  const part = checked.some(({ uncheckedPart }) => uncheckedPart !== undefined)
  return [
    word,
    ...(unchecked > 0 && checked.length > 0
      ? [L(lang, `${unchecked} more unchecked`, `另有 ${unchecked} 次没查到`)]
      : []),
    ...(part ? [partly(lang)] : []),
  ].join(L(lang, ', ', '，'))
}

/** A verdict with a part that could not be checked */
const partly = (lang: Lang) => L(lang, 'partly unchecked', '部分没查到')

/** At most this many tags or keys a line of the window names, the rest counted */
const WINDOW_SHOWN = 5

/** How many of a window's tags or keys are not shown, if any */
const restSaid = (all: number, lang: Lang): string =>
  all > WINDOW_SHOWN ? L(lang, `, and ${all - WINDOW_SHOWN} more`, ` 等 ${all} 种`) : ''

/** Names, `A ×2, B ×1`, the first WINDOW_SHOWN of them, and how many more */
function named(entries: readonly [string, number][], lang: Lang, quote = false): string {
  const shown = entries
    .slice(0, WINDOW_SHOWN)
    .map(([name, times]) => `${quote ? code(name) : name} ×${times}`)
  return `${shown.join(L(lang, ', ', '、'))}${restSaid(entries.length, lang)}`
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
function windowOf(line: Line, lang: Lang): string[] {
  const { errors, unmatched, errorTotal } = line.window ?? {}
  const fresh = (errors ?? []).filter((error) => error.new)
  const known = (errors ?? []).filter((error) => !error.new)
  const total = errorTotal ?? (errors ?? []).reduce((sum, { count }) => sum + count, 0)
  const next = L(lang, '; ', '；')
  const examples = fresh.slice(0, WINDOW_SHOWN).map(({ tag, count: times, example }) => {
    const such = cell(example ?? '')
    return `${code(tag)} ×${times}${L(lang, ` (e.g. ${such})`, `（例：${such}）`)}`
  })
  return [
    ...(errors?.length
      ? [
          L(lang, `- App errors: ${total}`, `- App 的报错：${total} 次`) +
            (fresh.length > 0
              ? L(lang, '; new in this session: ', '；会话里新出现的：') +
                examples.join(next) +
                restSaid(fresh.length, lang)
              : '') +
            (known.length > 0
              ? L(lang, '; seen before: ', '；之前出现过的：') +
                named(
                  known.map(({ tag, count }) => [tag, count]),
                  lang,
                  true,
                )
              : ''),
        ]
      : []),
    ...(unmatched
      ? [
          L(
            lang,
            '- Requests tunnel answered with 404, having no rule or recording for them: ',
            '- tunnel 没有规则也没有录制、答了 404 的请求：',
          ) + named(Object.entries(unmatched), lang, true),
        ]
      : []),
  ]
}

/** The reminders of a verdict's window: what the App said and tunnel could not answer while the
 *  behavior was checked, the first time the session had it, which a check of it may not have seen */
function windowWarnings(which: string, line: Line, lines: readonly Line[], lang: Lang): string[] {
  const fresh = (line.window?.errors ?? []).filter((error) => error.new)
  const unanswered = newUnmatched(line, lines)
  const errors = named(
    fresh.map(({ tag, count }) => [tag, count]),
    lang,
  )
  const requests = named(unanswered, lang)
  return [
    ...(fresh.length > 0
      ? [
          L(
            lang,
            `${which}: the App logged these errors for the first time in the session (${errors}): see whether they have to do with this behavior`,
            `${which} 的窗口里，App 第一次打出这些报错（${errors}）：看看和这条行为有没有关系`,
          ),
        ]
      : []),
    ...(unanswered.length > 0
      ? [
          L(
            lang,
            `${which}: tunnel could not answer these requests, for the first time in the session (${requests}): the App may have behaved differently because of them`,
            `${which} 的窗口里有 tunnel 第一次答不了的请求（${requests}）：App 的表现可能受它们左右`,
          ),
        ]
      : []),
  ]
}

/** The report's language: the intent's, a session from before turtle kept it being in Chinese;
 *  with no intent, Chinese where a finding has Chinese in it, else English */
function reportLanguage({ intent }: Session, findings: readonly Span[]): Lang {
  if (intent !== undefined) return languageOf(intent)
  const said = findings.map(({ end }) => end!.line.finding!)
  return said.some(({ title, reason }) => /\p{Script=Han}/u.test(`${title}${reason ?? ''}`))
    ? 'zh'
    : 'en'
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
  const lang = reportLanguage(session, findings)
  const out: string[] = []
  const warnings: string[] = []
  const { intent } = session
  const timeline = scenariosOf(session, lines)
  // Each behavior says its scenario once the session changed it (iter-2)
  const changed = timeline.length > 1
  const { bundleId = '' } = session.app
  const version = session.appVersion
  const transcript = code(relative(cwd, `${cwd}/.turtle/sessions/${session.id}/transcript.jsonl`))
  const zone = zoneOf(session.startedAt)
  const none = L(lang, 'None', '无')
  const cites = (cited: readonly Numbered[]) =>
    cited.length === 0
      ? []
      : [
          L(lang, '- Cited:', '- 引用：'),
          ...cited.map((call) => `  ${evidence(call, cwd, lines, lang)}`),
        ]
  out.push(
    L(
      lang,
      `# Acceptance: ${intent?.id ?? `session ${session.id}`}`,
      `# 验收：${intent?.id ?? `会话 ${session.id}`}`,
    ),
    '',
    L(
      lang,
      `- Session: ${session.id}, ${session.project}, device ${deviceSaid(session.device, lang)}`,
      `- 会话：${session.id}，${session.project}，设备 ${deviceSaid(session.device, lang)}`,
    ),
    version
      ? L(
          lang,
          `- App: ${bundleId} ${version.versionName} (${version.versionCode})`,
          `- App：${bundleId} ${version.versionName}（${version.versionCode}）`,
        ) +
          // A real iPhone does not say when
          (version.installedAt &&
            L(lang, `, installed ${version.installedAt}`, `，安装于 ${version.installedAt}`))
      : L(lang, `- App: ${bundleId} (version unknown)`, `- App：${bundleId} 不知道版本`),
    ...(session.deviceTime
      ? [L(lang, '- Device time: ', '- 设备的时间：') + deviceTimeSaid(session.deviceTime, lang)]
      : []),
    L(lang, '- Started: ', '- 开始：') +
      session.startedAt +
      (session.closedAt === null
        ? L(lang, ', still open', '，还开着')
        : L(lang, `, closed ${session.closedAt}`, `，结束：${session.closedAt}`)),
    ...(intent
      ? [
          L(lang, '- Intent: ', '- 意图：') +
            code(relative(cwd, resolve(cwd, intent.file))) +
            (intent.status === 'draft' ? L(lang, ', draft', '，草稿') : ''),
        ]
      : []),
    // What a draft left open as the session opened (iter-2)
    ...(intent?.questions?.length || intent?.moreQuestions
      ? [
          L(lang, '- Open questions as the session opened:', '- 待确认（打开会话时）：'),
          ...(intent.questions ?? []).map(
            ({ from, text }) =>
              `  - ${from === 'coverage' ? L(lang, 'coverage.md: ', 'coverage.md：') : ''}${text}`,
          ),
          // Those no behavior of the intent waits on, as coverage.md says (iter-3)
          ...(intent.moreQuestions
            ? [
                L(
                  lang,
                  `  - coverage.md: ${count(intent.moreQuestions, 'more open question')}, which no behavior of this intent waits on`,
                  `  - coverage.md 里还有 ${intent.moreQuestions} 个待确认问题，这条意图的预期行为都不依赖它们`,
                ),
              ]
            : []),
        ]
      : []),
    L(lang, '- Scenario: ', '- 场景：') +
      timeline
        .map((scenario) =>
          scenario.at === null
            ? `${scenarioName(scenario.file, lang)}${openedOn(session, lines, lang)}`
            : scenarioFrom(scenario, lang),
        )
        .join(L(lang, '; ', '；')),
    ...(existsSync(join(cwd, '.turtle', 'sessions', session.id, 'logs.txt'))
      ? [L(lang, '- App log: ', '- App 的日志：') + code(`.turtle/sessions/${session.id}/logs.txt`)]
      : []),
    L(
      lang,
      `- \`#n\` is line n of ${transcript}; times are this machine's (${zone})`,
      `- 证据的编号是 ${transcript} 的行号，时刻是本机时间（${zone}）`,
    ),
    '',
  )

  if (intent) {
    const verdicts = all.filter(({ end }) => end?.line.verdict !== undefined)
    const triesOf = (n: number) => tries(verdicts.filter(({ end }) => end!.line.verdict!.n === n))
    out.push(
      L(lang, '## Verdicts', '## 结论'),
      '',
      L(lang, '| Expected behavior | Verdict | Reason |', '| 预期行为 | 结论 | 理由 |'),
      '| --- | --- | --- |',
    )
    for (const { n, text } of intent.behaviors) {
      const given = triesOf(n)
      const last = given.at(-1)?.span.end?.line.verdict
      const verdict = last ? overall(given, lang) : L(lang, '**no verdict**', '**没有结论**')
      out.push(`| ${n}. ${cell(text)} | ${verdict} | ${cell(gist(last?.reason ?? ''))} |`)
    }
    out.push('')
    for (const { n, text } of intent.behaviors) {
      const given = triesOf(n)
      if (given.length === 0) {
        warnings.push(L(lang, `Behavior ${n} has no verdict`, `预期行为 ${n} 没有结论`))
        continue
      }
      out.push(`## ${n}. ${text}${L(lang, ': ', '：')}${overall(given, lang)}`, '')
      // A failure that comes and goes is one, and says how often (iter-2)
      const results = given.map(({ span }) => span.end!.line.verdict!.result)
      const failing = given.filter(({ span }) => span.end!.line.verdict!.result === 'fails')
      if (failing.length > 0 && results.includes('holds')) {
        const checked = results.filter((result) => result !== 'unchecked').length
        const nos = numbered(
          failing.map(({ span }) => span.end!),
          lang,
        )
        warnings.push(
          L(
            lang,
            `Behavior ${n} is intermittent: it fails in ${failing.length} of ${checked} tries (${nos})`,
            `预期行为 ${n} 偶发：${checked} 次里 ${failing.length} 次不成立（${nos}）`,
          ),
        )
      }
      for (const [index, attempt] of given.entries()) {
        const { span } = attempt
        const { result, reason, uncheckedPart } = span.end!.line.verdict!
        // A behavior tried once reads as it did before there were tries
        const which =
          given.length === 1
            ? L(lang, `Behavior ${n}`, `预期行为 ${n}`)
            : L(lang, `Behavior ${n}, try ${index + 1}`, `预期行为 ${n} 第 ${index + 1} 次`)
        if (given.length > 1) {
          out.push(
            L(lang, `### Try ${index + 1}: `, `### 第 ${index + 1} 次：`) +
              L(lang, ...RESULTS[result]) +
              (uncheckedPart === undefined ? '' : `${L(lang, ', ', '，')}${partly(lang)}`),
            '',
          )
        }
        out.push(L(lang, 'Reason: ', '理由：') + reason, '')
        if (uncheckedPart !== undefined) {
          out.push(L(lang, 'Not checked: ', '没查到的部分：') + uncheckedPart, '')
          warnings.push(
            L(
              lang,
              `${which} has a part that was not checked (#${span.end!.no}): ${uncheckedPart}`,
              `${which} 有没查到的部分（#${span.end!.no}）：${uncheckedPart}`,
            ),
          )
        }
        if (changed) {
          out.push(L(lang, 'Scenario: ', '场景：') + spanScenarios(span, timeline, lang), '')
        }
        const was = ({ no, line }: Numbered) => {
          const word = L(lang, ...RESULTS[line.verdict!.result])
          return L(lang, `${word} (#${no})`, `${word}（#${no}）`)
        }
        if (attempt.earlier.length > 0) {
          out.push(
            L(lang, 'Earlier verdicts: ', '之前的结论：') +
              attempt.earlier.map(was).join(L(lang, ', ', '，')),
            '',
          )
        }
        if (attempt.amended.length > 0) {
          // The latest first; their reasons are in the transcript (review 8)
          out.push(
            L(lang, 'Corrected from ', '改过：原来是 ') +
              [...attempt.amended]
                .reverse()
                .map(was)
                .join(L(lang, ', and before that from ', '，再之前是 ')),
            '',
          )
        }
        out.push(...body(span, cwd, lines, lang))
        // Earlier calls the verdicts cite as their evidence too (iter-1), a corrected one's as well
        const verdicts = [...attempt.amended, span.end!]
        const cited = verdicts
          .flatMap((end) => citedOf({ calls: [], end }, lines))
          // A call two of them cite is one piece of evidence (review 12)
          .filter((call, index, all) => all.findIndex(({ no }) => no === call.no) === index)
        out.push(...cites(cited))
        // The window of each verdict of the try, a corrected one's too (review 2)
        out.push(...verdicts.flatMap(({ line }) => windowOf(line, lang)), '')
        warnings.push(...verdicts.flatMap(({ line }) => windowWarnings(which, line, lines, lang)))
        const evidenceOf = [...span.calls, ...cited]
        const passed = evidenceOf.filter(passedCheck)
        if (result === 'holds' && passed.length === 0) {
          warnings.push(
            L(
              lang,
              `${which} holds, but no check in its evidence passed`,
              `${which} 判了成立，但证据里没有一条通过的检查`,
            ),
          )
        }
        // A holds that rests on weak checks alone (iter-2)
        if (
          result === 'holds' &&
          passed.length > 0 &&
          passed.every(({ line }) => line.expect?.weak)
        ) {
          const nos = numbered(passed, lang)
          warnings.push(
            L(
              lang,
              `${which} holds, but every check that passed is weak (${nos}): weak checks do not prove the behavior, so the reason has to say what the verdict rests on`,
              `${which} 判了成立，但通过的检查都是弱的（${nos}）：它们证明不了这条行为，理由里要说明靠什么判的`,
            ),
          )
        }
        const failedChecks = evidenceOf.filter(
          (call) => call.line.op === 'expect' && failedOnApp(call),
        )
        if (result === 'holds' && failedChecks.length > 0) {
          const nos = numbered(failedChecks, lang)
          warnings.push(
            L(
              lang,
              `${which} holds, but a check in its evidence failed (${nos}): the reason has to say why it does not count`,
              `${which} 判了成立，但证据里有失败的检查（${nos}）：理由里要说明它为什么不算`,
            ),
          )
        }
        // The verdict's evidence, its own calls and those it cites (review 5)
        const troubled = evidenceOf.filter(({ line }) => line.app !== undefined)
        if (troubled.length > 0) {
          const nos = numbered(troubled, lang)
          warnings.push(
            L(
              lang,
              `${which}: in its evidence the App was not responding or had crashed (${nos}), so the verdict may be about the environment rather than the App's behavior`,
              `${which} 的证据里，App 没有响应或崩溃了（${nos}）：这条结论可能是环境造成的，不是 App 的行为`,
            ),
          )
        }
        if (result === 'holds' && detour(span.calls)) {
          warnings.push(
            L(
              lang,
              `${which} holds, but a deeplink or a launch came after a check or an action that failed: this may be a detour`,
              `${which} 判了成立，但证据里先有检查或操作失败，后面又用了 deeplink 或 launch：可能绕路`,
            ),
          )
        }
      }
      out.push(...remarksOn(lines, { behavior: n }, cwd, lang))
    }
  }

  if (findings.length > 0) {
    out.push(L(lang, '## Findings', '## 发现'), '')
    for (const [index, span] of findings.entries()) {
      const { title, reason } = span.end!.line.finding!
      // Its evidence, its own calls and those it cites, a one-off action's say (iter-2)
      const cited = citedOf(span, lines)
      out.push(
        `### F${index + 1}. ${title}`,
        '',
        ...(reason === undefined ? [] : [reason, '']),
        ...body(span, cwd, lines, lang),
        ...cites(cited),
        ...windowOf(span.end!.line, lang),
        '',
        ...remarksOn(lines, { finding: index + 1 }, cwd, lang),
      )
      if (span.calls.length === 0 && cited.length === 0) {
        warnings.push(
          L(
            lang,
            `Finding F${index + 1} has no evidence: reproduce it with an observe or a check before you record it, or cite the earlier calls with --cite`,
            `发现 F${index + 1} 没有证据：记发现之前，先用 observe 或检查把它再现一次，或者用 --cite 引用之前的调用`,
          ),
        )
      }
    }
  }

  // A key that matched several requests read the newest, which may not be the one meant (iter-1)
  for (const [index, { expect }] of lines.entries()) {
    if (!expect?.matched) continue
    const matched = expect.matched.join(L(lang, ', ', '、'))
    const read = expect.seqs?.join(L(lang, ', ', '、')) ?? ''
    warnings.push(
      L(
        lang,
        `The key of #${index + 1} matched ${count(expect.matched.length, 'request')} (seq ${matched}), and the newest, seq ${read}, was read: if you meant another, check that one by its seq`,
        `#${index + 1} 的 key 匹配了 ${expect.matched.length} 条请求（seq ${matched}），` +
          `读的是最新的 seq ${read}：要验的是另一条，就用它的 seq 再查一次`,
      ),
    )
  }

  // The dialogs the registry closed on the way, which no screenshot shows (iter-2)
  const closedBy = new Map<string, { no: number }[]>()
  for (const [index, line] of lines.entries()) {
    for (const name of line.interrupts ?? []) {
      closedBy.set(name, [...(closedBy.get(name) ?? []), { no: index + 1 }])
    }
  }
  if (closedBy.size > 0) {
    const dialogs = [...closedBy]
      .map(([name, calls]) => {
        const nos = numbered(calls, lang)
        return L(lang, `${code(name)} (${nos})`, `${code(name)}（${nos}）`)
      })
      .join(L(lang, ', ', '、'))
    warnings.push(
      L(
        lang,
        `The registry closed dialogs during the session: ${dialogs}. They appeared on the user's path, and no screenshot shows the screens they were closed on`,
        `登记表在会话里关掉了弹窗：${dialogs}：它们出现在用户的路径上，被关掉的那一屏没有截图`,
      ),
    )
  }

  // A crash the App's log has, which close found (iter-1)
  for (const [index, line] of lines.entries()) {
    if (line.op === 'close' && line.app === 'crash') {
      warnings.push(
        L(
          lang,
          `The App crashed during the session: when #${index + 1} closed it, the App's log had a crash (logs.txt)`,
          `会话里 App 崩溃过：#${index + 1} 关闭会话时，App 的日志里有崩溃（logs.txt）`,
        ),
      )
    }
  }

  const rest = all.find(({ end }) => end === null)
  if (rest !== undefined) {
    const { length } = rest.calls
    warnings.push(
      L(
        lang,
        `The last verdict or finding is followed by ${count(length, 'call')} that ${length === 1 ? 'belongs' : 'belong'} to no verdict or finding`,
        `最后一条结论或发现之后还有 ${length} 个调用，没有归到任何一条`,
      ),
    )
  }
  out.push(
    L(lang, '## Reminders', '## 提醒'),
    '',
    ...(warnings.length === 0 ? [none] : warnings.map((each) => `- ${each}`)),
    '',
  )
  return out.join('\n')
}
