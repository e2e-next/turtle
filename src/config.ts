// defineConfig for turtle.config.ts, which is itself the Playwright config (A§4.12, §6.10): it
// checks turtle's fields, maps each project to a Playwright project, and hands the result to
// Mobilewright's defineConfig, which adds the device pool. Playwright sees turtle's own fields only
// in metadata.turtle.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import type { PlaywrightTestConfig } from '@playwright/test'
import { parseCase } from './case/load.ts'
import { ignoredByProject } from './case/project-ts.ts'
import { mobilecliDriver, defineConfig as mobilewrightConfig } from './engine/index.ts'
import { TurtleError } from './errors.ts'
import { LOCALE } from './locale.ts'

export interface ProjectConfig {
  name: string
  platform: 'android' | 'ios'
  /** A name pattern or an id picks one device of the type */
  device: { type: 'emulator' | 'simulator' | 'real'; name?: RegExp; id?: string }
  bundleId: string
  /** The activity the App is launched with: a debug build with two LAUNCHER activities needs it */
  launchActivity?: string
  /** The App's .app on this Mac, signed for the iPhone, relative to the config file. A real iPhone
   *  alone reads it, to put a snapshot back (ios-real-device): turtle installs it over the App
   *  there. On Android and on an iOS simulator it does nothing */
  appPath?: string
  /** The UI language the project's cases are written in, a BCP 47 tag as 'en' or 'en-US': the
   *  text they assert is that language's. Where it is given, the device's has to be it */
  locale?: string
}

export type NetConfig =
  | {
      adminUrl: string
      session?: string
      /** The tunnel of each device that has one of its own you start, by mobilecli's id of the
       *  device: an emulator's AVD name, a phone's serial. An Android device not here goes through
       *  its instance of adminUrl's tunnel, or adminUrl's where that tunnel opens none; an iOS
       *  simulator through adminUrl's (per-device-tunnel) */
      devices?: Record<string, string>
      /** Names whose values turtle takes out of what it reads of the network and the App's log,
       *  on top of its own words and tunnel's redact_headers: a JSON key, a header, a query
       *  parameter, a name in text. A bare `code` say, which turtle leaves alone since it is as
       *  often an error's code that a case asserts on as a sign-in's */
      redact?: string[]
    }
  | false

/** Who judges expect.ai (A§4.5): a headless command, `claude -p` or `codex exec`, run by the
 *  command backend (src/ai/command.ts). file and api are names kept for later versions */
export interface JudgeConfig {
  mode: 'command'
  /** argv, never through a shell: {taskDir}, {out} and {project} are filled in */
  command: string[]
  /** How long a verdict may take, CLI start included, in ms: 120 s by default */
  timeoutMs?: number
  /** Over turtle's environment; null takes a variable out, an API key say */
  env?: Record<string, string | null>
}

/** What runs agent.act (A§4.10): a headless command that acts through a session of its own.
 *  acp and builtin are names kept for later versions */
export interface ExecutorConfig {
  name: 'command'
  /** argv, never through a shell: {taskDir}, {out}, {session} and {project} are filled in */
  command: string[]
  /** What one agent.act may spend: 15 actions and 300 s by default */
  budget?: { actions?: number; timeoutMs?: number }
  env?: Record<string, string | null>
}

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
  judge?: JudgeConfig
  executor?: 'none' | ExecutorConfig
  /** What an App change touches, for turtle run --affected: a glob of the paths in the App's
   *  repository, as Node's path.matchesGlob reads one, to the tags of the cases it touches */
  affected?: Record<string, string[]>
  /** How often a case whose md has the tag flaky runs again after it fails: 1 by default. No other
   *  case runs again (stage 2) */
  retries?: { flaky?: number }
  /** runs/stats.json and turtle stats (stage 2): how many runs of a case it keeps, 20 by default,
   *  and after how many days in quarantine, or without a pass, a case is stale, 14 by default */
  stats?: { window?: number; staleDays?: number }
}

