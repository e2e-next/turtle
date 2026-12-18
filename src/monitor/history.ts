// The runs of a directory taken together (run-monitor). A batch is the cases one selection picks,
// as turtle run was given it: --tags qa, --all, one case by its id. A run is one turtle run, start
// to end, and has a result for each case it picked; the runs of a batch are numbered as they
// started, the 1st, the 2nd … A run under --to-step ran no case through: a trial, which has no
// number and is no part of any history. From these come what the monitor's page shows above a
// run: every batch, a batch's runs with the result of each case in each, and every case of the
// directory with its last result.
import { createHash } from 'node:crypto'
import type { CaseResult } from '../contracts.ts'
import type { RunRecord } from '../report/reporter.ts'

/** How many runs a batch's table has, and how many results a case's history: the last ones */
export const SHOWN = 12

/** turtle run's options, by the names of its flags, as a run's first event has them */
export type Options = Record<string, string | boolean | undefined>

/** A run in a list */
export interface RunRow {
  id: string
  state: 'running' | 'ended' | 'aborted'
  /** As its directory is named */
  startedAt: string
  /** Of a run that is over */
  durationMs: number | null
  totals: RunRecord['totals'] | null
  exitCode: number | null
  /** The batch it is of, by its key, and the batch in a few words: '' for a run that says
   *  neither what it was given nor which cases it ran */
  batch: string
  label: string
  /** A batch of one case, picked by its id */
  single: boolean
  /** A trial, under --to-step */
  partial: boolean
  /** Which run of its batch it is, from 1: null for a trial, and for one that did not end */
  n: number | null
}

/** A case in a run that is over */
export interface Ran {
  id: string
  project: string
  title: string | null
  result: CaseResult
  /** The step it failed in: null for a failure outside every step, and for no failure */
  step: number | null
}

/** A run, with how each of its cases ended: none before it is over */
export interface Indexed extends RunRow {
  cases: Ran[]
}

/** A case's result in a run it ran in */
export interface Past {
  run: string
  at: string
  n: number | null
  result: Exclude<CaseResult, 'skipped'>
  step: number | null
}

/** A batch in the list of them */
export interface BatchRow {
  key: string
  label: string
  single: boolean
  /** Its runs that count, the trials and the ones that did not end left out */
  runs: number
  /** The cases any of them ran */
  cases: number
  /** Its newest run, whatever it is */
  last: RunRow
}

/** A batch: its runs, the newest first; and the result of each of its cases in each of its last
 *  runs that count, the oldest first, as the columns of a table */
export interface BatchDetail {
  key: string
  label: string
  single: boolean
  runs: RunRow[]
  columns: RunRow[]
  cases: {
    id: string
    project: string
    title: string | null
    /** By column: null where the run did not run the case */
    cells: (Past | null)[]
    /** Its last result in the batch, in a column or before them */
    last: Past | null
  }[]
}

/** A case of the directory, in a project it ran in: null for one that never ran */
export interface OverviewCase {
  id: string
  project: string | null
  title: string | null
  last: Past | null
  /** Its last results, the oldest first, in whatever batch */
  history: Past[]
  /** How many runs it has a result in */
  runs: number
}

/** The batch a run is of: by what turtle run was given, where the run says; else by the cases it
 *  ran, one alone being that case's batch */
export function batchOf(
  options: Options | null,
  cases: readonly { id: string; project: string }[],
): Pick<RunRow, 'batch' | 'label' | 'single'> {
  if (options !== null) {
    const { project } = options
    // In English, as every label is: the page in Chinese puts its own parentheses back
    const on = typeof project === 'string' ? ` (${project})` : ''
    const at = `@${typeof project === 'string' ? project : ''}`
    if (typeof options.case === 'string') {
      // Whatever the project: a case run alone is one batch, as a run that does not say is
      return { batch: `case:${options.case}`, label: options.case, single: true }
    }
    if (typeof options.tags === 'string') {
      const tags = options.tags
        .split(',')
        .map((tag) => tag.trim())
        .filter((tag) => tag !== '')
        .sort()
        .join(',')
      return { batch: `tags:${tags}${at}`, label: `--tags ${tags}${on}`, single: false }
    }
    if (options.all === true) return { batch: `all${at}`, label: `--all${on}`, single: false }
    if (options.affected !== undefined) {
      return { batch: `affected${at}`, label: `--affected${on}`, single: false }
    }
  }
  const [only] = cases
  if (only === undefined) return { batch: '', label: '', single: false }
  if (cases.length === 1) return { batch: `case:${only.id}`, label: only.id, single: true }
  // A run from before turtle kept what it was given: the same cases are the same batch. Its label
  // is the one the page, in Chinese, says in Chinese
  const names = cases.map(({ id, project }) => `${id}/${project}`).sort()
  const hash = createHash('sha1').update(names.join('\n')).digest('hex').slice(0, 12)
  return {
    batch: `set:${hash}`,
    label: `${cases.length} cases (selection not recorded)`,
    single: false,
  }
}

/** A run whose results count: over, and no trial */
const counts = ({ state, partial }: RunRow): boolean => state === 'ended' && !partial

const rowOf = ({ cases: _cases, ...row }: Indexed): RunRow => row

/** Numbers the runs of each batch as they started: the ones that count, and the one under way,
 *  which will. `runs` are the newest first, and so are the runs returned */
