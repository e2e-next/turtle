// What turtle does to the App on a real iPhone (ios-real-device), on the fake one of
// tests/support/fake-iphone.ts, which answers as devicectl did.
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
  CONTAINER_METADATA,
  ExecFailed,
  exec as realExec,
  iosSnapshotFiles,
  restoreSnapshot as restoreOnSimulator,
  saveSnapshot as saveOffSimulator,
} from '../../src/engine/ios-app.ts'
import {
  appRunning,
  appVersion,
  connectedPhones,
  launch,
  restoreSnapshot,
  saveSnapshot,
  terminate,
} from '../../src/engine/ios-device.ts'
import { TurtleError } from '../../src/errors.ts'
import {
  APP,
  type DevicectlError,
  devicectlFailed,
  iphone,
  PHONE,
  phoneExec,
} from '../support/fake-iphone.ts'
import { fakeExec, UDID, withKeychain } from '../support/fake-simulator.ts'

const filesOf = (name: string) =>
  iosSnapshotFiles(mkdtempSync(join(tmpdir(), 'turtle-snapshots-')), name)
/** No wait for cfprefsd, which the fake phone has none of */
const now = { settle: 0 }

async function failure(work: Promise<unknown>): Promise<TurtleError> {
  return work.then(
    () => assert.fail('it went through'),
    (error: unknown) => {
      assert.ok(error instanceof TurtleError, String(error))
      return error
    },
  )
}

test("launch() is devicectl's, the App's id and its arguments after --, its environment as JSON; terminate() kills its own process, not its extension's, and waits for its end; appRunning() is whether it runs", async () => {
  const phone = iphone()
  const { exec, lines } = phoneExec(phone)

  assert.equal(await appRunning(exec, PHONE, APP), true)
  lines.length = 0
  await terminate(exec, PHONE, APP)
  assert.equal(
    lines.at(-1),
    `device process terminate --device ${PHONE} --pid 4321 --kill --wait-timeout 10`,
  )
  assert.equal(await appRunning(exec, PHONE, APP), false)
  // Not running: nothing to stop
  lines.length = 0
  await terminate(exec, PHONE, APP)
  assert.ok(!lines.some((line) => line.includes(' terminate ')), lines.join('\n'))

  lines.length = 0
  await launch(exec, PHONE, APP)
  await launch(exec, PHONE, APP, {
    arguments: ['-AppleLanguages', '(fr)'],
    environment: { TZ: 'Asia/Tokyo' },
  })
  assert.deepEqual(lines, [
    `device process launch --device ${PHONE} -- ${APP}`,
    `device process launch --device ${PHONE} --environment-variables {"TZ":"Asia/Tokyo"} -- ${APP} -AppleLanguages (fr)`,
  ])
})

test('terminate() of a process that ends before the signal reaches it is done', async () => {
  const phone = iphone()
  const { exec } = phoneExec(phone)

  await terminate(
    async (file, args, input) => {
      if (args.includes('terminate')) phone.pid = undefined
      return exec(file, args, input)
    },
    PHONE,
    APP,
  )

  assert.equal(phone.pid, undefined)
})

test('appVersion() is the version devicectl lists, with no time of its install, which it does not say', async () => {
  assert.deepEqual(await appVersion(phoneExec(iphone()).exec, PHONE, APP), {
    versionName: '2.11.0',
    versionCode: '1130',
    installedAt: '',
  })
})

test('an App not on the iPhone is DEVICE_NOT_READY that says how to install it, whatever is asked of it; it does not run', async () => {
  const { exec } = phoneExec(iphone({ installed: false, running: false }))
  const files = filesOf('fresh')

  for (const call of [
    () => launch(exec, PHONE, APP),
    () => appVersion(exec, PHONE, APP),
    () => saveSnapshot(exec, PHONE, APP, files, now),
  ]) {
    const error = await failure(call())
    assert.equal(error.code, 'DEVICE_NOT_READY')
    assert.equal(error.message, `the App ${APP} is not installed on device ${PHONE}`)
    assert.match(error.hint ?? '', new RegExp(`devicectl device install app --device ${PHONE}`))
  }
  assert.equal(await appRunning(exec, PHONE, APP), false)
  assert.equal(existsSync(files.tar), false)
})

