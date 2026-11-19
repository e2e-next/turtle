// turtle quarantine (stage 2): the cases whose failures hold no run back, in quarantine.json at the
// root of the cases repository, beside turtle.config.ts. git keeps it, so that the team and CI read
// the same one. A case in quarantine runs as ever: its failure is marked so, and counts in no exit
// code.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readCase } from './case/load.ts'
import { TurtleError } from './errors.ts'
import { loadConfig } from './load-config.ts'

/** A case in quarantine: why, and since when, a date as YYYY-MM-DD */
export interface Quarantined {
  reason: string
  since: string
}

/** What the command ends with, as cli.ts prints it */
interface Output {
  data: unknown
  text: string
}

const FILE = 'quarantine.json'

/** quarantine.json of the cases repository whose root is `root`: none is an empty one */
export function readQuarantine(root: string): Record<string, Quarantined> {
  const file = join(root, FILE)
  return existsSync(file)
    ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, Quarantined>)
    : {}
}

/** Sorted by id, so that a change is a line of its diff */
function writeQuarantine(root: string, entries: Record<string, Quarantined>): void {
  const sorted = Object.fromEntries(Object.entries(entries).sort(([a], [b]) => a.localeCompare(b)))
  writeFileSync(join(root, FILE), `${JSON.stringify(sorted, null, 2)}\n`)
}

/** A day, as quarantine.json writes it, in this machine's time */
function dayOf(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

const USAGE_TEXT = 'turtle quarantine takes add <id> --reason "…", rm <id> or list'

/** turtle quarantine add <id> --reason "…" | rm <id> | list, in the directory `cwd` */
export async function quarantine(
  args: readonly string[],
  { reason }: { reason?: string },
  { cwd, now = () => new Date() }: { cwd: string; now?: () => Date },
): Promise<Output> {
  const [action, id, ...rest] = args
  const entries = readQuarantine(cwd)
  if (action === 'list' && id === undefined) return list(entries)
  if (rest.length > 0 || id === undefined || (action !== 'add' && action !== 'rm')) {
    throw new TurtleError('USAGE', USAGE_TEXT, { hint: 'turtle --help lists the commands' })
  }
  if (action === 'rm') {
    if (entries[id] === undefined) {
      throw new TurtleError('USAGE', `${id} is not in quarantine`, {
        hint: 'turtle quarantine list lists the cases that are',
      })
    }
    const { [id]: gone, ...left } = entries
    writeQuarantine(cwd, left)
    return { data: { removed: id, ...gone }, text: `${id} is out of quarantine\n` }
  }
  if (reason === undefined || reason.trim() === '') {
    throw new TurtleError('USAGE', 'turtle quarantine add takes --reason "…": why the case is in', {
      hint: 'turtle quarantine add APP-NAV-001 --reason "the tab bar is being redone"',
    })
  }
  // A case that has no md is no case: CASE_NOT_FOUND, which says where turtle looked
  readCase((await loadConfig(cwd)).metadata.turtle.cases, id)
  // In already: the reason is the new one, and it has been in since it went in
  const since = entries[id]?.since ?? dayOf(now())
  writeQuarantine(cwd, { ...entries, [id]: { reason: reason.trim(), since } })
  return {
    data: { added: id, reason: reason.trim(), since },
    text: `${id} is in quarantine since ${since}: ${reason.trim()}\n`,
  }
}

function list(entries: Record<string, Quarantined>): Output {
  const cases = Object.entries(entries).map(([id, { reason, since }]) => ({ id, reason, since }))
  const lines =
    cases.length === 0
      ? ['no case is in quarantine']
      : cases.map(({ id, reason, since }) => `${id}  since ${since}  ${reason}`)
  return { data: { cases }, text: `${lines.join('\n')}\n` }
}
