// The view tree as text (A§4.1): every node a line for the evidence of a failed step, and the
// outline an agent reads in a session, whose eN refs each carry a locator for their node. That
// locator is what the session echoes into the case, so it is the best one the tree allows: the
// first, in Playwright's order of preference save for a field's hint, that matches the node alone,
// judged with Mobilewright's own queryAll, as the case's locator will be matched when it runs.
import { createHash } from 'node:crypto'
import { bareTypeName, type LocatorStrategy, queryAll, ROLE_TYPE_MAP } from '@mobilewright/core'
import { escapeInvisible, literal } from './mobilewright.ts'
import type { Locator, Role, Screen, ViewNode } from './types.ts'

/** XCUITest's type bare, as Mobilewright compares types: triage reads iOS's Alert by it */
export { bareTypeName }

/** One level of a locator, a call on the screen or on the level before it, as JSON: refs.json
 *  keeps it, and rebuild() makes it the locator again */
export type LocatorLevel = (
  | { testId: string }
  | { placeholder: string }
  // A slider's or a progress bar's without its name: its value is its state, no name
  | { role: Role; name?: string }
  | { text: string }
  // By the node's type, for an executor's session alone, where nothing else locates the node
  | { type: string }
) & {
  nth?: number
}

/** `[{ testId: 'tab' }, { testId: 'badge' }]` is getByTestId('tab').getByTestId('badge') */
export type LocatorSpec = [LocatorLevel, ...LocatorLevel[]]

export interface Suggestion {
  locator: LocatorSpec
  /** As the case writes it, which describe() of the rebuilt locator returns too */
  code: string
  /** It picks its node out with nth(): nothing better matches the node alone */
  ambiguous?: true
}

export interface Outline {
  outline: string
  /** By eN */
  refs: Record<string, Suggestion>
  /** Of what the outline says, without where things are, so that an animation leaves it be */
  hash: string
}

