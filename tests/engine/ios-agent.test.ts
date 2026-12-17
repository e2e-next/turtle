// mobilecli's agent built, signed and put on a real iPhone (ios-real-device), with curl, Xcode,
// codesign and devicectl faked, tar and plutil the Mac's own. What Xcode says of an account that
// cannot sign is recorded for the words a pattern looks for, seen on 2026-12-17; the rest of those
// lines is NOT, nor is the JSON around iOS's reason for a developer not trusted, and that of the list
// of profiles, whose fields are devicectl 699.4's own names and whose form is not.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, test } from 'node:test'
import { prepareAgent, signingFile } from '../../src/engine/ios-agent.ts'
import { type Exec, ExecFailed } from '../../src/engine/ios-app.ts'
import { TurtleError } from '../../src/errors.ts'
import { mac, RUNNER, sourceAt, TEAM, TRY, VERSION } from '../support/fake-agent-build.ts'
import { devicectlFailed, PHONE } from '../support/fake-iphone.ts'

const URL_ = `https://github.com/mobile-next/mobilecli/archive/refs/tags/${VERSION}.tar.gz`

let cache = ''
beforeEach(() => {
  process.env.XDG_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'turtle-config-'))
  process.env.XDG_CACHE_HOME = cache = mkdtempSync(join(tmpdir(), 'turtle-cache-'))
})

const prepare = (exec: Exec, given = {}, said: string[] = []) =>
  prepareAgent(exec, PHONE, given, {
    binary: 'mobilecli',
    version: VERSION,
    say: (line) => said.push(line),
  })

const failure = async (work: Promise<unknown>): Promise<TurtleError> => {
  const error = await work.then(
    () => assert.fail('it did not fail'),
    (thrown: unknown) => thrown,
  )
  assert.ok(error instanceof TurtleError, String(error))
  return error
}

test("prepareAgent() builds the agent from mobilecli's source at its version, under ids of the person's own, signs it by their team with that version and a name in it, puts it on the iPhone and tries it; it keeps the team and the prefix, which the next one needs no more", async () => {
  const { exec, ran, lines, until } = mac()
  const said: string[] = []

  const done = await prepare(exec, { team: TEAM, prefix: 'com.example.me' }, said)

  const work = join(cache, 'turtle', 'ios-agent')
  const project = join(work, 'source', 'devicekit-ios.xcodeproj')
  const app = join(work, 'build/Build/Products/Debug-iphoneos/devicekit-iosUITests-Runner.app')
  const identity = createHash('sha1').update('the certificate').digest('hex').toUpperCase()
  assert.deepEqual(ran, [
    `curl -fsSL --proto =https --connect-timeout 30 --max-time 600 -o ${join(work, 'mobilecli.tar.gz')} ${URL_}`,
    `xcodebuild build-for-testing -quiet -project ${project} -scheme devicekit-ios -destination ` +
      `id=${PHONE} -derivedDataPath ${join(work, 'build')} -allowProvisioningUpdates ` +
      `-allowProvisioningDeviceRegistration DEVELOPMENT_TEAM=${TEAM} CODE_SIGN_STYLE=Automatic`,
    `codesign -d --extract-certificates=${join(work, 'certificate')} ${app}`,
    `codesign --force --sign ${identity} --preserve-metadata=entitlements ${app}`,
    `mobilecli agent status --device ${PHONE}`,
  ])
  const own = 'com.example.me.turtle-agent'
  assert.deepEqual(readFileSync(join(project, 'project.pbxproj'), 'utf8').match(/"[^"]+"/g), [
    `"${own}"`,
    `"${own}"`,
    ...Array(2).fill(`"${own}.com.mobilenext.devicekit-iosUITests"`),
  ])
  const info = (key: string) =>
    execFileSync('plutil', ['-extract', key, 'raw', join(app, 'Info.plist')], { encoding: 'utf8' })
  assert.equal(info('CFBundleShortVersionString'), `${VERSION}\n`)
  assert.equal(info('CFBundleDisplayName'), 'Turtle Runner\n')
  // Tried, and stopped again
  assert.deepEqual(
    lines.filter((line) => /install| launch | terminate /.test(line)),
    [
      `device install app --device ${PHONE} ${app}`,
      TRY,
      `device process terminate --device ${PHONE} --pid 77 --kill --wait-timeout 10`,
    ],
  )
  const signing = { team: TEAM, prefix: 'com.example.me' }
  assert.deepEqual(done, { bundleId: RUNNER, version: VERSION, signing, until: new Date(until) })
  assert.match(said.join('\n'), /^turtle: building mobilecli \S+'s agent and signing it for team/)

  assert.deepEqual(JSON.parse(readFileSync(signingFile(), 'utf8')), signing)
  assert.deepEqual((await prepare(mac().exec)).signing, signing)
  const other = await prepare(mac().exec, { team: 'ZYXWV98765' })
  assert.deepEqual(other.signing, { team: 'ZYXWV98765', prefix: 'com.example.me' })
})

