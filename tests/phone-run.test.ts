// What turtle run gives a case on a real iPhone by src/test.ts's fixtures (ios-real-device): the
// App's log, its way to tunnel and its hours. Playwright itself runs the case of
// tests/support/phone-case.ts, with no iPhone.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { setLogSink, startTunnel } from 'tunnel-use'
import { APP, PHONE } from './support/fake-iphone.ts'
import { ownTunnelCa } from './support/tunnel-ca.ts'
import { tempDir } from './support/temp.ts'

setLogSink(() => {})
ownTunnelCa()
const tunnel = await startTunnel({ proxyHost: '127.0.0.1' })
after(() => tunnel.stop())

const MD = `---
id: DEMO-RUN
title: A case that fails
settings:
  timeFormat: 12h
---
## 步骤
1. 点 "Alpha" 这一行
`

/** The App's line as mobilecli device logs writes one, now, from the process its launch starts on the
 *  fake iPhone */
const LISTENER = `#!${process.execPath}
const { writeFileSync } = require('node:fs')
process.on('SIGINT', () => { writeFileSync(process.env.PHONE_RUN_LINES + '.ended', 'SIGINT'); process.exit() })
const say = () => {
  const now = new Date()
  const two = (n) => String(n).padStart(2, '0')
  const day = [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())].join('-')
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(two).join(':')
  console.log(JSON.stringify({
    timestamp: day + ' ' + time + '.100000+0800', message: 'cart saved', level: 'Default',
    subsystem: '${APP}', category: 'cart', pid: 4322, process: 'Example',
  }))
}
say()
setInterval(say, 20)
`

/** The case run, till it has ended: what Playwright said, the file of the command lines, and the
 *  logs.txt of its step, empty for none */
async function ranOn({ dies = false, stuck = false } = {}): Promise<{
  said: string
  lines: string
  logs: string
}> {
  const dir = tempDir('turtle-phone-run-')
  const [cases, runs, lines, listener] = ['cases', 'run', 'lines', 'mobilecli.cjs'].map((name) =>
    join(dir, name),
  ) as [string, string, string, string]
  const tmp = join(dir, 'tmp')
  for (const each of [cases, tmp]) mkdirSync(each)
  writeFileSync(join(cases, 'DEMO-RUN.md'), MD)
  writeFileSync(listener, LISTENER, { mode: 0o755 })
  const turtle = {
    cases,
    runs,
    snapshots: join(dir, 'snapshots'),
    net: { adminUrl: tunnel.adminUrl, session: 'default' },
    projects: { 'ios-real': { locale: 'fr-FR' } },
  }
  const use = { platform: 'ios', deviceType: 'real', deviceId: PHONE, bundleId: APP }
  const config = join(dir, 'playwright.config.mjs')
  writeFileSync(
    config,
    `export default ${JSON.stringify({
      testDir: fileURLToPath(new URL('support', import.meta.url)),
      testMatch: 'phone-case.ts',
      outputDir: join(dir, 'results'),
      reporter: 'line',
      timeout: 5_000,
      metadata: { turtle },
      projects: [{ name: 'ios-real', use }],
    })}\n`,
  )

  const child = spawn(
    process.execPath,
    [fileURLToPath(import.meta.resolve('@playwright/test/cli')), 'test', '--config', config],
    {
      cwd: dir,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        // What Playwright's processes make in the temp directory, the fake iPhone's data among
        // it, goes in this one's: they end otherwise than by exiting, which tempDir() waits for
        TMPDIR: tmp,
        XDG_CONFIG_HOME: join(dir, 'config'),
        TURTLE_CASES_DIR: cases,
        TURTLE_RUN_DIR: runs,
        PHONE_RUN_LINES: lines,
        PHONE_RUN_LISTENER: listener,
        ...(dies && { PHONE_RUN_DIES: '1' }),
        ...(stuck && { PHONE_RUN_STUCK: '1' }),
      },
    },
  )
  let said = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (text) => (said += text))
  await once(child, 'close')

  const file = join(runs, 'DEMO-RUN', 'ios-real', 'step-1', 'logs.txt')
  return { said, lines, logs: existsSync(file) ? readFileSync(file, 'utf8') : '' }
}

test("a case turtle run has on a real iPhone: the App's log is listened to before its launch, and what was heard is in the logs.txt of the step that fails; its launch has the address of the way to tunnel, and the hours of the md's settings; the worker's end ends what listens (S5 and S11 of the review)", async () => {
  const { said, lines, logs } = await ranOn()

  assert.match(said, /it is not there/)
  const ran = readFileSync(lines, 'utf8').trim().split('\n')
  const at = (what: RegExp) => ran.findIndex((line) => what.test(line))
  const launched = at(/ device process launch /)
  const listening = at(/^mobilecli device logs --device \S+ --filter process=Example$/)
  assert.ok(listening !== -1 && listening < launched, ran.join('\n'))
  assert.match(ran[launched]!, / -TurtleProxy ::1:\d+( |$)/)
  assert.match(ran[launched]!, / -AppleLocale fr_FR@hours=h12( |$)/)
  assert.match(logs, / I com\.example\.app:cart: cart saved$/m)
  assert.equal(existsSync(`${lines}.ended`), true)
})

test('a case on a real iPhone that tunnel had no request of says so in what the run says and in the logs.txt of the step that fails (ios-net-real-device)', async () => {
  const { said, logs } = await ranOn()

  assert.match(said, /^turtle: tunnel has had no request yet: /m)
  assert.match(logs, / W turtle: tunnel has had no request yet: [^\n]*\n$/)
})

test("a case on a real iPhone whose App dies, and whose time is then up, has in the step's logs.txt what was heard, and that the App is gone, though a step cut short has no time for a crash report (R2 of the review)", async () => {
  const { said, logs } = await ranOn({ dies: true })

  assert.match(said, /Test timeout of 5000ms exceeded/)
  assert.match(logs, / I com\.example\.app:cart: cart saved$/m)
  assert.match(
    logs,
    / F turtle: \S+ is not running: turtle did not wait for a crash report of it$/m,
  )
})

test("a case on a real iPhone whose step turtle ended mobilecli's agent in, which did not get ready, has that in the step's logs.txt, at its time among the App's lines, and in what the run says (ios-real-device, fourth review)", async () => {
  const { said, lines, logs } = await ranOn({ stuck: true })

  const restarted =
    "W turtle: mobilecli's agent on the iPhone did not get ready; turtle ended it and started it again"
  assert.match(said, /it is not there/)
  assert.ok(said.includes(`turtle: ${restarted.slice('W turtle: '.length)}`), said)
  assert.match(
    readFileSync(lines, 'utf8'),
    new RegExp(`^xcrun devicectl .*device process terminate --device ${PHONE} --pid 4100 `, 'm'),
  )
  assert.match(logs, / I com\.example\.app:cart: cart saved$/m)
  assert.ok(
    logs.split('\n').some((line) => line.endsWith(` ${restarted}`)),
    logs,
  )
})