/** The id getByTestId takes: an Android resource id without its `package:id/` */
export const shortId = (node: ViewNode): string | undefined =>
  node.identifier?.replace(/^[^:]*:id\//, '') || undefined

/** An iOS node: XCUITest's types are bare, `Button`, where Android's are classes, `a.b.Button` */
const onIos = (node: ViewNode) => !node.type.includes('.')

/** The types XCUITest has take a tap of their own, by bareTypeName (ios-engine-tree): iOS's tree
 *  says nothing of what is clickable, nor does mobilecli's raw dump, and the type is what is
 *  read the same way every time. A view an App makes tappable with a gesture, an Other or a
 *  StaticText, is not among them, as a view on Android that sets no clickable */
const IOS_TAPPABLE = new Set([
  'button',
  'cell',
  'link',
  'switch',
  'toggle',
  'slider',
  'stepper',
  'segmentedcontrol',
  'textfield',
  'securetextfield',
  'searchfield',
  'textview',
  'menuitem',
  'menubutton',
  'popupbutton',
  'checkbox',
  'radiobutton',
  'picker',
  'pickerwheel',
  'datepicker',
  'key',
  'tab',
])

/** An iOS node of a type that takes a tap, enabled or not */
const iosTappable = (node: ViewNode) => onIos(node) && IOS_TAPPABLE.has(bareTypeName(node.type))

/** mobilecli reports clickable as a boolean, Appium-style drivers as a string, as Mobilewright's
 *  isClickable reads it. On iOS, a node of a type that takes a tap, enabled */
export const clickable = (node: ViewNode) =>
  node.raw?.clickable === true ||
  node.raw?.clickable === 'true' ||
  (node.isEnabled && iosTappable(node))

/** The states a line names: only where a node is not a plain one */
const FLAGS: [string, (node: ViewNode) => boolean | undefined][] = [
  ['hidden', (node) => !node.isVisible],
  ['disabled', (node) => !node.isEnabled],
  ['clickable', clickable],
  ['checked', (node) => node.isChecked],
  ['selected', (node) => node.isSelected],
  ['focused', (node) => node.isFocused],
]

/** Text in JSON's quotes, so that a line stays one line, and with what nobody sees escaped */
const quote = (text: string) => escapeInvisible(JSON.stringify(text))

/** A node without its place. A field's hint is its placeholder */
function describe(node: ViewNode): string {
  const id = shortId(node)
  const { text, label, value, placeholder } = node
  return [
    bareTypeName(node.type),
    text && quote(text),
    label && label !== text && `label=${quote(label)}`,
    value && value !== text && `value=${quote(value)}`,
    placeholder && placeholder !== text && `placeholder=${quote(placeholder)}`,
    id && `id=${id}`,
    ...FLAGS.filter(([, on]) => on(node)).map(([flag]) => flag),
  ]
    .filter(Boolean)
    .join(' ')
}

const box = ({ bounds: { x, y, width, height } }: ViewNode) => `(${x},${y},${width},${height})`

/** What the outline lists: something to find a node by, or a tap */
const outlined = (node: ViewNode) =>
  Boolean(
    node.text || node.label || node.value || node.placeholder || shortId(node) || clickable(node),
  )

/** Anything to say beyond a type and a place */
const informative = (node: ViewNode) =>
  outlined(node) || Boolean(node.isChecked || node.isSelected || node.isFocused)

/** A leaf has a line when it can be seen, a container when it has something to say. Either way,
 *  its children have lines of their own */
const shown = (node: ViewNode) => (node.children.length === 0 ? node.isVisible : informative(node))

/** One line a node, `#n12 button "Button A" id=button_a clickable (x,y,w,h)`: numbered in preorder,
 *  indented by depth among the nodes shown */
export function toText(tree: ViewNode[]): string {
  const lines: string[] = []
  const visit = (node: ViewNode, depth: number): void => {
    const own = shown(node)
    if (own) lines.push(`${'  '.repeat(depth)}#n${lines.length + 1} ${describe(node)} ${box(node)}`)
    for (const child of node.children) visit(child, own ? depth + 1 : depth)
  }
  for (const root of tree) visit(root, 0)
  return lines.join('\n')
}

/** A node's line, as lineOf() finds it */
export interface NodeLine {
  line: string
  /** false for the line of the nearest ancestor toText() writes, the node having none */
  own: boolean
}

/** The line toText() writes for the node, `#n12 textview "Tab two" id=heading_text (…)`, without its
 *  indent; for a node toText() leaves out, its nearest ancestor's that it writes, `own` false.
 *  Undefined for a node that is not in the tree, or that no line stands for */
export function lineOf(tree: ViewNode[], target: ViewNode): NodeLine | undefined {
  let n = 0
  const visit = (node: ViewNode, above: string | undefined): NodeLine | undefined => {
    const own = shown(node)
    const line = own ? `#n${(n += 1)} ${describe(node)} ${box(node)}` : above
    if (node === target) return line === undefined ? undefined : { line, own }
    for (const child of node.children) {
      const found = visit(child, line)
      if (found !== undefined) return found
    }
    return undefined
  }
  for (const root of tree) {
    const found = visit(root, undefined)
    if (found !== undefined) return found
  }
  return undefined
}

/** Whether a node is a text field, as Mobilewright's textfield role reads its type */
export const isTextField = (node: ViewNode): boolean =>
  (ROLE_TYPE_MAP.textfield as readonly string[]).includes(bareTypeName(node.type))

/** A node's own text, as getText() and the text matchers read it: its text, else its label, else
 *  its value. A text field's is what was typed into it, its value on iOS, where its label is the
 *  name that labels it (Name, not what was typed) */
export const ownText = (node: ViewNode): string =>
  isTextField(node)
    ? (node.text ?? node.value ?? '')
    : (node.text ?? node.label ?? node.value ?? '')

/** Whether a node has the role, as Mobilewright's getByRole() matches it: a clickable Compose
 *  view is a button, say */
export const hasRole = (node: ViewNode, role: Role): boolean =>
  queryAll([node], { kind: 'role', value: role }).includes(node)

/** The roles a name says something about, in Mobilewright's order. A text's name is its text,
 *  which getByText finds as well and reads better: Playwright's advice is role locators for
 *  controls, and text locators for text */
const NAMED_ROLES = (Object.keys(ROLE_TYPE_MAP) as Role[]).filter((role) => role !== 'text')

/** The roles whose value is their state, a slider's place say, which a name they lack does not
 *  stand in for */
const STATE_ROLES: Role[] = ['slider', 'progressbar']

/** The roles that take their name from their content, the text inside a Compose button
 *  (query-engine.js, which does not export it) */
const CONTENT_NAMED = new Set<Role>([
  'button',
  'link',
  'tab',
  'header',
  'switch',
  'checkbox',
  'radio',
])

/** Mobilewright's name from content: a node's own label or text, else its children's */
const contentName = (node: ViewNode): string => node.label || node.text || childNames(node)

const childNames = (node: ViewNode) =>
  node.children
    .map(contentName)
    .filter((name) => name !== '')
    .join(' ')

/** The name getByRole(role, { name }) compares, as Mobilewright reads it. A text field without a
 *  label is labelled by its children, where Compose keeps its floating label */
export function roleName(node: ViewNode, role: Role): string {
  if (CONTENT_NAMED.has(role)) return contentName(node)
  const label = node.label || role !== 'textfield' ? node.label : childNames(node) || undefined
  return label ?? node.text ?? ''
}

/** A level as the strategy Mobilewright's call makes of it, and as the call */
function call(level: LocatorLevel): { strategy: LocatorStrategy; code: string } {
  if ('testId' in level) {
    return {
      strategy: { kind: 'testId', value: level.testId },
      code: `getByTestId(${literal(level.testId)})`,
    }
  }
  if ('placeholder' in level) {
    return {
      strategy: { kind: 'placeholder', value: level.placeholder, exact: true },
      code: `getByPlaceholder(${literal(level.placeholder)}, ${literal({ exact: true })})`,
    }
  }
  if ('role' in level) {
    return {
      strategy: { kind: 'role', value: level.role, name: level.name },
      code:
        level.name === undefined
          ? `getByRole(${literal(level.role)})`
          : `getByRole(${literal(level.role)}, ${literal({ name: level.name })})`,
    }
  }
  if ('type' in level) {
    return {
      strategy: { kind: 'type', value: level.type },
      code: `getByType(${literal(level.type)})`,
    }
  }
  return {
    strategy: { kind: 'text', value: level.text, exact: true },
    code: `getByText(${literal(level.text)}, ${literal({ exact: true })})`,
  }
}

/** Whether a strategy ends in a match by text or by label, getByText or getByLabel, on the screen
 *  or chained from another locator */
const byText = (strategy: LocatorStrategy): boolean =>
  strategy.kind === 'text' ||
  strategy.kind === 'label' ||
  (strategy.kind === 'chain' && byText(strategy.child))

/** Whether a node holds one of the nodes, below itself */
const holds = (node: ViewNode, nodes: Set<ViewNode>): boolean =>
  node.children.some((child) => nodes.has(child) || holds(child, nodes))

/**
 * What a strategy matches in a tree, as turtle counts: each node once, in Mobilewright's order, and
 * by text or by label the innermost alone, a node that holds another match left out (ios-engine-
 * tree). An iOS row is a Button labelled as the StaticText inside it, and Mobilewright matches
 * both; Playwright's getByText finds the smallest element with the text, and a tap of the text
 * lands within the row. Two matches apart, neither inside the other, are both still there
 */
export function found(tree: ViewNode[], strategy: LocatorStrategy): ViewNode[] {
  const nodes = [...new Set(queryAll(tree, strategy))]
  if (!byText(strategy)) return nodes
  const all = new Set(nodes)
  return nodes.filter((node) => !holds(node, all))
}

/** As Mobilewright's screen and locators build it from the same calls */
const strategyOf = (locator: LocatorSpec) =>
  locator.reduce<LocatorStrategy>(
    (parent, level) => {
      const chain: LocatorStrategy = { kind: 'chain', parent, child: call(level).strategy }
      return level.nth === undefined ? chain : { kind: 'nth', parent: chain, index: level.nth }
    },
    { kind: 'root' },
  )

/** As the façade's describe() writes it */
const codeOf = (locator: LocatorSpec) =>
  locator
    .map((level) => {
      const { code } = call(level)
      return level.nth === undefined ? code : `${code}.nth(${level.nth})`
    })
    .join('.')

/** The ids of the nodes under a node */
function idsUnder(node: ViewNode, ids = new Set<string>()): Set<string> {
  for (const child of node.children) {
    const id = shortId(child)
    if (id !== undefined) ids.add(id)
    idsUnder(child, ids)
  }
  return ids
}

/** A locator to try: the node's own level, on the screen or under the id of an ancestor */
interface Candidate {
  anchor?: string
  own: LocatorLevel
}

const specOf = ({ anchor, own }: Candidate): LocatorSpec =>
  anchor === undefined ? [own] : [{ testId: anchor }, own]

/**
 * The locator for a node, given its ancestors, nearest first: the first of these that matches it
 * alone in the whole tree. Its id; its id under the nearest ancestor whose id is unique; a field's
 * hint; its role and name; its text; its text under that ancestor. Ids come first, chained ones
 * too, as in the scores of Playwright's codegen: under a tab, the badge's id holds when its count
 * changes, and the count is unique on the screen more often than not. When that ancestor is one
 * of a group, the chain comes before the bare id: the id is unique only while the badge is on one
 * tab alone. The hint comes before the role and name, where Playwright's codegen has it after:
 * Mobilewright names a field without a label by its own text, what was typed into it, which
 * changes as the case fills it in, and the hint does not. With none unique, the first that
 * matches it, made to pick it with nth(), and ambiguous. With no id, text, hint or name, none: an
 * agent gets no tap by coordinates, and reports the missing testID.
 */
function suggester(
  tree: ViewNode[],
  { positional = false }: { positional?: boolean } = {},
): (node: ViewNode, ancestors: ViewNode[]) => Suggestion | undefined {
  const roles = new Map<ViewNode, Role[]>()
  for (const role of NAMED_ROLES) {
    for (const node of queryAll(tree, { kind: 'role', value: role })) {
      roles.set(node, [...(roles.get(node) ?? []), role])
    }
  }
  const known = new Map<string, ViewNode[]>()
  const matches = (locator: LocatorSpec): ViewNode[] => {
    const key = JSON.stringify(locator)
    const already = known.get(key)
    if (already !== undefined) return already
    const nodes = found(tree, strategyOf(locator))
    known.set(key, nodes)
    return nodes
  }
  const alone = (locator: LocatorSpec, node: ViewNode) => {
    const nodes = matches(locator)
    return nodes.length === 1 && nodes[0] === node
  }
  /** The id of the nearest ancestor that its id finds alone, and whether that ancestor is one of a
   *  group: siblings of its type with ids of their own, which hold an id it holds too. That is one
   *  structure repeated, a tab bar's tabs each with an icon and a title, where rows that only look
   *  alike hold ids of their own */
  const anchorOf = (ancestors: ViewNode[]) => {
    for (const [index, ancestor] of ancestors.entries()) {
      const id = shortId(ancestor)
      if (id === undefined || !alone([{ testId: id }], ancestor)) continue
      const siblings = ancestors[index + 1]?.children ?? tree
      const inside = idsUnder(ancestor)
      const grouped = siblings.some(
        (sibling) =>
          sibling !== ancestor &&
          sibling.type === ancestor.type &&
          shortId(sibling) !== undefined &&
          [...idsUnder(sibling)].some((under) => inside.has(under)),
      )
      return { id, grouped }
    }
    return undefined
  }

  return (node, ancestors) => {
    const id = shortId(node)
    const stateful = STATE_ROLES.filter((role) => roles.get(node)?.includes(role))
    // A slider's value is where it is now, as text: a ref by it finds nothing once it moves
    const text = node.text ?? node.label ?? (stateful.length > 0 ? undefined : node.value)
    const anchor = anchorOf(ancestors)
    const candidates: Candidate[] = []
    if (id !== undefined) {
      const own = { testId: id }
      const chained = anchor === undefined ? [] : [{ anchor: anchor.id, own }]
      candidates.push(...(anchor?.grouped ? [...chained, { own }] : [{ own }, ...chained]))
    }
    if (node.placeholder) candidates.push({ own: { placeholder: node.placeholder } })
    for (const role of roles.get(node) ?? []) {
      const name = roleName(node, role)
      if (name !== '') candidates.push({ own: { role, name } })
      else if (stateful.includes(role)) candidates.push({ own: { role } })
    }
    if (text) candidates.push({ own: { text } })
    if (text && anchor !== undefined) candidates.push({ anchor: anchor.id, own: { text } })

    // Mobilewright's matching is the judge: a candidate that misses its node is no candidate
    const usable = candidates.filter((candidate) => matches(specOf(candidate)).includes(node))
    const unique = usable.find((candidate) => alone(specOf(candidate), node))
    if (unique !== undefined) return { locator: specOf(unique), code: codeOf(specOf(unique)) }
    // By its place, for an executor alone: its type under the anchor, which nth() picks it out of
    const byPlace: Candidate = { ...(anchor && { anchor: anchor.id }), own: { type: node.type } }
    const [best] = usable.length > 0 || !positional ? usable : [byPlace]
    if (best === undefined) return undefined
    const nth = matches(specOf(best)).indexOf(node)
    const picked = specOf({ ...best, own: { ...best.own, nth } })
    return { locator: picked, code: codeOf(picked), ambiguous: true }
  }
}

/** The locator outline() gives a node of the tree, for one node alone: triage's suggestion */
export function suggest(tree: ViewNode[], node: ViewNode): Suggestion | undefined {
  const ancestorsOf = (nodes: ViewNode[], path: ViewNode[]): ViewNode[] | undefined => {
    for (const child of nodes) {
      if (child === node) return path
      const found = ancestorsOf(child.children, [child, ...path])
      if (found !== undefined) return found
    }
    return undefined
  }
  const ancestors = ancestorsOf(tree, [])
  return ancestors && suggester(tree)(node, ancestors)
}

/** The tree as an agent reads it to act, for observe: the nodes with text, an id or a tap, without
 *  system UI, indented by depth among them, and an eN ref on each that has a locator. A node
 *  without one is listed with a `-`, as needing a testID. `scope`, a node of the tree, outlines its
 *  subtree alone, with locators that are still for the whole screen. `positional`, for an
 *  executor's session alone (agent.act), gives such a node a ref by its place, its type under the
 *  nearest ancestor with an id and nth(), still marked as needing a testID: what agent.act exists
 *  for, and what no case should be written with */
export function outline(
  tree: ViewNode[],
  scope?: ViewNode,
  { positional = false }: { positional?: boolean } = {},
): Outline {
  const suggest = suggester(tree, { positional })
  const refs: Record<string, Suggestion> = {}
  const lines: { content: string; box: string }[] = []
  let count = 0
  const visit = (node: ViewNode, ancestors: ViewNode[], depth: number, inScope: boolean): void => {
    if (node.identifier?.startsWith('com.android.systemui')) return
    const inside = inScope || node === scope
    const listed = inside && shown(node) && outlined(node)
    if (listed) {
      const suggestion = suggest(node, ancestors)
      let ref = '-'
      if (suggestion !== undefined) {
        count += 1
        ref = `e${count}`
        refs[ref] = suggestion
      }
      const byPlace = suggestion?.locator.some((level) => 'type' in level)
      const missing =
        suggestion === undefined
          ? ' [needs a testID]'
          : byPlace
            ? ' [needs a testID, by its place]'
            : ''
      lines.push({
        content: `${'  '.repeat(depth)}${ref} ${describe(node)}${missing}`,
        box: box(node),
      })
    }
    for (const child of node.children) {
      visit(child, [node, ...ancestors], listed ? depth + 1 : depth, inside)
    }
  }
  const system = iosSystem(tree)
  for (const root of tree) {
    if (!system.has(root)) visit(root, [], 0, scope === undefined)
  }
  const said = lines.map(({ content }) => content).join('\n')
  return {
    outline: lines.map(({ content, box }) => `${content} ${box}`).join('\n'),
    refs,
    hash: createHash('sha256').update(said).digest('hex').slice(0, 12),
  }
}

/** What the façade has beside its public calls: getByType, for an executor's refs alone */
type ByType = { getByType(type: string): Locator }

/** A level's call, on the screen or on the locator of the level before it */
function apply(on: Screen | Locator, level: LocatorLevel): Locator {
  const locator =
    'testId' in level
      ? on.getByTestId(level.testId)
      : 'placeholder' in level
        ? on.getByPlaceholder(level.placeholder, { exact: true })
        : 'role' in level
          ? on.getByRole(level.role, level.name === undefined ? undefined : { name: level.name })
          : 'type' in level
            ? (on as unknown as ByType).getByType(level.type)
            : on.getByText(level.text, { exact: true })
  return level.nth === undefined ? locator : locator.nth(level.nth)
}

/** A ref's locator on the façade's screen, the one a session acts with and echoes: its describe()
 *  is the suggestion's code */
export function rebuild(screen: Screen, [first, ...rest]: LocatorSpec): Locator {
  return rest.reduce(apply, apply(screen, first))
}

/** The share of the screen a window covers to count as the screen's own: an App's window fills it */
const FULL = 0.9

/** A bar of the system's, at the screen's top or bottom: the status bar, the navigation bar */
const isBar = ({ bounds }: ViewNode, screen: { width: number; height: number }) =>
  bounds.width >= screen.width * FULL &&
  bounds.height <= screen.height * 0.1 &&
  (bounds.y <= screen.height * 0.02 || bounds.y + bounds.height >= screen.height * 0.98)

/** Where a window that is not the screen's own sits, when it is the one window the tree has besides
 *  the system's bars, and takes less than half the screen (iter-3): a popup that takes the
 *  screen's touches, a menu or a bubble, which Android leaves the windows behind it out of the tree
 *  for, the App's own screen too, till it closes. null for anything else: an App's window, whole or
 *  short of the screen by its bars or turned on its side, more than half of it; two windows, an
 *  App's with a keyboard or beside another App's (review 1) */
export function popupAlone(
  tree: readonly ViewNode[],
  screen: { width: number; height: number },
): { x: number; y: number; width: number; height: number } | null {
  if (screen.width <= 0 || screen.height <= 0) return null
  const system = iosSystem(tree)
  const windows = tree.filter((root) => !isBar(root, screen) && !system.has(root))
  if (windows.length !== 1) return null
  const { x, y, width, height } = windows[0]!.bounds
  if (width * height >= (screen.width * screen.height) / 2) return null
  return { x, y, width, height }
}

/** The clickable node drawn over `node` that `point` is on, the topmost: one after it in the tree,
 *  outside its own subtree, as a later sibling of it or of an ancestor, or a later window, is
 *  drawn over it. What a tap there reaches instead of the node. None when nothing covers it. On
 *  iOS a disabled one too: a disabled Button still takes the tap on its frame, and does nothing
 *  with it, as Android's disabled View does, which reports clickable all the same */
export function drawnOver(
  tree: ViewNode[],
  node: ViewNode,
  point: { x: number; y: number },
): ViewNode | undefined {
  let after = false
  let found: ViewNode | undefined
  const visit = (nodes: ViewNode[]) => {
    for (const each of nodes) {
      if (each === node) {
        after = true
        continue
      }
      const { x, y, width, height } = each.bounds
      const on = point.x >= x && point.x < x + width && point.y >= y && point.y < y + height
      if (after && each.isVisible && (clickable(each) || iosTappable(each)) && on) found = each
      visit(each.children)
    }
  }
  visit(tree)
  return found
}

/** The deepest clickable node within `node` that `point` is on, but `node` itself: what takes a tap
 *  there, a child's button in a card say (iter-3). None when no clickable child is under it */
export function coveringAt(node: ViewNode, point: { x: number; y: number }): ViewNode | undefined {
  const on = ({ bounds }: ViewNode) =>
    point.x >= bounds.x &&
    point.x < bounds.x + bounds.width &&
    point.y >= bounds.y &&
    point.y < bounds.y + bounds.height
  let found: ViewNode | undefined
  const visit = (parent: ViewNode) => {
    for (const child of parent.children) {
      if (!child.isVisible || !on(child)) continue
      if (clickable(child)) found = child
      visit(child)
    }
  }
  visit(node)
  return found
}

/** How far down iOS's status bar reaches at most, in points: 54 on an iPhone 16, 59 on the
 *  largest, 20 on the oldest */
export const STATUS_BAR_REACH = 60

/** The status bar's roots of an iOS tree: it has no node of its own, and its time, its Wi-Fi and
 *  the rest each come as a root, after the App's and the keyboard's, at the top of the screen. The
 *  roots at the tree's end that lie within its reach */
function iosStatusBar(tree: readonly ViewNode[]): ViewNode[] {
  const roots: ViewNode[] = []
  for (const root of [...tree].reverse()) {
    const { y, height } = root.bounds
    if (!onIos(root) || y < 0 || y + height > STATUS_BAR_REACH) break
    roots.unshift(root)
  }
  return roots
}

/** The ids UIKit's keyboard comes with into the tree while it is up, each a root: the bar of
 *  suggestions over the keys, the keys, and the intro to sliding over them a keyboard shows once */
const KEYBOARD_IDS = new Set([
  'SystemInputAssistantView',
  'UIKeyboardLayoutStar Preview',
  'UIContinuousPathIntroductionView',
])

/** The keyboard of an iOS tree, while it is up: its roots, from the first of those ids on the ones
 *  as low, its next-keyboard and dictation keys too, and their frame, which reaches the screen's
 *  bottom. null while it is down */
export function iosKeyboard(
  tree: readonly ViewNode[],
): { bounds: ViewNode['bounds']; roots: ViewNode[] } | null {
  const first = tree.findIndex(
    (root) => onIos(root) && KEYBOARD_IDS.has(root.identifier ?? '') && root.isVisible,
  )
  if (first === -1) return null
  const top = tree[first]!.bounds.y
  const status = new Set(iosStatusBar(tree))
  const roots = tree
    .slice(first)
    .filter((root) => !status.has(root) && root.bounds.y >= top && root.isVisible)
  const left = Math.min(...roots.map(({ bounds }) => bounds.x))
  const right = Math.max(...roots.map(({ bounds }) => bounds.x + bounds.width))
  const bottom = Math.max(...roots.map(({ bounds }) => bounds.y + bounds.height))
  return { bounds: { x: left, y: top, width: right - left, height: bottom - top }, roots }
}

/** The roots of an iOS tree that are the system's, the status bar's and the keyboard's, which the
 *  outline leaves out as Android's system UI. None in an Android tree */
export function iosSystem(tree: readonly ViewNode[]): Set<ViewNode> {
  return new Set([...iosStatusBar(tree), ...(iosKeyboard(tree)?.roots ?? [])])
}

type Frame = ViewNode['bounds']

/** The nodes of an iOS tree that scroll what is in them and show it within their frame alone */
const IOS_SCROLLERS = new Set(['scrollview', 'table', 'collectionview'])

const scrolls = (node: ViewNode) => onIos(node) && IOS_SCROLLERS.has(bareTypeName(node.type))

/** The part two frames share, none (0 wide or high) where they do not meet */
function meet(a: Frame, b: Frame): Frame {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  const width = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x)
  const height = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y)
  return { x, y, width, height }
}

