// The App's log, its language and its launch on an iOS simulator (ios-logs-locale-settings), on
// the fake simulator of tests/support/fake-simulator.ts. The events are as `log show --style
// ndjson` wrote them on an iPhone 16 simulator (iOS 18.3) for an App made up for the purpose,
// Example, which logs with Logger and NSLog and crashes on an index out of range.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  appLog,
  type Exec,
  launch,
  localeArguments,
  withHours,
  simulatorLanguage,
} from '../../src/engine/ios-app.ts'
import { crashIn } from '../../src/report/triage.ts'
import { APP, fakeExec, simulator, UDID } from '../support/fake-simulator.ts'

/** An event of `log show --style ndjson`, the fields turtle reads */
function event(
  timestamp: string,
  messageType: string,
  eventMessage: string,
  more: Partial<
    Record<'subsystem' | 'category' | 'senderImagePath' | 'processID' | 'threadID', string>
  > = {},
) {
  return JSON.stringify({
    timestamp,
    messageType,
    eventType: 'logEvent',
    eventMessage,
    subsystem: '',
    category: '',
    processID: '70793',
    threadID: '50002793',
    senderImagePath: '/System/Library/Frameworks/Foundation.framework/Foundation',
    ...more,
  })
}

/** The App's events, its own sender the bundle's executable; and launchd's of its crash */
function events(app: string) {
  const own = { senderImagePath: `${app}/Example` }
  return [
    event('2026-12-08 19:26:46.900000+0800', 'Info', 'before the window', {
      ...own,
      subsystem: 'com.example.app',
      category: 'start',
    }),
    event('2026-12-08 19:26:48.324667+0800', 'Info', 'started', {
      ...own,
      subsystem: 'com.example.app',
      category: 'start',
    }),
    event('2026-12-08 19:26:48.324971+0800', 'Default', 'an NSLog line'),
    event('2026-12-08 19:26:49.100000+0800', 'Error', 'sync failed\nretrying in 5 s', {
      ...own,
      subsystem: 'com.example.app',
      category: 'sync',
    }),
    event(
      '2026-12-08 19:27:46.967137+0800',
      'Default',
      'Swift/ContiguousArrayBuffer.swift:675: Fatal error: Index out of range',
      { senderImagePath: '/usr/lib/swift/libswiftCore.dylib' },
    ),
    event(
      '2026-12-08 19:27:46.967500+0800',
      'Default',
      'exited due to SIGTRAP | sent by exc handler[70793], ran for 59897ms',
      {
        subsystem: `user/502/UIKitApplication:${APP}[3d81][rb-legacy] [70793]`,
        processID: '97624',
        threadID: '50010530',
        senderImagePath: '/sbin/launchd_sim',
      },
    ),
    '{}',
  ].join('\n')
}

/** The log show line appLog() runs, from `start` */
function logShow(app: string, start: string) {
  const own =
    `process == "Example" AND (senderImagePath BEGINSWITH "${app}/" OR sender IN ` +
    '{"Foundation", "libswiftCore.dylib"} OR (sender == "CoreFoundation" AND eventMessage ' +
    'CONTAINS "Terminating app due to uncaught exception")) AND NOT subsystem BEGINSWITH "com.apple."'
  const died =
    `process == "launchd_sim" AND subsystem CONTAINS "/UIKitApplication:${APP}[" AND ` +
    'eventMessage BEGINSWITH "exited due to SIG"'
  return (
    `xcrun simctl spawn ${UDID} log show --start ${start} --info --debug --style ndjson ` +
    `--predicate (${own}) OR (${died})`
  )
}

test("appLog() reads the simulator's log of the App since `since` with log show: its own lines, by its executable, those its bundle sent, NSLog's and Swift's runtime's, and launchd's of its process ending on a signal; written as logcat writes them, so that what reads Android's reads it, a line of the message a line", async () => {
  const sim = simulator()
  const since = Date.parse('2026-12-08T19:26:48.000+08:00')
  const line = logShow(sim.app, '2026-12-08 11:26:48+0000')
  const { exec, lines } = fakeExec(sim, { [line]: events(sim.app) })

  const log = await appLog(exec, UDID, APP, since)

  assert.ok(lines.includes(line), lines.join('\n'))
  assert.equal(
    log,
    [
      '12-08 19:26:48.324 70793 50002793 I com.example.app:start: started',
      '12-08 19:26:48.324 70793 50002793 I Foundation: an NSLog line',
      '12-08 19:26:49.100 70793 50002793 E com.example.app:sync: sync failed',
      '12-08 19:26:49.100 70793 50002793 E com.example.app:sync: retrying in 5 s',
      '12-08 19:27:46.967 70793 50002793 F libswiftCore.dylib: Swift/ContiguousArrayBuffer.swift:675: Fatal error: Index out of range',
      `12-08 19:27:46.967 70793 50010530 F launchd: ${APP} exited due to SIGTRAP | sent by exc handler[70793], ran for 59897ms`,
      '',
    ].join('\n'),
  )
})

test('appLog() keeps the last lines, as many as asked', async () => {
  const sim = simulator()
  const since = Date.parse('2026-12-08T19:26:48.000+08:00')
  const { exec } = fakeExec(sim, {
    [logShow(sim.app, '2026-12-08 11:26:48+0000')]: events(sim.app),
  })

  const log = await appLog(exec, UDID, APP, since, 2)

  assert.deepEqual(log.split('\n').slice(0, -1).length, 2)
  assert.match(log, /^12-08 19:27:46\.967 .* Fatal error/)
})

