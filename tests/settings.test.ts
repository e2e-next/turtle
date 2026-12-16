// Device settings (iter-1): what a settings: of the front matter writes on the device, read first,
// and puts back as it was; and what is wrong with one
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { beforeEach, test } from 'node:test'
import type { Adb } from '../src/engine/android.ts'
import {
  animationsOff,
  applySettings,
  caseSettings,
  forgetSettings,
  handSettings,
  holderOf,
  keptFile,
  keptSettings,
  putBackSettings,
  restoreSettings,
  settingsMessage,
  settingsProblems,
} from '../src/settings.ts'
import { TurtleError } from '../src/errors.ts'
import { restoreChanged, runSettings, setInSession } from '../src/session/settings.ts'
import { createSession, findSession, saveSession } from '../src/session/state.ts'
import { avdName, devices, fakeAdb, stateful } from './support/fake-adb.ts'

// What turtle keeps of a device goes in XDG_CONFIG_HOME: a directory of each test's own
beforeEach(() => {
  process.env.XDG_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'turtle-config-'))
})

const KEYS = ['animator_duration_scale', 'transition_animation_scale', 'window_animation_scale']
const get = (key: string) => `-s emulator-5554 shell settings get global ${key}`

test('animations: off reads each of the three scales, then writes 0 to it; restore puts back what each held, and deletes one that held nothing', async () => {
  const { adb, calls } = fakeAdb({
    [get('animator_duration_scale')]: '1.0\n',
    [get('transition_animation_scale')]: '0.5\n',
    [get('window_animation_scale')]: 'null\n',
  })

  const previous = await applySettings(adb, 'emulator-5554', { animations: 'off' })
  await restoreSettings(adb, 'emulator-5554', previous)

  assert.deepEqual(previous, {
    'global/animator_duration_scale': '1.0',
    'global/transition_animation_scale': '0.5',
    'global/window_animation_scale': null,
  })
  assert.deepEqual(calls, [
    ...KEYS.flatMap((key) => [get(key), `-s emulator-5554 shell settings put global ${key} 0`]),
    // The last set first
    '-s emulator-5554 shell settings delete global window_animation_scale',
    '-s emulator-5554 shell settings put global transition_animation_scale 0.5',
    '-s emulator-5554 shell settings put global animator_duration_scale 1.0',
  ])
})

test('timeFormat: 12h or 24h writes system/time_12_24, read first; restore puts back what it held, or deletes it, the default of the language again (qa-pilot-issues)', async () => {
  const at = '-s emulator-5554 shell settings'
  const unset = fakeAdb({ [`${at} get system time_12_24`]: 'null\n' })
  const set = fakeAdb({ [`${at} get system time_12_24`]: '24\n' })

  const none = await applySettings(unset.adb, 'emulator-5554', { timeFormat: '24h' })
  await restoreSettings(unset.adb, 'emulator-5554', none)
  const was = await applySettings(set.adb, 'emulator-5554', { timeFormat: '12h' })
  await restoreSettings(set.adb, 'emulator-5554', was)

  assert.deepEqual(unset.calls, [
    `${at} get system time_12_24`,
    `${at} put system time_12_24 24`,
    `${at} delete system time_12_24`,
  ])
  assert.deepEqual(set.calls, [
    `${at} get system time_12_24`,
    `${at} put system time_12_24 12`,
    `${at} put system time_12_24 24`,
  ])
})

test('timeZone: an IANA zone turns the automatic time zone off, then sets the zone through the alarm service, each read first, and reads the zone back; restore puts the zone back, then the automatic one (qa-pilot-issues)', async () => {
  const shell = '-s emulator-5554 shell'
  const { adb, calls } = fakeAdb({
    [`${shell} settings get global auto_time_zone`]: '1\n',
    [`${shell} getprop persist.sys.timezone`]: ['Europe/London\n', 'Asia/Tokyo\n'],
  })

  const previous = await applySettings(adb, 'emulator-5554', { timeZone: 'Asia/Tokyo' })
  await restoreSettings(adb, 'emulator-5554', previous)

  assert.deepEqual(previous, { 'global/auto_time_zone': '1', zone: 'Europe/London' })
  assert.deepEqual(calls, [
    `${shell} settings get global auto_time_zone`,
    `${shell} settings put global auto_time_zone 0`,
    `${shell} getprop persist.sys.timezone`,
    `${shell} cmd alarm set-timezone Asia/Tokyo`,
    `${shell} getprop persist.sys.timezone`,
    `${shell} cmd alarm set-timezone Europe/London`,
    `${shell} settings put global auto_time_zone 1`,
  ])
})

test('a zone the device does not take, its zone read back another, is CONFIG_INVALID, and what was set goes back first (qa-pilot-issues)', async () => {
  const shell = '-s emulator-5554 shell'
  const { adb, calls } = fakeAdb({
    [`${shell} settings get global auto_time_zone`]: '1\n',
    [`${shell} getprop persist.sys.timezone`]: 'Europe/London\n',
  })

  await assert.rejects(applySettings(adb, 'emulator-5554', { timeZone: 'Asia/Tokyo' }), (error) => {
    assert.ok(error instanceof TurtleError, String(error))
    assert.equal(error.code, 'CONFIG_INVALID')
    assert.equal(
      error.message,
      'the device did not take timeZone: Asia/Tokyo: its zone is Europe/London',
    )
    return true
  })
  assert.deepEqual(calls.slice(-2), [
    `${shell} cmd alarm set-timezone Europe/London`,
    `${shell} settings put global auto_time_zone 1`,
  ])
})

test('animationsOff: any of the scales at 0', async () => {
  const off = fakeAdb({ [get('window_animation_scale')]: '0\n' })
  const on = fakeAdb({ [get('animator_duration_scale')]: '1\n' })

  assert.equal(await animationsOff(off.adb, 'emulator-5554'), true)
  assert.equal(await animationsOff(on.adb, 'emulator-5554'), false)
})

