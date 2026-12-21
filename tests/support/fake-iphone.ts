// A real iPhone as turtle reaches one, through Xcode's devicectl (ios-real-device): one App
// installed, its data container a temporary directory, its process there or not. The answers are
// the JSON devicectl 699.4 wrote for an iPhone with iOS 27.2.1, the fields turtle does not read
// left out, the ids and the names made up. tar and plutil are the Mac's own.
import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type Exec, ExecFailed, exec as realExec } from '../../src/engine/ios-app.ts'
import { theMobilecli } from '../../src/engine/mobilewright.ts'
import { APP } from './fake-simulator.ts'
import { tempDir } from './temp.ts'

export { APP }
export const PHONE = '00008101-000000000000001E'
/** What each call of devicectl starts with: its time limit, in seconds, is of the call's kind */
export const DEVICECTL = /^xcrun devicectl --quiet --timeout (\d+) --json-output - /

/** Where the App's bundle is on it */
export const BUNDLE =
  'file:///private/var/containers/Bundle/Application/3D4E5F60-0000-4000-8000-000000000001/Example.app/'

/** An error as devicectl nests them: its description, why, and the one under it */
export interface DevicectlError {
  domain: string
  code: number
  description?: string
  reason?: string
  under?: DevicectlError
}

const errorJson = ({ domain, code, description, reason, under }: DevicectlError): object => ({
  code,
  domain,
  userInfo: {
    ...(description && { NSLocalizedDescription: { string: description } }),
    ...(reason && { NSLocalizedFailureReason: { string: reason } }),
    ...(under && { NSUnderlyingError: { error: errorJson(under) } }),
  },
})

/** devicectl ending with 1, its JSON on stdout and its text for a person on stderr */
export function devicectlFailed(error: DevicectlError): ExecFailed {
  const text = `ERROR: ${error.description} (${error.domain} error ${error.code})`
  const json = { error: errorJson(error), info: { outcome: 'failed', version: '699.4' } }
  return new ExecFailed('xcrun devicectl', 1, text, JSON.stringify(json))
}

const CORE = 'com.apple.dt.CoreDeviceError'
const notLaunched = (reason: string, under: DevicectlError) =>
  devicectlFailed({
    domain: CORE,
    code: 10002,
    description: 'The application failed to launch.',
    reason,
    under,
  })

/** What devicectl says of an App that is not on the phone */
export const NOT_THERE = (bundleId: string) =>
  notLaunched(`The requested application ${bundleId} is not installed.`, {
    domain: 'NSOSStatusErrorDomain',
    code: -10814,
  })

/** And of a phone it does not know, or that is out of reach */
export const NO_PHONE = (udid: string) =>
  devicectlFailed({
    domain: CORE,
    code: 1000,
    description: `The specified device was not found. (Name: ${udid})`,
  })

/** And of a build with no signature: why is in the error nested deepest, and the ones over it are
 *  general and in the iPhone's own language */
export const NOT_INSTALLED = devicectlFailed({
  domain: CORE,
  code: 3002,
  description: 'Failed to install the app on the device.',
  under: {
    domain: 'IXUserPresentableErrorDomain',
    code: 14,
    description: '无法安装“Example”',
    reason: '无法安装此App，因为无法验证其完整性。',
    under: {
      domain: 'MIInstallerErrorDomain',
      code: 13,
      description:
        'Failed to verify code signature of /var/installd/Library/Caches/' +
        'com.apple.mobile.installd.staging/temp.AbCdEf/extracted/Payload/Example.app : ' +
        '0xe800801c (No code signature found.)',
    },
  },
})

/** A build of the App on this Mac, an .app of version 2.11.0 (1130) for an iPhone unless told
 *  otherwise, which appPath names */
export function buildOf({
  id = APP,
  platform = 'iPhoneOS',
  versionName = '2.11.0',
  versionCode = '1130',
} = {}): string {
  const app = join(tempDir('turtle-build-'), 'Example.app')
  mkdirSync(app)
  const strings = {
    CFBundleIdentifier: id,
    CFBundleShortVersionString: versionName,
    CFBundleVersion: versionCode,
  }
  writeFileSync(
    join(app, 'Info.plist'),
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<plist version="1.0"><dict>',
      ...Object.entries(strings).map(
        ([key, value]) => `<key>${key}</key><string>${value}</string>`,
      ),
      `<key>CFBundleSupportedPlatforms</key><array><string>${platform}</string></array>`,
      '</dict></plist>',
    ].join('\n'),
  )
  return app
}

/** The iPhone with the App on it, signed in, at version 2.11.0 (1130), and running unless told
 *  otherwise */
