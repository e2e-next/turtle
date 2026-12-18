// A case's settings: on an iOS simulator (ios-logs-locale-settings). timeFormat is the simulator's
// global AppleICUForce24HourTime and AppleICUForce12HourTime, which an App reads as it starts, put
// back after; timeZone is the App's own TZ, which its launch takes; animations iOS has no setting
// of, which is said, not done.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, test } from 'node:test'
import type { Exec } from '../src/engine/ios-app.ts'
import { ExecFailed, localeArguments, withHours } from '../src/engine/ios-app.ts'
import {
  applyIosSettings,
  caseSettings,
  handSettings,
  iosLaunchEnvironment,
  keptFile,
  keptSettings,
  notSetOnIos,
  putBackIosSettings,
  restoreIosSettings,
  setOnIos,
} from '../src/settings.ts'
import type { TurtleError } from '../src/errors.ts'
import { runSettings, setInSession } from '../src/session/settings.ts'
import { createSession, findSession, saveSession } from '../src/session/state.ts'
import { tempDir } from './support/temp.ts'

// What turtle keeps of a simulator goes in XDG_CONFIG_HOME: a directory of each test's own
beforeEach(() => {
  process.env.XDG_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'turtle-config-'))
})

/** This process, which holds what it keeps; and a pid that is gone, a turtle stopped */
const ME = { pid: process.pid }
const GONE = { pid: spawnSync(process.execPath, ['-e', '']).pid }

const UDID = '1A2B3C4D-0000-4000-8000-000000000001'

/** A simulator's global defaults, as `simctl spawn defaults` reads and writes them */
function simulator(global: Record<string, string> = {}) {
  const lines: string[] = []
  const exec: Exec = async (file, args) => {
    const line = [file, ...args].join(' ')
    lines.push(line)
    const [, verb, key, value] =
      /^xcrun simctl spawn \S+ defaults (read|write|delete) -g (\S+)(?: -bool (YES|NO))?$/.exec(
        line,
      ) ?? []
    if (verb === 'read') {
      if (global[key!] === undefined) {
        throw new ExecFailed(
          line,
          1,
          `The domain/default pair of (kCFPreferencesAnyApplication, ${key}) does not exist`,
        )
      }
      return `${global[key!]}\n`
    }
    if (verb === 'write') global[key!] = value === 'YES' ? '1' : '0'
    else if (verb === 'delete') delete global[key!]
    else throw new Error(`no answer for ${line}`)
    return ''
  }
  return { exec, lines, global }
}

test("applyIosSettings() sets timeFormat in the simulator's global defaults, each key read first, and restoreIosSettings() puts them back, a key that had none taken away", async () => {
  const sim = simulator({ AppleICUForce12HourTime: '1' })

  const previous = await applyIosSettings(sim.exec, UDID, {
    timeFormat: '24h',
    timeZone: 'Asia/Tokyo',
  })

  assert.deepEqual(sim.global, { AppleICUForce24HourTime: '1', AppleICUForce12HourTime: '0' })
  assert.deepEqual(previous, {
    'ios/AppleICUForce24HourTime': null,
    'ios/AppleICUForce12HourTime': '1',
  })
  assert.deepEqual(sim.lines, [
    `xcrun simctl spawn ${UDID} defaults read -g AppleICUForce24HourTime`,
    `xcrun simctl spawn ${UDID} defaults write -g AppleICUForce24HourTime -bool YES`,
    `xcrun simctl spawn ${UDID} defaults read -g AppleICUForce12HourTime`,
    `xcrun simctl spawn ${UDID} defaults write -g AppleICUForce12HourTime -bool NO`,
  ])

  await restoreIosSettings(sim.exec, UDID, previous)

  assert.deepEqual(sim.global, { AppleICUForce12HourTime: '1' })
})

test('applyIosSettings() with 12h forces 12 hours and takes 24 off; with nothing to set it reads nothing', async () => {
  const sim = simulator()
  await applyIosSettings(sim.exec, UDID, { timeFormat: '12h' })
  assert.deepEqual(sim.global, { AppleICUForce12HourTime: '1', AppleICUForce24HourTime: '0' })

  const none = simulator()
  assert.deepEqual(
    await applyIosSettings(none.exec, UDID, { animations: 'off', timeZone: 'UTC' }),
    {},
  )
  assert.deepEqual(none.lines, [])
})

