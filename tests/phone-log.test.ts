// The log of a real iPhone's App (ios-real-device): turtle listens to mobilecli device logs from the
// start, as iOS keeps none a Mac can read later, and says from the process and the crash reports
// that the App died. The first two entries are as mobilecli 1.0.27 wrote them for Pond on an iPhone
// with iOS 27.2.1, their times and pids made up. The others have their form and were NOT recorded: a
// line of the App's own, Swift's fatal error and an uncaught exception. Nor was the list of crash
// reports, which is as internal/cli/device_crashes.go and internal/devices/common.go of mobilecli
// write it.
import assert from 'node:assert/strict'
import childProcess, { type ChildProcess, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseCase } from '../src/case/load.ts'
import { type Exec, ExecFailed } from '../src/engine/ios-app.ts'
import { terminate } from '../src/engine/ios-device.ts'
import { CaseEvidence, type StepSources } from '../src/evidence.ts'
import {
  follow,
  type Kept,
  keptOf,
  logHere,
  readKept,
  startPhoneLog,
  phoneAppLog,
} from '../src/phone-log.ts'
import { crashIn, goneIn, triage } from '../src/report/triage.ts'
import { sessionProcesses } from '../src/session/mobilecli.ts'
import {
  APP,
  crashList,
  crashReport,
  iphone,
  NO_PHONE,
  PHONE,
  phoneExec,
} from './support/fake-iphone.ts'
import { tempDir } from './support/temp.ts'

const entry = (time: string, message: string, more: object = {}) => ({
  timestamp: `2026-12-17 ${time}+0800`,
  message,
  level: 'Debug',
  pid: 4321,
  process: 'Example',
  ...more,
})
const APPLE = [
  entry('17:12:13.590385', 'endpoint <private> has nothing to cleanup, no protocol instance', {
    subsystem: 'com.apple.network',
    category: 'endpoint',
  }),
  entry('17:12:13.590422', 'endpoint <private> has nothing to cleanup, no protocol instance', {
    subsystem: 'com.apple.network',
    category: 'endpoint',
  }),
]
const OWN = entry('17:12:14.100000', 'cart saved', {
  level: 'Default',
  subsystem: 'com.example.app',
  category: 'cart',
})
const FATAL = entry('17:12:15.200000', 'Example/Cart.swift:12: Fatal error: no cart', {
  level: 'Fault',
})

/** A mobilecli whose device logs writes these entries, then stays on till it is stopped, and
 *  notes how it ended */
function logging(entries: object[]): { binary: string; ended: string; started: string } {
  const dir = tempDir('turtle-phone-log-')
  const binary = join(dir, 'mobilecli.cjs')
  const [ended, started] = [join(dir, 'ended'), join(dir, 'started')]
  writeFileSync(
    binary,
    `#!${process.execPath}
const { writeFileSync } = require('node:fs')
writeFileSync(${JSON.stringify(started)}, process.argv.slice(2).join(' '))
process.on('SIGINT', () => { writeFileSync(${JSON.stringify(ended)}, 'SIGINT'); process.exit() })
process.stdout.write(${JSON.stringify(entries.map((each) => `${JSON.stringify(each)}\n`).join(''))})
setInterval(() => {}, 1000)
`,
    { mode: 0o755 },
  )
  return { binary, ended, started }
}

async function until(holds: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (holds()) return
    await sleep(50)
  }
  assert.fail(`not in 5 s: ${what}`)
}

const crashes = (...ids: string[]) => crashList(ids)

/** The iPhone with its App, and mobilecli's list of crash reports, one list a call, the last again;
 *  its clock shows `ahead` minutes more than this Mac's, as in another time zone */
function dying(phone: ReturnType<typeof iphone>, lists: string[], ahead = 0) {
  const faked = phoneExec(phone)
  const asked: string[] = []
  return {
    phone,
    asked,
    exec: async (file: string, args: readonly string[]) => {
      if (file !== 'mobilecli') return faked.exec(file, args)
      asked.push(args.slice(2).join(' '))
      if (args[2] === 'get') return crashReport(args[3]!, ahead)
      return lists.length > 1 ? lists.shift()! : lists[0]!
    },
  }
}

