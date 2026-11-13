// An intent (intent-acceptance): a high-level case of the shared test design, its scenario, its
// objective and the behavior expected, with no steps, data or elements of the screen. A coding agent
// verifies it against the App in a session, which `session open --intent` opens on it, gives each
// behavior its verdict, and `session report` writes the acceptance of. An md, as a case is: front
// matter, then sections, under Chinese or English headings, which one intent may mix.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { isMap, isScalar, LineCounter, parseDocument } from 'yaml'
import { TurtleError } from '../errors.ts'

/** One behavior expected, by its number, on one line however it was wrapped */
export interface Behavior {
  n: number
  text: string
  /** 1-based */
  line: number
}

export interface ParsedIntent {
  id: string
  priority: string | null
  /** Where in the requirements it comes from */
  source: string | null
  scenario: string | null
  objective: string | null
  behaviors: Behavior[]
}

type Section = 'scenario' | 'objective' | 'behaviors'

const SECTIONS = new Map<string, Section>([
  ['场景', 'scenario'],
  ['Scenario', 'scenario'],
  ['目标', 'objective'],
  ['Objective', 'objective'],
  ['预期行为', 'behaviors'],
  ['Expected behavior', 'behaviors'],
  ['Expected behaviors', 'behaviors'],
])

const HEADING = /^##\s+(.+?)\s*$/
const ITEM = /^(\d+)[.)]\s+(.*)$/

/** A scalar as text, since `id: 123` is still an id. Anything else is missing */
const text = (value: unknown) =>
  value === null || value === undefined || typeof value === 'object' ? null : String(value)

interface Problem {
  line: number
  message: string
}

/** The front matter's fields, or the problem with it, and the index of the line after it */
function frontMatter(source: string[]): { fields: Map<string, string>; end: number } | Problem {
  const close =
    source[0]?.trim() === '---' ? source.findIndex((l, i) => i > 0 && l.trim() === '---') : -1
  if (close < 0) return { line: 1, message: 'the front matter has no id' }
  const lineCounter = new LineCounter()
  const doc = parseDocument(source.slice(0, close).join('\n'), { lineCounter, prettyErrors: false })
  const [error] = doc.errors
  if (error) return { line: lineCounter.linePos(error.pos[0]).line, message: error.message }
  const fields = new Map<string, string>()
  for (const { key, value } of isMap(doc.contents) ? doc.contents.items : []) {
    const name = isScalar(key) ? text(key.value) : null
    const field = isScalar(value) ? text(value.value) : null
    if (name !== null && field !== null) fields.set(name, field)
  }
  return { fields, end: close + 1 }
}

/** The intent an md holds, or the first problem that keeps it from being one */
export function parseIntent(
  markdown: string,
): { intent: ParsedIntent; problem: null } | { intent: null; problem: Problem } {
  const source = markdown.split(/\r?\n/)
  const head = frontMatter(source)
  if ('message' in head) return { intent: null, problem: head }
  const id = head.fields.get('id')
  if (id === undefined)
    return { intent: null, problem: { line: 1, message: 'the front matter has no id' } }

  const bodies: Partial<Record<Exclude<Section, 'behaviors'>, string[]>> = {}
  const behaviors: Behavior[] = []
  let section: Section | undefined
  let behavior: Behavior | undefined
  for (const [index, line] of source.entries()) {
    if (index < head.end) continue
    const heading = HEADING.exec(line)?.[1]
    if (heading !== undefined) {
      section = SECTIONS.get(heading)
      behavior = undefined
      if (section && section !== 'behaviors') bodies[section] ??= []
      continue
    }
    if (section !== 'behaviors') {
      if (section) bodies[section]?.push(line)
      continue
    }
    const item = ITEM.exec(line)
    if (item) {
      const n = Number(item[1])
      const expected = behaviors.length + 1
      if (n !== expected) {
        const after = behaviors.length === 0 ? 'the start' : String(behaviors.length)
        const message =
          behaviors.length === 0
            ? `behavior ${n} comes first: number them 1, 2, 3, …`
            : `behavior ${n} comes after ${after}: number them 1, 2, 3, …`
        return { intent: null, problem: { line: index + 1, message } }
      }
      behavior = { n, text: item[2]!.trim(), line: index + 1 }
      behaviors.push(behavior)
      continue
    }
    const more = line.trim()
    if (behavior && more) behavior.text = `${behavior.text} ${more}`
  }
  if (behaviors.length === 0) {
    const message =
      'there is no behavior expected: a numbered list under ## 预期行为 or ## Expected behavior'
    return { intent: null, problem: { line: 1, message } }
  }
  const body = (name: Exclude<Section, 'behaviors'>) => bodies[name]?.join('\n').trim() || null
  return {
    intent: {
      id,
      priority: head.fields.get('priority') ?? null,
      source: head.fields.get('source') ?? null,
      scenario: body('scenario'),
      objective: body('objective'),
      behaviors,
    },
    problem: null,
  }
}

/** The intent at `path`, relative to the project: CONFIG_INVALID, naming the file and the line,
 *  for one that is not there or is no intent */
export function readIntent(cwd: string, path: string): ParsedIntent {
  let markdown: string
  try {
    markdown = readFileSync(resolve(cwd, path), 'utf8')
  } catch {
    throw new TurtleError('CONFIG_INVALID', `cannot read the intent ${resolve(cwd, path)}`, {
      hint: 'session open --intent takes the path of an intent md, relative to turtle.config.ts',
    })
  }
  const { intent, problem } = parseIntent(markdown)
  if (problem !== null) {
    throw new TurtleError('CONFIG_INVALID', `${path}:${problem.line}: ${problem.message}`, {
      hint: 'An intent has an id in its front matter and a numbered list under ## 预期行为 or ## Expected behavior',
      data: { file: path, line: problem.line },
    })
  }
  return intent
}