test('a settings: that is no map, names a setting turtle does not know, or gives a value the setting does not take, is a problem each', () => {
  assert.deepEqual(settingsProblems({ animations: 'off' }), [])
  assert.deepEqual(settingsProblems({ animations: 'on' }), [])
  for (const zone of [
    'Asia/Tokyo',
    'Asia/Kolkata',
    'America/Argentina/Buenos_Aires',
    'Etc/GMT+8',
    'UTC',
  ]) {
    assert.deepEqual(settingsProblems({ timeFormat: '12h', timeZone: zone }), [], zone)
  }
  assert.deepEqual(
    [
      ...settingsProblems('animations off'),
      ...settingsProblems(['animations']),
      ...settingsProblems({ fontScale: '2', animations: 'none' }),
      ...settingsProblems({ timeFormat: 24, timeZone: 'Mars/Base' }),
      ...settingsProblems({ timeZone: '+08:00' }),
      ...settingsProblems({ timeZone: 'asia/tokyo' }),
    ].map(settingsMessage),
    [
      "settings is a map of a setting's name to its value, as animations: off",
      "settings is a map of a setting's name to its value, as animations: off",
      'no setting fontScale: turtle knows animations, timeFormat, timeZone',
      'animations takes off or on, not none',
      'timeFormat takes 12h or 24h, not 24',
      'timeZone takes an IANA time zone, as Europe/Paris, not Mars/Base',
      'timeZone takes an IANA time zone, as Europe/Paris, not +08:00',
      'timeZone takes an IANA time zone, as Europe/Paris, not asia/tokyo',
    ],
  )
})

test('a setting that fails half way puts back the keys it set before the failure, which is thrown as it was (review 4)', async () => {
  const failure = new Error('adb: device offline')
  const { adb, calls } = fakeAdb({
    [get('animator_duration_scale')]: '1.0\n',
    [get('transition_animation_scale')]: '1.0\n',
    '-s emulator-5554 shell settings put global transition_animation_scale 0': failure,
  })

  await assert.rejects(applySettings(adb, 'emulator-5554', { animations: 'off' }), failure)

  assert.deepEqual(calls.slice(-2), [
    '-s emulator-5554 shell settings put global transition_animation_scale 1.0',
    '-s emulator-5554 shell settings put global animator_duration_scale 1.0',
  ])
})

/** A pid no process has: one that ran and is gone */
const GONE = spawnSync(process.execPath, ['-e', '']).pid

const ME = { pid: process.pid }

test('with a device to keep them for, each place is kept outside the device before it changes, with what it held and what turtle set; restore forgets them once all are back (doctor-settings-leftover)', async () => {
  const shell = '-s emulator-5554 shell'
  const seen: (object | undefined)[] = []
  const { adb: answers, calls } = fakeAdb({
    [`${shell} settings get global auto_time_zone`]: '1\n',
    [`${shell} getprop persist.sys.timezone`]: ['Europe/London\n', 'Asia/Tokyo\n'],
  })
  // What is kept as each place changes
  const adb: Adb = async (args) => {
    if (/ (settings put|cmd alarm) /.test(args.join(' ')))
      seen.push(keptSettings('Pixel_8')?.places)
    return answers(args)
  }

  const previous = await applySettings(
    adb,
    'emulator-5554',
    { timeZone: 'Asia/Tokyo' },
    {
      id: 'Pixel_8',
      by: ME,
    },
  )
  const kept = keptSettings('Pixel_8')
  await restoreSettings(adb, 'emulator-5554', previous, { id: 'Pixel_8', by: ME })

  assert.deepEqual(seen.slice(0, 2), [
    { 'global/auto_time_zone': { was: '1', set: '0' } },
    {
      'global/auto_time_zone': { was: '1', set: '0' },
      zone: { was: 'Europe/London', set: 'Asia/Tokyo' },
    },
  ])
  assert.deepEqual([kept?.by, kept?.settings], [ME, { timeZone: 'Asia/Tokyo' }])
  assert.ok(!Number.isNaN(Date.parse(kept!.at)))
  assert.equal(existsSync(keptFile('Pixel_8')), false)
  assert.equal(calls.at(-1), `${shell} settings put global auto_time_zone 1`)
})

test('restore that fails leaves them kept; one for another holder forgets nothing; without a device to keep them for nothing is kept (doctor-settings-leftover)', async () => {
  const failing = fakeAdb({
    [get('animator_duration_scale')]: '1\n',
    '-s emulator-5554 shell settings put global animator_duration_scale 1': new Error('offline'),
  })
  const keeping = { id: 'Pixel_8', by: ME }

  const previous = await applySettings(failing.adb, 'emulator-5554', { animations: 'off' }, keeping)
  await assert.rejects(restoreSettings(failing.adb, 'emulator-5554', previous, keeping))
  const afterFailure = keptSettings('Pixel_8')?.settings
  forgetSettings('Pixel_8', { session: 'abc123', cwd: '/elsewhere' })
  const another = keptSettings('Pixel_8')?.settings
  forgetSettings('Pixel_8', ME)
  await applySettings(fakeAdb().adb, 'emulator-5554', { animations: 'off' })

  assert.deepEqual(afterFailure, { animations: 'off' })
  assert.deepEqual(another, { animations: 'off' })
  assert.equal(existsSync(keptFile('Pixel_8')), false)
})

