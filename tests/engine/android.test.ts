// What turtle does with adb, on a fake adb: which serial a mobilecli id is, the wait for an App
// launched to come to the front, the command lines that save an App's data, put it back and grant
// it permissions, and the device's language and whether a project's cases are written for it.
// Nothing here reaches a device.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  type Adb,
  appLog,
  checkLocale,
  appLocale,
  density,
  deviceLocale,
  deviceTime,
  languageOf,
  networkProxy,
  route,
  grantPermissions,
  restoreSnapshot,
  saveSnapshot,
  serialOf,
  type SnapshotFiles,
  snapshotFiles,
  waitInFront,
} from '../../src/engine/android.ts'
import { TurtleError } from '../../src/errors.ts'
import {
  avdName,
  devices,
  dumpsys,
  fakeAdb,
  stackList,
  tarBytes,
  topResumed,
} from '../support/fake-adb.ts'

const PKG = 'com.example.app'
const SERIAL = 'emulator-5556'
const DUMPSYS = `-s ${SERIAL} shell dumpsys package ${PKG}`
const TAR_C = `-s ${SERIAL} exec-out run-as ${PKG} tar -c -C /data/data/${PKG} .`

/** Two emulators and a real device online, and an emulator that is not */
const ONLINE = {
  devices: devices(
    'emulator-5554 device',
    'emulator-5556 device',
    'emulator-5558 offline',
    'R58M40ABCDE device',
  ),
  '-s emulator-5554 emu avd name': avdName('Pixel_7_API_34'),
  '-s emulator-5556 emu avd name': avdName('Pixel_8_API_35'),
  '-s emulator-5558 emu avd name': avdName('Pixel_9_API_36'),
}

/** A failure with this code, for assert.rejects */
function failsWith(code: string, message?: RegExp) {
  return (error: unknown) => {
    assert.ok(error instanceof TurtleError)
    assert.equal(error.code, code)
    if (message !== undefined) assert.match(error.message, message)
    return true
  }
}

/** A snapshot as save leaves it, its json only when given one */
function saved(meta?: object): SnapshotFiles {
  const dir = mkdtempSync(join(tmpdir(), 'turtle-snapshots-'))
  const files = snapshotFiles(dir, 'logged-in')
  writeFileSync(files.tar, tarBytes())
  if (meta !== undefined) writeFileSync(files.json, JSON.stringify(meta))
  return files
}

/** What a restore of `files` runs, after reading the version when it compares one */
function restoreLines(files: SnapshotFiles): string[] {
  return [
    `-s ${SERIAL} push ${files.tar} /data/local/tmp/turtle-snapshot.tar`,
    `-s ${SERIAL} shell am force-stop ${PKG}`,
    `-s ${SERIAL} shell run-as ${PKG} find /data/data/${PKG} -mindepth 1 -maxdepth 1 ! -name lib -exec rm -rf {} +`,
    `-s ${SERIAL} shell run-as ${PKG} tar -x -f /data/local/tmp/turtle-snapshot.tar -C /data/data/${PKG}`,
    `-s ${SERIAL} shell rm /data/local/tmp/turtle-snapshot.tar`,
  ]
}

test('an emulator is the serial whose AVD name is the id mobilecli gives it', async () => {
  const { adb, calls } = fakeAdb(ONLINE)

  assert.equal(await serialOf(adb, 'Pixel_8_API_35'), 'emulator-5556')
  // Only emulators adb has online are asked their name, and only until one answers to it
  assert.deepEqual(calls, [
    'devices',
    '-s emulator-5554 emu avd name',
    '-s emulator-5556 emu avd name',
  ])
})

test("a real device's id is its serial", async () => {
  const { adb, calls } = fakeAdb(ONLINE)

  assert.equal(await serialOf(adb, 'R58M40ABCDE'), 'R58M40ABCDE')
  assert.deepEqual(calls, ['devices'])
})

