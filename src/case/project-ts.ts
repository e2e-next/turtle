// Which project a ts is of (ios-case-two-platforms): a case has one ts every project runs, and a
// project may have one of its own, tests/<id>.<project>.test.ts, beside it. The config leaves out of
// each project the others' and the shared one its own stands for; sync checks the same names.
import { existsSync, readdirSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

export const TS = /\.(?:test|spec)\.ts$/

/** The project whose name the file carries before .test.ts, the longest of those that fit, or null
 *  for a ts every project runs */
export function projectOf(file: string, projects: readonly string[]): string | null {
  const stem = basename(file).replace(TS, '')
  const fits = projects.filter((name) => stem.endsWith(`.${name}`) && stem.length > name.length + 1)
  return fits.sort((a, b) => b.length - a.length)[0] ?? null
}

/** The shared ts a project's own stands for: the same name without the project's, beside it */
export function sharedOf(file: string, project: string): string {
  const [suffix] = TS.exec(file)!
  const stem = basename(file).slice(0, -suffix.length)
  return join(dirname(file), `${stem.slice(0, -(project.length + 1))}${suffix}`)
}

/** The ts files under `dir`, at any depth, as Playwright finds them */
export function tsFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((name) => TS.test(name))
    .sort()
    .map((name) => join(dir, name))
}

/** What each project leaves out, each file an exact match of its absolute path: Playwright takes a
 *  string for a glob, which a directory named with [ ] or ( ) would not match, and matches it
 *  without case. The other projects' own ts, and the shared ts its own stand for. A project with
 *  nothing to leave out is not in the map */
export function ignoredByProject(dir: string, projects: readonly string[]): Map<string, RegExp[]> {
  const ignored = new Map<string, RegExp[]>()
  const add = (project: string, file: string) =>
    ignored.set(project, [
      ...(ignored.get(project) ?? []),
      new RegExp(`^${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
    ])
  for (const file of tsFiles(dir)) {
    const owner = projectOf(file, projects)
    if (owner === null) continue
    add(owner, sharedOf(file, owner))
    for (const project of projects) if (project !== owner) add(project, file)
  }
  return ignored
}