test("who holds what is kept: a turtle running now as another pid, or a session open still; this process's own, a pid that is gone, and a session closed or never made hold nothing, their settings left (doctor-settings-leftover)", async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'turtle-project-'))
  const session = createSession(cwd, {
    project: 'android-emu',
    device: { id: 'Pixel_8', platform: 'android', type: 'emulator', serial: 'emulator-5554' },
    app: { bundleId: 'com.example.app', snapshots: join(cwd, '.turtle', 'snapshots') },
    interrupts: null,
    network: null,
    startedAt: new Date().toISOString(),
  })
  const now = new Date().toISOString()
  const by = (holder: object, at = now) =>
    holderOf({ by: holder as never, at, settings: {}, places: {} })

  const open = by({ session: session.id, cwd })
  saveSession(cwd, { ...session, closedAt: new Date().toISOString() })

  assert.equal(by({ pid: process.ppid }), `the turtle running now as pid ${process.ppid}`)
  assert.equal(open, `session ${session.id}, open in ${cwd}`)
  assert.equal(by({ session: session.id, cwd }), undefined)
  assert.equal(by({ session: 'ffffff', cwd }), undefined)
  assert.equal(by(ME), undefined)
  assert.equal(by({ pid: GONE }), undefined)
  // A pid that started after they were set is another process's now, as after a restart (review 3)
  assert.equal(by({ pid: process.ppid }, '2000-01-01T00:00:00.000Z'), undefined)
  // A session.json caught as it is written: a session of the directory is in use (review 6)
  const busy = createSession(cwd, { ...session, startedAt: now })
  writeFileSync(join(cwd, '.turtle', 'sessions', busy.id, 'session.json'), '{"id": ')
  assert.equal(
    by({ session: session.id, cwd }),
    `a session in ${cwd}, whose state turtle cannot read now`,
  )
})

test('what turtle cannot keep, a directory a sandbox keeps it out of, stops nothing: the settings are set, and none kept; a file turtle did not write is nothing kept (doctor-settings-leftover, review 1 and 6)', async () => {
  const config = process.env.XDG_CONFIG_HOME!
  chmodSync(config, 0o500)
  const { adb, calls } = fakeAdb()

  try {
    const previous = await applySettings(
      adb,
      'emulator-5554',
      { timeFormat: '24h' },
      {
        id: 'Pixel_8',
        by: ME,
      },
    )
    await restoreSettings(adb, 'emulator-5554', previous, { id: 'Pixel_8', by: ME })
  } finally {
    chmodSync(config, 0o700)
  }

  assert.ok(calls.includes('-s emulator-5554 shell settings put system time_12_24 24'))
  assert.equal(existsSync(keptFile('Pixel_8')), false)
  mkdirSync(dirname(keptFile('Pixel_8')), { recursive: true })
  for (const written of ['null', '[]', '{"places": {}}', '{"by": {}, "places": {}}', '{']) {
    writeFileSync(keptFile('Pixel_8'), written)
    assert.equal(keptSettings('Pixel_8'), undefined, written)
  }
})

test('handSettings gives what one holder keeps to another, session open to its session; what another keeps it leaves (doctor-settings-leftover)', async () => {
  await applySettings(
    fakeAdb().adb,
    'emulator-5554',
    { timeFormat: '24h' },
    { id: 'Pixel_8', by: ME },
  )
  const session = { session: 'abc123', cwd: '/project' }

  handSettings('Pixel_8', { pid: GONE }, session)
  const left = keptSettings('Pixel_8')?.by
  handSettings('Pixel_8', ME, session)

  assert.deepEqual(left, ME)
  assert.deepEqual(keptSettings('Pixel_8')?.by, session)
})

test('putBackSettings leaves a zone the device had none of before, which Android takes none of back, and says it changed nothing (review 5)', async () => {
  const shell = '-s emulator-5554 shell'
  const { adb, calls } = fakeAdb({ [`${shell} getprop persist.sys.timezone`]: 'Asia/Tokyo\n' })
  const kept = {
    by: { pid: GONE },
    at: '2026-12-04T00:00:00.000Z',
    settings: { timeZone: 'Asia/Tokyo' },
    places: { zone: { was: null, set: 'Asia/Tokyo' } },
  }

  const done = await putBackSettings(adb, 'emulator-5554', kept)

  assert.deepEqual(done, [{ at: 'zone', was: 'Asia/Tokyo', now: 'Asia/Tokyo', changed: false }])
  assert.deepEqual(calls, [`${shell} getprop persist.sys.timezone`])
})

test('putBackSettings puts back each place that holds what turtle set still, the last set first, and leaves one changed since; it reads the device, not what was kept (doctor-settings-leftover)', async () => {
  const shell = '-s emulator-5554 shell'
  const { adb, calls } = fakeAdb({
    [`${shell} settings get global auto_time_zone`]: '0\n',
    [`${shell} getprop persist.sys.timezone`]: 'Asia/Tokyo\n',
    [`${shell} settings get system time_12_24`]: '12\n',
  })
  const kept = {
    by: { pid: GONE },
    at: '2026-12-04T00:00:00.000Z',
    settings: { timeZone: 'Asia/Tokyo', timeFormat: '24h' },
    places: {
      'global/auto_time_zone': { was: '1', set: '0' },
      zone: { was: 'Europe/London', set: 'Asia/Tokyo' },
      'system/time_12_24': { was: null, set: '24' },
    },
  }

  const done = await putBackSettings(adb, 'emulator-5554', kept)

  assert.deepEqual(done, [
    { at: 'system/time_12_24', was: '12', now: '12', changed: false },
    { at: 'zone', was: 'Asia/Tokyo', now: 'Europe/London', changed: true },
    { at: 'global/auto_time_zone', was: '0', now: '1', changed: true },
  ])
  assert.deepEqual(
    calls.filter((call) => !call.includes(' get') && !call.includes('getprop')),
    [
      `${shell} cmd alarm set-timezone Europe/London`,
      `${shell} settings put global auto_time_zone 1`,
    ],
  )
})