const kept = (...entries: object[]): Kept[] => {
  const keep = keptOf('Example')
  return entries.flatMap((each) => keep(JSON.stringify(each), 1000) ?? [])
}
const read = (
  { exec }: { exec: ReturnType<typeof dying>['exec'] },
  entries: Kept[],
  since = 0,
  lines?: number,
) =>
  phoneAppLog(
    { run: exec, binary: 'mobilecli', crashWait: 60 },
    { udid: PHONE, bundleId: APP, entries },
    since,
    lines,
  )

test("keptOf() keeps the App's own lines as logcat writes them, and of Apple's frameworks none: only since when each process of the App runs; Swift's fatal error and an uncaught exception are F, and what is no entry is left out", () => {
  const keep = keptOf('Example')
  const raised = entry('17:12:15.300000', '*** Terminating app due to uncaught exception: none', {
    level: 'Error',
  })
  const lines = [...APPLE, OWN, FATAL, raised, entry('17:12:20.000000', 'a\nb', { pid: 5000 })]

  assert.deepEqual(
    lines.map((line) => keep(JSON.stringify(line), 1000)),
    [
      { at: 1000, pid: 4321, time: '2026-12-17 17:12:13.590' },
      undefined,
      {
        at: 1000,
        pid: 4321,
        time: '2026-12-17 17:12:14.100',
        line: '12-17 17:12:14.100 4321 4321 I com.example.app:cart: cart saved',
      },
      {
        at: 1000,
        pid: 4321,
        time: '2026-12-17 17:12:15.200',
        line: '12-17 17:12:15.200 4321 4321 F Example: Example/Cart.swift:12: Fatal error: no cart',
      },
      {
        at: 1000,
        pid: 4321,
        time: '2026-12-17 17:12:15.300',
        line: '12-17 17:12:15.300 4321 4321 F Example: *** Terminating app due to uncaught exception: none',
      },
      {
        at: 1000,
        pid: 5000,
        time: '2026-12-17 17:12:20.000',
        line: '12-17 17:12:20.000 5000 5000 D Example: a\n12-17 17:12:20.000 5000 5000 D Example: b',
      },
    ],
  )
  for (const other of ['{', '  "status": "error",', '', '"text"']) {
    assert.equal(keep(other, 1000), undefined)
  }
})

test('phoneAppLog() of an App that runs is its lines since the time, by when this Mac had them, the last of them; mobilecli is not asked for crash reports', async () => {
  const phone = dying(iphone(), [])
  const entries = kept(...APPLE, OWN, FATAL).map((each, n) => ({ ...each, at: 1000 + n }))

  assert.match(await read(phone, entries), /cart saved\n.*Fatal error: no cart\n$/)
  assert.doesNotMatch(await read(phone, entries, 1002), /cart saved/)
  assert.doesNotMatch(await read(phone, entries, 0, 1), /cart saved/)
  assert.equal(await read(phone, entries, 2000), '')
  assert.deepEqual(phone.asked, [])
})

test("phoneAppLog() of an App whose process is gone has a line for the crash report iOS wrote of it, waited for a moment, not for an older one or another App's, after what the App said last; a failure's triage and a session read the crash from it", async () => {
  const phone = dying(iphone({ running: false }), [
    crashes('Example-2026-12-17-171200.ips', 'Other-2026-12-17-171215.ips'),
    crashes('Example-2026-12-17-171200.ips', 'Example-2026-12-17-171215.ips'),
  ])

  const log = await read(phone, kept(...APPLE, OWN, FATAL))

  assert.deepEqual(phone.asked, [
    `list --device ${PHONE}`,
    `get Example-2026-12-17-171200.ips --device ${PHONE}`,
    `list --device ${PHONE}`,
    `get Example-2026-12-17-171215.ips --device ${PHONE}`,
  ])
  assert.equal(
    log.trim().split('\n').at(-1),
    `12-17 17:12:15.999 4321 4321 F turtle: ${APP} crashed: crash report Example-2026-12-17-171215.ips`,
  )
  assert.equal(
    crashIn(log, 'en'),
    'crash report Example-2026-12-17-171215.ips (Example/Cart.swift:12: Fatal error: no cart)',
  )
  assert.equal(
    crashIn(log, 'zh'),
    '崩溃报告 Example-2026-12-17-171215.ips（Example/Cart.swift:12: Fatal error: no cart）',
  )
  assert.equal(goneIn(log), undefined)
})

