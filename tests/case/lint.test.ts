// lint (A§6.11): each rule on a fixture with the problem and one without, and turtle lint through
// main(), in process, on a project directory with its own turtle.config.ts. The config is what
// turtle's defineConfig returns, written out, since defineConfig would resolve the cases directory
// against this process's directory.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Writable } from 'node:stream'
import { test } from 'node:test'
import { lintCase, lintIntent, type Problem } from '../../src/case/lint.ts'
import { main } from '../../src/cli.ts'
import { tempDir } from '../support/temp.ts'

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/md/${name}.md`, import.meta.url), 'utf8')

const ZH = fixture('zh')
const EN = fixture('en')
const MIXED = fixture('mixed')

const PROJECTS = ['android-emu', 'ios-sim']

/** A project directory: turtle.config.ts with PROJECTS, each with the locale `locales` gives it,
 *  if any, the scenario the fixtures name, and `files` by their paths in it */
function project(files: Record<string, string> = {}, locales: Record<string, string> = {}): string {
  const dir = tempDir('turtle-lint-')
  const config = {
    testDir: join(dir, 'e2e'),
    metadata: {
      turtle: {
        cases: join(dir, 'cases'),
        projects: Object.fromEntries(
          PROJECTS.map((name) => [name, name in locales ? { locale: locales[name] } : {}]),
        ),
      },
    },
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

/** The problems of a md named DEMO-001.md, as the fixtures' id has it, in ROOT, where the projects
 *  `withoutLocale` name no locale: all of them unless given, so that ui-copy is there to test */
const lintAll = (md: string, name = 'DEMO-001', withoutLocale: readonly string[] = PROJECTS) =>
  lintCase(md, { name, projects: PROJECTS, withoutLocale, root: ROOT })

/** Its problems but ui-copy, which the fixtures get for steps 1 and 2: the tests of each other rule
 *  leave it to its own tests, and to those of whole outputs */
const lint = (md: string, name = 'DEMO-001') =>
  lintAll(md, name).filter(({ rule }) => rule !== 'ui-copy')

/** ui-copy of the zh fixture, whose steps 1 and 2 expect "Messages", "Owen Kessler" and
 *  "See you Saturday" alone, on its device android-emu, which names no locale */
const COPY =
  '第 1、2 步的期望只靠引号里的文字，它只在一种界面语言下成立，' +
  '而 project android-emu 没写是哪一种：在 turtle.config.ts 里用 locale 写上'

/** Each problem as `<line> <level> <rule>`: what the templates have to agree on */
const found = (problems: readonly Problem[]) =>
  problems.map(({ line, level, rule }) => `${line} ${level} ${rule}`)

const messages = (problems: readonly Problem[]) => problems.map(({ message }) => message)

/** An edit that has to apply: one that matched nothing would pass every "no problem" check */
function edit(from: string, to: string, source = ZH): string {
  assert.ok(source.includes(from), `not in the md: ${from}`)
  return source.replace(from, to)
}

test('the fixtures have one problem, in any template: steps 1 and 2 expect quoted text alone', () => {
  // Step 2's expect has 并且 in it: a conjunction in an expect is no warning. Step 4's has a
  // number, 12:30
  for (const md of [ZH, EN, MIXED]) assert.deepEqual(found(lintAll(md)), ['15 warning ui-copy'])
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

test("an id that ends in a project's name is id-project: its ts would read as that project's own of another case", () => {
  const md = ZH.replaceAll('DEMO-001', 'DEMO-001.ios-sim')
  const problems = lint(md, 'DEMO-001.ios-sim')

  assert.deepEqual(found(problems), ['2 error id-project'])
  assert.match(messages(problems)[0]!, /以 \.ios-sim 结尾/)
  // A dot in an id is fine where no project's name follows it
  assert.deepEqual(found(lint(ZH.replaceAll('DEMO-001', 'DEMO-001.v2'), 'DEMO-001.v2')), [])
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
  const typo = lint(edit('2. 点 "Owen Kessler"', '3. 点 "Owen Kessler"'))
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
    ['向上滑动列表，然后点 "See you Saturday"', '然后'],
    ['向上滑动列表并且点 "See you Saturday"', '并且'],
    ['向上滑动列表，接着点 "See you Saturday"', '接着'],
    ['Swipe up the list and then tap "See you Saturday"', 'and then'],
    ['Swipe up the list, then tap "See you Saturday"', 'then'],
    ['Swipe up the list. After that, tap "See you Saturday"', 'After that'],
  ]) {
    const problems = lint(edit('3. 向上滑动列表', `3. ${action}`))

    assert.deepEqual(found(problems), ['20 warning one-action'], action)
    assert.deepEqual(messages(problems), [`动作里有"${word}"，像是两个动作：一步只写一个动作`])
  }
  // On the second line of the action: the warning is at the step
  const wrapped = edit('   等聊天页打开', '   然后等聊天页打开')
  assert.deepEqual(found(lint(wrapped)), ['16 warning one-action'])
})

test('a conjunction in quoted text or inside a word is no warning', () => {
  for (const action of [
    '点 "然后呢"',
    '点「然后呢」',
    'Tap "Then what?"',
    'Tap “and then”',
    'Tap ‘and then’',
    'Swipe to Athens',
  ]) {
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
    const problems = lint(edit('页面标题是 "Messages"', expect))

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
    '「OK」',
    '‘OK’',
    '成功 3 次',
  ]) {
    assert.deepEqual(lint(edit('页面标题是 "Messages"', expect)), [], expect)
  }
})

/** The zh fixture with step 1 expecting `expect`, and step 2 quoting nothing: what ui-copy makes of
 *  `expect` alone, as step 4's expect has a number, 12:30 */
const expecting = (expect: string) =>
  edit(
    '页面标题是 "Messages"',
    expect,
    edit('聊天页显示 "Owen Kessler"，\n   并且下方有 "See you Saturday"', '聊天页打开'),
  )

const UI_COPY = ['15 warning ui-copy']

test('an expect that quotes a text with a letter in it, and has no digit, count or state besides, is a ui-copy warning at it', () => {
  for (const expect of [
    '标题是 "Tab two"',
    '标题是 “Tab two”',
    '显示 "你好"',
    '"OK"',
    // A digit in the quote is part of the App's wording
    '标题是 "7 results"',
    'the title is "Tab two"',
  ]) {
    assert.deepEqual(found(lintAll(expecting(expect))), UI_COPY, expect)
  }
})

test('「」, 『』 and ‘’ quote as well, and an apostrophe, straight or curly, does not', () => {
  for (const expect of ['标题是「Tab two」', '标题是『Tab two』', 'the title is ‘Tab two’']) {
    assert.deepEqual(found(lintAll(expecting(expect))), UI_COPY, expect)
  }
  for (const expect of [
    '标题是「Tab two」，角标是 7',
    "the person's badge isn't shown",
    'the person’s badge isn’t shown',
  ]) {
    assert.deepEqual(lintAll(expecting(expect)), [], expect)
  }
})

test('a quote with no letter in it is a number, and no ui-copy, alone or beside text', () => {
  for (const expect of ['角标是 "7"', '时间是 "12:30"', '标题是 "Tab two"，角标是 "7"']) {
    assert.deepEqual(lintAll(expecting(expect)), [], expect)
  }
})

test('a digit outside the quotes is no ui-copy', () => {
  for (const expect of [
    '标题是 "Tab two"，角标是 7',
    '"Tab two" 下方的数字是 ７',
    'the badge on "Tab Two" shows 7',
  ]) {
    assert.deepEqual(lintAll(expecting(expect)), [], expect)
  }
})

test('a count is no ui-copy: a Chinese numeral and a classifier, or one to ten before a word', () => {
  for (const expect of [
    '有三张卡，都带 "PASSED" 标记',
    '下面有 "Option C" 和 "Option D" 两个按钮',
    '有十二条消息，最上面是 "Hi"',
    'three cards show "PASSED"',
    'Two buttons, "Send" and "Cancel"',
  ]) {
    assert.deepEqual(lintAll(expecting(expect)), [], expect)
  }
  // 一 is as often next, or the article, as one; 第 makes an ordinal; one of picks one
  for (const expect of [
    '下一张卡显示 "Title B"',
    '弹出一个提示 "Saved"',
    '第三张卡显示 "Title B"',
    'one of the cards shows "Alex"',
    'the first card shows "Alex"',
  ]) {
    assert.deepEqual(found(lintAll(expecting(expect))), UI_COPY, expect)
  }
})

test('a state word is no ui-copy, in either language; on is one only after is, are, still, stays, remains, turned or switched, and before no article', () => {
  for (const expect of [
    '"Wi-Fi" 的开关是开启状态',
    '"Wi-Fi" 的开关是关闭状态',
    '"Group B" 分组被选中',
    '"记住我" 已勾选',
    '"Done" 按钮置灰',
    '"Done" 按钮被禁用',
    '"Done" 不可点',
    'the "Remember me" checkbox is checked',
    'the "Remember me" checkbox is unchecked',
    'the "Tab Two" tab is selected',
    '"Done" is enabled',
    '"Done" is disabled',
    '"Done" is greyed out',
    '"Done" is grayed out',
    'the "Wi-Fi" switch is on',
    'the "Wi-Fi" switch is off',
    '"Wi-Fi" is turned on',
    '"Wi-Fi" turned off',
    'the "Wi-Fi" and "Bluetooth" switches are on',
    'the "Wi-Fi" switch is still off',
    'the "Wi-Fi" switch stays on',
    'the "Wi-Fi" switch remains off',
    '"Wi-Fi" is switched off',
  ]) {
    assert.deepEqual(lintAll(expecting(expect)), [], expect)
  }
  for (const expect of [
    '"Tab two" shows on the title bar',
    '"Tab two" is on the screen',
    // In the quotes: the App's wording
    '菜单里有 "Turn on/off smart replies"',
    '"Enabled" 标签可见',
    'the menu has "Selected"',
  ]) {
    assert.deepEqual(found(lintAll(expecting(expect))), UI_COPY, expect)
  }
})

test('gone, hidden or in the foreground is a state too, and no ui-copy: 消失、隐藏、前台, and hidden, gone, disappear, disappears, disappeared and foreground as whole words', () => {
  for (const expect of [
    '回到 "Tab Three" 页面，底部 "Tab Three" 角标消失',
    '"Tab Three" 角标隐藏',
    '标题是 "Tab two"；App 仍在前台',
    'the "Tab Three" badge is hidden',
    'the "Tab Three" badge is gone',
    'the "Discard changes" dialog disappears',
    'the "Discard changes" dialog disappeared',
    'the "Discard changes" dialog does not disappear',
    'the title is "Tab two" and the App is still in the foreground',
  ]) {
    assert.deepEqual(lintAll(expecting(expect)), [], expect)
  }
  for (const expect of [
    // Not the whole word
    'the "Row B" row is unhidden',
    'the App foregrounds "Tab two"',
    // In the quotes: the App's wording
    'the "Gone" filter is shown',
  ]) {
    assert.deepEqual(found(lintAll(expecting(expect))), UI_COPY, expect)
  }
})

test('ui-copy is one warning a md, at the expect of the first step it names, and it names each', () => {
  // Step 1 expects a number now, and step 4 text alone
  const md = edit('页面标题是 "Messages"', '角标是 7', edit('页面，时间是 12:30', '页面'))
  const problems = lintAll(md)

  assert.deepEqual(found(problems), ['18 warning ui-copy'])
  assert.match(problems[0]!.message, /^第 2、4 步的期望只靠引号里的文字，/)
})

test("ui-copy is worded in the template's language, for one step or several", () => {
  const four = (md: string) => edit('页面，时间是 12:30', '页面', md)
  const advice =
    'on quoted text, which holds in one UI language, and project android-emu names none: ' +
    'name it with locale in turtle.config.ts'

  assert.deepEqual(messages(lintAll(four(ZH))), [COPY.replace('第 1、2 步', '第 1、2、4 步')])
  assert.deepEqual(messages(lintAll(four(EN))), [
    `the expectations of steps 1, 2 and 4 rest ${advice}`,
  ])
  assert.deepEqual(messages(lintAll(edit('页面标题是 "Messages"', '角标是 7', EN))), [
    `the expectation of step 2 rests ${advice}`,
  ])
})

/** The ui-copy of a md, where the projects `withoutLocale` name no locale */
const copyWhere = (md: string, withoutLocale: readonly string[]) =>
  lintAll(md, 'DEMO-001', withoutLocale).filter(({ rule }) => rule === 'ui-copy')

test('ui-copy is for a md on a project that names no locale, by its devices, else on every project: one that names it has its devices checked for it', () => {
  // The fixture's devices are [android-emu]
  assert.deepEqual(copyWhere(ZH, ['ios-sim']), [])
  assert.deepEqual(messages(copyWhere(ZH, ['android-emu'])), [COPY])

  const anywhere = edit('devices: [android-emu]\n', '')
  assert.deepEqual(copyWhere(anywhere, []), [])
  assert.deepEqual(messages(copyWhere(anywhere, ['ios-sim'])), [
    COPY.replace('android-emu', 'ios-sim'),
  ])
})

test("ui-copy names each project the md runs on that names no locale, in the template's language", () => {
  const both = (md: string) => edit('[android-emu]', '[android-emu, ios-sim]', md)

  assert.deepEqual(messages(copyWhere(both(ZH), PROJECTS)), [
    COPY.replace('android-emu', 'android-emu、ios-sim'),
  ])
  assert.deepEqual(messages(copyWhere(both(EN), PROJECTS)), [
    'the expectations of steps 1 and 2 rest on quoted text, which holds in one UI language, and ' +
      'projects android-emu and ios-sim name none: name it with locale in turtle.config.ts',
  ])
})

test('the same problems in each template are the same rules at the same lines, worded in its language', () => {
  const broken = (md: string, preconditions: string) =>
    [
      ['title: 合成用例，只用来测解析', 'owner: qa'],
      [preconditions, '## Notes'],
      ['[android-emu]', '[android-emu, pixel-9]'],
      ['scenarios/demo.scenario.json', 'scenarios/missing.json'],
      ['2. 点 "Owen Kessler"', '3. 点 "Owen Kessler"'],
      ['3. 向上滑动列表', '3. 向上滑动列表，然后点 "See you Saturday"'],
      ['回到 "Messages" 页面，时间是 12:30', '正常'],
    ].reduce((source, [from, to]) => edit(from!, to!, source), md)
  const zh = lintAll(broken(ZH, '## 前置'), 'DEMO-002')
  const en = lintAll(broken(EN, '## Preconditions'), 'DEMO-002')
  const mixed = lintAll(broken(MIXED, '## 前置'), 'DEMO-002')

  assert.deepEqual(found(zh), [
    '1 error front-matter',
    '1 error sections',
    '2 error id-matches-file',
    '5 error devices',
    '6 error network-file',
    '15 warning ui-copy',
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
    // By their places, as step-numbers names them: step 2 is the one numbered 3. Of the devices,
    // the projects: pixel-9, which is none, the devices error names
    'the expectations of steps 1 and 2 rest on quoted text, which holds in one UI language, and project android-emu names none: name it with locale in turtle.config.ts',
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

/** One warning more than the fixture's ui-copy: a conjunction in step 3 */
const CONJUNCTION = edit('3. 向上滑动列表', '3. 向上滑动列表，然后点 "See you Saturday"')
const CONJUNCTION_LINE =
  'cases/B.md:20: warning 动作里有"然后"，像是两个动作：一步只写一个动作 [one-action]'

/** The fixture's ui-copy, as the line of `file` */
const copyLine = (file: string) => `${file}:15: warning ${COPY} [ui-copy]`

const COPY_PROBLEM = { line: 15, level: 'warning', rule: 'ui-copy', message: COPY }

test('turtle lint checks each md in the cases directory, and with warnings alone exits 0', async () => {
  const dir = project({
    'cases/A.md': named('A'),
    'cases/B.md': named('B', CONJUNCTION),
    'cases/notes.txt': 'not a case',
  })

  const { code, out, err } = await turtle(dir, 'lint')

  assert.deepEqual([code, err], [0, ''])
  assert.equal(
    out,
    [
      copyLine('cases/A.md'),
      copyLine('cases/B.md'),
      CONJUNCTION_LINE,
      '2 files, 0 errors, 3 warnings',
      '',
    ].join('\n'),
  )
})

test('turtle lint --json: the problems by file, with their lines and rules, and ok with warnings alone', async () => {
  const dir = project({ 'cases/A.md': named('A'), 'cases/B.md': named('B', CONJUNCTION) })

  const { code, out } = await turtle(dir, 'lint', '--json')

  assert.equal(code, 0)
  assert.deepEqual(JSON.parse(out), {
    ok: true,
    data: {
      files: [
        { file: 'cases/A.md', problems: [COPY_PROBLEM] },
        {
          file: 'cases/B.md',
          problems: [
            COPY_PROBLEM,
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
      warnings: 3,
    },
    warnings: [],
  })
})

test("a ts named as a project's own of a case, <id>.<p>.test.ts, where turtle.config.ts has no project p, is a ts-project warning on the case that names it: no project runs it as its own, and each runs it as a plain ts; in the words of the case's template", async () => {
  const ts = "import { test } from 'turtle-use'\n"
  const dir = project({
    'cases/A.md': named('A'),
    'cases/A.v2.md': named('A.v2'),
    'cases/B.md': named('B', EN),
    'e2e/A.test.ts': ts,
    'e2e/A.ios.test.ts': ts,
    // A project's own, and the shared ts of the case A.v2: neither is one
    'e2e/A.ios-sim.test.ts': ts,
    'e2e/A.v2.test.ts': ts,
    'e2e/flows/B.android.test.ts': ts,
    // The case A.v2's, not A's of a project v2.android
    'e2e/A.v2.android.test.ts': ts,
    // Outside the config's testDir, which no project runs
    'tests/B.ios.test.ts': ts,
  })

  const { code, out } = await turtle(dir, 'lint')
  const one = await turtle(dir, 'lint', 'cases/B.md')

  assert.equal(code, 0)
  assert.deepEqual(
    out.split('\n').filter((line) => line.endsWith('[ts-project]')),
    [
      'cases/A.md:1: warning e2e/A.ios.test.ts 按名字是 project ios 另写的一份 ts，可 turtle.config.ts 里没有 project ios：没有哪个 project 把它当作自己的那份，这个用例跑的每个 project 都把它当普通的 ts 跑；按 turtle.config.ts 的一个 project（android-emu、ios-sim）改名为 A.<project>.test.ts，或者在 turtle.config.ts 里加上 project ios [ts-project]',
      'cases/A.v2.md:1: warning e2e/A.v2.android.test.ts 按名字是 project android 另写的一份 ts，可 turtle.config.ts 里没有 project android：没有哪个 project 把它当作自己的那份，这个用例跑的每个 project 都把它当普通的 ts 跑；按 turtle.config.ts 的一个 project（android-emu、ios-sim）改名为 A.v2.<project>.test.ts，或者在 turtle.config.ts 里加上 project android [ts-project]',
      "cases/B.md:1: warning e2e/flows/B.android.test.ts is named as project android's own ts, and turtle.config.ts has no project android: no project runs it as its own, and every project the case runs on runs it as a plain ts; name it B.<project>.test.ts after a project of turtle.config.ts (android-emu, ios-sim), or add project android there [ts-project]",
    ],
  )
  assert.match(one.out, /^cases\/B\.md:1: warning e2e\/flows\/B\.android\.test\.ts is named/m)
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
      copyLine('cases/A.md'),
      copyLine('cases/B.md'),
      CONJUNCTION_LINE,
      'cases/C.md:2: error id 是 X，文件名是 C.md：两者要一致 [id-matches-file]',
      'cases/C.md:5: error devices 里的 pixel-9 不是 turtle.config.ts 的 project：可选的有 android-emu、ios-sim [devices]',
      copyLine('cases/C.md'),
      'LINT_FAILED: 3 files, 2 errors, 4 warnings',
      '',
    ].join('\n'),
  )

  const json = await turtle(dir, 'lint', '--json')
  const { ok, error } = JSON.parse(json.out)
  assert.deepEqual([json.code, ok], [5, false])
  assert.deepEqual(Object.keys(error), ['code', 'message', 'data'])
  assert.deepEqual([error.code, error.message], ['LINT_FAILED', '3 files, 2 errors, 4 warnings'])
  assert.deepEqual(
    error.data.files.map(({ file, problems }: { file: string; problems: Problem[] }) => [
      file,
      found(problems),
    ]),
    [
      ['cases/A.md', ['15 warning ui-copy']],
      ['cases/B.md', ['15 warning ui-copy', '20 warning one-action']],
      ['cases/C.md', ['2 error id-matches-file', '5 error devices', '15 warning ui-copy']],
    ],
  )
  assert.deepEqual([error.data.errors, error.data.warnings], [2, 4])
})

test("turtle lint reads each project's locale in turtle.config.ts: ui-copy only for a md on one that names none", async () => {
  const dir = project(
    {
      'cases/A.md': named('A'),
      'cases/B.md': named('B', edit('devices: [android-emu]\n', '')),
      'cases/C.md': named('C', edit('[android-emu]', '[ios-sim]')),
    },
    { 'android-emu': 'en' },
  )

  const { code, out } = await turtle(dir, 'lint', '--json')

  assert.equal(code, 0)
  assert.deepEqual(
    JSON.parse(out).data.files.map(({ file, problems }: { file: string; problems: Problem[] }) => [
      file,
      messages(problems),
    ]),
    [
      ['cases/A.md', []],
      ['cases/B.md', [COPY.replace('android-emu', 'ios-sim')]],
      ['cases/C.md', [COPY.replace('android-emu', 'ios-sim')]],
    ],
  )
})

test('turtle lint takes files and directories, relative to the directory it runs in', async () => {
  const dir = project({
    'cases/A.md': named('A', edit('3. 向上滑动列表', '3. 向上滑动列表，然后点 "See you Saturday"')),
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
    [['15 warning ui-copy'], ['6 error network-file', '15 warning ui-copy']],
  )
})

test("settings: a setting turtle does not know, or a value it does not take, is an error at the field, worded in the template's language; a right one is none (iter-1)", () => {
  const with_ = (settings: string, source = ZH) =>
    edit('tags: [demo, p0]', `tags: [demo, p0]\nsettings:\n  ${settings}`, source)

  assert.deepEqual(lint(with_('animations: off')), [])
  assert.deepEqual(lint(with_('timeFormat: 24h\n  timeZone: Asia/Tokyo')), [])
  assert.deepEqual(
    lint(with_('fontScale: 2')).map(({ line, rule, message }) => [line, rule, message]),
    [[5, 'settings', '没有叫 fontScale 的设置：turtle 认得的有 animations、timeFormat、timeZone']],
  )
  assert.deepEqual(messages(lint(with_('animations: none', EN))), [
    'animations takes off or on, not none',
  ])
  assert.deepEqual(messages(lint(with_('timeZone: Mars/Base'))), [
    'timeZone 要写 IANA 时区名，比如 Europe/Paris，不能是 Mars/Base',
  ])
  assert.deepEqual(messages(lint(edit('tags: [demo, p0]', 'tags: [demo, p0]\nsettings: off'))), [
    'settings 要写成"设置名: 值"的映射，比如 animations: off',
  ])
})

test("## 待确认 or ## Open questions holds a draft's questions: none is a problem in a draft, and one left past its draft is a warning at its first question (iter-1)", () => {
  const asked = (status: string, source = ZH, heading = '## 待确认') =>
    `${source.replace('status: draft', status)}\n${heading}\n- 列表为空时显示什么？\n- 要不要分页？\n`

  assert.deepEqual(found(lint(asked('status: draft'))), [])
  assert.deepEqual(
    lint(asked('')).map(({ level, rule, message }) => [level, rule, message]),
    [
      [
        'warning',
        'open-questions',
        '不是草稿，"## 待确认" 下还有 2 个问题：答完写进正文后删掉，或者标上 status: draft',
      ],
    ],
  )
  assert.deepEqual(messages(lint(asked('', EN, '## Open questions'))), [
    'not a draft, and 2 questions remain under "## Open questions": answer them into the md and take them out, or mark it status: draft',
  ])
})

const INTENT = [
  '---',
  'id: APP-REG-I01',
  'source: PRD §3.2',
  'network: scenarios/demo.scenario.json',
  'settings:',
  '  animations: off',
  '---',
  '## 预期行为',
  '1. 号码格式不对时不能继续',
  '',
].join('\n')

test("an intent is linted as session open --intent reads it, and for what it says it starts from: its id the file's, status draft or none, its scenario there, its settings known; questions past its draft are a warning (iter-1)", () => {
  const intent = (md: string, name = 'APP-REG-I01') =>
    lintIntent(md, { name, root: ROOT }).map(({ line, level, rule }) => `${line} ${level} ${rule}`)

  assert.deepEqual(intent(INTENT), [])
  assert.deepEqual(intent(INTENT, 'APP-REG-I02'), ['2 error id-matches-file'])
  assert.deepEqual(intent(INTENT.replace('id: APP-REG-I01\n', '')), ['1 error intent'])
  assert.deepEqual(intent(INTENT.replace('---\n## ', 'status: done\n---\n## ')), [
    '7 error front-matter',
  ])
  assert.deepEqual(intent(INTENT.replace('demo.scenario.json', 'none.json')), [
    '4 error network-file',
  ])
  assert.deepEqual(intent(INTENT.replace('animations: off', 'animations: none')), [
    '5 error settings',
  ])
  assert.deepEqual(intent(`${INTENT}\n## 待确认\n- 号码要不要带区号？\n`), [
    '12 warning open-questions',
  ])
  assert.deepEqual(
    intent(
      `${INTENT.replace('---\n## ', 'status: draft\n---\n## ')}\n## 待确认\n- 号码要不要带区号？\n`,
    ),
    [],
  )
  assert.deepEqual(
    lintIntent(INTENT.replace('id: APP-REG-I01\n', ''), { name: 'X', root: ROOT }).map(
      ({ message }) => message,
    ),
    ['意图读不出来：the front matter has no id'],
  )
})

