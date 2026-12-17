// What a step did, in words (monitor-actions-said): each line of its action.log as a sentence, made
// by rule from the code the line has, so that the same line always reads the same and nothing is
// asked of an AI. An element goes by the name names.json gives its testID, else by the testID. The
// page is Chinese, and so are the sentences.
import { parseExpression } from '@babel/parser'
import type { Node } from '@babel/types'
import type { RequestFilter } from '../net.ts'

/** What names.json gives: an element's name by its testID, a request's by its key */
export type Names = Record<string, string>

/** A line of action.log, as the page shows it */
export interface Action {
  /** What was done, what was expected, or an interrupt handled */
  kind: 'act' | 'expect' | 'interrupt'
  /** The sentence, an interrupt's its name: null where there is none for the code, which the page
   *  shows in its place */
  said: string | null
  /** null for an interrupt handled */
  code: string | null
  ms: number | null
  /** How a failure is named: its code */
  error: string | null
  /** What a failed matcher read in place of what it expected, in words */
  instead: string | null
  /** What a matcher read, or an AI said, as the log has it */
  detail: string | null
}

/** A call of a chain, or a property of it, .not say, which has no arguments */
interface Call {
  name: string
  args: Node[]
}

/** Code with no sentence */
class Unsaid extends Error {}

/** `screen.getByTestId('a').first()` as its names, each with its arguments */
function chain(node: Node | undefined): Call[] {
  if (node?.type === 'Identifier') return [{ name: node.name, args: [] }]
  if (node?.type === 'CallExpression') {
    const calls = chain(node.callee)
    return [...calls.slice(0, -1), { name: calls.at(-1)!.name, args: node.arguments }]
  }
  if (node?.type === 'MemberExpression' && node.property.type === 'Identifier') {
    return [...chain(node.object), { name: node.property.name, args: [] }]
  }
  throw new Unsaid()
}

/** A literal's value, as literal() in mobilewright.ts writes one */
function value(node: Node | undefined): unknown {
  switch (node?.type) {
    case undefined:
      return undefined
    case 'StringLiteral':
    case 'NumericLiteral':
    case 'BooleanLiteral':
      return node.value
    case 'NullLiteral':
      return null
    case 'RegExpLiteral':
      return new RegExp(node.pattern, node.flags)
    case 'UnaryExpression':
      if (node.operator === '-') return -Number(value(node.argument))
      throw new Unsaid()
    case 'ArrayExpression':
      return node.elements.map((element) => value(element ?? undefined))
    case 'ObjectExpression':
      return Object.fromEntries(
        node.properties.map((field) => {
          if (field.type !== 'ObjectProperty') throw new Unsaid()
          const { key } = field
          return [key.type === 'Identifier' ? key.name : String(value(key)), value(field.value)]
        }),
      )
    default:
      throw new Unsaid()
  }
}

/** The name of a testID or of a request's key, undefined for one with none */
const nameOf = (names: Names, id: unknown): string | undefined =>
  Object.hasOwn(names, String(id)) ? names[String(id)] : undefined

/** The words in one, with a space where Chinese meets a letter or a digit */
const words = (...parts: string[]): string =>
  parts.reduce((all, part) =>
    (/[\w/]$/.test(all) && /^\p{Script=Han}/u.test(part)) ||
    (/\p{Script=Han}$/u.test(all) && /^[\w/]/.test(part))
      ? `${all} ${part}`
      : all + part,
  )

const ROLES: Record<string, string> = {
  button: '按钮',
  textfield: '输入框',
  text: '文字',
  image: '图片',
  switch: '开关',
  checkbox: '复选框',
  radio: '单选框',
  slider: '滑块',
  progressbar: '进度条',
  alert: '弹窗',
  combobox: '下拉框',
  list: '列表',
  listitem: '列表项',
  tab: '标签',
  link: '链接',
  header: '标题',
}

const quoted = (text: unknown): string => `「${text}」`

/** An element found by a text: the text, or what matches a pattern */
const byText = (text: unknown): string =>
  text instanceof RegExp ? words('匹配', String(text), '的文字') : quoted(text)

