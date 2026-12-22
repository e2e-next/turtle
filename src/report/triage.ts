// Triage (A§5.7): what a failure is, by rules on the evidence its step left, so that whoever reads
// trace.md knows where to look first. The environment, the App, the test, or undecided: the first
// rule that holds, with one sentence that says why and from which file, and a patch to copy where
// the test is at fault. It reads the evidence and nothing else, so a run triages again offline;
// it changes no test and opens no PR. One rule reads less than A§5.7 has it: an unmatched request
// is the environment's only when the failure is about that request, since an App polls endpoints
// nobody recorded, in every step. A crash comes first: whatever failed with it, the App died, which
// is APP_CRASHED, a failure CI does not retry (A§7.7). So is the system's dialog for an App that
// keeps stopping; the one for an App not responding is APP_NOT_RESPONDING, which CI retries, since
// a device too slow for the App shows it too. Neither is ever for the registry. Another App in front is
// the App's on a screen with no dialog: a dialog is often another package's, a permission prompt.
// A dialog that came up decides a failure that found nothing, and not one about the dialog itself,
// which the step opened and looked into. In a step that launched the App first, one on the first
// screen it read came up as well: the launch replaced the screen the step started on. The sentence
// is in the language of the case's md (report-english).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import type { FullResult } from '@playwright/test/reporter'
import type { Exchange } from '../contracts.ts'
import { AGENT_TIMED_OUT, escapeInvisible, NOT_IN_FOREGROUND } from '../engine/mobilewright.ts'
import { bareTypeName, hasRole, isTextField, roleName, suggest } from '../engine/tree.ts'
import type { Role, ViewNode } from '../engine/types.ts'
import { type ErrorCode, EXIT_CODES, TurtleError } from '../errors.ts'
import type { CaseFailure } from '../evidence.ts'
import { L, type Lang, languageOf } from '../lang.ts'
import { loadConfig } from '../load-config.ts'
import { cutIn, quietIn, unanswered } from '../phone-log.ts'
import type { CaseEntry, RunError, RunRecord } from './reporter.ts'
import { writeOutputs } from './outputs.ts'
import { count, shown, traceMd } from './trace.ts'

export type Category = 'app' | 'test' | 'environment' | 'undecided'

export interface Triage {
  category: Category
  /** One sentence: what decided it, and from which evidence */
  reason: string
  /** Code to copy, where the test is at fault: the locator for a node like the one not found, or
   *  an entry for the interrupt registry. null for none */
  patch: string | null
  /** The code the evidence gives the failure: the environment's or APP_NOT_RESPONDING, which CI
   *  retries, exit code 4; APP_CRASHED, exit code 1 */
  code?: ErrorCode
}

/** What triage reads of a failure: case.json's as run.json has it, with what the md expects of
 *  its step, or of its request (networkExpect). Its reasons name run.json, which has a failure
 *  Playwright alone saw as well */
export type Failure = CaseFailure & { expect: string | null }

/** What the md expects of the request a failed `net.` locator reads: the one item of its network
 *  expectations that names the key's method and path, `POST /auth/code` for
 *  net.request('POST:api.pond.test/auth/code'), a `*` of the key standing for any one part of the
 *  path. null where no item does or several do, and for a request named by its seq: the step's
 *  expect is about the screen, and quoting it would have the author think the matcher compared it
 *  (triage-net-expect-text) */
export function networkExpect(expectations: string | null, locator: string): string | null {
  const key = /(?:key: |net\.requests?\()'([^']*)'/.exec(locator)?.[1]
  const colon = key?.indexOf(':') ?? -1
  if (expectations === null || key === undefined || colon < 0) return null
  const method = key.slice(0, colon)
  const target = key.slice(colon + 1)
  const path = target.slice(Math.max(target.indexOf('/'), 0))
  if (!path.startsWith('/')) return null
  const pathWritten = new RegExp(
    `(?<![\\w/.-])(?:[\\w.-]+)?${path
      .split('*')
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('[^/\\s]+')}(?![\\w/.-])`,
  )
  const methodWritten = method === '*' ? /(?:)/ : new RegExp(`\\b${method}\\b`, 'i')
  const items: string[] = []
  for (const line of expectations.split('\n')) {
    const item = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line)
    if (item) items.push(item[1]!.trim())
    else if (line.trim() !== '') {
      if (items.length === 0) items.push(line.trim())
      else items[items.length - 1] += ` ${line.trim()}`
    }
  }
  const named = items.filter((item) => pathWritten.test(item) && methodWritten.test(item))
  return named.length === 1 ? named[0]! : null
}

/** The codes that say the device or the tunnel is out of reach, whatever the case does */
const ENVIRONMENT: ReadonlySet<ErrorCode> = new Set([
  'DEVICE_NOT_READY',
  'TUNNEL_UNREACHABLE',
  'UNMATCHED_REQUEST',
])

/** A screen read back from its text tree, with each node's line, its place and box aside */
interface Screen {
  roots: ViewNode[]
  said: Map<ViewNode, string>
}

/** What a failed step left */
interface Evidence {
  before?: Screen
  after?: Screen
  exchanges: Exchange[]
  logs?: string
  /** Its first call was app.launch(), which reads no screen: the first screen it read, before's,
   *  is the one the launch left, not the one the step started on */
  launched: boolean
}

const LINE = /^( *)#n\d+ (.*) \((-?[\d.]+),(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)\)$/
/** A line of action.log for app.launch(), as evidence.ts writes it: when it started in the step,
 *  how long it took and how it went, then the call */