test('a device adb does not have online is DEVICE_NOT_READY', async () => {
  for (const id of ['Pixel_9_API_36', 'emulator-5558', 'R58M40XXXXX']) {
    await assert.rejects(serialOf(fakeAdb(ONLINE).adb, id), failsWith('DEVICE_NOT_READY'), id)
  }
})

const FRONT = `-s ${SERIAL} shell dumpsys activity activities | grep -e topResumedActivity= -e mResumedActivity:`
const STACK = `-s ${SERIAL} shell am stack list`
const SETTINGS = 'com.android.settings/.Settings'
/** The prompt Android shows for a runtime permission an App asks for, in the App's task */
const PROMPT =
  'com.google.android.permissioncontroller/com.android.permissioncontroller.permission.ui.GrantPermissionsActivity'
/** The App's task, which its main activity started, and a task of Settings' own */
const APP_TASK: [number, string] = [848, `${PKG}/${PKG}.Main`]
const SETTINGS_TASK: [number, string] = [359, 'com.android.settings/com.android.settings.Settings']
/** How a read fails: adb's own error, or the grep's when no activity is resumed */
const OFFLINE = new TurtleError('DEVICE_NOT_READY', `adb ${FRONT}: device offline`)

test('waitInFront: a read that names another App in a task of its own, fails, or names none is not yet: it reads on until the App is in front, and lists the tasks only for another package on top', async () => {
  const { adb, calls } = fakeAdb({
    [FRONT]: [topResumed(SETTINGS, 359), OFFLINE, 'unexpected\n', topResumed(`${PKG}/.Main`)],
    [STACK]: stackList(SETTINGS_TASK, APP_TASK),
  })

  await waitInFront(adb, SERIAL, PKG, { timeout: 10_000, interval: 0 })

  assert.deepEqual(calls, [FRONT, STACK, FRONT, FRONT, FRONT])
})

test("waitInFront: another package's activity in the App's task, as the permission prompt an App asks for as it starts, is the App in front: the registry closes the prompt", async () => {
  // A task in picture-in-picture is listed above the App's
  const { adb, calls } = fakeAdb({
    [FRONT]: topResumed(PROMPT, 848),
    [STACK]: stackList([902, 'com.example.video/com.example.video.Player'], APP_TASK),
  })

  await waitInFront(adb, SERIAL, PKG, { timeout: 10_000, interval: 0 })

  assert.deepEqual(calls, [FRONT, STACK])
})

test('waitInFront: a list of the tasks that fails, or does not have the task on top, is not yet', async () => {
  const { adb, calls } = fakeAdb({
    [FRONT]: topResumed(PROMPT, 848),
    [STACK]: [OFFLINE, stackList(SETTINGS_TASK), stackList(APP_TASK)],
  })

  await waitInFront(adb, SERIAL, PKG, { timeout: 10_000, interval: 0 })

  assert.deepEqual(calls, [FRONT, STACK, FRONT, STACK, FRONT, STACK])
})

/** waitInFront's failure: DEVICE_NOT_READY, its message matching `said` */
function notInFront(said: RegExp, foreground: string | null) {
  return (error: unknown) => {
    assert.ok(error instanceof TurtleError)
    assert.equal(error.code, 'DEVICE_NOT_READY')
    assert.match(error.message, /^com\.example\.app did not come to the foreground in \S+ s/)
    assert.match(error.message, said)
    // What is in front tells why, and each why has its own way out
    assert.match(String(error.hint), /^What is in front tells why: /)
    for (const why of [/task.*recents/, /browser.*log in/, /store.*forced update/, /home screen/]) {
      assert.match(String(error.hint), why)
    }
    assert.deepEqual(error.data, { bundleId: PKG, foreground })
    return true
  }
}

