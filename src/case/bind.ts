// bind (A§4.2): what turtle sync reads of a case's ts, from its source, without running it: the
// test.case it declares, its step(n) calls and whether each calls expect itself, and with expect.ai
// alone or with an agent.act no tier 0 expect checks, the awaits outside
// every step, the net keys it names, and the lock on its first line. @babel/parser reads it, and a
// walk of a few lines stands in for @babel/traverse.
import { parse } from '@babel/parser'
import type { CallExpression, Function as FunctionNode, Node, Program } from '@babel/types'

/** The lock: the hashes of the md, as `turtle sync --accept` last wrote them */
export interface Lock {
  id: string
  /** By name: ctx, s1, s2 and on */
  hashes: Record<string, string>
}

export interface StepCall {
  /** null for a number not written as one, which only running the case could tell */
  n: number | null
  line: number
  /** Whether the step's own function calls expect, expect.soft or expect.ai: one in a helper it
   *  calls is out of sight, as only running the case reaches it */
  expects: boolean
  /** Its own assertions are expect.ai alone: no tier 0 matcher beside the AI's */
  aiOnly?: true
  /** The lines of its agent.act calls that no tier 0 expect follows in it */
  unchecked?: number[]
}

export interface NetKey {
  key: string
  line: number
}

export interface CaseCall {
  id: string
  line: number
  steps: StepCall[]
  /** The lines of the awaits in the case's own body outside every step, which --to-step cannot
   *  stop */
  outside: number[]
  /** The keys of net.request, net.wait, net.fault and net.requests({ key }): those written as text,
   *  or as a top-level const of text */
  keys: NetKey[]
}

export interface Bound {
  lock: Lock | null
  /** Each test.case whose id is written as text */
  cases: CaseCall[]
  /** Why the source does not parse, which leaves it without a case */
  error: { line: number; message: string } | null
}

const LOCK = /^\/\/ turtle-lock: (\S+)(.*)$/

/** The lock a line holds, or null when it holds none */
export function readLock(line: string): Lock | null {
  const match = LOCK.exec(line)
  if (!match) return null
  const hashes: Record<string, string> = {}
  for (const pair of match[2]!.trim().split(/\s+/)) {
    const [name, hash] = pair.split('=')
    if (name && hash) hashes[name] = hash
  }
  return { id: match[1]!, hashes }
}

const isNode = (value: unknown): value is Node =>
  typeof (value as { type?: unknown } | null)?.type === 'string'

/** The nodes right below a node, in the order of the source */
const children = (node: Node): Node[] =>
  (Object.values(node) as unknown[]).flatMap((value) =>
    (Array.isArray(value) ? value : [value]).filter(isNode),
  )

/** A node and every node below it, in the order of the source */
function* walk(node: Node): Generator<Node> {
  yield node
  for (const child of children(node)) yield* walk(child)
}

const lineOf = (node: Node) => node.loc!.start.line

const isFunction = (node: Node): node is FunctionNode =>
  /Function(?:Expression|Declaration)$|Method$/.test(node.type)

/** `object.name`, net! as net, with the name one of `names` */
function member(node: Node, object: string, names: readonly string[]): string | undefined {
  if (node.type !== 'MemberExpression' || node.computed || node.property.type !== 'Identifier') {
    return undefined
  }
  const target = node.object.type === 'TSNonNullExpression' ? node.object.expression : node.object
  const named = target.type === 'Identifier' && target.name === object
  return named && names.includes(node.property.name) ? node.property.name : undefined
}

const isStep = (node: Node): node is CallExpression =>
  node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'step'

const isExpect = (node: Node) =>
  node.type === 'CallExpression' &&
  ((node.callee.type === 'Identifier' && node.callee.name === 'expect') ||
    member(node.callee, 'expect', ['soft', 'ai']) !== undefined)

/** A tier 0 matcher's expect: expect() or expect.soft(), on the screen or a request */
const isTier0 = (node: Node) =>
  isExpect(node) && member((node as CallExpression).callee, 'expect', ['ai']) === undefined

const isAct = (node: Node) =>
  node.type === 'CallExpression' && member(node.callee, 'agent', ['act']) !== undefined