test('what a turtle stopped before it put them back left on the device, the next one that sets settings on it puts back first, and reads the device as it was then (doctor-settings-leftover)', async () => {
  const shell = '-s emulator-5554 shell'
  const zone = `${shell} getprop persist.sys.timezone`
  // The zone the stopped run set, put back to London, then set to Tokyo again, and read back
  const { adb, calls } = fakeAdb({
    [`${shell} settings get global auto_time_zone`]: ['0\n', '1\n'],
    [zone]: ['Asia/Tokyo\n', 'Europe/London\n', 'Asia/Tokyo\n'],
  })
  await applySettings(
    fakeAdb({
      [zone]: ['Europe/London\n', 'Asia/Tokyo\n'],
      [`${shell} settings get global auto_time_zone`]: '1\n',
    }).adb,
    'emulator-5554',
    { timeZone: 'Asia/Tokyo' },
    { id: 'Pixel_8', by: { pid: GONE } },
  )

  const previous = await applySettings(
    adb,
    'emulator-5554',
    { timeZone: 'Asia/Tokyo' },
    {
      id: 'Pixel_8',
      by: ME,
    },
  )

  assert.deepEqual(previous, { 'global/auto_time_zone': '1', zone: 'Europe/London' })
  assert.deepEqual(calls.slice(0, 4), [
    zone,
    `${shell} cmd alarm set-timezone Europe/London`,
    `${shell} settings get global auto_time_zone`,
    `${shell} settings put global auto_time_zone 1`,
  ])
  assert.deepEqual(keptSettings('Pixel_8')?.by, ME)
})

test("a device whose settings another turtle running now holds, settings set on it are refused, DEVICE_NOT_READY naming the holder, and nothing is read or written: the one that ended first would put back what it read, and the other the first one's, kept by no one (settings-two-turtles-one-device)", async () => {
  const theirs = { pid: process.ppid }
  await applySettings(
    fakeAdb().adb,
    'emulator-5555',
    { animations: 'off' },
    { id: 'Pixel_9', by: theirs },
  )
  const again = fakeAdb()

  await assert.rejects(
    applySettings(again.adb, 'emulator-5555', { timeFormat: '24h' }, { id: 'Pixel_9', by: ME }),
    (error: TurtleError) =>
      error.code === 'DEVICE_NOT_READY' &&
      error.message ===
        `device Pixel_9 has settings set by the turtle running now as pid ${process.ppid}, which puts them back as it ends: two turtles cannot set one device's settings at once`,
  )

  assert.deepEqual(again.calls, [])
  assert.deepEqual(keptSettings('Pixel_9')?.by, theirs)
  assert.deepEqual(keptSettings('Pixel_9')?.settings, { animations: 'off' })
})

/** A session open in a directory of its own that set these settings on the device, as session open
 *  --case does: what keeps them, and what they held */
async function sessionWith(adb: Adb, settings: Record<string, string>) {
  const cwd = mkdtempSync(join(tmpdir(), 'turtle-project-'))
  const previous = await applySettings(adb, 'emulator-5554', settings, { id: 'Pixel_8', by: ME })
  const none = Object.keys(settings).length === 0
  const session = createSession(cwd, {
    project: 'android-emu',
    device: { id: 'Pixel_8', platform: 'android', type: 'emulator', serial: 'emulator-5554' },
    app: { bundleId: 'com.example.app', snapshots: join(cwd, '.turtle', 'snapshots') },
    interrupts: null,
    network: null,
    startedAt: new Date().toISOString(),
    ...(!none && { settings: { applied: settings, previous } }),
  })
  const by = { session: session.id, cwd }
  handSettings('Pixel_8', ME, by)
  return { by, previous }
}

/** The case's settings of a run on the Pixel 8 in the session `within`, as the settings fixture
 *  makes them */
const inRun = (adb: Adb, within?: object, id = 'Pixel_8') =>
  runSettings(
    {
      id,
      platform: 'android',
      simulator: false,
      adb: async (args) =>
        args.includes('shell')
          ? adb(args)
          : Buffer.from(args[0] === 'devices' ? devices('emulator-5554 device') : avdName(id)),
      exec: () => assert.fail('no simulator here'),
    },
    within && JSON.stringify(within),
  )

/** What session close puts back, after what the session changed since it opened */
async function closeSession(adb: Adb, by: { session: string; cwd: string }) {
  const session = await restoreChanged(by.session, {
    cwd: by.cwd,
    adb,
    exec: () => assert.fail('no simulator here'),
  })
  if (session.settings) {
    await restoreSettings(adb, 'emulator-5554', session.settings.previous, { id: 'Pixel_8', by })
  }
  saveSession(by.cwd, { ...session, closedAt: new Date().toISOString() })
}

const sessionJson = ({ session, cwd }: { session: string; cwd: string }) =>
  findSession(cwd, session, { closed: true })

