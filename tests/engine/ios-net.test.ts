// What turtle does on an iOS simulator for tunnel (ios-net-simulator): its trust store, read and
// changed by the CA's SHA-256, and the proxy the App keeps from turtle's launches.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  addCa,
  forgetProxy,
  keptProxy,
  namesProxy,
  removeCa,
  trustsCa,
} from '../../src/engine/ios-net.ts'
import { TurtleError } from '../../src/errors.ts'
import { APP, fakeExec, simulator, trusted, UDID } from '../support/fake-simulator.ts'

/** A CA of the test's own, as tunnel's: its PEM, and its SHA-256 as tunnel's ca_fingerprint has it */
function ca(): { pem: Buffer; fingerprint: string } {
  const dir = mkdtempSync(join(tmpdir(), 'turtle-ca-'))
  try {
    const [key, cert] = [join(dir, 'ca.key'), join(dir, 'ca.pem')]
    const subject = ['-subj', '/CN=Test CA', '-days', '1']
    execFileSync(
      'openssl',
      ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, ...subject],
      { stdio: 'ignore' },
    )
    const pem = readFileSync(cert)
    return { pem, fingerprint: new X509Certificate(pem).fingerprint256 }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The App's own preferences as cfprefsd writes them, a binary plist */
function preferences(plist: string, values: Record<string, string>): void {
  writeFileSync(plist, JSON.stringify(values))
  execFileSync('plutil', ['-convert', 'binary1', plist])
}

test("trustsCa reads the simulator's trust store by the CA's SHA-256, which tunnel's fingerprint is: addCa puts it there with simctl keychain, removeCa takes it out and leaves a person's own CA; a simulator never booted, with no trust store, trusts none; a fingerprint that is no SHA-256 is refused", async () => {
  const sim = simulator()
  const { exec, lines } = fakeExec(sim)
  const { pem, fingerprint } = ca()
  const hex = fingerprint.replaceAll(':', '')
  const before = await trusted(sim.trust)

  assert.equal(await trustsCa(exec, UDID, fingerprint), false)
  await addCa(exec, UDID, pem)
  assert.equal(await trustsCa(exec, UDID, fingerprint), true)
  assert.deepEqual((await trusted(sim.trust)).sort(), [...before, hex].sort())
  assert.ok(lines.some((line) => /^xcrun simctl keychain \S+ add-root-cert /.test(line)))

  await removeCa(exec, UDID, fingerprint)
  assert.equal(await trustsCa(exec, UDID, fingerprint), false)
  assert.deepEqual(await trusted(sim.trust), before)

  await assert.rejects(trustsCa(exec, UDID, "'; DELETE FROM tsettings; --"), TurtleError)
  assert.deepEqual(await trusted(sim.trust), before)

  // A trust store sqlite3 cannot read is the simulator's to fix
  const good = readFileSync(sim.trust)
  writeFileSync(sim.trust, 'not a database')
  await assert.rejects(trustsCa(exec, UDID, fingerprint), (error) => {
    assert.ok(error instanceof TurtleError, String(error))
    assert.equal(error.code, 'DEVICE_NOT_READY')
    assert.match(
      error.message,
      new RegExp(`^its trust store cannot be read on simulator ${UDID}: `),
    )
    return true
  })
  writeFileSync(sim.trust, good)

  rmSync(sim.trust)
  assert.equal(await trustsCa(exec, UDID, fingerprint), false)
  await removeCa(exec, UDID, fingerprint)
})

test("keptProxy reads TurtleProxy from the App's own preferences, none where it kept none; forgetProxy takes it out through cfprefsd, by the plist's path, and leaves the rest; namesProxy finds TurtleProxy in the App's executable or in the debug dylib Xcode builds beside it (ios-net-simulator)", async () => {
  const sim = simulator()
  const { exec, lines } = fakeExec(sim)
  const plist = join(sim.data, 'Library', 'Preferences', `${APP}.plist`)

  rmSync(plist)
  assert.equal(await keptProxy(exec, UDID, APP), null)
  preferences(plist, { onboarding_seen: 'yes' })
  assert.equal(await keptProxy(exec, UDID, APP), null)
  preferences(plist, { onboarding_seen: 'yes', TurtleProxy: '127.0.0.1:53000' })
  assert.equal(await keptProxy(exec, UDID, APP), '127.0.0.1:53000')

  await forgetProxy(exec, UDID, APP)
  assert.ok(lines.includes(`xcrun simctl spawn ${UDID} defaults delete ${plist} TurtleProxy`))
  assert.equal(await keptProxy(exec, UDID, APP), null)
  assert.match(execFileSync('plutil', ['-p', plist], { encoding: 'utf8' }), /onboarding_seen/)

  const executable = join(sim.app, 'Example')
  writeFileSync(executable, 'no such name in here')
  assert.equal(await namesProxy(exec, UDID, APP), false)
  writeFileSync(join(sim.app, 'Example.debug.dylib'), '\0UserDefaults\0TurtleProxy\0')
  assert.equal(await namesProxy(exec, UDID, APP), true)
  rmSync(join(sim.app, 'Example.debug.dylib'))
  writeFileSync(executable, '\0TurtleProxy\0')
  assert.equal(await namesProxy(exec, UDID, APP), true)
})
