// mobilecli's agent on a real iPhone, which turtle device prepare puts there (ios-real-device):
// the XCUITest runner that reads and drives the App. mobilecli has no build of it that a person's
// own iPhone takes, as one is signed for a team's devices alone, so turtle builds it: from the source
// of the installed mobilecli's version, under a bundle id of the person's own, signed by the Apple
// account in this Mac's Xcode. It goes by mobilecli's version, which Xcode does not write in it, so
// that an old one is told from this one. Tried with a free account's team, whose profiles run out
// after 7 days: run before then, the same command keeps that day, as Xcode keeps its profile.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { userDir } from '../ca-trust.ts'
import { TurtleError } from '../errors.ts'
import { agentOn } from './ios.ts'
import { type Exec, ExecFailed } from './ios-app.ts'
import { expiryOf, install, isLocked, locked, startProblem } from './ios-device.ts'

/** Whose account signs the agent, and what its bundle id starts with: a bundle id is one team's,
 *  worldwide */
export interface Signing {
  team: string
  prefix: string
}

/** Where they are kept once a build was signed with them: for every project, as an iPhone has one
 *  agent, and a team is no project's to name */
export const signingFile = (): string => join(userDir(), 'ios-signing.json')

function kept(): Partial<Signing> {
  try {
    return JSON.parse(readFileSync(signingFile(), 'utf8')) as Partial<Signing>
  } catch {
    return {}
  }
}

/** The team and the prefix to sign with: those given, else those kept */
function signingOf(given: Partial<Signing>): Signing {
  const before = kept()
  const { team = before.team, prefix = before.prefix } = given
  const hint =
    "--team is your Apple team's id, 10 letters and digits, which a free account has too: Xcode > " +
    "Settings > Accounts signs you in, and a project's Signing & Capabilities lists the teams. " +
    '--prefix is a reverse domain of your own, com.yourname say. turtle keeps both in ' +
    `${signingFile()}: a later device prepare needs neither`
  if (team === undefined || prefix === undefined) {
    const without = team === undefined ? '--team' : '--prefix'
    throw new TurtleError('USAGE', `device prepare on a real iPhone needs ${without}`, { hint })
  }
  if (!/^[A-Z0-9]{10}$/.test(team)) {
    throw new TurtleError('USAGE', `${team} is not the id of an Apple team`, { hint })
  }
  if (!/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(prefix)) {
    throw new TurtleError('USAGE', `${prefix} is not the start of a bundle id`, { hint })
  }
  return { team, prefix }
}

/** The ids of mobilecli's project: the App its UI tests want, which nothing puts on the iPhone, and
 *  the tests, whose runner is the agent. mobilecli finds it by how its id ends */
const HOST = 'com.mobilenext.devicekit-ios'
const TESTS = 'com.mobilenext.devicekit-iosUITests'

/** Where it is built, anew each time */
const workDir = (): string =>
  join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'turtle', 'ios-agent')

/** What Xcode says of a team that cannot sign, and what to do about it */
const SIGNING: [RegExp, string][] = [
  [
    /No Account for Team/,
    "Xcode's accounts have none of this team: sign in to it in Xcode > Settings > Accounts, or name " +
      'another with --team',
  ],
  [/No Accounts/, 'Xcode has no Apple account: sign in to one in Xcode > Settings > Accounts'],
  [
    /maximum number of registered \w+ devices/,
    "A free account's team takes 3 devices, and no page of Apple's takes one off: wait for one to " +
      "lapse, a week after it was added by what Apple's engineers say, or sign with another team, --team",
  ],
]

/** mobilecli's project of the agent, from its source at the version, with ids of the person's own */
async function sourceOf(run: Exec, work: string, version: string, prefix: string): Promise<string> {
  const url = `https://github.com/mobile-next/mobilecli/archive/refs/tags/${version}.tar.gz`
  const archive = join(work, 'mobilecli.tar.gz')
  const source = join(work, 'source')
  mkdirSync(source, { recursive: true })
  try {
    await run('curl', [
      ...['-fsSL', '--proto', '=https', '--connect-timeout', '30', '--max-time', '600'],
      ...['-o', archive, url],
    ])
  } catch (error) {
    if (!(error instanceof ExecFailed)) throw error
    throw new TurtleError(
      'DEVICE_NOT_READY',
      `mobilecli's source did not download: ${error.said}`,
      {
        hint: `It comes from ${url}: check this Mac's network`,
        data: { url, error: error.said },
      },
    )
  }
  const inside = `mobilecli-${version}/agents/ios/devicekit`
  await run('tar', ['-x', '-z', '-f', archive, '-C', source, '--strip-components', '4', inside])
  const project = join(source, 'devicekit-ios.xcodeproj')
  const file = join(project, 'project.pbxproj')
  const theirs = readFileSync(file, 'utf8')
  const host = `${prefix}.turtle-agent`
  const own = theirs
    .replaceAll(`PRODUCT_BUNDLE_IDENTIFIER = "${HOST}";`, `PRODUCT_BUNDLE_IDENTIFIER = "${host}";`)
    .replaceAll(
      `PRODUCT_BUNDLE_IDENTIFIER = "${TESTS}";`,
      `PRODUCT_BUNDLE_IDENTIFIER = "${host}.${TESTS}";`,
    )
  if (!own.includes(`"${host}";`) || !own.includes(`"${host}.${TESTS}";`)) {
    throw new TurtleError(
      'DEVICE_NOT_READY',
      `mobilecli ${version}'s agent has other bundle ids than turtle knows`,
      { hint: 'Report it: this version of turtle cannot build the agent of this mobilecli' },
    )
  }
  writeFileSync(file, own)
  return project
}