test("turtle lint without paths checks the intents directory as well, a requirement's directory in it too, and runs as ever without one (iter-1)", async () => {
  const dir = project({
    'cases/DEMO-001.md': ZH,
    'intents/APP-REG-I01.md': INTENT,
    'intents/registration/APP-REG-I02.md': INTENT.replace('I01', 'I02').replace(
      'animations: off',
      'fontScale: 2',
    ),
  })
  const without = project({ 'cases/DEMO-001.md': ZH })

  const { code, err } = await turtle(dir, 'lint')
  const one = await turtle(dir, 'lint', 'intents/registration/APP-REG-I02.md')
  const none = await turtle(without, 'lint')

  assert.equal(code, 5)
  assert.match(err, /^intents\/registration\/APP-REG-I02\.md:5: error 没有叫 fontScale 的设置/m)
  assert.match(err, /3 files, 1 error, /)
  assert.match(one.err, /1 file, 1 error, 0 warnings/)
  assert.equal(none.code, 0)
})

test('turtle lint takes a coverage.md in the intents directory for a coverage table, not an intent (iter-1)', async () => {
  const coverage = [
    '---',
    'requirement: registration',
    'sources:',
    '  - PRD §3.2',
    '---',
    '## 需求条目',
    '| # | 条目 | 出处 | 意图 |',
    '| --- | --- | --- | --- |',
    '| 1 | 号码格式校验 | PRD §3.2 | APP-REG-I01#1 |',
    '',
  ].join('\n')
  const dir = project({
    'intents/registration/APP-REG-I01.md': INTENT,
    'intents/registration/coverage.md': coverage,
  })

  const fine = await turtle(dir, 'lint', 'intents')
  writeFileSync(join(dir, 'intents/registration/coverage.md'), coverage.replace('#1 |', '#2 |'))
  const broken = await turtle(dir, 'lint', 'intents')

  assert.equal(fine.code, 0, fine.err)
  assert.match(fine.out, /^2 files, 0 errors, 0 warnings$/m)
  assert.match(
    broken.err,
    /^intents\/registration\/coverage\.md:9: error APP-REG-I01 没有第 2 条预期行为：它有 1 条 \[coverage\]$/m,
  )
})

