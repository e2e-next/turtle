// ca-trust against a real tunnel, started in this process: what turtle keeps of a device once
// tunnel decrypted its HTTPS, in a directory of the test's own for XDG_CONFIG_HOME. The requests
// are tunnel's check, which trusts its CA as a device that installed it does, for hosts under
// .test, which never resolve.
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { setLogSink, startTunnel } from 'tunnel-use'
import { recordSeen, seenOf, trustFile } from '../src/ca-trust.ts'
import { lastSeq, tunnelHealth } from '../src/net.ts'

setLogSink(() => {})
const tunnel = await startTunnel({ proxyHost: '127.0.0.1' })
after(() => tunnel.stop())
await tunnel.decrypt('api.example.test')
const { ca_fingerprint: FINGERPRINT } = await tunnelHealth(tunnel.adminUrl)
const PIXEL = 'Pixel_8_API_35'

beforeEach(() => {
  process.env.XDG_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'turtle-config-'))
})

test('the file is one a machine: turtle/devices.json under XDG_CONFIG_HOME, ~/.config without it', () => {
  assert.equal(trustFile(), join(process.env.XDG_CONFIG_HOME!, 'turtle', 'devices.json'))
  delete process.env.XDG_CONFIG_HOME
  assert.match(trustFile(), /\/\.config\/turtle\/devices\.json$/)
})

test("an HTTPS request tunnel decrypted since the case began is kept: the device by its id, with the fingerprint of tunnel's CA and the time", async () => {
  const since = await lastSeq(tunnel.adminUrl)
  assert.equal(seenOf(PIXEL), undefined)
  await tunnel.check('GET', 'https://api.example.test/feed')

  await recordSeen(tunnel.adminUrl, since, PIXEL)

  const seen = seenOf(PIXEL)
  assert.equal(seen?.fingerprint, FINGERPRINT)
  assert.ok(Date.now() - Date.parse(seen!.at) < 60_000)
  assert.equal(seenOf('Pixel_7_API_34'), undefined)
  // Another device is added to the file, which keeps the first
  await recordSeen(tunnel.adminUrl, since, '38161FDJH0001A')
  assert.equal(seenOf('38161FDJH0001A')?.fingerprint, FINGERPRINT)
  assert.equal(seenOf(PIXEL)?.fingerprint, FINGERPRINT)
})

test('nothing is kept without one: no request, a plain HTTP request, one before the case began, or a host tunnel does not decrypt', async () => {
  await tunnel.check('GET', 'https://api.example.test/feed')
  const since = await lastSeq(tunnel.adminUrl)
  await recordSeen(tunnel.adminUrl, since, PIXEL)
  assert.equal(seenOf(PIXEL), undefined)

  await tunnel.check('GET', 'http://api.example.test/feed')
  // Tunnelled through byte for byte, to a host that does not resolve
  await tunnel.check('GET', 'https://other.example.test/feed').catch(() => {})
  await recordSeen(tunnel.adminUrl, since, PIXEL)
  assert.equal(seenOf(PIXEL), undefined)
  assert.equal(existsSync(trustFile()), false)
})

test('the same CA seen again the same day is not written again; another CA takes its place', async () => {
  const since = await lastSeq(tunnel.adminUrl)
  await tunnel.check('GET', 'https://api.example.test/feed')
  const yesterday = new Date(Date.now() - 86_400_000).toISOString()
  const write = (seen: object) => writeFileSync(trustFile(), JSON.stringify({ [PIXEL]: seen }))
  await recordSeen(tunnel.adminUrl, since, PIXEL)
  const first = readFileSync(trustFile(), 'utf8')

  await recordSeen(tunnel.adminUrl, since, PIXEL)
  assert.equal(readFileSync(trustFile(), 'utf8'), first)

  write({ fingerprint: FINGERPRINT, at: yesterday })
  await recordSeen(tunnel.adminUrl, since, PIXEL)
  assert.notEqual(seenOf(PIXEL)?.at, yesterday)

  write({ fingerprint: 'AA:BB', at: new Date().toISOString() })
  await recordSeen(tunnel.adminUrl, since, PIXEL)
  assert.equal(seenOf(PIXEL)?.fingerprint, FINGERPRINT)
})

test('a file that is not what turtle wrote reads as nothing seen, and is written over', async () => {
  const since = await lastSeq(tunnel.adminUrl)
  await tunnel.check('GET', 'https://api.example.test/feed')
  await recordSeen(tunnel.adminUrl, since, PIXEL)
  for (const content of ['not JSON', '[]', 'null', JSON.stringify({ [PIXEL]: { at: 3 } })]) {
    writeFileSync(trustFile(), content)
    assert.equal(seenOf(PIXEL), undefined, content)
  }

  await recordSeen(tunnel.adminUrl, since, PIXEL)
  assert.equal(seenOf(PIXEL)?.fingerprint, FINGERPRINT)
})

test('a directory turtle may not write, a sandbox say, and a tunnel that does not answer, fail nothing: nothing is kept', async () => {
  const since = await lastSeq(tunnel.adminUrl)
  await tunnel.check('GET', 'https://api.example.test/feed')
  chmodSync(process.env.XDG_CONFIG_HOME!, 0o500)

  await recordSeen(tunnel.adminUrl, since, PIXEL)
  assert.equal(seenOf(PIXEL), undefined)

  chmodSync(process.env.XDG_CONFIG_HOME!, 0o700)
  await recordSeen('http://127.0.0.1:9', since, PIXEL)
  assert.equal(seenOf(PIXEL), undefined)
})