test('applyIosSettings() that fails puts back what it set so far, and fails as it did', async () => {
  const sim = simulator()
  const failing: Exec = async (file, args, input, env) => {
    if (args.includes('AppleICUForce12HourTime') && args.includes('write')) {
      throw new ExecFailed('', 1, 'cfprefsd is gone')
    }
    return sim.exec(file, args, input, env)
  }
  await assert.rejects(applyIosSettings(failing, UDID, { timeFormat: '24h' }), /cfprefsd is gone/)
  assert.deepEqual(sim.global, {})
})

test("iosLaunchEnvironment() is the App's TZ for timeZone, which its launch takes: iOS has one zone for the whole simulator, this Mac's", () => {
  assert.deepEqual(iosLaunchEnvironment({ timeZone: 'Asia/Tokyo', timeFormat: '24h' }), {
    TZ: 'Asia/Tokyo',
  })
  assert.deepEqual(iosLaunchEnvironment({ animations: 'off' }), {})
})

test('notSetOnIos() says each setting iOS has none of, with why: animations', () => {
  assert.deepEqual(notSetOnIos({ animations: 'off', timeZone: 'UTC' }), [
    'animations: off is not set on iOS, which has no setting that turns animations off; XCUITest waits for them to end',
  ])
  assert.deepEqual(notSetOnIos({ timeFormat: '24h' }), [])
})

test('setOnIos() is the settings iOS has, which a session says it set', () => {
  assert.deepEqual(setOnIos({ animations: 'off', timeFormat: '24h', timeZone: 'UTC' }), {
    timeFormat: '24h',
    timeZone: 'UTC',
  })
})

test('with a simulator to keep them for, each global default is kept outside it before it changes, with what it held and what turtle set; restore forgets them once all are back (doctor-settings-leftover)', async () => {
  const sim = simulator({ AppleICUForce12HourTime: '1' })
  const seen: unknown[] = []
  const exec: Exec = async (file, args) => {
    if (args.includes('write')) seen.push(keptSettings(UDID)?.places)
    return sim.exec(file, args)
  }

  const previous = await applyIosSettings(exec, UDID, { timeFormat: '24h' }, { id: UDID, by: ME })
  const kept = keptSettings(UDID)
  await restoreIosSettings(exec, UDID, previous, { id: UDID, by: ME })

  assert.deepEqual(seen.slice(0, 2), [
    { 'ios/AppleICUForce24HourTime': { was: null, set: '1' } },
    {
      'ios/AppleICUForce24HourTime': { was: null, set: '1' },
      'ios/AppleICUForce12HourTime': { was: '1', set: '0' },
    },
  ])
  assert.deepEqual([kept?.by, kept?.settings], [ME, { timeFormat: '24h' }])
  assert.equal(existsSync(keptFile(UDID)), false)
  assert.deepEqual(sim.global, { AppleICUForce12HourTime: '1' })

  // A case that sets nothing iOS keeps in its defaults keeps nothing
  await applyIosSettings(sim.exec, UDID, { timeZone: 'UTC' }, { id: UDID, by: ME })
  assert.equal(existsSync(keptFile(UDID)), false)
})

test('what a turtle stopped before it put them back left on a simulator, the next one that sets settings on it puts back first, and reads the simulator as it was then; putBackIosSettings leaves a default changed since (doctor-settings-leftover)', async () => {
  const sim = simulator({ AppleICUForce12HourTime: '1' })
  await applyIosSettings(sim.exec, UDID, { timeFormat: '24h' }, { id: UDID, by: GONE })

  const previous = await applyIosSettings(
    sim.exec,
    UDID,
    { timeFormat: '24h' },
    { id: UDID, by: ME },
  )

  assert.deepEqual(previous, {
    'ios/AppleICUForce24HourTime': null,
    'ios/AppleICUForce12HourTime': '1',
  })
  assert.deepEqual(keptSettings(UDID)?.by, ME)

  // The person turned forced 24 hours off since: that one is theirs
  sim.global.AppleICUForce24HourTime = '0'
  const done = await putBackIosSettings(sim.exec, UDID, keptSettings(UDID)!)

  assert.deepEqual(done, [
    { at: 'ios/AppleICUForce12HourTime', was: '0', now: '1', changed: true },
    { at: 'ios/AppleICUForce24HourTime', was: '0', now: '0', changed: false },
  ])
  assert.deepEqual(sim.global, { AppleICUForce12HourTime: '1', AppleICUForce24HourTime: '0' })
})

