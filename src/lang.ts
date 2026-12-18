// The language of what turtle writes for people (report-english): a run's results go by the case's
// md, an acceptance report by its intent's, the monitor by its page. Both languages of a text stand
// where it is used, L(lang, 'Failed', '失败').
import type { TemplateLanguage } from './case/load.ts'
import type { CaseEntry } from './report/reporter.ts'

export type Lang = TemplateLanguage

/** The words in the language asked for */
export const L = (lang: Lang, en: string, zh: string): string => (lang === 'zh' ? zh : en)

/** A table's words for a key, in the language asked for: undefined for a key it does not have */
export const of = (table: Record<string, [en: string, zh: string]>, key: unknown, lang: Lang) =>
  Object.hasOwn(table, String(key)) ? table[String(key)]![lang === 'zh' ? 1 : 0] : undefined

/** The language of a case in run.json, or of a session's intent. One from before turtle kept it is
 *  Chinese, as what turtle wrote then was */
export const languageOf = ({ language }: { language?: Lang }): Lang => language ?? 'zh'

/** The language of a run as a whole, its head and what is of no case: Chinese where every case is,
 *  else English, as for a run with no case */
export const languageOfRun = (cases: readonly Pick<CaseEntry, 'language'>[]): Lang =>
  cases.length > 0 && cases.every((entry) => languageOf(entry) === 'zh') ? 'zh' : 'en'
