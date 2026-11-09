// A session's files, in a temporary project directory: session.json and refs.json under
// .turtle/sessions/<id>/, and which session a call without -s means.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Suggestion } from '../../src/engine/tree.ts'
import { TurtleError } from '../../src/errors.ts'
import {
  createSession,
  findSession,
  listSessions,
  readRef,
  saveSession,
  sessionDir,
  writeRefs,
} from '../../src/session/state.ts'

const OPENED = {
  project: 'android-emu',
  device: {
    id: 'Pixel_8_API_35',
    platform: 'android',
    type: 'emulator',
    serial: 'emulator-5554',
  },
  app: { bundleId: 'com.example.app', launchActivity: '.Login', snapshots: '/p/.turtle/snapshots' },
  interrupts: '/p/interrupts.ts',
  network: null,
  startedAt: '2026-11-09T06:00:00.000Z',
} as const

const project = () => mkdtempSync(join(tmpdir(), 'turtle-session-'))

/** A failure with this code, for assert.throws */
function failsWith(code: string) {
  return (error: unknown) => {
    assert.ok(error instanceof TurtleError)
    assert.equal(error.code, code)
    return true
  }
}

test('a session is .turtle/sessions/<id>/session.json: the project, the device, the App, when it started', () => {
  const cwd = project()

  const session = createSession(cwd, OPENED)

  assert.match(session.id, /^[0-9a-f]{6}$/)
  assert.equal(sessionDir(cwd, session.id), join(cwd, '.turtle', 'sessions', session.id))
  const file = join(cwd, '.turtle', 'sessions', session.id, 'session.json')
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), {
    id: session.id,
    ...OPENED,
    hash: null,
    closedAt: null,
  })
  assert.deepEqual(findSession(cwd, session.id), session)
})

test('saveSession() keeps what changed, and listSessions() has every session, closed ones too, oldest first', () => {
  const cwd = project()
  const later = createSession(cwd, { ...OPENED, startedAt: '2026-11-09T07:00:00.000Z' })
  const first = createSession(cwd, OPENED)

  saveSession(cwd, { ...first, hash: '9f3a12bc4d5e', closedAt: '2026-11-09T06:30:00.000Z' })

  assert.deepEqual(
    listSessions(cwd).map(({ id, hash }) => [id, hash]),
    [
      [first.id, '9f3a12bc4d5e'],
      [later.id, null],
    ],
  )
  assert.deepEqual(listSessions(project()), [])
})

test("listSessions() passes over what is no session: a file, as Finder's .DS_Store, and a directory with no session.json yet", () => {
  const cwd = project()
  const session = createSession(cwd, OPENED)
  writeFileSync(join(cwd, '.turtle', 'sessions', '.DS_Store'), 'Bud1')
  mkdirSync(join(cwd, '.turtle', 'sessions', 'b0b0b0'))

  assert.deepEqual(
    listSessions(cwd).map(({ id }) => id),
    [session.id],
  )
  assert.equal(findSession(cwd, undefined).id, session.id)
})

test('without -s, a call is on the one open session; with none open or more than one, it is SESSION_NOT_FOUND', () => {
  const cwd = project()
  assert.throws(() => findSession(cwd, undefined), failsWith('SESSION_NOT_FOUND'))

  const one = createSession(cwd, OPENED)
  assert.equal(findSession(cwd, undefined).id, one.id)

  const two = createSession(cwd, OPENED)
  assert.throws(
    () => findSession(cwd, undefined),
    (error) => {
      assert.ok(error instanceof TurtleError)
      assert.equal(error.code, 'SESSION_NOT_FOUND')
      assert.match(error.message, /-s/)
      assert.deepEqual(error.data, { open: [one.id, two.id].sort() })
      return true
    },
  )

  // A closed session is not open
  saveSession(cwd, { ...two, closedAt: '2026-11-09T06:30:00.000Z' })
  assert.equal(findSession(cwd, undefined).id, one.id)
})

test('-s names a session: one that is not there is SESSION_NOT_FOUND, and so is a closed one, unless closed ones do', () => {
  const cwd = project()
  const session = createSession(cwd, OPENED)
  saveSession(cwd, { ...session, closedAt: '2026-11-09T06:30:00.000Z' })

  assert.throws(() => findSession(cwd, 'abcdef'), failsWith('SESSION_NOT_FOUND'))
  assert.throws(() => findSession(cwd, session.id), failsWith('SESSION_NOT_FOUND'))
  assert.equal(findSession(cwd, session.id, { closed: true }).id, session.id)
  // Without -s and none open, a closed one counts only where closed ones do: the one closed last
  assert.throws(() => findSession(cwd, undefined), failsWith('SESSION_NOT_FOUND'))
  const later = createSession(cwd, { ...OPENED, startedAt: '2026-11-09T05:00:00.000Z' })
  saveSession(cwd, { ...later, closedAt: '2026-11-09T06:40:00.000Z' })
  assert.equal(findSession(cwd, undefined, { closed: true }).id, later.id)
})

test("refs.json is the last observe's refs: a ref not in it is STALE_REF, whose hint is to observe again", () => {
  const cwd = project()
  const { id } = createSession(cwd, OPENED)
  const suggestion: Suggestion = {
    locator: [{ testId: 'tab_three' }],
    code: "getByTestId('tab_three')",
  }

  // Before any observe, there is no ref at all
  assert.throws(() => readRef(cwd, id, 'e1'), failsWith('STALE_REF'))

  writeRefs(cwd, id, { e1: suggestion })

  assert.ok(existsSync(join(sessionDir(cwd, id), 'refs.json')))
  assert.deepEqual(readRef(cwd, id, 'e1'), suggestion)
  assert.throws(
    () => readRef(cwd, id, 'e2'),
    (error) => {
      assert.ok(error instanceof TurtleError)
      assert.equal(error.code, 'STALE_REF')
      assert.match(error.hint ?? '', /observe/)
      assert.deepEqual(error.data, { ref: 'e2' })
      return true
    },
  )
})