test('waitInFront: another App in a task of its own till the time is up is DEVICE_NOT_READY, which names it, package and activity', async () => {
  const { adb, calls } = fakeAdb({
    [FRONT]: topResumed(SETTINGS, 359),
    [STACK]: stackList(SETTINGS_TASK, APP_TASK),
  })

  const wait = waitInFront(adb, SERIAL, PKG, { timeout: 30, interval: 5 })

  await assert.rejects(
    wait,
    notInFront(/com\.android\.settings\/\.Settings was in front/, SETTINGS),
  )
  assert.ok(calls.length > 2, calls.join('\n'))
  // The last read that named one, when those after it failed
  const { adb: failing } = fakeAdb({ [FRONT]: [topResumed(SETTINGS, 359), OFFLINE] })
  const named = waitInFront(failing, SERIAL, PKG, { timeout: 30, interval: 5 })
  await assert.rejects(
    named,
    notInFront(/com\.android\.settings\/\.Settings was in front/, SETTINGS),
  )
})

test('waitInFront: with no read that named an App, DEVICE_NOT_READY says turtle could not tell what was in front', async () => {
  const { adb } = fakeAdb({ [FRONT]: [OFFLINE, 'unexpected\n'] })

  const wait = waitInFront(adb, SERIAL, PKG, { timeout: 30, interval: 5 })

  await assert.rejects(wait, notInFront(/turtle could not tell what was in front/, null))
})

/** The line of the resumed activity as Android 12 and earlier write it, one for each stack, top to
 *  bottom: they write no topResumedActivity */
const mResumed = (component: string, task: number) =>
  `    mResumedActivity: ActivityRecord{7d3e5e5 u0 ${component} t${task}}\n`

test('waitInFront on Android 12 and earlier: the first mResumedActivity line is the activity on top, read as topResumedActivity is', async () => {
  const { adb, calls } = fakeAdb({
    [FRONT]: [mResumed(SETTINGS, 359), mResumed(`${PKG}/.Main`, 848)],
    [STACK]: stackList(SETTINGS_TASK, APP_TASK),
  })

  await waitInFront(adb, SERIAL, PKG, { timeout: 10_000, interval: 0 })

  assert.deepEqual(calls, [FRONT, STACK, FRONT])
})

test('waitInFront: with both lines, the activity on top is the topResumedActivity, whichever comes first', async () => {
  const { adb, calls } = fakeAdb({ [FRONT]: mResumed(SETTINGS, 359) + topResumed(`${PKG}/.Main`) })

  await waitInFront(adb, SERIAL, PKG, { timeout: 10_000, interval: 0 })

  assert.deepEqual(calls, [FRONT])
  const { adb: other } = fakeAdb({
    [FRONT]: mResumed(`${PKG}/.Main`, 848) + topResumed(SETTINGS, 359),
    [STACK]: stackList(SETTINGS_TASK, APP_TASK),
  })
  await assert.rejects(
    waitInFront(other, SERIAL, PKG, { timeout: 30, interval: 5 }),
    notInFront(/com\.android\.settings\/\.Settings was in front/, SETTINGS),
  )
})

test('save: the App data as run-as tars it, and beside it the App version and the time', async () => {
  const { adb, calls } = fakeAdb({ [TAR_C]: tarBytes(), [DUMPSYS]: dumpsys('2.11.0', 1130) })
  // Not there yet: save makes it
  const dir = join(mkdtempSync(join(tmpdir(), 'turtle-')), '.turtle', 'snapshots')
  const files = snapshotFiles(dir, 'logged-in')
  const before = new Date().toISOString()

  const meta = await saveSnapshot(adb, SERIAL, PKG, files)

  assert.deepEqual(files, { tar: join(dir, 'logged-in.tar'), json: join(dir, 'logged-in.json') })
  assert.deepEqual(calls, [TAR_C, DUMPSYS])
  assert.deepEqual(readFileSync(files.tar), tarBytes())
  assert.deepEqual(JSON.parse(readFileSync(files.json, 'utf8')), meta)
  const { savedAt, ...version } = meta
  assert.deepEqual(version, { versionName: '2.11.0', versionCode: 1130 })
  assert.ok(savedAt >= before && savedAt <= new Date().toISOString(), savedAt)
})

