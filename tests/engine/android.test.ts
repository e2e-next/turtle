// What turtle does with adb, on a fake adb: which serial a mobilecli id is, the command lines that
// save an App's data, put it back and grant it permissions, and the device's language and whether a
// project's cases are written for it. Nothing here reaches a device.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  type Adb,
  appLog,
  checkLocale,
  deviceLocale,
  grantPermissions,
  restoreSnapshot,
  saveSnapshot,
  serialOf,
  type SnapshotFiles,
  snapshotFiles,
} from '../../src/engine/android.ts'
import { TurtleError } from '../../src/errors.ts'
import { avdName, devices, dumpsys, fakeAdb, tarBytes } from '../support/fake-adb.ts'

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

test("checkLocale: the subtags of the project's locale, case aside and _ read as -, start the device's language", () => {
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
  ]) {
    assert.doesNotThrow(check(locale!, device!), `${locale} on ${device}`)
  }
  for (const [locale, device] of [
    ['en-US', 'en-GB'],
    ['en-US', 'en'],
    // Whole subtags: en is not the start of eng
    ['en', 'eng'],
    ['zh', 'en-US'],
    // Nothing smarter: a script between the language and the region is a subtag like any
    ['zh-CN', 'zh-Hans-CN'],
  ]) {
    assert.throws(
      check(locale!, device!),
      { name: 'TurtleError', code: 'DEVICE_NOT_READY' },
      `${locale} on ${device}`,
    )
  }
})

test('checkLocale: a device in another language is DEVICE_NOT_READY, which says both, and that turtle does not change it', () => {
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
