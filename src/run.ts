// turtle run (A§6.6): the selection as Playwright's command line, and Playwright's test runner in a
// process of its own, on the turtle.config.ts here, which is itself the Playwright config (A§4.12).
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TurtleError } from './errors.ts'

/** turtle run's options, by the names of its flags */
export interface RunOptions {
  case?: string
  tags?: string
  all?: boolean
  project?: string
  'to-step'?: string
  'stop-at-failure'?: boolean
  /** -s: the session whose transcript gets the run */
  session?: string
}

/** Starts Playwright's test runner and returns its exit code. Its stdout goes to stderr on
 *  stdoutToStderr, which keeps stdout for the JSON envelope */
export type Launch = (
  args: readonly string[],
  env: Readonly<Record<string, string>>,
  stdoutToStderr: boolean,
) => number

export const launchPlaywright: Launch = (args, env, stdoutToStderr) => {
  // turtle's own Playwright: turtle.config.ts reaches the same one through turtle-use
  const cli = fileURLToPath(import.meta.resolve('@playwright/test/cli'))
  const { status } = spawnSync(process.execPath, [cli, ...args], {
    env: { ...process.env, ...env },
    stdio: ['inherit', stdoutToStderr ? 2 : 'inherit', 'inherit'],
  })
  return status ?? 1
}

/** text as a pattern that matches it and nothing else */
const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A directory of its own for the run's evidence, under runs/ in `cwd`: named for when the run
 *  started, in UTC, so that the names sort as the runs started, whatever the clock changes did. A
 *  run that starts in the same second as one before gets -2, -3 … */
function runDirectory(cwd: string): string {
  const stamp = new Date().toISOString().slice(0, 19).replaceAll(':', '-')
  mkdirSync(join(cwd, 'runs'), { recursive: true })
  for (let n = 1; ; n += 1) {
    const dir = join(cwd, 'runs', n === 1 ? stamp : `${stamp}-${n}`)
    try {
      // Without recursive, mkdir fails on a directory there already: making it is the check
      mkdirSync(dir)
      return dir
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
}

/** Runs the selected cases, in `cwd`, where turtle.config.ts is, and returns the run's directory,
 *  which the cases write their evidence in; a run that fails names it too */
export function run(
  options: RunOptions,
  { launch, json, cwd }: { launch: Launch; json: boolean; cwd: string },
): { runDir: string } {
  const selected = [options.case !== undefined, options.tags !== undefined, options.all === true]
  if (selected.filter(Boolean).length !== 1) {
    throw new TurtleError('USAGE', 'turtle run takes one of --case <id>, --tags a,b or --all', {
      hint: 'turtle run --all runs every case',
    })
  }
  const toStep = options['to-step']
  if (toStep !== undefined && !/^[1-9]\d*$/.test(toStep)) {
    throw new TurtleError('USAGE', `--to-step takes a step number, not ${toStep}`)
  }
  const tags = options.tags
    ?.split(',')
    .map((tag) => tag.trim())
    .filter((tag) => tag !== '')
  if (tags?.length === 0) {
    throw new TurtleError('USAGE', `--tags takes one tag at least, not '${options.tags}'`, {
      hint: 'turtle run --tags p0,nav runs the cases tagged p0 or nav',
    })
  }

  const args = ['test', '-c', join(cwd, 'turtle.config.ts')]
  if (options.case !== undefined) {
    // Playwright greps a line of the project, the file, the title and the tags. A word of its own,
    // so that APP-NAV-001 is neither APP-NAV-0012 nor the file APP-NAV-001.test.ts
    args.push('--grep', `(?<!\\S)${literal(options.case)}(?!\\S)`)
  }
  if (tags !== undefined) {
    // So is a tag, which the line has space separated from the next: p1 is not p10
    args.push('--grep', `(?<!\\S)@(?:${tags.map(literal).join('|')})(?!\\S)`)
  }
  if (options.project !== undefined) args.push('--project', options.project)
  if (options['stop-at-failure']) args.push('-x', '--retries=0')

  const runDir = runDirectory(cwd)
  const env: Record<string, string> = {
    MOBILEWRIGHT_DISABLE_TELEMETRY: '1',
    TURTLE_RUN_DIR: runDir,
  }
  if (toStep !== undefined) env.TURTLE_TO_STEP = toStep

  const exitCode = launch(args, env, json)
  if (exitCode !== 0) {
    throw new TurtleError('ASSERTION_FAILED', `playwright test exited with ${exitCode}`, {
      hint: "Playwright's output says which test failed, and why",
      data: { runDir },
    })
  }
  return { runDir }
}