const LAUNCH = /^ *\+\S+ +\S+ +(?:ok|failed) +app\.launch\(/
/** A text in JSON's quotes, a field with one, or a word */
const TOKEN = /"(?:[^"\\]|\\.)*"|(?:label|value|placeholder)="(?:[^"\\]|\\.)*"|\S+/g

/** Text in JSON's quotes, as toText() writes it: escapeInvisible() writes a character past U+FFFF
 *  as \u{…}, which JSON does not read */
const unquote = (quoted: string): string =>
  JSON.parse(
    quoted.replace(/\\(u\{([0-9A-F]+)\}|.)/g, (all, _escape, hex: string | undefined) =>
      hex === undefined ? all : String.fromCodePoint(parseInt(hex, 16)),
    ),
  ) as string

/** A string literal() wrote in single quotes, from inside them: JSON's escapes, save that " is
 *  bare and ' is escaped */
const unliteral = (body: string): string =>
  unquote(
    `"${body.replace(/\\(.)|"/g, (all, escaped: string | undefined) =>
      escaped === "'" ? "'" : escaped !== undefined ? all : '\\"',
    )}"`,
  )

/** The tree toText() wrote, as nodes again: those it left out are not there, their children in
 *  their place */
function parseTree(text: string): Screen {
  const roots: ViewNode[] = []
  const said = new Map<ViewNode, string>()
  const open: { node: ViewNode; depth: number }[] = []
  for (const line of text.split('\n')) {
    const match = LINE.exec(line)
    if (match === null) continue
    const [, indent = '', description = '', x, y, width, height] = match
    const [type = '', ...tokens] = description.match(TOKEN) ?? []
    const node: ViewNode = {
      type,
      isVisible: true,
      isEnabled: true,
      bounds: { x: Number(x), y: Number(y), width: Number(width), height: Number(height) },
      children: [],
      raw: {},
    }
    for (const token of tokens) {
      if (token.startsWith('"')) node.text = unquote(token)
      else if (token.startsWith('label=')) node.label = unquote(token.slice(6))
      else if (token.startsWith('value=')) node.value = unquote(token.slice(6))
      else if (token.startsWith('placeholder=')) node.placeholder = unquote(token.slice(12))
      else if (token.startsWith('id=')) node.identifier = token.slice(3)
      else if (token === 'hidden') node.isVisible = false
      else if (token === 'disabled') node.isEnabled = false
      else if (token === 'clickable') node.raw = { clickable: true }
      else if (token === 'checked') node.isChecked = true
      else if (token === 'selected') node.isSelected = true
      else if (token === 'focused') node.isFocused = true
    }
    const depth = indent.length / 2
    while ((open.at(-1)?.depth ?? -1) >= depth) open.pop()
    ;(open.at(-1)?.node.children ?? roots).push(node)
    open.push({ node, depth })
    said.set(node, description)
  }
  return { roots, said }
}

function readEvidence(stepDir: string | undefined): Evidence {
  const read = (name: string) =>
    stepDir !== undefined && existsSync(join(stepDir, name))
      ? readFileSync(join(stepDir, name), 'utf8')
      : undefined
  const [before, after, net] = [read('tree.before.txt'), read('tree.after.txt'), read('net.jsonl')]
  return {
    ...(before !== undefined && { before: parseTree(before) }),
    ...(after !== undefined && { after: parseTree(after) }),
    exchanges: (net ?? '')
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as Exchange),
    logs: read('logs.txt'),
    // Its first line is the step's md sentence
    launched: LAUNCH.test(read('action.log')?.split('\n')[1] ?? ''),
  }
}

const preorder = (nodes: ViewNode[]): ViewNode[] =>
  nodes.flatMap((node) => [node, ...preorder(node.children)])

const clickable = (node: ViewNode) => node.raw?.clickable === true

const firstLine = (text: string) => text.split('\n')[0]!.trim()

const where = ({ request }: Exchange) => `${request.method} ${request.host}${request.path}`

/** The detail of an answer tunnel made itself, an error's: {"detail": "…"} */
const detailOf = ({ response }: Exchange): string => {
  const detail = (response?.body as { detail?: unknown } | null | undefined)?.detail
  return typeof detail === 'string' ? detail : ''
}

/** tunnel's answer when the server is out of its reach: refused, unresolved, timed out (core.ts) */
const unreachable = (exchange: Exchange) =>
  exchange.response?.status === 502 && detailOf(exchange).startsWith('Could not reach ')

const pattern = (glob: string) =>
  new RegExp(
    `^${glob
      .split('*')
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')}$`,
  )

/** Whether a rule key, METHOD:[host]/path with * anywhere, matches the request as tunnel matches
 *  it: a key without a host is for every host */
function keyMatches(key: string, { request }: Exchange): boolean {
  const match = /^([A-Za-z]+):([^/]*)(\/.*)$/.exec(key)
  if (match === null) return false
  const [, method = '', authority = '', path = ''] = match
  const host = authority.replace(/:\d+$/, '').toLowerCase()
  return (
    request.method.toUpperCase() === method.toUpperCase() &&
    (host === '' || pattern(host).test(request.host.toLowerCase())) &&
    pattern(path).test(request.path)
  )
}

/** The request a network matcher read: its seq, or the newest its key matches in the step */
function requestRead(locator: string, exchanges: Exchange[]): Exchange | undefined {
  const match = /^net\.request\((?:'((?:[^'\\]|\\.)*)'|(\d+))\)$/.exec(locator)
  if (match === null) return undefined
  const [, key, seq] = match
  if (seq !== undefined) return exchanges.find((exchange) => exchange.seq === Number(seq))
  return exchanges.filter((exchange) => keyMatches(unliteral(key!), exchange)).at(-1)
}

/** A signal that ends an iOS App's process and is no crash: a stop's, turtle's or the system's */
const STOPPED = new Set(['SIGKILL', 'SIGTERM'])

/** A crash report of a real iPhone's App, in the line phoneAppLog() adds for it */
const CRASH_REPORT = / F turtle: \S+ crashed: crash report (.+)$/

/** A crash in an iOS App's log, as appLog() of an iOS simulator writes it: launchd's line of the
 *  App's process ending on a signal; or as phoneAppLog() of a real iPhone does, the crash report iOS
 *  wrote (ios-real-device). With what Swift's runtime or an uncaught exception said last before it
 *  (ios-logs-locale-settings) */
function iosCrashIn(lines: readonly string[], lang: Lang): string | undefined {
  const at = lines.findIndex((line) => {
    const signal = / F launchd: \S+ exited due to (SIG[A-Z]+)/.exec(line)?.[1]
    return (signal !== undefined && !STOPPED.has(signal)) || CRASH_REPORT.test(line)
  })
  if (at === -1) return undefined
  const report = CRASH_REPORT.exec(lines[at]!)?.[1]
  const signal =
    report === undefined
      ? / exited due to (SIG[A-Z]+)/.exec(lines[at]!)![1]!
      : `${lang === 'en' ? 'crash report' : '崩溃报告'} ${report}`
  const said = lines
    .slice(0, at)
    .reverse()
    .map(
      (line) =>
        / F [^:]+: (.*(?:Fatal error: |Terminating app due to uncaught exception).*)$/.exec(
          line,
        )?.[1],
    )
    .find((reason) => reason !== undefined)
  return lang === 'en'
    ? `${signal} (${said ?? 'no reason said'})`
    : `${signal}（${said ?? '没有说原因'}）`
}

/** What phoneAppLog() of a real iPhone says of an App whose process is gone with no crash report:
 *  one killed, by the system or a person, or one whose report turtle had no time to wait for */
export const goneIn = (logs: string | undefined): string | undefined =>
  / F turtle: \S+ (is not running\b.*)/.exec(logs ?? '')?.[1]

/** A crash in the App's log, which has the App's lines alone, by its uid: Java's, the exception on
 *  the line after FATAL EXCEPTION and its process, or a native one, the signal it died of. Said in
 *  the language of triage's reason, or in English, as a session's output is */