export function iphone({ running = true, accessible = true, installed = true } = {}) {
  const data = tempDir('turtle-iphone-')
  mkdirSync(join(data, 'Documents'))
  mkdirSync(join(data, 'Library', 'Preferences'), { recursive: true })
  writeFileSync(join(data, 'Documents', 'token.txt'), 'logged-in')
  writeFileSync(join(data, 'Library', 'Preferences', `${APP}.plist`), 'prefs')
  return {
    data,
    installed,
    accessible,
    pid: running ? 4321 : undefined,
    /** The ids of the crash reports on it */
    crashes: [] as string[],
    locked: false,
    wired: true,
    developerMode: true,
    /** mobilecli's agent on it: undefined for none */
    agent: { bundleId: AGENT, version: theMobilecli().version } as
      { bundleId: string; version: string } | undefined,
    agentRuns: false,
    /** When the profile of each App on it runs out, by its id */
    until: {} as Record<string, string>,
  }
}

/** The profile Xcode made for an App, as devicectl lists it: its appIdentifier is the name of the App
 *  ID, which Xcode makes of the App's id, and its own name ends in the App's id */
export const profileOf = (id: string, expirationDate: string) => ({
  appIdentifier: `XC ${id.replaceAll('.', ' ')}`,
  expirationDate,
  name: `iOS Team Provisioning Profile: ${id}`,
})

/** mobilecli's agent, as turtle device prepare names one */
export const AGENT = 'com.example.me.turtle-agent.com.mobilenext.devicekit-iosUITests.xctrunner'
const AGENT_BUNDLE =
  'file:///private/var/containers/Bundle/Application/3D4E5F60-0000-4000-8000-000000000002/devicekit-iosUITests-Runner.app/'

/** What mobilecli device crashes list answers of these, as its internal/cli/device_crashes.go and
 *  internal/devices/common.go write it: NOT recorded from an iPhone */
export const crashList = (ids: readonly string[]): string =>
  JSON.stringify({
    status: 'ok',
    data: ids.map((id) => {
      const [, processName, day, h, m, s] = /^(.+)-(\d{4}-\d\d-\d\d)-(\d\d)(\d\d)(\d\d)\.ips$/.exec(
        id,
      )!
      return { processName, timestamp: `${day} ${h}:${m}:${s}`, id }
    }),
  })

/** What mobilecli device crashes get answers of one of these: the report, whose first line has its
 *  time with the zone, here `ahead` minutes ahead of this Mac's. NOT recorded from an iPhone: its
 *  time has the form of the reports macOS writes, whose file name has that time as well */
export function crashReport(id: string, ahead = 0): string {
  const [, day, h, m, s] = /-(\d{4}-\d\d-\d\d)-(\d\d)(\d\d)(\d\d)\.ips$/.exec(id)!
  const east = ahead - new Date(`${day}T${h}:${m}:${s}`).getTimezoneOffset()
  const two = (n: number) => String(Math.trunc(n)).padStart(2, '0')
  const zone = `${east < 0 ? '-' : '+'}${two(Math.abs(east) / 60)}${two(Math.abs(east) % 60)}`
  const header = { app_name: 'Example', timestamp: `${day} ${h}:${m}:${s}.00 ${zone}` }
  const content = `${JSON.stringify(header)}\n{\n  "pid" : 4321\n}\n`
  return JSON.stringify({ status: 'ok', data: { id, content } })
}

export type Iphone = ReturnType<typeof iphone>

/** The next launch's process: an iPhone gives no two the same */
let nextPid = 4322

/** An exec that answers devicectl as the phone would, runs tar for real, and records each line,
 *  devicectl's by what comes after DEVICECTL. `answers` stand in for the phone's, by that */
export function phoneExec(phone: Iphone, answers: Record<string, unknown> = {}) {
  const lines: string[] = []
  /** The time limit of each call of devicectl, in seconds, by its first three words */
  const limits: Record<string, number> = {}
  const exec: Exec = async (file, args, input) => {
    if (file === 'plutil') return realExec(file, args, input)
    if (file === 'tar') {
      lines.push(`tar ${args[0]}`)
      return realExec(file, args, input)
    }
    if (args.join(' ') === `device crashes list --device ${PHONE}`) return crashList(phone.crashes)
    if (args.join(' ').startsWith('device crashes get ')) return crashReport(args[3]!)
    if (args.join(' ') === `agent status --device ${PHONE}`) {
      if (phone.agent === undefined) {
        throw new ExecFailed('mobilecli agent status', 1, 'Agent is not installed on the device')
      }
      return JSON.stringify({ status: 'ok', data: { agent: phone.agent } })
    }
    const whole = [file, ...args].join(' ')
    const limit = DEVICECTL.exec(whole)?.[1]
    if (limit === undefined) throw new Error(`no answer for ${whole}`)
    const line = whole.replace(DEVICECTL, '')
    lines.push(line)
    limits[line.split(' ', 3).join(' ')] = Number(limit)
    const answer = answers[line] ?? answerOf(phone, args.slice(6))
    if (answer instanceof Error) throw answer
    return `${JSON.stringify({ info: { outcome: 'success', version: '699.4' }, result: answer })}\n`
  }
  return { exec, lines, limits }
}

