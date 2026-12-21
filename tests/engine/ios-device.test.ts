// What turtle does to the App on a real iPhone (ios-real-device), on the fake one of
// tests/support/fake-iphone.ts, which answers as devicectl did.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { dirname, join } from 'node:path'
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
  agentTrouble,
  appRunning,
  appRuns,
  appVersion,
  buildAt,
  connectedPhones,
  expiryOf,
  launch,
  phoneProblem,
  restoreSnapshot,
  saveSnapshot,
  terminate,
} from '../../src/engine/ios-device.ts'
import { TurtleError } from '../../src/errors.ts'
import { theMobilecli } from '../../src/engine/mobilewright.ts'
import {
  AGENT,
  APP,
  BUNDLE,
  buildOf,
  type DevicectlError,
  devicectlFailed,
  iphone,
  NOT_INSTALLED,
  PHONE,
  phoneExec,
  profileOf,
} from '../support/fake-iphone.ts'
import { fakeExec, UDID, withKeychain } from '../support/fake-simulator.ts'
import { tempDir } from '../support/temp.ts'

const filesOf = (name: string) => iosSnapshotFiles(tempDir('turtle-snapshots-'), name)
/** The build of the App appPath names, as turtle reads it */
const build = (path: string = buildOf()) => buildAt(phoneExec(iphone()).exec, path, APP)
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

test("appRuns() is one call of devicectl where this process has listed the App, as a run's has, and goes by the whole path of the App's bundle: another App with the same executable's name, its build for another server say, running is not it", async () => {
  const phone = iphone({ running: false })
  const { exec, lines } = phoneExec(phone)
  const other =
    'file:///private/var/containers/Bundle/Application/3D4E5F60-0000-4000-8000-000000000009/Example.app/'
  const both: typeof exec = async (file, args, input) => {
    const said = await exec(file, args, input)
    if (!args.includes('processes')) return said
    const answer = JSON.parse(said) as { result: { runningProcesses: object[] } }
    answer.result.runningProcesses.push({ executable: `${other}Example`, processIdentifier: 5000 })
    return JSON.stringify(answer)
  }
  await appVersion(both, PHONE, APP)

  lines.length = 0
  assert.equal(await appRuns(both, PHONE, APP), false)
  assert.deepEqual(
    lines.map((line) => line.split(' ', 3).join(' ')),
    ['device info processes'],
  )
  phone.pid = 4321
  assert.equal(await appRuns(both, PHONE, APP), true)
})

test('appRuns() after restoreSnapshot() goes by where the install put the App: iOS gives the bundle another path at each install, and the one listed before has no process any more (I1 of the third review)', async () => {
  const phone = iphone({ running: false })
  const { exec } = phoneExec(phone)
  const moved = BUNDLE.replace('-000000000001/', '-000000000002/')
  let installed = false
  // Once installed again, the App is at the other path: asked for by it, the fake answers by its
  // own, and what it says has the other path
  const moving: typeof exec = async (file, args, input) => {
    const asked = installed ? args.map((arg) => arg.replaceAll(moved, BUNDLE)) : args
    const said = await exec(file, asked, input)
    if (args.includes('install')) installed = true
    return installed ? said.replaceAll(BUNDLE, moved) : said
  }
  const files = filesOf('logged-in')
  await saveSnapshot(moving, PHONE, APP, files, now)

  await restoreSnapshot(moving, PHONE, APP, files, await build())
  phone.pid = 4321

  assert.equal(installed, true)
  assert.equal(await appRuns(moving, PHONE, APP), true)
})

test('exec() ends the command where its signal is aborted, as phoneAppLog() ends a call of devicectl whose answer it does not wait for any more', async () => {
  const given = new AbortController()
  const mark = `3.${Date.now() % 100_000}`
  const running = realExec('sleep', [mark], undefined, undefined, given.signal)
  await new Promise((done) => setTimeout(done, 200))
  given.abort()

  await assert.rejects(running)
  assert.equal(spawnSync('pgrep', ['-f', `sleep ${mark}`], { encoding: 'utf8' }).stdout, '')
})