export function crashIn(logs: string | undefined, lang: Lang): string | undefined {
  const lines = logs?.split('\n') ?? []
  const ios = iosCrashIn(lines, lang)
  if (ios !== undefined) return ios
  const at = lines.findIndex((line) => /FATAL EXCEPTION|Fatal signal /.test(line))
  if (at === -1) return undefined
  const signal = /Fatal signal .*/.exec(lines[at]!)?.[0]
  if (signal !== undefined) {
    return lang === 'en' ? `a native ${signal.trim()}` : `native 的 ${signal.trim()}`
  }
  const named = lines.slice(at + 1).find((line) => !line.includes('Process: ') && line.trim())
  const exception = named?.replace(/^.*?AndroidRuntime:\s*/, '')
  return lang === 'en'
    ? `FATAL EXCEPTION (${exception ?? 'no exception named'})`
    : `FATAL EXCEPTION（${exception ?? '没有异常名'}）`
}

// Dialogs. The device reads the window in front and the system's bars: with a dialog up, the
// dialog's window is read and the App's behind it is not. So a dialog is a window that floats, a
// margin either side of it, or a sheet under a scrim, a clickable thing with no text at the top
// of its window that what follows covers; and Braze's in-app message, which Braze draws over the
// page in the App's own window

/** A dialog on a screen */
interface Dialog {
  /** Its window's root, or Braze's view */
  node: ViewNode
  /** Its node is the root of a window, whose id is the platform's content frame */
  window: boolean
  /** What it says, in order, and the buttons it has */
  texts: ViewNode[]
  buttons: { node: ViewNode; text: string }[]
}

const BRAZE = 'com_braze_inappmessage_'

/** The platform a failure was on: its dialogs are found each its own way */
export type Platform = 'android' | 'ios'

/** What a node says: its text, or a StaticText's label, where iOS puts what a text says */
const words = (node: ViewNode): string | undefined =>
  node.text || (bareTypeName(node.type) === 'statictext' ? node.label : undefined) || undefined

/** The text of a button: its own, or its label, or the texts inside it */
const buttonText = (node: ViewNode): string =>
  node.text ||
  node.label ||
  preorder(node.children)
    .flatMap((child) => words(child) ?? [])
    .join(' ')

function dialogOf(node: ViewNode, window: boolean, scrim?: ViewNode): Dialog {
  const texts: ViewNode[] = []
  const buttons: Dialog['buttons'] = []
  const visit = (current: ViewNode): void => {
    if (current === scrim) return
    const text = current !== node && clickable(current) ? buttonText(current) : ''
    if (text !== '') {
      buttons.push({ node: current, text })
      return
    }
    if (words(current)) texts.push(current)
    current.children.forEach(visit)
  }
  visit(node)
  return { node, window, texts, buttons }
}

/** A button: clickable, with something to read on it */
const button = (node: ViewNode) => clickable(node) && buttonText(node) !== ''

/** A sheet's scrim in a window: what spans the top of it, clickable, with no text and no picture
 *  in it, and has the sheet after it, something with a button or a field in it. Not a page's
 *  picture across its top, nor a map or a player with text alone under it */
function scrimIn(root: ViewNode): ViewNode | undefined {
  const { x, y, width } = root.bounds
  for (const parent of preorder([root])) {
    const scrim = parent.children.find(
      (child, i) =>
        i < parent.children.length - 1 &&
        clickable(child) &&
        child.bounds.x === x &&
        child.bounds.y === y &&
        child.bounds.width === width &&
        preorder([child]).every((node) => !node.text && !hasRole(node, 'image')) &&
        preorder(parent.children.slice(i + 1)).some((node) => button(node) || isTextField(node)),
    )
    if (scrim !== undefined) return scrim
  }
  return undefined
}

/** Whether a tree has the system's bars alone, no window besides: each of its windows as wide as
 *  a bar is and as flat, the status bar, the navigation bar. No App's window is, which tells, where
 *  the tree text has no package to tell by (stage 2) */
const barsAlone = ({ roots }: Screen): boolean =>
  roots.length > 0 && roots.every(({ bounds }) => bounds.height * 6 <= bounds.width)

/** What triage says of a tree with the system's bars alone: the step ended with no App on the
 *  screen it read, where a page that is loading has none either, and the screenshot tells */
const barsAloneSaid = (lang: Lang) =>
  L(
    lang,
    'tree.after.txt has no node of the App, only the system bars: the App may still be loading, ' +
      'or something else is on the screen. See screenshot.png',
    '树里没有 App 的节点（tree.after.txt 只有系统栏）：App 可能还在加载，也可能屏幕上不是 App，看 screenshot.png',
  )

function dialogsIn({ roots }: Screen, platform: Platform = 'android'): Dialog[] {
  // iOS's tree has no windows, the page's elements its roots: a dialog is an Alert, the system's
  // or one an App marks as one, alone in the tree but for the status bar (ios-ai-triage)
  if (platform === 'ios') {
    return preorder(roots)
      .filter((node) => bareTypeName(node.type) === 'alert')
      .map((node) => dialogOf(node, false))
  }
  const width = Math.max(...roots.map(({ bounds }) => bounds.x + bounds.width))
  const dialogs: Dialog[] = []
  for (const root of roots) {
    const floats = root.bounds.x > 0 && root.bounds.x + root.bounds.width < width
    const scrim = floats ? undefined : scrimIn(root)
    if ((floats && preorder([root]).some((node) => node.text)) || scrim !== undefined) {
      dialogs.push(dialogOf(root, true, scrim))
    }
  }
  const braze = (nodes: ViewNode[]): void => {
    for (const node of nodes) {
      if (node.identifier?.startsWith(BRAZE)) dialogs.push(dialogOf(node, false))
      else braze(node.children)
    }
  }
  braze(roots)
  return dialogs
}

/** What tells a dialog from another: not its digits, which a live counter changes from one read
 *  to the next, so that a floating window the step started with is the same as it ends */
const signature = ({ node, texts, buttons }: Dialog) => {
  const digitless = (text: string | undefined) => text?.replace(/\d+/g, '#')
  return JSON.stringify([
    node.identifier,
    texts.map((text) => digitless(words(text))),
    buttons.map(({ text }) => digitless(text)),
  ])
}

/** The system's dialog for an App that is not responding or keeps stopping, AOSP's
 *  AppNotRespondingDialog and AppErrorDialog: by the aerr_ ids of their buttons, which no language
 *  changes, else by the English title. Only the ANR dialog has aerr_wait, as T23's on Android 15
 *  showed. Undefined for any other dialog */
