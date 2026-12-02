import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseCase, type ParsedCase } from '../../src/case/load.ts'

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/md/${name}.md`, import.meta.url), 'utf8')

const ZH = fixture('zh')

/** An edit that has to apply: one that matched nothing would pass every "unchanged" check */
function edit(from: string, to: string, source = ZH): string {
  assert.ok(source.includes(from), `not in the md: ${from}`)
  return source.replace(from, to)
}

/** What the lock holds for a case */
const hashes = (parsed: ParsedCase): Record<string, string> => ({
  ctx: parsed.ctxHash,
  ...Object.fromEntries(parsed.steps.map((step) => [`s${step.number}`, step.hash])),
})

/** The lock entries that an edit of the zh fixture changes */
function changedHashes(edited: string): string[] {
  const before = hashes(parseCase(ZH))
  const after = hashes(parseCase(edited))
  return Object.keys({ ...before, ...after }).filter((key) => before[key] !== after[key])
}

test('front matter comes back as fields, with the line of each', () => {
  const parsed = parseCase(ZH)

  assert.deepEqual(
    [parsed.id, parsed.title, parsed.tags, parsed.devices, parsed.network, parsed.status],
    [
      'DEMO-001',
      '合成用例，只用来测解析',
      ['demo', 'p0'],
      ['android-emu'],
      'scenarios/demo.scenario.json',
      'draft',
    ],
  )
  assert.deepEqual(
    [
      parsed.lines.id,
      parsed.lines.title,
      parsed.lines.tags,
      parsed.lines.devices,
      parsed.lines.network,
      parsed.lines.status,
    ],
    [2, 3, 4, 5, 6, 7],
  )
  assert.equal(parsed.problem, null)
})

test('fields the front matter leaves out are null', () => {
  const parsed = parseCase('---\nid: DEMO-002\n---\n')

  assert.equal(parsed.id, 'DEMO-002')
  assert.deepEqual(
    [parsed.title, parsed.tags, parsed.devices, parsed.network, parsed.status],
    [null, null, null, null, null],
  )
})

test('sections come back as their text, with the line of each heading', () => {
  const parsed = parseCase(ZH)

  assert.equal(
    parsed.preconditions,
    '- 账号已登录\n- 提示语：会话列表里有 "Owen Kessler" 和 "See you Saturday"',
  )
  assert.equal(
    parsed.networkExpectations,
    '- 发出 GET /conversations/c01/messages，query 里 after 等于 "m006"',
  )
  assert.deepEqual(
    [parsed.lines.preconditions, parsed.lines.steps, parsed.lines.networkExpectations],
    [9, 13, 24],
  )
})

test('each step keeps its number, its texts and their lines', () => {
  const steps = parseCase(ZH).steps.map(({ number, action, actionLine, expect, expectLine }) => ({
    number,
    action,
    actionLine,
    expect,
    expectLine,
  }))

  assert.deepEqual(steps, [
    {
      number: 1,
      action: '点底部导航的 "Messages"',
      actionLine: 14,
      expect: '页面标题是 "Messages"',
      expectLine: 15,
    },
    {
      number: 2,
      action: '点 "Owen Kessler" 这一行， 等聊天页打开',
      actionLine: 16,
      expect: '聊天页显示 "Owen Kessler"， 并且下方有 "See you Saturday"',
      expectLine: 18,
    },
    { number: 3, action: '向上滑动列表', actionLine: 20, expect: null, expectLine: null },
    {
      number: 4,
      action: '点左上角的返回按钮',
      actionLine: 21,
      expect: '回到 "Messages" 页面，时间是 12:30',
      expectLine: 22,
    },
  ])
})

test('a section the template does not know ends the one before it', () => {
  const parsed = parseCase(
    [
      '## 前置',
      '- 已登录',
      '## 备注',
      '- 不属于前置',
      '## 步骤',
      '1. 点 A',
      '## 备注',
      '不属于第 1 步',
      '2. 也不是一步',
    ].join('\n'),
  )

  assert.equal(parsed.preconditions, '- 已登录')
  assert.deepEqual(
    parsed.steps.map((step) => step.action),
    ['点 A'],
  )
})

test('a subheading is part of its section', () => {
  assert.equal(parseCase('## 前置\n### 账号\n- 已登录').preconditions, '### 账号\n- 已登录')
})

test('an empty section is there, and only a missing one is null', () => {
  const parsed = parseCase('## 前置\n\n## 步骤\n1. 点 A')

  assert.deepEqual([parsed.preconditions, parsed.networkExpectations], ['', null])
})

test('a blank line does not end a step', () => {
  const [step] = parseCase('## 步骤\n1. 点 A\n\n   期望：看到 B\n\n   和 C\n').steps

  assert.deepEqual([step?.action, step?.expect, step?.expectLine], ['点 A', '看到 B 和 C', 4])
})

test('text and a colon after a keyword are not a keyword', () => {
  const [step] = parseCase('## 步骤\n1. 点 A\n   Expected: 不是关键字\n   期望值：也不是').steps

  assert.deepEqual([step?.action, step?.expect], ['点 A Expected: 不是关键字 期望值：也不是', null])
})

test('an expect with its text on the next line', () => {
  const [step] = parseCase('## 步骤\n1. 点 A\n   期望：\n   看到 B').steps

  assert.deepEqual([step?.expect, step?.expectLine], ['看到 B', 3])
})

test('Chinese, English and mixed templates parse to the same structure', () => {
  // The three fixtures have the same sentences, and differ only in their keywords; the mixed one
  // also has all four spellings of the expect keyword
  const zh = parseCase(ZH)

  for (const name of ['en', 'mixed']) {
    assert.deepEqual({ ...parseCase(fixture(name)), language: zh.language }, zh, name)
  }
})

test('the template language is the one of the steps heading', () => {
  assert.equal(parseCase(ZH).language, 'zh')
  assert.equal(parseCase(fixture('en')).language, 'en')
  // Its preconditions heading is Chinese
  assert.equal(parseCase(fixture('mixed')).language, 'en')
  assert.equal(parseCase(fixture('en').replace('## Steps', '## 步骤')).language, 'zh')
  assert.equal(parseCase('## 前置\n- 已登录').language, null)
})

test('a hash is sha256 of the normalized fields, a line each, cut to 6 hex digits', () => {
  const parsed = parseCase(ZH)
  const sha6 = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 6)

  assert.equal(parsed.steps[0]?.hash, sha6('点底部导航的 "Messages"\n页面标题是 "Messages"'))
  // A step without an expect has an empty line for it
  assert.equal(parsed.steps[2]?.hash, sha6('向上滑动列表\n'))
  assert.equal(
    parsed.ctxHash,
    sha6(
      'scenarios/demo.scenario.json\n' +
        '- 账号已登录 - 提示语:会话列表里有 "Owen Kessler" 和 "See you Saturday"\n' +
        '- 发出 GET /conversations/c01/messages，query 里 after 等于 "m006"',
    ),
  )
})

test('whitespace and the width of a colon change no hash', () => {
  for (const edited of [
    edit('   期望：页面标题是 "Messages"', '\t期望 :  页面标题是  "Messages"  '),
    edit('点底部导航的 "Messages"', '点底部导航的\u3000"Messages"'),
    edit('   等聊天页打开', '\u3000\u3000等聊天页打开\u3000 '),
    edit('时间是 12:30', '时间是 12：30'),
    edit('- 提示语：会话列表里有', '- 提示语: 会话列表里有'),
    edit('3. 向上滑动列表\n', '3.   向上滑动列表\n\n'),
    edit('- 账号已登录\n', '-  账号已登录  \n\n'),
    ZH.replaceAll('\n', '\r\n'),
  ]) {
    assert.deepEqual(changedHashes(edited), [], edited)
  }
})

test('editing a step changes its hash and no other', () => {
  assert.deepEqual(changedHashes(edit('点左上角的返回按钮', '点右上角的关闭按钮')), ['s4'])
  assert.deepEqual(changedHashes(edit('页面标题是 "Messages"', '页面标题是 "Start"')), ['s1'])
  assert.deepEqual(changedHashes(edit('   并且下方有 "See you Saturday"\n', '')), ['s2'])
  assert.deepEqual(changedHashes(edit('3. 向上滑动列表\n', '3. 向上滑动列表\n   期望：到底\n')), [
    's3',
  ])
  // The same words, moved from the action to the expect
  assert.deepEqual(changedHashes(edit('等聊天页打开\n   期望：', '期望：等聊天页打开\n   ')), [
    's2',
  ])
})

test('the step number is not part of the step hash', () => {
  const renumbered = parseCase(edit('3. 向上滑动列表', '7. 向上滑动列表')).steps[2]

  assert.equal(renumbered?.hash, parseCase(ZH).steps[2]?.hash)
})

test('title, tags, status and devices change no hash', () => {
  for (const edited of [
    edit('title: 合成用例，只用来测解析', 'title: 改过的标题'),
    edit('tags: [demo, p0]', 'tags: [demo]'),
    edit('status: draft', 'status: ready'),
    edit('devices: [android-emu]', 'devices: [android-emu, ios-sim]'),
  ]) {
    assert.deepEqual(changedHashes(edited), [], edited)
  }
})

test('network, the preconditions and the network expectations change only ctx', () => {
  const moved = '- 提示语：会话列表里有 "Owen Kessler" 和 "See you Saturday"\n'

  for (const edited of [
    edit('scenarios/demo.scenario.json', 'scenarios/other.scenario.json'),
    edit('network: scenarios/demo.scenario.json\n', ''),
    edit('- 账号已登录', '- 账号未登录'),
    edit('after 等于 "m006"', 'after 等于 "m005"'),
    // The same words, moved from the end of the preconditions to the network expectations
    edit('## 网络期望\n', `## 网络期望\n${moved}`, edit(moved, '')),
  ]) {
    assert.deepEqual(changedHashes(edited), ['ctx'], edited)
  }
})

