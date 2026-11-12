// turtle init (spec, CLI): what a project of cases starts from, in the directory it runs in. The
// config and the interrupt registry to fill in, an example case, the directories, and .gitignore's
// entries; with --claude or --codex, a Skill that sends the agent to `turtle agents`, which prints
// the guide of the version installed: a pointer, not a copy, which would freeze at the version it
// was copied from (spec, revision 7). A file there already stays as it is: init says it skipped it.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { commonjsHint } from './load-config.ts'

/** What the command ends with, as cli.ts prints it */
interface Output {
  data: unknown
  text: string
}

/** turtle init's options, by the names of its flags */
export interface InitOptions {
  claude?: boolean
  codex?: boolean
}

/** Where each file goes in the project, and the template in assets/templates it copies */
type Files = Record<string, string>

const PROJECT: Files = {
  'turtle.config.ts': 'turtle.config.ts',
  'interrupts.ts': 'interrupts.ts',
  'cases/EXAMPLE-001.md': 'EXAMPLE-001.md',
}

const CLAUDE: Files = { '.claude/skills/turtle/SKILL.md': 'SKILL.md' }

/** Codex 0.166.0 finds a project's skills in .agents/skills, and reads its .codex/config.toml once
 *  it trusts the project: the permission profile that lets mobilecli work in its sandbox */
const CODEX: Files = {
  '.agents/skills/turtle/SKILL.md': 'SKILL.md',
  '.codex/config.toml': 'codex-config.toml',
}

const DIRECTORIES = ['tests/', 'scenarios/']

/** A snapshot holds the App's login, and a run's evidence what the App showed: neither goes to git */
const IGNORED = ['.turtle/', 'runs/']

/** The line in AGENTS.md, which Codex reads by itself, that sends it to the guide */
const POINTER =
  'Working on turtle cases, cases/*.md and their tests? Run `npx turtle agents` first, and ' +
  'follow the guide it prints.'

const TEMPLATES = new URL('../assets/templates/', import.meta.url)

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

/** turtle init [--claude] [--codex], in the directory `cwd` */
export function init({ claude, codex }: InitOptions, { cwd }: { cwd: string }): Output {
  const data = { created: [] as string[], appended: [] as string[], skipped: [] as string[] }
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

  const files = { ...PROJECT, ...(claude && CLAUDE), ...(codex && CODEX) }
  // The judge and the executor of the agent named, Claude Code's of the two
  const agent = claude ? 'claude' : codex ? 'codex' : undefined
  for (const [path, template] of Object.entries(files)) {
    const target = join(cwd, path)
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
  append('.gitignore', IGNORED, `it has ${IGNORED.join(' and ')} already`)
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