test("a crash report is the App's by the moment it was written, whatever time zone the iPhone is in, which its name has the time in: one of now is found, and one of 40 minutes ago is not taken for it; where it cannot be read, its name is gone by (S4 of the review)", async () => {
  const of = (ahead: number, id: string) =>
    read(dying(iphone({ running: false }), [crashes(id)], ahead), kept(...APPLE, OWN))

  // In the Mac's time, as the App's own lines are
  const last =
    /cart saved\n12-17 17:12:15\.999 4321 4321 F turtle: \S+ crashed: crash report \S+\n$/
  assert.match(await of(-60, 'Example-2026-12-17-161215.ips'), last)
  assert.match(await of(60, 'Example-2026-12-17-181215.ips'), last)
  assert.match(await of(13 * 60, 'Example-2026-12-18-061215.ips'), last)
  assert.match(await of(60, 'Example-2026-12-17-173200.ips'), /iOS has no crash report of it\n$/)

  const { exec } = dying(iphone({ running: false }), [crashes('Example-2026-12-17-171215.ips')])
  const unread = async (file: string, args: readonly string[]) =>
    args[2] === 'get' ? '{ "status": "error" }' : exec(file, args)
  assert.match(await read({ exec: unread }, kept(...APPLE, OWN)), last)
})

test('phoneAppLog() of an App that crashed and runs again has the crash too, between the lines of the two processes', async () => {
  const again = entry('17:13:00.000000', 'cart read', { pid: 5000, level: 'Info' })
  const phone = dying(iphone(), [crashes('Example-2026-12-17-171216.ips')])

  const lines = (await read(phone, kept(...APPLE, FATAL, again))).trim().split('\n')

  assert.match(lines[0]!, /Fatal error: no cart$/)
  assert.match(lines[1]!, /^12-17 17:12:16\.999 4321 4321 F turtle: .* crash report /)
  assert.match(lines[2]!, /5000 I Example: cart read$/)
})

test('phoneAppLog() of an App whose process is gone with no crash report, killed say, or where mobilecli lists none, says that it is gone, and not that it crashed; one that turtle stopped, and one it never saw run, are not gone', async () => {
  const refusing = {
    exec: async (file: string, args: readonly string[]) => {
      if (file !== 'mobilecli') return phoneExec(iphone({ running: false })).exec(file, args)
      throw new ExecFailed('mobilecli', 1, 'no device', '')
    },
  }
  const unlisted = [crashes(), '{ "status": "ok" }', 'not JSON'].map((list) =>
    dying(iphone({ running: false }), [list]),
  )
  for (const phone of [...unlisted, refusing]) {
    const log = await read(phone, kept(...APPLE))
    assert.equal(
      log,
      `12-17 17:12:13.590 4321 4321 F turtle: ${APP} is not running, and iOS has no crash report of it\n`,
    )
    assert.equal(crashIn(log, 'zh'), undefined)
    assert.match(goneIn(log) ?? '', /^is not running, /)
  }
  assert.equal(await read(refusing, []), '')

  const stopped = dying(iphone(), [crashes()])
  stopped.phone.pid = 4399
  await terminate(stopped.exec, PHONE, APP)
  assert.equal(
    await read(stopped, kept(entry('17:12:13.590385', 'a', { pid: 4399 }))),
    `12-17 17:12:13.590 4399 4399 D Example: a\n`,
  )
})