function systemError({ node, texts }: Dialog): 'anr' | 'crash' | undefined {
  const ids = preorder([node]).flatMap(({ identifier }) =>
    identifier?.startsWith('aerr_') ? [identifier] : [],
  )
  const title = texts[0]?.text ?? ''
  if (ids.includes('aerr_wait') || (ids.length === 0 && / isn't responding$/.test(title))) {
    return 'anr'
  }
  if (ids.length > 0 || / keeps stopping$/.test(title)) return 'crash'
  return undefined
}

/** The system's dialog for an App not responding or crashed, on a screen as the device gives it,
 *  its ids in full: what a session checks each call's screen for (iter-1). Undefined for none */
export function systemErrorOn(roots: readonly ViewNode[]): 'anr' | 'crash' | undefined {
  const short = (node: ViewNode): ViewNode => ({
    ...node,
    ...(node.identifier !== undefined && {
      identifier: node.identifier.replace(/^[^:]*:id\//, ''),
    }),
    children: node.children.map(short),
  })
  for (const dialog of dialogsIn({ roots: roots.map(short), said: new Map() })) {
    const kind = systemError(dialog)
    if (kind !== undefined) return kind
  }
  return undefined
}

/** The words of a button that turns a dialog down: a permission's refused too, Android's Don't
 *  allow and iOS's Don’t Allow, with U+2019 */
const DECLINE =
  /^(not now|maybe later|later|cancel|close|dismiss|skip|no,? thanks|not interested|don['’]t allow|×|✕)$/i

/** An entry for the registry that gets rid of the dialog: found by the outermost id in it that is
 *  the screen's alone, not its window's, else by its first text; turned down by its button that
 *  says so, else by BACK. iOS has no BACK: there a dialog of one button goes by it, and one of
 *  more, none of which says no, gets no entry, as which of them it takes is not triage's to say */
function entryFor(
  dialog: Dialog,
  { roots }: Screen,
  platform: Platform = 'android',
): string | null {
  const nodes = preorder(roots)
  const once = (id: string) => nodes.filter((node) => node.identifier === id).length === 1
  const inside = preorder([dialog.node]).filter((node) => !(dialog.window && node === dialog.node))
  const sign = inside.find((node) => node.identifier && once(node.identifier)) ?? dialog.texts[0]
  const when = sign && suggest(roots, sign)
  if (sign === undefined || when === undefined) return null
  const decline =
    dialog.buttons.find(({ text }) => DECLINE.test(text.trim())) ??
    (platform === 'ios' && dialog.buttons.length === 1 ? dialog.buttons[0] : undefined)
  if (decline === undefined && platform === 'ios') return null
  const button =
    decline &&
    (suggest(roots, decline.node) ??
      preorder(decline.node.children)
        .filter((node) => words(node))
        .map((node) => suggest(roots, node))
        .find((suggestion) => suggestion !== undefined))
  const name =
    sign.identifier?.replaceAll('_', '-').toLowerCase() ??
    (words(sign) ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40)
  // iOS has no BACK to fall back on, where no locator finds the button
  if (platform === 'ios' && !button) return null
  return [
    '{',
    `  name: '${name || 'dialog'}',`,
    `  when: (s) => s.${when.code},`,
    `  handle: (_, s) => ${button ? `s.${button.code}.tap()` : "s.pressButton('BACK')"},`,
    '},',
  ].join('\n')
}

/** What a dialog says, for the reason: its title, its body and its buttons */
function dialogText({ texts, buttons }: Dialog, lang: Lang): string {
  const quote = (text: string) =>
    escapeInvisible(JSON.stringify(text.length > 120 ? `${text.slice(0, 120)}…` : text))
  const [title, ...body] = texts.map((node) => words(node)!)
  const parts = [
    ...(title === undefined ? [] : [L(lang, 'title ', '标题 ') + quote(title)]),
    ...(body.length === 0 ? [] : [L(lang, 'body ', '正文 ') + quote(body.join(' '))]),
    ...(buttons.length === 0
      ? []
      : [
          L(lang, buttons.length === 1 ? 'button ' : 'buttons ', '按钮 ') +
            buttons.map(({ text }) => quote(text)).join(L(lang, ', ', '、')),
        ]),
  ]
  return parts.length === 0
    ? L(lang, 'it has no text to read', '里面没有能读的文字')
    : parts.join(L(lang, ', ', '，'))
}

// Similar nodes: what a locator that found nothing was after, and the nodes on the screen like it

interface Target {
  /** An id is compared with ids, anything else with what a node says */
  by: 'id' | 'text'
  value: string
  role?: Role
}

/** What the last call of a locator's code looks for, where it is a string: not a RegExp */
function targetOf(locator: string): Target | undefined {
  const last = [...locator.matchAll(/getBy(TestId|Text|Role|Label|Placeholder)\(/g)].at(-1)
  if (last === undefined) return undefined
  const args = locator.slice(last.index + last[0].length)
  const first = /^'((?:[^'\\]|\\.)*)'/.exec(args)
  if (first === null) return undefined
  const value = unliteral(first[1]!)
  if (last[1] === 'TestId') return { by: 'id', value }
  if (last[1] !== 'Role') return { by: 'text', value }
  const name = /^, \{ name: '((?:[^'\\]|\\.)*)' \}/.exec(args.slice(first[0].length))
  return name === null ? undefined : { by: 'text', value: unliteral(name[1]!), role: value as Role }
}

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i]
    for (let j = 1; j <= b.length; j += 1) {
      next[j] = Math.min(
        row[j]! + 1,
        next[j - 1]! + 1,
        row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
    }
    row = next
  }
  return row[b.length]!
}

/** How a node is like the target, and how far off: undefined for not alike. Text a letter in five
 *  off; an id, which is a name someone gave, a letter in three. A node of the role the target
 *  names is compared by its name as well, as getByRole compares it, which is other than what the
 *  node says only where it is the text inside it, a Compose button's caption */
function likeness(
  target: Target,
  node: ViewNode,
  lang: Lang,
): { distance: number; how: string } | undefined {
  const loose = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim()
  if (target.by === 'id') {
    const id = node.identifier
    if (id === undefined) return undefined
    if (id === target.value) return { distance: 0, how: L(lang, 'same id', 'id 相同') }
    const bare = (text: string) => text.toLowerCase().replace(/[_-]/g, '')
    if (bare(id) === bare(target.value)) {
      const how = L(lang, 'same id except for case or underscores', 'id 只差大小写或下划线')
      return { distance: 0, how }
    }
    const d = distance(id.toLowerCase(), target.value.toLowerCase())
    const most = Math.floor(Math.max(id.length, target.value.length) / 3)
    return d <= most
      ? { distance: d, how: L(lang, `id edit distance ${d}`, `id 的编辑距离是 ${d}`) }
      : undefined
  }
  const own = [node.text, node.label, node.value, node.placeholder].flatMap((text) => text || [])
  const { role } = target
  const name = role !== undefined && hasRole(node, role) ? roleName(node, role) : ''
  const said = [
    ...own.map((text) => ({ what: L(lang, 'text', '文字'), text })),
    ...(name !== '' && !own.includes(name)
      ? [{ what: L(lang, 'inner text', '里面的文字'), text: name }]
      : []),
  ]
  let best: { distance: number; how: string } | undefined
  for (const { what, text } of said) {
    if (text === target.value) {
      return { distance: 0, how: L(lang, `same ${what}`, `${what}相同`) }
    }
    if (loose(text) === loose(target.value)) {
      const how = L(lang, `same ${what} except for case or spaces`, `${what}只差大小写或空白`)
      best = { distance: 0, how }
      continue
    }
    const d = distance(loose(text), loose(target.value))
    const most = Math.floor(Math.max(text.length, target.value.length) / 5)
    if (d <= most && (best === undefined || d < best.distance)) {
      best = { distance: d, how: L(lang, `${what} edit distance ${d}`, `${what}的编辑距离是 ${d}`) }
    }
  }
  return best
}

