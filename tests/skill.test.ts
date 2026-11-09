// assets/SKILL.md, the guide `turtle agents` prints, is an interface twice over: the instruction
// source of A§6.12, which a later version cuts at its ## headings into a system prompt, and a
// summary of the CLI, which it must not drift from as the CLI changes.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Writable } from 'node:stream'
import { test } from 'node:test'
import { main } from '../src/cli.ts'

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
      found.push({ heading: line.slice(3), code: [] })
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
