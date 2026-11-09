// The transcript: a JSON line a call in .turtle/sessions/<id>/transcript.jsonl, and what session
// report makes of the lines.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { appendLine, type Line, readTranscript, summarize } from '../../src/session/transcript.ts'

/** A project directory with a session `s1` in it */
function sessionIn(): string {
  const cwd = mkdtempSync(join(tmpdir(), 'turtle-transcript-'))
  mkdirSync(join(cwd, '.turtle', 'sessions', 's1'), { recursive: true })
  return cwd
}

/** A line of the session s1: an observe that held, at 06:00 and 50 ms long, save what is given */
function line(fields: Partial<Line>): Line {
  return {
    ts: '2026-11-09T06:00:00.000Z',
    session: 's1',
    op: 'observe',
    args: {},
    ok: true,
    code: null,
    ms: 50,
    treeHash: '9f3a12bc4d5e',
    interrupts: [],
    ...fields,
  }
}

test('each call appends one JSON line, its fields in the order the spec lists them', () => {
  const cwd = sessionIn()
  const observe = line({ interrupts: ['braze-iam'] })
  const act = line({
    ts: '2026-11-09T06:00:05.000Z',
    op: 'act',
    args: { action: 'tap', ref: 'e3' },
    ok: false,
    code: 'STALE_REF',
    treeHash: null,
  })

  appendLine(cwd, observe)
  appendLine(cwd, act)

  const text = readFileSync(join(cwd, '.turtle', 'sessions', 's1', 'transcript.jsonl'), 'utf8')
  const lines = text.split('\n')
  assert.equal(lines.length, 3)
  assert.equal(lines[2], '')
  assert.deepEqual(Object.keys(JSON.parse(lines[0]!)), [
    'ts',
    'session',
    'op',
    'args',
    'ok',
    'code',
    'ms',
    'treeHash',
    'interrupts',
  ])
  assert.deepEqual(readTranscript(cwd, 's1'), [observe, act])
})

test("a run's line has its run directory too", () => {
  const cwd = sessionIn()
  const run = line({
    op: 'run',
    args: { case: 'APP-NAV-001' },
    treeHash: null,
    interrupts: null,
    runDir: '/p/runs/2026-11-09T06-00-00',
    started: true,
  })

  appendLine(cwd, run)

  assert.deepEqual(readTranscript(cwd, 's1'), [run])
})

test('no call yet is no line', () => {
  assert.deepEqual(readTranscript(sessionIn(), 's1'), [])
})

test('the report: from the start of the first call to the end of the last, the calls by command, and whether the first run passed', () => {
  const lines = [
    line({ op: 'open', ms: 4000 }),
    line({ ts: '2026-11-09T06:00:10.000Z' }),
    line({ ts: '2026-11-09T06:00:20.000Z', op: 'act', ok: false, code: 'STALE_REF' }),
    line({ ts: '2026-11-09T06:00:30.000Z' }),
    line({ ts: '2026-11-09T06:00:40.000Z', op: 'act' }),
    line({
      ts: '2026-11-09T06:01:00.000Z',
      op: 'run',
      ok: false,
      code: 'ASSERTION_FAILED',
      started: true,
    }),
    line({ ts: '2026-11-09T06:02:00.000Z', op: 'run', ms: 25_000, started: true }),
  ]

  assert.deepEqual(summarize(lines), {
    durationMs: 145_000,
    calls: { open: 1, observe: 2, act: 2, run: 2 },
    firstRunPassed: false,
  })
  assert.equal(
    summarize(lines.filter(({ code }) => code !== 'ASSERTION_FAILED')).firstRunPassed,
    true,
  )
})

test('the first run that counts is the first of the whole case: one with --to-step is not', () => {
  const lines = [
    line({ op: 'open' }),
    line({
      ts: '2026-11-09T06:01:00.000Z',
      op: 'run',
      args: { case: 'X', 'to-step': '3' },
      started: true,
    }),
    line({
      ts: '2026-11-09T06:02:00.000Z',
      op: 'run',
      args: { case: 'X', 'stop-at-failure': true },
      ok: false,
      code: 'ASSERTION_FAILED',
      started: true,
    }),
    line({ ts: '2026-11-09T06:03:00.000Z', op: 'run', args: { case: 'X' }, started: true }),
  ]

  assert.equal(summarize(lines).firstRunPassed, false)
  assert.equal(summarize(lines.slice(0, 2)).firstRunPassed, null)
})

test('nor is a run refused before it started Playwright, as a USAGE refuses one: it tried nothing of the case', () => {
  const lines = [
    line({ op: 'open' }),
    line({
      ts: '2026-11-09T06:01:00.000Z',
      op: 'run',
      args: { case: 'X', tags: 'p0' },
      ok: false,
      code: 'USAGE',
      started: false,
    }),
    line({ ts: '2026-11-09T06:02:00.000Z', op: 'run', args: { case: 'X' }, started: true }),
  ]

  assert.equal(summarize(lines).firstRunPassed, true)
  assert.equal(summarize(lines.slice(0, 2)).firstRunPassed, null)
})

test('a run line from before turtle wrote started counts as it did then: a whole run is the first run', () => {
  const lines = [
    line({ op: 'open' }),
    line({
      ts: '2026-11-09T06:01:00.000Z',
      op: 'run',
      args: { case: 'X' },
      ok: false,
      code: 'ASSERTION_FAILED',
      treeHash: null,
      interrupts: null,
    }),
  ]

  assert.equal(summarize(lines).firstRunPassed, false)
})

test('a session with no run has no first run, and one with no call no duration', () => {
  assert.deepEqual(summarize([line({ op: 'open' })]), {
    durationMs: 50,
    calls: { open: 1 },
    firstRunPassed: null,
  })
  assert.deepEqual(summarize([]), { durationMs: 0, calls: {}, firstRunPassed: null })
})
