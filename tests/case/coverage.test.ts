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
  writeFileSync(join(dir, 'APP-X-I01.md'), intent('APP-X-I01', ['前卡离开', '计数加一']))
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
  '| 1 | 在列表里直接跳过前卡 | PRD §4.2 | APP-X-I01#1, APP-X-I01#2 |',
  '| 2 | 处理完后显示空状态 | PRD §4.3 | APP-X-I02#1 |',
  '| 3 | 卡片的模糊效果 | 设计稿「卡片」帧 | 不覆盖：纯视觉，走设计走查 |',
  '| 4 | 达到上限后的提示 | 讨论 11-02 | 待确认 Q1 |',
  '',
  '## 待确认',
  '1. Q1 达到上限以后提示什么？',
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
    lint(ZH.replace('| 3 | 卡片的模糊效果 | 设计稿「卡片」帧 |', '| 3 | 卡片的模糊效果 |')),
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
    .replace('1. Q1 达到上限以后提示什么？', '1. Q1 What then?\n2. Q2 And after?')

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
