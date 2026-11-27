// coverage.md (iter-1): each rule of lint's on a coverage table, one that breaks it and one that
// does not, in a requirement's directory with its intents beside it
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { dependenciesOf, lintCoverage } from '../../src/case/coverage.ts'

const intent = (id: string, behaviors: string[]) =>
  [
    '---',
    `id: ${id}`,
    '---',
    '## 预期行为',
    ...behaviors.map((text, i) => `${i + 1}. ${text}`),
    '',
  ].join('\n')

/** A requirement's directory: two intents, I01 with two behaviors and I02 with one */
function requirement(): string {
  const dir = mkdtempSync(join(tmpdir(), 'turtle-coverage-'))
  writeFileSync(join(dir, 'APP-X-I01.md'), intent('APP-X-I01', ['那一行移出列表', '计数加一']))
  writeFileSync(join(dir, 'APP-X-I02.md'), intent('APP-X-I02', ['清空后显示空状态']))
  return dir
}

const HEAD = [
  '---',
  'requirement: list-actions',
  'sources:',
  '  - PRD §4',
  '  - 设计稿「列表」帧',
  '---',
]

const ZH = [
  ...HEAD,
  '## 需求条目',
  '| # | 条目 | 出处 | 意图 |',
  '| --- | --- | --- | --- |',
  '| 1 | 在列表里直接归档一行 | PRD §4.2 | APP-X-I01#1, APP-X-I01#2 |',
  '| 2 | 处理完后显示空状态 | PRD §4.3 | APP-X-I02#1 |',
  '| 3 | 行的分隔线样式 | 设计稿「列表」帧 | 不覆盖：纯视觉，走设计走查 |',
  '| 4 | 归档失败时的提示 | 讨论 11-02 | 待确认 Q1 |',
  '',
  '## 待确认',
  '1. Q1 归档失败时提示什么？',
  '',
].join('\n')

/** Each problem as `<line> <level>: <message>` */
const lint = (md: string, dir = requirement()) =>
  lintCoverage(md, { dir }).map(({ line, level, message }) => `${line} ${level}: ${message}`)

test('a coverage table whose rows each have a source and say what covers them, every intent and behavior named there, has no problem', () => {
  assert.deepEqual(lint(ZH), [])
})

test('the front matter names the requirement and lists its sources', () => {
  assert.deepEqual(lint(ZH.replace('requirement: list-actions\n', '')), [
    '1 error: front matter 缺少 requirement：写上需求的名字',
  ])
  assert.deepEqual(
    lint(ZH.replace('sources:\n  - PRD §4\n  - 设计稿「列表」帧\n', 'sources: []\n')),
    ['1 error: front matter 缺少 sources：列出需求资料，每项一行'],
  )
})

test('a coverage with no table of rows is an error', () => {
  assert.deepEqual(lint([...HEAD, '## 需求条目', ''].join('\n')), [
    '7 error: 没有 "## 需求条目" 表：每个需求条目一行，| # | 条目 | 出处 | 意图 |',
  ])
})

test('a row with fewer than four cells, or no source, is an error at its line', () => {
  assert.deepEqual(
    lint(ZH.replace('| 3 | 行的分隔线样式 | 设计稿「列表」帧 |', '| 3 | 行的分隔线样式 |')),
    ['12 error: 这一行不到四列：| # | 条目 | 出处 | 意图 |'],
  )
  assert.deepEqual(lint(ZH.replace('| PRD §4.3 |', '|  |')), [
    '11 error: 这一行没有出处：写明出自需求资料的哪里',
  ])
})

test('the intents cell is a list of ID#n, "不覆盖：<原因>" with its reason, or "待确认 Qn" of a question there', () => {
  assert.deepEqual(lint(ZH.replace('APP-X-I02#1 |', 'I02 第一条 |')), [
    '7 warning: APP-X-I02#1 不对应任何需求条目：这条期望出处不明',
    '11 error: 意图一列写成了 "I02 第一条"：要么是 ID#n 的列表（要等问题答复的，后面接 "；待确认 Qn"），要么是 "不覆盖：原因"，要么是 "待确认 Qn"',
  ])
  assert.deepEqual(lint(ZH.replace('不覆盖：纯视觉，走设计走查', '不覆盖：')), [
    '12 error: "不覆盖" 后面要写原因',
  ])
  assert.deepEqual(lint(ZH.replace('待确认 Q1 |', '待确认 Q2 |')), [
    '13 error: "## 待确认" 里没有 Q2',
  ])
})