/** Whether a frame lies wholly outside another */
const apart = (node: Frame, frame: Frame) =>
  node.x >= frame.x + frame.width ||
  node.y >= frame.y + frame.height ||
  node.x + node.width <= frame.x ||
  node.y + node.height <= frame.y

/** The tree with each node that the screen does not show hidden, a copy (ios-engine-tree): a node
 *  whose frame lies wholly off the screen, or wholly outside the frame of a scroll view it is in,
 *  under a bar the App draws beside the list say (ios-fixtures-pages), and every node inside one,
 *  as UIKit reports the children of a cell scrolled off at places that are not theirs. iOS's tree
 *  says nothing of what is visible, and keeps a table's cells off the screen; Android's leaves
 *  those out, and a list's rows it cuts to the list. As it is where the screen's size is not known */
export function offScreen(tree: ViewNode[], screen: { width: number; height: number }): ViewNode[] {
  if (screen.width <= 0 || screen.height <= 0) return tree
  const copy = (nodes: ViewNode[], hidden: boolean, shown: Frame): ViewNode[] =>
    nodes.map((node) => {
      const gone = hidden || apart(node.bounds, shown)
      const inner = scrolls(node) ? meet(shown, node.bounds) : shown
      return {
        ...node,
        ...(gone && { isVisible: false }),
        children: copy(node.children, gone, inner),
      }
    })
  return copy(tree, false, { x: 0, y: 0, ...screen })
}