/** The visible node most like the target: of its role first, if it names one */
function mostLike(target: Target, roots: ViewNode[], lang: Lang) {
  const ranked = preorder(roots)
    .filter((node) => node.isVisible)
    .flatMap((node, order) => {
      const like = likeness(target, node, lang)
      if (like === undefined) return []
      const role = target.role === undefined || hasRole(node, target.role) ? 0 : 1
      return [{ node, like, rank: [role, like.distance, order] }]
    })
  ranked.sort(
    (a, b) => a.rank[0]! - b.rank[0]! || a.rank[1]! - b.rank[1]! || a.rank[2]! - b.rank[2]!,
  )
  return ranked[0]
}

/** The roles of a control with a checked state, as Mobilewright's check() has them */
const CHECKABLE: Role[] = ['switch', 'checkbox', 'radio']

/** Why the node most like the target is no patch: a locator for it would fail the step again, or
 *  pass it on a label, as .not.toBeChecked() does, and clear(), which reads back the value a label
 *  has none of. Not of the role the locator names; for a matcher of the checked state, neither of
 *  a checkable role nor shown checked; for fill or clear, no text field. The tree says checked
 *  only when it is on, so a switch Compose draws as a plain view is told from one only then.
 *  undefined for a node that is a patch */
function unfit(
  node: ViewNode,
  { role }: Target,
  { tier0, data }: Failure,
  lang: Lang,
): string | undefined {
  if (role !== undefined && !hasRole(node, role)) {
    return L(lang, `does not have the role ${role}`, `不是 ${role}`)
  }
  const matcher = tier0?.matcher ?? ''
  const checkable = node.isChecked || CHECKABLE.some((one) => hasRole(node, one))
  if (matcher.replace(/^not\./, '') === 'toBeChecked' && !checkable) {
    return L(
      lang,
      `does not look checkable (not a switch, checkbox or radio, and not shown checked), while ${matcher} reads the checked state`,
      `看不出能勾选（不是 ${CHECKABLE.join('、')}，也没有 checked），而 ${matcher} 读的是勾选状态`,
    )
  }
  const action = data?.action
  if ((action === 'fill' || action === 'clear') && !isTextField(node)) {
    return L(
      lang,
      `is not a text field, which ${action}() needs`,
      `不是 textfield，而 ${action}() 要的是输入框`,
    )
  }
  return undefined
}

/** The characters of Chinese and Japanese, which put no spaces between words, and of Korean, whose
 *  words take endings */
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu

/** English words too common to say what a text is about */
const STOP_WORD =
  /^(the|and|you|your|for|with|this|that|are|not|all|can|our|from|have|has|was|will|but|now)$/

/** What a text says, to find in another: its words of three letters or more but the commonest
 *  English ones, and its CJK two characters at a time, each pair in a row */
function terms(text: string): string[] {
  const lower = text.toLowerCase()
  const words = lower.replace(CJK, ' ').match(/[\p{L}\p{N}]{3,}/gu) ?? []
  const pairs = [...lower.matchAll(new RegExp(`(?=(${CJK.source}{2}))`, 'gu'))]
  return [...words.filter((word) => !STOP_WORD.test(word)), ...pairs.map(([, pair]) => pair!)]
}

/** Whether what a locator that found nothing was after is in the dialog: a node in it is like the
 *  target, or, for a text, says part of it, as a title the App reworded does */
function targetIn(target: Target, dialog: Dialog): boolean {
  // Whether there is one, and not the words for how it is like it, whose language is of no account
  if (mostLike(target, [dialog.node], 'en') !== undefined) return true
  if (target.by !== 'text') return false
  const wanted = new Set(terms(target.value))
  return [...dialog.texts.map((node) => words(node)!), ...dialog.buttons.map(({ text }) => text)]
    .flatMap(terms)
    .some((term) => wanted.has(term))
}

const verdict = (
  category: Category,
  reason: string,
  patch: string | null = null,
  code?: ErrorCode,
): Triage => ({ category, reason, patch, ...(code !== undefined && { code }) })

/** How a reason that leaves it to the author ends, in English */
const AUTHOR_DECIDES = 'The author decides whether the App changed or the md is out of date'

/** What the rules say, and on a real iPhone that tunnel had no request of the case, which the
 *  failure may be from and which decides nothing: the App may have made none (ios-net-real-device) */
export function triage(...given: Parameters<typeof decided>): Triage {
  const found = decided(...given)
  const [, stepDir, , lang] = given
  if (found.category === 'environment' || !quietIn(readEvidence(stepDir).logs)) return found
  const quiet = L(
    lang,
    ". Tunnel had no request of this case: the App may have made none, or gone to its real backend. One that does not read TurtleProxy needs the iPhone on this Mac's network, and its Wi-Fi proxy set (npx turtle doctor)",
    '。这条用例里 tunnel 一条请求都没收到：App 可能没发请求，也可能连的是真实后端。不读 TurtleProxy 的 App，iPhone 要和这台 Mac 在同一个网络，并设好 Wi-Fi 代理（npx turtle doctor）',
  )
  return { ...found, reason: `${found.reason}${quiet}` }
}

