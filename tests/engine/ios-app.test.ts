// What turtle does to the App on an iOS simulator (ios-app-snapshot), on the fake simulator of
// tests/support/fake-simulator.ts.
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  appRunning,
  appVersion,
  bootedSimulators,
  ExecFailed,
  exec as realExec,
  type Front,
  grantServices,
  groupsOf,
  iosSnapshotFiles,
  launch,
  restoreSnapshot,
  saveSnapshot,
  sectionText,
  waitInFront,
} from '../../src/engine/ios-app.ts'
import { TurtleError } from '../../src/errors.ts'
import {
  APP,
  ENTITLEMENTS,
  fakeExec,
  FLUSH,
  GROUP,
  items,
  OTHER,
  otoolSection,
  simulator,
  sql,
  UDID,
  withKeychain,
} from '../support/fake-simulator.ts'

test('sectionText() reads the section otool writes, and groupsOf() the keychain groups in it: the ones the App names, its App identifier and its App groups, once each', () => {
  const text = sectionText(otoolSection(ENTITLEMENTS))

  assert.equal(text, ENTITLEMENTS)
  assert.deepEqual(groupsOf(text), [GROUP, 'ABCDE12345.shared', 'group.com.example.app'])
  // A build with no such section: otool writes its heading alone
  assert.deepEqual(groupsOf(sectionText('/p/Example.app/Example:\n')), [])
})

test("saveSnapshot() saves the App's data container as a tar and the rows of its keychain groups as SQL, the App left running, after cfprefsd writes what it holds; the json says the version and the simulator", async () => {
  const sim = await withKeychain()
  const dir = mkdtempSync(join(tmpdir(), 'turtle-snapshots-'))
  const files = iosSnapshotFiles(dir, 'logged-in')
  const { exec, lines } = fakeExec(sim)

  const meta = await saveSnapshot(exec, UDID, APP, files)

  assert.deepEqual(files, {
    tar: join(dir, 'ios', 'logged-in.tar'),
    json: join(dir, 'ios', 'logged-in.json'),
    keychain: join(dir, 'ios', 'logged-in.keychain.sql'),
  })
  // cfprefsd's before the tar; nothing stops the App
  assert.ok(lines.indexOf(FLUSH(UDID)) < lines.indexOf(`tar -c`), lines.join('\n'))
  assert.ok(!lines.some((line) => / (terminate|launch) /.test(line)), lines.join('\n'))
  const listed = await realExec('tar', ['-t', '-f', files.tar])
  assert.match(listed, /Documents\/token\.txt/)
  assert.match(listed, /Library\/Preferences\/com\.example\.app\.plist/)
  const saved = readFileSync(files.keychain, 'utf8')
  assert.match(
    saved,
    /INSERT INTO genp\("desc",acct,data,agrp\) VALUES\(NULL,'token',X'0101','ABCDE12345\.com\.example\.app'\);/,
  )
  assert.match(saved, /INSERT INTO inet/)
  assert.doesNotMatch(saved, /OTHER|rowid/)
  assert.deepEqual(JSON.parse(readFileSync(files.json, 'utf8')), meta)
  assert.deepEqual(
    { ...meta, savedAt: '' },
    {
      platform: 'ios',
      versionName: '2.11.0',
      versionCode: '1130',
      savedAt: '',
      device: UDID,
      keychain: { groups: [GROUP, 'ABCDE12345.shared', 'group.com.example.app'], items: 2 },
    },
  )
  assert.deepEqual(readdirSync(join(dir, 'ios')).sort(), [
    'logged-in.json',
    'logged-in.keychain.sql',
    'logged-in.tar',
  ])
})

test('saveSnapshot() over a snapshot of that name is USAGE, unless given { force: true }', async () => {
  const sim = await withKeychain()
  const dir = mkdtempSync(join(tmpdir(), 'turtle-snapshots-'))
  const files = iosSnapshotFiles(dir, 'logged-in')
  mkdirSync(join(dir, 'ios'))
  writeFileSync(files.tar, 'before')
  const { exec, lines } = fakeExec(sim)

  await assert.rejects(saveSnapshot(exec, UDID, APP, files), (error) => {
    assert.ok(error instanceof TurtleError)
    assert.equal(error.code, 'USAGE')
    assert.match(error.hint ?? '', /turtle snapshot save logged-in --force/)
    return true
  })
  assert.deepEqual([readFileSync(files.tar, 'utf8'), lines], ['before', []])

  await saveSnapshot(exec, UDID, APP, files, { force: true })
  assert.notEqual(readFileSync(files.tar, 'utf8'), 'before')
})

