// turtle snapshot through main(), in process: on a project directory with its own turtle.config.ts,
// and a fake adb. The config is what turtle's defineConfig returns, written out, since defineConfig
// would resolve the snapshots directory against this process's directory.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Writable } from 'node:stream'
import { test } from 'node:test'
import { main } from '../src/cli.ts'
import type { Adb } from '../src/engine/android.ts'
import type { Exec } from '../src/engine/ios-app.ts'
import { avdName, devices, dumpsys, fakeAdb, tarBytes } from './support/fake-adb.ts'
import { iphone, PHONE, phoneExec } from './support/fake-iphone.ts'
import { APP, fakeExec, OTHER, simulator, UDID } from './support/fake-simulator.ts'

const PKG = 'com.example.app'

/** A project directory: package.json, and a turtle.config.ts with these projects */
function project(
  ...uses: {
    platform: 'android' | 'ios'
    bundleId: string
    deviceType?: 'real' | 'simulator'
    deviceId?: string
  }[]
) {
  const dir = mkdtempSync(join(tmpdir(), 'turtle-project-'))
  const snapshots = join(dir, '.turtle', 'snapshots')
  const config = {
    metadata: {
      turtle: {
        cases: join(dir, 'cases'),
        runs: join(dir, 'runs'),
        snapshots,
        net: false,
        projects: {},
      },
    },
    projects: uses.map((use, i) => ({ name: `project-${i}`, use })),
  }
  writeFileSync(join(dir, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(join(dir, 'turtle.config.ts'), `export default ${JSON.stringify(config)}\n`)
  return { dir, snapshots }
}

/** A project with an Android App, and two snapshots in it: `a`, saved by turtle, and `b`, a tar
 *  alone, saved before turtle kept anything beside it */
function projectWithSnapshots() {
  const { dir, snapshots } = project({ platform: 'android', bundleId: PKG })
  mkdirSync(snapshots, { recursive: true })
  writeFileSync(join(snapshots, 'b.tar'), Buffer.alloc(250_000))
  writeFileSync(join(snapshots, 'a.tar'), Buffer.alloc(1_500_000))
  const meta = { versionName: '2.11.0', versionCode: 1130, savedAt: '2026-11-09T05:00:00.000Z' }
  writeFileSync(join(snapshots, 'a.json'), JSON.stringify(meta))
  return { dir, snapshots }
}

/** main() in process, in `cwd` and on `adb`, and on the simulator `exec` runs simctl on: its exit
 *  code, and what it wrote as text */
async function turtle(cwd: string, adb: Adb | { adb: Adb; exec: Exec }, ...argv: string[]) {
  const { adb: on, exec } = typeof adb === 'function' ? { adb, exec: undefined } : adb
  let out = ''
  let err = ''
  const collect = (keep: (text: string) => void): Writable =>
    new Writable({
      write(chunk, _encoding, callback) {
        keep(String(chunk))
        callback()
      },
    })
  const io = { stdout: collect((text) => (out += text)), stderr: collect((text) => (err += text)) }
  const code = await main(argv, io, { adb: on, cwd, ...(exec && { exec }) })
  return { code, out, err }
}

test('list: name, size, when it was saved and from which version of the App, unknown without the json', async () => {
  const { dir } = projectWithSnapshots()
  const { adb, calls } = fakeAdb()

  const { code, out, err } = await turtle(dir, adb, 'snapshot', 'list')

  assert.deepEqual([code, err], [0, ''])
  assert.equal(
    out,
    [
      'name  size    saved                     version',
      'a     1.5 MB  2026-11-09T05:00:00.000Z  2.11.0 (1130)',
      'b     0.3 MB  unknown                   unknown',
      '',
    ].join('\n'),
  )
  // No device to it
  assert.deepEqual(calls, [])
})

test('list --json: the same, and the directory', async () => {
  const { dir, snapshots } = projectWithSnapshots()

  const { code, out } = await turtle(dir, fakeAdb().adb, 'snapshot', 'list', '--json')

  assert.equal(code, 0)
  assert.deepEqual(JSON.parse(out), {
    ok: true,
    data: {
      dir: snapshots,
      snapshots: [
        {
          name: 'a',
          size: 1_500_000,
          savedAt: '2026-11-09T05:00:00.000Z',
          versionName: '2.11.0',
          versionCode: 1130,
        },
        { name: 'b', size: 250_000, savedAt: null, versionName: null, versionCode: null },
      ],
    },
    warnings: [],
  })
})

test('list with no snapshot yet says how to save one', async () => {
  const { dir, snapshots } = project({ platform: 'android', bundleId: PKG })

  const text = await turtle(dir, fakeAdb().adb, 'snapshot', 'list')
  const json = await turtle(dir, fakeAdb().adb, 'snapshot', 'list', '--json')

  assert.equal(text.code, 0)
  assert.match(text.out, /^no snapshots in .+: turtle snapshot save <name> saves one\n$/)
  assert.deepEqual(JSON.parse(json.out).data, { dir: snapshots, snapshots: [] })
})

test('rm: the tar and its json go, and the other snapshots stay', async () => {
  const { dir, snapshots } = projectWithSnapshots()

  const text = await turtle(dir, fakeAdb().adb, 'snapshot', 'rm', 'a')

  assert.deepEqual(text, { code: 0, out: 'removed a\n', err: '' })
  assert.deepEqual(
    ['a.tar', 'a.json', 'b.tar'].map((file) => existsSync(join(snapshots, file))),
    [false, false, true],
  )

  // One without a json goes too
  const json = await turtle(dir, fakeAdb().adb, 'snapshot', 'rm', 'b', '--json')
  assert.deepEqual(JSON.parse(json.out), { ok: true, data: { name: 'b' }, warnings: [] })
  assert.equal(existsSync(join(snapshots, 'b.tar')), false)
})

test('rm of a snapshot that is not there is USAGE, and nothing goes', async () => {
  const { dir, snapshots } = projectWithSnapshots()

  const { code, err } = await turtle(dir, fakeAdb().adb, 'snapshot', 'rm', 'nope')
  const { out } = await turtle(dir, fakeAdb().adb, 'snapshot', 'rm', 'nope', '--json')

  assert.equal(code, 2)
  assert.match(err, /^USAGE: no snapshot nope in /)
  assert.equal(JSON.parse(out).error.code, 'USAGE')
  assert.ok(existsSync(join(snapshots, 'a.tar')) && existsSync(join(snapshots, 'b.tar')))
})

/** adb with these devices online, and the App on each to save */
function adbWith(...serials: string[]) {
  const answers: Record<string, string | Buffer> = {
    devices: devices(...serials.map((serial) => `${serial} device`)),
  }
  for (const serial of serials) {
    answers[`-s ${serial} exec-out run-as ${PKG} tar -c -C /data/data/${PKG} .`] = tarBytes()
    answers[`-s ${serial} shell dumpsys package ${PKG}`] = dumpsys('2.11.0', 1130)
  }
  return fakeAdb(answers)
}

test('save: the App of the config, from the one device online', async () => {
  const { dir, snapshots } = project({ platform: 'android', bundleId: PKG })
  const { adb, calls } = adbWith('emulator-5554')

  const { code, out, err } = await turtle(dir, adb, 'snapshot', 'save', 'fresh')

  assert.deepEqual([code, err], [0, ''])
  assert.equal(out, `saved fresh from emulator-5554: ${PKG} 2.11.0 (1130)\n`)
  assert.deepEqual(calls, [
    'devices',
    `-s emulator-5554 exec-out run-as ${PKG} tar -c -C /data/data/${PKG} .`,
    `-s emulator-5554 shell dumpsys package ${PKG}`,
  ])
  assert.deepEqual(readFileSync(join(snapshots, 'fresh.tar')), tarBytes())
  const meta = JSON.parse(readFileSync(join(snapshots, 'fresh.json'), 'utf8'))
  assert.deepEqual([meta.versionName, meta.versionCode], ['2.11.0', 1130])
})

test('save --json: the snapshot and the device it came from', async () => {
  const { dir, snapshots } = project({ platform: 'android', bundleId: PKG })

  const { code, out } = await turtle(
    dir,
    adbWith('emulator-5554').adb,
    'snapshot',
    'save',
    'fresh',
    '--json',
  )

  assert.equal(code, 0)
  const { savedAt } = JSON.parse(readFileSync(join(snapshots, 'fresh.json'), 'utf8'))
  assert.deepEqual(JSON.parse(out), {
    ok: true,
    data: {
      name: 'fresh',
      serial: 'emulator-5554',
      versionName: '2.11.0',
      versionCode: 1130,
      savedAt,
    },
    warnings: [],
  })
})

test('save with more than one device online takes --device, or --serial as before, and without either is USAGE', async () => {
  const { dir, snapshots } = project({ platform: 'android', bundleId: PKG })
  const two = adbWith('emulator-5554', 'emulator-5556')

  const refused = await turtle(dir, two.adb, 'snapshot', 'save', 'fresh', '--json')

  assert.equal(refused.code, 2)
  const { error } = JSON.parse(refused.out)
  assert.equal(error.code, 'USAGE')
  assert.match(error.message, /name one with --device$/)
  assert.deepEqual(error.data, { online: ['emulator-5554', 'emulator-5556'] })
  assert.deepEqual(two.calls, ['devices'])
  assert.equal(existsSync(join(snapshots, 'fresh.tar')), false)

  const picked = adbWith('emulator-5554', 'emulator-5556')
  const saved = await turtle(
    dir,
    picked.adb,
    'snapshot',
    'save',
    'fresh',
    '--serial',
    'emulator-5556',
  )
  assert.equal(saved.code, 0)
  assert.deepEqual(picked.calls, [
    `-s emulator-5556 exec-out run-as ${PKG} tar -c -C /data/data/${PKG} .`,
    `-s emulator-5556 shell dumpsys package ${PKG}`,
  ])
})

test("save --device on Android: the device by mobilecli's id, an emulator's AVD name, or by its adb serial", async () => {
  const { dir, snapshots } = project({ platform: 'android', bundleId: PKG })
  const answers = {
    devices: devices('emulator-5554 device', 'emulator-5556 device'),
    '-s emulator-5554 emu avd name': avdName('Pixel_A'),
    '-s emulator-5556 emu avd name': avdName('Pixel_B'),
    [`-s emulator-5556 exec-out run-as ${PKG} tar -c -C /data/data/${PKG} .`]: tarBytes(),
    [`-s emulator-5556 shell dumpsys package ${PKG}`]: dumpsys('2.11.0', 1130),
  }
  const save = (adb: Adb, name: string, id: string) =>
    turtle(dir, adb, 'snapshot', 'save', name, '--device', id)

  const byName = await save(fakeAdb(answers).adb, 'by-name', 'Pixel_B')
  const bySerial = await save(fakeAdb(answers).adb, 'by-serial', 'emulator-5556')
  const offline = fakeAdb(answers)
  const none = await save(offline.adb, 'none', 'Pixel_C')

  for (const [name, { code, out, err }] of Object.entries({
    'by-name': byName,
    'by-serial': bySerial,
  })) {
    assert.deepEqual([code, err], [0, ''])
    assert.equal(out, `saved ${name} from emulator-5556: ${PKG} 2.11.0 (1130)\n`)
    assert.ok(existsSync(join(snapshots, `${name}.tar`)))
  }
  assert.equal(none.code, 4)
  assert.match(none.err, /^DEVICE_NOT_READY: adb has no device Pixel_C online/)
  assert.ok(!offline.calls.some((line) => line.includes('exec-out')), offline.calls.join('\n'))
})

test('save with --serial and --device both is USAGE, and no device is read', async () => {
  const { dir } = project({ platform: 'android', bundleId: PKG })
  const { adb, calls } = adbWith('emulator-5554')
  const both = ['--serial', 'emulator-5554', '--device', 'emulator-5554']

  const { code, err } = await turtle(dir, adb, 'snapshot', 'save', 'fresh', ...both)

  assert.equal(code, 2)
  assert.match(err, /^USAGE: --serial and --device both name the device: give --device alone/)
  assert.deepEqual(calls, [])
})

test('save over a snapshot of that name is USAGE whose hint says --force, and the snapshot stays', async () => {
  const { dir, snapshots } = projectWithSnapshots()
  const before = readFileSync(join(snapshots, 'a.tar'))
  const { adb, calls } = adbWith('emulator-5554')

  const { code, err } = await turtle(dir, adb, 'snapshot', 'save', 'a')
  const { out } = await turtle(dir, adb, 'snapshot', 'save', 'a', '--json')

  assert.equal(code, 2)
  assert.match(err, /^USAGE: snapshot a exists already/)
  const { error } = JSON.parse(out)
  assert.equal(error.code, 'USAGE')
  assert.match(error.hint, /turtle snapshot save a --force/)
  assert.ok(!calls.some((line) => line.includes('exec-out')), calls.join('\n'))
  assert.deepEqual(readFileSync(join(snapshots, 'a.tar')), before)
})

test('save --force overwrites the snapshot of that name', async () => {
  const { dir, snapshots } = projectWithSnapshots()

  const { code } = await turtle(
    dir,
    adbWith('emulator-5554').adb,
    'snapshot',
    'save',
    'a',
    '--force',
  )

  assert.equal(code, 0)
  assert.deepEqual(readFileSync(join(snapshots, 'a.tar')), tarBytes())
  assert.equal(JSON.parse(readFileSync(join(snapshots, 'a.json'), 'utf8')).versionCode, 1130)
})

test('save with no device online is DEVICE_NOT_READY', async () => {
  const { dir } = project({ platform: 'android', bundleId: PKG })

  const { code, err } = await turtle(dir, adbWith().adb, 'snapshot', 'save', 'fresh')

  assert.equal(code, 4)
  assert.match(err, /^DEVICE_NOT_READY: /)
})

test('save takes the one Android App of the config: two is CONFIG_INVALID', async () => {
  const { dir } = project(
    { platform: 'android', bundleId: PKG },
    { platform: 'android', bundleId: 'com.example.other' },
  )
  const { adb, calls } = adbWith('emulator-5554')

  const { code, err } = await turtle(dir, adb, 'snapshot', 'save', 'fresh')

  assert.equal(code, 2)
  assert.match(err, /^CONFIG_INVALID: turtle\.config\.ts has 2 Android Apps/)
  assert.deepEqual(calls, [])
  // Two projects of the one App are the one App
  const one = project(
    { platform: 'android', bundleId: PKG },
    { platform: 'android', bundleId: PKG },
  )
  assert.equal(
    (await turtle(one.dir, adbWith('emulator-5554').adb, 'snapshot', 'save', 'x')).code,
    0,
  )
})

/** The fake simulator, booted alone, or beside another */
function booted(sim: ReturnType<typeof simulator>, ...udids: string[]) {
  const list = JSON.stringify({
    devices: {
      'com.apple.CoreSimulator.SimRuntime.iOS-18-3': udids.map((udid) => ({
        udid,
        state: 'Booted',
        name: 'iPhone 16',
      })),
    },
  })
  return fakeExec(sim, { 'xcrun simctl list devices booted --json': list })
}

test("save on an iOS project: the App's data off the one simulator booted, under ios/, and no adb (ios-app-snapshot)", async () => {
  const { dir, snapshots } = project({ platform: 'ios', bundleId: APP })
  const sim = simulator()
  const { exec, lines } = booted(sim, UDID)
  const { adb, calls } = fakeAdb()

  const text = await turtle(dir, { adb, exec }, 'snapshot', 'save', 'fresh')
  const json = await turtle(dir, { adb, exec }, 'snapshot', 'save', 'again', '--json')

  assert.deepEqual(text, {
    code: 0,
    out: `saved fresh from ${UDID}: ${APP} 2.11.0 (1130)\n`,
    err: '',
  })
  assert.equal(lines[0], 'xcrun simctl list devices booted --json')
  assert.deepEqual(calls, [])
  assert.ok(existsSync(join(snapshots, 'ios', 'fresh.tar')))
  assert.ok(existsSync(join(snapshots, 'ios', 'fresh.json')))
  const { data } = JSON.parse(json.out)
  assert.deepEqual(
    [data.name, data.platform, data.device, data.versionName, data.versionCode],
    ['again', 'ios', UDID, '2.11.0', '1130'],
  )
})

test('save on iOS with several simulators booted takes --device, and without it is USAGE; with none booted it is DEVICE_NOT_READY', async () => {
  const { dir, snapshots } = project({ platform: 'ios', bundleId: APP })
  const sim = simulator()

  const two = await turtle(
    dir,
    { adb: fakeAdb().adb, exec: booted(sim, UDID, OTHER).exec },
    'snapshot',
    'save',
    'fresh',
  )
  const none = await turtle(
    dir,
    { adb: fakeAdb().adb, exec: booted(sim).exec },
    'snapshot',
    'save',
    'fresh',
  )
  const named = booted(sim, UDID, OTHER)
  const saved = await turtle(
    dir,
    { adb: fakeAdb().adb, exec: named.exec },
    'snapshot',
    'save',
    'fresh',
    '--device',
    UDID,
  )

  assert.equal(two.code, 2)
  assert.match(two.err, /^USAGE: 2 simulators are booted: name one with --device/)
  assert.equal(none.code, 4)
  assert.match(none.err, /^DEVICE_NOT_READY: no iOS simulator is booted/)
  assert.equal(saved.code, 0)
  assert.equal(named.lines[0], `xcrun simctl get_app_container ${UDID} ${APP} data`)
  assert.ok(existsSync(join(snapshots, 'ios', 'fresh.tar')))
})

test('save on a config of both platforms takes --project, or --serial for Android: with neither it is USAGE that names the projects', async () => {
  const { dir, snapshots } = project(
    { platform: 'android', bundleId: PKG },
    { platform: 'ios', bundleId: APP },
  )
  const sim = simulator()

  const neither = await turtle(
    dir,
    { adb: adbWith('emulator-5554').adb, exec: booted(sim, UDID).exec },
    'snapshot',
    'save',
    'fresh',
  )
  const android = await turtle(
    dir,
    adbWith('emulator-5554').adb,
    'snapshot',
    'save',
    'fresh',
    '--serial',
    'emulator-5554',
  )
  const ios = await turtle(
    dir,
    { adb: fakeAdb().adb, exec: booted(sim, UDID).exec },
    'snapshot',
    'save',
    'fresh',
    '--project',
    'project-1',
  )
  // Nothing says which platform's id it is
  const device = await turtle(
    dir,
    { adb: adbWith('emulator-5554').adb, exec: booted(sim, UDID).exec },
    'snapshot',
    'save',
    'fresh',
    '--device',
    'emulator-5554',
  )
  const unknown = await turtle(dir, fakeAdb().adb, 'snapshot', 'save', 'fresh', '--project', 'nope')

  assert.deepEqual([device.code, device.err], [neither.code, neither.err])
  assert.equal(neither.code, 2)
  assert.match(
    neither.err,
    /^USAGE: turtle\.config\.ts tests an App on Android and on iOS: name one/,
  )
  assert.match(neither.err, /--project <project>.*project-0, project-1/)
  assert.deepEqual([android.code, ios.code], [0, 0])
  assert.ok(existsSync(join(snapshots, 'fresh.tar')))
  assert.ok(existsSync(join(snapshots, 'ios', 'fresh.tar')))
  assert.equal(unknown.code, 2)
  assert.match(unknown.err, /^USAGE: turtle\.config\.ts has no project nope/)
})

test("save on a project of a real iPhone reads the App's data off it, through devicectl: the one --device names, else the project's, else the one on a cable, where several take --device and none is DEVICE_NOT_READY; with a simulator's project beside it, --project or the iPhone's --device picks it (ios-real-device)", async () => {
  const real = { platform: 'ios', deviceType: 'real', bundleId: APP } as const
  const listed = (...udids: string[]) => ({
    'list devices': {
      devices: udids.map((udid) => ({
        connectionProperties: { transportType: 'wired' },
        hardwareProperties: { deviceType: 'iPhone', reality: 'physical', udid },
      })),
    },
  })
  // The phone says no before the wait a save has for what iOS has yet to write
  const refused = iphone({ accessible: false })
  const save = async (dir: string, udids: string[], ...args: string[]) => {
    const { exec, lines } = phoneExec(refused, listed(...udids))
    const { adb, calls } = fakeAdb()
    const { code, err } = await turtle(dir, { adb, exec }, 'snapshot', 'save', 'fresh', ...args)
    assert.deepEqual(calls, [])
    return { code, err, lines }
  }
  const SECOND = '00008101-000000000000002E'
  const asked = `device info apps --device ${PHONE} --bundle-id ${APP}`
  const { dir } = project(real)

  const only = await save(dir, [PHONE])
  assert.deepEqual([only.code, only.lines], [4, ['list devices', asked]])
  assert.match(only.err, /^DEVICE_NOT_READY: the data of com\.example\.app on device \S+ cannot be/)
  assert.deepEqual((await save(dir, [PHONE, SECOND], '--device', PHONE)).lines, [asked])
  assert.deepEqual((await save(project({ ...real, deviceId: PHONE }).dir, [])).lines, [asked])
  const two = await save(dir, [PHONE, SECOND])
  assert.equal(two.code, 2)
  assert.match(two.err, /^USAGE: 2 iPhones are connected: name one with --device/)
  const none = await save(dir, [])
  assert.equal(none.code, 4)
  assert.match(none.err, /^DEVICE_NOT_READY: no iPhone is connected/)

  const both = project(
    { platform: 'ios', deviceType: 'simulator', bundleId: APP },
    { ...real, deviceId: PHONE },
  ).dir
  assert.deepEqual((await save(both, [], '--project', 'project-1')).lines, [asked])
  assert.deepEqual((await save(both, [], '--device', PHONE)).lines, [asked])
  const sim = await turtle(
    both,
    { adb: fakeAdb().adb, exec: booted(simulator(), UDID).exec },
    ...['snapshot', 'save', 'fresh'],
  )
  assert.equal(sim.out, `saved fresh from ${UDID}: ${APP} 2.11.0 (1130)\n`)
})

test('list has a platform column once there is an iOS snapshot, the same name on both listed twice; rm takes the name off both', async () => {
  const { dir, snapshots } = projectWithSnapshots()
  const sim = simulator()
  const exec = booted(sim, UDID).exec
  mkdirSync(join(dirname(snapshots), 'unused'), { recursive: true })
  writeFileSync(
    join(dir, 'turtle.config.ts'),
    readFileSync(join(dir, 'turtle.config.ts'), 'utf8').replace(
      ']}',
      `,{"name":"ios","use":{"platform":"ios","bundleId":"${APP}"}}]}`,
    ),
  )
  await turtle(dir, { adb: fakeAdb().adb, exec }, 'snapshot', 'save', 'a', '--project', 'ios')

  const { code, out } = await turtle(dir, fakeAdb().adb, 'snapshot', 'list')
  const json = await turtle(dir, fakeAdb().adb, 'snapshot', 'list', '--json')

  assert.equal(code, 0)
  const lines = out.split('\n')
  assert.match(lines[0]!, /^name +platform +size +saved +version$/)
  assert.match(lines[1]!, /^a +android +1\.5 MB +2026-11-09T05:00:00\.000Z +2\.11\.0 \(1130\)$/)
  assert.match(lines[2]!, /^b +android +0\.3 MB +unknown +unknown$/)
  assert.match(lines[3]!, /^a +ios +\d+\.\d MB +\d{4}-.+Z +2\.11\.0 \(1130\)$/)
  const ios = JSON.parse(json.out).data.snapshots[2]
  assert.deepEqual(
    [ios.name, ios.platform, ios.device, ios.versionCode],
    ['a', 'ios', UDID, '1130'],
  )

  const removed = await turtle(dir, fakeAdb().adb, 'snapshot', 'rm', 'a')
  assert.deepEqual(removed, { code: 0, out: 'removed a\n', err: '' })
  assert.deepEqual(
    ['a.tar', 'a.json', 'b.tar', 'ios/a.tar', 'ios/a.json', 'ios/a.keychain.sql'].map((file) =>
      existsSync(join(snapshots, file)),
    ),
    [false, false, true, false, false, false],
  )
})

test('without turtle.config.ts in the directory, snapshot is CONFIG_INVALID', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'turtle-empty-'))

  const { code, err } = await turtle(dir, fakeAdb().adb, 'snapshot', 'list')

  assert.equal(code, 2)
  assert.match(err, /^CONFIG_INVALID: no turtle\.config\.ts in /)
})

test('snapshot takes save <name>, list or rm <name>: anything else is USAGE', async () => {
  const { dir } = projectWithSnapshots()
  for (const argv of [
    ['snapshot'],
    ['snapshot', 'save'],
    ['snapshot', 'rm'],
    ['snapshot', 'list', 'a'],
    ['snapshot', 'save', 'a', 'b'],
    ['snapshot', 'restore', 'a'],
  ]) {
    const { adb, calls } = fakeAdb()
    const { code, err } = await turtle(dir, adb, ...argv)

    assert.equal(code, 2, argv.join(' '))
    assert.match(err, /^USAGE: turtle snapshot takes save <name>, list or rm <name>/)
    assert.deepEqual(calls, [])
  }
})

test('--help lists snapshot', async () => {
  const { out } = await turtle(tmpdir(), fakeAdb().adb, '--help')

  assert.match(out, /^ +snapshot +.*save <name> .*--force.*list.*rm <name>/m)
})