test("a simulator whose global defaults another turtle running now holds, a timeFormat set on it is refused, DEVICE_NOT_READY naming the holder, and nothing is read or written; a timeZone alone, the App's, is not (settings-two-turtles-one-device)", async () => {
  const theirs = { pid: process.ppid }
  const sim = simulator()
  await applyIosSettings(sim.exec, UDID, { timeFormat: '24h' }, { id: UDID, by: theirs })
  const before = sim.lines.length

  await assert.rejects(
    applyIosSettings(sim.exec, UDID, { timeFormat: '12h' }, { id: UDID, by: ME }),
    (error: TurtleError) =>
      error.code === 'DEVICE_NOT_READY' &&
      error.message.startsWith(
        `device ${UDID} has settings set by the turtle running now as pid ${process.ppid}`,
      ),
  )
  const zone = await applyIosSettings(
    sim.exec,
    UDID,
    { timeZone: 'Asia/Tokyo' },
    { id: UDID, by: ME },
  )

  assert.deepEqual(sim.lines.slice(before), [])
  assert.deepEqual(zone, {})
  assert.deepEqual(keptSettings(UDID)?.by, theirs)
})

test('a simulator that cannot be read, one shutting down, is no default it has none of: putBackIosSettings throws, and what is kept stays for device restore; what is kept names only what stays on the simulator (doctor-settings-leftover, review)', async () => {
  const sim = simulator({ AppleICUForce12HourTime: '1' })
  await applyIosSettings(
    sim.exec,
    UDID,
    { timeFormat: '24h', timeZone: 'Asia/Tokyo', animations: 'off' },
    { id: UDID, by: GONE },
  )
  assert.deepEqual(keptSettings(UDID)?.settings, { timeFormat: '24h' })

  const down: Exec = async (file, args) => {
    const line = [file, ...args].join(' ')
    throw new ExecFailed(line, 149, 'Unable to lookup in current state: Shutdown')
  }
  await assert.rejects(putBackIosSettings(down, UDID, keptSettings(UDID)!), /current state/)
  await assert.rejects(
    applyIosSettings(down, UDID, { timeFormat: '12h' }, { id: UDID, by: ME }),
    /current state/,
  )
  assert.deepEqual(keptSettings(UDID)?.by, GONE)
})

test("a run in the session whose timeFormat the simulator has sets its case's over it, kept by the session, and puts back the session's, whose close puts back what the simulator held before it; a case that names no zone launches the App in the session's; a run in another session is refused still (run-in-session-own-settings, settings-mid-case)", async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'turtle-project-'))
  const sim = simulator({ AppleICUForce12HourTime: '1' })
  const opened = { timeFormat: '24h', timeZone: 'Asia/Tokyo' }
  const previous = await applyIosSettings(sim.exec, UDID, opened, { id: UDID, by: ME })
  const launchEnvironment = { TZ: 'Asia/Tokyo', POND: 'on' }
  const { id } = createSession(cwd, {
    project: 'ios-sim',
    device: { id: UDID, platform: 'ios', type: 'simulator', serial: null },
    app: {
      bundleId: 'com.example.app',
      snapshots: join(cwd, '.turtle', 'snapshots'),
      launchEnvironment,
    },
    interrupts: null,
    network: null,
    startedAt: new Date().toISOString(),
    settings: { applied: opened, previous },
  })
  const by = { session: id, cwd }
  handSettings(UDID, ME, by)
  const ofSession = { ...sim.global }
  const kept = keptSettings(UDID)
  const adb = () => assert.fail('no Android here')
  const on = { id: UDID, platform: 'ios' as const, simulator: true, adb, exec: sim.exec }
  const saved = () => findSession(cwd, id)

  await assert.rejects(
    (await runSettings(on, JSON.stringify({ ...by, session: 'ffffff' }))).set({
      timeFormat: '12h',
    }),
    (error: TurtleError) => error.code === 'DEVICE_NOT_READY',
  )
  await setInSession(id, { timeZone: 'UTC' }, { cwd, adb, exec: sim.exec })
  assert.deepEqual(saved().app.launchEnvironment, { TZ: 'UTC', POND: 'on' })

  const settings = await runSettings(on, JSON.stringify(by))
  // The zone the session opened with, not the one turtle settings changed it to since
  assert.deepEqual(iosLaunchEnvironment(settings.applied), { TZ: 'Asia/Tokyo' })
  assert.deepEqual(saved().app.launchEnvironment, launchEnvironment)
  await settings.set({ timeFormat: '12h' })
  assert.deepEqual(iosLaunchEnvironment(settings.applied), { TZ: 'Asia/Tokyo' })
  await settings.set({ timeZone: 'Europe/Paris', animations: 'off' })
  assert.deepEqual(iosLaunchEnvironment(settings.applied), { TZ: 'Europe/Paris' })
  assert.deepEqual(sim.global, { AppleICUForce12HourTime: '1', AppleICUForce24HourTime: '0' })
  assert.deepEqual(keptSettings(UDID)?.by, by)
  assert.deepEqual(saved().changed?.applied, { timeFormat: '12h', timeZone: 'Europe/Paris' })
  await settings.restore()

  assert.deepEqual(ofSession, { AppleICUForce12HourTime: '0', AppleICUForce24HourTime: '1' })
  assert.deepEqual(sim.global, ofSession)
  assert.deepEqual(keptSettings(UDID), kept)
  assert.deepEqual([saved().changed, saved().app.launchEnvironment], [undefined, launchEnvironment])
  const goingOn = await runSettings(on, JSON.stringify(by))
  await restoreIosSettings(sim.exec, UDID, previous, { id: UDID, by })
  assert.deepEqual(sim.global, { AppleICUForce12HourTime: '1' })
  assert.equal(existsSync(keptFile(UDID)), false)
  // Closed now, with the case going on: a zone is the App's, and nothing is kept of it
  saveSession(cwd, { ...saved(), closedAt: new Date().toISOString() })
  await goingOn.set({ timeZone: 'UTC' })
  await goingOn.restore()
  assert.equal(existsSync(keptFile(UDID)), false)
})