test("restoreSnapshot() on the simulator it was saved on puts back the container as it was, what came since gone, and the rows of the App's keychain groups, the other Apps' left be: cfprefsd writes what it holds first", async () => {
  const sim = await withKeychain()
  const files = iosSnapshotFiles(mkdtempSync(join(tmpdir(), 'turtle-snapshots-')), 'logged-in')
  await saveSnapshot(fakeExec(sim).exec, UDID, APP, files)
  const before = await items(sim.db)
  // What the case did since: logged out, wrote a file, changed its item and added one
  writeFileSync(join(sim.data, 'Documents', 'token.txt'), 'logged-out')
  writeFileSync(join(sim.data, 'Documents', 'later.txt'), 'later')
  await sql(
    sim.db,
    [
      `UPDATE genp SET data = X'0909' WHERE agrp = '${GROUP}';`,
      `INSERT INTO keys(acct, data, agrp) VALUES ('key', X'0404', '${GROUP}');`,
      `INSERT INTO genp(acct, data, agrp) VALUES ('more', X'0505', 'OTHER.com.example.other');`,
    ].join('\n'),
  )
  const { exec, lines } = fakeExec(sim)

  const warnings = await restoreSnapshot(exec, UDID, APP, files)

  assert.deepEqual(warnings, [])
  assert.ok(lines.indexOf(FLUSH(UDID)) < lines.indexOf('tar -x'), lines.join('\n'))
  assert.equal(readFileSync(join(sim.data, 'Documents', 'token.txt'), 'utf8'), 'logged-in')
  assert.equal(existsSync(join(sim.data, 'Documents', 'later.txt')), false)
  assert.equal(
    readFileSync(join(sim.data, 'Library', 'Preferences', `${APP}.plist`), 'utf8'),
    'prefs',
  )
  assert.deepEqual(
    await items(sim.db),
    [...before, 'genp|OTHER.com.example.other|more|0505'].sort(),
  )
})

test("restoreSnapshot() on another simulator than the one it was saved on puts back the container, takes the rows of the App's keychain groups out and puts none in, which open on that simulator alone, and says so", async () => {
  const sim = await withKeychain()
  const files = iosSnapshotFiles(mkdtempSync(join(tmpdir(), 'turtle-snapshots-')), 'logged-in')
  await saveSnapshot(fakeExec(sim).exec, OTHER, APP, files)
  writeFileSync(join(sim.data, 'Documents', 'token.txt'), 'logged-out')

  const warnings = await restoreSnapshot(fakeExec(sim).exec, UDID, APP, files)

  assert.equal(readFileSync(join(sim.data, 'Documents', 'token.txt'), 'utf8'), 'logged-in')
  assert.deepEqual(await items(sim.db), ['genp|OTHER.com.example.other|token|0303'])
  assert.equal(warnings.length, 1)
  assert.match(
    warnings[0]!,
    new RegExp(
      `^snapshot logged-in was saved on simulator ${OTHER}, and its keychain items, 2, open on that simulator alone: ${APP} starts on ${UDID} with no keychain items`,
    ),
  )
})

test('restoreSnapshot() of a snapshot saved from another version of the App says so, and puts it back all the same', async () => {
  const sim = await withKeychain()
  const files = iosSnapshotFiles(mkdtempSync(join(tmpdir(), 'turtle-snapshots-')), 'logged-in')
  await saveSnapshot(fakeExec(sim).exec, UDID, APP, files)
  const meta = JSON.parse(readFileSync(files.json, 'utf8'))
  writeFileSync(files.json, JSON.stringify({ ...meta, versionName: '2.10.0', versionCode: '1000' }))

  const warnings = await restoreSnapshot(fakeExec(sim).exec, UDID, APP, files)

  assert.deepEqual(warnings, [
    `snapshot logged-in was saved from ${APP} 2.10.0 (1000), and the simulator has 2.11.0 (1130)`,
  ])
})