test('phoneAppLog() of an iPhone out of reach, its cable out say, is what was heard till then, with a last line that says whether the App still runs is not known, and not that it is gone; nor is it where only the crash reports cannot be asked for (R3 of the review)', async () => {
  const entries = kept(...APPLE, OWN)
  const app = { udid: PHONE, bundleId: APP, entries }
  const away = async () => {
    throw NO_PHONE(PHONE)
  }

  const log = await phoneAppLog({ run: away, binary: 'mobilecli' }, app, 0)

  assert.match(
    log,
    /cart saved\n.* W turtle: the iPhone did not answer, so whether \S+ still runs is not known\n$/,
  )
  assert.equal(goneIn(log), undefined)

  // It went away once it had said that the App is gone
  const { exec } = dying(iphone({ running: false }), [])
  let asked = 0
  const half = async (file: string, args: readonly string[]) => {
    asked += 1
    return asked > 2 ? away() : exec(file, args)
  }
  const last = await phoneAppLog({ run: half, binary: 'mobilecli', crashWait: 0 }, app, 0)
  assert.match(last, /cart saved\n.* F turtle: \S+ is not running\b.*\n$/)
})

test("phoneAppLog() where this Mac lost the address the App's requests went to tunnel by has a last line that says so, at the time it went, kept whatever the App said since; a failure's triage puts it down to that, not to the App (ios-real-device)", async () => {
  const { exec } = dying(iphone(), [])
  const entries = kept(...APPLE, OWN)
  const cut = new Date(2026, 11, 17, 17, 12, 13, 950).getTime()

  const log = await phoneAppLog(
    { run: exec, binary: 'mobilecli' },
    { udid: PHONE, bundleId: APP, entries, cut },
    0,
    1,
  )

  assert.match(
    log,
    /^12-17 17:12:13\.950 4321 4321 W turtle: this Mac's address on the iPhone's cable is gone, which the App's requests went to tunnel by: they reach nothing from then on\n$/,
  )
  const dir = tempDir('turtle-triage-')
  writeFileSync(join(dir, 'logs.txt'), log)
  const failure = { step: 2, code: 'ASSERTION_FAILED', message: 'nothing matched', expect: null }
  const said = triage(failure as Parameters<typeof triage>[0], dir, 'ios', 'zh')
  const english = triage(failure as Parameters<typeof triage>[0], dir, 'ios', 'en')
  rmSync(dir, { recursive: true })
  assert.deepEqual([said.category, said.code], ['environment', 'DEVICE_NOT_READY'])
  assert.match(said.reason, /^App 到 tunnel 的路在 12-17 17:12:13 断了/)
  assert.deepEqual([english.category, english.code], ['environment', 'DEVICE_NOT_READY'])
  assert.match(english.reason, /^The App's way to tunnel was cut at 12-17 17:12:13 \(logs\.txt\)/)
})

test("phoneAppLog() of a case tunnel had no request of ends with a line that says so, and a failure's triage adds it to its reason, whose category stays; where the way to tunnel is cut, that is said alone (ios-net-real-device)", async () => {
  const { exec } = dying(iphone(), [])
  const app = { udid: PHONE, bundleId: APP, entries: kept(...APPLE, OWN), quiet: true }
  const reach = { run: exec, binary: 'mobilecli' }
  const failure = { step: 2, code: 'ASSERTION_FAILED', message: 'nothing matched', expect: null }
  const said = (log: string, lang: 'en' | 'zh') => {
    const dir = tempDir('turtle-triage-')
    writeFileSync(join(dir, 'logs.txt'), log)
    return triage(failure as Parameters<typeof triage>[0], dir, 'ios', lang)
  }

  const log = await phoneAppLog(reach, app, 0)
  const loud = await phoneAppLog(reach, { ...app, quiet: false }, 0)

  assert.match(log, /cart saved\n.* 4321 4321 W turtle: tunnel has had no request yet: [^\n]*\n$/)
  assert.doesNotMatch(loud, /tunnel has had no request/)
  for (const [lang, added] of [
    ['en', /\. Tunnel had no request of this case: .*npx turtle doctor\)$/],
    ['zh', /。这条用例里 tunnel 一条请求都没收到：.*npx turtle doctor）$/],
  ] as const) {
    const [quiet, without] = [said(log, lang), said(loud, lang)]
    assert.match(quiet.reason, added)
    assert.deepEqual({ ...quiet, reason: quiet.reason.replace(added, '') }, without)
  }

  const cut = await phoneAppLog(reach, { ...app, cut: Date.now() }, 0)
  assert.match(cut, /they reach nothing from then on\n$/)
  assert.doesNotMatch(cut, /tunnel has had no request/)
})