/** The rules of A§5.7, in order: the first that holds decides */
function decided(
  failure: Failure,
  stepDir: string | undefined,
  /** The device's, which its dialogs are found by: Android's where it is not known */
  platform: Platform,
  /** The case's, which the reason and the patch's comment are in */
  lang: Lang,
): Triage {
  const { code, message, tier0, data } = failure
  const evidence = readEvidence(stepDir)
  const { exchanges, after } = evidence

  // A crash: the App's, whatever failed with it
  const crash = crashIn(evidence.logs, lang)
  if (crash !== undefined) {
    const said = escapeInvisible(crash)
    return verdict(
      'app',
      L(lang, `The App crashed: logs.txt has ${said}`, `App 崩溃了：logs.txt 里有 ${said}`),
      null,
      'APP_CRASHED',
    )
  }

  // Nor one that is gone, whatever failed with it: the device said so, and a call on an App gone ends
  // as one on a device that fails does, or on an App that hangs (ios-real-device)
  const gone = goneIn(evidence.logs)
  if (gone !== undefined) {
    const why = gone.includes('did not wait')
      ? L(
          lang,
          "the case's time ran out before iOS wrote a crash report, so whether it crashed is not known",
          '用例的时间到了，没有等 iOS 写崩溃报告，是不是崩溃不知道',
        )
      : L(
          lang,
          'iOS left no crash report of it: the system or a person may have ended it',
          'iOS 没有留下它的崩溃报告：可能是被系统或人结束的',
        )
    return verdict(
      'app',
      L(
        lang,
        `The App's process is gone, and ${why}. Its last lines are in logs.txt`,
        `App 的进程没了，${why}。它最后的日志在 logs.txt`,
      ),
    )
  }

  // The App's way to tunnel cut on a real iPhone: what failed since may be that (ios-real-device)
  const cutAt = cutIn(evidence.logs)
  if (cutAt !== undefined) {
    return verdict(
      'environment',
      L(
        lang,
        `The App's way to tunnel was cut at ${cutAt} (logs.txt): this Mac's address on the iPhone's cable went away, so none of the App's requests since reached tunnel, and the failure may not be the App's`,
        `App 到 tunnel 的路在 ${cutAt} 断了：这台 Mac 在 iPhone 数据线上的地址没了，App 从那时起的请求都到不了，失败不一定是 App 的（logs.txt）`,
      ),
      null,
      'DEVICE_NOT_READY',
    )
  }

  const error = firstLine(message)
  // The environment
  if (code !== null && ENVIRONMENT.has(code)) {
    const reason = L(
      lang,
      `${code} (run.json) is an environment failure: ${error}`,
      `失败码是 ${code}（run.json），属于环境：${error}`,
    )
    return verdict('environment', reason, null, code)
  }
  // The iPhone out of reach, its cable out say, with what was heard of the App till then
  if (code === 'APP_NOT_RESPONDING' && unanswered(evidence.logs)) {
    return verdict(
      'environment',
      L(
        lang,
        `The device's agent timed out: ${error} (run.json). logs.txt says the iPhone did not answer either, so the device may be offline`,
        `设备上的代理超时了，logs.txt 说 iPhone 也没有应答，设备可能掉线了：${error}（run.json）`,
      ),
      null,
      'DEVICE_NOT_READY',
    )
  }
  // On iOS, a call the device's agent took and did not answer in time, waiting on the App
  // (ios-engine-tree)
  if (code === 'APP_NOT_RESPONDING') {
    return verdict(
      'app',
      L(
        lang,
        `The device's agent took the call and timed out waiting for the App: the App is frozen, or the device is too slow. APP_NOT_RESPONDING (run.json): ${error}`,
        `失败码是 APP_NOT_RESPONDING（run.json）：设备上的代理接了调用、等 App 超时了：App 卡住了，也可能是设备太慢：${error}`,
      ),
      null,
      'APP_NOT_RESPONDING',
    )
  }
  // mobilecli's agent timed out, with no dialog of the system's yet to say so: the App frozen where
  // adb still read its log as the step ended, the device gone where it read none
  if (AGENT_TIMED_OUT.test(message)) {
    return evidence.logs !== undefined
      ? verdict(
          'app',
          L(
            lang,
            `The device's agent timed out waiting for the App: ${error} (run.json). adb still read the App's log (logs.txt), so the device is online: the App is frozen, or the device is too slow`,
            `设备上的代理等 App 超时了，adb 还读得到 App 的日志（logs.txt），设备在线：App 卡住了，也可能是设备太慢：${error}（run.json）`,
          ),
          null,
          'APP_NOT_RESPONDING',
        )
      : verdict(
          'environment',
          L(
            lang,
            `The device's agent timed out: ${error} (run.json). The step could not read the App's log either, so the device may be offline`,
            `设备上的代理超时了，这一步也没读到 App 的日志，设备可能掉线了：${error}（run.json）`,
          ),
          null,
          'DEVICE_NOT_READY',
        )
  }
  // Outside a step, Playwright writes an error with its name first
  if (NOT_IN_FOREGROUND.test(message.replace(/^\w*Error: /, ''))) {
    return verdict(
      'environment',
      L(
        lang,
        `The App did not come to the foreground: ${error} (run.json). logs.txt shows no crash, so the device is at fault`,
        `App 没有进到前台，logs.txt 里也没有它崩溃，是设备的问题：${error}（run.json）`,
      ),
      null,
      'DEVICE_NOT_READY',
    )
  }
  const read = tier0 && requestRead(tier0.locator, exchanges)
  if (read?.unmatched) {
    const { matcher } = tier0!
    const request = where(read)
    const status = read.response?.status
    return verdict(
      'environment',
      L(
        lang,
        `No rule or recording answers ${request} (seq ${read.seq}), the request ${matcher} read: tunnel returned ${status} (net.jsonl)`,
        `${matcher} 读的请求 ${request}（seq ${read.seq}）没有规则也没有录制，tunnel 回了 ${status}（net.jsonl）`,
      ),
      null,
      'UNMATCHED_REQUEST',
    )
  }
  const cut = exchanges.filter(unreachable)
  if (cut.length > 0) {
    const hosts = [...new Set(cut.map(({ request }) => request.host))].join(L(lang, ', ', '、'))
    return verdict(
      'environment',
      L(
        lang,
        `tunnel could not reach ${hosts}: ${count(cut.length, 'request')} in this step got 502 "Could not reach" (net.jsonl)`,
        `tunnel 连不上上游 ${hosts}：这一步有 ${cut.length} 个请求回了 502 "Could not reach"（net.jsonl）`,
      ),
      null,
      'TUNNEL_UNREACHABLE',
    )
  }

  // The App
  const dialogs = after === undefined ? [] : dialogsIn(after, platform)
  // The system's dialog for an App not responding, which may be a device too slow for it, or for
  // one that crashed. An entry for it in the registry would close each one to come, and hide them
  for (const dialog of dialogs) {
    const kind = systemError(dialog)
    if (kind === undefined) continue
    const said = L(
      lang,
      `The step ended on the system's dialog saying the App ${kind === 'anr' ? 'is not responding' : 'keeps stopping'} (tree.after.txt): ${dialogText(dialog, lang)}. `,
      `这一步结束时屏幕上是系统报 App ${kind === 'anr' ? '无响应' : '屡次停止运行'}的弹窗（tree.after.txt）：${dialogText(dialog, lang)}；`,
    )
    return kind === 'anr'
      ? verdict(
          'app',
          said +
            L(
              lang,
              'The App may be frozen, or the device too slow. Do not register the dialog: the registry would close it, and hide every freeze after this one',
              '可能是 App 卡住了，也可能是设备太慢，不要登记它：登记表关掉它，以后的卡死就都被藏起来了',
            ),
          null,
          'APP_NOT_RESPONDING',
        )
      : verdict(
          'app',
          said +
            L(
              lang,
              'The App crashed. Do not register the dialog: the registry would close it, and hide every crash after this one',
              'App 崩溃了，不要登记它：登记表关掉它，以后的崩溃就都被藏起来了',
            ),
          null,
          'APP_CRASHED',
        )
  }
  // With a dialog up, the device may say its package is in front, a permission prompt's in the
  // App's task: the rules for dialogs decide
  const { bundleId, foreground } = failure
  if (
    bundleId !== undefined &&
    foreground !== undefined &&
    foreground !== bundleId &&
    dialogs.length === 0
  ) {
    return verdict(
      'app',
      L(
        lang,
        `${foreground} was in the foreground as the step failed, not the App under test, ${bundleId} (run.json): the App went to the background, or its process is gone`,
        `失败时前台是 ${foreground}，不是被测的 ${bundleId}（run.json）：App 退到了后台，或者进程没了`,
      ),
    )
  }
  // No rule, and the global mode is not replay: the real backend answered, where replay answers
  // with what was recorded, 5xx and all
  const failing = exchanges.find(
    (exchange) =>
      (exchange.response?.status ?? 0) >= 500 &&
      exchange.matched_by === null &&
      exchange.mode !== 'replay' &&
      !detailOf(exchange).startsWith('Failed to answer '),
  )
  if (failing !== undefined) {
    const { status } = failing.response!
    return verdict(
      'app',
      L(
        lang,
        `${where(failing)} returned ${status}, and it was the real backend that answered, not a rule or a replayed recording (net.jsonl, seq ${failing.seq})`,
        `${where(failing)} 回了 ${status}，是真实后端的回应，不是规则造的，也不是回放的录制（net.jsonl，seq ${failing.seq}）`,
      ),
    )
  }

  // The test
  const kind = tier0?.kind ?? data?.kind
  const locator = tier0?.locator ?? (typeof data?.locator === 'string' ? data.locator : undefined)
  const target =
    locator !== undefined && !locator.startsWith('net.') ? targetOf(locator) : undefined
  // A dialog in the way of a failure that found nothing. Not one the step opened itself and then
  // looked into in vain, which is the App's or the md's to settle: a handler for it would get rid
  // of every dialog like it
  if (after !== undefined && kind === 'not-found') {
    // A step that launched the App first has no screen it started on: the launch replaced it
    const started = evidence.launched ? undefined : evidence.before
    const before = new Set(started ? dialogsIn(started, platform).map(signature) : [])
    const dialog = dialogs.find((one) => !before.has(signature(one)))
    if (
      dialog !== undefined &&
      locator !== undefined &&
      target !== undefined &&
      targetIn(target, dialog)
    ) {
      const said = dialogText(dialog, lang)
      const { expect } = failure
      // The md's words last: they may end in a full stop of their own
      return verdict(
        'undecided',
        L(
          lang,
          `${locator} matched nothing. The step ended on a dialog, and what the locator looks for seems to be in it (tree.after.txt): ${said}. ${AUTHOR_DECIDES}${expect === null ? '' : `; the md expects: ${expect}`}`,
          `${locator} 没找到，这一步结束时屏幕上是一个弹窗，要找的像是在它里面（tree.after.txt）：${said}${expect === null ? '' : `，md 期望 ${expect}`}，是 App 改了还是 md 过时，由作者判断`,
        ),
      )
    }
    if (dialog !== undefined) {
      return verdict(
        'test',
        L(
          lang,
          `The step ended with a dialog that was not there at its start and that the registry did not handle (tree.after.txt): ${dialogText(dialog, lang)}`,
          `这一步结束时屏幕上有一个开始时没有、登记表也没有处理的弹窗（tree.after.txt）：${dialogText(dialog, lang)}`,
        ),
        entryFor(dialog, after, platform),
      )
    }
  }
  if (code === 'STEP_MISMATCH' || code === 'AMBIGUOUS_LOCATOR') {
    return verdict(
      'test',
      L(
        lang,
        `${code} (run.json) is the test's own fault: ${error}`,
        `失败码是 ${code}（run.json），是用例自己的问题：${error}`,
      ),
    )
  }
  if (kind === 'not-found' && locator !== undefined && !locator.startsWith('net.')) {
    const like = target && after && mostLike(target, after.roots, lang)
    const why = like && unfit(like.node, target!, failure, lang)
    const node =
      like &&
      `${after!.said.get(like.node)}${L(lang, ` (${like.like.how})`, `（${like.like.how}）`)}`
    if (like && why) {
      return verdict(
        'undecided',
        L(
          lang,
          `${locator} matched nothing. tree.after.txt has a similar node, ${node}, but it ${why}, so turtle does not offer it as a patch. The control may have no name or id and need a testID from the App, or the App may have removed it: the author decides`,
          `${locator} 没找到，tree.after.txt 里相似的节点 ${node}${why}，不拿它当补丁：要找的控件可能没有名字或 id，得 App 加 testID 才找得到，也可能是 App 删了它，由作者判断`,
        ),
      )
    }
    if (like) {
      const suggestion = suggest(after!.roots, like.node)
      return verdict(
        'test',
        L(
          lang,
          `${locator} matched nothing, but tree.after.txt has a similar node: ${node}`,
          `${locator} 没找到，tree.after.txt 里有相似的节点 ${node}`,
        ),
        suggestion &&
          `// ${L(lang, 'was: ', '原来：')}screen.${locator}\nscreen.${suggestion.code}`,
      )
    }
    return verdict(
      'undecided',
      after !== undefined && barsAlone(after)
        ? L(lang, `${locator} matched nothing. `, `${locator} 没找到，`) + barsAloneSaid(lang)
        : L(
            lang,
            `${locator} matched nothing, and tree.after.txt has no similar node: the App may have removed it, or the md may be out of date. The author decides`,
            `${locator} 没找到，tree.after.txt 里也没有相似的节点：可能是 App 删了它，也可能是 md 过时，由作者判断`,
          ),
    )
  }

  // Undecided. A step that read no screen left no tree, of a dialog or of anything
  const noScreen =
    stepDir !== undefined && existsSync(stepDir) && after === undefined
      ? L(
          lang,
          '. This step never read the screen, so there is no tree.after.txt',
          '；这一步没有读过屏幕，没有 tree.after.txt',
        )
      : after !== undefined && barsAlone(after)
        ? L(lang, '. ', '；') + barsAloneSaid(lang)
        : ''
  if (tier0?.kind === 'mismatch') {
    const { matcher, expected, actual } = tier0
    const seen = tier0.locator.startsWith('net.')
      ? L(
          lang,
          `${tier0.locator} gave ${shown(actual)}`,
          `请求 ${tier0.locator} 实际是 ${shown(actual)}`,
        )
      : L(lang, `The screen shows ${shown(actual)}`, `屏幕上是 ${shown(actual)}`)
    const wanted =
      failure.expect === null
        ? L(
            lang,
            `${matcher} expected ${shown(expected)} (see tier0 in run.json)`,
            `${matcher} 期望 ${shown(expected)}（见 run.json 的 tier0）`,
          )
        : L(
            lang,
            `the md expects: ${failure.expect} (${matcher} compared it with ${shown(expected)}, see tier0 in run.json)`,
            `md 期望 ${failure.expect}（${matcher} 比的是 ${shown(expected)}，见 run.json 的 tier0）`,
          )
    return verdict(
      'undecided',
      L(
        lang,
        `${seen}; ${wanted}. ${AUTHOR_DECIDES}${noScreen}`,
        `${seen}，${wanted}，是 App 改了还是 md 过时，由作者判断${noScreen}`,
      ),
    )
  }
  return verdict(
    'undecided',
    L(
      lang,
      `No rule fits this failure, so the author decides from the evidence${noScreen}. The error in run.json: ${code === null ? '' : `${code}: `}${error}`,
      `规则判断不了：${code ?? '没有失败码'}，${error}（run.json），由作者看证据${noScreen}`,
    ),
  )
}

