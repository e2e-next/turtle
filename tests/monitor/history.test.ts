// The runs of a directory taken together: which batch a run is of, the runs of a batch by their
// numbers, a batch's table of cases and runs, and every case with its last result. The runs are
// synthetic, as the monitor's index has them.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  batch,
  batches,
  batchOf,
  type Indexed,
  later,
  numbered,
  overview,
  type Ran,
  SHOWN,
} from '../../src/monitor/history.ts'

/** A case in a run: on android-emu, passed unless said otherwise */
const ran = (id: string, result: Ran['result'] = 'passed', more: Partial<Ran> = {}): Ran => ({
  id,
  project: 'android-emu',
  title: `Title of ${id}`,
  result,
  step: result === 'failed' ? 2 : null,
  ...more,
})

/** A run that started at the hour and minute given, on 2026-11-10: over, and of the batch its
 *  cases make, unless said otherwise */
function run(time: string, cases: Ran[], more: Partial<Indexed> = {}): Indexed {
  return {
    id: `2026-11-10T${time}-00`,
    state: 'ended',
    startedAt: `2026-11-10T${time.replace('-', ':')}:00Z`,
    durationMs: 60_000,
    totals: null,
    exitCode: 0,
    ...batchOf(null, cases),
    partial: false,
    n: null,
    cases,
    ...more,
  }
}

/** Runs as the index has them: numbered, the newest first */
const indexed = (...runs: Indexed[]): Indexed[] =>
  numbered(runs.toSorted((a, b) => b.id.localeCompare(a.id)))

const QA = batchOf({ tags: 'qa' }, [])

test('a run is of the batch turtle run was given: its tags in one order, with the project it named; --all; --affected; and a case by its id, whatever the project', () => {
  assert.deepEqual(batchOf({ tags: 'qa, p0' }, []), {
    batch: 'tags:p0,qa@',
    label: '--tags p0,qa',
    single: false,
  })
  assert.deepEqual(batchOf({ tags: 'p0,qa', project: 'android-emu' }, []), {
    batch: 'tags:p0,qa@android-emu',
    label: '--tags p0,qa (android-emu)',
    single: false,
  })
  assert.deepEqual(batchOf({ all: true, workers: '2' }, []), {
    batch: 'all@',
    label: '--all',
    single: false,
  })
  assert.deepEqual(batchOf({ affected: '-', project: 'android-emu' }, []), {
    batch: 'affected@android-emu',
    label: '--affected (android-emu)',
    single: false,
  })
  assert.deepEqual(batchOf({ case: 'DEMO-001', project: 'android-emu', 'to-step': '2' }, []), {
    batch: 'case:DEMO-001',
    label: 'DEMO-001',
    single: true,
  })
})

test("a batch's label is English in every form, with and without a project: the project in plain parentheses, and no Chinese mark, which the page in Chinese puts back", () => {
  const given = [{ case: 'DEMO-001' }, { tags: 'qa, p0' }, { all: true }, { affected: '-' }]
  const labels = [
    ...given.map((options) => batchOf(options, []).label),
    ...given.map((options) => batchOf({ ...options, project: 'android-emu' }, []).label),
    batchOf(null, [ran('DEMO-001')]).label,
    batchOf(null, [ran('DEMO-001'), ran('DEMO-002')]).label,
  ]
  assert.deepEqual(labels, [
    'DEMO-001',
    '--tags p0,qa',
    '--all',
    '--affected',
    'DEMO-001',
    '--tags p0,qa (android-emu)',
    '--all (android-emu)',
    '--affected (android-emu)',
    'DEMO-001',
    '2 cases (selection not recorded)',
  ])
  for (const label of labels) {
    assert.doesNotMatch(label, /[\p{Script=Han}\u3000-\u303f\uff00-\uffef]/u, label)
  }
})

test('a run from before turtle kept what it was given is of the batch its cases make: one case alone is that case’s batch, as --case is; the same cases are one batch, in whatever order; and a run with no case is of none', () => {
  const two = [ran('DEMO-001'), ran('DEMO-002')]

  assert.deepEqual(batchOf(null, [ran('DEMO-001')]), batchOf({ case: 'DEMO-001' }, []))
  const { batch: key, label, single } = batchOf(null, two)
  assert.match(key, /^set:[0-9a-f]{12}$/)
  assert.deepEqual([label, single], ['2 cases (selection not recorded)', false])
  assert.equal(batchOf(null, two.toReversed()).batch, key)
  assert.notEqual(batchOf(null, [...two, ran('DEMO-003')]).batch, key)
  assert.notEqual(
    batchOf(null, [ran('DEMO-001'), ran('DEMO-002', 'passed', { project: 'p' })]).batch,
    key,
  )
  assert.deepEqual(batchOf(null, []), { batch: '', label: '', single: false })
  // What it was given says nothing turtle run takes: its cases say
  assert.equal(batchOf({ project: 'android-emu' }, two).batch, key)
})

