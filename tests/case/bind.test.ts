// bind: what turtle sync reads of a ts, without running it: the test.case it declares, the step
// calls and whether each calls expect itself, the awaits outside every step, the net keys it names,
// and the lock on its first line. Synthetic sources, written the way a translated case is.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bind } from '../../src/case/bind.ts'

/** The 1-based line of the first line of `source` that holds `text` */
function lineOf(source: string, text: string): number {
  const index = source.split('\n').findIndex((line) => line.includes(text))
  assert.ok(index >= 0, `not in the source: ${text}`)
  return index + 1
}

/** A case body: test.case('DEMO-001') around `body` */
const declare = (body: string, params = '{ app, screen, step, net, interrupts }') =>
  [
    "import { expect, test } from 'turtle-use'",
    '',
    `test.case('DEMO-001', async (${params}) => {`,
    body,
    '})',
    '',
  ].join('\n')

const TWO_STEPS = declare(
  [
    '  await step(1, async () => {',
    '    await app.launch()',
    "    await expect(screen.getByText('Home')).toBeVisible()",
    '  })',
    '  await step(2, async () => {',
    "    await screen.getByText('Alpha').tap()",
    '  })',
  ].join('\n'),
)

test('test.case with its id and line, and each step call with its number, its line and whether it calls expect', () => {
  assert.deepEqual(bind(TWO_STEPS), {
    lock: null,
    error: null,
    cases: [
      {
        id: 'DEMO-001',
        line: 3,
        steps: [
          { n: 1, line: 4, expects: true },
          { n: 2, line: 8, expects: false },
        ],
        outside: [],
        keys: [],
      },
    ],
  })
})

test('the lock is the first line, with the id and each hash by its name', () => {
  const lock = '// turtle-lock: DEMO-001 ctx=3fa9c1 s1=8b21e0 s2=c4e912'

  assert.deepEqual(bind(`${lock}\n${TWO_STEPS}`).lock, {
    id: 'DEMO-001',
    hashes: { ctx: '3fa9c1', s1: '8b21e0', s2: 'c4e912' },
  })
  // Anywhere else it is a comment like any other
  assert.equal(bind(TWO_STEPS.replace('\n\n', `\n${lock}\n`)).lock, null)
})

test('expect, expect.soft and expect.ai count anywhere in the step, inline functions and loops included', () => {
  for (const call of [
    "await expect(screen.getByText('Home')).toBeVisible()",
    "await expect.soft(screen.getByText('Home')).toBeVisible()",
    "await expect.ai(screen, 'the home page')",
    "for (const name of ['Home']) await expect(screen.getByText(name)).toBeVisible()",
    "await Promise.all(['Home'].map((name) => expect(screen.getByText(name)).toBeVisible()))",
  ]) {
    const source = declare(`  await step(1, async () => {\n    ${call}\n  })`)
    const ai = call.includes('expect.ai') && { aiOnly: true }

    assert.deepEqual(bind(source).cases[0]?.steps, [{ n: 1, line: 4, expects: true, ...ai }], call)
  }
})

test('a step whose only assertion is expect.ai says so; an agent.act that no tier 0 expect follows in its step says where it is', () => {
  const source = declare(
    [
      '  await step(1, async () => {',
      "    await expect.ai('the photo shows a dog')",
      '  })',
      '  await step(2, async () => {',
      "    await expect(screen.getByText('Home')).toBeVisible()",
      "    await expect.ai('the photo shows a dog')",
      "    await agent.act('turn the switch off')",
      '  })',
      '  await step(3, async () => {',
      "    await agent.act('turn the switch off')",
      "    await expect(net.request('PATCH:/settings')).toHaveStatus(200)",
      '  })',
      '  await step(4, async () => {',
      "    await agent!.act('turn the switch off')",
      "    await expect.ai('the switch is off')",
      '  })',
    ].join('\n'),
    '{ screen, step, net, agent }',
  )
  const [call] = bind(source).cases
  assert.deepEqual(call!.steps, [
    { n: 1, line: 4, expects: true, aiOnly: true },
    {
      n: 2,
      line: 7,
      expects: true,
      unchecked: [lineOf(source, "agent.act('turn the switch off')")],
    },
    { n: 3, line: 12, expects: true },
    {
      n: 4,
      line: 16,
      expects: true,
      aiOnly: true,
      unchecked: [lineOf(source, "agent!.act('turn the switch off')")],
    },
  ])
})