test("a run in the session whose settings the device has starts its case as the session opened, what turtle settings changed since put back first, and sets the case's over them, kept by the session, in session.json as changed; as the case ends all of it goes back to the session's, whose close puts back what the device held before it (run-in-session-own-settings, settings-mid-case)", async () => {
  const before = { 'global/auto_time_zone': '1' }
  const { adb, state } = stateful({ ...before }, 'Europe/London')
  const { by } = await sessionWith(adb, { timeFormat: '24h', timeZone: 'Asia/Tokyo' })
  const ofSession = structuredClone(state)
  const kept = keptSettings('Pixel_8')
  const reach = { cwd: by.cwd, adb, exec: () => assert.fail('no simulator here') }
  await setInSession(by.session, { timeZone: 'Etc/GMT+8', animations: 'off' }, reach)
  const midSession = structuredClone(state)

  const settings = await inRun(adb, by)
  const atStart = structuredClone(state)
  const keptAtStart = keptSettings('Pixel_8')
  await settings.set({ timeFormat: '12h', timeZone: 'Europe/Paris' })
  await settings.set({ animations: 'off' })
  const during = structuredClone(state)
  const keptDuring = keptSettings('Pixel_8')
  const { changed, settings: opened } = sessionJson(by)
  await settings.restore()

  assert.deepEqual([midSession.zone, atStart, keptAtStart], ['Etc/GMT+8', ofSession, kept])
  assert.deepEqual([during.settings['system/time_12_24'], during.zone], ['12', 'Europe/Paris'])
  assert.equal(during.settings['global/window_animation_scale'], '0')
  assert.deepEqual(keptDuring?.by, by)
  assert.deepEqual(Object.keys(keptDuring!.places).sort(), [
    'global/animator_duration_scale',
    'global/auto_time_zone',
    'global/transition_animation_scale',
    'global/window_animation_scale',
    'system/time_12_24',
    'zone',
  ])
  assert.deepEqual(changed?.applied, {
    timeFormat: '12h',
    timeZone: 'Europe/Paris',
    animations: 'off',
  })
  assert.equal(changed?.previous.zone, 'Asia/Tokyo')
  assert.deepEqual(opened?.applied, { timeFormat: '24h', timeZone: 'Asia/Tokyo' })
  assert.deepEqual(state, ofSession)
  assert.deepEqual(keptSettings('Pixel_8'), kept)
  assert.equal(sessionJson(by).changed, undefined)

  await closeSession(adb, by)
  assert.deepEqual(state, { settings: before, zone: 'Europe/London' })
  assert.equal(existsSync(keptFile('Pixel_8')), false)
})

test("a run in the session that fails to set its case's settings puts back the session's, and what is kept stays the session's (run-in-session-own-settings)", async () => {
  const { adb, state } = stateful({ 'global/auto_time_zone': '1' }, 'Europe/London')
  const { by } = await sessionWith(adb, { timeFormat: '24h' })
  const ofSession = structuredClone(state)
  const kept = keptSettings('Pixel_8')
  // The device takes no zone
  const refusing: Adb = async (args) => (args.includes('alarm') ? Buffer.from('') : adb(args))

  const settings = await inRun(refusing, by)
  await assert.rejects(
    settings.set({ timeFormat: '12h', timeZone: 'Asia/Tokyo' }),
    (error: TurtleError) => error.code === 'CONFIG_INVALID',
  )

  assert.deepEqual(state, ofSession)
  assert.deepEqual(keptSettings('Pixel_8'), kept)
  assert.equal(sessionJson(by).changed, undefined)
})

test("a run stopped before its case's settings were back leaves them in the session's changed, a step's alone too: the next run in it puts them back first, and so does session close; what it had set and not written there yet goes back the same (settings-mid-case)", async () => {
  const before = { 'global/auto_time_zone': '1' }
  const { adb, state } = stateful({ ...before }, 'Europe/London')
  const { by } = await sessionWith(adb, {})
  assert.equal(existsSync(keptFile('Pixel_8')), false)

  await (await inRun(adb, by)).set({ timeZone: 'Asia/Tokyo' })
  assert.deepEqual([state.zone, keptSettings('Pixel_8')?.by], ['Asia/Tokyo', by])
  assert.deepEqual(sessionJson(by).changed?.applied, { timeZone: 'Asia/Tokyo' })

  const again = await inRun(adb, by)
  assert.deepEqual(state, { settings: before, zone: 'Europe/London' })
  assert.equal(existsSync(keptFile('Pixel_8')), false)
  await again.set({ timeZone: 'Europe/Paris' })

  // Stopped as it had set the hours, before session.json said so
  await applySettings(
    adb,
    'emulator-5554',
    { timeFormat: '24h' },
    { id: 'Pixel_8', by, more: true },
  )
  const third = await inRun(adb, by)
  assert.deepEqual(state, { settings: before, zone: 'Europe/London' })
  await third.set({ timeFormat: '12h' })
  await closeSession(adb, by)
  assert.deepEqual(state, { settings: before, zone: 'Europe/London' })
  assert.equal(existsSync(keptFile('Pixel_8')), false)
})

test("a run in no session, in one closed or on another device than its session's keeps its case's settings itself, and is refused where a session has the device, as one in a session is where another run has it (run-in-session-own-settings, settings-mid-case)", async () => {
  const { adb, state } = stateful({}, 'Europe/London')
  const { by } = await sessionWith(adb, { timeFormat: '24h' })
  const ofSession = structuredClone(state)
  const refused = async (within?: object) =>
    assert.rejects(
      (await inRun(adb, within)).set({ timeFormat: '12h' }),
      (error: TurtleError) => error.code === 'DEVICE_NOT_READY',
    )

  await refused()
  await refused({ ...by, session: 'ffffff' })
  // The same id, of another directory's
  await refused({ ...by, cwd: '/elsewhere' })
  assert.deepEqual(state, ofSession)

  handSettings('Pixel_8', by, { pid: process.ppid })
  await refused(by)
  assert.deepEqual(state, ofSession)
  forgetSettings('Pixel_8', { pid: process.ppid })

  const other = await inRun(adb, by, 'Pixel_9')
  await other.set({ timeFormat: '12h' })
  assert.deepEqual(keptSettings('Pixel_9')?.by, ME)
  await other.restore()
  saveSession(by.cwd, { ...sessionJson(by), closedAt: new Date().toISOString() })
  const closed = await inRun(adb, by)
  await closed.set({ timeFormat: '12h' })
  assert.deepEqual(keptSettings('Pixel_8')?.by, ME)
  await closed.restore()
  assert.deepEqual(state, ofSession)
})

/** A device whose settings this worker has set to 24 hours, as the case's settings: did */
async function at24h() {
  const before = { 'global/auto_time_zone': '1' }
  const { adb, state } = stateful({ ...before }, 'Europe/London')
  const { adb: on, calls } = recorded(adb)
  const keeping = { id: 'Pixel_8', by: ME }
  const previous = await applySettings(on, 'emulator-5554', { timeFormat: '24h' }, keeping)
  return { adb: on, calls, state, before, keeping, previous }
}