test("phoneAppLog() has a line, at its time, for each time turtle ended mobilecli's agent that did not get ready and started it again, among the App's own: a step's logs.txt says so (ios-real-device)", async () => {
  const { exec } = dying(iphone(), [])
  const entries = kept(...APPLE, OWN)
  const restarted = new Date(2026, 11, 21, 13, 58, 29, 120).getTime()

  const log = await phoneAppLog(
    { run: exec, binary: 'mobilecli' },
    { udid: PHONE, bundleId: APP, entries, restarts: [restarted] },
    0,
  )

  assert.match(
    log,
    /\n12-21 13:58:29\.120 4321 4321 W turtle: mobilecli's agent on the iPhone did not get ready; turtle ended it and started it again\n$/,
  )
  const before = await phoneAppLog(
    { run: exec, binary: 'mobilecli' },
    { udid: PHONE, bundleId: APP, entries, restarts: [restarted] },
    restarted + 1,
  )
  assert.doesNotMatch(before, /did not get ready/)
})

test('phoneAppLog() asks again where a call of devicectl has not answered by half its time, as one in five did not after the App was aborted, and ends the one it gave up on; where none answers, what was heard, and that it is not known: no call is left running', async () => {
  const app = { udid: PHONE, bundleId: APP, entries: kept(...APPLE, OWN), exe: 'Example' }
  const waiting = new Set<number>()
  let hung = 0
  /** The iPhone, the App gone, whose first `count` calls that list its processes do not answer */
  const hanging = (count: number): Exec => {
    const { exec } = dying(iphone({ running: false }), [crashes()])
    hung = 0
    return (file, args, _input, _env, signal) => {
      if (!args.includes('processes') || hung >= count) return exec(file, args)
      const call = ++hung
      waiting.add(call)
      return new Promise((_done, fail) =>
        signal?.addEventListener('abort', () => {
          waiting.delete(call)
          fail(new Error('ended'))
        }),
      )
    }
  }

  const once = await phoneAppLog(
    { run: hanging(1), binary: 'mobilecli', crashWait: 0 },
    app,
    0,
    undefined,
    1_700,
  )
  assert.match(once, /cart saved\n.* F turtle: \S+ is not running\b/)
  assert.equal(hung, 1)
  assert.equal(waiting.size, 0)

  const never = await phoneAppLog(
    { run: hanging(Number.POSITIVE_INFINITY), binary: 'mobilecli', crashWait: 0 },
    app,
    0,
    undefined,
    1_000,
  )
  assert.match(never, /cart saved\n.* W turtle: the iPhone did not answer\b/)
  assert.equal(hung, 2)
  assert.equal(waiting.size, 0)
})

test('phoneAppLog() ends the query of crash reports it gave up on, as one that has not answered by its time: none is left running (third review)', async () => {
  const app = { udid: PHONE, bundleId: APP, entries: kept(...APPLE, OWN), exe: 'Example' }
  const { exec } = dying(iphone({ running: false }), [crashes()])
  let waiting = 0
  const hanging: Exec = (file, args, _input, _env, signal) => {
    if (!args.includes('crashes')) return exec(file, args)
    waiting++
    return new Promise((_done, fail) =>
      signal?.addEventListener('abort', () => {
        waiting--
        fail(new Error('ended'))
      }),
    )
  }

  const log = await phoneAppLog({ run: hanging, binary: 'mobilecli' }, app, 0, undefined, 1_000)

  assert.match(log, /cart saved\n/)
  assert.equal(waiting, 0)
})