test('missing sections are null, with no steps and no language', () => {
  const parsed = parseCase('---\nid: DEMO-003\n---\n')

  assert.deepEqual(
    [parsed.preconditions, parsed.steps, parsed.networkExpectations, parsed.language],
    [null, [], null, null],
  )
  assert.deepEqual([parsed.lines, parsed.problem], [{ id: 2 }, null])
})

test('step numbers are kept as written, gaps and repeats included', () => {
  const parsed = parseCase('## 步骤\n1. 点 A\n3. 点 B\n3. 点 C\n05. 点 D')

  assert.deepEqual(
    parsed.steps.map((step) => step.number),
    [1, 3, 3, 5],
  )
})

test('without front matter the fields are null, and the sections still parse', () => {
  for (const md of ['', '## 前置\n- 已登录\n## 步骤\n1. 点 A\n   期望：看到 B']) {
    const parsed = parseCase(md)

    assert.deepEqual(
      [parsed.id, parsed.title, parsed.tags, parsed.devices, parsed.network, parsed.status],
      [null, null, null, null, null, null],
    )
    assert.equal(parsed.problem, null)
  }
  assert.equal(parseCase('## 步骤\n1. 点 A\n   期望：看到 B').steps[0]?.expect, '看到 B')
})

test('broken YAML is a problem at its line in the file, and the rest still parses', () => {
  const parsed = parseCase(edit('title: 合成用例，只用来测解析', 'title: 合成用例: 只用来测解析'))

  assert.equal(parsed.problem?.line, 3)
  assert.ok(parsed.problem?.message)
  assert.deepEqual([parsed.id, parsed.tags, parsed.network], [null, null, null])
  assert.deepEqual([parsed.steps.length, parsed.language], [4, 'zh'])
  assert.notEqual(parsed.preconditions, null)
})