/** A scroll view `node` is in, and the part of the screen it shows what is in it on: its frame,
 *  within those of the scroll views it is in and the screen's */
export interface List {
  scroller: ViewNode
  frame: Frame
}

/** The scroll views of an iOS tree that `node` is in, the innermost first, each with the part of
 *  the screen it shows it on (ios-fixtures-pages); its frame is the first's. Within the screen,
 *  where its size is given. None for a node in no scroll view, and on Android */
export function scrolledIn(
  tree: ViewNode[],
  node: ViewNode,
  screen?: { width: number; height: number },
): (List & { lists: List[] }) | undefined {
  const visit = (nodes: ViewNode[], lists: List[], shown: Frame | undefined): List[] | null => {
    for (const each of nodes) {
      if (each === node) return lists
      let inner = lists
      let within = shown
      if (scrolls(each)) {
        within = within ? meet(within, each.bounds) : each.bounds
        inner = [{ scroller: each, frame: within }, ...lists]
      }
      const found = visit(each.children, inner, within)
      if (found !== null) return found
    }
    return null
  }
  const lists = visit(tree, [], screen && { x: 0, y: 0, ...screen })
  return lists?.[0] && { ...lists[0], lists }
}

/** The bars iOS draws over the page, whose content scrolls under them: they come before the page's
 *  nodes in the tree, so that the tree's order does not say they are over them */