/** The element a chain finds, without `screen` */
function element(calls: Call[], names: Names): string {
  /** What it is within, and it */
  let within = ''
  let it = ''
  const next = (found: string) => {
    within = it === '' ? '' : words(within, it, '里的')
    it = found
  }
  for (const { name, args } of calls) {
    const first = () => value(args[0])
    if (name === 'screen') continue
    else if (name === 'getByTestId') next(nameOf(names, first()) ?? String(first()))
    else if (name === 'getByText' || name === 'getByLabel') next(byText(first()))
    else if (name === 'getByPlaceholder') next(words('提示为', quoted(first()), '的输入框'))
    else if (name === 'getByRole') {
      const role = ROLES[String(first())] ?? String(first())
      const called = (value(args[1]) as { name?: unknown } | undefined)?.name
      next(called === undefined ? role : words(byText(called), role))
    } else if (name === 'first') it = words('第', '1', '个', it)
    else if (name === 'last') it = words('最后一个', it)
    else if (name === 'nth') it = words('第', String(Number(first()) + 1), '个', it)
    else if (name === 'or') it = words(it, '或', element(chain(args[0]), names))
    else if (name === 'filter') it = words('含', having(args[0], names), '的', it)
    else throw new Unsaid()
  }
  if (it === '') throw new Unsaid()
  return within === '' ? it : words(within, it)
}

/** What filter() asks for: a text, or an element */
function having(node: Node | undefined, names: Names): string {
  if (node?.type !== 'ObjectExpression') throw new Unsaid()
  return node.properties
    .map((field) => {
      if (field.type !== 'ObjectProperty' || field.key.type !== 'Identifier') throw new Unsaid()
      return field.key.name === 'has'
        ? element(chain(field.value), names)
        : byText(value(field.value))
    })
    .join('和')
}

/** An object's fields, at every depth: tab=all、page.size=20 */
function fields(object: unknown, path = ''): string[] {
  return Object.entries(object as object).flatMap(([key, field]) => {
    const at = `${path}${key}`
    if (typeof field !== 'object' || field === null || field instanceof RegExp) {
      return [`${at}=${field}`]
    }
    return Object.keys(field).length === 0
      ? [`${at}=${JSON.stringify(field)}`]
      : fields(field, `${at}.`)
  })
}

/** The fields in a line: an object with none says nothing */
function listed(object: unknown): string {
  const all = fields(object)
  if (all.length === 0) throw new Unsaid()
  return all.join('、')
}

/** A request by the name its key has, else by its method and path: the host is in the code */
function requestOf(key: unknown, names: Names): string {
  const name = nameOf(names, key)
  if (name !== undefined) return quoted(name)
  const [, method, path] = /^([A-Z*]+):[^/]*(\/.*)$/.exec(String(key)) ?? []
  return words('请求', method === undefined ? String(key) : `${method} ${path}`)
}

const DIRECTIONS: Record<string, string> = { up: '上', down: '下', left: '左', right: '右' }
const BUTTONS: Record<string, string> = {
  BACK: '返回键',
  HOME: '主屏幕键',
  ENTER: '回车键',
  VOLUME_UP: '音量加键',
  VOLUME_DOWN: '音量减键',
}

/** Where on the element a tap goes: '' for its middle */
function place({ x, y }: { x: number; y: number }): string {
  const across = x < 1 / 3 ? '左' : x > 2 / 3 ? '右' : ''
  const down = y < 1 / 3 ? '上' : y > 2 / 3 ? '下' : ''
  if (across !== '' && down !== '') return `的${across}${down}角`
  return across !== '' ? `的${across}侧` : down !== '' ? `的${down}方` : ''
}