/** turtle's own fields. JSON, since that is how Playwright hands metadata to its workers */
export interface TurtleMetadata {
  cases: string
  runs: string
  /** .turtle/snapshots, which git ignores: a snapshot holds the App's login */
  snapshots: string
  interrupts?: string
  net: NetConfig
  projects: Record<string, { launchActivity?: string; appPath?: string; locale?: string }>
  /** With every default filled in: none, and expect.ai is JUDGE_UNAVAILABLE */
  judge?: Required<JudgeConfig>
  /** None for 'none', and agent.act is NO_EXECUTOR */
  executor?: Required<ExecutorConfig> & { budget: { actions: number; timeoutMs: number } }
  affected?: Record<string, string[]>
  stats?: { window?: number; staleDays?: number }
}

/** How often test.case has a flaky case run again, as defineConfig sets it from retries.flaky */
export const FLAKY_RETRIES = 'TURTLE_FLAKY_RETRIES'

/** The defaults the spec's approval set (local-ai-core, pending 2) */
const JUDGE_TIMEOUT = 120_000
const ACT_BUDGET = { actions: 15, timeoutMs: 300_000 }

const PLATFORMS: readonly string[] = ['android', 'ios']

/** Playwright's 30 s is a web page's: a mobile case starts with a cold start of the App, which
 *  alone takes 15 to 20 s on the emulator it was measured on (spike-notes §2) */
const CASE_TIMEOUT = 300_000

/** The globalSetup that connects to the tunnel: the module beside this one, as source or as built */
const NET_SETUP = join(import.meta.dirname, `net-setup${extname(import.meta.filename)}`)

/** The globalTeardown that puts back what it set on the devices, beside it */
const NET_TEARDOWN = join(import.meta.dirname, `net-teardown${extname(import.meta.filename)}`)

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
  if ('gate' in config) {
    throw invalid('gate is not in this version of turtle', 'every assertion is strict')
  }
  const { judge, executor } = config
  if (judge !== undefined) {
    const mode = (judge as { mode?: unknown } | null)?.mode
    if (mode !== 'command') {
      throw invalid(
        `judge mode ${String(mode)} is not in this version of turtle`,
        "judge: { mode: 'command', command: ['claude', '-p', …] }: copy one from turtle's package, " +
          'assets/templates/ai-claude.txt or ai-codex.txt. turtle init writes one only into a ' +
          'config it creates',
      )
    }
    checkCommand('judge', judge.command)
    positive('judge', 'timeoutMs', judge.timeoutMs)
  }
  if (executor !== undefined && executor !== 'none') {
    const name = typeof executor === 'object' ? (executor as { name?: unknown }).name : executor
    if (name !== 'command') {
      throw invalid(
        `executor ${String(name)} is not in this version of turtle`,
        "executor: { name: 'command', command: ['claude', '-p', …] }, or 'none'",
      )
    }
    checkCommand('executor', executor.command)
    positive('executor', 'budget.actions', executor.budget?.actions)
    positive('executor', 'budget.timeoutMs', executor.budget?.timeoutMs)
  }
  const { net } = config
  if (net !== undefined && net !== false && typeof net?.adminUrl !== 'string') {
    throw invalid('net is { adminUrl, session? } or false')
  }
  if (net) checkNetDevices(net.devices)
  if (net) checkNetRedact(net.redact)
  checkAffected(config.affected)
  // Playwright's retries: 2 would be every case's, which turtle has not: say so, not ignore it
  fieldsOf(
    'retries',
    config.retries,
    ['flaky'],
    'retries: { flaky: 1 } runs a case tagged flaky again',
  )
  fieldsOf('stats', config.stats, ['window', 'staleDays'], 'stats: { window: 20, staleDays: 14 }')
  const flaky = config.retries?.flaky
  if (flaky !== undefined && !(Number.isInteger(flaky) && flaky >= 0)) {
    throw invalid(
      `retries.flaky is a whole number, 0 or more, not ${JSON.stringify(flaky)}`,
      'retries: { flaky: 1 } runs a case tagged flaky once more after it fails',
    )
  }
  for (const field of ['window', 'staleDays'] as const) {
    const value = config.stats?.[field]
    if (value !== undefined && !(Number.isInteger(value) && value > 0)) {
      throw invalid(
        `stats.${field} is a whole number above 0, not ${JSON.stringify(value)}`,
        'stats: { window: 20, staleDays: 14 }: the runs a case keeps, and the days to stale',
      )
    }
  }
}