/** A md of the fixture's template whose steps are these lines, each "action" or "action\nexpect" */
function withSteps(template: string, steps: string[]): string {
  const expect = template === ZH ? '期望：' : 'Expect: '
  const heading = template === ZH ? '## 步骤' : '## Steps'
  const head = template.slice(0, template.indexOf(heading) + heading.length)
  const lines = steps.map((step, i) => {
    const [action, expected] = step.split('\n')
    return `${i + 1}. ${action}${expected === undefined ? '' : `\n   ${expect}${expected}`}`
  })
  return `${head}\n${lines.join('\n')}\n`
}

const values = (md: string) =>
  lint(md)
    .filter(({ rule }) => rule === 'values')
    .map(({ line, level, message }) => ({ line, level, message }))

test('values: a value one step records, 记为 {A}, a later one uses as {A}; a use no step records, one before its record, and a name recorded twice are errors, in the words of the template; braces that open JSON are none (stage 2)', () => {
  const fine = withSteps(ZH, [
    '记下第一张卡上的名字（记为 {A}）\n名字和 {A} 一样，请求是 {"cursor": null}，发出 PUT /items/{id}',
    '滑到下一张\n名字不再是 {A}',
  ])
  assert.deepEqual(values(fine), [])

  const wrong = withSteps(ZH, [
    '点 {B} 那一行',
    '记下标题（记为 {A}）',
    '再记一次（记为 {A}）\n标题是 {C}',
    '返回\n标题还是 {B}，记为 {B}',
  ])
  // The fixture's lines up to "## 步骤" are 13: step 1 is at 14
  assert.deepEqual(values(wrong), [
    { line: 14, level: 'error', message: '第 1 步用了 {B}，它到第 4 步才记下：先记再用' },
    {
      line: 16,
      level: 'error',
      message: '{A} 第 2 步记了，第 3 步又记：一个名字只记一次，另起一个名字',
    },
    { line: 17, level: 'error', message: '第 3 步用了 {C}，可没有哪一步"记为 {C}"' },
  ])
})

