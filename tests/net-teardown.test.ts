// A run a Ctrl-C stops, as a terminal sends it, to every process of the run at once: Playwright
// itself, with turtle's setup and teardown, and an adb that is a script, each device's proxy in
// files. Playwright drops a globalSetup a Ctrl-C catches, and what it resolves with (review 3.1).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { setLogSink, startTunnel } from 'tunnel-use'
import { ownTunnelCa } from './support/tunnel-ca.ts'

setLogSink(() => {})
ownTunnelCa()
const tunnel = await startTunnel({ proxyHost: '127.0.0.1' })
after(() => tunnel.stop())

const PHONES = ['PHONEA', 'PHONEB']

/** Each call takes 0.15 s, as a phone's does */
const ADB = `#!/bin/sh
D="$DEVICES/$2"
shift 2
sleep 0.15
case "$*" in
  "shell settings get global http_proxy") cat "$D/proxy" ;;
  "shell settings put global http_proxy "*) echo "$6" > "$D/proxy" ;;
  "reverse --list") cat "$D/reverse" ;;
  "reverse --remove "*) : > "$D/reverse" ;;
  "reverse tcp:"*) echo "UsbFfs $2 $3" > "$D/reverse" ;;
esac
`

/** The run of one case on both phones, stopped by a Ctrl-C `when` the first phone has its proxy or
 *  the case has started, and by another after each of `again`'s seconds: what the phones and
 *  turtle's records of them hold once it has ended, and what it said */
async function interrupted(when: 'setting' | 'running', ...again: number[]) {
  const dir = mkdtempSync(join(tmpdir(), 'turtle-interrupted-'))
  const proxy = (phone: string) => readFileSync(join(dir, phone, 'proxy'), 'utf8').trim()
  for (const phone of PHONES) {
    mkdirSync(join(dir, phone))
    writeFileSync(join(dir, phone, 'proxy'), ':0\n')
    writeFileSync(join(dir, phone, 'reverse'), '')
  }
  mkdirSync(join(dir, 'bin'))
  writeFileSync(join(dir, 'bin', 'adb'), ADB, { mode: 0o755 })
  const started = join(dir, 'started')
  const playwright = import.meta.resolve('@playwright/test')
  writeFileSync(
    join(dir, 'one.spec.mjs'),
    `import { writeFileSync } from 'node:fs'
import { test } from ${JSON.stringify(playwright)}
test('one', async () => {
  writeFileSync(${JSON.stringify(started)}, '')
  await new Promise((done) => setTimeout(done, 20_000))
})
`,
  )
  const own = (name: string) => fileURLToPath(new URL(`../src/${name}.ts`, import.meta.url))
  const config = {
    testDir: dir,
    testMatch: 'one.spec.mjs',
    outputDir: join(dir, 'results'),
    reporter: 'line',
    globalSetup: own('net-setup'),
    globalTeardown: own('net-teardown'),
    metadata: { turtle: { net: { adminUrl: tunnel.adminUrl, session: 'default' } } },
    projects: [{ name: 'phone', use: { platform: 'android' } }],
  }
  const file = join(dir, 'playwright.config.mjs')
  writeFileSync(file, `export default ${JSON.stringify(config)}\n`)
  const devices = PHONES.map((id) => ({ project: 'phone', id, serial: id }))
  const child = spawn(
    process.execPath,
    [fileURLToPath(import.meta.resolve('@playwright/test/cli')), 'test', '--config', file],
    {
      cwd: dir,
      // A process group of its own, as a terminal gives a command
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        PATH: `${join(dir, 'bin')}${delimiter}${process.env.PATH}`,
        DEVICES: dir,
        XDG_CONFIG_HOME: join(dir, 'config'),
        TURTLE_DEVICES: JSON.stringify(PHONES),
        TURTLE_ANDROID_DEVICES: JSON.stringify(devices),
      },
    },
  )
  let said = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (text) => (said += text))
  const closed = once(child, 'close')
  const ctrlC = () => {
    if (child.exitCode === null && child.signalCode === null) process.kill(-child.pid!, 'SIGINT')
  }
  const reached = () => (when === 'setting' ? proxy('PHONEA') !== ':0' : existsSync(started))
  while (!reached()) {
    assert.equal(child.exitCode, null, said)
    await sleep(5)
  }
  if (when === 'setting') assert.equal(proxy('PHONEB'), ':0')
  ctrlC()
  for (const seconds of again) {
    await sleep(seconds * 1000)
    ctrlC()
  }
  await closed
  const records = join(dir, 'config', 'turtle', 'proxy')
  return {
    phones: PHONES.map((phone) => [
      proxy(phone),
      readFileSync(join(dir, phone, 'reverse'), 'utf8').trim(),
    ]),
    records: existsSync(records) ? readdirSync(records) : [],
    said,
  }
}

for (const [name, when, ...again] of [
  ["as the setup sets the first device's proxy, the second's not yet", 'setting'],
  ["as the setup sets the first device's proxy, and another right after", 'setting', 0.1],
  ['as a case runs', 'running'],
  ['as a case runs, and another while the first has the proxies put back', 'running', 0.2],
  ['as a case runs, and another that ends the teardown Playwright has left', 'running', 1.2],
] as const) {
  test(`a Ctrl-C ${name}: every device is as it was, with nothing kept of it (net-no-app-change)`, async () => {
    const { phones, records, said } = await interrupted(when, ...again)

    assert.deepEqual(
      phones,
      PHONES.map(() => [':0', '']),
      said,
    )
    assert.deepEqual(records, [], said)
    assert.doesNotMatch(said, /not put back/)
  })
}