test('an intent or a behavior a row names that is not there is an error; a behavior no row names is a warning', () => {
  assert.deepEqual(lint(ZH.replace('APP-X-I02#1 |', 'APP-X-I03#1 |')), [
    '7 warning: APP-X-I02#1 不对应任何需求条目：这条期望出处不明',
    '11 error: 没有意图 APP-X-I03：这个目录里没有这个 id 的意图',
  ])
  assert.deepEqual(lint(ZH.replace('APP-X-I01#1, APP-X-I01#2', 'APP-X-I01#1, APP-X-I01#3')), [
    '7 warning: APP-X-I01#2 不对应任何需求条目：这条期望出处不明',
    '10 error: APP-X-I01 没有第 3 条预期行为：它有 2 条',
  ])
})

test('the English headings and words mean the same, and its problems are in English', () => {
  const en = ZH.replace('## 需求条目', '## Requirements')
    .replace('不覆盖：纯视觉，走设计走查', 'Not covered: visual only')
    .replace('待确认 Q1 |', 'Open Q1 |')
    .replace('## 待确认', '## Open questions')

  assert.deepEqual(lint(en), [])
  assert.deepEqual(lint(en.replace('Not covered: visual only', 'Not covered:')), [
    '12 error: "Not covered" takes a reason',
  ])
})

test("GFM's shorter delimiter rows, a hyphen a cell and colons either side, are no data rows (review 3)", () => {
  assert.deepEqual(lint(ZH.replace('| --- | --- | --- | --- |', '|:-:|:-|-|-:|')), [])
})

test('a row covered by behaviors that wait on questions says so after them, "ID#n；待确认 Qn、Qn" or "ID#n; Open Qn, Qn": each question is there, and dependenciesOf maps each behavior to them (iter-3)', () => {
  const waiting = ZH.replace('| 待确认 Q1 |', '| APP-X-I01#2；待确认 Q1 |')
  const en = waiting
    .replace('## 需求条目', '## Requirements')
    .replace('不覆盖：纯视觉，走设计走查', 'Not covered: visual only')
    .replace('APP-X-I01#2；待确认 Q1', 'APP-X-I01#2, APP-X-I02#1; Open Q1, Q2')
    .replace('## 待确认', '## Open questions')
    .replace('1. Q1 归档失败时提示什么？', '1. Q1 What then?\n2. Q2 And after?')

  assert.deepEqual(lint(waiting), [])
  assert.deepEqual(lint(en), [])
  assert.deepEqual(lint(waiting.replace('；待确认 Q1', '；待确认 Q1、Q2')), [
    '13 error: "## 待确认" 里没有 Q2',
  ])
  assert.deepEqual(lint(waiting.replace('；待确认 Q1', '；Q1')).length, 1)
  assert.deepEqual([...dependenciesOf(waiting)], [['APP-X-I01#2', ['Q1']]])
  assert.deepEqual(
    [...dependenciesOf(en)],
    [
      ['APP-X-I01#2', ['Q1', 'Q2']],
      ['APP-X-I02#1', ['Q1', 'Q2']],
    ],
  )
  assert.equal(dependenciesOf(ZH).size, 0)
})

// The sections of a coverage a person reads and confirms (coverage-sections): what was decided,
// the implicit requirements gone through, who confirmed it and what changed since
const DECIDED = [
  '',
  '## 已决定',
  '| # | 日期 | 决定 | 谁说的 | 出处 | 原来的问题 | 落到哪 |',
  '| --- | --- | --- | --- | --- | --- | --- |',
  '| D1 | 11-02 | 处理完后显示空状态 | 产品 | 讨论 11-02 | 原 Q2 | 第 2 行 |',
  '',
].join('\n')

