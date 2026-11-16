// One case md (A§6.11) as data: front matter, sections, steps, and the hashes of the lock. A
// malformed md is an input like any other, since lint is what reports it: parsing never throws, and
// what the md lacks comes back empty. Only an md that is not there is an error.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { isMap, isScalar, isSeq, LineCounter, parseDocument } from 'yaml'
import { TurtleError } from '../errors.ts'

const FIELDS = ['id', 'title', 'tags', 'devices', 'network', 'status', 'settings'] as const
type Field = (typeof FIELDS)[number]
type Section = 'preconditions' | 'steps' | 'networkExpectations' | 'openQuestions'

/** The template of the steps heading. Lint words its messages in it */
export type TemplateLanguage = 'zh' | 'en'

export interface CaseStep {
  /** As written, gaps and repeats included: lint is what checks them */
  number: number
  action: string
  /** 1-based, as are all the lines here */
  actionLine: number
  expect: string | null
  expectLine: number | null
  /** `sN` in the lock: the action and the expect, and not the number */
  hash: string
}

export interface ParsedCase {
  id: string | null
  title: string | null
  tags: string[] | null
  devices: string[] | null
  network: string | null
  status: string | null
  /** The device settings the case asks for, as written: a map, which lint checks (iter-1) */
  settings: unknown
  language: TemplateLanguage | null
  /** The text under the heading, null when there is no heading */
  preconditions: string | null
  steps: CaseStep[]
  networkExpectations: string | null
  /** The questions a draft leaves for its author, under ## 待确认 or ## Open questions, each with
   *  its line; no part of the lock (iter-1) */
  openQuestions: { text: string; line: number }[]
  /** For each front matter field and section heading the md has */
  lines: Partial<Record<Field | Section, number>>
  /** `ctx` in the lock: `network`, the preconditions and the network expectations */
  ctxHash: string
  /** Why the front matter could not be read, which leaves all its fields null */
  problem: { line: number; message: string } | null
}

/** The scenario file `network:` names, for lint to check and the net fixture to apply. Relative to
 *  `root`, the directory of turtle.config.ts, where turtle runs, rather than to the md: scenarios/
 *  sits beside cases/, and its paths read the same from every md */
export const networkFile = (root: string, network: string): string => resolve(root, network)

/** The md of the case `id`: `<id>.md` in the cases directory */
export function readCase(dir: string | undefined, id: string): ParsedCase {
  if (dir === undefined) {
    throw new TurtleError('CASE_NOT_FOUND', `test.case('${id}'): no cases directory to read from`, {
      hint: 'Run cases with turtle run: its turtle.config.ts names the cases directory',
    })
  }
  const file = resolve(dir, `${id}.md`)
  let markdown: string
  try {
    markdown = readFileSync(file, 'utf8')
  } catch {
    throw new TurtleError('CASE_NOT_FOUND', `test.case('${id}'): cannot read ${file}`, {
      hint: 'The id of a case is the name of its md in the cases directory',
      data: { case: id, file },
    })
  }
  return parseCase(markdown)
}

/** Both templates' headings: they are aliases, and one md may mix them */
const SECTIONS = new Map<string, Section>([
  ['前置', 'preconditions'],
  ['Preconditions', 'preconditions'],
  ['步骤', 'steps'],
  ['Steps', 'steps'],
  ['网络期望', 'networkExpectations'],
  ['Network expectations', 'networkExpectations'],
  ['待确认', 'openQuestions'],
  ['Open questions', 'openQuestions'],
])

/** An item of a list, `- …` or `1. …`: a question under ## 待确认 */
const LIST_ITEM = /^\s*(?:[-*]|\d+[.)])\s+(.*\S)\s*$/

const HEADING = /^##\s+(.+?)\s*$/
/** Only at the start of a line: an indented number is part of the step above, as wrapped text */
const STEP = /^(\d+)[.)](?:\s+(.*))?$/
const EXPECT = /^\s*(?:期望|Expect)\s*[:：]\s*(.*)$/

const NO_FIELDS = {
  id: null,
  title: null,
  tags: null,
  devices: null,
  network: null,
  status: null,
  settings: null,
}

/** A map of the front matter as a plain object, its values as text; anything else as YAML has it */
export function map(value: unknown): unknown {
  if (value === undefined || value === null) return null
  if (!isMap(value)) return isScalar(value) ? value.value : value
  return Object.fromEntries(
    value.items.flatMap(({ key, value: field }) => {
      const name = isScalar(key) ? text(key.value) : null
      return name === null ? [] : [[name, isScalar(field) ? text(field.value) : field]]
    }),
  )
}

const isField = (key: unknown): key is Field => FIELDS.includes(key as Field)

/** A scalar as text, since `id: 123` is still an id. Anything else, YAML's null included, is missing */
const text = (value: unknown) =>
  value === null || value === undefined || typeof value === 'object' ? null : String(value)

const list = (value: unknown) =>
  isSeq(value)
    ? value.items.flatMap((item) => text(isScalar(item) ? item.value : null) ?? [])
    : null

/** A wrapped line goes on with one space, so that wrapping is not an error */
const join = (field: string | null, more: string) => (field ? `${field} ${more}` : more)