/** The value of an option among devicectl's arguments */
const valueOf = (args: readonly string[], option: string) => args[args.indexOf(option) + 1]!

function answerOf(phone: Iphone, args: readonly string[]): unknown {
  const command = args.slice(0, 3).join(' ')
  if (valueOf(args, '--device') !== PHONE) return NO_PHONE(valueOf(args, '--device'))
  const executable = `${BUNDLE}Example`
  switch (command) {
    case 'device info apps': {
      if (valueOf(args, '--bundle-id') === AGENT && phone.agent !== undefined) {
        return { apps: [{ bundleIdentifier: AGENT, url: AGENT_BUNDLE }] }
      }
      const there = phone.installed && valueOf(args, '--bundle-id') === APP
      const app = {
        builtByDeveloper: true,
        bundleIdentifier: APP,
        bundleVersion: '1130',
        containerAccessible: phone.accessible,
        name: 'Example',
        url: BUNDLE,
        version: '2.11.0',
      }
      return { apps: there ? [app] : [] }
    }
    case 'device info lockState':
      return { passcodeRequired: phone.locked, unlockedSinceBoot: true }
    case 'device info details':
      return {
        connectionProperties: { transportType: phone.wired ? 'wired' : 'localNetwork' },
        deviceProperties: {
          osVersionNumber: '27.2.1',
          developerModeStatus: phone.developerMode ? 'enabled' : 'disabled',
        },
      }
    case 'device profile list': {
      const id = valueOf(args, '--search')
      const until = phone.until[id]
      return { provisioningProfiles: until === undefined ? [] : [profileOf(id, until)] }
    }
    // Over the one there: its data stays
    case 'device install app':
      return { installedApplications: [{ bundleID: APP }] }
    case 'device info processes': {
      const all = [
        // An extension of the App's, which is not the App
        {
          executable: `${BUNDLE}PlugIns/Widget.appex/Widget`,
          processIdentifier: 4000,
        },
        ...(phone.pid === undefined ? [] : [{ executable, processIdentifier: phone.pid }]),
        ...(phone.agentRuns
          ? [{ executable: `${AGENT_BUNDLE}devicekit-iosUITests-Runner`, processIdentifier: 4100 }]
          : []),
      ]
      const search = valueOf(args, '--search')
      return { runningProcesses: all.filter((each) => each.executable.includes(search)) }
    }
    case 'device process launch': {
      const bundleId = args[args.indexOf('--') + 1]!
      if (!phone.installed || bundleId !== APP) return NOT_THERE(bundleId)
      phone.pid ??= nextPid++
      return { process: { executable, processIdentifier: phone.pid } }
    }
    case 'device process terminate':
      // mobilecli's agent, as turtle ends one that does not get ready
      if (Number(valueOf(args, '--pid')) === 4100 && phone.agentRuns) {
        phone.agentRuns = false
        return { signal: { name: 'SIGKILL', value: 9 } }
      }
      if (Number(valueOf(args, '--pid')) !== phone.pid) {
        return devicectlFailed({
          domain: CORE,
          code: 10014,
          description: 'Failed to send signal 9 to process 4,321.',
          reason: 'No such process; the process may have already terminated.',
          under: { domain: 'NSPOSIXErrorDomain', code: 3 },
        })
      }
      phone.pid = undefined
      return { signal: { name: 'SIGKILL', value: 9 } }
    case 'device copy from':
      cpSync(phone.data, valueOf(args, '--destination'), { recursive: true })
      return {}
    case 'device copy to': {
      if (valueOf(args, '--remove-existing-content') === 'true') {
        for (const entry of readdirSync(phone.data)) {
          rmSync(join(phone.data, entry), { recursive: true })
        }
      }
      cpSync(valueOf(args, '--source'), phone.data, { recursive: true })
      return {}
    }
    default:
      throw new Error(`no answer for devicectl ${args.join(' ')}`)
  }
}