/** What logs.txt has, undefined for none, of a step in which the App died, each call to the iPhone
 *  taking `ms`: one that failed by itself, or that the case's timeout cut short */
async function evidenceOf(
  { cut, ms, reports = [] }: { cut: boolean; ms: number; reports?: string[] },
  running = false,
): Promise<string | undefined> {
  const phone = dying(iphone({ running }), [crashes(...reports)])
  const exec = async (file: string, args: readonly string[]) => {
    await sleep(ms)
    return phone.exec(file, args)
  }
  const dir = tempDir('turtle-cut-')
  const md = parseCase('---\nid: APP-001\ntitle: A\n---\n\n## Steps\n\n1. Open the App\n')
  const evidence = new CaseEvidence({ dir, id: 'APP-001', project: 'p', md })
  const entries = kept(...APPLE, OWN)
  const sources: StepSources = {
    hook: { dumps: 0, dumpMs: 0, firstTree: null, lastTree: null } as StepSources['hook'],
    screenshot: async () => Buffer.from(''),
    logs: (_since, within) =>
      phoneAppLog(
        { run: exec, binary: 'mobilecli' },
        { udid: PHONE, bundleId: APP, entries, exe: 'Example' },
        0,
        undefined,
        within,
      ),
  }
  if (cut) {
    void evidence.step(1, sources, () => new Promise(() => {}))
    await sleep(5)
    await evidence.cut()
  } else {
    await evidence.step(1, sources, () => Promise.reject(new Error('tap failed'))).catch(() => {})
  }
  const file = join(dir, 'step-1', 'logs.txt')
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined
}

test("a step cut short by the case's timeout, whose evidence gets 2 s, has in logs.txt what was heard of the App, and that it is gone, however slow the iPhone is: a crash report listed by then is in it, and one that is not was not waited for, which is not that iOS has none (R2 of the review)", async () => {
  const REPORT = 'Example-2026-12-17-171215.ips'
  const [killed, slow, crashed, silent, failed] = await Promise.all([
    evidenceOf({ cut: true, ms: 0 }),
    evidenceOf({ cut: true, ms: 300 }),
    evidenceOf({ cut: true, ms: 300, reports: [REPORT] }),
    evidenceOf({ cut: true, ms: 1500 }),
    evidenceOf({ cut: false, ms: 0 }),
  ])

  for (const log of [killed, slow]) {
    assert.match(
      log ?? 'no logs.txt',
      /cart saved\n.* F turtle: \S+ is not running: turtle did not wait/,
    )
    assert.match(goneIn(log) ?? '', /did not wait/)
    assert.equal(crashIn(log, 'zh'), undefined)
  }
  assert.match(crashed ?? 'no logs.txt', /cart saved\n/)
  assert.match(crashIn(crashed, 'en') ?? '', /^crash report Example-/)
  // It took too long to say whether the App runs
  assert.match(silent ?? 'no logs.txt', /cart saved\n.* W turtle: the iPhone did not answer/)
  assert.equal(goneIn(silent), undefined)
  // With the time for it, it was waited for
  assert.match(failed ?? 'no logs.txt', /is not running, and iOS has no crash report of it\n$/)
})

/** follow() on a clock of the test's own: the seconds of each start of mobilecli by it, and the
 *  processes, as `seconds` go by one at a time, each start ended before the next second unless it
 *  stays */
