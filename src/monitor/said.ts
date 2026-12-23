// What a step did, in words (monitor-actions-said): each line of its action.log as a sentence, made
// by rule from the code the line has, so that the same line always reads the same and nothing is
// asked of an AI. An element goes by the name names.json gives its testID, else by the testID. The
// sentences are English, or Chinese where the page is: a name is as names.json writes it.
import { parseExpression } from '@babel/parser'
import type { Node } from '@babel/types'
import { L, type Lang, of } from '../lang.ts'
import type { Exchange, RequestFilter } from '../net.ts'

/** What names.json gives: an element's name by its testID, a request's by its key */
export type Names = Record<string, string>

/** A line of action.log, as the page shows it, or a mock's answer, from net.jsonl */
export interface Action {
  /** What was done, what was expected, an interrupt handled, or a request a mock answered */
  kind: 'act' | 'expect' | 'interrupt' | 'mock'
  /** The sentence, an interrupt's its name: null where there is none for the code, which the page
   *  shows in its place */
  said: string | null
  /** null for an interrupt handled; a mock's is the key of its rule */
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

const ROLES: Record<string, [en: string, zh: string]> = {
  button: ['button', '按钮'],
  textfield: ['text field', '输入框'],
  text: ['text', '文字'],
  image: ['image', '图片'],
  switch: ['switch', '开关'],
  checkbox: ['checkbox', '复选框'],
  radio: ['radio button', '单选框'],
  slider: ['slider', '滑块'],
  progressbar: ['progress bar', '进度条'],
  alert: ['alert', '弹窗'],
  combobox: ['combo box', '下拉框'],
  list: ['list', '列表'],
  listitem: ['list item', '列表项'],
  tab: ['tab', '标签'],
  link: ['link', '链接'],
  header: ['header', '标题'],
}

const quoted = (text: unknown, lang: Lang): string => L(lang, `"${text}"`, `「${text}」`)

/** An element found by a text: the text, or what matches a pattern */
const byText = (text: unknown, lang: Lang): string =>
  text instanceof RegExp
    ? L(lang, `the text matching ${text}`, words('匹配', String(text), '的文字'))
    : quoted(text, lang)

/** 1st, 2nd, 3rd, 11th, 21st */
function ordinal(n: number): string {
  const last = n % 100 >= 11 && n % 100 <= 13 ? 0 : n % 10
  return `${n}${last === 1 ? 'st' : last === 2 ? 'nd' : last === 3 ? 'rd' : 'th'}`
}

/** An element without its article, to be one of several: the first switch */
const bare = (it: string): string => it.replace(/^the /, '')

/** The element a chain finds, without `screen` */
function element(calls: Call[], names: Names, lang: Lang): string {
  /** What it is within, the outermost first, and it */
  const within: string[] = []
  let it = ''
  const next = (found: string) => {
    if (it !== '') within.push(it)
    it = found
  }
  for (const { name, args } of calls) {
    const first = () => value(args[0])
    if (name === 'screen') continue
    else if (name === 'getByTestId') next(nameOf(names, first()) ?? String(first()))
    else if (name === 'getByText' || name === 'getByLabel') next(byText(first(), lang))
    else if (name === 'getByPlaceholder') {
      const hint = quoted(first(), lang)
      next(L(lang, `the field with placeholder ${hint}`, words('提示为', hint, '的输入框')))
    } else if (name === 'getByRole') {
      const role = of(ROLES, first(), lang) ?? String(first())
      const called = (value(args[1]) as { name?: unknown } | undefined)?.name
      if (lang === 'zh') next(called === undefined ? role : words(byText(called, lang), role))
      else if (called === undefined) next(`the ${role}`)
      else if (called instanceof RegExp) next(`the ${role} matching ${called}`)
      else next(`the ${quoted(called, lang)} ${role}`)
    } else if (name === 'first') it = L(lang, `the first ${bare(it)}`, words('第', '1', '个', it))
    else if (name === 'last') it = L(lang, `the last ${bare(it)}`, words('最后一个', it))
    else if (name === 'nth') {
      const n = Number(first()) + 1
      it = L(lang, `the ${ordinal(n)} ${bare(it)}`, words('第', String(n), '个', it))
    } else if (name === 'or') {
      const other = element(chain(args[0]), names, lang)
      it = L(lang, `${it} or ${other}`, words(it, '或', other))
    } else if (name === 'filter') {
      const has = having(args[0], names, lang)
      it = L(lang, `${it} with ${has}`, words('含', has, '的', it))
    } else throw new Unsaid()
  }
  if (it === '') throw new Unsaid()
  if (within.length === 0) return it
  return lang === 'zh'
    ? words(...within.flatMap((outer) => [outer, '里的']), it)
    : [it, ...within.reverse()].join(' in ')
}

/** What filter() asks for: a text, or an element */
function having(node: Node | undefined, names: Names, lang: Lang): string {
  if (node?.type !== 'ObjectExpression') throw new Unsaid()
  return node.properties
    .map((field) => {
      if (field.type !== 'ObjectProperty' || field.key.type !== 'Identifier') throw new Unsaid()
      return field.key.name === 'has'
        ? element(chain(field.value), names, lang)
        : byText(value(field.value), lang)
    })
    .join(L(lang, ' and ', '和'))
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
function listed(object: unknown, lang: Lang): string {
  const all = fields(object)
  if (all.length === 0) throw new Unsaid()
  return all.join(L(lang, ', ', '、'))
}

/** A request by the name its key has, else by its method and path: the host is in the code */
function requestOf(key: unknown, names: Names, lang: Lang): string {
  const name = nameOf(names, key)
  if (name !== undefined) return quoted(name, lang)
  const [, method, path] = /^([A-Z*]+):[^/]*(\/.*)$/.exec(String(key)) ?? []
  const it = method === undefined ? String(key) : `${method} ${path}`
  return L(lang, it, words('请求', it))
}

const DIRECTIONS: Record<string, [en: string, zh: string]> = {
  up: ['up', '上'],
  down: ['down', '下'],
  left: ['left', '左'],
  right: ['right', '右'],
}
const BUTTONS: Record<string, [en: string, zh: string]> = {
  BACK: ['Back', '返回键'],
  HOME: ['Home', '主屏幕键'],
  ENTER: ['Enter', '回车键'],
  VOLUME_UP: ['Volume Up', '音量加键'],
  VOLUME_DOWN: ['Volume Down', '音量减键'],
}

/** Where on the element a tap goes: '' for its middle; in Chinese what follows the element */
function place({ x, y }: { x: number; y: number }, lang: Lang): string {
  if (lang === 'zh') {
    const across = x < 1 / 3 ? '左' : x > 2 / 3 ? '右' : ''
    const down = y < 1 / 3 ? '上' : y > 2 / 3 ? '下' : ''
    if (across !== '' && down !== '') return `的${across}${down}角`
    return across !== '' ? `的${across}侧` : down !== '' ? `的${down}方` : ''
  }
  const across = x < 1 / 3 ? 'left' : x > 2 / 3 ? 'right' : ''
  const down = y < 1 / 3 ? 'top' : y > 2 / 3 ? 'bottom' : ''
  if (across !== '' && down !== '') return `${down}-${across} corner`
  return across !== '' ? `${across} side` : down
}

/** An action on the screen or on an element of it */
function onScreen(calls: Call[], names: Names, lang: Lang): string {
  const { name, args } = calls.at(-1)!
  const target = calls.slice(1, -1)
  const first = value(args[0])
  if (name === 'pressButton') {
    const button = of(BUTTONS, first, lang) ?? String(first)
    return L(lang, `Press ${button}`, words('按', button))
  }
  if (name === 'swipe') {
    const on = target.length === 0 ? L(lang, 'the screen', '屏幕') : element(target, names, lang)
    const towards = of(DIRECTIONS, first, lang)
    return L(lang, `Swipe ${towards ?? first} on ${on}`, words('在', on, '上', `向${towards}滑`))
  }
  const it = element(target, names, lang)
  switch (name) {
    case 'tap': {
      const { times = 1, position } = (first ?? {}) as {
        times?: number
        position?: { x: number; y: number }
      }
      const where = position === undefined ? '' : place(position, lang)
      const at = L(lang, where === '' ? it : `the ${where} of ${it}`, words(it, where))
      if (times === 1) return L(lang, `Tap ${at}`, words('点击', at))
      return times === 2
        ? L(lang, `Double-tap ${at}`, words('双击', at))
        : L(lang, `Tap ${at} ${times} times`, words('连续点击', at, String(times), '次'))
    }
    case 'longPress':
      return L(lang, `Long-press ${it}`, words('长按', it))
    case 'fill': {
      const text = quoted(first, lang)
      return L(lang, `Type ${text} into ${it}`, words('在', it, '里输入', text))
    }
    case 'clear':
      return L(lang, `Clear ${it}`, words('清空', it))
    case 'scrollIntoView':
      return L(lang, `Scroll to ${it}`, words('滚动到能看到', it))
    case 'screenshot':
      return L(lang, `Screenshot ${it}`, words('截图', it))
    default:
      throw new Unsaid()
  }
}

/** A call of the App's */
function ofApp({ name, args }: Call, lang: Lang): string {
  const first = value(args[0])
  switch (name) {
    case 'launch': {
      const { snapshot, resume } = (first ?? {}) as { snapshot?: string; resume?: boolean }
      if (resume) return L(lang, 'Bring the App back to the foreground', '把 App 切回前台')
      return snapshot === undefined
        ? L(lang, 'Cold-start the App', '冷启动 App')
        : L(
            lang,
            `Cold-start the App from snapshot ${snapshot}`,
            words('用快照', snapshot, '冷启动 App'),
          )
    }
    case 'terminate':
      return L(lang, 'Stop the App', '停止 App')
    case 'deeplink':
      return L(lang, `Open link ${first}`, words('打开链接', String(first)))
    case 'snapshot':
      return L(
        lang,
        `Save the App's data as snapshot ${first}`,
        words('把 App 的数据存成快照', String(first)),
      )
    case 'grantPermissions': {
      const perms = (first as string[]).map((perm) => perm.replace(/^android\.permission\./, ''))
      return L(
        lang,
        `Grant the App permissions: ${perms.join(', ')}`,
        `授予 App 权限：${perms.join('、')}`,
      )
    }
    default:
      throw new Unsaid()
  }
}

/** A text a matcher compares with: is "Row A", is not "Row A", matches /^Row/; 是「Row A」 */
const is = (text: unknown, not: boolean, lang: Lang): string =>
  text instanceof RegExp
    ? L(
        lang,
        `${not ? 'does not match' : 'matches'} ${text}`,
        words(not ? '不匹配' : '匹配', String(text)),
      )
    : L(lang, `${not ? 'is not' : 'is'} `, not ? '不是' : '是') + quoted(text, lang)

const SIDES: Record<string, [en: string, zh: string]> = {
  toBeAbove: ['above', '上面'],
  toBeBelow: ['below', '下面'],
  toBeLeftOf: ['left of', '左边'],
  toBeRightOf: ['right of', '右边'],
  toBeInside: ['inside', '里面'],
}

/** What a matcher on an element expects. `read`, what it read, tells a switch from a checkbox */
function ofElement(
  it: string,
  { name, args }: Call,
  not: boolean,
  names: Names,
  read: string,
  lang: Lang,
): string {
  const first = () => value(args[0])
  const side = of(SIDES, name, lang)
  if (side !== undefined) {
    const other = element(chain(args[0]), names, lang)
    return L(
      lang,
      `${it} is ${not ? 'not ' : ''}${side} ${other}`,
      words(it, not ? '不在' : '在', other, side),
    )
  }
  switch (name) {
    case 'toBeVisible':
      return L(lang, `${it} is ${not ? 'not ' : ''}visible`, words(not ? '看不到' : '能看到', it))
    case 'toBeHidden':
      return L(lang, `${it} is ${not ? '' : 'not '}visible`, words(not ? '能看到' : '看不到', it))
    case 'toHaveText':
      return L(
        lang,
        `The text of ${it} ${is(first(), not, lang)}`,
        words(it, '的文字', is(first(), not, lang)),
      )
    case 'toContainText': {
      const text = first()
      if (text instanceof RegExp) {
        return L(
          lang,
          `The text of ${it} ${is(text, not, lang)}`,
          words(it, '的文字', is(text, not, lang)),
        )
      }
      return L(
        lang,
        `The text of ${it} ${not ? 'does not contain' : 'contains'} ${quoted(text, lang)}`,
        words(it, '的文字', not ? '不包含' : '包含', quoted(text, lang)),
      )
    }
    case 'toHaveValue':
      return L(
        lang,
        `The value of ${it} ${is(first(), not, lang)}`,
        words(it, '的值', is(first(), not, lang)),
      )
    case 'toHaveCount': {
      const count = String(first())
      if (lang !== 'zh') return `The count of ${it} is ${not ? 'not ' : ''}${count}`
      return not ? words(it, '的个数不是', count) : words(it, '有', count, '个')
    }
    case 'toBeEnabled':
      return L(lang, `${it} is ${not ? 'disabled' : 'enabled'}`, words(it, not ? '不可用' : '可用'))
    case 'toBeDisabled':
      return L(lang, `${it} is ${not ? 'enabled' : 'disabled'}`, words(it, not ? '可用' : '不可用'))
    case 'toBeChecked':
      // A switch, by its name in either language or by what was read, is on or off
      if (
        it.endsWith('开关') ||
        (lang !== 'zh' && /\bswitch$/i.test(it)) ||
        /\bnode #\S+ (switch|toggle)/i.test(read)
      ) {
        return L(lang, `${it} is ${not ? 'off' : 'on'}`, words(it, not ? '是关的' : '是开的'))
      }
      return L(
        lang,
        `${it} is ${not ? 'not checked' : 'checked'}`,
        words(it, not ? '没有勾上' : '是勾上的'),
      )
    case 'toBeSelected':
      return L(
        lang,
        `${it} is ${not ? 'not selected' : 'selected'}`,
        words(it, not ? '没有选中' : '是选中的'),
      )
    case 'toBeFocused':
      return L(
        lang,
        `Focus is ${not ? 'not ' : ''}on ${it}`,
        words(not ? '焦点不在' : '焦点在', it, '上'),
      )
    case 'toHaveAttribute': {
      const attribute = String(first())
      const what = is(value(args[1]), not, lang)
      return L(
        lang,
        `The ${attribute} attribute of ${it} ${what}`,
        words(it, '的', attribute, '属性', what),
      )
    }
    case 'toHaveSize': {
      const { minWidth, minHeight } = first() as { minWidth?: number; minHeight?: number }
      const least = [
        ...(minWidth === undefined ? [] : [L(lang, `width ${minWidth}`, `宽 ${minWidth}`)]),
        ...(minHeight === undefined ? [] : [L(lang, `height ${minHeight}`, `高 ${minHeight}`)]),
      ]
      return L(
        lang,
        `${it} is ${not ? 'not ' : ''}at least ${least.join(', ')}`,
        words(it, not ? '没有达到' : '至少', least.join('、')),
      )
    }
    case 'toHaveTexts': {
      const texts = (first() as string[]).map((text) => quoted(text, lang))
      return L(
        lang,
        `The items in ${it} read ${texts.join(', ')} in order`,
        words(it, '里各项的文字依次是', texts.join('')),
      )
    }
    default:
      throw new Unsaid()
  }
}

/** What a matcher on net.request() expects */
function ofRequest(it: string, { name, args }: Call, not: boolean, lang: Lang): string {
  const first = value(args[0])
  switch (name) {
    case 'toHaveStatus':
      return L(
        lang,
        `The status of ${it} is ${not ? 'not ' : ''}${first}`,
        words(it, not ? '的返回状态不是' : '的返回状态是', String(first)),
      )
    case 'toHaveJson':
      return L(
        lang,
        `The body of ${it} ${not ? 'does not have' : 'has'} ${listed(first, lang)}`,
        words(it, not ? '的内容没有' : '的内容有', listed(first, lang)),
      )
    case 'toHaveHeader': {
      const header = String(first)
      const what = is(value(args[1]), not, lang)
      return L(lang, `The ${header} header of ${it} ${what}`, words(it, '的', header, '头', what))
    }
    case 'toHaveQuery': {
      const query = Object.entries(first as object).map(([key, field]) =>
        field === null ? L(lang, `no ${key}`, `没有 ${key}`) : `${key}=${field}`,
      )
      return L(
        lang,
        `The query of ${it} is ${not ? 'not ' : ''}${query.join(', ')}`,
        words(it, not ? '的参数不是' : '的参数是', query.join('、')),
      )
    }
    default:
      throw new Unsaid()
  }
}

/** What a matcher on net.requests() expects: of requests with no key, `some`, said as several */
function ofRequests(it: string, { name, args }: Call, not: boolean, lang: Lang, some: boolean) {
  const first = value(args[0])
  if (name === 'toHaveItem') {
    return L(
      lang,
      `${it} includes ${not ? 'none' : 'one'} with ${listed(first, lang)}`,
      words(it, not ? '里没有' : '里有一条', listed(first, lang)),
    )
  }
  if (name !== 'toHaveLength' && name !== 'toHaveCount') throw new Unsaid()
  const { min, max } = (name === 'toHaveLength' ? { min: first, max: first } : first) as {
    min?: number
    max?: number
  }
  if (lang !== 'zh') {
    const was = some ? 'were' : 'was'
    if (max === 0) return `${it} ${was} ${not ? '' : 'not '}sent`
    const counted = (n: number | undefined) => `${n} time${n === 1 ? '' : 's'}`
    const times =
      min === max
        ? counted(min)
        : min === undefined
          ? `at most ${counted(max)}`
          : max === undefined
            ? `at least ${counted(min)}`
            : `${min} to ${counted(max)}`
    return `${it} ${was} ${not ? 'not ' : ''}sent ${times}`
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
function expected(calls: Call[], names: Names, read: string, lang: Lang): string {
  const at = calls.findIndex(({ args }) => args.length > 0)
  const how = calls.slice(0, at + 1).map(({ name }) => name)
  const rest = calls.slice(at + 1)
  const matcher = rest.pop()
  const not = rest.length === 1 && rest[0]!.name === 'not'
  if (matcher === undefined || (rest.length > 0 && !not)) throw new Unsaid()
  if (how.join('.') !== 'expect' && how.join('.') !== 'expect.soft') throw new Unsaid()
  const target = chain(calls[at]!.args[0])
  if (target[0]!.name === 'screen') {
    return ofElement(element(target, names, lang), matcher, not, names, read, lang)
  }
  const [net, requests] = target
  if (net!.name !== 'net' || requests === undefined || target.length !== 2) throw new Unsaid()
  const filter = value(requests.args[0])
  if (requests.name === 'request') {
    return ofRequest(requestOf(filter, names, lang), matcher, not, lang)
  }
  const { key, host, body, query, unmatched, since, ...other } = (filter ?? {}) as RequestFilter
  if (Object.keys(other).length > 0) throw new Unsaid()
  // What narrows the requests: left out, the sentence would claim more than the code
  const only = [
    ...(host === undefined ? [] : [L(lang, `to ${host}`, `发往 ${host}`)]),
    ...(body === undefined
      ? []
      : [L(lang, `body has ${listed(body, lang)}`, `内容有 ${listed(body, lang)}`)]),
    ...(query === undefined
      ? []
      : [L(lang, `query has ${listed(query, lang)}`, `参数有 ${listed(query, lang)}`)]),
    ...(unmatched ? [L(lang, 'answered by no rule or recording', '没有规则和录制应答')] : []),
    ...(since === undefined ? [] : [L(lang, `after request ${since}`, `在第 ${since} 个请求之后`)]),
  ]
  const it = key === undefined ? L(lang, 'Requests', '请求') : requestOf(key, names, lang)
  const narrowed =
    only.length === 0 ? it : L(lang, `${it} (${only.join(', ')})`, `${it}（${only.join('，')}）`)
  return ofRequests(narrowed, matcher, not, lang, key === undefined)
}

/** A line's code as a sentence, null where there is none for it. `read` is what its matcher read */
export function say(code: string, names: Names, lang: Lang = 'en', read = ''): string | null {
  try {
    const calls = chain(parseExpression(code))
    const [root, next] = calls
    switch (root!.name) {
      case 'screen':
        return onScreen(calls, names, lang)
      case 'app':
        return calls.length === 2 ? ofApp(next!, lang) : null
      case 'device':
        return next?.name === 'settings'
          ? L(lang, 'Change system settings: ', '改系统设置：') +
              fields(value(next.args[0])).join(L(lang, ', ', '、'))
          : null
      case 'agent': {
        if (next?.name !== 'act') return null
        const asked = value(next.args[0])
        return L(lang, `AI action: ${asked}`, `AI 操作：${asked}`)
      }
      case 'expect': {
        if (next?.name === 'ai') {
          const asked = value(next.args[0])
          return L(lang, `AI check: ${asked}`, `AI 判断：${asked}`)
        }
        // An element of the sentence's own, the switch, begins it with a capital
        const said = expected(calls, names, read, lang)
        return lang === 'zh' ? said : said.replace(/^the /, 'The ')
      }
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
const STATES: Record<string, [en: string, zh: string]> = {
  visible: ['visible', '看得到'],
  hidden: ['not visible', '看不到'],
  enabled: ['enabled', '可用'],
  disabled: ['disabled', '不可用'],
  checked: ['checked', '勾上了'],
  unchecked: ['not checked', '没有勾上'],
  selected: ['selected', '选中了'],
  unselected: ['not selected', '没有选中'],
  focused: ['focused', '焦点在上面'],
  unfocused: ['not focused', '焦点不在上面'],
}

/** What a failed matcher read, from the line under it: readLine() in evidence.ts writes it, and
 *  aiLine() what a judge said, whose reason it is */
function insteadOf(code: string, said: string | null, detail: string, lang: Lang): string | null {
  const [, reason] = /^\w+ \([^)]*\): (.*); evidence /.exec(detail) ?? []
  if (reason !== undefined) return reason
  const [, actual] =
    /^actual ("(?:[^"\\]|\\.)*"|.*?)(?:, request seq \d+)?(?:, node .*)?$/.exec(detail) ?? []
  if (actual === undefined) return null
  if (actual === 'null') return L(lang, 'not found', '没有找到')
  if (!actual.startsWith('"')) return actual
  const text = String(value(parseExpression(actual)))
  // A text may read as a state does
  if (/\)\.(toHave(Text|Value|Attribute|Header)|toContainText)\(/.test(code)) {
    return quoted(text, lang)
  }
  const switched = lang === 'zh' ? /是[开关]的$/ : / is (on|off)$/
  if (/^(un)?checked$/.test(text) && switched.test(said ?? '')) {
    const on = text === 'checked'
    return on ? L(lang, 'on', '是开的') : L(lang, 'off', '是关的')
  }
  return of(STATES, text, lang) ?? text
}

/** Lines of action.log as line() in evidence.ts writes them: when it started, how long it took, how
 *  it went and the code, a failure's with its name after it; an interrupt; what a matcher read */
const ACTION = /^ *\+[\d.]+s +([\d.]+)s {2}(ok|failed) +(.*)$/
const INTERRUPT = /^ *\+[\d.]+s +interrupt (.*)$/
const DETAIL = /^ {29}(.*)$/

/** What a step did, from its action.log, in the language asked for */
export function actionsOf(log: string, names: Names, lang: Lang = 'en'): Action[] {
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
    const said = say(code, names, lang, detail ?? '')
    const failed = kind === 'expect' && error !== null && detail !== null
    return { ...action, said, instead: failed ? insteadOf(code, said, detail, lang) : null }
  })
}

/** The requests of a step that a mock answered in the server's place, from its net.jsonl: one line
 *  for those of one endpoint that got the same status */
export function mockedOf(net: string, names: Names, lang: Lang = 'en'): Action[] {
  const times = new Map<string, { code: string; n: number }>()
  for (const line of net.split('\n')) {
    if (line === '') continue
    const { request, response, matched_by: key, mode } = JSON.parse(line) as Exchange
    // A rule can also send the request on to the server, or answer it from a recording
    if (key === null || response === null || (mode !== 'json' && mode !== 'script')) continue
    const it = requestOf(
      nameOf(names, key) === undefined ? `${request.method}:${request.host}${request.path}` : key,
      names,
      lang,
    )
    const { status } = response
    const said = L(
      lang,
      `${it} got ${status} from a mock`,
      words(it, '由模拟应答，返回', `${status}`),
    )
    times.set(said, { code: key, n: (times.get(said)?.n ?? 0) + 1 })
  }
  return [...times].map(([said, { code, n }]) => ({
    kind: 'mock',
    said: n === 1 ? said : L(lang, `${said}, ${n} times`, words(said, `，共 ${n} 次`)),
    code,
    ms: null,
    error: null,
    instead: null,
    detail: null,
  }))
}
