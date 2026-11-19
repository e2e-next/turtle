// pr-comment.md and junit.xml of a synthetic run.json: a case that passed, one that failed in a
// step, one that failed outside its steps, and one that did not run (stage 2).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { junitXml, prComment } from '../../src/report/outputs.ts'
import type { CaseEntry, RunRecord } from '../../src/report/reporter.ts'

const passed = (id: string, title: string | null): CaseEntry => ({
  id,
  title,
  project: 'android-emu',
  device: 'Pixel_8_API_35',
  file: `tests/${id}.test.ts`,
  result: 'passed',
  status: 'passed',
  durationMs: 23_810,
  steps: [],
  interrupts: 0,
  sync: 'synced',
  tsBehindMd: false,
  retries: 0,
  quarantined: null,
  failure: null,
  dir: `${id}/android-emu`,
})

const failed = (
  id: string,
  title: string,
  step: number | null,
  more: Partial<NonNullable<CaseEntry['failure']>> = {},
): CaseEntry => ({
  ...passed(id, title),
  result: 'failed',
  status: 'failed',
  durationMs: 18_300,
  failure: {
    step,
    code: 'ASSERTION_FAILED',
    message: 'got "Beta" after 5000 ms',
    action: step === null ? null : '点 "Alpha" 这一行',
    expect: step === null ? null : '详情页标题是 "Alpha"',
    triage: { category: 'undecided', reason: '…', patch: null },
    ...more,
  },
})

function record(cases: CaseEntry[]): RunRecord {
  const totals = { cases: cases.length, passed: 0, 'passed-by-ai': 0, failed: 0, skipped: 0 }
  for (const { result } of cases) totals[result] += 1
  return {
    startedAt: '2026-11-10T08:00:00.000Z',
    durationMs: 84_210,
    runDir: '/project/runs/2026-11-10T08-00-00',
    config: { projects: ['android-emu'], workers: 1, timeouts: { case: 300_000 }, gate: 'strict' },
    devices: {},
    turtle: null,
    apps: {},
    selection: null,
    tunnel: null,
    cases,
    totals,
    errors: [],
    exitCode: 1,
    ai: { calls: [], verdicts: 0, act: { live: 0, hit: 0, stale: 0 }, ms: 0 },
  }
}

const FOUR = record([
  passed('DEMO-001', '合成用例一'),
  failed('DEMO-002', '合成用例二', 2),
  failed('DEMO-003', '合成用例三', null, { code: null, message: 'the registry did not load' }),
  { ...passed('DEMO-004', '合成用例四'), result: 'skipped', status: 'skipped', durationMs: 0 },
])

test('pr-comment.md: a row a case, the failed ones with the step they stopped in, its md sentence and a link to their section of trace.md, and the totals last', () => {
  assert.equal(
    prComment(FOUR),
    [
      '| 用例 | 标题 | 结果 | 失败在 | 详情 |',
      '| --- | --- | --- | --- | --- |',
      '| DEMO-001 | 合成用例一 | 通过 |  |  |',
      '| DEMO-002 | 合成用例二 | 失败 | 第 2 步：点 "Alpha" 这一行 | [trace.md](trace.md#demo-002-合成用例二) |',
      '| DEMO-003 | 合成用例三 | 失败 | 不在任何一步里 | [trace.md](trace.md#demo-003-合成用例三) |',
      '| DEMO-004 | 合成用例四 | 没跑 |  |  |',
      '',
      '合计：4 条用例，通过 1，失败 2，没跑 1，用时 84.2 s',
      '',
    ].join('\n'),
  )
})