test('save: what run-as says when it cannot read the App is DEVICE_NOT_READY, and nothing is written', async () => {
  // exec-out has no exit status: run-as's complaint comes back as the output
  const { adb } = fakeAdb({ [TAR_C]: `run-as: package not debuggable: ${PKG}\n` })
  const files = snapshotFiles(mkdtempSync(join(tmpdir(), 'turtle-')), 'logged-in')

  await assert.rejects(
    saveSnapshot(adb, SERIAL, PKG, files),
    failsWith('DEVICE_NOT_READY', /package not debuggable/),
  )
  assert.deepEqual([existsSync(files.tar), existsSync(files.json)], [false, false])
})

test('save does not overwrite a snapshot: USAGE before it reads the App, and the snapshot stays as it was', async () => {
  const files = saved({
    versionName: '2.10.0',
    versionCode: 1000,
    savedAt: '2026-11-01T05:00:00Z',
  })
  const before = [readFileSync(files.tar), readFileSync(files.json, 'utf8')]
  const { adb, calls } = fakeAdb({ [TAR_C]: tarBytes(), [DUMPSYS]: dumpsys('2.11.0', 1130) })

  await assert.rejects(saveSnapshot(adb, SERIAL, PKG, files), (error) => {
    assert.ok(error instanceof TurtleError)
    assert.equal(error.code, 'USAGE')
    assert.match(error.message, /logged-in/)
    assert.match(String(error.hint), /--force/)
    assert.match(String(error.hint), /\{ force: true \}/)
    return true
  })
  assert.deepEqual(calls, [])
  assert.deepEqual([readFileSync(files.tar), readFileSync(files.json, 'utf8')], before)
})

test('save with force overwrites the snapshot', async () => {
  const files = saved({
    versionName: '2.10.0',
    versionCode: 1000,
    savedAt: '2026-11-01T05:00:00Z',
  })
  const fresh = Buffer.concat([tarBytes(), Buffer.from('fresh')])
  const { adb } = fakeAdb({ [TAR_C]: fresh, [DUMPSYS]: dumpsys('2.11.0', 1130) })

  const meta = await saveSnapshot(adb, SERIAL, PKG, files, { force: true })

  assert.deepEqual(readFileSync(files.tar), fresh)
  assert.deepEqual(JSON.parse(readFileSync(files.json, 'utf8')), meta)
  assert.equal(meta.versionName, '2.11.0')
})

test('restore: App stopped, its data emptied but for lib, the tar unpacked in its place, the copy on the device removed; never pm clear', async () => {
  const files = saved({
    versionName: '2.11.0',
    versionCode: 1130,
    savedAt: '2026-11-09T05:00:00Z',
  })
  const { adb, calls } = fakeAdb({ [DUMPSYS]: dumpsys('2.11.0', 1130) })

  assert.equal(await restoreSnapshot(adb, SERIAL, PKG, files), undefined)

  assert.deepEqual(calls, [DUMPSYS, ...restoreLines(files)])
  assert.ok(!calls.some((line) => line.includes('pm clear')))
})

test('restore: a snapshot of another version of the App is restored all the same, with a warning', async () => {
  const files = saved({
    versionName: '2.10.0',
    versionCode: 1000,
    savedAt: '2026-11-01T05:00:00Z',
  })
  const { adb, calls } = fakeAdb({ [DUMPSYS]: dumpsys('2.11.0', 1130) })

  const warning = await restoreSnapshot(adb, SERIAL, PKG, files)

  assert.match(String(warning), /logged-in.*2\.10\.0 \(1000\).*2\.11\.0 \(1130\)/)
  assert.deepEqual(calls, [DUMPSYS, ...restoreLines(files)])
})

