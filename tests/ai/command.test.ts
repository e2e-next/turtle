// The command backend on fake commands, node scripts that answer as a headless agent would: by its
// argv, its stdin and its environment, writing $TURTLE_OUT, or not, in time, or not.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  aiUsage,
  argvFor,
  type CallPlaces,
  envFor,
  parseAnswer,
  recordCall,
  runCommand,
} from '../../src/ai/command.ts'

/** A task directory, its answer's file, and a project with this script in it */
function places(script: string): CallPlaces & { script: string } {
  const project = mkdtempSync(join(tmpdir(), 'turtle-command-'))
  const taskDir = join(project, 'step-1', 'ai-1')
  writeFileSync(join(project, 'agent.mjs'), script)
  return { project, taskDir, out: join(taskDir, 'out.json'), script: join(project, 'agent.mjs') }
}

const node = (script: string) => [process.execPath, script]

test('argv: each place it names is filled in, for permission rules that name the task; nothing else changes', () => {
  assert.deepEqual(
    argvFor(['claude', '-p', 'Read(/{taskDir}/**)', 'Edit(/{out})', '{session}{project}', '{x}'], {
      taskDir: '/t',
      out: '/t/out.json',
      project: '/p',
      session: 'a1',
    }),
    ['claude', '-p', 'Read(//t/**)', 'Edit(//t/out.json)', 'a1/p', '{x}'],
  )
})

test("the environment: turtle's, the config's over it, a null taking a variable out, and where the task is", () => {
  const env = envFor(
    { ANTHROPIC_API_KEY: null, MODEL: 'sonnet' },
    { taskDir: '/t', out: '/t/out.json', project: '/p', session: 'a1' },
    { ANTHROPIC_API_KEY: 'sk-1', PATH: '/bin', MODEL: 'opus' },
  )
  assert.deepEqual(env, {
    PATH: '/bin',
    MODEL: 'sonnet',
    TURTLE_TASK_DIR: '/t',
    TURTLE_OUT: '/t/out.json',
    TURTLE_SESSION: 'a1',
  })
})

test('an answer is JSON as it is, or inside one fence', () => {
  assert.deepEqual(parseAnswer('{"verdict":"holds"}'), { verdict: 'holds' })
  assert.deepEqual(parseAnswer('```json\n{"verdict":"holds"}\n```\n'), { verdict: 'holds' })
  assert.throws(() => parseAnswer('The verdict is holds'))
})

test('a command gets the prompt on its stdin, runs in the project, and its answer is what it wrote to $TURTLE_OUT; its output is kept beside the task, redacted', async () => {
  const at = places(`
    import { readFileSync, writeFileSync } from 'node:fs'
    const prompt = readFileSync(0, 'utf8')
    console.log('Authorization: Bearer abc.def.ghi')
    console.error('cwd', process.cwd(), 'key', process.env.ANTHROPIC_API_KEY ?? 'none')
    writeFileSync(process.env.TURTLE_OUT, JSON.stringify({ prompt, argv: process.argv.slice(2) }))
  `)
  process.env.ANTHROPIC_API_KEY = 'sk-test'
  const result = await runCommand(
    { command: [...node(at.script), '{out}'], env: { ANTHROPIC_API_KEY: null } },
    at,
    { prompt: 'Does the screen show a list?', timeoutMs: 10_000 },
  )
  delete process.env.ANTHROPIC_API_KEY

  assert.equal(result.exitCode, 0)
  assert.equal(result.timedOut, false)
  assert.deepEqual(result.answer, { prompt: 'Does the screen show a list?', argv: [at.out] })
  const log = (name: string) => readFileSync(join(at.taskDir, `command.${name}.log`), 'utf8')
  assert.doesNotMatch(log('stdout'), /abc\.def\.ghi/)
  assert.equal(log('stderr'), `cwd ${realpathSync(at.project)} key none\n`)
})

test('a command that ends without writing an answer has none, missing; one that wrote no JSON, not-json', async () => {
  const silent = places('process.exit(3)')
  const missing = await runCommand({ command: node(silent.script) }, silent, {
    prompt: '',
    timeoutMs: 10_000,
  })
  assert.deepEqual([missing.exitCode, missing.noAnswer, missing.answer], [3, 'missing', undefined])

  const prose = places(
    "import { writeFileSync } from 'node:fs'; writeFileSync(process.env.TURTLE_OUT, 'it holds')",
  )
  const notJson = await runCommand({ command: node(prose.script) }, prose, {
    prompt: '',
    timeoutMs: 10_000,
  })
  assert.equal(notJson.noAnswer, 'not-json')
})