test('front matter without its closing line is a problem, and the sections still parse', () => {
  const parsed = parseCase(edit('status: draft\n---\n', 'status: draft\n'))

  assert.equal(parsed.problem?.line, 1)
  assert.ok(parsed.problem?.message)
  assert.equal(parsed.id, null)
  assert.equal(parsed.steps.length, 4)
})

test('front matter that is empty or not a mapping leaves every field null', () => {
  for (const front of ['', '- a\n- b', 'just text']) {
    const parsed = parseCase(`---\n${front}\n---\n## 步骤\n1. 点 A`)

    assert.deepEqual([parsed.id, parsed.tags, parsed.problem], [null, null, null], front)
    assert.equal(parsed.steps.length, 1)
  }
})

test('a field of the wrong kind is null, and a number or a boolean is text', () => {
  const parsed = parseCase(
    '---\nid: 123\ntitle: [a, b]\ntags: smoke\ndevices: [android-emu, 7]\nnetwork: { file: a.json }\nstatus:\n---\n',
  )

  assert.deepEqual(
    [parsed.id, parsed.title, parsed.tags, parsed.devices, parsed.network, parsed.status],
    ['123', null, null, ['android-emu', '7'], null, null],
  )
})

test('an alias that YAML cannot resolve leaves that field null', () => {
  // yaml reports no error for it, and throws only when it builds the value
  const parsed = parseCase('---\nid: *nope\ntitle: T\n---\n')

  assert.deepEqual([parsed.id, parsed.title], [null, 'T'])
})