test('restore: a snapshot with no json, saved before turtle kept one, is restored without a word', async () => {
  const files = saved()
  const { adb, calls } = fakeAdb()

  assert.equal(await restoreSnapshot(adb, SERIAL, PKG, files), undefined)
  assert.deepEqual(calls, restoreLines(files))
})

test('restore: a push that fails leaves the App and its data be', async () => {
  const files = saved()
  const { adb, calls } = fakeAdb()
  const failing: typeof adb = async (args) => {
    if (args.includes('push')) throw new TurtleError('DEVICE_NOT_READY', 'adb push: no space left')
    return adb(args)
  }

  await assert.rejects(restoreSnapshot(failing, SERIAL, PKG, files), failsWith('DEVICE_NOT_READY'))
  assert.deepEqual(calls, [])
})

test('restore: a snapshot that is not there is USAGE, before anything happens to the App', async () => {
  const files = snapshotFiles(mkdtempSync(join(tmpdir(), 'turtle-')), 'nope')
  const { adb, calls } = fakeAdb()

  await assert.rejects(restoreSnapshot(adb, SERIAL, PKG, files), failsWith('USAGE', /nope/))
  assert.deepEqual(calls, [])
})

test('grantPermissions: pm grant, one permission at a time', async () => {
  const { adb, calls } = fakeAdb()

  await grantPermissions(adb, SERIAL, PKG, [
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.CAMERA',
  ])

  assert.deepEqual(calls, [
    `-s ${SERIAL} shell pm grant ${PKG} android.permission.POST_NOTIFICATIONS`,
    `-s ${SERIAL} shell pm grant ${PKG} android.permission.CAMERA`,
  ])
})

/** An adb whose device runs its clock `behind` ms after the host's, and logs `logged`: the App's
 *  uid is 10207, and a package whose name starts with the App's has another */
function loggingAdb(behind: number, logged: string) {
  const calls: string[] = []
  const adb: Adb = async (args) => {
    const line = args.join(' ')
    calls.push(line)
    if (line === `-s ${SERIAL} shell pm list packages -U ${PKG}`) {
      return Buffer.from(`package:${PKG}.test uid:10300\npackage:${PKG} uid:10207\n`)
    }
    if (line === `-s ${SERIAL} shell date +%s.%N`) {
      return Buffer.from(`${((Date.now() - behind) / 1000).toFixed(9)}\n`)
    }
    return Buffer.from(line.startsWith(`-s ${SERIAL} logcat `) ? logged : '')
  }
  return { adb, calls }
}

test("appLog: the App's lines of the device's log, by its uid, since a time of the host's in the device's clock", async () => {
  const { adb, calls } = loggingAdb(19_000, '11-09 23:48:55.593 24607 24818 D Tag: one\n')
  const since = Date.now() - 5_000

  const log = await appLog(adb, SERIAL, PKG, since)

  assert.equal(log, '11-09 23:48:55.593 24607 24818 D Tag: one\n')
  const logcat = calls.find((line) => line.includes(' logcat '))!
  const [, from] = /^-s emulator-5556 logcat -d -t (\d+\.\d{3}) --uid=10207$/.exec(logcat) ?? []
  assert.ok(from !== undefined, logcat)
  assert.ok(Math.abs(Number(from) * 1000 - (since - 19_000)) < 200, `${from} for ${since}`)
})

test('appLog keeps the last 1000 lines, nearest the failure', async () => {
  const lines = Array.from({ length: 1500 }, (_, i) => `line ${i}`)
  const { adb } = loggingAdb(0, `${lines.join('\n')}\n`)

  const log = await appLog(adb, SERIAL, PKG, Date.now())

  assert.equal(log, `${lines.slice(500).join('\n')}\n`)
})

const PICKED = `-s ${SERIAL} shell getprop persist.sys.locale`
const IMAGE = `-s ${SERIAL} shell getprop ro.product.locale`