test('values: braces that are no name, {tab:all} or the {6} of a pattern, a query value ={cursor}, and those in quotes, the words of the App, are no use of a value; 记作 {A} records as 记为 {A} does, and (As {A}) as (as {A}) (final review)', () => {
  const zh = withSteps(ZH, [
    '记下第一张卡上的名字（记作 {A}）\n请求带 {tab:all}，验证码是 \\d{6}，地址是 /list?cursor={cursor}',
    '滑到下一张\n名字不再是 {A}，页脚写着 "共 {n} 件"',
  ])
  assert.deepEqual(values(zh), [])

  const en = withSteps(EN, ['note the first name (As {A})', 'swipe on\nthe name is no longer {A}'])
  assert.deepEqual(values(en), [])
})

test('values in the English template: (as {A}), in brackets, records, where "the same as {A}" uses it; the problems are worded in English (stage 2)', () => {
  const md = withSteps(EN, [
    'note the first name (as {A})\nthe title is the same as {A}',
    'tap {B}',
    'note it again (as {A})',
  ])

  assert.deepEqual(
    values(md).map(({ message }) => message),
    [
      'step 2 uses {B}, which no step records "as {B}"',
      '{A} is recorded in step 1 and again in step 3: record a name once, and give another value another',
    ],
  )
})