test('exec() ends what it started as the process ends, as a Playwright worker does with a call of devicectl still on: none is left for its own time limit', async () => {
  const mark = `4.${Date.now() % 100_000}`
  const from = JSON.stringify(new URL('../../src/engine/ios-app.ts', import.meta.url).href)
  const script = `
    import { exec } from ${from}
    void exec('sleep', ['${mark}']).catch(() => {})
    setTimeout(() => process.exit(0), 300)`
  const left = () => spawnSync('pgrep', ['-f', `sleep ${mark}`], { encoding: 'utf8' }).stdout

  const ended = spawnSync(process.execPath, ['--input-type=module', '-e', script])

  assert.equal(ended.status, 0, String(ended.stderr))
  await new Promise((done) => setTimeout(done, 200))
  assert.equal(left(), '')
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
  assert.deepEqual(await restoreSnapshot(exec, PHONE, APP, files, await build()), [])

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
    async () => restoreSnapshot(exec, PHONE, APP, files, await build()),
  ]) {
    const error = await failure(call())
    assert.equal(error.code, 'DEVICE_NOT_READY')
    assert.match(error.message, /cannot be reached from this Mac$/)
    assert.match(error.hint ?? '', /signed for development/)
  }
  assert.ok(!lines.some((line) => /^device (copy|install) /.test(line)), lines.join('\n'))
})

test('restoreSnapshot() installs the build appPath names over the App first, as iOS gives the App the UserDefaults it had whatever its files say, until a build is installed; it uninstalls nothing, and says where the iPhone had another version', async () => {
  const files = filesOf('logged-in')
  const { exec, lines } = phoneExec(iphone())
  await saveSnapshot(exec, PHONE, APP, files, now)
  const same = await build()

  lines.length = 0
  assert.deepEqual(await restoreSnapshot(exec, PHONE, APP, files, same), [])
  const changes = lines.filter((line) => /^device (install|uninstall|copy) /.test(line))
  assert.equal(changes.length, 2)
  assert.equal(changes[0], `device install app --device ${PHONE} ${same.path}`)
  assert.match(changes[1]!, /^device copy to /)

  const newer = await build(buildOf({ versionName: '2.12.0', versionCode: '1200' }))
  assert.deepEqual(await restoreSnapshot(exec, PHONE, APP, files, newer), [
    `the iPhone had ${APP} 2.11.0 (1130), and appPath's 2.12.0 (1200) is installed over it`,
    `snapshot logged-in was saved from ${APP} 2.11.0 (1130), and the iPhone has 2.12.0 (1200)`,
  ])
})

test("restoreSnapshot() of a build the iPhone does not take is DEVICE_NOT_READY with why, which the error devicectl nests deepest says, and the App's data stays as it was", async () => {
  const phone = iphone()
  const files = filesOf('logged-in')
  await saveSnapshot(phoneExec(phone).exec, PHONE, APP, files, now)
  writeFileSync(join(phone.data, 'Documents', 'token.txt'), 'logged-out')
  const refused = await build()
  const { exec } = phoneExec(phone, {
    [`device install app --device ${PHONE} ${refused.path}`]: NOT_INSTALLED,
  })

  const error = await failure(restoreSnapshot(exec, PHONE, APP, files, refused))

  assert.equal(error.code, 'DEVICE_NOT_READY')
  assert.match(error.message, /^devicectl could not install .*Example\.app on device /)
  assert.match(error.message, /\(No code signature found\.\)/)
  assert.match(error.hint ?? '', /signed for this iPhone/)
  assert.equal(readFileSync(join(phone.data, 'Documents', 'token.txt'), 'utf8'), 'logged-out')
})