test('deviceLocale: the language a person picked, which the system keeps in persist.sys.locale', async () => {
  const { adb, calls } = fakeAdb({ [PICKED]: 'zh-Hans-CN\n', [IMAGE]: 'en-US\n' })

  assert.equal(await deviceLocale(adb, SERIAL), 'zh-Hans-CN')
  assert.deepEqual(calls, [PICKED])
})

test("deviceLocale: with none picked, persist.sys.locale is empty, and the language is the image's own, ro.product.locale", async () => {
  const { adb, calls } = fakeAdb({ [PICKED]: '\n', [IMAGE]: 'en-US\n' })

  assert.equal(await deviceLocale(adb, SERIAL), 'en-US')
  assert.deepEqual(calls, [PICKED, IMAGE])
})

test("checkLocale: the subtags of the project's locale, case aside, _ read as -, start the device's language, a script counting only where both name one", () => {
  const check = (locale: string, device: string) => () =>
    checkLocale('android-emu', SERIAL, locale, device)
  for (const [locale, device] of [
    ['en', 'en'],
    ['en', 'en-US'],
    ['en', 'en-GB'],
    ['en-US', 'en-US'],
    ['en-us', 'EN_US'],
    ['zh', 'zh-CN'],
    ['zh', 'zh-Hans-CN'],
    ['zh-Hans', 'zh-Hans-CN'],
    // A script, four letters between the language and the region, either way round
    ['zh-CN', 'zh-Hans-CN'],
    ['zh-Hans-CN', 'zh-CN'],
    ['zh-TW', 'zh-Hant-TW'],
    ['zh-Hant-TW', 'zh-TW'],
    ['sr-RS', 'sr-Latn-RS'],
  ]) {
    assert.doesNotThrow(check(locale!, device!), `${locale} on ${device}`)
  }
  for (const [locale, device] of [
    ['en-US', 'en-GB'],
    ['en-US', 'en'],
    // Whole subtags: en is not the start of eng
    ['en', 'eng'],
    ['zh', 'en-US'],
    // The region still counts
    ['zh-CN', 'zh-Hant-TW'],
    ['zh-Hant-TW', 'zh-Hans-CN'],
    // And the script, where both name one: Traditional is not Simplified
    ['zh-Hant', 'zh-Hans-CN'],
    ['sr-Latn', 'sr-Cyrl-RS'],
  ]) {
    assert.throws(
      check(locale!, device!),
      { name: 'TurtleError', code: 'DEVICE_NOT_READY' },
      `${locale} on ${device}`,
    )
  }
})

