// The permissions app.grantPermissions() takes (ios-app-snapshot): short names that one case runs
// on Android and on an iOS simulator with, and Android's full names on Android.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { requestedPermissions } from '../../src/engine/android.ts'
import { allFull, androidPermissions, iosServices } from '../../src/engine/permissions.ts'
import { TurtleError } from '../../src/errors.ts'
import { fakeAdb } from '../support/fake-adb.ts'

const PKG = 'com.example.app'
const p = (name: string) => `android.permission.${name}`

/** USAGE whose message matches */
function usage(call: () => unknown, message: RegExp, hint?: RegExp): void {
  assert.throws(call, (error) => {
    assert.ok(error instanceof TurtleError)
    assert.equal(error.code, 'USAGE')
    assert.match(error.message, message)
    if (hint !== undefined) assert.match(error.hint ?? '', hint)
    return true
  })
}

test('on Android, a short name grants the permissions of it that the App asks for, a full name as it is, each once', () => {
  const requested = [
    p('INTERNET'),
    p('ACCESS_COARSE_LOCATION'),
    p('CAMERA'),
    p('READ_MEDIA_IMAGES'),
  ]

  assert.deepEqual(
    androidPermissions(['location', 'photos', p('CAMERA'), 'camera'], requested, PKG),
    [p('ACCESS_COARSE_LOCATION'), p('READ_MEDIA_IMAGES'), p('CAMERA')],
  )
  assert.equal(allFull([p('CAMERA'), 'location']), false)
  assert.equal(allFull([p('CAMERA')]), true)
})

test('on Android, a short name the App asks for none of, reminders, which Android has not, and a name turtle does not know are USAGE', () => {
  usage(
    () => androidPermissions(['contacts'], [p('INTERNET')], PKG),
    /^com\.example\.app asks for none of android\.permission\.READ_CONTACTS, android\.permission\.WRITE_CONTACTS, which contacts grants$/,
    /manifest/,
  )
  usage(
    () => androidPermissions(['reminders'], [], PKG),
    /^reminders is iOS's: Android has no such permission$/,
  )
  usage(
    () => androidPermissions(['bluetooth'], [], PKG),
    /^app\.grantPermissions\(\) does not know bluetooth$/,
    /location, location-always, photos/,
  )
})

test("on an iOS simulator, each short name is simctl privacy's service; Android's full name is USAGE that names the short one, camera and notifications USAGE that say to answer the App's alert", () => {
  assert.deepEqual(
    iosServices([
      'location',
      'location-always',
      'photos',
      'contacts',
      'calendar',
      'microphone',
      'motion',
      'reminders',
    ]),
    [
      'location',
      'location-always',
      'photos',
      'contacts',
      'calendar',
      'microphone',
      'motion',
      'reminders',
    ],
  )
  usage(
    () => iosServices([p('ACCESS_FINE_LOCATION')]),
    /^android\.permission\.ACCESS_FINE_LOCATION is Android's: on iOS, app\.grantPermissions\(\) takes short names$/,
    /app\.grantPermissions\(\['location'\]\)/,
  )
  usage(() => iosServices([p('INTERNET')]), /is Android's/, /location, location-always/)
  for (const name of ['camera', 'notifications']) {
    usage(
      () => iosServices([name]),
      new RegExp(`^${name} cannot be granted on an iOS simulator`),
      /interrupt/,
    )
  }
  usage(() => iosServices(['bluetooth']), /does not know bluetooth/)
})

test("requestedPermissions() reads the App's requested permissions from dumpsys, up to the next list", async () => {
  const dump = [
    'Packages:',
    '  Package [com.example.app] (6c1e2f0):',
    '    requested permissions:',
    '      android.permission.INTERNET',
    '      android.permission.ACCESS_FINE_LOCATION',
    '      android.permission.READ_MEDIA_IMAGES: restricted=true',
    '    install permissions:',
    '      android.permission.INTERNET: granted=true',
    '',
  ].join('\n')
  const { adb } = fakeAdb({ [`-s emulator-5554 shell dumpsys package ${PKG}`]: dump })

  assert.deepEqual(await requestedPermissions(adb, 'emulator-5554', PKG), [
    p('INTERNET'),
    p('ACCESS_FINE_LOCATION'),
    p('READ_MEDIA_IMAGES'),
  ])
})