/** The same adb, with its command lines */
function recorded(adb: Adb) {
  const calls: string[] = []
  const on: Adb = async (args) => {
    calls.push(args.slice(3).join(' '))
    return adb(args)
  }
  return { adb: on, calls }
}

test("with more, a holder's settings go on from its own: nothing it set before goes back, what is kept has every place it set, each with what it held before the first, and what is returned is what this call read (settings-mid-case)", async () => {
  const { adb, calls, state, before, keeping, previous } = await at24h()
  const from = calls.length

  const held = await applySettings(
    adb,
    'emulator-5554',
    { timeZone: 'Asia/Tokyo' },
    { ...keeping, more: true },
  )
  const kept = keptSettings('Pixel_8')
  const again = await applySettings(
    adb,
    'emulator-5554',
    { timeFormat: '12h', timeZone: 'Europe/Paris' },
    { ...keeping, more: true },
  )
  const keptAgain = keptSettings('Pixel_8')

  assert.deepEqual(calls.slice(from, from + 5), [
    'settings get global auto_time_zone',
    'settings put global auto_time_zone 0',
    'getprop persist.sys.timezone',
    'cmd alarm set-timezone Asia/Tokyo',
    'getprop persist.sys.timezone',
  ])
  assert.deepEqual(held, { 'global/auto_time_zone': '1', zone: 'Europe/London' })
  assert.deepEqual([kept?.by, kept?.settings], [ME, { timeFormat: '24h', timeZone: 'Asia/Tokyo' }])
  assert.deepEqual(kept?.places, {
    'system/time_12_24': { was: null, set: '24' },
    'global/auto_time_zone': { was: '1', set: '0' },
    zone: { was: 'Europe/London', set: 'Asia/Tokyo' },
  })
  // What this call read, the settings turtle had set before it
  assert.deepEqual(again, {
    'system/time_12_24': '24',
    'global/auto_time_zone': '0',
    zone: 'Asia/Tokyo',
  })
  assert.deepEqual(keptAgain?.settings, { timeFormat: '12h', timeZone: 'Europe/Paris' })
  assert.deepEqual(
    Object.entries(keptAgain!.places).map(([at, { was, set }]) => [at, was, set]),
    [
      ['system/time_12_24', null, '12'],
      ['global/auto_time_zone', '1', '0'],
      ['zone', 'Europe/London', 'Europe/Paris'],
    ],
  )

  await restoreSettings(adb, 'emulator-5554', { ...previous, ...held }, keeping)
  assert.deepEqual(state, { settings: before, zone: 'Europe/London' })
  assert.equal(existsSync(keptFile('Pixel_8')), false)
})

test('with more, a zone the device does not take puts back what this call wrote alone, and what is kept is as it was before the call (settings-mid-case)', async () => {
  const { adb, state, keeping } = await at24h()
  const ofCase = structuredClone(state)
  const kept = keptSettings('Pixel_8')
  const refusing: Adb = async (args) => (args.includes('alarm') ? Buffer.from('') : adb(args))

  await assert.rejects(
    applySettings(
      refusing,
      'emulator-5554',
      { timeFormat: '12h', timeZone: 'Asia/Tokyo' },
      { ...keeping, more: true },
    ),
    (error: TurtleError) => error.code === 'CONFIG_INVALID',
  )

  assert.equal(ofCase.settings['system/time_12_24'], '24')
  assert.deepEqual(state, ofCase)
  assert.deepEqual(keptSettings('Pixel_8'), kept)
})

test("with more and nothing kept, what is set is kept as a first one's is; another holder running now refuses it, and one that is gone has its own put back first (settings-mid-case)", async () => {
  const { adb, state } = stateful({}, 'Europe/London')
  const more = { id: 'Pixel_8', by: ME, more: true as const }

  await applySettings(adb, 'emulator-5554', { timeFormat: '24h' }, more)
  assert.deepEqual(keptSettings('Pixel_8')?.places, {
    'system/time_12_24': { was: null, set: '24' },
  })

  handSettings('Pixel_8', ME, { pid: process.ppid })
  const { adb: refused, calls } = recorded(adb)
  await assert.rejects(
    applySettings(refused, 'emulator-5554', { timeFormat: '12h' }, more),
    (error: TurtleError) => error.code === 'DEVICE_NOT_READY',
  )
  assert.deepEqual(calls, [])

  handSettings('Pixel_8', { pid: process.ppid }, { pid: GONE })
  const held = await applySettings(adb, 'emulator-5554', { timeZone: 'Asia/Tokyo' }, more)
  assert.deepEqual(held, { 'global/auto_time_zone': null, zone: 'Europe/London' })
  assert.deepEqual(state.settings, { 'global/auto_time_zone': '0' })
  assert.deepEqual(keptSettings('Pixel_8')?.settings, { timeZone: 'Asia/Tokyo' })
})

test('a turtle stopped as it set a place a second time, kept and not written yet, leaves what it set first there, which putBackSettings puts back still (settings-mid-case)', async () => {
  const { adb, state, before, keeping } = await at24h()
  const offline: Adb = async (args) => {
    if (args.includes('put')) throw new Error('adb: device offline')
    return adb(args)
  }

  await assert.rejects(
    applySettings(offline, 'emulator-5554', { timeFormat: '12h' }, { ...keeping, more: true }),
    /device offline/,
  )
  assert.equal(state.settings['system/time_12_24'], '24')
  const done = await putBackSettings(adb, 'emulator-5554', keptSettings('Pixel_8')!)

  assert.deepEqual(done, [{ at: 'system/time_12_24', was: '24', now: null, changed: true }])
  assert.deepEqual(state.settings, before)
})