/** net.redact, where there is one: a list of names */
function checkNetRedact(redact: unknown): void {
  if (redact === undefined) return
  if (!Array.isArray(redact) || !redact.every((name) => typeof name === 'string' && name !== '')) {
    throw invalid(
      `net.redact is a list of names, not ${JSON.stringify(redact)}`,
      "net.redact: ['code']: the JSON keys, headers and query parameters whose values turtle takes out",
    )
  }
}

/** net.devices, where there is one: an object of device ids, each to an admin port's URL */
function checkNetDevices(devices: unknown): void {
  if (devices === undefined) return
  const hint =
    "net.devices: { 'Pixel_8_API_35_2': 'http://127.0.0.1:8002' }: mobilecli's id of a device, " +
    'as turtle doctor prints it, to the admin port of its own tunnel'
  if (typeof devices !== 'object' || devices === null || Array.isArray(devices)) {
    throw invalid(`net.devices is an object of devices, not ${JSON.stringify(devices)}`, hint)
  }
  for (const [id, url] of Object.entries(devices)) {
    if (id === '' || typeof url !== 'string' || url === '') {
      throw invalid(`net.devices: '${id}' maps to ${JSON.stringify(url)}, not to a tunnel`, hint)
    }
  }
}

/** A field that is an object of these fields alone, where there is one */
function fieldsOf(name: string, value: unknown, fields: string[], hint: string): void {
  if (value === undefined) return
  const object = typeof value === 'object' && value !== null && !Array.isArray(value)
  const others = object ? Object.keys(value).filter((key) => !fields.includes(key)) : []
  if (!object || others.length > 0) {
    throw invalid(
      `${name} is an object of ${fields.join(' and ')}, not ${JSON.stringify(value)}`,
      hint,
    )
  }
}

/** The affected map, where there is one: an object of globs, each to a tag at least */
function checkAffected(affected: unknown): void {
  if (affected === undefined) return
  const hint =
    "affected: { 'feature/cart/**': ['cart'] }: a glob of the App's paths, to the tags of the " +
    'cases a change there touches'
  if (typeof affected !== 'object' || affected === null || Array.isArray(affected)) {
    throw invalid(`affected is an object of globs, not ${JSON.stringify(affected)}`, hint)
  }
  for (const [glob, tags] of Object.entries(affected)) {
    const valid =
      glob !== '' &&
      Array.isArray(tags) &&
      tags.length > 0 &&
      tags.every((tag) => typeof tag === 'string' && tag !== '')
    if (!valid) {
      throw invalid(`affected: '${glob}' maps to ${JSON.stringify(tags)}, not to tags`, hint)
    }
  }
}

/** A command is argv: the program, then its arguments, all of them strings */
function checkCommand(field: string, command: unknown): void {
  if (
    !Array.isArray(command) ||
    command.length === 0 ||
    !command.every((arg) => typeof arg === 'string')
  ) {
    throw invalid(
      `${field}: command is the argv, an array of strings: ${JSON.stringify(command)}`,
      `${field}: { command: ['claude', '-p', '--tools', 'Read,Write'] }, run without a shell`,
    )
  }
}

/** A count or a time, where one is given: more than nothing */
function positive(field: string, name: string, value: unknown): void {
  if (value !== undefined && !(typeof value === 'number' && value > 0)) {
    throw invalid(`${field}: ${name} is a number above 0, not ${JSON.stringify(value)}`)
  }
}

/** The admin port's URL as turtle adds each path to it: tunnel's README writes it with /__admin__,
 *  which turtle adds itself, and a / at its end would make each path start with two. A device's
 *  own tunnel's as well */