/** The zh fixture, or another md, with these lines after its status: */
const withFields = (lines: string, md = ZH) =>
  edit('status: draft\n', `status: draft\n${lines}\n`, md)

test('intent: names behaviors of the intents: one not written ID#n, an intent that is not there and a behavior it does not have are errors at the field, in the words of the template; source: and an empty reviewed: are none (requirement-to-run)', () => {
  const intents = new Map([['APP-X-I01', 2]])
  const check = (lines: string, md = ZH) =>
    lintCase(withFields(lines, md), {
      name: 'DEMO-001',
      projects: PROJECTS,
      withoutLocale: [],
      root: ROOT,
      intents,
    }).map(({ line, level, rule, message }) => `${line} ${level} ${rule}: ${message}`)
  const form = (given?: string) =>
    `8 error intent: intent ${given === undefined ? '' : `写成了 "${given}"：`}要写成 ID#n，` +
    '比如 APP-X-I01#2；出自几条行为的，写成列表 [APP-X-I01#2, APP-X-I02#1]'

  assert.deepEqual(check('intent: APP-X-I01#2\nsource: QA 用例表第 12 行\nreviewed:'), [])
  assert.deepEqual(check('intent: [APP-X-I01#1, APP-X-I01#2]'), [])
  assert.deepEqual(check('intent: APP-X-I01'), [form('APP-X-I01')])
  assert.deepEqual(check('intent: APP-X-I01#2, APP-X-I01#1'), [form('APP-X-I01#2, APP-X-I01#1')])
  for (const empty of [
    'intent:',
    'intent: []',
    'intent: {id: APP-X-I01}',
    // A list with anything but texts in it is no list of behaviors: nothing of it is dropped (review)
    'intent: [APP-X-I01#2, [APP-X-I01#9]]',
    'intent: [APP-X-I01#2, {APP-X-I01: 9}]',
    'intent: [APP-X-I01#2, ~]',
    'intent:\n  - APP-X-I01#2\n  - APP-X-I09: 1',
  ]) {
    assert.deepEqual(check(empty), [form()], empty)
  }
  assert.deepEqual(check('intent: APP-X-I01#0'), [
    '8 error intent: APP-X-I01 没有第 0 条预期行为：它有 2 条',
  ])
  assert.deepEqual(check('intent: APP-X-I01#02'), [])
  assert.deepEqual(check('intent: [APP-X-I09#1, APP-X-I01#3]'), [
    '8 error intent: 没有意图 APP-X-I09：intents/ 下没有这个 id 的意图',
    '8 error intent: APP-X-I01 没有第 3 条预期行为：它有 2 条',
  ])
  assert.deepEqual(check('intent: [APP-X-I01, APP-X-I09#1, APP-X-I01#3]', EN), [
    '8 error intent: intent says "APP-X-I01": write ID#n, as APP-X-I01#2, and a list for several, [APP-X-I01#2, APP-X-I02#1]',
    '8 error intent: no intent APP-X-I09: intents/ has no intent of that id',
    '8 error intent: APP-X-I01 has no behavior 3: it has 2',
  ])
})

