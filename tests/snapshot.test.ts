// turtle snapshot through main(), in process: on a project directory with its own turtle.config.ts,
// and a fake adb. The config is what turtle's defineConfig returns, written out, since defineConfig
// would resolve the snapshots directory against this process's directory.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Writable } from 'node:stream'
import { test } from 'node:test'
import { main } from '../src/cli.ts'
import type { Adb } from '../src/engine/android.ts'
import { devices, dumpsys, fakeAdb, tarBytes } from './support/fake-adb.ts'

const PKG = 'com.example.app'

/** A project directory: package.json, and a turtle.config.ts with these projects */
function project(...uses: { platform: 'android' | 'ios'; bundleId: string }[]) {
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

/** main() in process, in `cwd` and on `adb`: its exit code, and what it wrote as text */
async function turtle(cwd: string, adb: Adb, ...argv: string[]) {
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
  const code = await main(argv, io, { adb, cwd })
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

test('save with more than one device online takes --serial, and without it is USAGE', async () => {
  const { dir, snapshots } = project({ platform: 'android', bundleId: PKG })
  const two = adbWith('emulator-5554', 'emulator-5556')

  const refused = await turtle(dir, two.adb, 'snapshot', 'save', 'fresh', '--json')

  assert.equal(refused.code, 2)
  const { error } = JSON.parse(refused.out)
  assert.equal(error.code, 'USAGE')
  assert.match(error.message, /--serial/)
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

test('save takes the one Android App of the config: none, or two, is CONFIG_INVALID', async () => {
  for (const uses of [
    [{ platform: 'ios' as const, bundleId: PKG }],
    [
      { platform: 'android' as const, bundleId: PKG },
      { platform: 'android' as const, bundleId: 'com.example.other' },
    ],
  ]) {
    const { dir } = project(...uses)
    const { adb, calls } = adbWith('emulator-5554')

    const { code, err } = await turtle(dir, adb, 'snapshot', 'save', 'fresh')

    assert.equal(code, 2)
    assert.match(err, /^CONFIG_INVALID: /)
    assert.deepEqual(calls, [])
  }
  // Two projects of the one App are the one App
  const { dir } = project(
    { platform: 'android', bundleId: PKG },
    { platform: 'android', bundleId: PKG },
  )
  assert.equal((await turtle(dir, adbWith('emulator-5554').adb, 'snapshot', 'save', 'x')).code, 0)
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
