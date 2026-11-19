// The cases' history on this machine (stage 2): runs/stats.json, which each turtle run brings up to
// date and git does not keep, as this machine's runs are no other's. turtle stats lists each case:
// when it passed last, how many times in a row it has failed since, how often it passed of its last
// runs, and how long it has been in quarantine; and points out the stale ones, in quarantine or
// without a pass for longer than the config's days.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CaseResult } from './contracts.ts'
import { TurtleError } from './errors.ts'
import { loadConfig } from './load-config.ts'
import { readQuarantine } from './quarantine.ts'
import type { RunRecord } from './report/reporter.ts'

/** A run of a case, as stats.json keeps it: when the run started, how the case ended, and how
 *  often it ran again first, where it did */
interface Ran {
  at: string
  result: Exclude<CaseResult, 'skipped'>
  retries?: number
}

/** A case of a project: its last runs, the window's worth, oldest first; and what the window may
 *  have let go of: when it passed last, when it ran first, and how many times in a row it has
 *  failed since it passed */
interface History {
  runs: Ran[]
  lastPassedAt: string | null
  firstRunAt: string
  failing: number
}

/** stats.json: each case, by id, then by project */
type Stats = Record<string, Record<string, History>>

/** What the command ends with, as cli.ts prints it */
interface Output {
  data: unknown
  text: string
}

/** The defaults, where turtle.config.ts gives none */
export const WINDOW = 20
export const STALE_DAYS = 14

const FILE = 'stats.json'

/** runs/stats.json: one that is no JSON is CONFIG_INVALID, which names it */
function readStats(runs: string): Stats {
  const file = join(runs, FILE)
  if (!existsSync(file)) return {}
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Stats
  } catch (error) {
    throw new TurtleError('CONFIG_INVALID', `${file} is no JSON: ${(error as Error).message}`, {
      hint: `delete ${file}, and the next turtle run starts the history over`,
    })
  }
}

/** Brings runs/stats.json up to date with a run: each case that ran, the last `window` of its runs
 *  kept. A case that did not run is no run of it */
export function updateStats(runs: string, run: RunRecord, window = WINDOW): void {
  const stats = readStats(runs)
  for (const { id, project, result, retries } of run.cases) {
    if (result === 'skipped') continue
    const history: History = (stats[id] ??= {})[project] ?? {
      runs: [],
      lastPassedAt: null,
      firstRunAt: run.startedAt,
      failing: 0,
    }
    const ran: Ran = { at: run.startedAt, result, ...(retries > 0 && { retries }) }
    history.runs = [...history.runs, ran].slice(-window)
    if (result !== 'failed') history.lastPassedAt = run.startedAt
    history.failing = result === 'failed' ? history.failing + 1 : 0
    stats[id][project] = history
  }
  const sorted = Object.fromEntries(Object.entries(stats).sort(([a], [b]) => a.localeCompare(b)))
  writeFileSync(join(runs, FILE), `${JSON.stringify(sorted, null, 2)}\n`)
}

const DAY = 86_400_000

/** Whole days from one time to another, either a date or a time */
const days = (from: string, to: Date) => Math.floor((to.getTime() - new Date(from).getTime()) / DAY)

/** A day in quarantine.json, as this machine's midnight */
const dayStart = (day: string) => {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year!, month! - 1, date!).toISOString()
}

/** turtle stats, in the directory `cwd` */
export async function stats({
  cwd,
  now = () => new Date(),
}: {
  cwd: string
  now?: () => Date
}): Promise<Output> {
  const { turtle } = (await loadConfig(cwd)).metadata
  const staleDays = turtle.stats?.staleDays ?? STALE_DAYS
  const quarantine = readQuarantine(cwd)
  const today = now()
  const cases = Object.entries(readStats(turtle.runs)).flatMap(([id, projects]) =>
    Object.entries(projects).map(([project, { runs, lastPassedAt, firstRunAt, failing }]) => {
      const passed = runs.filter(({ result }) => result !== 'failed').length
      const held = quarantine[id]
      const quarantinedDays = held === undefined ? null : days(dayStart(held.since), today)
      // Without a pass for a while: since the last, or since it ran first
      const unpassed = days(lastPassedAt ?? firstRunAt, today)
      const stale = [
        ...(quarantinedDays !== null && quarantinedDays > staleDays
          ? [`in quarantine for ${quarantinedDays} days`]
          : []),
        ...(unpassed > staleDays
          ? [lastPassedAt === null ? `no pass in ${unpassed} days` : `no pass for ${unpassed} days`]
          : []),
      ]
      return {
        id,
        project,
        lastPassedAt,
        failing,
        passed,
        runs: runs.length,
        quarantinedDays,
        stale,
      }
    }),
  )
  const projects = new Set(cases.map(({ project }) => project)).size > 1
  const name = ({ id, project }: { id: string; project: string }) =>
    projects ? `${id} (${project})` : id
  const lines = cases.map((each) =>
    [
      name(each),
      each.lastPassedAt === null ? 'never passed' : `passed last ${each.lastPassedAt}`,
      `${each.failing} failed in a row`,
      `${each.passed} of the last ${each.runs} passed`,
      ...(each.quarantinedDays === null ? [] : [`in quarantine ${each.quarantinedDays} days`]),
    ].join('  '),
  )
  const stale = cases.filter((each) => each.stale.length > 0)
  if (cases.length === 0) lines.push(`no run in ${turtle.runs} yet`)
  if (stale.length > 0) {
    lines.push('', `stale, over ${staleDays} days:`)
    for (const each of stale) lines.push(`  ${name(each)}: ${each.stale.join(', ')}`)
  }
  return { data: { cases, staleDays }, text: `${lines.join('\n')}\n` }
}
