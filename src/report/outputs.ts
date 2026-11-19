// What a run hands on, beside trace.md (stage 2): pr-comment.md, the body of a PR comment, a row a
// case and the step each failure stopped in, in the md's sentence, with a link to its section of
// trace.md; and junit.xml, a testcase a case, whose failure is the md's step and the error. Both
// come from run.json, which the reporter writes them with, and turtle triage again. Not
// Playwright's junit reporter: it writes the ts's tests, where these are the md's.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CaseEntry, RunRecord } from './reporter.ts'
import { cell, QUARANTINED, RESULTS, retried, seconds } from './trace.ts'

/** The results the totals name: passed and failed always, the others where there are some */
function totalsSaid({ totals }: RunRecord): string {
  const results = (['passed', 'failed', 'skipped', 'passed-by-ai'] as const).filter(
    (result) => result === 'passed' || result === 'failed' || totals[result] > 0,
  )
  return `${totals.cases} 条用例，${results.map((result) => `${RESULTS[result]} ${totals[result]}`).join('，')}`
}

/** A heading's anchor as GitHub makes it: lower case, a space a -, no punctuation */
const anchor = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-')

/** pr-comment.md: a row a case, the failed ones with their step and a link to their section of
 *  trace.md, which is beside it, and the totals last */
export function prComment(run: RunRecord): string {
  const projects = new Set(run.cases.map(({ project }) => project)).size > 1
  // trace.md has a section a failed case, in this order, whose heading GitHub numbers when it
  // has had it before
  const seen = new Map<string, number>()
  const link = ({ id, title }: CaseEntry) => {
    const slug = anchor(title === null ? id : `${id} ${title}`)
    const n = seen.get(slug) ?? 0
    seen.set(slug, n + 1)
    return `[trace.md](trace.md#${n === 0 ? slug : `${slug}-${n}`})`
  }
  const row = (entry: CaseEntry) => {
    const { id, title, project, result, status, failure } = entry
    const where =
      failure === null
        ? ''
        : failure.step === null
          ? '不在任何一步里'
          : `第 ${failure.step} 步：${failure.action ?? ''}`
    const marks = [
      status === 'timedOut' ? '超时' : '',
      entry.retries === 0 ? '' : `重试 ${entry.retries} 次`,
      entry.quarantined ? QUARANTINED : '',
    ].filter((mark) => mark !== '')
    return [
      projects ? `${id}（${project}）` : id,
      title ?? '',
      `${RESULTS[result]}${marks.length === 0 ? '' : `（${marks.join('，')}）`}`,
      where,
      failure === null ? '' : link(entry),
    ]
      .map(cell)
      .join(' | ')
  }
  return [
    '| 用例 | 标题 | 结果 | 失败在 | 详情 |',
    '| --- | --- | --- | --- | --- |',
    ...run.cases.map((entry) => `| ${row(entry)} |`),
    '',
    `合计：${totalsSaid(run)}，用时 ${seconds(run.durationMs)}`,
    '',
  ].join('\n')
}

/** Text as XML 1.0 takes it: its five characters escaped, and a control character it has no
 *  place for written as \uXXXX, as JSON would */
function xml(text: string): string {
  return text
    .replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
    .replace(
      /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
      (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
    )
}

/** An attribute: on one line as well, since XML reads a line break in one as a space */
const attribute = (text: string) =>
  xml(text).replace(/[\t\n\r]/g, (char) => `&#${char.charCodeAt(0)};`)

const xmlSeconds = (ms: number) => (ms / 1000).toFixed(3)

/** A case's testcase: what failed is its step, in the md's sentence, and the error. One that ran
 *  again says so in its system-out; a failure in quarantine is skipped, as it fails no CI, with
 *  why and where it failed (stage 2) */
function testcase(entry: CaseEntry): string {
  const { id, title, project, file, durationMs, result, failure } = entry
  const name = title === null ? id : `${id} ${title}`
  const open = `    <testcase classname="${attribute(project)}" name="${attribute(name)}" file="${attribute(file)}" time="${xmlSeconds(durationMs)}"`
  const out = retried(entry) === '' ? [] : [`      <system-out>${xml(retried(entry))}</system-out>`]
  if (result === 'skipped') return `${open}>\n      <skipped/>\n    </testcase>`
  if (failure === null) {
    return out.length === 0 ? `${open}/>` : [`${open}>`, ...out, '    </testcase>'].join('\n')
  }
  const step =
    failure.step === null ? '不在任何一步里' : `第 ${failure.step} 步：${failure.action ?? ''}`
  const error = failure.code === null ? failure.message : `${failure.code}: ${failure.message}`
  const body = [
    step,
    ...(failure.expect === null ? [] : [`md 期望：${failure.expect}`]),
    error,
  ].join('\n')
  const message = `${step}：${error.split('\n')[0]}`
  const type = failure.code ?? 'failure'
  if (entry.quarantined) {
    const why = `${QUARANTINED}（${entry.quarantined.since} 起）：${entry.quarantined.reason}`
    return [
      `${open}>`,
      `      <skipped message="${attribute(`${why}；${message}`)}"/>`,
      ...out,
      '    </testcase>',
    ].join('\n')
  }
  return [
    `${open}>`,
    `      <failure message="${attribute(message)}" type="${attribute(type)}">${xml(body)}</failure>`,
    ...out,
    '    </testcase>',
  ].join('\n')
}

/** junit.xml: a testsuite a project, a testcase a case */
export function junitXml(run: RunRecord): string {
  // A failure in quarantine is skipped, as its testcase says
  const held = ({ result, quarantined }: CaseEntry) => result === 'failed' && !!quarantined
  const count = (cases: CaseEntry[]) => ({
    tests: cases.length,
    failures: cases.filter((entry) => entry.result === 'failed' && !held(entry)).length,
    skipped: cases.filter((entry) => entry.result === 'skipped' || held(entry)).length,
  })
  const counted = ({ tests, failures, skipped }: ReturnType<typeof count>) =>
    `tests="${tests}" failures="${failures}" skipped="${skipped}"`
  const projects = [...new Set(run.cases.map(({ project }) => project))]
  const suites = projects.map((project) => {
    const cases = run.cases.filter((entry) => entry.project === project)
    const time = cases.reduce((ms, { durationMs }) => ms + durationMs, 0)
    return [
      `  <testsuite name="${attribute(project)}" ${counted(count(cases))} time="${xmlSeconds(time)}">`,
      ...cases.map(testcase),
      '  </testsuite>',
    ].join('\n')
  })
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites name="turtle run" ${counted(count(run.cases))} time="${xmlSeconds(run.durationMs)}">`,
    ...suites,
    '</testsuites>',
    '',
  ].join('\n')
}

/** Both, in the run's directory */
export function writeOutputs(run: RunRecord): void {
  writeFileSync(join(run.runDir, 'pr-comment.md'), prComment(run))
  writeFileSync(join(run.runDir, 'junit.xml'), junitXml(run))
}