test("pr-comment.md: a | in a sentence stays in its cell; a timeout says so; a case of two projects names each, and its second section's link is the one GitHub numbers", () => {
  const twice = failed('DEMO-002', '合成用例二', 2, { action: '选 "A|B" 里的 A' })
  const comment = prComment(
    record([
      { ...twice, status: 'timedOut' },
      { ...twice, project: 'android-phone' },
    ]),
  )

  assert.match(
    comment,
    /\| DEMO-002（android-emu） \| 合成用例二 \| 失败（超时） \| 第 2 步：选 "A\\\|B" 里的 A \| \[trace\.md\]\(trace\.md#demo-002-合成用例二\) \|/,
  )
  assert.match(comment, /\| DEMO-002（android-phone） .*\(trace\.md#demo-002-合成用例二-1\) \|/)
})

test('a case that ran again says so: pr-comment.md by its result, junit.xml in its system-out; one that failed still, so does it (stage 2)', () => {
  const again = { ...passed('DEMO-001', '合成用例一'), retries: 1 }
  const still = { ...failed('DEMO-002', '合成用例二', 2), retries: 2 }

  const comment = prComment(record([again, still]))
  assert.match(comment, /\| DEMO-001 \| 合成用例一 \| 通过（重试 1 次） \|/)
  assert.match(comment, /\| DEMO-002 \| 合成用例二 \| 失败（重试 2 次） \|/)

  const xml = junitXml(record([again, still]))
  assert.match(
    xml,
    /<testcase [^>]*name="DEMO-001 合成用例一"[^>]*>\n {6}<system-out>重试 1 次后通过<\/system-out>\n {4}<\/testcase>/,
  )
  assert.match(xml, /<\/failure>\n {6}<system-out>重试 2 次仍失败<\/system-out>\n {4}<\/testcase>/)
})

test('a failure in quarantine: pr-comment.md marks it; junit.xml skips it, with why and where it failed, and counts it skipped (stage 2)', () => {
  const quarantined = { reason: 'the list is redone', since: '2026-11-19' }
  const held = { ...failed('DEMO-002', '合成用例二', 2), quarantined }
  const run = record([passed('DEMO-001', '合成用例一'), held])

  assert.match(prComment(run), /\| DEMO-002 \| 合成用例二 \| 失败（隔离中） \| 第 2 步：/)
  const xml = junitXml(run)
  assert.match(xml, /<testsuites name="turtle run" tests="2" failures="0" skipped="1" /)
  assert.match(
    xml,
    /<skipped message="隔离中（2026-11-19 起）：the list is redone；第 2 步：点 &#34;Alpha&#34; 这一行：ASSERTION_FAILED: got &#34;Beta&#34; after 5000 ms"\/>/,
  )
  assert.doesNotMatch(xml, /<failure /)
})

test('a run.json from before stage 2, whose entries have no retries and no quarantined, is written as it was: no mark of either (review M1)', () => {
  const {
    retries: _retries,
    quarantined: _quarantined,
    ...old
  } = failed('DEMO-002', '合成用例二', 2)
  const run = record([old as CaseEntry])

  assert.doesNotMatch(prComment(run), /重试|隔离|undefined/)
  assert.doesNotMatch(junitXml(run), /重试|隔离|undefined|system-out/)
})

test('junit.xml: a testsuite a project, a testcase a case; a failure is its step in the md sentence, what the md expects, and the error; a case that did not run is skipped', () => {
  assert.equal(
    junitXml(FOUR),
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<testsuites name="turtle run" tests="4" failures="2" skipped="1" time="84.210">',
      '  <testsuite name="android-emu" tests="4" failures="2" skipped="1" time="60.410">',
      '    <testcase classname="android-emu" name="DEMO-001 合成用例一" file="tests/DEMO-001.test.ts" time="23.810"/>',
      '    <testcase classname="android-emu" name="DEMO-002 合成用例二" file="tests/DEMO-002.test.ts" time="18.300">',
      '      <failure message="第 2 步：点 &#34;Alpha&#34; 这一行：ASSERTION_FAILED: got &#34;Beta&#34; after 5000 ms" type="ASSERTION_FAILED">第 2 步：点 &#34;Alpha&#34; 这一行',
      'md 期望：详情页标题是 &#34;Alpha&#34;',
      'ASSERTION_FAILED: got &#34;Beta&#34; after 5000 ms</failure>',
      '    </testcase>',
      '    <testcase classname="android-emu" name="DEMO-003 合成用例三" file="tests/DEMO-003.test.ts" time="18.300">',
      '      <failure message="不在任何一步里：the registry did not load" type="failure">不在任何一步里',
      'the registry did not load</failure>',
      '    </testcase>',
      '    <testcase classname="android-emu" name="DEMO-004 合成用例四" file="tests/DEMO-004.test.ts" time="0.000">',
      '      <skipped/>',
      '    </testcase>',
      '  </testsuite>',
      '</testsuites>',
      '',
    ].join('\n'),
  )
})

test('junit.xml escapes what XML would read otherwise: &, <, >, quotes; a control character it has no place for is written as \\u, as JSON writes it; a line break in an attribute is kept as one; Chinese is as it is', () => {
  const nasty = failed('DEMO-002', 'A & <B> "C" \'D\'', 2, {
    action: '输入 <a href="x">&amp;</a>',
    message: 'got "\u001b[31mred\u001b[0m"\nsecond line\u0000 \ud800',
  })

  const out = junitXml(record([nasty]))

  assert.match(out, /name="DEMO-002 A &#38; &#60;B&#62; &#34;C&#34; &#39;D&#39;"/)
  assert.match(out, /第 2 步：输入 &#60;a href=&#34;x&#34;&#62;&#38;amp;&#60;\/a&#62;/)
  assert.match(
    out,
    /got &#34;\\u001b\[31mred\\u001b\[0m&#34;\nsecond line\\u0000 \\ud800<\/failure>/,
  )
  // The message attribute has the first line of the error alone
  assert.match(out, /message="[^"]*got &#34;\\u001b\[31mred\\u001b\[0m&#34;" type=/)
  assert.doesNotMatch(out, /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/)

  const broken = failed('DEMO-002', '合成用例二', 2, { action: '第一行\n第二行' })
  assert.match(junitXml(record([broken])), /message="第 2 步：第一行&#10;第二行：/)
})