test('devicectl that fails is DEVICE_NOT_READY with the reason its JSON gives, the first of the errors it nests, else the description, and their codes; one that wrote no JSON, with what it said', async () => {
  const refused: DevicectlError = {
    domain: 'com.apple.dt.CoreDeviceError',
    code: 10002,
    description: 'The application failed to launch.',
    under: {
      domain: 'FBSOpenApplicationServiceErrorDomain',
      code: 1,
      description: `The request to open "${APP}" failed.`,
      reason: 'The request was denied by service delegate (SBMainWorkspace).',
    },
  }
  const line = `device process launch --device ${PHONE} -- ${APP}`
  const said = async (answer: ExecFailed) =>
    failure(launch(phoneExec(iphone(), { [line]: answer }).exec, PHONE, APP))

  const denied = await said(devicectlFailed(refused))
  assert.equal(denied.code, 'DEVICE_NOT_READY')
  assert.equal(
    denied.message,
    `devicectl could not launch ${APP} on device ${PHONE}: The request was denied by service delegate (SBMainWorkspace).`,
  )
  assert.deepEqual((denied.data as { codes: object[] }).codes, [
    { domain: 'com.apple.dt.CoreDeviceError', code: 10002 },
    { domain: 'FBSOpenApplicationServiceErrorDomain', code: 1 },
  ])

  const gone = await failure(appRunning(phoneExec(iphone()).exec, '00008101-0000000000000BAD', APP))
  assert.match(
    gone.message,
    /: The specified device was not found\. \(Name: 00008101-0000000000000BAD\)$/,
  )
  assert.match(gone.hint ?? '', /on its cable and unlocked/)

  const none = await said(
    new ExecFailed('xcrun devicectl', 72, 'xcrun: error: unable to find utility "devicectl"'),
  )
  assert.match(none.message, /: xcrun: error: unable to find utility "devicectl"$/)
})

test("saveSnapshot() saves the App's data container as a simulator's snapshot is, the App left running, with no keychain items: no command reads a real iPhone's; restoreSnapshot() puts it back whole, what came since gone", async () => {
  const phone = iphone()
  const files = filesOf('logged-in')
  const { exec, lines } = phoneExec(phone)

  const meta = await saveSnapshot(exec, PHONE, APP, files, now)

  assert.ok(!lines.some((line) => line.includes(' process ')), lines.join('\n'))
  const listed = await realExec('tar', ['-t', '-f', files.tar])
  assert.match(listed, /^\.\/Documents\/token\.txt$/m)
  assert.deepEqual(JSON.parse(readFileSync(files.json, 'utf8')), meta)
  assert.deepEqual(
    { ...meta, savedAt: '' },
    {
      platform: 'ios',
      versionName: '2.11.0',
      versionCode: '1130',
      savedAt: '',
      device: PHONE,
      keychain: { groups: [], items: 0 },
    },
  )
  assert.equal(readFileSync(files.keychain, 'utf8'), '')

  writeFileSync(join(phone.data, 'Documents', 'token.txt'), 'logged-out')
  writeFileSync(join(phone.data, 'Documents', 'later.txt'), 'later')
  assert.deepEqual(await restoreSnapshot(exec, PHONE, APP, files), [])

  assert.deepEqual(readdirSync(join(phone.data, 'Documents')), ['token.txt'])
  assert.equal(readFileSync(join(phone.data, 'Documents', 'token.txt'), 'utf8'), 'logged-in')
})

test('saveSnapshot() first waits for what the App wrote to its UserDefaults just before, which iOS holds up to 10 s: what comes meanwhile is in the snapshot', async () => {
  const phone = iphone()
  const files = filesOf('logged-in')
  setTimeout(() => writeFileSync(join(phone.data, 'Documents', 'token.txt'), 'just-in'), 20)

  await saveSnapshot(phoneExec(phone).exec, PHONE, APP, files, { settle: 100 })

  assert.equal(
    await realExec('tar', ['-x', '-O', '-f', files.tar, './Documents/token.txt']),
    'just-in',
  )
})

test('saveSnapshot() over a snapshot of that name is USAGE, unless given { force: true }, and reaches no phone', async () => {
  const files = filesOf('logged-in')
  mkdirSync(join(files.tar, '..'))
  writeFileSync(files.tar, 'before')
  const { exec, lines } = phoneExec(iphone())

  const error = await failure(saveSnapshot(exec, PHONE, APP, files, now))
  assert.equal(error.code, 'USAGE')
  assert.match(error.hint ?? '', /turtle snapshot save logged-in --force/)
  assert.deepEqual([readFileSync(files.tar, 'utf8'), lines], ['before', []])

  await saveSnapshot(exec, PHONE, APP, files, { ...now, force: true })
  assert.notEqual(readFileSync(files.tar, 'utf8'), 'before')
})