test("turtle lint reads the intents of the intents directory, at its top and in a requirement's directory, for the intent: of each case, with paths or without; of an id two requirements have, a behavior either has is there (requirement-to-run)", async () => {
  const intent = (id: string, count: number) =>
    [
      '---',
      `id: ${id}`,
      '---',
      '## 预期行为',
      ...Array.from({ length: count }, (_, i) => `${i + 1}. 行为 ${i + 1}`),
      '',
    ].join('\n')
  const dir = project({
    'intents/APP-A-I01.md': intent('APP-A-I01', 1),
    'intents/list/APP-X-I01.md': intent('APP-X-I01', 2),
    'intents/old/APP-X-I01.md': intent('APP-X-I01', 1),
    'cases/A.md': named('A', withFields('intent: [APP-A-I01#1, APP-X-I01#2]')),
    'cases/B.md': named('B', withFields('intent: APP-X-I01#3')),
  })

  const all = await turtle(dir, 'lint')
  const one = await turtle(dir, 'lint', 'cases/A.md')

  assert.equal(all.code, 5)
  assert.match(
    all.err,
    /^cases\/B\.md:8: error APP-X-I01 没有第 3 条预期行为：它有 2 条 \[intent\]$/m,
  )
  assert.doesNotMatch(all.err, /^cases\/A\.md:\d+: error/m)
  assert.equal(one.code, 0, one.err)
  assert.match(one.out, /^1 file, 0 errors, /m)
})

