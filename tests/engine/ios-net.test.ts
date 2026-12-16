// What turtle does on an iOS simulator for tunnel (ios-net-simulator): its trust store, read and
// changed by the CA's SHA-256, and the proxy the App keeps from turtle's launches; and the library
// that gives an App the proxy (net-no-app-change), compiled for this Mac and loaded by a program.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { type Exec, exec as realExec, ExecFailed } from '../../src/engine/ios-app.ts'
import {
  addCa,
  forgetProxy,
  keptProxy,
  namesProxy,
  proxyLibrary,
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

test('proxyLibrary compiles the library with Xcode for the simulator the first time, and gives the same path after without compiling; where the compiler fails, or the directory cannot be written, DEVICE_NOT_READY with what was said, and nothing left in the directory (net-no-app-change)', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'turtle-config-')), 'ios')
  const lines: string[] = []
  const compiler: Exec = async (file, args) => {
    lines.push([file, ...args].join(' '))
    writeFileSync(args[args.indexOf('-o') + 1]!, 'compiled')
    return ''
  }
  const refused = async (run: Exec, at: string, said: RegExp) =>
    assert.rejects(proxyLibrary(run, at), (error) => {
      assert.ok(error instanceof TurtleError, String(error))
      assert.equal(error.code, 'DEVICE_NOT_READY')
      assert.match(error.message, said)
      assert.match(error.hint ?? '', /^xcrun --sdk iphonesimulator clang --version says/)
      return true
    })

  const license = 'You have not agreed to the Xcode license agreements.'
  const failing: Exec = async () => {
    throw new ExecFailed('xcrun', 69, license)
  }
  await refused(failing, dir, /on a simulator cannot be made: You have not agreed to the Xcode/)
  assert.deepEqual(readdirSync(dir), [])
  const blocked = join(dir, 'a-file')
  writeFileSync(blocked, '')
  await refused(compiler, join(blocked, 'ios'), /cannot be made: ENOTDIR/)
  rmSync(blocked)
  assert.deepEqual(lines, [])

  const [one, two] = [await proxyLibrary(compiler, dir), await proxyLibrary(compiler, dir)]

  assert.match(one, /\/ios\/turtle-proxy-[0-9a-f]{12}\.dylib$/)
  assert.equal(two, one)
  assert.equal(readFileSync(one, 'utf8'), 'compiled')
  assert.deepEqual(readdirSync(dir), [one.slice(dir.length + 1)])
  assert.equal(lines.length, 1)
  assert.match(
    lines[0]!,
    /^xcrun --sdk iphonesimulator clang -dynamiclib .*-arch arm64 -arch x86_64 -mios-simulator-version-min=15\.0 .*\/assets\/ios\/turtle-proxy\.m$/,
  )
})

/** A program with no code for a proxy: a request of each kind of URLSession, its name the path.
 *  The last sets a proxy on its configuration itself, the port in its second argument */
const PROGRAM = `
#import <Foundation/Foundation.h>
static NSString *origin;
static void Get(NSURLSession *session, NSString *name) {
  dispatch_semaphore_t done = dispatch_semaphore_create(0);
  NSURL *url = [NSURL URLWithString:[origin stringByAppendingString:name]];
  [[session dataTaskWithURL:url completionHandler:^(NSData *d, NSURLResponse *r, NSError *e) {
    dispatch_semaphore_signal(done);
  }] resume];
  dispatch_semaphore_wait(done, DISPATCH_TIME_FOREVER);
}
int main(int argc, char **argv) {
  origin = [NSString stringWithFormat:@"http://127.0.0.1:%s/", argv[1]];
  NSURLSessionConfiguration *(^made)(void) = ^{
    return NSURLSessionConfiguration.defaultSessionConfiguration;
  };
  Get([NSURLSession sessionWithConfiguration:made()], @"default");
  Get([NSURLSession sessionWithConfiguration:NSURLSessionConfiguration.ephemeralSessionConfiguration], @"ephemeral");
  Get(NSURLSession.sharedSession, @"shared");
  [NSURLSession.sharedSession invalidateAndCancel];
  [NSURLSession.sharedSession finishTasksAndInvalidate];
  Get(NSURLSession.sharedSession, @"shared-invalidated");
  NSURLSessionConfiguration *own = made();
  own.connectionProxyDictionary = @{ @"HTTPEnable" : @1, @"HTTPProxy" : @"127.0.0.1", @"HTTPPort" : @(atoi(argv[2])) };
  Get([NSURLSession sessionWithConfiguration:own], @"own");
  return 0;
}
`

test("the library sends every URLSession of the process it is loaded in through TURTLE_PROXY, of the default configuration, of an ephemeral one and URLSession.shared, which an App may invalidate to no effect as before, this machine's own address too; a proxy the App sets on a configuration stays its own; with no TURTLE_PROXY it does nothing (net-no-app-change)", async () => {
  const dir = mkdtempSync(join(tmpdir(), 'turtle-library-'))
  const [library, program] = [join(dir, 'library.dylib'), join(dir, 'program')]
  const source = fileURLToPath(new URL('../../assets/ios/turtle-proxy.m', import.meta.url))
  writeFileSync(`${program}.m`, PROGRAM)
  const clang = (...args: string[]) =>
    execFileSync('/usr/bin/clang', ['-fobjc-arc', '-Werror', '-framework', 'Foundation', ...args])
  clang('-dynamiclib', '-Wall', '-Wextra', '-o', library, source)
  clang('-o', program, `${program}.m`)
  const got: string[] = []
  const servers = ['origin', 'tunnel', 'own'].map((name) =>
    createServer((request, response) => {
      got.push(`${name} ${new URL(request.url!, 'http://origin').pathname.slice(1)}`)
      response.end()
    }).listen(0, '127.0.0.1'),
  )
  await Promise.all(servers.map((server) => once(server, 'listening')))
  const [origin, tunnel, own] = servers.map((server) => (server.address() as AddressInfo).port)
  const requests = async (env: Record<string, string>) => {
    got.length = 0
    const loaded = { DYLD_INSERT_LIBRARIES: library, ...env }
    await realExec(program, [String(origin), String(own)], undefined, loaded)
    return [...got]
  }

  try {
    assert.deepEqual(await requests({ TURTLE_PROXY: `127.0.0.1:${tunnel}` }), [
      'tunnel default',
      'tunnel ephemeral',
      'tunnel shared',
      'tunnel shared-invalidated',
      'own own',
    ])
    assert.deepEqual(await requests({}), [
      'origin default',
      'origin ephemeral',
      'origin shared',
      'origin shared-invalidated',
      'own own',
    ])
  } finally {
    for (const server of servers) server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