async function starts(t: TestContext, binary: string, seconds: number, stays = false) {
  const at: number[] = []
  const children: ChildProcess[] = []
  let open = 0
  const spawn = childProcess.spawn
  t.mock.method(childProcess, 'spawn', (...args: Parameters<typeof spawn>) => {
    const child = spawn(...args)
    at.push(Date.now() / 1000)
    children.push(child)
    open += 1
    child.once('close', () => (open -= 1))
    return child
  })
  syncBuiltinESMExports()
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const stop = follow(binary, PHONE, 'Example', () => {})
  const settled = async () => {
    while (open > 0 && !stays) await new Promise((done) => setImmediate(done))
    for (let i = 0; i < 5; i++) await new Promise((done) => setImmediate(done))
  }
  const go = async (n: number) => {
    for (let i = 0; i < n; i++) {
      await settled()
      // Before it takes this Mac down
      assert.ok(at.length < 40, `mobilecli started ${at.length} times in ${i} s: ${at.join(', ')}`)
      t.mock.timers.tick(1000)
    }
    await settled()
  }
  t.after(() => {
    stop()
    t.mock.reset()
    syncBuiltinESMExports()
  })
  await go(seconds)
  return { at, children, go }
}

test('follow() has one mobilecli at a time, and starts it again as it ends: one that cannot start, which has an error and then a close, once and not twice, and less and less often, to every 10 s (R1 of the review)', async (t) => {
  const { at } = await starts(t, join(tmpdir(), 'no-mobilecli-there'), 36)

  assert.deepEqual(at, [0, 1, 3, 7, 15, 25, 35])
})

test('follow() starts a mobilecli that had gone on for a while again a second after it ends, the cable out say: what the App logs meanwhile is lost', async (t) => {
  const { at, children, go } = await starts(t, logging([]).binary, 12, true)
  assert.deepEqual(at, [0])

  const ended = new Promise((done) => children[0]!.once('close', done))
  children[0]!.kill('SIGKILL')
  await ended
  await go(1)

  assert.deepEqual(at, [0, 13])
})

test("logHere() listens in this process to the App's process alone, and stopped, ends mobilecli with SIGINT, as Ctrl-C does", async () => {
  const { binary, ended, started } = logging([...APPLE, OWN])

  const log = logHere(binary, PHONE, 'Example')
  await until(() => log.entries.length === 2, 'two entries')
  log.stop()

  await until(() => existsSync(ended), 'mobilecli ended by SIGINT')
  assert.deepEqual(
    log.entries.map(({ line }) => line !== undefined),
    [false, true],
  )
  assert.equal(
    readFileSync(started, 'utf8'),
    `device logs --device ${PHONE} --filter process=Example`,
  )
})

test('startPhoneLog() has a process of its own listen for a session, into a file its user alone can read, and ends by itself, mobilecli with it, once the file is gone', async () => {
  const { binary, ended } = logging([...APPLE, OWN])
  const file = join(tempDir('turtle-session-'), 'phone-log.jsonl')

  startPhoneLog(file, binary, PHONE, 'Example')
  await until(() => readKept(file).length === 2, 'two entries in the file')
  assert.equal(statSync(file).mode & 0o777, 0o600)
  rmSync(file)

  await until(() => existsSync(ended), 'mobilecli ended by SIGINT')
  await sleep(200)
  assert.equal(existsSync(file), false)
  assert.deepEqual(readKept(file), [])
})

test('a kill of the process that listens for a session, as doctor says to, ends its mobilecli with it', async () => {
  const { binary, ended } = logging([...APPLE, OWN])
  const dir = tempDir('turtle-sessions-')
  const file = join(dir, 'phone-log.jsonl')
  startPhoneLog(file, binary, PHONE, 'Example')
  await until(() => readKept(file).length === 2, 'two entries in the file')

  process.kill(processesOf(dir)[0]!)

  await until(() => existsSync(ended), 'mobilecli ended by SIGINT')
})

/** The processes of this session directory, as this machine's process table has them */
const processesOf = (dir: string) =>
  spawnSync('ps', ['-axww', '-o', 'pid=,command='], { encoding: 'utf8' })
    .stdout.split('\n')
    .filter((line) => /(phone-log|forward)-process\./.test(line) && line.includes(dir))
    .map((line) => Number.parseInt(line, 10))