test("the data of a build not signed for development is out of this Mac's reach, as devicectl says: saving it and putting it back are DEVICE_NOT_READY that says what build to install", async () => {
  const files = filesOf('logged-in')
  await saveSnapshot(phoneExec(iphone()).exec, PHONE, APP, files, now)
  const { exec, lines } = phoneExec(iphone({ accessible: false }))

  for (const call of [
    () => saveSnapshot(exec, PHONE, APP, files, { ...now, force: true }),
    () => restoreSnapshot(exec, PHONE, APP, files),
  ]) {
    const error = await failure(call())
    assert.equal(error.code, 'DEVICE_NOT_READY')
    assert.match(error.message, /cannot be reached from this Mac$/)
    assert.match(error.hint ?? '', /signed for development/)
  }
  assert.ok(!lines.some((line) => line.startsWith('device copy ')), lines.join('\n'))
})

test("a simulator's snapshot is put back on an iPhone, but for its keychain items, which is said, as is another version, and for the simulator's own record of the container", async () => {
  const sim = await withKeychain()
  writeFileSync(join(sim.data, CONTAINER_METADATA), "the simulator's")
  writeFileSync(join(sim.data, 'Documents', 'token.txt'), "the simulator's")
  const files = filesOf('logged-in')
  await saveOffSimulator(fakeExec(sim).exec, UDID, APP, files)
  const meta = JSON.parse(readFileSync(files.json, 'utf8'))
  writeFileSync(files.json, JSON.stringify({ ...meta, versionName: '2.10.0', versionCode: '1000' }))
  const phone = iphone()

  const warnings = await restoreSnapshot(phoneExec(phone).exec, PHONE, APP, files)

  assert.equal(readFileSync(join(phone.data, 'Documents', 'token.txt'), 'utf8'), "the simulator's")
  assert.equal(existsSync(join(phone.data, CONTAINER_METADATA)), false)
  assert.deepEqual(warnings, [
    `snapshot logged-in was saved from ${APP} 2.10.0 (1000), and the iPhone has 2.11.0 (1130)`,
    `snapshot logged-in was saved on simulator ${UDID}, and its keychain items, 2, open on that simulator alone: ${APP} starts on ${PHONE} with the keychain items it had, the rest of its data put back`,
  ])
})

test("an iPhone's snapshot is put back on a simulator, which keeps its own record of the container, as the iPhone's has none", async () => {
  const files = filesOf('logged-in')
  const phone = iphone()
  writeFileSync(join(phone.data, 'Documents', 'token.txt'), "the phone's")
  await saveSnapshot(phoneExec(phone).exec, PHONE, APP, files, now)
  const sim = await withKeychain()
  writeFileSync(join(sim.data, CONTAINER_METADATA), "the simulator's")
  writeFileSync(join(sim.data, 'Documents', 'later.txt'), 'later')

  assert.deepEqual(await restoreOnSimulator(fakeExec(sim).exec, UDID, APP, files), [])

  assert.deepEqual(readdirSync(join(sim.data, 'Documents')), ['token.txt'])
  assert.equal(readFileSync(join(sim.data, 'Documents', 'token.txt'), 'utf8'), "the phone's")
  assert.equal(readFileSync(join(sim.data, CONTAINER_METADATA), 'utf8'), "the simulator's")
})

test('connectedPhones() are the iPhones on a cable: not a simulator, nor one paired over Wi-Fi, nor an iPad', async () => {
  const device = (
    udid: string,
    transportType: string,
    reality = 'physical',
    deviceType = 'iPhone',
  ) => ({
    connectionProperties: { pairingState: 'paired', transportType },
    hardwareProperties: { deviceType, platform: 'iOS', reality, udid },
  })
  const { exec } = phoneExec(iphone(), {
    'list devices': {
      devices: [
        device(PHONE, 'wired'),
        device('00008101-000000000000002E', 'localNetwork'),
        device('00008103-000000000000003E', 'wired', 'physical', 'iPad'),
        device(UDID, 'sameMachine', 'simulated'),
        { hardwareProperties: { deviceType: 'appleWatch' } },
      ],
    },
  })

  assert.deepEqual(await connectedPhones(exec), [PHONE])
})