test('an App with no keychain groups, a build with no entitlements, has its container saved and put back, and the keychain is not read', async () => {
  const sim = simulator()
  const files = iosSnapshotFiles(mkdtempSync(join(tmpdir(), 'turtle-snapshots-')), 'fresh')
  const none = {
    [`xcrun otool -X -arch ${process.arch === 'arm64' ? 'arm64' : 'x86_64'} -s __TEXT __entitlements ${join(sim.app, 'Example')}`]: `${sim.app}/Example:\n`,
  }
  const saving = fakeExec(sim, none)

  const meta = await saveSnapshot(saving.exec, UDID, APP, files)
  writeFileSync(join(sim.data, 'Documents', 'token.txt'), 'logged-out')
  const restoring = fakeExec(sim, none)
  await restoreSnapshot(restoring.exec, UDID, APP, files)

  assert.deepEqual(meta.keychain, { groups: [], items: 0 })
  assert.equal(readFileSync(files.keychain, 'utf8'), '')
  assert.equal(readFileSync(join(sim.data, 'Documents', 'token.txt'), 'utf8'), 'logged-in')
  assert.ok(![...saving.lines, ...restoring.lines].some((line) => line.startsWith('sqlite3')))
})

test('an App not installed is DEVICE_NOT_READY that says so, where simctl says "No such file or directory" of its container, or exits 4 as it launches it', async () => {
  const sim = simulator()
  const gone = new ExecFailed(
    `xcrun simctl get_app_container ${UDID} ${APP} data`,
    2,
    'An error was encountered processing the command (domain=NSPOSIXErrorDomain, code=2):\nThe operation couldn’t be completed. No such file or directory\nNo such file or directory',
  )
  const notThere = new ExecFailed(
    `xcrun simctl launch ${UDID} ${APP}`,
    4,
    `An error was encountered processing the command (domain=FBSOpenApplicationServiceErrorDomain, code=4):\nSimulator device failed to launch ${APP}.`,
  )
  const { exec } = fakeExec(sim, {
    [`xcrun simctl get_app_container ${UDID} ${APP} data`]: gone,
    [`xcrun simctl get_app_container ${UDID} ${APP} app`]: gone,
    [`xcrun simctl launch ${UDID} ${APP}`]: notThere,
  })
  const files = iosSnapshotFiles(mkdtempSync(join(tmpdir(), 'turtle-snapshots-')), 'fresh')

  for (const call of [
    () => saveSnapshot(exec, UDID, APP, files),
    () => appVersion(exec, UDID, APP),
    () => launch(exec, UDID, APP),
    () => grantServices(exec, UDID, APP, ['location']),
  ]) {
    await assert.rejects(call(), (error) => {
      assert.ok(error instanceof TurtleError)
      assert.equal(error.code, 'DEVICE_NOT_READY')
      assert.equal(error.message, `the App ${APP} is not installed on device ${UDID}`)
      assert.match(error.hint ?? '', new RegExp(`xcrun simctl install ${UDID}`))
      return true
    })
  }
  assert.equal(existsSync(files.tar), false)
})

test('launch() is simctl launch; any other failure of it is DEVICE_NOT_READY with what simctl said', async () => {
  const sim = simulator()
  const denied = 'The request was denied by service delegate (SBMainWorkspace).'
  const { exec, lines } = fakeExec(sim)

  await launch(exec, UDID, APP)
  assert.deepEqual(lines, [`xcrun simctl launch ${UDID} ${APP}`])

  const refused = fakeExec(sim, {
    [`xcrun simctl launch ${UDID} ${APP}`]: new ExecFailed('', 1, denied),
  })
  await assert.rejects(launch(refused.exec, UDID, APP), (error) => {
    assert.ok(error instanceof TurtleError)
    assert.equal(error.code, 'DEVICE_NOT_READY')
    assert.equal(error.message, `simctl could not launch ${APP} on simulator ${UDID}: ${denied}`)
    return true
  })
})

const HOME = {
  bundleId: 'com.apple.springboard',
  activity: 'WidgetRenderer.SecureHostingController',
}
const ALERT = { bundleId: 'com.apple.springboard', activity: '_SBAlertController' }
const running = async () => true

test('waitInFront() returns once the App is in front; a read that fails is not yet; not in front in time is DEVICE_NOT_READY that names what was', async () => {
  const reads = [HOME, new Error('could not determine foreground app'), { bundleId: APP }]
  let n = 0
  await waitInFront(
    async () => {
      const read = reads[n++]
      if (read instanceof Error) throw read
      return read!
    },
    APP,
    { running, interval: 0 },
  )
  assert.equal(n, 3)

  const failing = async () => {
    throw new Error('could not determine foreground app')
  }
  for (const [front, said] of [
    [
      async () => HOME,
      ': com.apple.springboard (WidgetRenderer.SecureHostingController) was in front',
    ],
    [failing, ', and turtle could not tell what was in front: could not determine foreground app'],
  ] as const) {
    await assert.rejects(
      waitInFront(front, APP, { running, timeout: 20, interval: 5 }),
      (error) => {
        assert.ok(error instanceof TurtleError)
        assert.equal(error.code, 'DEVICE_NOT_READY')
        assert.equal(error.message, `${APP} did not come to the foreground in 0.02 s${said}`)
        return true
      },
    )
  }
})