/** What lint says of a decision a row's source cites that is not there */
const missing = (d: string, line = 11) =>
  `${line} error: "## 已决定" 里没有 ${d}：每个决定是那张表里的一行，第一格写 ${d}`

test('a row whose source cites "已决定 Dn" has that decision under "## 已决定", a row of its table or an item of its list; one that is not there is an error at the row (coverage-sections)', () => {
  const cited = ZH.replace('| PRD §4.3 |', '| PRD §4.3；已决定 D1 |')

  assert.deepEqual(lint(cited + DECIDED), [])
  assert.deepEqual(lint(cited + '\n## 已决定\n1. D1 处理完后显示空状态（产品，11-02）\n'), [])
  assert.deepEqual(lint(cited), [missing('D1')])
  // Written without the space, as Chinese is, it is the same citation
  assert.deepEqual(lint(cited.replace('已决定 D1', '已决定D2') + DECIDED), [missing('D2')])
  assert.deepEqual(lint(cited.replace('已决定 D1', '已决定 D1、D3') + DECIDED), [missing('D3')])
  // Before the rows as well: a person reads what was decided first
  assert.deepEqual(lint(cited.replace('## 需求条目', `${DECIDED.trim()}\n\n## 需求条目`)), [])
})

const DECISIONS = '\n## Decisions\n| # | Decision |\n| --- | --- |\n| D1 | An empty state |\n'

test('the English "## Decisions" and "Decision Dn" mean the same (coverage-sections)', () => {
  const en = ZH.replace('## 需求条目', '## Requirements')
    .replace('不覆盖：纯视觉，走设计走查', 'Not covered: visual only')
    .replace('待确认 Q1 |', 'Open Q1 |')
    .replace('## 待确认', '## Open questions')
    .replace('| PRD §4.3 |', '| PRD §4.3; Decision D1 |')

  assert.deepEqual(lint(en + DECISIONS), [])
  assert.deepEqual(lint(en), [
    '11 error: "## Decisions" has no D1: each decision is a row of its table, D1 in the first cell',
  ])
  assert.deepEqual(lint(en.replace('Decision D1', 'Decisions D1, D3') + DECISIONS), [
    '11 error: "## Decisions" has no D3: each decision is a row of its table, D3 in the first cell',
  ])
  assert.deepEqual(lint(en.replace('Decision D1', 'Decision D1 and D3') + DECISIONS), [
    `11 error: the source's "Decision D1 and D3" cannot be read: write "Decision D1" or "Decision D1, D3", apart from the other sources by "; "`,
  ])
})

// The review of coverage-sections: a citation is a part of the source of its own, read whole
const cite = (source: string, decided = DECIDED) =>
  lint(ZH.replace('| PRD §4.3 |', `| ${source} |`) + decided)

test('a source cites decisions in a part of its own, between "；", that begins with 已决定 or Decision: a colon after the word, names in either case, each said once; a part that begins so and cannot be read says how to write it (review)', () => {
  assert.deepEqual(cite('PRD §4.3；已决定：D1'), [])
  assert.deepEqual(cite('PRD §4.3；已决定 d1', DECIDED.replace('| D1 |', '| d1 |')), [])
  assert.deepEqual(cite('PRD §4.3；已决定 D3、D3'), [missing('D3')])
  for (const bad of [
    '已决定 D1 和 D3',
    '已决定（D3）',
    '已决定 D1/D3',
    '已决定 D1（产品，11-02）',
  ]) {
    assert.deepEqual(cite(`PRD §4.3；${bad}`), [
      `11 error: 出处里的 "${bad}" 读不出来：写成 "已决定 D1" 或 "已决定 D1、D3"，和别的出处用 "；" 隔开`,
    ])
  }
})

test('a source that only mentions a decision, in a part that does not begin with the word for one, or with no Dn, cites none, as before 0.5.1 (review)', () => {
  for (const source of [
    'ADR-7 Decision D2',
    '讨论 11-02（产品已决定D2方案）',
    'Design decision D12 in Figma',
    'Indecision D3',
    'Decisionmaking D2',
    'PRD §3；已决定不做分组',
  ]) {
    assert.deepEqual(cite(source, ''), [], source)
  }
})