test("an expect in a helper the step calls is not the step's own, nor is a method named expect", () => {
  const helper = [
    'const sees = (screen, text) => expect(screen.getByText(text)).toBeVisible()',
    '',
  ].join('\n')
  for (const call of ["await sees(screen, 'Home')", "await screen.expect('Home')"]) {
    const source = helper + declare(`  await step(1, async () => {\n    ${call}\n  })`)
    const line = lineOf(source, 'await step(1')

    assert.deepEqual(bind(source).cases[0]?.steps, [{ n: 1, line, expects: false }], call)
  }
})

test('a step number that is not written as a number is null', () => {
  const source = declare(
    [
      '  for (const n of [1, 2]) {',
      '    await step(n, async () => {})',
      '  }',
      '  await step(1 + 2, async () => {})',
    ].join('\n'),
  )

  assert.deepEqual(bind(source).cases[0]?.steps, [
    { n: null, line: 5, expects: false },
    { n: null, line: 7, expects: false },
  ])
})

test("the awaits of the case's own body outside every step, and not those of a function it defines", () => {
  const source = declare(
    [
      "  interrupts.except('popup-a')",
      "  const title = screen.getByTestId('title')",
      '  const open = async () => {',
      '    await title.tap()',
      '  }',
      '  await app.launch()',
      '  await step(1, async () => {',
      '    await open()',
      "    await expect(title).toHaveText('Home')",
      '  })',
      "  await screen.pressButton('BACK')",
    ].join('\n'),
  )

  assert.deepEqual(bind(source).cases[0]?.outside, [
    lineOf(source, 'await app.launch()'),
    lineOf(source, 'pressButton'),
  ])
})

test('the net keys written as text, or as a top-level const of text, net! or net', () => {
  const source =
    ["const LIST_TWO = 'GET:api.example.test/list_two'", "let LATER = 'GET:/later'", ''].join(
      '\n',
    ) +
    declare(
      [
        "  const local = 'GET:/local'",
        '  await step(1, async () => {',
        '    await expect(net!.request(LIST_TWO)).toHaveStatus(200)',
        "    await net!.wait('POST:/pay')",
        "    await net!.fault('GET:/feed', 'status', { status: 500 })",
        "    await expect(net!.requests({ key: 'PUT:/item/*', body: { a: 1 } })).toHaveLength(1)",
        "    await expect(net.request('GET:/plain')).toHaveStatus(200)",
        // What does not read as text is left out: a local, a let, a template, a seq, no key
        '    await expect(net!.request(local)).toHaveStatus(200)',
        '    await expect(net!.request(LATER)).toHaveStatus(200)',
        '    await expect(net!.request(`GET:/template`)).toHaveStatus(200)',
        '    await expect(net!.request(3)).toHaveStatus(200)',
        '    await expect(net!.requests({ unmatched: true })).toHaveLength(0)',
        "    await other.request('GET:/not-net')",
        '  })',
      ].join('\n'),
    )

  assert.deepEqual(bind(source).cases[0]?.keys, [
    { key: 'GET:api.example.test/list_two', line: lineOf(source, 'request(LIST_TWO)') },
    { key: 'POST:/pay', line: lineOf(source, 'POST:/pay') },
    { key: 'GET:/feed', line: lineOf(source, 'GET:/feed') },
    { key: 'PUT:/item/*', line: lineOf(source, 'PUT:/item/*') },
    { key: 'GET:/plain', line: lineOf(source, 'GET:/plain') },
  ])
})

test('each test.case with a literal id is a case, and one with any other id is not', () => {
  const source = [
    "test.case('DEMO-001', async ({ step }) => {})",
    "test.case('DEMO-002', async ({ step }) => {})",
    'test.case(ID, async ({ step }) => {})',
    "test('plain', async () => {})",
  ].join('\n')

  assert.deepEqual(
    bind(source).cases.map(({ id, line }) => [id, line]),
    [
      ['DEMO-001', 1],
      ['DEMO-002', 2],
    ],
  )
})

test('a ts that does not parse has no case, and says why at its line', () => {
  const source = TWO_STEPS.replace('await app.launch()', 'await app.launch())')

  assert.deepEqual(bind(source), {
    lock: null,
    cases: [],
    error: { line: lineOf(source, 'launch())'), message: 'Missing semicolon.' },
  })
})