export function numbered(runs: readonly Indexed[]): Indexed[] {
  const next = new Map<string, number>()
  return runs
    .toReversed()
    .map((run) => {
      const takes = run.batch !== '' && !run.partial && run.state !== 'aborted'
      if (!takes) return { ...run, n: null }
      const n = (next.get(run.batch) ?? 0) + 1
      next.set(run.batch, n)
      return { ...run, n }
    })
    .reverse()
}

const keyOf = ({ id, project }: { id: string; project: string }): string => `${id}/${project}`

function pastOf(run: RunRow, { result, step }: Ran): Past | null {
  if (result === 'skipped') return null
  return { run: run.id, at: run.startedAt, n: run.n, result, step }
}

/** The batches of the runs, the one that ran last first */
export function batches(index: readonly Indexed[]): BatchRow[] {
  const groups = new Map<string, Indexed[]>()
  for (const run of index) {
    if (run.batch === '') continue
    groups.set(run.batch, [...(groups.get(run.batch) ?? []), run])
  }
  return [...groups].map(([key, runs]) => {
    const [last] = runs
    const counted = runs.filter(counts)
    const cases = new Set(counted.flatMap((run) => run.cases.map(keyOf)))
    return {
      key,
      label: last!.label,
      single: last!.single,
      runs: counted.length,
      cases: cases.size,
      last: rowOf(last!),
    }
  })
}

/** A batch by its key: undefined for one no run is of */
export function batch(index: readonly Indexed[], key: string): BatchDetail | undefined {
  const runs = index.filter((run) => run.batch === key)
  const [last] = runs
  if (last === undefined || key === '') return undefined
  // The oldest first, as a table reads: the newest is the last column
  const counted = runs.filter(counts).toReversed()
  const columns = counted.slice(-SHOWN)
  const rows = new Map<string, BatchDetail['cases'][number]>()
  for (const run of counted) {
    const column = columns.indexOf(run)
    for (const ran of run.cases) {
      const row = rows.get(keyOf(ran)) ?? {
        id: ran.id,
        project: ran.project,
        title: ran.title,
        cells: columns.map(() => null),
        last: null,
      }
      rows.set(keyOf(ran), row)
      // As its newest run names it
      row.title = ran.title ?? row.title
      const past = pastOf(run, ran)
      if (past === null) continue
      row.last = past
      if (column !== -1) row.cells[column] = past
    }
  }
  return {
    key,
    label: last.label,
    single: last.single,
    runs: runs.map(rowOf),
    columns: columns.map(rowOf),
    cases: [...rows.values()].sort((a, b) => keyOf(a).localeCompare(keyOf(b))),
  }
}

/** Every case of the directory with its last result, in whatever batch it ran: the cases the
 *  `catalog` names, the cases directory's, a row a project each ran in, and one row for a case
 *  that never ran. Without a catalog, the cases the runs have */
export function overview(
  index: readonly Indexed[],
  catalog: readonly { id: string; title: string | null }[],
): OverviewCase[] {
  const rows = new Map<string, OverviewCase>()
  const titles = new Map(catalog.map(({ id, title }) => [id, title]))
  for (const run of index.filter(counts).toReversed()) {
    for (const ran of run.cases) {
      // A case whose md is gone is no case of the directory any more
      if (catalog.length > 0 && !titles.has(ran.id)) continue
      const past = pastOf(run, ran)
      if (past === null) continue
      const row = rows.get(keyOf(ran)) ?? {
        id: ran.id,
        project: ran.project,
        title: null,
        last: null,
        history: [],
        runs: 0,
      }
      rows.set(keyOf(ran), row)
      row.title = titles.get(ran.id) ?? ran.title ?? row.title
      row.last = past
      row.history = [...row.history, past].slice(-SHOWN)
      row.runs += 1
    }
  }
  const ran = new Set([...rows.values()].map(({ id }) => id))
  const never = catalog
    .filter(({ id }) => !ran.has(id))
    .map(({ id, title }) => ({ id, project: null, title, last: null, history: [], runs: 0 }))
  return [...rows.values(), ...never].sort(
    (a, b) => a.id.localeCompare(b.id) || (a.project ?? '').localeCompare(b.project ?? ''),
  )
}

/** What came of a case of a run after it: a later run's result of it, or that one of it alone is
 *  under way */
export interface Later {
  run: string
  result: Exclude<CaseResult, 'skipped'> | 'running'
}

/** What came of each case of the run `id` after it, by the case's id/project: the newest later run
 *  that has a result of it, whatever its batch, or that runs it alone and is under way. A trial,
 *  a run that did not end and a case skipped are none. Nothing for a run the index does not have */
export function later(index: readonly Indexed[], id: string): Record<string, Later> {
  const at = index.findIndex((run) => run.id === id)
  if (at === -1) return {}
  const after = index.slice(0, at)
  const found: Record<string, Later> = {}
  for (const ran of index[at]!.cases) {
    for (const run of after) {
      if (run.state === 'running' && !run.partial && run.batch === `case:${ran.id}`) {
        found[keyOf(ran)] = { run: run.id, result: 'running' }
        break
      }
      const past = counts(run) ? run.cases.find((one) => keyOf(one) === keyOf(ran)) : undefined
      if (past !== undefined && past.result !== 'skipped') {
        found[keyOf(ran)] = { run: run.id, result: past.result }
        break
      }
    }
  }
  return found
}