test('the runs of a batch are numbered as they started, each batch from 1: a trial and a run that did not end have no number, and the one under way has the next', () => {
  const runs = indexed(
    run('08-00', [], QA),
    run('08-10', [ran('DEMO-001')]),
    run('08-20', [], { ...QA, partial: true }),
    run('08-30', [], { ...QA, state: 'aborted' }),
    run('08-40', [], QA),
    run('08-50', [ran('DEMO-001')]),
    run('09-00', [], { ...QA, state: 'running' }),
    run('09-10', []),
  )

  assert.deepEqual(
    runs.map(({ id, n }) => [id.slice(11, 16), n]),
    [
      ['09-10', null],
      ['09-00', 3],
      ['08-50', 2],
      ['08-40', 2],
      ['08-30', null],
      ['08-20', null],
      ['08-10', 1],
      ['08-00', 1],
    ],
  )
})

test('the batches, the one that ran last first: each with how many of its runs count, the cases they ran, and its newest run; a run of no batch is in none', () => {
  const index = indexed(
    run('08-00', [ran('DEMO-001'), ran('DEMO-002')], QA),
    run('08-10', [ran('DEMO-001'), ran('DEMO-003')], QA),
    run('08-20', [ran('DEMO-009')], { ...QA, partial: true }),
    run('08-30', [ran('DEMO-001')]),
    run('08-40', [], { ...QA, state: 'running' }),
    run('08-50', []),
  )

  const [qa, one, ...rest] = batches(index)

  assert.deepEqual(rest, [])
  assert.deepEqual(
    [qa?.key, qa?.label, qa?.single, qa?.runs, qa?.cases, qa?.last.id, qa?.last.state, qa?.last.n],
    ['tags:qa@', '--tags qa', false, 2, 3, '2026-11-10T08-40-00', 'running', 3],
  )
  assert.ok(!('cases' in qa!.last))
  assert.deepEqual(
    [one?.key, one?.label, one?.single, one?.runs, one?.cases, one?.last.n],
    ['case:DEMO-001', 'DEMO-001', true, 1, 1, 1],
  )
})

test('a batch has its runs, the newest first, trials and all; and a table of its cases by its runs that count, the oldest first: a cell for each result, none where the run did not run the case, or did not get to it; a case’s last result is its last, in the table or before it', () => {
  const index = indexed(
    run('08-00', [ran('DEMO-001', 'failed'), ran('DEMO-002')], QA),
    run(
      '08-10',
      [ran('DEMO-001'), ran('DEMO-002', 'skipped'), ran('DEMO-003', 'passed-by-ai')],
      QA,
    ),
    run('08-20', [ran('DEMO-001', 'failed')], { ...QA, partial: true }),
    run('08-30', [], { ...QA, state: 'aborted' }),
    run('08-40', [ran('DEMO-003', 'failed', { title: 'A new title' })], QA),
    run('08-50', [ran('DEMO-001')]),
  )

  const found = batch(index, 'tags:qa@')!

  assert.deepEqual([found.key, found.label, found.single], ['tags:qa@', '--tags qa', false])
  assert.deepEqual(
    found.runs.map(({ id, state, partial, n }) => [id.slice(11, 16), state, partial, n]),
    [
      ['08-40', 'ended', false, 3],
      ['08-30', 'aborted', false, null],
      ['08-20', 'ended', true, null],
      ['08-10', 'ended', false, 2],
      ['08-00', 'ended', false, 1],
    ],
  )
  assert.deepEqual(
    found.columns.map(({ n }) => n),
    [1, 2, 3],
  )
  const cell = (past: { n: number | null; result: string; step: number | null } | null) =>
    past && `${past.n} ${past.result}${past.step === null ? '' : ` at ${past.step}`}`
  assert.deepEqual(
    found.cases.map(({ id, title, cells, last }) => [id, title, cells.map(cell), cell(last)]),
    [
      ['DEMO-001', 'Title of DEMO-001', ['1 failed at 2', '2 passed', null], '2 passed'],
      ['DEMO-002', 'Title of DEMO-002', ['1 passed', null, null], '1 passed'],
      ['DEMO-003', 'A new title', [null, '2 passed-by-ai', '3 failed at 2'], '3 failed at 2'],
    ],
  )
  assert.deepEqual(found.cases[0]!.cells[0], {
    run: '2026-11-10T08-00-00',
    at: '2026-11-10T08:00:00Z',
    n: 1,
    result: 'failed',
    step: 2,
  })
  assert.equal(batch(index, 'tags:other@'), undefined)
  assert.equal(batch(index, ''), undefined)
})

test('a batch’s table has its last runs: a case whose last result is in a run before them keeps it', () => {
  const minutes = Array.from({ length: SHOWN + 2 }, (_, i) => String(10 + i))
  const index = indexed(
    ...minutes.map((minute, i) =>
      run(
        `08-${minute}`,
        i === 0 ? [ran('DEMO-001'), ran('DEMO-002', 'failed')] : [ran('DEMO-001')],
        QA,
      ),
    ),
  )

  const found = batch(index, 'tags:qa@')!

  assert.equal(found.runs.length, SHOWN + 2)
  assert.deepEqual(
    found.columns.map(({ n }) => n),
    Array.from({ length: SHOWN }, (_, i) => i + 3),
  )
  const [one, two] = found.cases
  assert.ok(one!.cells.every((past) => past?.result === 'passed'))
  assert.ok(two!.cells.every((past) => past === null))
  assert.deepEqual([two!.last?.n, two!.last?.result], [1, 'failed'])
})