test('restoreSnapshot() whose copy onto the iPhone fails says that the data there may be half replaced, and that launching the App with the snapshot again puts it right', async () => {
  const files = filesOf('logged-in')
  const { exec } = phoneExec(iphone())
  await saveSnapshot(exec, PHONE, APP, files, now)
  const cut: typeof exec = async (file, args, input) => {
    // What devicectl says of it is NOT recorded
    if (args.includes('to')) throw new ExecFailed('xcrun devicectl', 1, 'Error: abandoned')
    return exec(file, args, input)
  }

  const error = await failure(restoreSnapshot(cut, PHONE, APP, files, await build()))

  assert.equal(error.code, 'DEVICE_NOT_READY')
  assert.match(error.message, /^devicectl could not put .* may be half replaced now: Error: aband/)
  assert.match(error.hint ?? '', /launch the App with the snapshot again/)
  assert.match(error.hint ?? '', /on its cable and unlocked/)
})

test('buildAt() is the build appPath names, read on this Mac alone: none named is USAGE, and no .app there, one for a simulator, or another App, CONFIG_INVALID, each with what to give', async () => {
  const path = buildOf({ versionName: '2.12.0', versionCode: '1200' })
  assert.deepEqual(await build(path), { path, versionName: '2.12.0', versionCode: '1200' })

  const exec = phoneExec(iphone()).exec
  const cases: [string | undefined, string, RegExp][] = [
    [undefined, 'USAGE', /^putting a snapshot back on a real iPhone takes the App's build/],
    ['/nowhere/Example.app', 'CONFIG_INVALID', /^appPath has no App: \/nowhere\/Example\.app$/],
    [
      buildOf({ platform: 'iPhoneSimulator' }),
      'CONFIG_INVALID',
      /^appPath's App is built for iPhoneSimulator, not for an iPhone: /,
    ],
    [
      buildOf({ id: 'com.example.other' }),
      'CONFIG_INVALID',
      /^appPath's App is com\.example\.other, and the project's bundleId com\.example\.app: /,
    ],
  ]
  for (const [at, code, message] of cases) {
    const error = await failure(buildAt(exec, at, APP))
    assert.equal(error.code, code)
    assert.match(error.message, message)
    assert.match(error.hint ?? '', /appPath/)
  }
})

test("a simulator's snapshot is put back on an iPhone, but for its keychain items, which is said, as is another version, and for the simulator's own record of the container", async (t) => {
  const sim = await withKeychain()
  t.after(() => rmSync(sim.root, { recursive: true, force: true }))
  writeFileSync(join(sim.data, CONTAINER_METADATA), "the simulator's")
  writeFileSync(join(sim.data, 'Documents', 'token.txt'), "the simulator's")
  const files = filesOf('logged-in')
  await saveOffSimulator(fakeExec(sim).exec, UDID, APP, files)
  const meta = JSON.parse(readFileSync(files.json, 'utf8'))
  writeFileSync(files.json, JSON.stringify({ ...meta, versionName: '2.10.0', versionCode: '1000' }))
  const phone = iphone()

  const warnings = await restoreSnapshot(phoneExec(phone).exec, PHONE, APP, files, await build())

  assert.equal(readFileSync(join(phone.data, 'Documents', 'token.txt'), 'utf8'), "the simulator's")
  assert.equal(existsSync(join(phone.data, CONTAINER_METADATA)), false)
  assert.deepEqual(warnings, [
    `snapshot logged-in was saved from ${APP} 2.10.0 (1000), and the iPhone has 2.11.0 (1130)`,
    `snapshot logged-in was saved on simulator ${UDID}, and its keychain items, 2, open on that simulator alone: ${APP} starts on ${PHONE} with the keychain items it had, the rest of its data put back`,
  ])
})

test("an iPhone's snapshot is put back on a simulator, which keeps its own record of the container, as the iPhone's has none", async (t) => {
  const files = filesOf('logged-in')
  const phone = iphone()
  writeFileSync(join(phone.data, 'Documents', 'token.txt'), "the phone's")
  await saveSnapshot(phoneExec(phone).exec, PHONE, APP, files, now)
  const sim = await withKeychain()
  t.after(() => rmSync(sim.root, { recursive: true, force: true }))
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

/** iOS's words for a developer not trusted, and for a profile that ran out, seen on an iPhone with
 *  iOS 27.2.1; the JSON around them is NOT recorded */
const REFUSED = devicectlFailed({
  domain: 'com.apple.dt.CoreDeviceError',
  code: 10002,
  description: 'The application failed to launch.',
  reason: 'its profile has not been explicitly trusted by the user.',
})
const YESTERDAY = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
const NEXT_WEEK = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()

test("expiryOf() is when the App's profile runs out, by the profile whose name ends in the App's id, as Xcode names its own: the earliest that has not run out, as the one a build since replaced stays till it does, and turtle cannot tell which the App has; all run out, the last of them", async () => {
  const day = 24 * 60 * 60 * 1000
  const now = Date.now()
  const on = (days: number) => new Date(now + days * day).toISOString()
  const expiry = async (...profiles: object[]) => {
    const list = `device profile list --device ${PHONE} --type provisioning --search ${APP}`
    const { exec } = phoneExec(iphone(), { [list]: { provisioningProfiles: profiles } })
    return (await expiryOf(exec, PHONE, APP))?.toISOString()
  }

  assert.equal(await expiry(profileOf(APP, on(6))), on(6))
  assert.equal(
    await expiry(profileOf(APP, on(-3)), profileOf(APP, on(6)), profileOf(APP, on(2))),
    on(2),
  )
  assert.equal(await expiry(profileOf(APP, on(-3)), profileOf(APP, on(-1))), on(-1))
  // Not the App's: another's that has its id in it, at its end too, and one for any App
  const others = [
    profileOf(`${APP}.widget`, on(1)),
    profileOf(`org.${APP}`, on(1)),
    { ...profileOf(APP, on(1)), name: 'iOS Team Provisioning Profile: *' },
  ]
  assert.equal(await expiry(...others), undefined)
  assert.equal(await expiry(...others, profileOf(APP, on(4))), on(4))
})

test("phoneProblem() is nothing for an iPhone turtle can drive the App on; else DEVICE_NOT_READY with what to do: out of reach, locked, mobilecli's agent not there, another version's or its profile run out, the App not there", async () => {
  const problem = async (change: (phone: ReturnType<typeof iphone>) => void, udid = PHONE) => {
    const phone = iphone()
    phone.until[AGENT] = NEXT_WEEK
    change(phone)
    const found = await phoneProblem(phoneExec(phone).exec, udid, theMobilecli(), APP)
    if (found !== undefined) assert.equal(found.code, 'DEVICE_NOT_READY')
    return found
  }
  const prepare = /^npx turtle device prepare --project <its project> --device \S+ /

  assert.equal(await problem(() => {}), undefined)
  // A date turtle cannot read is no reason to stop
  assert.equal(await problem((phone) => (phone.until[AGENT] = 'soon')), undefined)
  const away = (await problem(() => {}, '00008101-0000000000000000'))!
  assert.match(away.message, /could not read whether device \S+ is locked: .* was not found/)
  assert.match(away.hint!, /on its cable/)
  const asleep = (await problem((phone) => (phone.locked = true)))!
  assert.equal(
    asleep.message,
    `device ${PHONE} is locked: an App can start behind the lock, but turtle cannot drive it`,
  )
  assert.match(asleep.hint!, /^Unlock it/)
  const none = (await problem((phone) => (phone.agent = undefined)))!
  assert.equal(none.message, `mobilecli's agent is not on device ${PHONE}`)
  assert.match(none.hint!, prepare)
  const old = (await problem((phone) => (phone.agent!.version = '1.0')))!
  assert.match(old.message, /is version 1\.0, and this mobilecli's is \S+$/)
  assert.match(old.hint!, prepare)
  const expired = (await problem((phone) => (phone.until[AGENT] = YESTERDAY)))!
  assert.match(expired.message, /was signed till \d{4}-\d\d-\d\d: iOS starts it no more$/)
  assert.match(expired.hint!, prepare)
  const appless = (await problem((phone) => (phone.installed = false)))!
  assert.equal(appless.message, `the App ${APP} is not installed on device ${PHONE}`)
})

test("agentTrouble() has iOS say why mobilecli's agent does not start, where mobilecli says it did not answer: a developer not trusted, with where to trust it; one that runs, which another may be using, is not started again, and one that starts is nothing", async () => {
  const start = `device process launch --device ${PHONE} --terminate-existing -- ${AGENT}`
  const trouble = async (runs: boolean, answer: unknown) => {
    const { exec, lines } = phoneExec({ ...iphone(), agentRuns: runs }, { [start]: answer })
    return { found: await agentTrouble(exec, PHONE, theMobilecli()), tried: lines.includes(start) }
  }

  const untrusted = await trouble(false, REFUSED)
  assert.equal(untrusted.found!.code, 'DEVICE_NOT_READY')
  assert.match(untrusted.found!.message, /does not start on device \S+: the iPhone does not trust/)
  assert.match(untrusted.found!.hint!, /VPN & Device Management/)
  assert.deepEqual(await trouble(true, REFUSED), { found: undefined, tried: false })
  assert.deepEqual(await trouble(false, {}), { found: undefined, tried: true })
})

test('launch() that iOS refuses says why: the iPhone locked, the App of a developer not trusted, or its profile run out, which builds it again', async () => {
  const start = `device process launch --device ${PHONE} -- ${APP}`
  const refused = async (change: (phone: ReturnType<typeof iphone>) => void) => {
    const phone = iphone()
    change(phone)
    const { exec } = phoneExec(phone, { [start]: REFUSED })
    const error = await launch(exec, PHONE, APP).catch((thrown: unknown) => thrown)
    assert.ok(error instanceof TurtleError)
    assert.equal(error.code, 'DEVICE_NOT_READY')
    return error
  }

  assert.match((await refused((phone) => (phone.locked = true))).message, /is locked/)
  const untrusted = await refused(() => {})
  assert.match(untrusted.message, /^devicectl could not launch .*does not trust its developer yet/)
  assert.match(untrusted.hint!, /VPN & Device Management/)
  const expired = await refused((phone) => (phone.until[APP] = YESTERDAY))
  assert.match(expired.message, /as its profile ran out on \d{4}-\d\d-\d\d/)
  assert.match(expired.hint!, /^Build it again/)
})

/** A save of the App's data in a process of its own, with a temp directory of its own, that stands
 *  still with the data off the iPhone, or with it in the snapshot's tar as well */
async function savingInAProcess(at: 'copy' | 'tar') {
  const [temp, snapshots, data] = [0, 1, 2].map(() => tempDir('turtle-saving-')) as [
    string,
    string,
    string,
  ]
  const from = (name: string) => JSON.stringify(new URL(name, import.meta.url).href)
  const script = `
    import { saveSnapshot } from ${from('../../src/engine/ios-device.ts')}
    import { iosSnapshotFiles } from ${from('../../src/engine/ios-app.ts')}
    import { APP, iphone, PHONE, phoneExec } from ${from('../support/fake-iphone.ts')}
    // The iPhone's data in a directory of the test's, which a signal leaves to it to remove
    process.env.TMPDIR = ${JSON.stringify(data)}
    const phone = iphone()
    process.env.TMPDIR = ${JSON.stringify(temp)}
    const faked = phoneExec(phone)
    const exec = async (file, args, input) => {
      const said = await faked.exec(file, args, input)
      if (${at === 'copy' ? "args.includes('copy')" : "file === 'tar'"}) {
        console.log('there')
        await new Promise((done) => setTimeout(done, 60_000))
      }
      return said
    }
    await saveSnapshot(exec, PHONE, APP, iosSnapshotFiles(${JSON.stringify(snapshots)}, 'a'), { settle: 0 })`
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const ended = new Promise<NodeJS.Signals | null>((done) =>
    child.once('close', (_code, signal) => done(signal)),
  )
  // Or it failed, which its stderr says
  await Promise.race([new Promise((done) => child.stdout.once('data', done)), ended])
  const left = () =>
    [temp, snapshots].flatMap((dir) =>
      (readdirSync(dir, { recursive: true }) as string[]).filter((name) =>
        statSync(join(dir, name)).isFile(),
      ),
    )
  return { child, ended, left, temp }
}

test("a snapshot's save that Ctrl-C or another signal ends leaves none of the App's data on this Mac, its sign-in say: not in the temp directory, nor half a tar beside the snapshots (S1 of the review)", async () => {
  for (const [at, signal] of [
    ['copy', 'SIGINT'],
    ['tar', 'SIGINT'],
    ['copy', 'SIGTERM'],
    ['copy', 'SIGHUP'],
  ] as const) {
    const { child, ended, left } = await savingInAProcess(at)
    assert.ok(left().some((name) => name.endsWith('token.txt')))

    child.kill(signal)

    // It ends by the signal, as with no listener of turtle's
    assert.equal(await ended, signal)
    assert.deepEqual(left(), [], `${signal} at the ${at}`)
  }
})

test("what a save that was killed outright left of the App's data goes as the next one starts, and not that of one that goes on (S1 of the review)", async () => {
  const [killed, goesOn] = [await savingInAProcess('copy'), await savingInAProcess('copy')]
  killed.child.kill('SIGKILL')
  await killed.ended
  for (const [each, there] of [
    [killed, false],
    [goesOn, true],
  ] as const) {
    const before = process.env.TMPDIR
    const { exec } = phoneExec(iphone())
    const files = filesOf('logged-in')
    process.env.TMPDIR = each.temp
    try {
      await saveSnapshot(exec, PHONE, APP, files, now)
    } finally {
      process.env.TMPDIR = before
    }
    assert.equal(
      each.left().some((name) => name.endsWith('token.txt')),
      there,
    )
  }
  goesOn.child.kill('SIGKILL')
})

test("a save and a restore have the App's data on its way in a directory of turtle's own in this Mac's temp directory, and list that alone, not the temp directory, which may have hundreds of thousands of entries, a minute's reading", async (t) => {
  const { exec } = phoneExec(iphone())
  const files = filesOf('logged-in')
  const built = await build()
  const temp = tempDir('turtle-passing-')
  const before = process.env.TMPDIR
  const listed: string[] = []
  const list = fs.readdirSync
  t.mock.method(fs, 'readdirSync', (...args: Parameters<typeof list>) => {
    listed.push(String(args[0]))
    return list(...args)
  })
  // The engine's import of it as well
  syncBuiltinESMExports()
  const passed: string[] = []
  const watched: typeof exec = async (file, args, input) => {
    passed.push(...args.filter((arg) => arg.startsWith(temp)).map((arg) => dirname(arg)))
    return exec(file, args, input)
  }
  process.env.TMPDIR = temp
  try {
    await saveSnapshot(watched, PHONE, APP, files, now)
    await restoreSnapshot(watched, PHONE, APP, files, built)
  } finally {
    process.env.TMPDIR = before
    t.mock.restoreAll()
    syncBuiltinESMExports()
  }

  assert.deepEqual([...new Set(passed)], [join(temp, 'turtle-snapshot')])
  assert.ok(!listed.includes(temp), listed.join('\n'))
  assert.deepEqual(readdirSync(join(temp, 'turtle-snapshot')), [])
})

test("a turtle-snapshot in this Mac's temp directory that is a link, another user's, as /tmp is shared on Linux, or no directory, is not used, nor is anything in it cleared: a save is DEVICE_NOT_READY that says so", async (t) => {
  const { exec, lines } = phoneExec(iphone())
  const files = filesOf('logged-in')
  const before = process.env.TMPDIR
  const uid = process.getuid!()
  // What a process gone left, which turtle clears in its own
  const elsewhere = tempDir('turtle-elsewhere-')
  mkdirSync(join(elsewhere, '999999-abc'))
  for (const [what, make] of [
    ['a link', (root: string) => symlinkSync(elsewhere, root)],
    [
      "another user's",
      (root: string) => {
        mkdirSync(root)
        mkdirSync(join(root, '999999-abc'))
        t.mock.method(process as { getuid: () => number }, 'getuid', () => uid + 1)
      },
    ],
    ['no directory', (root: string) => writeFileSync(root, '')],
  ] as const) {
    const temp = tempDir('turtle-passing-')
    const root = join(temp, 'turtle-snapshot')
    make(root)
    process.env.TMPDIR = temp
    try {
      const error = await failure(saveSnapshot(exec, PHONE, APP, files, now))
      assert.equal(error.code, 'DEVICE_NOT_READY', what)
      assert.match(error.message, /turtle-snapshot is not a directory of this user's$/)
      assert.match(error.hint ?? '', /set TMPDIR to a directory of your own/)
    } finally {
      process.env.TMPDIR = before
      t.mock.restoreAll()
    }
    if (what === "another user's") assert.deepEqual(readdirSync(root), ['999999-abc'])
  }
  assert.deepEqual(readdirSync(elsewhere), ['999999-abc'])
  assert.ok(!lines.some((line) => line.startsWith('device copy ')), lines.join('\n'))
})

test("a save whose tar fails, this Mac's disk full say, leaves no half of one (S10 of the review)", async () => {
  const { exec } = phoneExec(iphone())
  const files = filesOf('logged-in')
  const full: typeof exec = async (file, args, input) => {
    const said = await exec(file, args, input)
    if (file === 'tar') throw new ExecFailed('tar', 1, 'tar: Write error: No space left on device')
    return said
  }

  await assert.rejects(saveSnapshot(full, PHONE, APP, files, now), /No space left/)

  assert.deepEqual(readdirSync(dirname(files.tar)), [])
})

test('each call of devicectl has a time limit, long enough for a large App where it installs or copies; one that comes to it says which call, and how long it had (S3 of the review)', async (t) => {
  const { exec, limits } = phoneExec(iphone())
  const files = filesOf('logged-in')
  await saveSnapshot(exec, PHONE, APP, files, now)
  await restoreSnapshot(exec, PHONE, APP, files, await build())
  await terminate(exec, PHONE, APP)
  await launch(exec, PHONE, APP)

  assert.deepEqual(limits, {
    'device info apps': 30,
    'device info processes': 30,
    'device process terminate': 60,
    'device process launch': 60,
    'device install app': 600,
    'device copy from': 600,
    'device copy to': 600,
  })

  t.mock.timers.enable({ apis: ['Date'] })
  const slow = async () => {
    t.mock.timers.tick(30_000)
    // What devicectl says of it is NOT recorded
    throw new ExecFailed('xcrun devicectl', 1, 'Error: abandoned')
  }
  const error = await failure(appRunning(slow, PHONE, APP))
  assert.equal(error.code, 'DEVICE_NOT_READY')
  assert.match(error.message, /: devicectl device info apps had not ended in 30 s, its time limit$/)
})

test("saveSnapshot() waits 11 s before the copy unless told: iOS's cfprefsd writes what an App put in its UserDefaults within 10 s (S11 of the review)", async (t) => {
  const { exec, lines } = phoneExec(iphone())
  const copied = () => lines.some((line) => line.startsWith('device copy from '))
  const settled = async () => {
    for (let i = 0; i < 20; i++) await new Promise((done) => setImmediate(done))
  }
  t.mock.timers.enable({ apis: ['setTimeout'] })
  // The engine's import of it as well
  syncBuiltinESMExports()
  t.after(() => {
    t.mock.timers.reset()
    syncBuiltinESMExports()
  })
  const saved = saveSnapshot(exec, PHONE, APP, filesOf('logged-in'))
  await settled()

  t.mock.timers.tick(10_999)
  await settled()
  assert.equal(copied(), false)
  t.mock.timers.tick(1)
  await settled()
  assert.equal(copied(), true)
  await saved
})