/** What a step's own function asserts and does with AI, in the order of the source */
function stepCall(n: Node | undefined, step: CallExpression, run: Node | undefined): StepCall {
  const own = run === undefined ? [] : [...walk(run)]
  const expects = own.some(isExpect)
  const tier0 = own.filter(isTier0).map((node) => node.start!)
  const unchecked = own
    .filter(isAct)
    .filter((act) => !tier0.some((at) => at > act.start!))
    .map(lineOf)
  return {
    n: n?.type === 'NumericLiteral' ? n.value : null,
    line: lineOf(step),
    expects,
    ...(expects && tier0.length === 0 && { aiOnly: true as const }),
    ...(unchecked.length > 0 && { unchecked }),
  }
}

/** The awaits below `node` that run as the case's own body runs: not those in a step, nor those of
 *  a function the body defines, which run where it is called */
function awaitsOutside(node: Node): Node[] {
  if (isStep(node) || isFunction(node)) return []
  if (node.type === 'AwaitExpression' && !isStep(node.argument)) return [node]
  return children(node).flatMap(awaitsOutside)
}

/** The text of the top-level consts that hold text, by name */
function constants(program: Program): Map<string, string> {
  const texts = new Map<string, string>()
  for (const statement of program.body) {
    if (statement.type !== 'VariableDeclaration' || statement.kind !== 'const') continue
    for (const { id, init } of statement.declarations) {
      if (id.type === 'Identifier' && init?.type === 'StringLiteral') texts.set(id.name, init.value)
    }
  }
  return texts
}

/** The value of the field `name` of an object written out */
function field(node: Node | undefined, name: string): Node | undefined {
  if (node?.type !== 'ObjectExpression') return undefined
  for (const property of node.properties) {
    const named = property.type === 'ObjectProperty' && !property.computed
    if (named && property.key.type === 'Identifier' && property.key.name === name) {
      return property.value
    }
  }
  return undefined
}

/** The key a net call names, when it reads as text */
function keyOf(call: CallExpression, texts: ReadonlyMap<string, string>): NetKey | undefined {
  const method = member(call.callee, 'net', ['request', 'wait', 'fault', 'requests'])
  const [first] = call.arguments
  const named =
    method === undefined ? undefined : method === 'requests' ? field(first, 'key') : first
  if (named?.type === 'StringLiteral') return { key: named.value, line: lineOf(named) }
  if (named?.type !== 'Identifier') return undefined
  const key = texts.get(named.name)
  return key === undefined ? undefined : { key, line: lineOf(named) }
}

function caseCall(node: Node, texts: ReadonlyMap<string, string>): CaseCall | undefined {
  if (node.type !== 'CallExpression' || !member(node.callee, 'test', ['case'])) return undefined
  const [id, fn] = node.arguments
  if (id?.type !== 'StringLiteral') return undefined
  const body = fn !== undefined && isFunction(fn) ? fn.body : undefined
  const below = body === undefined ? [] : [...walk(body)]
  return {
    id: id.value,
    line: lineOf(node),
    steps: below.filter(isStep).map((step) => {
      const [n, run] = step.arguments
      return stepCall(n, step, run)
    }),
    outside: body === undefined ? [] : awaitsOutside(body).map(lineOf),
    keys: below.flatMap((each) => (each.type === 'CallExpression' && keyOf(each, texts)) || []),
  }
}

/** What a ts declares, and the lock on its first line */
export function bind(source: string): Bound {
  const lock = readLock(source.split('\n', 1)[0]!)
  let program: Program
  try {
    program = parse(source, { sourceType: 'module', plugins: ['typescript'] }).program
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    const { loc } = error as SyntaxError & { loc?: { line: number } }
    // Babel ends its message with the place, which the line already says
    const message = error.message.replace(/ \(\d+:\d+\)$/, '')
    return { lock, cases: [], error: { line: loc?.line ?? 1, message } }
  }
  const texts = constants(program)
  return {
    lock,
    cases: [...walk(program)].flatMap((node) => caseCall(node, texts) ?? []),
    error: null,
  }
}
