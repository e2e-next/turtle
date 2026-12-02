// turtle init (spec, CLI): what a project of cases starts from, in the directory it runs in. The
// config and the interrupt registry to fill in, an example case, the directories, and .gitignore's
// entries; with --claude or --codex, a Skill that sends the agent to `turtle agents`, which prints
// the guide of the version installed: a pointer, not a copy, which would freeze at the version it
// was copied from (spec, revision 7). A file there already stays as it is: init says it skipped it.
// Save a turtle Skill of an older version, which it upgrades (iter-1); and --user puts the guide
// itself where the agent reads the user's skills, for every repository, which a pointer cannot be.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { TurtleError } from './errors.ts'
import { commonjsHint } from './load-config.ts'
import { compareVersions, readSkill, SKILL_PATHS } from './skill.ts'
import { version } from './version.ts'

/** What the command ends with, as cli.ts prints it */
interface Output {
  data: unknown
  text: string
}

/** turtle init's options, by the names of its flags */
export interface InitOptions {
  claude?: boolean
  codex?: boolean
  /** The guide in the user's skills, rather than a project here (iter-1) */
  user?: boolean
  /** The whole project out of git: .gitignore is * (app-repo-layout) */
  local?: boolean
}

/** Where each file goes in the project, and the template in assets/templates it copies */
type Files = Record<string, string>

const PROJECT: Files = {
  'turtle.config.ts': 'turtle.config.ts',
  'interrupts.ts': 'interrupts.ts',
  'cases/EXAMPLE-001.md': 'EXAMPLE-001.md',
}

const CLAUDE: Files = { [SKILL_PATHS.claude]: 'SKILL.md' }

/** Codex 0.166.0 finds a project's skills in .agents/skills, and reads its .codex/config.toml once
 *  it trusts the project: the permission profile that lets mobilecli work in its sandbox */
const CODEX: Files = {
  [SKILL_PATHS.codex]: 'SKILL.md',
  '.codex/config.toml': 'codex-config.toml',
}

const DIRECTORIES = ['tests/', 'scenarios/']

/** A snapshot holds the App's login, and a run's evidence what the App showed: neither goes to git,
 *  nor what npm installs. With --local, nothing of the project does (app-repo-layout) */
const IGNORED = ['.turtle/', 'runs/', 'node_modules/']
const LOCAL = ['*']

/** The line in AGENTS.md, which Codex reads by itself, that sends it to the guide */
const POINTER =
  'Working on turtle cases, cases/*.md and their tests? Run `npx turtle agents` first, and ' +
  'follow the guide it prints.'

const TEMPLATES = new URL('../assets/templates/', import.meta.url)

/** The guide itself, which `turtle agents` prints */
const GUIDE = new URL('../assets/SKILL.md', import.meta.url)

/** Adds the lines a file lacks at its end, after a blank line, which keeps them out of a paragraph
 *  of a md before them; makes the file when there is none. Resolves with the lines it added */
function addLines(file: string, lines: string[]): string[] {
  const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const has = new Set(text.split('\n').map((line) => line.trim()))
  const missing = lines.filter((line) => !has.has(line))
  if (missing.length > 0) {
    const gap = text === '' || text.endsWith('\n\n') ? '' : text.endsWith('\n') ? '\n' : '\n\n'
    appendFileSync(file, `${gap}${missing.join('\n')}\n`)
  }
  return missing
}

