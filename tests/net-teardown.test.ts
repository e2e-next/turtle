// A run a Ctrl-C stops, as a terminal sends it, to every process of the run at once: Playwright
// itself, with turtle's setup and teardown, and an adb that is a script, each device's proxy in
// files. Playwright drops a globalSetup a Ctrl-C catches, and what it resolves with (review 3.1).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { setLogSink, startTunnel } from 'tunnel-use'
import { ownTunnelCa } from './support/tunnel-ca.ts'
import { tempDir } from './support/temp.ts'

setLogSink(() => {})
ownTunnelCa()
const tunnel = await startTunnel({ proxyHost: '127.0.0.1' })
after(() => tunnel.stop())

const PHONES = ['PHONEA', 'PHONEB']

/** Each call takes 0.15 s, as a phone's does; one of a phone that hangs ends by itself only after
 *  30 s, once its proxy is set */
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
if [ -e "$D/hangs" ] && [ "$(cat "$D/proxy")" != :0 ]; then
  echo $$ >> "$DEVICES/hung"
  exec sleep 30
fi
`

/** The run of one case on both phones, stopped by a Ctrl-C `when` the first phone has its proxy or
 *  the case has started, and by another after each of `again`'s seconds: what the phones and
 *  turtle's records of them hold once it has ended, what it said, and the calls of adb's it left.
 *  With `hangs`, the first phone answers no more: from its proxy on, or from the Ctrl-C. `stop`
 *  sends another signal in place of a Ctrl-C's, and `last` in place of the ones after it */
async function interrupted(
  when: 'setting' | 'running',
  again: readonly number[],
  hangs = false,
  stop: NodeJS.Signals = 'SIGINT',
  last: NodeJS.Signals = stop,
) {
  const dir = tempDir('turtle-interrupted-')
  const proxy = (phone: string) => readFileSync(join(dir, phone, 'proxy'), 'utf8').trim()
  for (const phone of PHONES) {
    mkdirSync(join(dir, phone))
    writeFileSync(join(dir, phone, 'proxy'), ':0\n')
    writeFileSync(join(dir, phone, 'reverse'), '')
  }
  const hang = () => hangs && writeFileSync(join(dir, 'PHONEA', 'hangs'), '')
  if (when === 'setting') hang()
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
  const send = (signal: NodeJS.Signals) => {
    if (child.exitCode === null && child.signalCode === null) process.kill(-child.pid!, signal)
  }
  const reached = () => (when === 'setting' ? proxy('PHONEA') !== ':0' : existsSync(started))
  while (!reached()) {
    assert.equal(child.exitCode, null, said)
    await sleep(5)
  }
  if (when === 'setting') assert.equal(proxy('PHONEB'), ':0')
  else hang()
  send(stop)
  // A terminal that is closed takes no more of what the run says
  if (stop === 'SIGHUP') for (const stream of [child.stdout, child.stderr]) stream.destroy()
  for (const seconds of again) {
    await sleep(seconds * 1000)
    send(last)
  }
  await closed
  const records = join(dir, 'config', 'turtle', 'proxy')
  const hung = join(dir, 'hung')
  return {
    hung: (existsSync(hung) ? readFileSync(hung, 'utf8').trim().split('\n') : []).filter((pid) => {
      try {
        return process.kill(Number(pid), 0)
      } catch {
        return false
      }
    }),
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
    const { phones, records, said } = await interrupted(when, again)

    assert.deepEqual(
      phones,
      PHONES.map(() => [':0', '']),
      said,
    )
    assert.deepEqual(records, [], said)
    assert.doesNotMatch(said, /not put back/)
  })
}

for (const [name, when, stop, ...again] of [
  ["a SIGTERM as the setup sets the first device's proxy", 'setting', 'SIGTERM'],
  ['a SIGTERM as a case runs, as kill and a CI job cancelled send it', 'running', 'SIGTERM'],
  [
    'a SIGTERM as a case runs, and a SIGKILL 1.3 s later, as a coding agent stops a command',
    'running',
    'SIGTERM',
    1.3,
  ],
  ['a SIGHUP as a case runs, its terminal closed', 'running', 'SIGHUP'],
] as const) {
  test(`${name}: every device is as it was, with nothing kept of it (proxy-never-left)`, async () => {
    const { phones, records, said } = await interrupted(when, again, false, stop, 'SIGKILL')

    assert.deepEqual(
      phones,
      PHONES.map(() => [':0', '']),
      said,
    )
    assert.deepEqual(
      records.filter((name) => name.endsWith('.json')),
      [],
      said,
    )
  })
}

for (const [name, when, why] of [
  ["as the setup sets the first device's proxy", 'setting', ''],
  ['as a case runs', 'running', ': adb -s PHONEA .*: no answer in 10 s'],
] as const) {
  test(`a Ctrl-C ${name}, and adb that hangs on it: the run ends by itself, says the device keeps its proxy and how to put it back, keeps its record and leaves no adb; the other device is as it was (net-no-app-change)`, async () => {
    const { phones, records, said, hung } = await interrupted(when, [], true)

    assert.match(
      said,
      new RegExp(
        `turtle: the proxy of PHONEA is not put back${why}\\. ` +
          'npx turtle device restore --project phone --device PHONEA does, once the device answers',
      ),
    )
    assert.match(phones[0]![0]!, /^127\.0\.0\.1:/)
    assert.deepEqual([phones[1], records, hung], [[':0', ''], ['PHONEA.json'], []], said)
  })
}

test('a Ctrl-C as a case runs, adb that hangs on it, and another Ctrl-C that ends the run: no adb outlives it, and the record of the device is kept (net-no-app-change)', async () => {
  const at = performance.now()
  const { phones, records, hung } = await interrupted('running', [1.5], true)

  assert.deepEqual([phones[1], hung], [[':0', ''], []])
  // Beside it the lock of the run that is gone, which keeps no other waiting
  assert.ok(records.includes('PHONEA.json'))
  assert.ok(performance.now() - at < 10_000)
})
