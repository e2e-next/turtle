// coverage.md (iter-1): which intents cover each item of a requirement, which items are left out
// on purpose and why, and which wait on a question; a requirement's directory under intents/ holds
// it beside its intents. The high-level cases are where a requirement that is missed gets missed by
// developers and QA alike (future/ai-native-dev.md §4), so lint holds the two to each other: every
// row has a source and says what covers it, every intent and behavior a row names is there, and a
// behavior no row names is an expectation of no known source. A question once answered is a
// decision, a row under its own heading, and a row that takes one as its source names one that is
// there (coverage-sections): a part of the source of its own, between "；", that begins with the
// word for a decision and names one is a citation, read whole, and any other text that mentions a
// decision is none (its review). The other sections a person reads, who confirms what, the implicit
// requirements gone through, who confirmed and what changed since, lint leaves be.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { isMap, isScalar, isSeq } from 'yaml'
import { readFront } from './front.ts'
import { parseIntent } from './intent.ts'
import type { Problem } from './lint.ts'

type Language = 'zh' | 'en'

type Section = 'rows' | 'questions' | 'decisions' | 'uncased'

const SECTIONS = new Map<string, Section>([
  ['需求条目', 'rows'],
  ['Requirements', 'rows'],
  ['待确认', 'questions'],
  ['Open questions', 'questions'],
  ['已决定', 'decisions'],
  ['Decisions', 'decisions'],
  ['没有用例的行为', 'uncased'],
  ['Behaviors without a case', 'uncased'],
])

