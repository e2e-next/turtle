// lint (A§6.11): each rule on a fixture with the problem and one without, and turtle lint through
// main(), in process, on a project directory with its own turtle.config.ts. The config is what
// turtle's defineConfig returns, written out, since defineConfig would resolve the cases directory
// against this process's directory.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Writable } from 'node:stream'
import { test } from 'node:test'
import { lintCase, type Problem } from '../../src/case/lint.ts'
import { main } from '../../src/cli.ts'

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/md/${name}.md`, import.meta.url), 'utf8')

const ZH = fixture('zh')
const EN = fixture('en')
const MIXED = fixture('mixed')

const PROJECTS = ['android-emu', 'ios-sim']

/** A project directory: turtle.config.ts with PROJECTS, the scenario the fixtures name, and `files`
 *  by their paths in it */
function project(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'turtle-lint-'))
  const config = {
    metadata: { turtle: { cases: join(dir, 'cases') } },
    projects: PROJECTS.map((name) => ({ name })),
  }
  writeFileSync(join(dir, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(join(dir, 'turtle.config.ts'), `export default ${JSON.stringify(config)}\n`)
  for (const [file, text] of Object.entries({ 'scenarios/demo.scenario.json': '{}\n', ...files })) {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), text)
  }
  return dir
}

const ROOT = project()

/** The problems of a md named DEMO-001.md, as the fixtures' id has it, in ROOT */
const lint = (md: string, name = 'DEMO-001') =>
  lintCase(md, { name, projects: PROJECTS, root: ROOT })

/** Each problem as `<line> <level> <rule>`: what the templates have to agree on */
const found = (problems: readonly Problem[]) =>
  problems.map(({ line, level, rule }) => `${line} ${level} ${rule}`)

const messages = (problems: readonly Problem[]) => problems.map(({ message }) => message)

/** An edit that has to apply: one that matched nothing would pass every "no problem" check */
function edit(from: string, to: string, source = ZH): string {
  assert.ok(source.includes(from), `not in the md: ${from}`)
  return source.replace(from, to)
}

test('the fixtures have no problem, in any template', () => {
  // Step 2's expect has 并且 in it: a conjunction in an expect is no warning
  for (const md of [ZH, EN, MIXED]) assert.deepEqual(lint(md), [])
})

test('front matter that does not parse is an error at its line, and its fields are not checked', () => {
  const problems = lint(edit('title: 合成用例，只用来测解析', 'title: 合成用例: 只用来测解析'))

  assert.deepEqual(found(problems), ['3 error front-matter'])
  assert.deepEqual(messages(problems), [
    'front matter 读不出来：Nested mappings are not allowed in compact mappings',
  ])
})

test('id and title are required, with an error for each one missing', () => {
  for (const md of [
    edit('id: DEMO-001\ntitle: 合成用例，只用来测解析\n', ''),
    // No front matter at all
    ZH.slice(ZH.indexOf('## 前置')),
  ]) {
    const problems = lint(md)

    assert.deepEqual(found(problems), ['1 error front-matter', '1 error front-matter'])
    assert.deepEqual(messages(problems), ['front matter 缺少 id', 'front matter 缺少 title'])
  }
})

test('tags, devices, network and status may be left out', () => {
  const md = edit(
    'tags: [demo, p0]\ndevices: [android-emu]\nnetwork: scenarios/demo.scenario.json\nstatus: draft\n',
    '',
  )

  assert.deepEqual(lint(md), [])
})

test('a field that is not of its kind is an error at its line', () => {
  const edits: [string, string, number, string][] = [
    ['tags: [demo, p0]', 'tags: demo', 4, 'front matter 的 tags 要写成列表，比如 [a, b]'],
    [
      'devices: [android-emu]',
      'devices: android-emu',
      5,
      'front matter 的 devices 要写成列表，比如 [a, b]',
    ],
    [
      'network: scenarios/demo.scenario.json',
      'network: [scenarios/demo.scenario.json]',
      6,
      'front matter 的 network 要写成一段文字',
    ],
    ['status: draft', 'status:', 7, 'front matter 的 status 要写成一段文字'],
  ]
  for (const [from, to, line, message] of edits) {
    const problems = lint(edit(from, to))

    assert.deepEqual(found(problems), [`${line} error front-matter`], to)
    assert.deepEqual(messages(problems), [message])
  }
})

test('the id is the name of the file', () => {
  const problems = lint(ZH, 'DEMO-002')

  assert.deepEqual(found(problems), ['2 error id-matches-file'])
  assert.deepEqual(messages(problems), ['id 是 DEMO-001，文件名是 DEMO-002.md：两者要一致'])
})

test('the preconditions and the steps are required sections, and the network expectations are not', () => {
  const noPreconditions = lint(edit('## 前置', '## 备注'))
  assert.deepEqual(found(noPreconditions), ['1 error sections'])
  assert.deepEqual(messages(noPreconditions), ['缺少 "## 前置" 一节'])

  const noSteps = lint(edit('## 步骤', '## 备注'))
  assert.deepEqual(found(noSteps), ['1 error sections'])
  assert.deepEqual(messages(noSteps), ['缺少 "## 步骤" 一节'])

  assert.deepEqual(lint(ZH.slice(0, ZH.indexOf('## 网络期望'))), [])
})

test('steps are numbered 1, 2, 3 and on, each by its place: an error at each step out of place', () => {
  const typo = lint(edit('2. 点 "Alpha"', '3. 点 "Alpha"'))
  assert.deepEqual(found(typo), ['16 error step-numbers'])
  assert.deepEqual(messages(typo), ['第 2 步的编号写成了 3：步骤从 1 起连续编号'])

  // Step 3 taken out, and step 4 not renumbered
  assert.deepEqual(found(lint(edit('3. 向上滑动列表\n', ''))), ['20 error step-numbers'])
  assert.deepEqual(found(lint(edit('1. 点底部导航', '0. 点底部导航'))), ['14 error step-numbers'])
})

test('a steps section without a step is an error at its heading', () => {
  const problems = lint(ZH.replace(/(## 步骤\n)[^]*?(?=\n## 网络期望)/, '$1'))

  assert.deepEqual(found(problems), ['13 error step-numbers'])
  assert.deepEqual(messages(problems), ['"## 步骤" 下没有步骤：每步写成 "1. 动作" 这样的一行'])
})

test('devices are projects of turtle.config.ts', () => {
  assert.deepEqual(lint(edit('[android-emu]', '[android-emu, ios-sim]')), [])

  const problems = lint(edit('[android-emu]', '[android-emu, pixel-9]'))
  assert.deepEqual(found(problems), ['5 error devices'])
  assert.deepEqual(messages(problems), [
    'devices 里的 pixel-9 不是 turtle.config.ts 的 project：可选的有 android-emu、ios-sim',
  ])
})

test('the network file is there, relative to the directory of turtle.config.ts', () => {
  // The fixtures' scenarios/demo.scenario.json is in ROOT, and not in this process's directory
  assert.deepEqual(lint(ZH), [])

  const problems = lint(edit('scenarios/demo.scenario.json', 'scenarios/missing.json'))
  assert.deepEqual(found(problems), ['6 error network-file'])
  assert.deepEqual(messages(problems), [
    'network 的文件 scenarios/missing.json 不存在：路径相对 turtle.config.ts 所在的目录',
  ])
})

test('a conjunction in an action is a warning at the step: one step takes one action', () => {
  for (const [action, word] of [
    ['向上滑动列表，然后点 "Beta"', '然后'],
    ['向上滑动列表并且点 "Beta"', '并且'],
    ['向上滑动列表，接着点 "Beta"', '接着'],
    ['Swipe up the list and then tap "Beta"', 'and then'],
    ['Swipe up the list, then tap "Beta"', 'then'],
    ['Swipe up the list. After that, tap "Beta"', 'After that'],
  ]) {
    const problems = lint(edit('3. 向上滑动列表', `3. ${action}`))

    assert.deepEqual(found(problems), ['20 warning one-action'], action)
    assert.deepEqual(messages(problems), [`动作里有"${word}"，像是两个动作：一步只写一个动作`])
  }
  // On the second line of the action: the warning is at the step
  const wrapped = edit('   等详情页打开', '   然后等详情页打开')
  assert.deepEqual(found(lint(wrapped)), ['16 warning one-action'])
})

test('a conjunction in quoted text or inside a word is no warning', () => {
  for (const action of ['点 "然后呢"', 'Tap "Then what?"', 'Tap “and then”', 'Swipe to Athens']) {
    assert.deepEqual(lint(edit('3. 向上滑动列表', `3. ${action}`)), [], action)
  }
})

test('an expect of vague words alone is a warning at the expect', () => {
  for (const expect of [
    '正常',
    '成功。',
    '正确、正常！',
    'works',
    'OK',
    'Success.',
    'correct',
    'ok!',
  ]) {
    const problems = lint(edit('页面标题是 "Home"', expect))

    assert.deepEqual(found(problems), ['15 warning vague-expect'], expect)
    assert.deepEqual(messages(problems), [`期望只写了"${expect}"：写出要看到的文字、元素或状态`])
  }
})

test('an expect with more than vague words is no warning: it says something to check', () => {
  for (const expect of [
    '页面显示正常',
    '登录成功',
    'it works',
    '"OK" is shown',
    '"OK"',
    '成功 3 次',
  ]) {
    assert.deepEqual(lint(edit('页面标题是 "Home"', expect)), [], expect)
  }
})

test('the same problems in each template are the same rules at the same lines, worded in its language', () => {
  const broken = (md: string, preconditions: string) =>
    [
      ['title: 合成用例，只用来测解析', 'owner: qa'],
      [preconditions, '## Notes'],
      ['[android-emu]', '[android-emu, pixel-9]'],
      ['scenarios/demo.scenario.json', 'scenarios/missing.json'],
      ['2. 点 "Alpha"', '3. 点 "Alpha"'],
      ['3. 向上滑动列表', '3. 向上滑动列表，然后点 "Beta"'],
      ['回到 "Home" 页面，时间是 12:30', '正常'],
    ].reduce((source, [from, to]) => edit(from!, to!, source), md)
  const zh = lint(broken(ZH, '## 前置'), 'DEMO-002')
  const en = lint(broken(EN, '## Preconditions'), 'DEMO-002')
  const mixed = lint(broken(MIXED, '## 前置'), 'DEMO-002')

  assert.deepEqual(found(zh), [
    '1 error front-matter',
    '1 error sections',
    '2 error id-matches-file',
    '5 error devices',
    '6 error network-file',
    '16 error step-numbers',
    '20 warning one-action',
    '22 warning vague-expect',
  ])
  assert.deepEqual(found(en), found(zh))
  assert.deepEqual(found(mixed), found(zh))
  // The mixed fixture's steps heading is English, which makes its template English
  assert.deepEqual(messages(mixed), messages(en))
  assert.deepEqual(messages(en), [
    'the front matter has no title',
    'no "## Preconditions" section',
    'the id is DEMO-001 and the file is DEMO-002.md: they must be the same',
    'pixel-9 in devices is not a project of turtle.config.ts: they are android-emu, ios-sim',
    'the network file scenarios/missing.json does not exist: the path is relative to the directory of turtle.config.ts',
    'step 2 is numbered 3: number the steps 1, 2, 3 and on',
    '"然后" in the action reads as two actions: one step takes one action',
    'the expect says only "正常": name the text, element or state to see',
  ])
  for (const [i, message] of messages(zh).entries()) assert.notEqual(message, messages(en)[i])
})

test('a md without a steps heading has no template, and gets the Chinese one', () => {
  const md = '---\nid: DEMO-001\ntitle: T\n---\n## Preconditions\n- logged in\n'

  assert.deepEqual(messages(lint(md)), ['缺少 "## 步骤" 一节'])
})

/** main() in process, in `cwd`: its exit code, and what it wrote as text */
async function turtle(cwd: string, ...argv: string[]) {
  let out = ''
  let err = ''
  const collect = (keep: (text: string) => void): Writable =>
    new Writable({
      write(chunk, _encoding, callback) {
        keep(String(chunk))
        callback()
      },
    })
  const io = { stdout: collect((text) => (out += text)), stderr: collect((text) => (err += text)) }
  const code = await main(argv, io, { cwd })
  return { code, out, err }
}

/** The zh fixture as the case `id` */
const named = (id: string, md = ZH) => edit('id: DEMO-001', `id: ${id}`, md)

/** One warning: a conjunction in step 3 */
const CONJUNCTION = edit('3. 向上滑动列表', '3. 向上滑动列表，然后点 "Beta"')
const CONJUNCTION_LINE =
  'cases/B.md:20: warning 动作里有"然后"，像是两个动作：一步只写一个动作 [one-action]'

test('turtle lint checks each md in the cases directory, and with warnings alone exits 0', async () => {
  const dir = project({
    'cases/A.md': named('A'),
    'cases/B.md': named('B', CONJUNCTION),
    'cases/notes.txt': 'not a case',
  })

  const { code, out, err } = await turtle(dir, 'lint')

  assert.deepEqual([code, err], [0, ''])
  assert.equal(out, `${CONJUNCTION_LINE}\n2 files, 0 errors, 1 warning\n`)
})

test('turtle lint --json: the problems by file, with their lines and rules, and ok with warnings alone', async () => {
  const dir = project({ 'cases/A.md': named('A'), 'cases/B.md': named('B', CONJUNCTION) })

  const { code, out } = await turtle(dir, 'lint', '--json')

  assert.equal(code, 0)
  assert.deepEqual(JSON.parse(out), {
    ok: true,
    data: {
      files: [
        { file: 'cases/A.md', problems: [] },
        {
          file: 'cases/B.md',
          problems: [
            {
              line: 20,
              level: 'warning',
              rule: 'one-action',
              message: '动作里有"然后"，像是两个动作：一步只写一个动作',
            },
          ],
        },
      ],
      errors: 0,
      warnings: 1,
    },
    warnings: [],
  })
})

test('an error fails turtle lint with LINT_FAILED, exit 5: a line for each problem, then the summary', async () => {
  const dir = project({
    'cases/A.md': named('A'),
    'cases/B.md': named('B', CONJUNCTION),
    'cases/C.md': named('X', edit('[android-emu]', '[android-emu, pixel-9]')),
  })

  const text = await turtle(dir, 'lint')

  assert.deepEqual([text.code, text.out], [5, ''])
  assert.equal(
    text.err,
    [
      CONJUNCTION_LINE,
      'cases/C.md:2: error id 是 X，文件名是 C.md：两者要一致 [id-matches-file]',
      'cases/C.md:5: error devices 里的 pixel-9 不是 turtle.config.ts 的 project：可选的有 android-emu、ios-sim [devices]',
      'LINT_FAILED: 3 files, 2 errors, 1 warning',
      '',
    ].join('\n'),
  )

  const json = await turtle(dir, 'lint', '--json')
  const { ok, error } = JSON.parse(json.out)
  assert.deepEqual([json.code, ok], [5, false])
  assert.deepEqual(Object.keys(error), ['code', 'message', 'data'])
  assert.deepEqual([error.code, error.message], ['LINT_FAILED', '3 files, 2 errors, 1 warning'])
  assert.deepEqual(
    error.data.files.map(({ file, problems }: { file: string; problems: Problem[] }) => [
      file,
      found(problems),
    ]),
    [
      ['cases/A.md', []],
      ['cases/B.md', ['20 warning one-action']],
      ['cases/C.md', ['2 error id-matches-file', '5 error devices']],
    ],
  )
  assert.deepEqual([error.data.errors, error.data.warnings], [2, 1])
})

test('turtle lint takes files and directories, relative to the directory it runs in', async () => {
  const dir = project({
    'cases/A.md': named('A', edit('3. 向上滑动列表', '3. 向上滑动列表，然后点 "Beta"')),
    'cases/B.md': named('B', CONJUNCTION),
    'drafts/D.md': named('D'),
  })

  const { code, out } = await turtle(dir, 'lint', 'cases/B.md', 'drafts', '--json')

  assert.equal(code, 0)
  assert.deepEqual(
    JSON.parse(out).data.files.map(({ file }: { file: string }) => file),
    ['cases/B.md', 'drafts/D.md'],
  )
})

test('a path that is not there is CASE_NOT_FOUND, and so is a cases directory that is not', async () => {
  const dir = project()

  for (const argv of [['lint', 'cases/NOPE.md'], ['lint']]) {
    const { code, out, err } = await turtle(dir, ...argv)

    assert.deepEqual([code, out], [2, ''], argv.join(' '))
    assert.match(err, /^CASE_NOT_FOUND: /)
  }
})

test("network: is relative to the directory of turtle.config.ts, and not to the md's", async () => {
  const dir = project({
    'cases/A.md': named('A'),
    'cases/B.md': named('B', edit('scenarios/demo.scenario.json', 'scenarios/beside.json')),
    'cases/scenarios/beside.json': '{}\n',
  })

  const { code, out } = await turtle(dir, 'lint', '--json')

  assert.equal(code, 5)
  assert.deepEqual(
    JSON.parse(out).error.data.files.map(({ problems }: { problems: Problem[] }) =>
      found(problems),
    ),
    [[], ['6 error network-file']],
  )
})