function adminPort(net: NetConfig): NetConfig {
  const port = (url: string) => url.replace(/(?:\/__admin__)?\/*$/, '')
  return (
    net && {
      ...net,
      adminUrl: port(net.adminUrl),
      ...(net.devices !== undefined && {
        devices: Object.fromEntries(
          Object.entries(net.devices).map(([id, url]) => [id, port(url)]),
        ),
      }),
    }
  )
}

/** The cases each project leaves out: those whose md's devices names other projects. A case whose
 *  md names none runs on every project; one that does not parse is lint's to say, and runs */
function casesOff(cases: string, projects: string[]): Map<string, string[]> {
  const off = new Map<string, string[]>()
  if (!existsSync(cases)) return off
  for (const file of readdirSync(cases)) {
    if (!file.endsWith('.md')) continue
    let devices: string[] | null
    try {
      devices = parseCase(readFileSync(join(cases, file), 'utf8')).devices
    } catch {
      continue
    }
    if (devices === null) continue
    for (const project of projects) {
      if (!devices.includes(project))
        off.set(project, [...(off.get(project) ?? []), file.slice(0, -3)])
    }
  }
  return off
}

/** Playwright's grep for these case ids, each a word of its own as turtle run's --case greps one */
const caseGrep = (ids: string[]) =>
  new RegExp(
    `(?<!\\S)(?:${ids.map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?!\\S)`,
  )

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
      config.projects.map(({ name, launchActivity, appPath, locale }) => [
        name,
        {
          ...(launchActivity !== undefined && { launchActivity }),
          ...(appPath !== undefined && { appPath: resolve(appPath) }),
          ...(locale !== undefined && { locale }),
        },
      ]),
    ),
    ...(config.judge !== undefined && {
      judge: {
        mode: 'command' as const,
        command: config.judge.command,
        timeoutMs: config.judge.timeoutMs ?? JUDGE_TIMEOUT,
        env: config.judge.env ?? {},
      },
    }),
    ...(typeof config.executor === 'object' && {
      executor: {
        name: 'command' as const,
        command: config.executor.command,
        budget: { ...ACT_BUDGET, ...config.executor.budget },
        env: config.executor.env ?? {},
      },
    }),
    ...(config.affected !== undefined && { affected: config.affected }),
    ...(config.stats !== undefined && { stats: config.stats }),
  }
  // test.case reads the md while Playwright collects the tests, before any fixture runs, and gives
  // a flaky one its retries then
  process.env.TURTLE_CASES_DIR = cases
  process.env[FLAKY_RETRIES] = String(config.retries?.flaky ?? 1)

  const { timeouts = {} } = config
  // turtle run's mobilecli server, on its own port: Mobilewright's device pool starts it through
  // this driver as the run starts and stops it as the run ends, and each worker, which reads this
  // config again, connects to it. Without turtle run, Mobilewright's own on 12000 (concurrent-turtles)
  const port = process.env.TURTLE_MOBILECLI_PORT
  // A case runs on the projects its md's devices names: the others never collect it, so that no
  // run takes their devices for it
  const off = casesOff(
    cases,
    config.projects.map(({ name }) => name),
  )
  const testDir = resolve(config.tests ?? 'tests')
  // A project's own ts of a case stands for the shared one beside it, and no other project loads it
  const ignored = ignoredByProject(
    testDir,
    config.projects.map(({ name }) => name),
  )
  const playwright = {
    testDir,
    // Playwright empties its outputDir at the start of every run: a directory of its own
    outputDir: resolve(runs, 'test-results'),
    workers: 1,
    reporter: [REPORTER],
    expect: { timeout: timeouts.expect },
    use: { actionTimeout: timeouts.action },
    // Mobilewright's defineConfig runs it after its device pool's (A§6.10)
    ...(turtle.net !== false && { globalSetup: NET_SETUP, globalTeardown: NET_TEARDOWN }),
    ...(port !== undefined && { driver: mobilecliDriver(Number(port)) }),
    metadata: { turtle },
    projects: config.projects.map(({ name, platform, device, bundleId }) => ({
      name,
      ...(off.has(name) && { grepInvert: caseGrep(off.get(name)!) }),
      ...(ignored.has(name) && { testIgnore: ignored.get(name)! }),
      // Each project's, not the config's: Mobilewright's fixture makes the config's timeout that of
      // every call to the device, where a dump that hangs should fail in the driver's 30 s
      timeout: timeouts.case ?? CASE_TIMEOUT,
      use: {
        platform,
        deviceType: device.type,
        deviceName: device.name,
        // turtle run --device's, which the run checked is one of the project's, an Android
        // device or an iOS simulator (device-selection, ios-doctor-run-checks): under turtle run
        // alone, which hands the port as well, so that one left in a person's shell picks no
        // device for doctor or a session
        deviceId: (port !== undefined ? process.env.TURTLE_DEVICE : undefined) ?? device.id,
        bundleId,
        // turtle launches the App itself, with launchActivity
        autoAppLaunch: false,
      },
    })),
  }
  return mobilewrightConfig(playwright)
}