test("with more, a timeFormat set again on a simulator goes on from the holder's own: nothing goes back between, and what is kept has what each default held before the first; a timeZone alone reads and writes nothing (settings-mid-case)", async () => {
  const sim = simulator({ AppleICUForce12HourTime: '1' })
  const more = { id: UDID, by: ME, more: true as const }
  const previous = await applyIosSettings(
    sim.exec,
    UDID,
    { timeFormat: '24h' },
    { id: UDID, by: ME },
  )
  const from = sim.lines.length

  const zone = await applyIosSettings(sim.exec, UDID, { timeZone: 'Asia/Tokyo' }, more)
  assert.deepEqual([zone, sim.lines.slice(from)], [{}, []])
  const held = await applyIosSettings(sim.exec, UDID, { timeFormat: '12h' }, more)

  assert.deepEqual(sim.lines.slice(from), [
    `xcrun simctl spawn ${UDID} defaults read -g AppleICUForce12HourTime`,
    `xcrun simctl spawn ${UDID} defaults write -g AppleICUForce12HourTime -bool YES`,
    `xcrun simctl spawn ${UDID} defaults read -g AppleICUForce24HourTime`,
    `xcrun simctl spawn ${UDID} defaults write -g AppleICUForce24HourTime -bool NO`,
  ])
  assert.deepEqual(held, {
    'ios/AppleICUForce12HourTime': '0',
    'ios/AppleICUForce24HourTime': '1',
  })
  assert.deepEqual(keptSettings(UDID)?.settings, { timeFormat: '12h' })
  assert.deepEqual(
    Object.entries(keptSettings(UDID)!.places).map(([at, { was, set }]) => [at, was, set]),
    [
      ['ios/AppleICUForce24HourTime', null, '0'],
      ['ios/AppleICUForce12HourTime', '1', '1'],
    ],
  )

  await restoreIosSettings(sim.exec, UDID, previous, { id: UDID, by: ME })
  assert.deepEqual(sim.global, { AppleICUForce12HourTime: '1' })
  assert.equal(existsSync(keptFile(UDID)), false)
})

