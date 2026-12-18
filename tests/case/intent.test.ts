// An intent md as data (intent-acceptance): front matter, the sections, the behaviors expected
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { parseIntent, readIntent } from '../../src/case/intent.ts'

const ZH = [
  '---',
  'id: APP-REG-I01',
  'priority: P0',
  'source: PRD §3.2 注册',
  '---',
  '## 场景',
  '新用户用手机号注册。',
  '',
  '## 目标',
  '新号码能完成注册并进入首页。',
  '',
  '## 预期行为',
  '1. 号码格式不对时不能继续',
  '2. 输入正确验证码后进入资料页',
  '3. 资料填完后进入首页，',
  '   并且处于已登录状态',
  '',
].join('\n')

test('an intent md gives its front matter, scenario, objective and each behavior expected, a wrapped one on one line', () => {
  const { intent, problem } = parseIntent(ZH)

  assert.equal(problem, null)
  assert.deepEqual(intent, {
    id: 'APP-REG-I01',
    priority: 'P0',
    source: 'PRD §3.2 注册',
    status: null,
    network: null,
    snapshot: null,
    settings: null,
    scenario: '新用户用手机号注册。',
    objective: '新号码能完成注册并进入首页。',
    behaviors: [
      { n: 1, text: '号码格式不对时不能继续', line: 13 },
      { n: 2, text: '输入正确验证码后进入资料页', line: 14 },
      { n: 3, text: '资料填完后进入首页， 并且处于已登录状态', line: 15 },
    ],
    openQuestions: [],
    language: 'zh',
    lines: { id: 2, priority: 3, source: 4 },
  })
})

test('the English headings mean the same, and one intent may mix them; priority, source, scenario and objective may be left out', () => {
  const md = [
    '---',
    'id: APP-REG-I02',
    '---',
    '## Expected behavior',
    '1. The code field takes six digits',
    '## 场景',
    'A code sent by text',
    '',
  ].join('\n')

  const { intent, problem } = parseIntent(md)

  assert.equal(problem, null)
  assert.deepEqual(intent, {
    id: 'APP-REG-I02',
    priority: null,
    source: null,
    status: null,
    network: null,
    snapshot: null,
    settings: null,
    scenario: 'A code sent by text',
    objective: null,
    behaviors: [{ n: 1, text: 'The code field takes six digits', line: 5 }],
    openQuestions: [],
    // By the heading of its behaviors (report-english)
    language: 'en',
    lines: { id: 2 },
  })
})

test('an intent with no id, no behavior expected, or behaviors not numbered from 1 without gaps is a problem at its line', () => {
  const noId = parseIntent('---\npriority: P0\n---\n## 预期行为\n1. a\n')
  const none = parseIntent('---\nid: X\n---\n## 场景\nsomething\n')
  const gap = parseIntent('---\nid: X\n---\n## 预期行为\n1. a\n3. b\n')
  const noFrontMatter = parseIntent('## 预期行为\n1. a\n')

  assert.deepEqual(noId.problem, { line: 1, message: 'the front matter has no id' })
  assert.deepEqual(none.problem, {
    line: 1,
    message:
      'there is no behavior expected: a numbered list under ## 预期行为 or ## Expected behavior',
  })
  assert.deepEqual(gap.problem, {
    line: 6,
    message: 'behavior 3 comes after 1: number them 1, 2, 3, …',
  })
  assert.deepEqual(noFrontMatter.problem, { line: 1, message: 'the front matter has no id' })
})

test('readIntent reads the file relative to the project, and an intent that is not there or has a problem is CONFIG_INVALID naming the file and the line', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'turtle-intent-'))
  writeFileSync(join(cwd, 'good.md'), ZH)
  writeFileSync(join(cwd, 'bad.md'), '---\nid: X\n---\n')

  assert.equal(readIntent(cwd, 'good.md').behaviors.length, 3)
  assert.throws(
    () => readIntent(cwd, 'missing.md'),
    (error: { code: string; message: string }) =>
      error.code === 'CONFIG_INVALID' && /cannot read .*missing\.md/.test(error.message),
  )
  assert.throws(
    () => readIntent(cwd, 'bad.md'),
    (error: { code: string; message: string }) =>
      error.code === 'CONFIG_INVALID' &&
      /^bad\.md:1: there is no behavior expected/.test(error.message),
  )
})

test('an intent says what its session starts from, network, snapshot and settings, whether it is a draft, and the questions the requirements left open, under either heading (iter-1)', () => {
  const md = [
    '---',
    'id: APP-REG-I03',
    'status: draft',
    'network: scenarios/reg.json',
    'snapshot: logged-out',
    'settings:',
    '  animations: off',
    '---',
    '## 预期行为',
    '1. 验证码错三次后要等一分钟',
    '',
    '## 待确认',
    '- 一分钟从哪一次算起？',
    '2. 等待时能不能换号码',
    'a line that is no item',
    '## Open questions',
    '- Is the wait shown?',
    '',
  ].join('\n')

  const { intent } = parseIntent(md)

  assert.deepEqual(
    [intent?.status, intent?.network, intent?.snapshot, intent?.settings],
    ['draft', 'scenarios/reg.json', 'logged-out', { animations: 'off' }],
  )
  assert.deepEqual(intent?.openQuestions, [
    { text: '一分钟从哪一次算起？', line: 13 },
    { text: '等待时能不能换号码', line: 14 },
    { text: 'Is the wait shown?', line: 17 },
  ])
  assert.equal(intent?.lines.settings, 6)
})