/** An action on the screen or on an element of it */
function onScreen(calls: Call[], names: Names): string {
  const { name, args } = calls.at(-1)!
  const target = calls.slice(1, -1)
  const first = value(args[0])
  if (name === 'pressButton') return words('按', BUTTONS[String(first)] ?? String(first))
  if (name === 'swipe') {
    const on = target.length === 0 ? '屏幕' : element(target, names)
    return words('在', on, '上', `向${DIRECTIONS[String(first)]}滑`)
  }
  const it = element(target, names)
  switch (name) {
    case 'tap': {
      const { times = 1, position } = (first ?? {}) as {
        times?: number
        position?: { x: number; y: number }
      }
      const at = words(it, position === undefined ? '' : place(position))
      if (times === 1) return words('点击', at)
      return times === 2 ? words('双击', at) : words('连续点击', at, String(times), '次')
    }
    case 'longPress':
      return words('长按', it)
    case 'fill':
      return words('在', it, '里输入', quoted(first))
    case 'clear':
      return words('清空', it)
    case 'scrollIntoView':
      return words('滚动到能看到', it)
    case 'screenshot':
      return words('截图', it)
    default:
      throw new Unsaid()
  }
}

/** A call of the App's */
function ofApp({ name, args }: Call): string {
  const first = value(args[0])
  switch (name) {
    case 'launch': {
      const { snapshot, resume } = (first ?? {}) as { snapshot?: string; resume?: boolean }
      if (resume) return '把 App 切回前台'
      return snapshot === undefined ? '冷启动 App' : words('用快照', snapshot, '冷启动 App')
    }
    case 'terminate':
      return '停止 App'
    case 'deeplink':
      return words('打开链接', String(first))
    case 'snapshot':
      return words('把 App 的数据存成快照', String(first))
    case 'grantPermissions': {
      const perms = (first as string[]).map((perm) => perm.replace(/^android\.permission\./, ''))
      return `授予 App 权限：${perms.join('、')}`
    }
    default:
      throw new Unsaid()
  }
}

/** A text a matcher compares with: 是「Row A」, 不是「Row A」, 匹配 /^Row/ */
const is = (text: unknown, not: boolean): string =>
  text instanceof RegExp
    ? words(not ? '不匹配' : '匹配', String(text))
    : `${not ? '不是' : '是'}${quoted(text)}`

const SIDES: Record<string, string> = {
  toBeAbove: '上面',
  toBeBelow: '下面',
  toBeLeftOf: '左边',
  toBeRightOf: '右边',
  toBeInside: '里面',
}

/** What a matcher on an element expects. `read`, what it read, tells a switch from a checkbox */
function ofElement(it: string, { name, args }: Call, not: boolean, names: Names, read: string) {
  const first = () => value(args[0])
  if (name in SIDES) {
    return words(it, not ? '不在' : '在', element(chain(args[0]), names), SIDES[name]!)
  }
  switch (name) {
    case 'toBeVisible':
      return words(not ? '看不到' : '能看到', it)
    case 'toBeHidden':
      return words(not ? '能看到' : '看不到', it)
    case 'toHaveText':
      return words(it, '的文字', is(first(), not))
    case 'toContainText': {
      const text = first()
      if (text instanceof RegExp) return words(it, '的文字', is(text, not))
      return words(it, '的文字', not ? '不包含' : '包含', quoted(text))
    }
    case 'toHaveValue':
      return words(it, '的值', is(first(), not))
    case 'toHaveCount':
      return not ? words(it, '的个数不是', String(first())) : words(it, '有', String(first()), '个')
    case 'toBeEnabled':
      return words(it, not ? '不可用' : '可用')
    case 'toBeDisabled':
      return words(it, not ? '可用' : '不可用')
    case 'toBeChecked':
      // A switch, by its name or by what was read, is on or off
      if (it.endsWith('开关') || /\bnode #\S+ (switch|toggle)/i.test(read)) {
        return words(it, not ? '是关的' : '是开的')
      }
      return words(it, not ? '没有勾上' : '是勾上的')
    case 'toBeSelected':
      return words(it, not ? '没有选中' : '是选中的')
    case 'toBeFocused':
      return words(not ? '焦点不在' : '焦点在', it, '上')
    case 'toHaveAttribute':
      return words(it, '的', String(first()), '属性', is(value(args[1]), not))
    case 'toHaveSize': {
      const { minWidth, minHeight } = first() as { minWidth?: number; minHeight?: number }
      const least = [
        ...(minWidth === undefined ? [] : [`宽 ${minWidth}`]),
        ...(minHeight === undefined ? [] : [`高 ${minHeight}`]),
      ]
      return words(it, not ? '没有达到' : '至少', least.join('、'))
    }
    case 'toHaveTexts':
      return words(it, '里各项的文字依次是', (first() as string[]).map(quoted).join(''))
    default:
      throw new Unsaid()
  }
}