test("crashIn() finds an iOS App's crash in its log: launchd's line of its process ending on a signal, with what Swift's runtime or an uncaught exception said before it; a SIGKILL or a SIGTERM is no crash, which a stop or the system's sends", async () => {
  const sim = simulator()
  const since = Date.parse('2026-12-08T19:26:48.000+08:00')
  const { exec } = fakeExec(sim, {
    [logShow(sim.app, '2026-12-08 11:26:48+0000')]: events(sim.app),
  })
  const log = await appLog(exec, UDID, APP, since)

  assert.equal(
    crashIn(log, 'zh'),
    'SIGTRAP（Swift/ContiguousArrayBuffer.swift:675: Fatal error: Index out of range）',
  )
  assert.equal(
    crashIn(log, 'en'),
    'SIGTRAP (Swift/ContiguousArrayBuffer.swift:675: Fatal error: Index out of range)',
  )
  const thrown = [
    "12-08 19:27:46.967 70793 50002793 F CoreFoundation: *** Terminating app due to uncaught exception 'NSInvalidArgumentException', reason: 'bad'",
    `12-08 19:27:46.967 70793 50010530 F launchd: ${APP} exited due to SIGABRT | sent by exc handler[70793], ran for 59897ms`,
  ].join('\n')
  assert.equal(
    crashIn(thrown, 'en'),
    "SIGABRT (*** Terminating app due to uncaught exception 'NSInvalidArgumentException', reason: 'bad')",
  )
  const alone = `12-08 19:27:46.967 70793 50010530 F launchd: ${APP} exited due to SIGSEGV | sent by exc handler[70793], ran for 59897ms`
  assert.equal(crashIn(alone, 'zh'), 'SIGSEGV（没有说原因）')
  assert.equal(crashIn(alone, 'en'), 'SIGSEGV (no reason said)')
  const killed = `12-08 19:27:46.967 70793 50010530 F launchd: ${APP} exited due to SIGKILL | sent by launchd_sim[1], ran for 5ms`
  assert.equal(crashIn(killed, 'zh'), undefined)
})

test('launch() gives simctl launch the arguments and, as SIMCTL_CHILD_ variables, the environment the App starts with', async () => {
  const sim = simulator()
  const envs: (Record<string, string> | undefined)[] = []
  const { exec: fake, lines } = fakeExec(sim)
  const exec: Exec = (file, args, input, env) => {
    envs.push(env)
    return fake(file, args, input)
  }

  await launch(exec, UDID, APP, {
    arguments: ['-AppleLanguages', '(fr)', '-AppleLocale', 'fr'],
    environment: { TZ: 'Asia/Tokyo' },
  })
  await launch(exec, UDID, APP)

  assert.deepEqual(lines, [
    `xcrun simctl launch ${UDID} ${APP} -AppleLanguages (fr) -AppleLocale fr`,
    `xcrun simctl launch ${UDID} ${APP}`,
  ])
  assert.deepEqual(envs, [{ SIMCTL_CHILD_TZ: 'Asia/Tokyo' }, undefined])
})

test("localeArguments() are the launch arguments that put the App alone in a language: AppleLanguages, a list of the tag, and AppleLocale, its region after an underscore, as Foundation's identifiers have it", () => {
  assert.deepEqual(localeArguments('fr'), ['-AppleLanguages', '(fr)', '-AppleLocale', 'fr'])
  assert.deepEqual(localeArguments('en-US'), [
    '-AppleLanguages',
    '(en-US)',
    '-AppleLocale',
    'en_US',
  ])
  assert.deepEqual(localeArguments('zh-Hans-CN'), [
    '-AppleLanguages',
    '(zh-Hans-CN)',
    '-AppleLocale',
    'zh-Hans_CN',
  ])
  assert.deepEqual(localeArguments('es-419'), [
    '-AppleLanguages',
    '(es-419)',
    '-AppleLocale',
    'es_419',
  ])
  assert.deepEqual(localeArguments('zh-Hant'), [
    '-AppleLanguages',
    '(zh-Hant)',
    '-AppleLocale',
    'zh-Hant',
  ])
})

test("withHours() gives the App's clock its hours by the keyword of AppleLocale, in place of one it has, whatever the locale's region and script; undefined takes it away; arguments with no AppleLocale stay as they are (ios-real-device)", () => {
  const english = localeArguments('en')
  const at = (locale: string) => ['-AppleLanguages', '(en)', '-AppleLocale', locale]

  assert.deepEqual(withHours(english, '24h'), at('en@hours=h23'))
  assert.deepEqual(withHours(english, '12h'), at('en@hours=h12'))
  assert.deepEqual(withHours(withHours(english, '24h'), '12h'), at('en@hours=h12'))
  assert.deepEqual(withHours(withHours(english, '24h'), undefined), english)
  assert.equal(withHours(localeArguments('zh-Hans-CN'), '24h')[3], 'zh-Hans_CN@hours=h23')
  const more = [...english, '-TurtleProxy', 'fd00::2:50001']
  assert.deepEqual(withHours(more, '24h'), [...at('en@hours=h23'), '-TurtleProxy', 'fd00::2:50001'])
  assert.deepEqual(withHours(['-TurtleProxy', 'x'], '24h'), ['-TurtleProxy', 'x'])
})

test("simulatorLanguage() is the simulator's own first language, as its global AppleLanguages lists them; '' where it has none", async () => {
  const sim = simulator()
  const read = `xcrun simctl spawn ${UDID} defaults read -g AppleLanguages`
  const { exec } = fakeExec(sim, { [read]: '(\n    "en-US",\n    "zh-Hans-SG"\n)\n' })
  assert.equal(await simulatorLanguage(exec, UDID), 'en-US')

  const none = fakeExec(sim, { [read]: '' })
  assert.equal(await simulatorLanguage(none.exec, UDID), '')
})
