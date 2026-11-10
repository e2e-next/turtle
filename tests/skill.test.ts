// assets/SKILL.md, the guide `turtle agents` prints, is an interface twice over: the instruction
// source of A§6.12, which a later version cuts at its ## headings into a system prompt, and a
// summary of the CLI, which it must not drift from as the CLI changes.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Writable } from 'node:stream'
import { test } from 'node:test'
import { main } from '../src/cli.ts'
import { EXIT_CODES } from '../src/errors.ts'

const GUIDE = readFileSync(new URL('../assets/SKILL.md', import.meta.url), 'utf8')

/** The ten sections of A§6.12, in order */
const SECTIONS = [
  'What turtle is',
  'Translating a case',
  'Locators',
  'Assertions',
  'Commands',
  'Errors',
  'Triage',
  'Never',
  'Writing a case md',
  'Interrupts',
]

interface Section {
  heading: string
  /** Its lines outside its code blocks */
  text: string[]
  /** Its code blocks, each without its fences */
  code: string[]
}

/** The guide cut at its ## headings, as the instruction source cuts it: a ## line in a code block,
 *  a template's, is code and no heading */
function sections(): Section[] {
  const found: Section[] = []
  let block: string[] | undefined
  for (const line of GUIDE.split('\n')) {
    if (line.trimStart().startsWith('```')) {
      if (block !== undefined) found.at(-1)?.code.push(block.join('\n'))
      block = block === undefined ? [] : undefined
    } else if (block !== undefined) {
      block.push(line)
    } else if (line.startsWith('## ')) {
      found.push({ heading: line.slice(3), text: [], code: [] })
    } else {
      found.at(-1)?.text.push(line)
    }
  }
  return found
}

const section = (heading: string): Section =>
  sections().find((candidate) => candidate.heading === heading)!

test('outside its code blocks, the guide has the ten ## sections of A§6.12, in order, and no other', () => {
  assert.deepEqual(
    sections().map(({ heading }) => heading),
    SECTIONS,
  )
})

test('the templates of Writing a case md are code blocks, so that their ## lines are no sections', () => {
  const templates = section('Writing a case md').code.filter((block) => /^## /m.test(block))

  assert.equal(templates.length, 2)
  assert.ok(templates.some((block) => block.includes('## 步骤')))
  assert.ok(templates.some((block) => block.includes('## Steps')))
})

/** main() in process: its exit code, and what it wrote on stdout */
async function turtle(...argv: string[]): Promise<{ code: number; out: string }> {
  let out = ''
  const stdout = new Writable({
    write(chunk, _encoding, done) {
      out += String(chunk)
      done()
    },
  })
  const stderr = new Writable({ write: (_chunk, _encoding, done) => done() })
  return { code: await main(argv, { stdout, stderr }), out }
}

test('each npx turtle line of Commands names a command the CLI has, with options that command takes', async () => {
  const { out: help } = await turtle('--help')
  const commands = [...help.matchAll(/^ {2}([a-z]\S*)/gm)].map(([, name]) => name)
  const lines = section('Commands')
    .code.join('\n')
    .split('\n')
    .filter((line) => line.startsWith('npx turtle '))

  assert.ok(lines.length > 10, lines.join('\n'))
  for (const line of lines) {
    // The usage before what the line says of it: its words, with [ ] and | left out
    const [usage = ''] = line.slice('npx turtle '.length).split(/ {2,}/)
    const words = usage
      .replace(/[[\]|]/g, ' ')
      .trim()
      .split(/\s+/)
    if (!words[0]!.startsWith('-')) assert.ok(commands.includes(words[0]!), line)
    // With --help, the command line is parsed with the command's options, and nothing runs
    assert.equal((await turtle(...words, '--help')).code, 0, line)
  }
})

test('Commands names the commands of this version, and run takes --project', () => {
  const commands = section('Commands').code.join('\n')
  for (const usage of [
    /^npx turtle init\b/m,
    /^npx turtle doctor\b/m,
    /^npx turtle lint\b/m,
    /^npx turtle sync --check \| --accept/m,
    /^npx turtle triage .*--last/m,
    /^npx turtle session open .*--case/m,
    /^npx turtle run --case <id> .*--project/m,
  ]) {
    assert.match(commands, usage)
  }
})

test('each row of the Errors table names codes of errors.ts with their exit code, the codes of this version among them', () => {
  const rows = section('Errors')
    .text.filter((line) => line.startsWith('| `'))
    .map((line) => {
      const [, codes = '', exit = ''] = line.split('|')
      return {
        codes: [...codes.matchAll(/`([A-Z_]+)`/g)].map(([, code]) => code),
        exit: exit.trim(),
      }
    })
  const named = rows.flatMap(({ codes }) => codes)

  assert.ok(rows.length > 10)
  for (const { codes, exit } of rows) {
    for (const code of codes) {
      assert.equal(String(EXIT_CODES[code as keyof typeof EXIT_CODES]), exit, code)
    }
  }
  for (const code of [
    'TUNNEL_UNREACHABLE',
    'UNMATCHED_REQUEST',
    'APP_CRASHED',
    'CASE_NOT_FOUND',
    'SYNC_DRIFT',
    'SYNC_UNLOCKED',
    'LINT_FAILED',
  ]) {
    assert.ok(named.includes(code), code)
  }
})

test('the guide has the network matchers of expect.ts and the redaction they read, and no longer says there are none', () => {
  for (const matcher of [
    'toHaveStatus(',
    'toHaveJson(',
    'toHaveHeader(',
    'toHaveQuery(',
    'toHaveLength(',
    'toHaveCount({',
  ]) {
    assert.ok(GUIDE.includes(matcher), matcher)
  }
  assert.ok(GUIDE.includes('net!'))
  assert.ok(GUIDE.includes('[REDACTED]'))
  assert.ok(!GUIDE.includes('no network assertions'))
})

test('Translating a case opens the session on the case, and accepts the lock once the run passes', () => {
  const { text, code } = section('Translating a case')
  const whole = [...text, ...code].join('\n')

  assert.match(whole, /session open --case <id>/)
  assert.match(whole, /sync --accept <id>/)
  assert.doesNotMatch(whole, /tunnel apply/)
})

test('a sandboxed Codex is sent to the profile init --codex writes, not to danger-full-access', () => {
  assert.ok(!GUIDE.includes('danger-full-access'))
  assert.ok(section('Errors').text.join('\n').includes('init --codex'))
})