/** The commented judge and executor of the config's template, where it says init writes them */
const COMMENTED_AI =
  /^ {2}\/\/ expect\.ai's judge and agent\.act's executor, headless[\s\S]*?\n\n(?= {2}projects: \[)/m

/** The config with the agent's judge and executor in place of the commented ones (local-ai-core,
 *  design 3): headless commands on the agent's subscription */
function withAi(config: string, agent: 'claude' | 'codex'): string {
  const ai = readFileSync(new URL(`ai-${agent}.txt`, TEMPLATES), 'utf8')
  return config.replace(COMMENTED_AI, `${ai}\n`)
}

/** turtle init [--claude] [--codex] [--local] [--user], in the directory `cwd`; --user in `home` */
export function init(
  { claude, codex, user, local }: InitOptions,
  { cwd, home = homedir() }: { cwd: string; home?: string },
): Output {
  const data = {
    created: [] as string[],
    appended: [] as string[],
    skipped: [] as string[],
    upgraded: [] as string[],
  }
  const lines: string[] = []
  const created = (path: string) => {
    data.created.push(path)
    lines.push(`created ${path}`)
  }
  const skipped = (path: string, why: string) => {
    data.skipped.push(path)
    lines.push(`skipped ${path}: ${why}`)
  }
  const append = (path: string, wanted: string[], why: string) => {
    const existed = existsSync(join(cwd, path))
    const added = addLines(join(cwd, path), wanted)
    if (added.length === 0) return skipped(path, why)
    if (!existed) return created(path)
    data.appended.push(path)
    lines.push(`added to ${path}: ${added.join(', ')}`)
  }

  /** A Skill where there is none, or over a turtle Skill of an older version, of the kind it is:
   *  a pointer or the guide. A link follows its file, and a skill of another name is not turtle's */
  const skill = (target: string, path: string, kind: 'pointer' | 'guide') => {
    const found = readSkill(target)
    const content = (of: 'pointer' | 'guide') =>
      readFileSync(of === 'pointer' ? new URL('SKILL.md', TEMPLATES) : GUIDE, 'utf8')
    if (found === null) {
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, content(kind))
      return created(path)
    }
    if (found.link !== undefined)
      return skipped(path, `it links to ${found.link}, which it follows`)
    if (!found.turtle) return skipped(path, 'its name is not turtle')
    // The user's has to be the guide: a pointer there runs npm's turtle outside a turtle project
    const now = kind === 'guide' ? 'guide' : found.kind
    const order = compareVersions(found.version, version)
    if (order === 0 && found.kind === now) return skipped(path, `it is version ${version} already`)
    if (order > 0) {
      return skipped(path, `it is version ${found.version}, newer than this turtle's ${version}`)
    }
    writeFileSync(target, content(now))
    data.upgraded.push(path)
    lines.push(`upgraded ${path}: ${found.version ?? 'no version'} → ${version}`)
  }

  if (user) {
    if (!claude && !codex) {
      throw new TurtleError('USAGE', 'init --user takes --claude, --codex or both', {
        hint: 'turtle init --user --claude puts the guide in ~/.claude/skills/turtle',
      })
    }
    const agents = [...(claude ? ['claude' as const] : []), ...(codex ? ['codex' as const] : [])]
    for (const agent of agents) {
      skill(join(home, SKILL_PATHS[agent]), `~/${SKILL_PATHS[agent]}`, 'guide')
    }
    lines.push('Every repository has the Skill now: in a project, turtle doctor checks its version')
    return { data, text: `${lines.join('\n')}\n` }
  }

  const files = { ...PROJECT, ...(claude && CLAUDE), ...(codex && CODEX) }
  // The judge and the executor of the agent named, Claude Code's of the two
  const agent = claude ? 'claude' : codex ? 'codex' : undefined
  for (const [path, template] of Object.entries(files)) {
    const target = join(cwd, path)
    if (path === SKILL_PATHS.claude || path === SKILL_PATHS.codex) {
      skill(target, path, 'pointer')
      continue
    }
    if (existsSync(target)) {
      skipped(path, 'it exists, and init overwrites nothing')
      continue
    }
    mkdirSync(dirname(target), { recursive: true })
    const content = readFileSync(new URL(template, TEMPLATES), 'utf8')
    writeFileSync(
      target,
      path === 'turtle.config.ts' && agent !== undefined ? withAi(content, agent) : content,
    )
    created(path)
  }
  for (const directory of DIRECTORIES) {
    if (existsSync(join(cwd, directory))) {
      skipped(directory, 'it exists')
      continue
    }
    mkdirSync(join(cwd, directory))
    created(directory)
  }
  const ignored = local ? LOCAL : IGNORED
  append('.gitignore', ignored, `it has ${ignored.join(', ')} already`)
  if (codex) {
    append('AGENTS.md', [POINTER], 'it has the line already')
    lines.push(
      'Codex reads .codex/config.toml, which lets mobilecli write ~/.mobilecli and reach the ' +
        'device, only in a project it trusts: trust this one when Codex asks',
    )
  }
  // What every command that reads turtle.config.ts would fail with, said before the first
  const commonjs = commonjsHint(cwd)
  if (commonjs !== undefined) lines.push(commonjs)
  lines.push(
    'Next: change the project in turtle.config.ts to your device and App, then run npx turtle doctor',
  )
  return { data, text: `${lines.join('\n')}\n` }
}