/** A session open, as far as its two processes go: a process of its own that starts them, for a
 *  session with no session.json yet, and then goes on, or ends by itself */
async function opening(goesOn: boolean) {
  const { binary, ended } = logging([...APPLE, OWN])
  const dir = join(tempDir('turtle-sessions-'), 'abc123')
  mkdirSync(dir)
  const src = (name: string) => JSON.stringify(new URL(`../src/${name}`, import.meta.url).href)
  const file = JSON.stringify(join(dir, 'phone-log.jsonl'))
  const script = `
    import { startPhoneLog } from ${src('phone-log.ts')}
    import { ensureForward } from ${src('forward.ts')}
    startPhoneLog(${file}, ${JSON.stringify(binary)}, '${PHONE}', 'Example')
    await ensureForward(${JSON.stringify(join(dir, 'forward.json'))}, '::1', 9, '${PHONE}')
    console.log('started')
    ${goesOn ? 'setInterval(() => {}, 1000)' : ''}`
  const opener = spawn(process.execPath, ['--input-type=module', '-e', script], {
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const gone = new Promise<void>((done) => opener.once('close', () => done()))
  if (!goesOn) writeFileSync(join(dir, 'session.json'), '{ "closedAt": null }')
  await new Promise((done) => opener.stdout.once('data', done))
  await until(() => readKept(join(dir, 'phone-log.jsonl')).length === 2, 'two entries in the file')
  return { dir, opener, gone, ended }
}

test("a session open that is killed before it has made its session leaves neither the process that listens to the App's log nor the forward, nor what they had written: they end by themselves, as no command could end them (R4 of the review)", async () => {
  const { dir, opener, gone, ended } = await opening(true)
  assert.equal(processesOf(dir).length, 2)

  opener.kill('SIGKILL')
  await gone

  await until(() => processesOf(dir).length === 0, 'the two processes ended')
  assert.equal(existsSync(ended), true)
  assert.equal(existsSync(dir), false)
})

test('a session.json read as a call writes it, empty or half there, is that of a session that goes on: its two processes stay, and what was heard', async () => {
  const { dir, gone } = await opening(false)
  await gone
  for (const half of ['', '{ "closedAt": nu']) {
    writeFileSync(join(dir, 'session.json'), half)
    await sleep(1200)
    assert.equal(processesOf(dir).length, 2, `with ${JSON.stringify(half)}`)
    assert.equal(readKept(join(dir, 'phone-log.jsonl')).length, 2)
  }

  writeFileSync(join(dir, 'session.json'), '{ "closedAt": "2026-12-17T09:00:00.000Z" }')
  await until(() => processesOf(dir).length === 0, 'the two processes ended')
})

test('a session opened has the two processes go on once the call that opened it has ended, and till it is closed; closed a minute ago, by a close that was killed say, they end (R4 of the review)', async () => {
  const { dir, gone } = await opening(false)
  // It ends with them running: they hold it no more than it holds them
  await gone
  await sleep(1200)
  assert.equal(processesOf(dir).length, 2)
  const there = (await sessionProcesses())!.filter((each) => each.dir === dir)
  assert.deepEqual(there.map(({ what, owned }) => [what, owned]).sort(), [
    ['forward', true],
    ['phone-log', true],
  ])

  const closed = (ago: number) =>
    writeFileSync(
      join(dir, 'session.json'),
      JSON.stringify({ closedAt: new Date(Date.now() - ago).toISOString() }),
    )
  // Close reads what was heard once it has closed the session
  closed(1_000)
  await sleep(1200)
  assert.equal(processesOf(dir).length, 2)
  closed(61_000)
  await until(() => processesOf(dir).length === 0, 'the two processes ended')
  assert.equal(existsSync(join(dir, 'phone-log.jsonl')), false)
  assert.equal(existsSync(join(dir, 'session.json')), true)
})
