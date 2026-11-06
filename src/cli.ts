#!/usr/bin/env node
// The turtle command line. main() takes its streams and returns the exit code rather than exiting,
// so the tests run it in process. A command is a row of COMMANDS.
import { readFileSync, realpathSync } from 'node:fs'
import type { Writable } from 'node:stream'
import { parseArgs } from 'node:util'
import { EXIT_CODES, TurtleError } from './errors.ts'
import { version } from './index.ts'

export interface CliIo {
  stdout: Writable
  stderr: Writable
}

/** What a command ends with, the same content twice: data for --json, and text for a person,
 *  written as it is, so it ends in its own newline */
interface Output {
  data: unknown
  text: string
}

interface Command {
  name: string
  summary: string
  run: () => Output | Promise<Output>
}

const COMMANDS: readonly Command[] = [
  { name: 'agents', summary: 'print the guide for coding agents', run: agents },
]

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

function parse(argv: readonly string[]) {
  try {
    return parseArgs({
      args: [...argv],
      options: {
        json: { type: 'boolean' },
        quiet: { type: 'boolean', short: 'q' },
        help: { type: 'boolean' },
        version: { type: 'boolean' },
      },
      allowPositionals: true,
    })
  } catch (error) {
    throw new TurtleError('USAGE', (error as Error).message, { hint: USAGE_HINT })
  }
}

function execute(
  flags: { help?: boolean; version?: boolean },
  name: string | undefined,
): Output | Promise<Output> {
  if (flags.version) return { data: { version }, text: `${version}\n` }
  if (flags.help) return help()
  const command = COMMANDS.find((row) => row.name === name)
  if (command === undefined) {
    const message = name === undefined ? 'no command given' : `unknown command: ${name}`
    throw new TurtleError('USAGE', message, {
      hint: USAGE_HINT,
      data: { commands: COMMANDS.map((row) => row.name) },
    })
  }
  return command.run()
}

/** Runs one turtle command and resolves with its exit code. It never calls process.exit() */
export async function main(argv: readonly string[], io: CliIo): Promise<number> {
  // Off argv rather than the parse: a command line that does not parse gets its error as JSON too
  const json = argv.includes('--json')
  try {
    const { values, positionals } = parse(argv)
    const { data, text } = await execute(values, positionals[0])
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

// Run as the turtle command, rather than imported: a test imports main() and calls it. argv[1]
// through realpath, since npm's bin is a symlink and import.meta.filename has its symlinks resolved
if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === import.meta.filename) {
  process.exitCode = await main(process.argv.slice(2), process)
}