test('the tables of the sections for people are no rows of the requirement, and a coverage without those sections lints as before (coverage-sections)', () => {
  const people = [
    '',
    '## 要各方确认的',
    '| 角色 | 要答的问题 | 要看的条目 |',
    '| --- | --- | --- |',
    '| 产品 | Q1 | 范围 |',
    '',
    '## 隐含需求检查',
    '| 类别 | 要问的 | 着落 |',
    '| --- | --- | --- |',
    '| 数据状态 | 没有、只有一个、很多 | 第 2 行 |',
    '',
    '## 确认记录',
    '| 角色 | 谁 | 日期 |',
    '| --- | --- | --- |',
    '| 产品 | 张三 | 11-27 |',
    '',
    '## 变更记录',
    '| 日期 | 改了什么 | 为什么 | 谁批准 | 影响到的下游 |',
    '| --- | --- | --- | --- | --- |',
    '',
  ].join('\n')

  assert.deepEqual(lint(ZH + DECIDED + people), [])
  assert.deepEqual(lint(ZH), [])
})

/** A coverage with "## 没有用例的行为" after it, or another heading, a table of these rows */
const withoutCase = (rows: string[], md = ZH, heading = '## 没有用例的行为') =>
  [md, heading, '| 行为 | 原因 |', '| --- | --- |', ...rows, ''].join('\n')

test('"## 没有用例的行为" lists the behaviors no case names, each with why: a row of no behavior that is there, or with no reason, is an error at it; a behavior no case names and no row lists is a warning at the heading, one naming each; a coverage without the section is not checked for them (requirement-to-run)', () => {
  const cased = new Set(['APP-X-I01#1'])
  const check = (md: string) =>
    lintCoverage(md, { dir: requirement(), cased }).map(
      ({ line, level, message }) => `${line} ${level}: ${message}`,
    )
  const missing = (refs: string) =>
    `18 warning: ${refs} 没有用例，这里也没有写为什么：起草用例，或者在这张表里写上原因`

  assert.deepEqual(
    check(
      withoutCase([
        '| APP-X-I01#2 | 待确认 Q1 |',
        '| APP-X-I02#1 | 造不出状态：没有清空过的账号 |',
      ]),
    ),
    [],
  )
  assert.deepEqual(
    check(
      withoutCase([
        '| APP-X-I01#2 | 待确认 Q1 |',
        '| APP-X-I02#1 | |',
        '| APP-X-I09#1 | 不写 |',
        '| APP-X-I01#3 | 不写 |',
        '| 那一行移出列表 | 不写 |',
        '| APP-X-I01#0 | 不写 |',
      ]),
    ),
    [
      '22 error: 第二格要写为什么没有用例',
      '23 error: 没有意图 APP-X-I09：这个目录里没有这个 id 的意图',
      '24 error: APP-X-I01 没有第 3 条预期行为：它有 2 条',
      '25 error: "## 没有用例的行为" 里写成了 "那一行移出列表"：第一格写一条预期行为，ID#n',
      '26 error: APP-X-I01 没有第 0 条预期行为：它有 2 条',
    ],
  )
  assert.deepEqual(check(withoutCase(['| APP-X-I01#2 | 待确认 Q1 |'])), [missing('APP-X-I02#1')])
  assert.deepEqual(check(withoutCase([])), [missing('APP-X-I01#2、APP-X-I02#1')])
  assert.deepEqual(check(ZH), [])

  const en = ZH.replace('## 需求条目', '## Requirements')
    .replace('不覆盖：纯视觉，走设计走查', 'Not covered: visual only')
    .replace('待确认 Q1 |', 'Open Q1 |')
    .replace('## 待确认', '## Open questions')
  assert.deepEqual(
    check(
      withoutCase(['| APP-X-I02#1 | |', '| ID | Open Q1 |'], en, '## Behaviors without a case'),
    ),
    [
      '18 warning: APP-X-I01#2 has no case, and no row here says why: draft a case, or add a row with the reason',
      '21 error: the second cell says why it has no case',
      '22 error: "## Behaviors without a case" says "ID": the first cell is a behavior, ID#n',
    ],
  )
})