/** The agent built for the iPhone and signed, an .app */
async function build(
  run: Exec,
  work: string,
  { id, version, team, prefix }: { id: string; version: string } & Signing,
): Promise<string> {
  const project = await sourceOf(run, work, version, prefix)
  const built = join(work, 'build')
  try {
    await run('xcodebuild', [
      ...['build-for-testing', '-quiet', '-project', project, '-scheme', 'devicekit-ios'],
      ...['-destination', `id=${id}`, '-derivedDataPath', built],
      // A profile of the person's own team, with this iPhone in it, made where there is none
      ...['-allowProvisioningUpdates', '-allowProvisioningDeviceRegistration'],
      ...[`DEVELOPMENT_TEAM=${team}`, 'CODE_SIGN_STYLE=Automatic'],
    ])
  } catch (error) {
    if (!(error instanceof ExecFailed)) throw error
    const said = `${error.said}\n${error.stdout}`
    const log = join(work, 'build.log')
    writeFileSync(log, said)
    const first = /^.*\berror: (.*)$/m.exec(said)?.[1] ?? error.said.split('\n').at(-1)!
    const known = SIGNING.find(([pattern]) => pattern.test(said))
    const what = known === undefined ? first : known[0].exec(said)![0]
    throw new TurtleError('DEVICE_NOT_READY', `Xcode could not build mobilecli's agent: ${what}`, {
      hint: known?.[1] ?? `All it wrote: ${log}`,
      data: { error: first, log, team },
    })
  }
  const app = join(built, 'Build', 'Products', 'Debug-iphoneos', 'devicekit-iosUITests-Runner.app')
  const info = join(app, 'Info.plist')
  // The home screen would show the name of its process, which mobilecli goes by
  await run('plutil', ['-replace', 'CFBundleDisplayName', '-string', 'Turtle Runner', info])
  await run('plutil', ['-replace', 'CFBundleShortVersionString', '-string', version, info])
  // Signed again, as it was: by the certificate Xcode took, which codesign names by its SHA-1
  const certificate = join(work, 'certificate')
  await run('codesign', ['-d', `--extract-certificates=${certificate}`, app])
  const identity = createHash('sha1')
    .update(readFileSync(`${certificate}0`))
    .digest('hex')
  const same = '--preserve-metadata=entitlements'
  await run('codesign', ['--force', '--sign', identity.toUpperCase(), same, app])
  return app
}

/** What device prepare did on a real iPhone */
export interface Prepared {
  bundleId: string
  version: string
  signing: Signing
  /** When iOS starts it no more: undefined where the iPhone does not say */
  until?: Date
  /** What keeps it from starting, and what to do about it */
  problem?: { said: string; hint?: string }
}

/** Builds the agent of this mobilecli, `version`, puts it on the iPhone over the one there, and
 *  tries whether it starts. The team and the prefix are kept once Xcode signed with them */
export async function prepareAgent(
  run: Exec,
  id: string,
  given: Partial<Signing>,
  { binary, version, say }: { binary: string; version: string; say: (line: string) => void },
): Promise<Prepared> {
  const signing = signingOf(given)
  // Before the minutes of a build: an install goes on a locked one, and the try after it would not
  if (await locked(run, id)) throw isLocked(id)
  const bundleId = `${signing.prefix}.turtle-agent.${TESTS}.xctrunner`
  say(
    `turtle: building mobilecli ${version}'s agent and signing it for team ${signing.team}, which ` +
      'takes a minute or more',
  )
  const work = workDir()
  rmSync(work, { recursive: true, force: true })
  const app = await build(run, work, { id, version, ...signing })
  mkdirSync(dirname(signingFile()), { recursive: true })
  writeFileSync(signingFile(), `${JSON.stringify(signing, null, 2)}\n`)
  await install(
    run,
    id,
    app,
    'The iPhone on its cable and unlocked, with Developer Mode on? One signed by another team with ' +
      `this id goes off it first: xcrun devicectl device uninstall app --device ${id} ${bundleId}`,
  )
  const problem = await startProblem(run, id, bundleId)
  const on = await agentOn(run, binary, id)
  if (!on.ok || on.version !== version) {
    throw new TurtleError(
      'DEVICE_NOT_READY',
      `mobilecli does not find the agent turtle put on device ${id}: ` +
        (on.ok ? `it finds version ${on.version}, ${on.bundleId}` : on.said),
      {
        hint: 'An agent under another prefix is there too? Take it off the iPhone',
        data: { bundleId, version, found: on },
      },
    )
  }
  const until = await expiryOf(run, id, bundleId).catch(() => undefined)
  return { bundleId, version, signing, ...(until && { until }), ...(problem && { problem }) }
}