const HEADING = /^##\s+(.+?)\s*$/
const LIST_ITEM = /^\s*(?:[-*]|\d+[.)])\s+(.*\S)\s*$/
/** `APP-X-I01#2` */
export const REF = /^([^\s#]+)#(\d+)$/
const NOT_COVERED = /^(?:不覆盖\s*[:：]|Not covered\s*:)\s*(.*)$/i
const OPEN = /^(?:待确认|Open)\s+(Q\d+)$/i
/** After the behaviors that cover a row, the questions they wait on (iter-3): `；待确认 Q3、Q5`,
 *  `; Open Q3, Q5` */
const WAITS = /^(?:待确认|Open)\s+(Q\d+(?:\s*[,，、]\s*Q\d+)*)$/i
/** A question's own name, at the start of its item: `Q1 …` */
const QUESTION = /^(Q\d+)\b/
/** A decision's own name, in the first cell of its table row or first in its item: `D1 …` */
const DECISION = /^(D\d+)\b/i
/** A part of a row's source that begins with the word for a decision and names one: a citation */
const CITING = /^(?:已决定|decisions?(?![a-z]))(?=.*D\d)/i
/** A citation whole: `已决定 D1`, `已决定：D1、D3`, `Decision D1, D3`, with a space or without */
const CITATION = /^(?:已决定|decisions?)\s*[:：]?\s*(D\d+(?:\s*[,，、]\s*D\d+)*)$/i

const MESSAGES = {
  zh: {
    frontMatter: (field: string) =>
      field === 'sources'
        ? 'front matter 缺少 sources：列出需求资料，每项一行'
        : `front matter 缺少 ${field}：写上需求的名字`,
    noTable: '没有 "## 需求条目" 表：每个需求条目一行，| # | 条目 | 出处 | 意图 |',
    columns: '这一行不到四列：| # | 条目 | 出处 | 意图 |',
    source: '这一行没有出处：写明出自需求资料的哪里',
    covers: (given: string) =>
      `意图一列写成了 "${given}"：要么是 ID#n 的列表（要等问题答复的，后面接 "；待确认 Qn"），要么是 "不覆盖：原因"，要么是 "待确认 Qn"`,
    reason: '"不覆盖" 后面要写原因',
    intent: (id: string) => `没有意图 ${id}：这个目录里没有这个 id 的意图`,
    behavior: (id: string, n: number, count: number) =>
      `${id} 没有第 ${n} 条预期行为：它有 ${count} 条`,
    question: (q: string) => `"## 待确认" 里没有 ${q}`,
    decision: (d: string) => `"## 已决定" 里没有 ${d}：每个决定是那张表里的一行，第一格写 ${d}`,
    citation: (part: string) =>
      `出处里的 "${part}" 读不出来：写成 "已决定 D1" 或 "已决定 D1、D3"，和别的出处用 "；" 隔开`,
    unmapped: (ref: string) => `${ref} 不对应任何需求条目：这条期望出处不明`,
    uncasedRef: (given: string) =>
      `"## 没有用例的行为" 里写成了 "${given}"：第一格写一条预期行为，ID#n`,
    uncasedReason: '第二格要写为什么没有用例',
    uncased: (refs: readonly string[]) =>
      `${refs.join('、')} 没有用例，这里也没有写为什么：起草用例，或者在这张表里写上原因`,
  },
  en: {
    frontMatter: (field: string) =>
      field === 'sources'
        ? 'the front matter has no sources: list the requirement documents, one a line'
        : `the front matter has no ${field}: name the requirement`,
    noTable: 'no "## Requirements" table: a row for each item, | # | Item | Source | Intents |',
    columns: 'the row has fewer than four cells: | # | Item | Source | Intents |',
    source: 'the row has no source: say where in the requirement documents it comes from',
    covers: (given: string) =>
      `the intents cell says "${given}": a list of ID#n, with "; Open Qn" after it where they wait on questions, "Not covered: <reason>" or "Open Qn"`,
    reason: '"Not covered" takes a reason',
    intent: (id: string) => `no intent ${id}: this directory has no intent of that id`,
    behavior: (id: string, n: number, count: number) =>
      `${id} has no behavior ${n}: it has ${count}`,
    question: (q: string) => `"## Open questions" has no ${q}`,
    decision: (d: string) =>
      `"## Decisions" has no ${d}: each decision is a row of its table, ${d} in the first cell`,
    citation: (part: string) =>
      `the source's "${part}" cannot be read: write "Decision D1" or "Decision D1, D3", apart from the other sources by "; "`,
    unmapped: (ref: string) =>
      `${ref} is no item of the requirement: an expectation of no known source`,
    uncasedRef: (given: string) =>
      `"## Behaviors without a case" says "${given}": the first cell is a behavior, ID#n`,
    uncasedReason: 'the second cell says why it has no case',
    uncased: (refs: readonly string[]) =>
      `${refs.join(', ')} ${refs.length === 1 ? 'has' : 'have'} no case, and no row here says ` +
      'why: draft a case, or add a row with the reason',
  },
} as const

/** The rows of a table but its header and the line under it: GFM's delimiter row takes one hyphen a
 *  cell, colons either side (review 3) */
function bodyOf<Row extends { cells: string[] }>(rows: readonly Row[]): Row[] {
  return rows.filter(({ cells }) => !cells.every((cell) => /^:?-+:?$/.test(cell))).slice(1)
}

/** A table row's cells, `\|` kept as text */
function cells(line: string): string[] {
  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return inner.split(/(?<!\\)\|/).map((cell) => cell.replace(/\\\|/g, '|').trim())
}

/** Whether `path` is a file, a link to one included: a dangling link, as an editor's lock file, or a
 *  directory named x.md is none (review) */
export const isFile = (path: string) => statSync(path, { throwIfNoEntry: false })?.isFile() === true

/** The intents among the md files of `dir`, by id, and how many behaviors each has: those beside a
 *  coverage, or those of the intents directory a case's intent: names (requirement-to-run) */
export function intentsIn(dir: string): Map<string, number> {
  const found = new Map<string, number>()
  for (const file of readdirSync(dir).sort()) {
    if (!file.endsWith('.md') || file === 'coverage.md' || !isFile(join(dir, file))) continue
    const { intent } = parseIntent(readFileSync(join(dir, file), 'utf8'))
    if (intent !== null) found.set(intent.id, intent.behaviors.length)
  }
  return found
}

/** The open questions of a coverage.md, each as its item says it, Qn first: what a session on a
 *  draft intent beside it lists (iter-2). Items under a question, its notes, are not questions */
export function questionsOf(markdown: string): string[] {
  const questions: string[] = []
  let section: Section | undefined
  for (const line of markdown.split(/\r?\n/)) {
    const heading = HEADING.exec(line)?.[1]
    if (heading !== undefined) {
      section = SECTIONS.get(heading)
      continue
    }
    const item = section === 'questions' ? LIST_ITEM.exec(line)?.[1] : undefined
    if (item !== undefined && QUESTION.test(item)) questions.push(item)
  }
  return questions
}

/** A row's intents cell as the behaviors that cover it and the questions they wait on, `ID#n,
 *  ID#n；待确认 Qn、Qn` (iter-3): undefined for a cell of another form */
function coveredBy(covers: string): { refs: string[]; waits: string[] } | undefined {
  const [given, waiting, ...more] = covers.split(/[;；]/).map((part) => part.trim())
  if (more.length > 0 || given === undefined || given === '') return undefined
  const refs = given.split(/[,，、]/).map((ref) => ref.trim())
  if (refs.some((ref) => !REF.test(ref))) return undefined
  if (waiting === undefined) return { refs, waits: [] }
  const waits = WAITS.exec(waiting)?.[1]
  if (waits === undefined) return undefined
  return { refs, waits: waits.split(/[,，、]/).map((q) => q.trim().toUpperCase()) }
}

/** Each behavior a row of a coverage.md has wait on questions, `ID#n` to the questions, Qn
 *  (iter-3): a session on a draft lists those its behaviors wait on */
export function dependenciesOf(markdown: string): Map<string, string[]> {
  const waits = new Map<string, string[]>()
  let section: Section | undefined
  for (const line of markdown.split(/\r?\n/)) {
    const heading = HEADING.exec(line)?.[1]
    if (heading !== undefined) {
      section = SECTIONS.get(heading)
      continue
    }
    if (section !== 'rows' || !line.trim().startsWith('|')) continue
    const covered = coveredBy(cells(line)[3] ?? '')
    for (const ref of covered?.refs ?? []) {
      waits.set(ref, [...new Set([...(waits.get(ref) ?? []), ...covered!.waits])])
    }
  }
  return new Map([...waits].filter(([, questions]) => questions.length > 0))
}

/** The problems of a coverage.md, whose intents are the md files of `dir`, beside it; `cased`, the
 *  behaviors the cases name in their intent: (requirement-to-run) */
export function lintCoverage(
  markdown: string,
  { dir, cased = new Set() }: { dir: string; cased?: ReadonlySet<string> },
): Problem[] {
  const source = markdown.split(/\r?\n/)
  const language: Language = /^##\s+(?:需求条目|待确认)\s*$/m.test(markdown) ? 'zh' : 'en'
  const say = MESSAGES[language]
  const problems: Problem[] = []
  const error = (line: number, message: string) =>
    problems.push({ line, level: 'error', rule: 'coverage', message })

  // Front matter: the requirement's name, and the documents it comes from
  let end = 0
  const front = readFront(source)
  // What YAML could read of one with an error too, as before there was one reader (iter-2)
  if (front.kind === 'ok' || front.kind === 'error') {
    end = front.end
    const contents = isMap(front.doc.contents) ? front.doc.contents : null
    const requirement = contents?.get('requirement', true)
    const sources = contents?.get('sources', true)
    if (!isScalar(requirement) || String(requirement.value ?? '').trim() === '') {
      error(1, say.frontMatter('requirement'))
    }
    if (!isSeq(sources) || sources.items.length === 0) error(1, say.frontMatter('sources'))
  }
  if (end === 0) {
    error(1, say.frontMatter('requirement'))
    error(1, say.frontMatter('sources'))
  }

  // The rows, the questions, the decisions and the behaviors without a case
  const rows: { line: number; cells: string[] }[] = []
  const uncased: { line: number; cells: string[] }[] = []
  const questions = new Set<string>()
  const decisions = new Set<string>()
  let section: Section | undefined
  let table: number | undefined
  let without: number | undefined
  for (const [index, line] of source.entries()) {
    if (index < end) continue
    const heading = HEADING.exec(line)?.[1]
    if (heading !== undefined) {
      section = SECTIONS.get(heading)
      if (section === 'rows') table ??= index + 1
      if (section === 'uncased') without ??= index + 1
      continue
    }
    if (section === 'questions') {
      const item = LIST_ITEM.exec(line)?.[1]
      const name = item === undefined ? undefined : QUESTION.exec(item)?.[1]
      if (name !== undefined) questions.add(name.toUpperCase())
      continue
    }
    if (section === 'decisions') {
      // A row of its table, or an item of its list
      const first = line.trim().startsWith('|') ? cells(line)[0] : LIST_ITEM.exec(line)?.[1]
      const name = first === undefined ? undefined : DECISION.exec(first)?.[1]
      if (name !== undefined) decisions.add(name.toUpperCase())
      continue
    }
    if (section === 'uncased') {
      if (line.trim().startsWith('|')) uncased.push({ line: index + 1, cells: cells(line) })
      continue
    }
    if (section !== 'rows' || !line.trim().startsWith('|')) continue
    rows.push({ line: index + 1, cells: cells(line) })
  }
  const body = bodyOf(rows)
  if (table === undefined || body.length === 0) {
    error(table ?? 1, say.noTable)
    return problems
  }

  const intents = intentsIn(dir)
  const named = new Set<string>()
  for (const { line, cells: row } of body) {
    if (row.length < 4) {
      error(line, say.columns)
      continue
    }
    const [, , from, covers] = row as [string, string, string, string]
    if (from === '') error(line, say.source)
    // The decisions its source cites are there (coverage-sections), each said once (its review)
    for (const part of from.split(/[;；]/).map((each) => each.trim())) {
      if (!CITING.test(part)) continue
      const names = CITATION.exec(part)?.[1]
      if (names === undefined) {
        error(line, say.citation(part))
        continue
      }
      for (const name of new Set(names.split(/[,，、]/).map((d) => d.trim().toUpperCase()))) {
        if (!decisions.has(name)) error(line, say.decision(name))
      }
    }
    const notCovered = NOT_COVERED.exec(covers)
    if (notCovered) {
      if (notCovered[1]!.trim() === '') error(line, say.reason)
      continue
    }
    const open = OPEN.exec(covers)
    if (open) {
      if (!questions.has(open[1]!.toUpperCase())) error(line, say.question(open[1]!))
      continue
    }
    const covered = coveredBy(covers)
    if (covered === undefined) {
      error(line, say.covers(covers))
      continue
    }
    // The questions the behaviors wait on are there (iter-3)
    for (const q of covered.waits) if (!questions.has(q)) error(line, say.question(q))
    for (const ref of covered.refs) {
      const [, id, number] = REF.exec(ref)!
      const n = Number(number)
      const count = intents.get(id!)
      if (count === undefined) error(line, say.intent(id!))
      else if (n < 1 || n > count) error(line, say.behavior(id!, n, count))
      else named.add(`${id}#${n}`)
    }
  }
  // Each behavior of the intents beside it that no row names
  for (const [id, count] of intents) {
    for (let n = 1; n <= count; n += 1) {
      if (!named.has(`${id}#${n}`)) {
        problems.push({
          line: table,
          level: 'warning',
          rule: 'coverage',
          message: say.unmapped(`${id}#${n}`),
        })
      }
    }
  }
  // Where it lists the behaviors that have no case (requirement-to-run): each row a behavior that is
  // there, with why, and every behavior a case names or a row lists
  if (without !== undefined) {
    const listed = new Set<string>()
    for (const { line, cells: row } of bodyOf(uncased)) {
      const [ref = '', reason = ''] = row
      const [, id, number] = REF.exec(ref) ?? []
      const n = Number(number)
      const count = id === undefined ? undefined : intents.get(id)
      if (id === undefined) error(line, say.uncasedRef(ref))
      else if (count === undefined) error(line, say.intent(id))
      else if (n < 1 || n > count) error(line, say.behavior(id, n, count))
      else listed.add(`${id}#${n}`)
      if (reason === '') error(line, say.uncasedReason)
    }
    const missing = [...intents].flatMap(([id, count]) =>
      Array.from({ length: count }, (_, i) => `${id}#${i + 1}`).filter(
        (ref) => !cased.has(ref) && !listed.has(ref),
      ),
    )
    if (missing.length > 0) {
      problems.push({
        line: without,
        level: 'warning',
        rule: 'coverage',
        message: say.uncased(missing),
      })
    }
  }
  return problems.sort((a, b) => a.line - b.line)
}
