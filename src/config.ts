// defineConfig for turtle.config.ts, which is itself the Playwright config (A§4.12, §6.10): it
// checks turtle's fields, maps each project to a Playwright project, and hands the result to
// Mobilewright's defineConfig, which adds the device pool. Playwright sees turtle's own fields only
// in metadata.turtle.
import { extname, join, resolve } from 'node:path'
import type { PlaywrightTestConfig } from '@playwright/test'
import { defineConfig as mobilewrightConfig } from './engine/index.ts'
import { TurtleError } from './errors.ts'

export interface ProjectConfig {
  name: string
  platform: 'android' | 'ios'
  /** A name pattern or an id picks one device of the type */
  device: { type: 'emulator' | 'simulator' | 'real'; name?: RegExp; id?: string }
  app?: string
  bundleId: string
  /** The activity the App is launched with: a debug build with two LAUNCHER activities needs it */
  launchActivity?: string
  /** The UI language the project's cases are written in, a BCP 47 tag as 'en' or 'en-US': the
   *  text they assert is that language's. Where it is given, the device's has to be it */
  locale?: string
}

export type NetConfig = { adminUrl: string; session?: string } | false

export interface TurtleConfig {
  cases?: string
  tests?: string
  runs?: string
  /** The file that exports the interrupt registry */
  interrupts?: string
  net?: NetConfig
  projects: ProjectConfig[]
  /** In ms: one action, one expect, one case */
  timeouts?: { action?: number; expect?: number; case?: number }
  executor?: 'none'
}

/** turtle's own fields. JSON, since that is how Playwright hands metadata to its workers */
export interface TurtleMetadata {
  cases: string
  runs: string
  /** .turtle/snapshots, which git ignores: a snapshot holds the App's login */
  snapshots: string
  interrupts?: string
  net: NetConfig
  projects: Record<string, { app?: string; launchActivity?: string; locale?: string }>
}

const PLATFORMS: readonly string[] = ['android', 'ios']

/** A BCP 47 tag, as far as turtle reads one: subtags of letters and digits, joined by - */
const LOCALE = /^[a-z\d]+(?:-[a-z\d]+)*$/i

/** Playwright's 30 s is a web page's: a mobile case starts with a cold start of the App, which
 *  alone takes 15 to 20 s on the emulator it was measured on (spike-notes §2) */
const CASE_TIMEOUT = 300_000

/** The globalSetup that connects to the tunnel: the module beside this one, as source or as built */
const NET_SETUP = join(import.meta.dirname, `net-setup${extname(import.meta.filename)}`)

/** turtle's reporter, in place of Playwright's list: report/reporter, as source or as built */
const REPORTER: [string] = [
  join(import.meta.dirname, 'report', `reporter${extname(import.meta.filename)}`),
]

function invalid(message: string, hint?: string): TurtleError {
  return new TurtleError('CONFIG_INVALID', message, { hint })
}

/** Only what Playwright cannot check: it knows none of turtle's fields */
function check(config: TurtleConfig): void {
  if (!config.projects?.length) {
    throw invalid(
      'turtle.config.ts has no project',
      'a project has a name, platform, device and bundleId',
    )
  }
  for (const { name, platform, device, bundleId, locale } of config.projects) {
    if (!PLATFORMS.includes(platform)) {
      throw invalid(
        `project ${name}: unknown platform ${platform}`,
        "platform is 'android' or 'ios'",
      )
    }
    if (device === undefined) {
      throw invalid(
        `project ${name} has no device`,
        "device: { type: 'emulator', name: /Pixel 8/ } picks one of the type, by a name pattern " +
          'or an id',
      )
    }
    if (bundleId === undefined) {
      throw invalid(`project ${name} has no bundleId`, "bundleId is the App's id: com.example.app")
    }
    if (locale !== undefined && !(typeof locale === 'string' && LOCALE.test(locale))) {
      throw invalid(
        `project ${name}: locale ${JSON.stringify(locale)} is not a language tag`,
        'locale is the UI language the cases are written in, as a BCP 47 tag: letters and ' +
          "digits, subtags joined by -, as 'en' or 'en-US'",
      )
    }
  }
  for (const field of ['judge', 'gate']) {
    if (field in config) {
      throw invalid(`${field} is not in this version of turtle`, 'every assertion is strict')
    }
  }
  if (config.executor !== undefined && config.executor !== 'none') {
    throw invalid(`executor ${config.executor} is not in this version of turtle`, "it is 'none'")
  }
  const { net } = config
  if (net !== undefined && net !== false && typeof net?.adminUrl !== 'string') {
    throw invalid('net is { adminUrl, session? } or false')
  }
}

/** The admin port's URL as turtle adds each path to it: tunnel's README writes it with /__admin__,
 *  which turtle adds itself, and a / at its end would make each path start with two */
function adminPort(net: NetConfig): NetConfig {
  return net && { ...net, adminUrl: net.adminUrl.replace(/(?:\/__admin__)?\/*$/, '') }
}

export function defineConfig(config: TurtleConfig): PlaywrightTestConfig {
  check(config)
  // Relative to the directory turtle runs in: turtle run hands Playwright the turtle.config.ts in
  // it, which makes it the config's directory as well
  const cases = resolve(config.cases ?? 'cases')
  const runs = resolve(config.runs ?? 'runs')
  const turtle: TurtleMetadata = {
    cases,
    runs,
    snapshots: resolve('.turtle', 'snapshots'),
    ...(config.interrupts !== undefined && { interrupts: resolve(config.interrupts) }),
    net: adminPort(config.net ?? false),
    projects: Object.fromEntries(
      config.projects.map(({ name, app, launchActivity, locale }) => [
        name,
        {
          ...(app !== undefined && { app: resolve(app) }),
          ...(launchActivity !== undefined && { launchActivity }),
          ...(locale !== undefined && { locale }),
        },
      ]),
    ),
  }
  // test.case reads the md while Playwright collects the tests, before any fixture runs
  process.env.TURTLE_CASES_DIR = cases

  const { timeouts = {} } = config
  const playwright = {
    testDir: resolve(config.tests ?? 'tests'),
    // Playwright empties its outputDir at the start of every run: a directory of its own
    outputDir: resolve(runs, 'test-results'),
    workers: 1,
    reporter: [REPORTER],
    expect: { timeout: timeouts.expect },
    use: { actionTimeout: timeouts.action },
    // Mobilewright's defineConfig runs it after its device pool's (A§6.10)
    ...(turtle.net !== false && { globalSetup: NET_SETUP }),
    metadata: { turtle },
    projects: config.projects.map(({ name, platform, device, bundleId }) => ({
      name,
      // Each project's, not the config's: Mobilewright's fixture makes the config's timeout that of
      // every call to the device, where a dump that hangs should fail in the driver's 30 s
      timeout: timeouts.case ?? CASE_TIMEOUT,
      use: {
        platform,
        deviceType: device.type,
        deviceName: device.name,
        deviceId: device.id,
        bundleId,
        // turtle launches the App itself, with launchActivity
        autoAppLaunch: false,
      },
    })),
  }
  return mobilewrightConfig(playwright)
}