test('restore takes out of what is kept the places it puts back alone: one it was not given stays, for doctor; with rest, what a session set as it opened stays, holding that again (settings-mid-case)', async () => {
  const { adb, state, keeping, previous } = await at24h()
  await applySettings(adb, 'emulator-5554', { timeZone: 'Asia/Tokyo' }, { ...keeping, more: true })

  await restoreSettings(adb, 'emulator-5554', previous, keeping)
  assert.deepEqual(keptSettings('Pixel_8')?.places, {
    'global/auto_time_zone': { was: '1', set: '0' },
    zone: { was: 'Europe/London', set: 'Asia/Tokyo' },
  })
  await putBackSettings(adb, 'emulator-5554', keptSettings('Pixel_8')!)
  forgetSettings('Pixel_8', ME)
  assert.deepEqual(state, { settings: { 'global/auto_time_zone': '1' }, zone: 'Europe/London' })

  const { by, previous: opened } = await sessionWith(adb, { timeFormat: '24h' })
  const ofSession = structuredClone(state)
  const kept = keptSettings('Pixel_8')
  const session = { id: 'Pixel_8', by }
  const changed = await applySettings(
    adb,
    'emulator-5554',
    { timeFormat: '12h', timeZone: 'Asia/Tokyo' },
    { ...session, more: true },
  )
  await restoreSettings(adb, 'emulator-5554', changed, {
    ...session,
    rest: { applied: { timeFormat: '24h' }, previous: opened },
  })
  assert.deepEqual(state, ofSession)
  assert.deepEqual(keptSettings('Pixel_8'), kept)
})

/** A case's settings on `adb`'s device, as the settings fixture makes them, with its command lines */
function ofCase(adb: Adb) {
  const table = fakeAdb({
    devices: devices('emulator-5554 device'),
    '-s emulator-5554 emu avd name': avdName('Pixel_8'),
  })
  const on = recorded((args) => (args.includes('shell') ? adb(args) : table.adb(args)))
  const settings = caseSettings({
    id: 'Pixel_8',
    platform: 'android',
    simulator: false,
    adb: on.adb,
    exec: () => assert.fail('no simulator here'),
  })
  return { settings, calls: on.calls }
}

test("a case's settings: and those its steps set go back together as it ends, each place to what it held before the case, and nothing is kept; those set by steps alone as well (settings-mid-case)", async () => {
  const before = { 'global/auto_time_zone': '1', 'system/time_12_24': '12' }
  const { adb, state } = stateful({ ...before }, 'Europe/London')

  const { settings } = ofCase(adb)
  await settings.set({ timeFormat: '24h', timeZone: 'Asia/Tokyo' })
  await settings.set({ timeZone: 'Europe/Paris' })
  await settings.set({ timeFormat: '12h', animations: 'off' })
  assert.deepEqual([state.zone, state.settings['system/time_12_24']], ['Europe/Paris', '12'])
  assert.equal(state.settings['global/window_animation_scale'], '0')
  assert.deepEqual(settings.applied, {
    timeFormat: '12h',
    timeZone: 'Europe/Paris',
    animations: 'off',
  })
  await settings.restore()
  assert.deepEqual(state, { settings: before, zone: 'Europe/London' })
  assert.equal(existsSync(keptFile('Pixel_8')), false)

  const { settings: byStep } = ofCase(adb)
  await byStep.set({ timeZone: 'Asia/Tokyo' })
  assert.deepEqual([state.zone, keptSettings('Pixel_8')?.by], ['Asia/Tokyo', ME])
  await byStep.restore()
  assert.deepEqual(state, { settings: before, zone: 'Europe/London' })
  assert.equal(existsSync(keptFile('Pixel_8')), false)
})

test('a case that sets nothing reads and writes nothing as it ends; one whose step sets them where another run holds the device is refused, what it set before goes back (settings-mid-case)', async () => {
  const { adb, state } = stateful({}, 'Europe/London')
  const none = ofCase(adb)
  await none.settings.restore()
  assert.deepEqual(none.calls, [])

  const theirs = { pid: process.ppid }
  await applySettings(adb, 'emulator-5554', { animations: 'off' }, { id: 'Pixel_8', by: theirs })
  const held = structuredClone(state)
  const { settings } = ofCase(adb)
  await assert.rejects(
    settings.set({ timeZone: 'Asia/Tokyo' }),
    (error: TurtleError) => error.code === 'DEVICE_NOT_READY',
  )
  await settings.restore()
  assert.deepEqual([state, keptSettings('Pixel_8')?.by], [held, theirs])

  forgetSettings('Pixel_8', theirs)
  const taken = ofCase(adb)
  await taken.settings.set({ timeFormat: '24h' })
  // Taken over mid-case, as no turtle would: the case puts back its own all the same
  handSettings('Pixel_8', ME, theirs)
  await assert.rejects(
    taken.settings.set({ timeZone: 'Asia/Tokyo' }),
    (error: TurtleError) => error.code === 'DEVICE_NOT_READY',
  )
  await taken.settings.restore()
  assert.deepEqual(state, held)
})

test('a case stopped after its steps set more leaves kept what each place held before the case, which putBackSettings puts back; the next case of the same worker puts it back before it sets its own (settings-mid-case)', async () => {
  const before = { 'global/auto_time_zone': '1' }
  const { adb, state } = stateful({ ...before }, 'Europe/London')
  const stopped = async () => {
    const { settings } = ofCase(adb)
    await settings.set({ timeFormat: '24h', timeZone: 'Asia/Tokyo' })
    await settings.set({ timeFormat: '12h', timeZone: 'Europe/Paris' })
  }

  await stopped()
  const kept = keptSettings('Pixel_8')!
  assert.deepEqual(
    Object.entries(kept.places).map(([at, { was }]) => [at, was]),
    [
      ['system/time_12_24', null],
      ['global/auto_time_zone', '1'],
      ['zone', 'Europe/London'],
    ],
  )
  await putBackSettings(adb, 'emulator-5554', kept)
  assert.deepEqual(state, { settings: before, zone: 'Europe/London' })
  forgetSettings('Pixel_8', ME)

  await stopped()
  const { settings } = ofCase(adb)
  await settings.set({ animations: 'off' })
  assert.equal(state.zone, 'Europe/London')
  await settings.restore()
  assert.deepEqual(state, { settings: before, zone: 'Europe/London' })
})

