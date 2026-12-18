// A Mac that builds mobilecli's agent and has an iPhone to put it on (ios-real-device): GitHub, Xcode,
// codesign and mobilecli faked, as each line it runs, devicectl's answers the fake iPhone's, tar and
// plutil the Mac's own. The form of devicectl's list of profiles is NOT recorded: the fields are
// devicectl 699.4's own names.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import type { Exec } from '../../src/engine/ios-app.ts'
import { mobilecliBinary, mobilecliVersion } from '../../src/engine/mobilewright.ts'
import { iphone, PHONE, phoneExec, profileOf } from './fake-iphone.ts'

export const TEAM = 'ABCDE12345'
export const RUNNER = 'com.example.me.turtle-agent.com.mobilenext.devicekit-iosUITests.xctrunner'
/** The installed mobilecli's, as turtle builds its agent's */
export const VERSION = mobilecliVersion(mobilecliBinary())
/** The try of the agent, as its line comes after DEVICECTL */
export const TRY = `device process launch --device ${PHONE} --terminate-existing -- ${RUNNER}`
const APP_ON =
  'file:///private/var/containers/Bundle/Application/1/devicekit-iosUITests-Runner.app/'

/** mobilecli's source as GitHub has it, of its Xcode project the lines turtle changes alone */
export function sourceAt(path: string, ids = ['devicekit-ios', 'devicekit-iosUITests']): void {
  const dir = mkdtempSync(join(tmpdir(), 'turtle-source-'))
  const project = join(`mobilecli-${VERSION}`, 'agents/ios/devicekit/devicekit-ios.xcodeproj')
  mkdirSync(join(dir, project), { recursive: true })
  const lines = ids.flatMap((id) =>
    Array(2).fill(`\t\t\t\tPRODUCT_BUNDLE_IDENTIFIER = "com.mobilenext.${id}";\n`),
  )
  writeFileSync(join(dir, project, 'project.pbxproj'), lines.join(''))
  execFileSync('tar', ['-czf', path, '-C', dir, `mobilecli-${VERSION}`])
}

/** The Mac with the iPhone: what it ran, and the agent as it went on the iPhone */
export function mac({
  answers = {},
  source = sourceAt,
  xcode,
  found = { version: VERSION, bundleId: RUNNER },
}: {
  answers?: Record<string, unknown>
  source?: (path: string) => void
  xcode?: Error
  found?: object
} = {}) {
  const until = '2026-12-24T07:28:55.000Z'
  const phone = phoneExec(iphone(), {
    [TRY]: { process: { processIdentifier: 77 } },
    [`device info apps --device ${PHONE} --bundle-id ${RUNNER}`]: { apps: [{ url: APP_ON }] },
    [`device info processes --device ${PHONE} --search ${APP_ON}`]: {
      runningProcesses: [
        { executable: `${APP_ON}devicekit-iosUITests-Runner`, processIdentifier: 77 },
      ],
    },
    [`device process terminate --device ${PHONE} --pid 77 --kill --wait-timeout 10`]: {},
    [`device profile list --device ${PHONE} --type provisioning --search ${RUNNER}`]: {
      provisioningProfiles: [
        // One that a build since has replaced, which stays till it runs out
        profileOf(RUNNER, '2026-01-01T00:00:00.000Z'),
        profileOf(RUNNER, until),
      ],
    },
    ...answers,
  })
  const ran: string[] = []
  const exec: Exec = async (file, args, input) => {
    if (!['plutil', 'tar', 'xcrun'].includes(file)) ran.push([basename(file), ...args].join(' '))
    switch (file) {
      case 'curl':
        source(args[args.indexOf('-o') + 1]!)
        return ''
      case 'xcodebuild': {
        if (xcode !== undefined) throw xcode
        const dd = args[args.indexOf('-derivedDataPath') + 1]!
        const app = join(dd, 'Build/Products/Debug-iphoneos/devicekit-iosUITests-Runner.app')
        mkdirSync(app, { recursive: true })
        writeFileSync(
          join(app, 'Info.plist'),
          '<plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>1.0</string></dict></plist>',
        )
        return ''
      }
      case 'codesign': {
        const to = /^--extract-certificates=(.*)$/.exec(args[1]!)?.[1]
        if (to !== undefined) writeFileSync(`${to}0`, 'the certificate')
        return ''
      }
      default:
        if (!file.includes('mobilecli')) return phone.exec(file, args, input)
        return JSON.stringify({ status: 'ok', data: { message: 'installed', agent: found } })
    }
  }
  return { exec, ran, lines: phone.lines, until }
}