test('every case of the directory with its last result, in whatever batch it ran: its history the last results, the oldest first, which a trial, a run that did not end and a case a run did not get to are no part of; a case no run has a result of never ran; and a case whose md is gone is no case of the directory', () => {
  const index = indexed(
    run('08-00', [ran('DEMO-001', 'failed'), ran('DEMO-002'), ran('GONE-001')], QA),
    run('08-10', [ran('DEMO-001')]),
    run('08-20', [ran('DEMO-001', 'failed')], {
      ...batchOf(null, [ran('DEMO-001')]),
      partial: true,
    }),
    run(
      '08-30',
      [ran('DEMO-001', 'passed', { project: 'android-phone' }), ran('DEMO-002', 'skipped')],
      QA,
    ),
    run('08-40', [ran('DEMO-003', 'failed')], { ...QA, state: 'aborted' }),
  )
  const catalog = [
    { id: 'DEMO-001', title: 'One, as its md has it' },
    { id: 'DEMO-002', title: null },
    { id: 'DEMO-003', title: 'Three' },
  ]

  const cases = overview(index, catalog)

  const said = (past: { n: number | null; result: string } | null) =>
    past && `${past.n} ${past.result}`
  assert.deepEqual(
    cases.map(({ id, project, title, last, history, runs }) => [
      id,
      project,
      title,
      said(last),
      history.map(said),
      runs,
    ]),
    [
      ['DEMO-001', 'android-emu', 'One, as its md has it', '1 passed', ['1 failed', '1 passed'], 2],
      ['DEMO-001', 'android-phone', 'One, as its md has it', '2 passed', ['2 passed'], 1],
      ['DEMO-002', 'android-emu', 'Title of DEMO-002', '1 passed', ['1 passed'], 1],
      ['DEMO-003', null, 'Three', null, [], 0],
    ],
  )
  assert.equal(cases[0]!.last?.run, '2026-11-10T08-10-00')

  // With no cases directory to go by, the cases are the ones the runs have
  assert.deepEqual(
    overview(index, []).map(({ id, project }) => `${id} ${project}`),
    [
      'DEMO-001 android-emu',
      'DEMO-001 android-phone',
      'DEMO-002 android-emu',
      'GONE-001 android-emu',
    ],
  )
})

test('a case’s history is its last results, and how many runs it has a result in says the rest', () => {
  const minutes = Array.from({ length: SHOWN + 3 }, (_, i) => String(10 + i))
  const index = indexed(
    ...minutes.map((minute, i) =>
      run(`08-${minute}`, [ran('DEMO-001', i === 0 ? 'failed' : 'passed')]),
    ),
  )

  const [one] = overview(index, [])

  assert.equal(one!.runs, SHOWN + 3)
  assert.equal(one!.history.length, SHOWN)
  assert.deepEqual(
    one!.history.map(({ n }) => n),
    Array.from({ length: SHOWN }, (_, i) => i + 4),
  )
  assert.deepEqual([one!.last?.n, one!.last?.result], [SHOWN + 3, 'passed'])
})

test('what became of each case of a run after it: the newest later run with a result of it, in the same project, whatever its batch, or a run of it alone under way; a trial, a run that did not end and a case skipped are none', () => {
  const index = indexed(
    run(
      '08-00',
      [
        ran('DEMO-001', 'failed'),
        ran('DEMO-002', 'failed'),
        ran('DEMO-003', 'failed'),
        ran('DEMO-004', 'failed'),
      ],
      QA,
    ),
    run('08-10', [ran('DEMO-001', 'failed')]),
    run('08-20', [ran('DEMO-001')]),
    run('08-30', [ran('DEMO-002', 'passed', { project: 'android-phone' })]),
    run('08-40', [ran('DEMO-002')], { ...batchOf(null, [ran('DEMO-002')]), partial: true }),
    run('08-50', [ran('DEMO-003', 'skipped'), ran('DEMO-004', 'failed')], QA),
    run('09-00', [], { ...batchOf({ case: 'DEMO-004' }, []), state: 'running' }),
    run('09-10', [], { ...batchOf({ case: 'DEMO-003' }, []), state: 'aborted' }),
  )

  assert.deepEqual(later(index, '2026-11-10T08-00-00'), {
    'DEMO-001/android-emu': { run: '2026-11-10T08-20-00', result: 'passed' },
    'DEMO-004/android-emu': { run: '2026-11-10T09-00-00', result: 'running' },
  })
  assert.deepEqual(later(index, '2026-11-10T08-10-00'), {
    'DEMO-001/android-emu': { run: '2026-11-10T08-20-00', result: 'passed' },
  })
  // The newest has none after it, and a run there is not has none at all
  assert.deepEqual(later(index, '2026-11-10T08-20-00'), {})
  assert.deepEqual(later(index, '2026-11-10T07-00-00'), {})
})
