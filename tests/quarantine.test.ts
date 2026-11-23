// turtle quarantine on a project of two case md: add, rm and list, and quarantine.json as git
// keeps it (stage 2).
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { TurtleError } from '../src/errors.ts'
import { quarantine, readQuarantine } from '../src/quarantine.ts'

/** A project with the md of DEMO-001 and DEMO-002, as far as turtle quarantine reads it */
function project(): string {
  const cwd = mkdtempSync(join(tmpdir(), 'turtle-quarantine-'))
  mkdirSync(join(cwd, 'cases'))
  for (const id of ['DEMO-001', 'DEMO-002']) {
    writeFileSync(join(cwd, 'cases', `${id}.md`), `---\nid: ${id}\n---\n## 步骤\n1. 冷启动 App\n`)
  }
  const turtle = { cases: join(cwd, 'cases'), runs: join(cwd, 'runs'), net: false }
  writeFileSync(join(cwd, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(
    join(cwd, 'turtle.config.ts'),
    `export default ${JSON.stringify({ metadata: { turtle }, projects: [] })}\n`,
  )
  return cwd
}

const ON = (day: string) => () => new Date(`${day}T10:00:00`)

test('add puts a case in quarantine.json with why and since when, the ids in order; add again changes why, not since; rm takes it out; list says each', async () => {
  const cwd = project()

  const added = await quarantine(
    ['add', 'DEMO-002'],
    { reason: ' the list is redone ' },
    { cwd, now: ON('2026-11-19') },
  )
  await quarantine(['add', 'DEMO-001'], { reason: 'flaky photo' }, { cwd, now: ON('2026-11-20') })
  await quarantine(['add', 'DEMO-002'], { reason: 'still redone' }, { cwd, now: ON('2026-11-21') })

  assert.equal(added.text, 'DEMO-002 is in quarantine since 2026-11-19: the list is redone\n')
  assert.equal(
    readFileSync(join(cwd, 'quarantine.json'), 'utf8'),
    [
      '{',
      '  "DEMO-001": {',
      '    "reason": "flaky photo",',
      '    "since": "2026-11-20"',
      '  },',
      '  "DEMO-002": {',
      '    "reason": "still redone",',
      '    "since": "2026-11-19"',
      '  }',
      '}',
      '',
    ].join('\n'),
  )
  const listed = await quarantine(['list'], {}, { cwd })
  assert.equal(
    listed.text,
    'DEMO-001  since 2026-11-20  flaky photo\nDEMO-002  since 2026-11-19  still redone\n',
  )

  const removed = await quarantine(['rm', 'DEMO-001'], {}, { cwd })
  assert.equal(removed.text, 'DEMO-001 is out of quarantine\n')
  assert.deepEqual(readQuarantine(cwd), {
    'DEMO-002': { reason: 'still redone', since: '2026-11-19' },
  })
  await quarantine(['rm', 'DEMO-002'], {}, { cwd })
  assert.equal((await quarantine(['list'], {}, { cwd })).text, 'no case is in quarantine\n')
})

test('a case with no md is CASE_NOT_FOUND; add without a reason, rm of a case not in quarantine, or anything else is USAGE; none of them writes', async () => {
  const cwd = project()
  const fails = (code: string) => (error: unknown) =>
    error instanceof TurtleError && error.code === code

  await assert.rejects(
    quarantine(['add', 'DEMO-404'], { reason: 'gone' }, { cwd }),
    fails('CASE_NOT_FOUND'),
  )
  for (const reason of [undefined, '', '  ']) {
    await assert.rejects(quarantine(['add', 'DEMO-001'], { reason }, { cwd }), fails('USAGE'))
  }
  await assert.rejects(quarantine(['rm', 'DEMO-001'], {}, { cwd }), fails('USAGE'))
  for (const args of [[], ['list', 'DEMO-001'], ['move', 'DEMO-001'], ['add'], ['rm', 'a', 'b']]) {
    await assert.rejects(
      quarantine(args, { reason: 'x' }, { cwd }),
      fails('USAGE'),
      JSON.stringify(args),
    )
  }
  assert.deepEqual(readQuarantine(cwd), {})
})

test("a quarantine.json that is no JSON, a merge's conflict say, or not of its shape, is CONFIG_INVALID, which names it: for turtle quarantine, and for turtle run before anything starts (review I4)", async () => {
  const { run } = await import('../src/run.ts')
  for (const content of ['<<<<<<< HEAD\n{}', '[]', '{ "DEMO-001": { "reason": "x" } }']) {
    const cwd = project()
    writeFileSync(join(cwd, 'quarantine.json'), content)
    const fails = (error: unknown) =>
      error instanceof TurtleError &&
      error.code === 'CONFIG_INVALID' &&
      error.message.includes(join(cwd, 'quarantine.json')) &&
      // Not turtle quarantine rm, which reads it first (final review)
      /fix it by hand, .*or delete it and add its cases again/.test(error.hint ?? '')

    await assert.rejects(quarantine(['list'], {}, { cwd }), fails, content)
    const launched: unknown[] = []
    await assert.rejects(
      run({ all: true }, { launch: (...args) => launched.push(args), json: false, cwd }),
      fails,
      content,
    )
    assert.deepEqual(launched, [])
  }
})

test("add takes the id as its md's name has it: another case of the letters is no case, as a run matches ids exactly (review M3)", async () => {
  const cwd = project()

  await assert.rejects(
    quarantine(['add', 'demo-001'], { reason: 'x' }, { cwd }),
    // A disk that ignores case finds the md, and turtle names it; one that does not, finds none
    (error: unknown) =>
      error instanceof TurtleError &&
      (error.code === 'USAGE'
        ? /no case is demo-001: its md is DEMO-001\.md/.test(error.message)
        : error.code === 'CASE_NOT_FOUND'),
  )
  assert.deepEqual(readQuarantine(cwd), {})
})

test('on the command line: turtle quarantine add with --reason, and list --json', async () => {
  const { main } = await import('../src/cli.ts')
  const { Writable } = await import('node:stream')
  const cwd = project()
  let out = ''
  const io = {
    stdout: new Writable({
      write(chunk, _encoding, callback) {
        out += String(chunk)
        callback()
      },
    }),
    stderr: new Writable({ write: (_chunk, _encoding, callback) => callback() }),
  }

  const added = await main(['quarantine', 'add', 'DEMO-001', '--reason', 'redone'], io, { cwd })
  out = ''
  const listed = await main(['quarantine', 'list', '--json'], io, { cwd })

  assert.deepEqual([added, listed], [0, 0])
  const { data } = JSON.parse(out) as { data: { cases: { id: string; reason: string }[] } }
  assert.deepEqual(
    data.cases.map(({ id, reason }) => [id, reason]),
    [['DEMO-001', 'redone']],
  )
})