test('turtle lint gives a coverage the behaviors the cases\' intent: names, with paths or without: one that no case names and its "## 没有用例的行为" does not list is a warning (requirement-to-run)', async () => {
  const intent = [
    '---',
    'id: APP-X-I01',
    '---',
    '## 预期行为',
    '1. 那一行移出列表',
    '2. 计数加一',
    '',
  ]
  const coverage = [
    '---',
    'requirement: list',
    'sources:',
    '  - PRD §4',
    '---',
    '## 需求条目',
    '| # | 条目 | 出处 | 意图 |',
    '| --- | --- | --- | --- |',
    '| 1 | 归档一行 | PRD §4.2 | APP-X-I01#1, APP-X-I01#2 |',
    '',
    '## 没有用例的行为',
    '| 行为 | 原因 |',
    '| --- | --- |',
    '| APP-X-I01#2 | 不写：纯界面细节 |',
    '',
  ]
  const dir = project({
    'intents/list/APP-X-I01.md': intent.join('\n'),
    'intents/list/coverage.md': coverage.join('\n'),
    'cases/A.md': named('A', withFields('intent: APP-X-I01#1')),
  })

  const all = await turtle(dir, 'lint')
  const intents = await turtle(dir, 'lint', 'intents')
  writeFileSync(join(dir, 'cases/A.md'), named('A'))
  const without = await turtle(dir, 'lint', 'intents')

  assert.equal(all.code, 0, all.err)
  assert.doesNotMatch(all.out, /coverage\.md:/)
  assert.match(intents.out, /^2 files, 0 errors, 0 warnings$/m)
  assert.match(
    without.out,
    /^intents\/list\/coverage\.md:11: warning APP-X-I01#1 没有用例，这里也没有写为什么：起草用例，或者在这张表里写上原因 \[coverage\]$/m,
  )
})