/** Where a failure in step `step` of the case whose evidence is in `dir` left the step's: none
 *  for a failure outside every step */
export const stepDirOf = (runDir: string, dir: string, step: number | null): string | undefined =>
  step === null ? undefined : join(runDir, dir, `step-${step}`)

/** What Playwright says as --stop-at-failure stops a run: an error outside every case, of no case
 *  but the one that failed, whose own failure counts already (stage 2) */
const STOPPED_EARLY = /^Testing stopped early after \d+ maximum allowed failures/

/** A§7.7, the first that holds: 4 for a failure CI retries, outside every case or one triage gave a
 *  code to, the environment's or an App not responding; 2 for a case that failed as its judge or
 *  its executor could not run, the call's and no failure of the case (local-ai-core, designs 4
 *  and 5); 3 for a case its timeout stopped; 6 where every failure is the case's own, as triage
 *  has it, which its maintainer fixes and the App's change does not (stage 2); 1 for any other
 *  failure, a crash among them, and one triage cannot decide. A case in quarantine counts in none
 *  of it (stage 2): a run whose failures are all in quarantine is 0, whatever Playwright's
 *  `status` says, and the errors outside every case count as ever */
export function exitCodeOf(
  cases: CaseEntry[],
  errors: RunError[],
  status: FullResult['status'],
): number {
  const exits = (code: ErrorCode | null | undefined, exit: number) =>
    code !== null && code !== undefined && EXIT_CODES[code] === exit
  // A run.json from before stage 2 has no quarantined at all
  const counted = cases.filter(({ quarantined }) => !quarantined)
  const outside = errors.filter(({ message }) => !STOPPED_EARLY.test(message))
  if (errors.some(({ code }) => exits(code, 4))) return 4
  if (counted.some(({ failure }) => exits(failure?.triage.code, 4))) return 4
  if (counted.some(({ failure }) => exits(failure?.code, 2))) return 2
  if (counted.some((entry) => entry.status === 'timedOut')) return 3
  const failures = counted.flatMap(({ failure }) => (failure === null ? [] : [failure]))
  // Playwright's status, a failure in quarantine aside: errors outside every case, or a run it
  // stopped, as a global timeout does
  const held = cases.some(({ failure, quarantined }) => failure !== null && quarantined)
  const passed = status === 'passed' || (held && status === 'failed' && outside.length === 0)
  if (failures.length === 0 && passed) return 0
  const tests = failures.length > 0 && failures.every(({ triage }) => triage.category === 'test')
  return tests && outside.length === 0 ? 6 : 1
}