/** What a matcher on net.request() expects */
function ofRequest(it: string, { name, args }: Call, not: boolean): string {
  const first = value(args[0])
  switch (name) {
    case 'toHaveStatus':
      return words(it, not ? '的返回状态不是' : '的返回状态是', String(first))
    case 'toHaveJson':
      return words(it, not ? '的内容没有' : '的内容有', listed(first))
    case 'toHaveHeader':
      return words(it, '的', String(first), '头', is(value(args[1]), not))
    case 'toHaveQuery': {
      const query = Object.entries(first as object).map(([key, field]) =>
        field === null ? `没有 ${key}` : `${key}=${field}`,
      )
      return words(it, not ? '的参数不是' : '的参数是', query.join('、'))
    }
    default:
      throw new Unsaid()
  }
}

/** What a matcher on net.requests() expects */
function ofRequests(it: string, { name, args }: Call, not: boolean): string {
  const first = value(args[0])
  if (name === 'toHaveItem') {
    return words(it, not ? '里没有' : '里有一条', listed(first))
  }
  if (name !== 'toHaveLength' && name !== 'toHaveCount') throw new Unsaid()
  const { min, max } = (name === 'toHaveLength' ? { min: first, max: first } : first) as {
    min?: number
    max?: number
  }
  const times =
    max === 0
      ? '没有发'
      : min === max
        ? `发了 ${min} 次`
        : min === undefined
          ? `最多发了 ${max} 次`
          : max === undefined
            ? `至少发了 ${min} 次`
            : `发了 ${min} 到 ${max} 次`
  return not ? words(it, '不满足：', times) : words(it, times)
}

/** expect(…).toBe…(), expect.soft's the same: a soft failure is a failure */
function expected(calls: Call[], names: Names, read: string): string {
  const at = calls.findIndex(({ args }) => args.length > 0)
  const how = calls.slice(0, at + 1).map(({ name }) => name)
  const rest = calls.slice(at + 1)
  const matcher = rest.pop()
  const not = rest.length === 1 && rest[0]!.name === 'not'
  if (matcher === undefined || (rest.length > 0 && !not)) throw new Unsaid()
  if (how.join('.') !== 'expect' && how.join('.') !== 'expect.soft') throw new Unsaid()
  const target = chain(calls[at]!.args[0])
  if (target[0]!.name === 'screen') {
    return ofElement(element(target, names), matcher, not, names, read)
  }
  const [net, requests] = target
  if (net!.name !== 'net' || requests === undefined || target.length !== 2) throw new Unsaid()
  const filter = value(requests.args[0])
  if (requests.name === 'request') {
    return ofRequest(requestOf(filter, names), matcher, not)
  }
  const { key, host, body, query, unmatched, since, ...other } = (filter ?? {}) as RequestFilter
  if (Object.keys(other).length > 0) throw new Unsaid()
  // What narrows the requests: left out, the sentence would claim more than the code
  const only = [
    ...(host === undefined ? [] : [`发往 ${host}`]),
    ...(body === undefined ? [] : [`内容有 ${listed(body)}`]),
    ...(query === undefined ? [] : [`参数有 ${listed(query)}`]),
    ...(unmatched ? ['没有规则和录制应答'] : []),
    ...(since === undefined ? [] : [`在第 ${since} 个请求之后`]),
  ]
  const it = key === undefined ? '请求' : requestOf(key, names)
  return ofRequests(only.length === 0 ? it : `${it}（${only.join('，')}）`, matcher, not)
}

