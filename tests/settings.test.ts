// Device settings (iter-1): what a settings: of the front matter writes on the device, read first,
// and puts back as it was; and what is wrong with one
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  animationsOff,
  applySettings,
  restoreSettings,
  settingsMessage,
  settingsProblems,
} from '../src/settings.ts'
import { TurtleError } from '../src/errors.ts'
import { fakeAdb } from './support/fake-adb.ts'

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
