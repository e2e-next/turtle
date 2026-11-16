// Device settings against a real device (iter-1): animations: off on the emulator, emulator-5554
// alone, since a phone may be plugged in beside it, and back as they were
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { adb } from '../../src/engine/android.ts'
import { animationsOff, applySettings, restoreSettings } from '../../src/settings.ts'

const SERIAL = 'emulator-5554'
const KEYS = ['animator_duration_scale', 'transition_animation_scale', 'window_animation_scale']
const read = async () =>
  Promise.all(
    KEYS.map(async (key) =>
      String(await adb(['-s', SERIAL, 'shell', 'settings', 'get', 'global', key])).trim(),
    ),
  )

test('animations: off turns the three scales to 0 on the emulator, and restore puts back what each held', async () => {
  const before = await read()

  const previous = await applySettings(adb, SERIAL, { animations: 'off' })
  const during = await read()
  const off = await animationsOff(adb, SERIAL)
  await restoreSettings(adb, SERIAL, previous)

  assert.deepEqual(during, ['0', '0', '0'])
  assert.equal(off, true)
  assert.deepEqual(await read(), before)
  assert.equal(await animationsOff(adb, SERIAL), before.includes('0'))
})