/** A line's code as a sentence, null where there is none for it. `read` is what its matcher read */
export function say(code: string, names: Names, read = ''): string | null {
  try {
    const calls = chain(parseExpression(code))
    const [root, next] = calls
    switch (root!.name) {
      case 'screen':
        return onScreen(calls, names)
      case 'app':
        return calls.length === 2 ? ofApp(next!) : null
      case 'device':
        return next?.name === 'settings'
          ? `改系统设置：${fields(value(next.args[0])).join('、')}`
          : null
      case 'agent':
        return next?.name === 'act' ? `AI 操作：${value(next.args[0])}` : null
      case 'expect':
        return next?.name === 'ai'
          ? `AI 判断：${value(next.args[0])}`
          : expected(calls, names, read)
      default:
        return null
    }
  } catch (error) {
    // Babel's, for a line that is no code
    if (error instanceof Unsaid || error instanceof SyntaxError) return null
    throw error
  }
}

/** The states a matcher reads, toBeVisible() say */
const STATES: Record<string, string> = {
  visible: '看得到',
  hidden: '看不到',
  enabled: '可用',
  disabled: '不可用',
  checked: '勾上了',
  unchecked: '没有勾上',
  selected: '选中了',
  unselected: '没有选中',
  focused: '焦点在上面',
  unfocused: '焦点不在上面',
}

/** What a failed matcher read, from the line under it: readLine() in evidence.ts writes it, and
 *  aiLine() what a judge said, whose reason it is */
function insteadOf(code: string, said: string | null, detail: string): string | null {
  const [, reason] = /^\w+ \([^)]*\): (.*); evidence /.exec(detail) ?? []
  if (reason !== undefined) return reason
  const [, actual] =
    /^actual ("(?:[^"\\]|\\.)*"|.*?)(?:, request seq \d+)?(?:, node .*)?$/.exec(detail) ?? []
  if (actual === undefined) return null
  if (actual === 'null') return '没有找到'
  if (!actual.startsWith('"')) return actual
  const text = String(value(parseExpression(actual)))
  // A text may read as a state does
  if (/\)\.(toHave(Text|Value|Attribute|Header)|toContainText)\(/.test(code)) return quoted(text)
  if (/^(un)?checked$/.test(text) && /是[开关]的$/.test(said ?? '')) {
    return text === 'checked' ? '是开的' : '是关的'
  }
  return STATES[text] ?? text
}

/** Lines of action.log as line() in evidence.ts writes them: when it started, how long it took, how
 *  it went and the code, a failure's with its name after it; an interrupt; what a matcher read */
const ACTION = /^ *\+[\d.]+s +([\d.]+)s {2}(ok|failed) +(.*)$/
const INTERRUPT = /^ *\+[\d.]+s +interrupt (.*)$/
const DETAIL = /^ {29}(.*)$/

/** What a step did, from its action.log */
export function actionsOf(log: string, names: Names): Action[] {
  const actions: Action[] = []
  for (const line of log.split('\n')) {
    const [, interrupt] = INTERRUPT.exec(line) ?? []
    if (interrupt !== undefined) {
      const none = { code: null, ms: null, error: null, instead: null, detail: null }
      actions.push({ kind: 'interrupt', said: interrupt, ...none })
      continue
    }
    const [, took, how, rest] = ACTION.exec(line) ?? []
    if (rest !== undefined) {
      const [, code = rest, error = null] = (how === 'failed' && /^(.*) {2}(\S+)$/.exec(rest)) || []
      const ms = Math.round(Number(took) * 1_000)
      const kind = code.startsWith('expect') ? 'expect' : 'act'
      actions.push({ kind, said: null, code, ms, error, instead: null, detail: null })
      continue
    }
    const [, detail] = DETAIL.exec(line) ?? []
    const last = actions.at(-1)
    if (detail !== undefined && last !== undefined) last.detail = detail
  }
  return actions.map((action) => {
    const { kind, code, error, detail } = action
    if (code === null) return action
    const said = say(code, names, detail ?? '')
    const failed = kind === 'expect' && error !== null && detail !== null
    return { ...action, said, instead: failed ? insteadOf(code, said, detail) : null }
  })
}