test('prepareAgent() with no team or no prefix, given or kept, or one that is none, is USAGE before anything runs; a locked iPhone is DEVICE_NOT_READY before the build', async () => {
  const { exec, ran, lines } = mac()
  for (const [given, says] of [
    [{}, /^device prepare on a real iPhone needs --team$/],
    [{ team: TEAM }, /^device prepare on a real iPhone needs --prefix$/],
    [{ team: 'me@example.com', prefix: 'com.example.me' }, /is not the id of an Apple team$/],
    [{ team: TEAM, prefix: 'me' }, /^me is not the start of a bundle id$/],
  ] as const) {
    const error = await failure(prepare(exec, given))
    assert.equal(error.code, 'USAGE')
    assert.match(error.message, says)
    assert.match(error.hint!, /Xcode > Settings > Accounts.*--prefix is a reverse domain/s)
  }
  assert.deepEqual([ran, lines], [[], []])

  const asleep = mac({
    answers: { [`device info lockState --device ${PHONE}`]: { passcodeRequired: true } },
  })
  const error = await failure(prepare(asleep.exec, { team: TEAM, prefix: 'com.example.me' }))
  assert.equal(error.code, 'DEVICE_NOT_READY')
  assert.match(error.message, /is locked/)
  assert.deepEqual(asleep.ran, [])
})

test("an account Xcode cannot sign with is DEVICE_NOT_READY in Xcode's words, with what to do about it: none in Xcode, none of the team, a free team that has its 3 iPhones; any other failure has its first error and where all of it is; and no team is kept", async () => {
  const given = { team: TEAM, prefix: 'com.example.me' }
  for (const [line, message, hint] of [
    [
      'No Accounts: Add a new account in Accounts settings.',
      /: No Accounts$/,
      /^Xcode has no Apple/,
    ],
    [`No Account for Team "${TEAM}".`, /: No Account for Team$/, /none of this team/],
    [
      'Your development team has reached the maximum number of registered iPhone devices.',
      /: maximum number of registered iPhone devices$/,
      /takes 3 devices/,
    ],
    ['cannot find type Foo in scope', /: cannot find type Foo in scope$/, /build\.log$/],
  ] as const) {
    const said = `note: Using new build system\n/x/y.swift:1:1: error: ${line}\n** BUILD FAILED **`
    const { exec, lines } = mac({ xcode: new ExecFailed('xcodebuild', 65, said) })

    const error = await failure(prepare(exec, given))

    assert.equal(error.code, 'DEVICE_NOT_READY')
    assert.match(error.message, message)
    assert.match(error.hint!, hint)
    assert.match(readFileSync((error.data as { log: string }).log, 'utf8'), /BUILD FAILED/)
    assert.equal(existsSync(signingFile()), false)
    assert.ok(!lines.some((each) => each.includes('install')))
  }
})

test('a developer the iPhone does not trust yet is what keeps the agent from starting, with where to trust it; one whose profile ran out, of which iOS says the same, is told apart; the agent is on the iPhone either way', async () => {
  const given = { team: TEAM, prefix: 'com.example.me' }
  const refused = devicectlFailed({
    domain: 'com.apple.dt.CoreDeviceError',
    code: 10002,
    description: 'The application failed to launch.',
    reason:
      'Unable to launch because it has an invalid code signature, inadequate entitlements or its ' +
      'profile has not been explicitly trusted by the user.',
  })
  const untrusted = await prepare(mac({ answers: { [TRY]: refused } }).exec, given)
  assert.match(untrusted.problem!.said, /does not trust its developer yet$/)
  assert.match(untrusted.problem!.hint!, /VPN & Device Management/)

  const list = `device profile list --device ${PHONE} --type provisioning --search ${RUNNER}`
  const old = {
    // Seconds since 2001, as devicectl's newer fields have a time
    profiles: [{ appIdentifier: `${TEAM}.${RUNNER}`, expirationDate: 788_918_400 }],
  }
  const expired = await prepare(mac({ answers: { [TRY]: refused, [list]: old } }).exec, given)
  assert.equal(expired.problem!.said, 'its profile ran out on 2026-01-01')
})

test('source that did not download, a project with other ids than turtle knows, and an agent mobilecli does not find at its version are DEVICE_NOT_READY that say so', async () => {
  const given = { team: TEAM, prefix: 'com.example.me' }
  const offline = mac({
    source: () => {
      throw new ExecFailed('curl', 6, 'curl: (6) Could not resolve host: github.com')
    },
  })
  assert.match(
    (await failure(prepare(offline.exec, given))).message,
    /did not download: curl: \(6\)/,
  )

  const changed = mac({ source: (path) => sourceAt(path, ['devicekit-ios', 'other']) })
  assert.match((await failure(prepare(changed.exec, given))).message, /has other bundle ids/)
  assert.ok(!changed.ran.some((line) => line.startsWith('xcodebuild')))

  const another = mac({ found: { version: '1.0.22', bundleId: 'com.example.other' } })
  assert.match(
    (await failure(prepare(another.exec, given))).message,
    /it finds version 1\.0\.22, com\.example\.other$/,
  )
})