test('a setting a step has under way as the case ends, its timeout say, is over before it all goes back (settings-mid-case)', async () => {
  const before = { 'global/auto_time_zone': '1' }
  const { adb, state } = stateful({ ...before }, 'Europe/London')
  const { settings } = ofCase(adb)

  const setting = settings.set({ timeFormat: '24h', timeZone: 'Asia/Tokyo' })
  await settings.restore()
  await setting

  assert.deepEqual(state, { settings: before, zone: 'Europe/London' })
  assert.equal(existsSync(keptFile('Pixel_8')), false)
})

/** The same adb, each of whose calls takes a while, so that what overlaps does */
const slow =
  (adb: Adb): Adb =>
  async (args) => {
    await new Promise((done) => setImmediate(done))
    return adb(args)
  }

/** The settings of a case in a run alone, and of one in a run in a session open on 24 hours, each on
 *  a slow device of its own; `stopped` is what puts them back where the run was stopped */
function eachOwner(adbOf: (adb: Adb) => Adb = (adb) => adb) {
  const before = { 'global/auto_time_zone': '1' }
  const alone = stateful({ ...before }, 'Europe/London')
  const within = stateful({ ...before }, 'Europe/London')
  let session: { session: string; cwd: string }
  return [
    {
      ...alone,
      settings: async () => ofCase(slow(adbOf(alone.adb))).settings,
      stopped: async () => {
        await putBackSettings(alone.adb, 'emulator-5554', keptSettings('Pixel_8')!)
        forgetSettings('Pixel_8', ME)
      },
    },
    {
      ...within,
      settings: async () => {
        const { by } = await sessionWith(within.adb, { timeFormat: '24h' })
        session = by
        return inRun(slow(adbOf(within.adb)), by)
      },
      stopped: () => closeSession(within.adb, session),
    },
  ].map((owner) => ({ ...owner, before: { settings: before, zone: 'Europe/London' } }))
}

test('two device.settings() at once, the first with its await forgotten or both in a Promise.all, are done one after the other: as the case ends, and where it is stopped before, all of it goes back, in a run alone and in a session (settings-mid-case, review C1)', async () => {
  for (const { settings, state, stopped, before } of eachOwner()) {
    const forgotten = await settings()
    const opened = structuredClone(state)
    void forgotten.set({ animations: 'off', timeZone: 'Europe/Paris' })
    await forgotten.set({ timeFormat: '12h' })
    assert.deepEqual([state.zone, state.settings['system/time_12_24']], ['Europe/Paris', '12'])
    assert.deepEqual(forgotten.applied.timeZone, 'Europe/Paris')
    await forgotten.restore()
    assert.deepEqual(state, opened)
    if (keptSettings('Pixel_8')) await stopped()
    assert.deepEqual(state, before)

    const both = await settings()
    await Promise.all([both.set({ timeZone: 'Europe/Paris' }), both.set({ timeFormat: '12h' })])
    assert.deepEqual(Object.keys(keptSettings('Pixel_8')!.places).sort(), [
      'global/auto_time_zone',
      'system/time_12_24',
      'zone',
    ])
    await stopped()
    assert.deepEqual(state, before)
    assert.equal(existsSync(keptFile('Pixel_8')), false)
  }
})

test('a device.settings() that fails says so to who called it, and the one after it is done all the same (settings-mid-case, review C1)', async () => {
  // The device takes no Paris
  const refusing =
    (adb: Adb): Adb =>
    async (args) =>
      args.includes('Europe/Paris') ? Buffer.from('') : adb(args)
  for (const { settings, state, stopped, before } of eachOwner(refusing)) {
    const its = await settings()
    const opened = structuredClone(state)
    const failed = assert.rejects(
      its.set({ timeZone: 'Europe/Paris' }),
      (error: TurtleError) => error.code === 'CONFIG_INVALID',
    )
    await its.set({ timeFormat: '12h' })
    await failed
    assert.deepEqual([state.zone, state.settings['system/time_12_24']], ['Europe/London', '12'])
    await its.restore()
    assert.deepEqual(state, opened)
    if (keptSettings('Pixel_8')) await stopped()
    assert.deepEqual(state, before)
  }
})

test("a case that sets more after its run's session was closed leaves nothing kept as it ends, the session's own having gone back; those the close could not put back stay kept (settings-mid-case, review M1)", async () => {
  const before = { 'global/auto_time_zone': '1' }
  const { adb, state } = stateful({ ...before }, 'Europe/London')
  const { by } = await sessionWith(adb, { timeFormat: '24h', timeZone: 'Asia/Tokyo' })
  const settings = await inRun(adb, by)
  await closeSession(adb, by)
  await new Promise((later) => setTimeout(later, 2))
  await settings.set({ timeFormat: '12h', timeZone: 'Europe/Paris' })
  await settings.restore()
  assert.deepEqual(state, { settings: before, zone: 'Europe/London' })
  assert.equal(existsSync(keptFile('Pixel_8')), false)

  const { by: away } = await sessionWith(adb, { timeFormat: '24h', timeZone: 'Asia/Tokyo' })
  const opened = structuredClone(state)
  const kept = keptSettings('Pixel_8')
  const its = await inRun(adb, away)
  await new Promise((later) => setTimeout(later, 2))
  saveSession(away.cwd, { ...sessionJson(away), closedAt: new Date().toISOString() })
  await its.set({ timeFormat: '12h', timeZone: 'Europe/Paris' })
  await its.restore()
  assert.deepEqual([state, keptSettings('Pixel_8')], [opened, kept])
})