const IOS_BARS = new Set(['navigationbar', 'tabbar', 'toolbar'])

/** Whether the node is the root or inside it */
const holdsOrIs = (root: ViewNode, node: ViewNode): boolean =>
  root === node || root.children.some((child) => holdsOrIs(child, node))

/** The bar of iOS's, a navigation bar, a tab bar or a toolbar, that `point` is on and `node` is not
 *  part of: what a tap there reaches instead of the node, a row scrolled under the navigation bar
 *  say (ios-engine-tree). Not one as big as the `screen`, which takes no tap: iOS 27 leaves such a
 *  toolbar where the navigation bar is hidden (ios-real-device). None on Android */
export function iosBarOver(
  tree: ViewNode[],
  node: ViewNode,
  point: { x: number; y: number },
  screen: { width: number; height: number },
): ViewNode | undefined {
  let found: ViewNode | undefined
  const visit = (nodes: ViewNode[]) => {
    for (const each of nodes) {
      const { x, y, width, height } = each.bounds
      const on = point.x >= x && point.x < x + width && point.y >= y && point.y < y + height
      const bar = onIos(each) && IOS_BARS.has(bareTypeName(each.type)) && each.isVisible
      // A screen whose size the driver cannot say is 0 by 0
      const whole = screen.width > 0 && width >= screen.width && height >= screen.height
      if (bar && on && !whole && !holdsOrIs(each, node)) found ??= each
      visit(each.children)
    }
  }
  visit(tree)
  return found
}