test('with more, a simulator that fails half way has back what this call wrote alone, and what is kept as it was; with rest, restore leaves kept what a session set as it opened, what stays on the simulator alone (settings-mid-case)', async () => {
  const sim = simulator()
  const keeping = { id: UDID, by: ME }
  const previous = await applyIosSettings(sim.exec, UDID, { timeFormat: '24h' }, keeping)
  const ofCase = { ...sim.global }
  const kept = keptSettings(UDID)
  const failing: Exec = async (file, args, input, env) => {
    if (args.includes('AppleICUForce24HourTime') && args.includes('NO')) {
      throw new ExecFailed('', 1, 'cfprefsd is gone')
    }
    return sim.exec(file, args, input, env)
  }

  await assert.rejects(
    applyIosSettings(failing, UDID, { timeFormat: '12h' }, { ...keeping, more: true }),
    /cfprefsd is gone/,
  )
  assert.deepEqual(sim.global, ofCase)
  assert.deepEqual(keptSettings(UDID), kept)

  const changed = await applyIosSettings(
    sim.exec,
    UDID,
    { timeFormat: '12h' },
    { ...keeping, more: true },
  )
  await restoreIosSettings(sim.exec, UDID, changed, {
    ...keeping,
    rest: { applied: { timeFormat: '24h', timeZone: 'UTC' }, previous },
  })
  assert.deepEqual(sim.global, ofCase)
  assert.deepEqual(keptSettings(UDID), kept)
})

test("a case's settings on a simulator, its settings: and its steps' together: the defaults go back as it ends, the time zone is the App's, in what it applied; a timeZone alone leaves the simulator be (settings-mid-case)", async () => {
  const sim = simulator({ AppleICUForce12HourTime: '1' })
  const on = {
    id: UDID,
    platform: 'ios' as const,
    simulator: true,
    adb: () => assert.fail('no Android here'),
    exec: sim.exec,
  }

  const zone = caseSettings(on)
  await zone.set({ timeZone: 'Asia/Tokyo' })
  await zone.set({ timeZone: 'Europe/Paris' })
  assert.deepEqual(iosLaunchEnvironment(zone.applied), { TZ: 'Europe/Paris' })
  await zone.restore()
  assert.deepEqual(sim.lines, [])

  const both = caseSettings(on)
  await both.set({ timeFormat: '24h' })
  await both.set({ timeFormat: '12h', timeZone: 'Asia/Tokyo' })
  assert.deepEqual(sim.global, { AppleICUForce12HourTime: '1', AppleICUForce24HourTime: '0' })
  assert.deepEqual(keptSettings(UDID)?.by, ME)
  await both.restore()
  assert.deepEqual(sim.global, { AppleICUForce12HourTime: '1' })
  assert.equal(existsSync(keptFile(UDID)), false)
})

test("on a real iPhone a case sets the zone and the hours, the App's own, which its launch takes, and nothing runs and nothing is kept; timeFormat in a project with no locale is USAGE that says to give it one, in a run and in a run in a session (ios-real-device)", async () => {
  const udid = '00008101-000000000000001E'
  const cwd = tempDir('turtle-project-')
  const adb = () => assert.fail('no Android here')
  const exec = () => assert.fail('it ran a command')
  const on = { id: udid, platform: 'ios' as const, simulator: false, adb, exec }
  const open = (launchArguments?: string[]) =>
    createSession(cwd, {
      project: 'ios-real',
      device: { id: udid, platform: 'ios', type: 'real', serial: null },
      app: {
        bundleId: 'com.example.app',
        snapshots: join(cwd, '.turtle', 'snapshots'),
        ...(launchArguments && { launchArguments }),
      },
      interrupts: null,
      network: null,
      startedAt: new Date().toISOString(),
    }).id
  const french = localeArguments('fr')
  const id = open(french)

  for (const within of [undefined, JSON.stringify({ session: id, cwd })]) {
    const settings = await runSettings({ ...on, locale: 'fr' }, within)
    await settings.set({ animations: 'off', timeFormat: '24h', timeZone: 'Asia/Tokyo' })
    assert.deepEqual(iosLaunchEnvironment(settings.applied), { TZ: 'Asia/Tokyo' })
    assert.equal(settings.applied.timeFormat, '24h')
    if (within !== undefined) {
      assert.deepEqual(findSession(cwd, id).app.launchArguments, withHours(french, '24h'))
    }
    await settings.restore()
    assert.equal(existsSync(keptFile(udid)), false)
  }
  assert.deepEqual(findSession(cwd, id).app.launchArguments, french)

  const plain = open()
  for (const within of [undefined, JSON.stringify({ session: plain, cwd })]) {
    const settings = await runSettings(on, within)
    await settings.set({ timeZone: 'Asia/Tokyo' })
    await assert.rejects(settings.set({ timeFormat: '24h' }), (error: TurtleError) => {
      assert.equal(error.code, 'USAGE')
      assert.match(error.message, /^timeFormat on a real iPhone takes a project with a locale/)
      assert.match(error.hint ?? '', /locale/)
      return true
    })
    await settings.restore()
  }
})