test('checkLocale: a device in another language is DEVICE_NOT_READY, which says both, that turtle does not change it, and the ways out', () => {
  assert.throws(
    () => checkLocale('android-emu', SERIAL, 'en', 'zh-CN'),
    (error) => {
      assert.ok(error instanceof TurtleError)
      assert.equal(error.code, 'DEVICE_NOT_READY')
      assert.equal(
        error.message,
        `the cases of android-emu are written for en, and ${SERIAL}'s language is zh-CN`,
      )
      assert.match(error.hint ?? '', /^turtle does not change a device's language: /)
      assert.match(error.hint ?? '', new RegExp(`switch ${SERIAL} to en\\b`))
      assert.match(error.hint ?? '', /run the cases written for zh-CN/)
      // The locale itself may be what is wrong
      assert.match(
        error.hint ?? '',
        /if the cases of android-emu are written for zh-CN, set its locale in turtle\.config\.ts to zh-CN$/,
      )
      assert.deepEqual(error.data, {
        project: 'android-emu',
        serial: SERIAL,
        locale: 'en',
        deviceLocale: 'zh-CN',
      })
      return true
    },
  )
})

test("deviceTime reads the device's time zone, its 12 or 24 hours and how far its clock is behind; what it does not say is null, and all of it null is none (iter-2)", async () => {
  const said = fakeAdb({
    '-s emulator-5554 shell getprop persist.sys.timezone': 'Europe/London\n',
    '-s emulator-5554 shell settings get system time_12_24': '24\n',
    '-s emulator-5554 shell date +%s.%N': `${(Date.now() + 2_000) / 1000}\n`,
  })
  const silent = fakeAdb({})

  const time = await deviceTime(said.adb, 'emulator-5554')

  assert.equal(time?.timeZone, 'Europe/London')
  assert.equal(time?.hours, '24')
  // Ahead of this machine: behind by a negative number
  assert.ok(Math.abs(time!.behindMs! + 2_000) < 300)
  assert.equal(await deviceTime(silent.adb, 'emulator-5554'), null)
})

test("appLocale and languageOf: the App's own language, the first it lists, over the device's; none, or a device that cannot say, is the device's (iter-3)", async () => {
  const listing = (said: string | Error) =>
    fakeAdb({
      '-s emulator-5554 shell cmd locale get-app-locales com.example.app': said,
      '-s emulator-5554 shell getprop persist.sys.locale': 'zh-Hans-CN\n',
    }).adb

  assert.equal(
    await appLocale(
      listing('Locales for com.example.app for user 0 are [en-US,fr-FR]\n'),
      'emulator-5554',
      'com.example.app',
    ),
    'en-US',
  )
  assert.equal(
    await appLocale(
      listing('Locales for com.example.app for user 0 are []\n'),
      'emulator-5554',
      'com.example.app',
    ),
    '',
  )
  assert.deepEqual(
    await languageOf(
      listing('Locales for com.example.app for user 0 are [en-US]\n'),
      'emulator-5554',
      'com.example.app',
    ),
    { tag: 'en-US', of: 'app' },
  )
  assert.deepEqual(
    await languageOf(
      listing(new Error('Unknown command: get-app-locales')),
      'emulator-5554',
      'com.example.app',
    ),
    { tag: 'zh-Hans-CN', of: 'system' },
  )
})

test('networkProxy: the proxy of the network the device takes by default, as dumpsys connectivity says it; none on it is empty, and a dump that says no default network cannot tell (iter-3)', async () => {
  const dumped = readFileSync(
    new URL('../fixtures/dumpsys-connectivity.txt', import.meta.url),
    'utf8',
  )
  const of = (dump: string) =>
    networkProxy(
      fakeAdb({ '-s emulator-5554 shell dumpsys connectivity': dump }).adb,
      'emulator-5554',
    )

  // As dumped: the default network the mobile one, the proxy on the Wi-Fi network beside it
  assert.equal(await of(dumped), '')
  assert.equal(
    await of(dumped.replace('Active default network: 106', 'Active default network: 107')),
    '10.0.2.2:8891',
  )
  assert.equal(await of('nothing of the kind'), undefined)
})

test("route: how the device reaches its tunnel, its proxy the global one, else its network's: 10.0.2.2 or this machine's address on the tunnel's port; 127.0.0.1 on a port of tunnel's, the device's own or the project's, through adb reverse to its own, or reverse-lost where adb forwards it nowhere or elsewhere; else other (device-proxy-keep-restore)", async () => {
  const dumped = readFileSync(
    new URL('../fixtures/dumpsys-connectivity.txt', import.meta.url),
    'utf8',
  )
  const OWN = 8893
  const PROJECT = 8891
  const of = (global: string, more: Record<string, string | Error> = {}) =>
    route(
      fakeAdb({ '-s R58M40ABCDE shell settings get global http_proxy': `${global}\n`, ...more })
        .adb,
      'R58M40ABCDE',
      { own: OWN, project: PROJECT, lanIps: ['192.168.1.20'] },
    )
  const reversed = (...lines: string[]) => ({
    '-s R58M40ABCDE reverse --list': lines.map((line) => `UsbFfs ${line}\n`).join(''),
  })

  assert.deepEqual(await of(`10.0.2.2:${OWN}`), {
    global: `10.0.2.2:${OWN}`,
    proxy: `10.0.2.2:${OWN}`,
    where: 'global',
    via: 'emulator',
  })
  assert.equal((await of(`192.168.1.20:${OWN}`)).via, 'lan')
  assert.deepEqual(await of(`127.0.0.1:${OWN}`, reversed(`tcp:${OWN} tcp:${OWN}`)), {
    global: `127.0.0.1:${OWN}`,
    proxy: `127.0.0.1:${OWN}`,
    where: 'global',
    via: 'reverse',
    reverse: OWN,
  })
  // Set up before the device had a tunnel of its own: the project's port, forwarded to its own
  assert.equal(
    (await of(`localhost:${PROJECT}`, reversed('tcp:5037 tcp:5037', `tcp:${PROJECT} tcp:${OWN}`)))
      .via,
    'reverse',
  )
  assert.deepEqual(await of(`127.0.0.1:${PROJECT}`, reversed(`tcp:${PROJECT} tcp:${PROJECT}`)), {
    global: `127.0.0.1:${PROJECT}`,
    proxy: `127.0.0.1:${PROJECT}`,
    where: 'global',
    via: 'reverse-lost',
    reverse: PROJECT,
  })
  assert.deepEqual(await of(`127.0.0.1:${OWN}`), {
    global: `127.0.0.1:${OWN}`,
    proxy: `127.0.0.1:${OWN}`,
    where: 'global',
    via: 'reverse-lost',
    reverse: null,
  })
  const unlisted = { '-s R58M40ABCDE reverse --list': new Error('adb: error: closed') }
  assert.equal((await of(`127.0.0.1:${OWN}`, unlisted)).reverse, null)
  // 127.0.0.1 on a port of no tunnel's, another proxy on this machine say: not tunnel's
  assert.equal((await of('127.0.0.1:8888', reversed('tcp:8888 tcp:8888'))).via, 'other')
  // Whatever its port, one adb forwards to the device's tunnel reaches it
  assert.equal((await of('127.0.0.1:8888', reversed(`tcp:8888 tcp:${OWN}`))).via, 'reverse')
  assert.equal((await of(`10.0.2.2:${PROJECT}`)).via, 'other')

  // None for the whole device: its network's, which a phone has on its Wi-Fi network
  const network = (proxy: string) =>
    dumped
      .replace('Active default network: 106', 'Active default network: 107')
      .replace('10.0.2.2] 8891', proxy)
  const dumpsys = '-s R58M40ABCDE shell dumpsys connectivity'
  assert.deepEqual(
    await of('null', {
      [dumpsys]: network(`127.0.0.1] ${OWN}`),
      ...reversed(`tcp:${OWN} tcp:${OWN}`),
    }),
    { global: 'null', proxy: `127.0.0.1:${OWN}`, where: 'network', via: 'reverse', reverse: OWN },
  )
  assert.deepEqual(await of(':0', { [dumpsys]: dumped }), {
    global: ':0',
    proxy: '',
    where: 'none',
    via: 'other',
  })
  assert.deepEqual(await of('', { [dumpsys]: 'nothing of the kind' }), {
    global: '',
    proxy: undefined,
    where: 'none',
    via: 'other',
  })
})

test("density: pixels a dp, wm density's override where one is set, else its physical density, over 160; a device that says neither is DEVICE_NOT_READY (iter-3)", async () => {
  const of = (said: string) =>
    density(fakeAdb({ '-s emulator-5554 shell wm density': said }).adb, 'emulator-5554')

  assert.equal(await of('Physical density: 420\n'), 2.625)
  assert.equal(await of('Physical density: 420\nOverride density: 480\n'), 3)
  await assert.rejects(of(''), { code: 'DEVICE_NOT_READY' })
})