/** The newest run in `runs` with a run.json: their names sort as they started */
export function lastRun(runs: string): string {
  const named = existsSync(runs)
    ? readdirSync(runs, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && existsSync(join(runs, entry.name, 'run.json')))
        .map(({ name }) => name)
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    : []
  const last = named.at(-1)
  if (last === undefined) {
    throw new TurtleError('USAGE', `no run in ${runs} has a run.json`, {
      hint: 'turtle run writes one in its directory under runs/',
    })
  }
  return join(runs, last)
}

/** turtle triage's summary of a run: each failure, its category, why, and a patch */
export interface TriageSummary {
  runDir: string
  trace: string
  failures: {
    id: string
    project: string
    step: number | null
    category: Category
    reason: string
    patch: string | null
  }[]
}

/** turtle triage <run> | --last: each failure of a run triaged again, from the evidence alone;
 *  run.json's failures get it, and its exit code what they make, and trace.md is written again.
 *  `cwd` is where turtle.config.ts is */
export async function triageRun(
  args: string[],
  { last = false }: { last?: boolean },
  { cwd }: { cwd: string },
): Promise<{ data: TriageSummary; text: string }> {
  if (args.length + (last ? 1 : 0) !== 1) {
    throw new TurtleError('USAGE', 'turtle triage takes a run directory, or --last', {
      hint: 'turtle triage --last triages the newest run under runs/',
    })
  }
  const runDir = last
    ? lastRun((await loadConfig(cwd)).metadata.turtle.runs)
    : resolve(cwd, args[0]!)
  const file = join(runDir, 'run.json')
  if (!existsSync(file)) {
    throw new TurtleError('USAGE', `${relative(cwd, runDir)} has no run.json`, {
      hint: 'turtle triage takes a directory turtle run wrote under runs/',
    })
  }
  const run = JSON.parse(readFileSync(file, 'utf8')) as RunRecord
  for (const entry of run.cases) {
    const { dir, project, failure } = entry
    if (failure !== null) {
      const platform = run.devices[project]?.platform === 'ios' ? 'ios' : 'android'
      const stepDir = stepDirOf(runDir, dir, failure.step)
      failure.triage = triage(failure, stepDir, platform, languageOf(entry))
    }
  }
  // Playwright's status, as far as the exit code it gave tells
  run.exitCode = exitCodeOf(run.cases, run.errors, run.exitCode === 0 ? 'passed' : 'failed')
  const trace = join(runDir, 'trace.md')
  writeFileSync(file, `${JSON.stringify(run, null, 2)}\n`)
  writeFileSync(trace, traceMd({ ...run, runDir }, cwd))
  writeOutputs({ ...run, runDir })

  const failures = run.cases.flatMap(({ id, project, failure }) =>
    failure === null ? [] : [{ id, project, step: failure.step, ...failure.triage }],
  )
  const lines = failures.flatMap(({ id, project, step, category, reason, patch }) => [
    `${id} ${project} ${step === null ? 'outside its steps' : `step ${step}`}: ${category}`,
    `  ${reason}`,
    ...(patch === null ? [] : patch.split('\n').map((line) => `    ${line}`)),
  ])
  lines.push(`trace.md: ${relative(cwd, trace)}`)
  return { data: { runDir, trace, failures }, text: `${lines.join('\n')}\n` }
}
