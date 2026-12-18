// What turtle writes into a run's results of an English md is English (report-english): the tests of
// the reports say each text in Chinese, and have the English one looked through for what is not.

/** Chinese characters, and the punctuation that goes with them */
const CHINESE = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]+/g

/** The Chinese turtle wrote itself in a text: `given`, what it quotes, a screen's text or the md's
 *  sentence, is put aside, whole and the longest first */
export function chineseIn(text: string, given: readonly string[] = []): string[] {
  const own = [...given]
    .filter((one) => one !== '')
    .sort((a, b) => b.length - a.length)
    .reduce((rest, one) => rest.replaceAll(one, ''), text)
  return own.match(CHINESE) ?? []
}

/** Every text in a value, at any depth: what a failure or a run.json gives a report to quote */
export function textsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (typeof value !== 'object' || value === null) return []
  return Object.values(value).flatMap(textsIn)
}
