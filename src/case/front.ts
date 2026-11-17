// The front matter of the files turtle reads, a case md's, an intent's, a coverage table's and a
// Skill's: the YAML between its --- lines, read one way for all of them (iter-2). Each reader takes
// the fields it knows from the document, and says its own problems.
import { type Document, isMap, isScalar, isSeq, LineCounter, parseDocument } from 'yaml'

/** What the head of a file comes to: no front matter, one with no closing ---, one YAML says is
 *  wrong, at its line, or the document, whose lines are the file's. `end` is the index of the line
 *  after the closing --- */
export type Front =
  | { kind: 'none' }
  | { kind: 'unclosed' }
  | { kind: 'error'; line: number; message: string; doc: Document.Parsed; end: number }
  | { kind: 'ok'; doc: Document.Parsed; lineAt: (offset: number) => number; end: number }

/** The front matter of a file, by its lines, which split on CRLF as on LF */
export function readFront(source: readonly string[]): Front {
  if (source[0]?.trim() !== '---') return { kind: 'none' }
  const close = source.findIndex((line, index) => index > 0 && line.trim() === '---')
  if (close < 0) return { kind: 'unclosed' }
  const lineCounter = new LineCounter()
  // The opening --- goes in too: YAML reads it as the start of a document, and its lines are then
  // the file's
  const doc = parseDocument(source.slice(0, close).join('\n'), { lineCounter, prettyErrors: false })
  const lineAt = (offset: number) => lineCounter.linePos(offset).line
  const [error] = doc.errors
  if (error)
    return {
      kind: 'error',
      line: lineAt(error.pos[0]),
      message: error.message,
      doc,
      end: close + 1,
    }
  return { kind: 'ok', doc, lineAt, end: close + 1 }
}

/** A scalar as text, since `id: 123` is still an id. Anything else, YAML's null included, is missing */
export const text = (value: unknown): string | null =>
  value === null || value === undefined || typeof value === 'object' ? null : String(value)

/** A sequence of scalars as text, or null for anything else */
export const list = (value: unknown): string[] | null =>
  isSeq(value)
    ? value.items.flatMap((item) => text(isScalar(item) ? item.value : null) ?? [])
    : null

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
