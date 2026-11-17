// The Skill an agent loads for turtle (iter-1), where Claude Code and Codex look for it: a project's,
// which turtle init writes as a pointer to `turtle agents`, the guide of the turtle installed there;
// and a user's, the guide itself, which a pointer cannot be: `npx turtle` outside a project with
// turtle-use runs npm's unrelated package of that name. Each carries the version of the turtle it
// came from, which init upgrades and doctor checks against the CLI's.
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { readFront, text } from './case/front.ts'

export type Agent = 'claude' | 'codex'

/** Where each agent finds a skill named turtle, under a project or the user's home: Codex 0.166.0
 *  and on read .agents/skills in both */
export const SKILL_PATHS: Record<Agent, string> = {
  claude: '.claude/skills/turtle/SKILL.md',
  codex: '.agents/skills/turtle/SKILL.md',
}

/** A Skill file as turtle reads it */
export interface SkillFile {
  /** name: turtle in its front matter */
  turtle: boolean
  /** A pointer to `turtle agents`, or the guide itself */
  kind: 'pointer' | 'guide'
  /** Of its front matter, null for one written before turtle had one */
  version: string | null
  /** Where a symbolic link leads, which the file follows */
  link?: string
}

/** The Skill at `path`, or null where there is none */
export function readSkill(path: string): SkillFile | null {
  if (!existsSync(path)) return null
  const link = lstatSync(path).isSymbolicLink() ? realpathSync(path) : undefined
  // As turtle reads every front matter (iter-2): a version in quotes, or a file with CRLF line
  // ends, is read as it says
  const source = readFileSync(path, 'utf8').split(/\r?\n/)
  const front = readFront(source)
  const doc = front.kind === 'ok' ? front.doc : undefined
  const body = front.kind === 'ok' ? source.slice(front.end).join('\n') : ''
  return {
    turtle: text(doc?.get('name')) === 'turtle',
    kind:
      body.includes('npx turtle agents') && body.trim().split('\n').length <= 3
        ? 'pointer'
        : 'guide',
    version: text(doc?.get('version')) ?? null,
    ...(link !== undefined && { link }),
  }
}

/** -1, 0 or 1 as `a` is older than, the same as or newer than `b`, by x.y.z, then by what follows
 *  a hyphen, which a release has none of and is newer than (iter-2); none is the oldest */
export function compareVersions(a: string | null, b: string | null): number {
  if (a === b) return 0
  if (a === null) return -1
  if (b === null) return 1
  const [[coreA = '', preA], [coreB = '', preB]] = [a, b].map((version) => {
    const at = version.indexOf('-')
    return at < 0 ? [version, undefined] : [version.slice(0, at), version.slice(at + 1)]
  }) as [[string, string | undefined], [string, string | undefined]]
  const [x, y] = [coreA, coreB].map((core) => core.split('.').map((part) => Number(part) || 0))
  for (let i = 0; i < Math.max(x!.length, y!.length); i += 1) {
    const d = (x![i] ?? 0) - (y![i] ?? 0)
    if (d !== 0) return Math.sign(d)
  }
  if (preA === preB) return 0
  if (preA === undefined) return 1
  if (preB === undefined) return -1
  return Math.sign(preA.localeCompare(preB, 'en', { numeric: true }))
}

/** Each place a Skill can be, by who reads it: the project's, then the user's */
export function skillPlaces(
  cwd: string,
  home: string,
): { where: string; agent: Agent; path: string }[] {
  return (['project', 'user'] as const).flatMap((where) =>
    (Object.entries(SKILL_PATHS) as [Agent, string][]).map(([agent, path]) => ({
      where,
      agent,
      path: join(where === 'project' ? cwd : home, path),
    })),
  )
}