test('CRLF line endings and a byte order mark change nothing', () => {
  const zh = parseCase(ZH)

  assert.deepEqual(parseCase(ZH.replaceAll('\n', '\r\n')), zh)
  assert.deepEqual(parseCase(`﻿${ZH}`), zh)
})

test('a section written twice is read as one, so that no text is lost', () => {
  const parsed = parseCase(
    '## 前置\n- 已登录\n## 步骤\n1. 点 A\n## Preconditions\n- 有两张照片\n## Steps\n2. 点 B',
  )

  assert.equal(parsed.preconditions, '- 已登录\n- 有两张照片')
  assert.deepEqual(
    parsed.steps.map((step) => step.number),
    [1, 2],
  )
  assert.deepEqual([parsed.lines.preconditions, parsed.lines.steps, parsed.language], [1, 3, 'zh'])
})

test('a second expect in a step goes on with the first', () => {
  const [step] = parseCase('## 步骤\n1. 点 A\n   期望：看到 B\n   Expect: 看到 C').steps

  assert.deepEqual([step?.expect, step?.expectLine], ['看到 B 看到 C', 3])
})

test('a line under a step belongs to it even without the indent', () => {
  // Markdown reads it as part of the same list item, and leaving it out would leave it out of the
  // hash too
  const [step] = parseCase('## 步骤\n1. 点 A\n期望：看到 B\n和 C').steps

  assert.deepEqual([step?.action, step?.expect], ['点 A', '看到 B 和 C'])
})

test('settings: goes into the lock of the md that has it, and the lock of one without stays as it was (iter-1)', () => {
  const parsed = parseCase(ZH)
  const withSettings = parseCase(ZH.replace('---\n', '---\nsettings:\n  animations: off\n'))

  assert.equal(parsed.settings, null)
  assert.deepEqual(withSettings.settings, { animations: 'off' })
  assert.notEqual(withSettings.ctxHash, parsed.ctxHash)
  assert.deepEqual(
    withSettings.steps.map(({ hash }) => hash),
    parsed.steps.map(({ hash }) => hash),
  )
})

test('intent: names the behaviors a case comes from, one as text and several as a list, and is null without it; it, source: and reviewed:, empty or filled, change no hash (requirement-to-run)', () => {
  const one = parseCase(edit('status: draft\n', 'status: draft\nintent: APP-X-I01#2\n'))
  const several = parseCase(
    edit('status: draft\n', 'status: draft\nintent: [APP-X-I01#2, APP-X-I02#1]\n'),
  )

  assert.deepEqual([one.intent, one.lines.intent], [['APP-X-I01#2'], 8])
  assert.deepEqual(several.intent, ['APP-X-I01#2', 'APP-X-I02#1'])
  assert.equal(parseCase(ZH).intent, null)
  for (const reviewed of ['reviewed:', 'reviewed: QA 2026-11-27']) {
    const fields = `status: draft\nintent: APP-X-I01#2\nsource: QA 用例表第 12 行\n${reviewed}\n`
    assert.deepEqual(changedHashes(edit('status: draft\n', fields)), [], reviewed)
  }
})