/** Layout is not drift: a run of whitespace is one space, and a colon loses its width along with the
 *  spaces around it, which come and go with the width (`a：b`, `a: b`). Each field keeps a line of
 *  its own, so that words moved from one field to the next are a change */
function shortHash(...fields: (string | null)[]): string {
  const normalized = fields.map((field) =>
    (field ?? '')
      .replace(/\s*[:：]\s*/g, ':')
      .replace(/\s+/g, ' ')
      .trim(),
  )
  return createHash('sha256').update(normalized.join('\n')).digest('hex').slice(0, 6)
}

interface FrontMatter extends Pick<ParsedCase, Field | 'problem'> {
  lines: Partial<Record<Field, number>>
  /** The index of the line after it */
  end: number
}

function readFrontMatter(source: string[]): FrontMatter {
  if (source[0]?.trim() !== '---') return { ...NO_FIELDS, lines: {}, end: 0, problem: null }
  const close = source.findIndex((line, index) => index > 0 && line.trim() === '---')
  if (close < 0) {
    const problem = { line: 1, message: 'the front matter has no closing ---' }
    return { ...NO_FIELDS, lines: {}, end: 0, problem }
  }
  const lineCounter = new LineCounter()
  // The opening --- goes in too: YAML reads it as the start of a document, and its lines are then
  // the file's
  const doc = parseDocument(source.slice(0, close).join('\n'), { lineCounter, prettyErrors: false })
  const lineAt = (offset: number) => lineCounter.linePos(offset).line
  const [error] = doc.errors
  if (error) {
    const problem = { line: lineAt(error.pos[0]), message: error.message }
    return { ...NO_FIELDS, lines: {}, end: close + 1, problem }
  }

  const lines: FrontMatter['lines'] = {}
  for (const { key } of isMap(doc.contents) ? doc.contents.items : []) {
    if (isScalar(key) && isField(key.value) && key.range) lines[key.value] = lineAt(key.range[0])
  }
  // get() and not toJS(), which throws on an alias that cannot be resolved, though YAML reports no
  // error for one
  return {
    id: text(doc.get('id')),
    title: text(doc.get('title')),
    tags: list(doc.get('tags')),
    devices: list(doc.get('devices')),
    network: text(doc.get('network')),
    status: text(doc.get('status')),
    settings: map(doc.get('settings')),
    lines,
    end: close + 1,
    problem: null,
  }
}

export function parseCase(markdown: string): ParsedCase {
  const source = markdown.split(/\r?\n/)
  const { lines: fieldLines, end, problem, ...fields } = readFrontMatter(source)
  const lines: ParsedCase['lines'] = { ...fieldLines }
  const bodies: Partial<Record<Section, string[]>> = {}
  const steps: Omit<CaseStep, 'hash'>[] = []
  const openQuestions: ParsedCase['openQuestions'] = []
  let section: Section | undefined
  let language: TemplateLanguage | null = null
  let step: Omit<CaseStep, 'hash'> | undefined

  for (const [index, line] of source.entries()) {
    if (index < end) continue
    const heading = HEADING.exec(line)?.[1]
    if (heading !== undefined) {
      section = SECTIONS.get(heading)
      step = undefined
      if (section) lines[section] ??= index + 1
      if (section === 'steps') language ??= heading === 'Steps' ? 'en' : 'zh'
      // A section written twice goes on where it left off, so that no text drops out of the hash
      if (section && section !== 'steps') bodies[section] ??= []
      continue
    }
    if (section === 'openQuestions') {
      const item = LIST_ITEM.exec(line)?.[1]
      if (item !== undefined) openQuestions.push({ text: item, line: index + 1 })
      continue
    }
    if (section !== 'steps') {
      if (section) bodies[section]?.push(line)
      continue
    }
    const item = STEP.exec(line)
    if (item) {
      step = {
        number: Number(item[1]),
        action: item[2]?.trim() ?? '',
        actionLine: index + 1,
        expect: null,
        expectLine: null,
      }
      steps.push(step)
      continue
    }
    // The rest goes on with the step, indented or not: Markdown reads an unindented line as part of
    // the list item too
    const more = line.trim()
    if (!step || !more) continue
    const keyword = EXPECT.exec(line)
    if (keyword) {
      step.expect = join(step.expect, keyword[1]?.trim() ?? '')
      step.expectLine ??= index + 1
    } else if (step.expect === null) step.action = join(step.action, more)
    else step.expect = join(step.expect, more)
  }

  const preconditions = bodies.preconditions?.join('\n').trim() ?? null
  const networkExpectations = bodies.networkExpectations?.join('\n').trim() ?? null
  return {
    ...fields,
    language,
    preconditions,
    steps: steps.map((step) => ({ ...step, hash: shortHash(step.action, step.expect) })),
    networkExpectations,
    openQuestions,
    lines,
    // Settings only where the md has them: the lock of an md without is as it was (iter-1)
    ctxHash: shortHash(
      fields.network,
      preconditions,
      networkExpectations,
      ...(fields.settings === null ? [] : [JSON.stringify(fields.settings)]),
    ),
    problem,
  }
}