test("waitInFront() where no read came back fails as the last read did, where that says what is wrong, as turtle's DEVICE_NOT_READY for mobilecli's agent does, and not as an App not in front (ios-real-device)", async () => {
  const notReady = new TurtleError(
    'DEVICE_NOT_READY',
    "mobilecli's agent on device 00008101-0000000000000001 did not get ready: timed out waiting for DeviceKit agent to be ready",
  )
  let n = 0
  const front = async (): Promise<Front> => {
    n += 1
    throw notReady
  }

  await assert.rejects(waitInFront(front, APP, { running, timeout: 20, interval: 5 }), (error) => {
    assert.equal(error, notReady)
    return true
  })
  assert.ok(n > 1)
})

test("waitInFront() takes SpringBoard's alert in front, with the App running, for the App in front: the alert it asked for before it was stopped, a permission's, stays up over it as it launches again, and an interrupt closes it, as Android's prompt in the App's task. With the App not running, it is not", async () => {
  let asked = 0
  await waitInFront(async () => ALERT, APP, {
    running: async () => {
      asked += 1
      return true
    },
    interval: 0,
  })
  assert.equal(asked, 1)

  await assert.rejects(
    waitInFront(async () => ALERT, APP, { running: async () => false, timeout: 20, interval: 5 }),
    /com\.apple\.springboard \(_SBAlertController\) was in front$/,
  )
})

test("appRunning() is whether launchd on the simulator runs the App's process, by its UIKitApplication label", async () => {
  const list = [
    'PID\tStatus\tLabel',
    '82610\t0\tUIKitApplication:com.mobilenext.devicekit-iosUITests.xctrunner[669b][rb-legacy]',
    `88296\t0\tUIKitApplication:${APP}[d4b8][rb-legacy]`,
    `-\t0\tUIKitApplication:${APP}.widget[aa01][rb-legacy]`,
    '',
  ].join('\n')
  const stopped = list.replace(
    `88296\t0\tUIKitApplication:${APP}[`,
    `-\t0\tUIKitApplication:${APP}[`,
  )
  const launchctl = `xcrun simctl spawn ${UDID} launchctl list`

  assert.equal(await appRunning(fakeExec(simulator(), { [launchctl]: list }).exec, UDID, APP), true)
  assert.equal(
    await appRunning(fakeExec(simulator(), { [launchctl]: stopped }).exec, UDID, APP),
    false,
  )
  assert.equal(
    await appRunning(fakeExec(simulator(), { [launchctl]: list }).exec, UDID, 'com.example'),
    false,
  )
})

test("appVersion() is the bundle's CFBundleShortVersionString and CFBundleVersion, as written, and when it was installed", async () => {
  const sim = simulator()

  const version = await appVersion(fakeExec(sim).exec, UDID, APP)

  assert.deepEqual(
    { ...version, installedAt: '' },
    {
      versionName: '2.11.0',
      versionCode: '1130',
      installedAt: '',
    },
  )
  assert.match(version.installedAt, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/)
})

test('grantServices() grants each service with simctl privacy, once it finds the App installed', async () => {
  const { exec, lines } = fakeExec(simulator())

  await grantServices(exec, UDID, APP, ['location', 'photos'])

  assert.deepEqual(lines, [
    `xcrun simctl get_app_container ${UDID} ${APP} app`,
    `xcrun simctl privacy ${UDID} grant location ${APP}`,
    `xcrun simctl privacy ${UDID} grant photos ${APP}`,
  ])
})

test('bootedSimulators() lists the udids simctl lists booted', async () => {
  const list = JSON.stringify({
    devices: {
      'com.apple.CoreSimulator.SimRuntime.iOS-18-3': [
        { udid: UDID, state: 'Booted', name: 'iPhone 16' },
      ],
      'com.apple.CoreSimulator.SimRuntime.iOS-26-3': [
        { udid: OTHER, state: 'Booted', name: 'iPhone 16' },
      ],
    },
  })
  const { exec } = fakeExec(simulator(), { 'xcrun simctl list devices booted --json': list })

  assert.deepEqual(await bootedSimulators(exec), [UDID, OTHER])
})
