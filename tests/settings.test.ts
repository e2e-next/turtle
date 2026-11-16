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
    '-s emulator-5554 shell settings put global animator_duration_scale 1.0',
    '-s emulator-5554 shell settings put global transition_animation_scale 0.5',
    '-s emulator-5554 shell settings delete global window_animation_scale',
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
  assert.deepEqual(
    [
      ...settingsProblems('animations off'),
      ...settingsProblems(['animations']),
      ...settingsProblems({ fontScale: '2', animations: 'none' }),
    ].map(settingsMessage),
    [
      "settings is a map of a setting's name to its value, as animations: off",
      "settings is a map of a setting's name to its value, as animations: off",
      'no setting fontScale: turtle knows animations',
      'animations takes off or on, not none',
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
    '-s emulator-5554 shell settings put global animator_duration_scale 1.0',
    '-s emulator-5554 shell settings put global transition_animation_scale 1.0',
  ])
})