test('a command that is not there did not start, and says why', async () => {
  const at = places('')
  const result = await runCommand({ command: ['turtle-no-such-agent'] }, at, {
    prompt: '',
    timeoutMs: 10_000,
  })
  assert.match(result.startError ?? '', /ENOENT/)
  assert.equal(result.exitCode, null)
})

test('a command past its time is killed, and whatever it started with it', async () => {
  const at = places(`
    import { spawn } from 'node:child_process'
    import { writeFileSync } from 'node:fs'
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
    writeFileSync(process.env.TURTLE_TASK_DIR + '/child.pid', String(child.pid))
    setInterval(() => {}, 1000)
  `)
  const started = Date.now()
  // Time for node to start it and write the pid, on a machine under load too
  const result = await runCommand({ command: node(at.script) }, at, {
    prompt: '',
    timeoutMs: 2_000,
  })

  assert.equal(result.timedOut, true)
  assert.equal(result.exitCode, null)
  assert.ok(Date.now() - started < 8_000)
  const pid = Number(readFileSync(join(at.taskDir, 'child.pid'), 'utf8'))
  // Killed, and gone once the system reaps it, which on a machine under load takes a moment
  const gone = async () => {
    for (const deadline = Date.now() + 3_000; Date.now() < deadline; await sleep(50)) {
      try {
        process.kill(pid, 0)
      } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'ESRCH'
      }
    }
    return false
  }
  assert.ok(await gone(), `process ${pid} is still there`)
})

test("each call goes to the run's ai-calls.jsonl, which run.json sums up: the verdicts, the act calls by how each ran, the time", () => {
  const runDir = mkdtempSync(join(tmpdir(), 'turtle-calls-'))
  assert.deepEqual(aiUsage(runDir), {
    calls: [],
    verdicts: 0,
    act: { live: 0, hit: 0, stale: 0 },
    ms: 0,
  })
  const at = { case: 'APP-Z-002', project: 'android-emu', step: 4, k: 1 }
  recordCall(runDir, { kind: 'judge', ...at, ms: 12_000, exitCode: 0, outcome: 'holds' })
  recordCall(runDir, { kind: 'act', ...at, cache: 'live', ms: 40_000, outcome: 'done' })
  recordCall(runDir, { kind: 'act', ...at, cache: 'hit', ms: 900, outcome: 'done' })
  recordCall(undefined, { kind: 'act', ...at, cache: 'hit', ms: 1, outcome: 'done' })

  const usage = aiUsage(runDir)
  assert.equal(usage.calls.length, 3)
  assert.deepEqual(
    { ...usage, calls: undefined },
    { calls: undefined, verdicts: 1, act: { live: 1, hit: 1, stale: 0 }, ms: 52_900 },
  )
  assert.ok(existsSync(join(runDir, 'ai-calls.jsonl')))
})

test("an answer file left from a call before is no answer of this one's: a command that writes none has none", async () => {
  const at = places('process.exit(1)')
  mkdirSync(at.taskDir, { recursive: true })
  writeFileSync(at.out, JSON.stringify({ verdict: 'holds' }))
  const result = await runCommand({ command: node(at.script) }, at, {
    prompt: '',
    timeoutMs: 10_000,
  })
  assert.deepEqual([result.noAnswer, result.answer], ['missing', undefined])
})

test("a command still running as turtle's process exits is killed with whatever it started: a worker torn down, or a run stopped, leaves nothing acting on the device", async () => {
  const at = places(`
    import { spawn } from 'node:child_process'
    import { writeFileSync } from 'node:fs'
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
    writeFileSync(process.env.TURTLE_TASK_DIR + '/child.pid', String(child.pid))
    setInterval(() => {}, 1000)
  `)
  const runner = join(at.project, 'runner.ts')
  writeFileSync(
    runner,
    `import { runCommand } from ${JSON.stringify(new URL('../../src/ai/command.ts', import.meta.url).pathname)}
     import { existsSync } from 'node:fs'
     const places = ${JSON.stringify({ taskDir: at.taskDir, out: at.out, project: at.project })}
     void runCommand({ command: [process.execPath, ${JSON.stringify(at.script)}] }, places, { prompt: '', timeoutMs: 60_000 })
     const wait = setInterval(() => {
       if (existsSync(places.taskDir + '/child.pid')) { clearInterval(wait); process.exit(0) }
     }, 50)`,
  )
  const { status } = spawnSync(
    process.execPath,
    ['--disable-warning=ExperimentalWarning', runner],
    {
      timeout: 20_000,
    },
  )
  assert.equal(status, 0)
  const pid = Number(readFileSync(join(at.taskDir, 'child.pid'), 'utf8'))
  await sleep(200)
  assert.throws(() => process.kill(pid, 0), /ESRCH/)
})