test("turtle lint reads only the md files that are files when it reads every case and intent: a dangling link, as an editor's lock file, a directory named x.md and an intents that is a file are passed over, where they crashed (review)", async () => {
  const dir = project({ 'cases/A.md': named('A'), 'intents/x.md/note.txt': 'not an intent' })
  symlinkSync('nowhere/x.md', join(dir, 'cases/.#B.md'))
  const file = project({ 'cases/A.md': named('A'), intents: 'not a directory' })

  const one = await turtle(dir, 'lint', 'cases/A.md')
  const beside = await turtle(file, 'lint', 'cases/A.md')

  assert.deepEqual([one.code, one.err], [0, ''])
  assert.match(one.out, /^1 file, 0 errors, /m)
  assert.deepEqual([beside.code, beside.err], [0, ''])
})

test('a behavior a case names as #02 is #2 for the coverage beside its intent too (review)', async () => {
  const dir = project({
    'intents/list/APP-X-I01.md': [
      '---',
      'id: APP-X-I01',
      '---',
      '## 预期行为',
      '1. 那一行移出列表',
      '2. 计数加一',
      '',
    ].join('\n'),
    'intents/list/coverage.md': [
      '---',
      'requirement: list',
      'sources:',
      '  - PRD §4',
      '---',
      '## 需求条目',
      '| # | 条目 | 出处 | 意图 |',
      '| --- | --- | --- | --- |',
      '| 1 | 归档一行 | PRD §4.2 | APP-X-I01#1, APP-X-I01#2 |',
      '',
      '## 没有用例的行为',
      '| 行为 | 原因 |',
      '| --- | --- |',
      '| APP-X-I01#1 | 待确认 Q1 |',
      '',
    ].join('\n'),
    'cases/A.md': named('A', withFields('intent: APP-X-I01#02')),
  })

  const { code, out } = await turtle(dir, 'lint', 'intents')

  assert.equal(code, 0)
  assert.match(out, /^2 files, 0 errors, 0 warnings$/m)
})
