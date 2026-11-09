#!/usr/bin/env node
// The turtle command line. main() takes its streams and what it starts, and returns the exit code
// rather than exiting, so the tests run it in process. A command is a row of COMMANDS, with the
// options it takes.
import { readFileSync, realpathSync } from 'node:fs'
import type { Writable } from 'node:stream'
import { type ParseArgsOptionsConfig, parseArgs } from 'node:util'
import { type Adb, adb } from './engine/android.ts'
import { EXIT_CODES, TurtleError } from './errors.ts'
import { type Launch, launchPlaywright, type RunOptions, run } from './run.ts'
import { type SnapshotOptions, snapshot } from './snapshot.ts'
import { version } from './version.ts'

export interface CliIo {
  stdout: Writable
  stderr: Writable
}

/** What a command starts or reads, which a test swaps for a fake */
export interface CliDeps {
  launch: Launch
  adb: Adb
  /** Where turtle.config.ts is: the directory turtle runs in */
  cwd: string
}

/** What a command ends with, the same content twice: data for --json, and text for a person,
 *  written as it is, so it ends in its own newline */
interface Output {
  data: unknown
  text: string
}

/** The parsed options: a string for one that takes a value, true for a flag */
type Values = Record<string, string | boolean | undefined>

interface Command {
  name: string
  summary: string
  options?: ParseArgsOptionsConfig
  /** Whether it takes the words after its name, which run() gets as args */
  takesArgs?: boolean
  run: (
    values: Values,
    context: { json: boolean; deps: CliDeps; args: string[] },
  ) => Output | Promise<Output>
}

const COMMANDS: readonly Command[] = [
  { name: 'agents', summary: 'print the guide for coding agents', run: agents },
  {
    name: 'run',
    summary:
      'run cases: --case <id> | --tags a,b | --all ' +
      '[--project p] [--to-step n] [--stop-at-failure] [-s S]',
    options: {
      case: { type: 'string' },
      tags: { type: 'string' },
      all: { type: 'boolean' },
      project: { type: 'string' },
      'to-step': { type: 'string' },
      'stop-at-failure': { type: 'boolean' },
      session: { type: 'string', short: 's' },
    },
    // Playwright reports the run itself, on the terminal
    run: (values, { json, deps }) => ({
      data: run(values as RunOptions, { launch: deps.launch, json }),
      text: '',
    }),
  },
  {
    name: 'snapshot',
    summary: "the App's data: save <name> [--serial s] [--force] | list | rm <name>",
    options: { serial: { type: 'string' }, force: { type: 'boolean' } },
    takesArgs: true,
    run: (values, { deps, args }) => snapshot(args, values as SnapshotOptions, deps),
  },
]

/** The options every command takes. None takes a value */
const GLOBAL_OPTIONS = {
  json: { type: 'boolean' },
  quiet: { type: 'boolean', short: 'q' },
  help: { type: 'boolean' },
  version: { type: 'boolean' },
} as const satisfies ParseArgsOptionsConfig

const USAGE_HINT = 'turtle --help lists the commands and options'

/** The guide this version ships. As it is, since it gets redirected into files other tools read */
function agents(): Output {
  // Relative to this module, which sits one level down as src/cli.ts and as dist/cli.js alike
  const guide = readFileSync(new URL('../assets/SKILL.md', import.meta.url), 'utf8')
  return { data: { guide }, text: guide }
}

function help(): Output {
  const text = [
    'Usage: turtle <command> [--json] [-q]',
    '',
    'Commands:',
    ...COMMANDS.map(({ name, summary }) => `  ${name.padEnd(12)}${summary}`),
    '',
    'Options:',
    '  --json      print one JSON envelope on stdout, failures included',
    '  -q          print no text on success',
    '  --help      print this help',
    '  --version   print the version',
    '',
  ].join('\n')
  return { data: { help: text }, text }
}

function parse(argv: readonly string[]): { values: Values; positionals: string[] } {
  // Only the global flags can come before the command, so its name is the first word that is not a
  // flag: the options it takes are known before the parse
  const name = argv.find((arg) => !arg.startsWith('-'))
  const command = COMMANDS.find((row) => row.name === name)
  try {
    return parseArgs({
      args: [...argv],
      options: { ...GLOBAL_OPTIONS, ...command?.options },
      allowPositionals: true,
    }) as { values: Values; positionals: string[] }
  } catch (error) {
    throw new TurtleError('USAGE', (error as Error).message, { hint: USAGE_HINT })
  }
}

function execute(
  values: Values,
  [name, ...rest]: string[],
  context: { json: boolean; deps: CliDeps },
): Output | Promise<Output> {
  if (values.version) return { data: { version }, text: `${version}\n` }
  if (values.help) return help()
  const command = COMMANDS.find((row) => row.name === name)
  if (command === undefined) {
    const message = name === undefined ? 'no command given' : `unknown command: ${name}`
    throw new TurtleError('USAGE', message, {
      hint: USAGE_HINT,
      data: { commands: COMMANDS.map((row) => row.name) },
    })
  }
  if (rest.length > 0 && !command.takesArgs) {
    throw new TurtleError('USAGE', `${name} takes no argument: ${rest.join(' ')}`, {
      hint: USAGE_HINT,
    })
  }
  return command.run(values, { ...context, args: rest })
}

/** Runs one turtle command and resolves with its exit code. It never calls process.exit(). What
 *  `given` leaves out is the real thing */
export async function main(
  argv: readonly string[],
  io: CliIo,
  given: Partial<CliDeps> = {},
): Promise<number> {
  const deps: CliDeps = { launch: launchPlaywright, adb, cwd: process.cwd(), ...given }
  // Off argv rather than the parse: a command line that does not parse gets its error as JSON too
  const json = argv.includes('--json')
  try {
    const { values, positionals } = parse(argv)
    const { data, text } = await execute(values, positionals, { json, deps })
    if (json) io.stdout.write(`${JSON.stringify({ ok: true, data, warnings: [] })}\n`)
    else if (!values.quiet) io.stdout.write(text)
    return 0
  } catch (error) {
    if (!(error instanceof TurtleError)) throw error
    const { code, message, hint, data } = error
    if (json) {
      io.stdout.write(`${JSON.stringify({ ok: false, error: { code, message, hint, data } })}\n`)
    } else {
      const lines = [`${code}: ${message}`]
      if (hint !== undefined) lines.push(`hint: ${hint}`)
      if (data !== undefined) lines.push(`data: ${JSON.stringify(data)}`)
      io.stderr.write(`${lines.join('\n')}\n`)
    }
    return EXIT_CODES[code]
  }
}

/** Node warns, once, that its type stripping is experimental, the first time it loads a .ts file:
 *  turtle.config.ts, for the commands that read it. The warning is about Node, and nothing the user
 *  can act on, so it is dropped; every other warning goes on to the handlers Node installed, which
 *  print it as ever */
export function dropTypeStrippingWarning(): void {
  const handlers = process.listeners('warning')
  process.removeAllListeners('warning')
  process.on('warning', (warning) => {
    const typeStripping =
      warning.name === 'ExperimentalWarning' && warning.message.startsWith('Type Stripping ')
    if (!typeStripping) for (const handler of handlers) handler(warning)
  })
}

// Run as the turtle command, rather than imported: a test imports main() and calls it. argv[1]
// through realpath, since npm's bin is a symlink and import.meta.filename has its symlinks resolved
if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === import.meta.filename) {
  dropTypeStrippingWarning()
  process.exitCode = await main(process.argv.slice(2), process)
}
