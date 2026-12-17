#!/usr/bin/env node
// The turtle command line. main() takes its streams and what it starts, and returns the exit code
// rather than exiting, so the tests run it in process. A command is a row of COMMANDS, with the
// options it takes.
import { readFileSync, realpathSync } from 'node:fs'
import type { Writable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { type ParseArgsOptionsConfig, parseArgs } from 'node:util'
import type { SyncOptions } from './case/sync.ts'
import { type Adb, adb } from './engine/android.ts'
import { EXIT_CODES, TurtleError } from './errors.ts'
import { type InitOptions, init } from './init.ts'
import { userModules } from './load-config.ts'
import { type Launch, launchPlaywright, type RunOptions, run } from './run.ts'
import type { ActParams, Deps as SessionDeps } from './session/ops.ts'
import { type SnapshotOptions, snapshot } from './snapshot.ts'
import { LAYOUT } from './tools.ts'
import { version } from './version.ts'

export interface CliIo {
  stdout: Writable
  stderr: Writable
}

/** What a command starts or reads, which a test swaps for a fake */
export interface CliDeps {
  launch: Launch
  adb: Adb
  /** Where turtle.config.ts is: the directory turtle runs in */
  cwd: string
  /** How the session commands reach the device, and the mobilecli server they keep up: the real
   *  ones unless a test fakes them */
  driver?: SessionDeps['driver']
  server?: SessionDeps['server']
  /** What runs simctl, which tells an iOS simulator shut down: the real one unless a test fakes it */
  run?: SessionDeps['run']
  /** What runs simctl and the commands on an iOS simulator's files, for its App: the real one
   *  unless a test fakes it (ios-app-snapshot) */
  exec?: SessionDeps['exec']
  /** The user's home, where init --user and doctor find the user's skills: the real one unless a
   *  test gives another (iter-1) */
  home?: string
  /** The address of the directory's monitor, started where there is none, for turtle run: the
   *  command line's alone, so that nothing else, a test say, leaves a server behind (run-monitor) */
  monitor?: (cwd: string) => Promise<string>
}

/** What a command ends with, the same content twice: data for --json, and text for a person,
 *  written as it is, so it ends in its own newline */
interface Output {
  data: unknown
  text: string
}

/** The parsed options: a string for one that takes a value, true for a flag */
type Values = Record<string, string | boolean | undefined>

interface Command {
  name: string
  summary: string
  options?: ParseArgsOptionsConfig
  /** Whether it takes the words after its name, which run() gets as args */
  takesArgs?: boolean
  run: (
    values: Values,
    context: { json: boolean; deps: CliDeps; args: string[]; io: CliIo },
  ) => Output | Promise<Output>
}

/** The session commands' own module: it loads Mobilewright, which the commands without a device
 *  do not wait for */
const sessionOps = () => import('./session/ops.ts')

/** lint and sync, each loaded by its command alone: they read md with yaml, and sync reads ts with
 *  Babel, which no other command waits for */
const lintModule = () => import('./case/lint.ts')
const syncModule = () => import('./case/sync.ts')
/** triage, by its command alone: it reads trees back with Mobilewright's matching */
const triageModule = () => import('./report/triage.ts')
/** explain, by its command alone */
const explainModule = () => import('./ai/explain.ts')
/** doctor, by its command alone: it lists the devices through Mobilewright's driver */
const doctorModule = () => import('./doctor.ts')
/** device, by its command alone: it finds the device through Mobilewright's driver as well */
const deviceModule = () => import('./device.ts')
/** quarantine, by its command alone: it reads the md of a case it adds */
const quarantineModule = () => import('./quarantine.ts')
/** stats, by its command alone */
const statsModule = () => import('./stats.ts')
/** monitor, by its command, and by run, which starts one: it serves over node:http */
const monitorModule = () => import('./monitor/server.ts')

/** -s, which names the session of a call */
const SESSION = { session: { type: 'string', short: 's' } } as const

/** The options of the session commands, as parsed */
interface SessionOptions {
  session?: string
  project?: string
  device?: string
  case?: string
  scenario?: string
  intent?: string
  snapshot?: string
  attach?: boolean
  scope?: string
  screenshot?: string
  full?: boolean
  attribute?: string
  header?: string
  ai?: string
  output?: string
  id?: string
  text?: string
  timeout?: string
  key?: string
  all?: boolean
  ms?: string
  status?: string
  body?: string
  cite?: string
  again?: boolean
  amend?: boolean
  'unchecked-part'?: string
  at?: string
  distance?: string
  duration?: string
  times?: string
  interval?: string
  resume?: boolean
  'min-width'?: string
  'min-height'?: string
  /** expect texts: a list's item (stage 2) */
  item?: string
  file?: string
  behavior?: string
  finding?: string
  grep?: string
  wait?: string
  reason?: string
  path?: string
}

export const COMMANDS: readonly Command[] = [
  {
    name: 'init',
    summary:
      '[--claude] [--codex] [--local] [--bundle-id id] [--device-name name | --device-id id] ' +
      '[--locale tag]: start a project here: the config to fill in, the values given written in it, ' +
      'an example case, and a Skill for the agent named, an older one upgraded; --local keeps the ' +
      "whole project out of git; or --user --claude|--codex: the guide in the user's skills, for " +
      'every repository',
    options: {
      claude: { type: 'boolean' },
      codex: { type: 'boolean' },
      user: { type: 'boolean' },
      local: { type: 'boolean' },
      'bundle-id': { type: 'string' },
      'device-name': { type: 'string' },
      'device-id': { type: 'string' },
      locale: { type: 'string' },
    },
    run: (values, { deps }) => init(values as InitOptions, deps),
  },
  {
    name: 'doctor',
    summary: 'whether turtle can work here, check by check: ready, degraded or blocked',
    run: async (_values, { deps }) => (await doctorModule()).doctor(deps),
  },
  { name: 'agents', summary: 'print the guide for coding agents', run: agents },
  {
    name: 'lint',
    summary:
      '[paths]: check the case md files and the intents, all of the cases and the intents ' +
      'directories without paths',
    takesArgs: true,
    run: async (_values, { deps, args }) => (await lintModule()).lint(args, deps),
  },
  {
    name: 'sync',
    summary:
      '--check | --accept [id]: whether each ts follows its md, or write the lock of that case, or of ' +
      'every case without an id',
    options: { check: { type: 'boolean' }, accept: { type: 'boolean' } },
    takesArgs: true,
    run: async (values, { deps, args }) =>
      (await syncModule()).sync(args, values as SyncOptions, deps),
  },
  {
    name: 'run',
    summary:
      'run cases: --case <id> | --tags a,b | --affected <file|-> | --all ' +
      '[--project p] [--device id | --workers n] [--to-step n] [--stop-at-failure] ' +
      '[--evidence all|failures] [-s S]',
    options: {
      case: { type: 'string' },
      tags: { type: 'string' },
      affected: { type: 'string' },
      all: { type: 'boolean' },
      project: { type: 'string' },
      device: { type: 'string' },
      workers: { type: 'string' },
      'to-step': { type: 'string' },
      'stop-at-failure': { type: 'boolean' },
      evidence: { type: 'string' },
      ...SESSION,
    },
    run: async (values, { json, deps }) => {
      const options = values as RunOptions
      // turtle's reporter reports the run itself, on the terminal
      const runs = async (launch: Launch, given: RunOptions = options) => ({
        data: await run(given, {
          launch,
          json,
          cwd: deps.cwd,
          adb: deps.adb,
          driver: deps.driver,
          monitor: deps.monitor,
          exec: deps.exec,
        }),
        text: '',
      })
      if (options.session === undefined) return runs(deps.launch)
      return (await sessionOps()).recordRun(options, runs, deps)
    },
  },
  {
    name: 'triage',
    summary: '<run> | --last: classify each failure of a run again, from its evidence alone',
    options: { last: { type: 'boolean' } },
    takesArgs: true,
    run: async (values, { deps, args }) =>
      (await triageModule()).triageRun(args, values as { last?: boolean }, deps),
  },
  {
    name: 'explain',
    summary:
      "<run> | --last --case <dir>: why a case of a run failed, as the judge's command reads the " +
      "evidence of the step it failed in: explain.json in the case's directory, an inference whose " +
      'every citation turtle checks against that evidence; run.json and the exit code stay as they ' +
      'are',
    options: { last: { type: 'boolean' }, case: { type: 'string' } },
    takesArgs: true,
    run: async (values, { deps, args }) =>
      (await explainModule()).explainRun(args, values as { last?: boolean; case?: string }, deps),
  },
  {
    name: 'quarantine',
    summary:
      'add <id> --reason "…" | rm <id> | list: the cases whose failures count in no exit code, ' +
      'in quarantine.json',
    options: { reason: { type: 'string' } },
    takesArgs: true,
    run: async (values, { deps, args }) =>
      (await quarantineModule()).quarantine(args, values as { reason?: string }, deps),
  },
  {
    name: 'stats',
    summary:
      "each case's history on this machine, from runs/stats.json: when it passed last, how many " +
      'times in a row it failed since, how often it passed of its last runs, how long it has been ' +
      'in quarantine; and the stale ones',
    run: async (_values, { deps }) => (await statsModule()).stats(deps),
  },
  {
    name: 'monitor',
    summary:
      '[--idle min]: a page of the runs here as they go, in a browser on this machine: how many ' +
      'cases have run and passed, and the step each one is at; it prints its address and stays ' +
      'up till it is interrupted, or with --idle till no run has been under way and no page ' +
      'open for as long. turtle run starts one where there is none; a second one is refused',
    options: { idle: { type: 'string' } },
    run: async (values, { deps, io }) =>
      (await monitorModule()).monitor(values as { idle?: string }, {
        cwd: deps.cwd,
        err: io.stderr,
      }),
  },
  {
    name: 'snapshot',
    summary:
      "the App's data: save <name> [--project p] [--device id] [--force] | list | " +
      'rm <name>; --project the App, and its platform, where the config tests one on Android and ' +
      'iOS; --device the device, where several are online: an emulator by its AVD name, a phone or ' +
      'an emulator by its adb serial, an iOS simulator or an iPhone by its udid; --serial, the ' +
      'older way, an Android device by its adb serial; --force over one of that name',
    options: {
      serial: { type: 'string' },
      force: { type: 'boolean' },
      project: { type: 'string' },
      device: { type: 'string' },
    },
    takesArgs: true,
    run: (values, { deps, args }) => snapshot(args, values as SnapshotOptions, deps),
  },
  {
    name: 'device',
    summary:
      "prepare [--project p] [--device id]: put tunnel's CA in the device's Downloads, to install " +
      'from Settings, unless turtle knows the device to trust it; on an iOS simulator, install it ' +
      'as a trusted root. It sets no proxy: a run and a session do, while they last. On a real ' +
      "iPhone, [--team t --prefix p]: build mobilecli's agent, sign it with the Apple account in " +
      'Xcode and install it; the team and the prefix the first time alone | ' +
      'restore [--project p] [--device id]: put back the proxy and the settings a run or a ' +
      'session stopped before it put them back left; on an iOS simulator, take out the CA ' +
      'prepare installed and the proxy the App kept',
    options: {
      project: { type: 'string' },
      device: { type: 'string' },
      team: { type: 'string' },
      prefix: { type: 'string' },
    },
    takesArgs: true,
    run: async (values, { deps, args }) => (await deviceModule()).device(args, values, deps),
  },
  {
    name: 'session',
    summary:
      'open [--project p] [--device id] [--case id | --scenario file] [--intent file] ' +
      '[--snapshot name | --attach] | list | close [-s S] | report [-s S]',
    options: {
      project: { type: 'string' },
      device: { type: 'string' },
      case: { type: 'string' },
      scenario: { type: 'string' },
      intent: { type: 'string' },
      snapshot: { type: 'string' },
      attach: { type: 'boolean' },
      ...SESSION,
    },
    takesArgs: true,
    run: async (values, { deps, args: [action, ...rest] }) => {
      const ops = await sessionOps()
      const {
        session: sessionId,
        project,
        case: id,
        scenario,
        intent,
        snapshot,
        attach,
        device,
      } = values as SessionOptions
      if (rest.length === 0) {
        if (action === 'open') {
          return ops.open({ project, device, case: id, scenario, intent, snapshot, attach }, deps)
        }
        if (action === 'list') return ops.list(deps)
        if (action === 'close') return ops.close({ sessionId }, deps)
        if (action === 'report') return ops.report({ sessionId }, deps)
      }
      throw new TurtleError('USAGE', 'turtle session takes open, list, close or report', {
        hint: USAGE_HINT,
      })
    },
  },
  {
    name: 'observe',
    summary:
      '[-s S] [--scope eN] [--screenshot [path]] [--full]: the screen, as an outline with refs; ' +
      'a screenshot with no path goes in the session',
    options: {
      ...SESSION,
      scope: { type: 'string' },
      screenshot: { type: 'string' },
      full: { type: 'boolean' },
    },
    run: async (values, { deps }) => {
      const { session: sessionId, scope, screenshot, full } = values as SessionOptions
      return (await sessionOps()).observe({ sessionId, scope, screenshot, full }, deps)
    },
  },
  {
    name: 'act',
    summary:
      '[-s S] tap <ref | --id testID | --text text> [--at x,y] [--times n [--interval ms]] | ' +
      'fill <ref | --id testID | --text text> ' +
      '<text> | swipe [ref | --id testID | --text text] <direction> [--distance share] ' +
      '[--duration ms] | press <button> | back ' +
      '| launch [--snapshot name | --resume] | deeplink <url>',
    options: {
      ...SESSION,
      snapshot: { type: 'string' },
      id: { type: 'string' },
      text: { type: 'string' },
      at: { type: 'string' },
      distance: { type: 'string' },
      duration: { type: 'string' },
      times: { type: 'string' },
      interval: { type: 'string' },
      resume: { type: 'boolean' },
    },
    takesArgs: true,
    run: async (values, { deps, args }) => {
      const {
        session: sessionId,
        snapshot,
        id,
        text,
        at,
        distance,
        duration,
        times,
        interval,
        resume,
      } = values as SessionOptions
      // With --id or --text, the words after the action are its own: there is no ref (iter-2)
      const located = id !== undefined || text !== undefined
      return (await sessionOps()).act(
        {
          sessionId,
          snapshot,
          id,
          byText: text,
          at,
          distance,
          duration,
          times,
          interval,
          resume,
          ...actWords(args, located),
        },
        deps,
      )
    },
  },
  {
    name: 'expect',
    summary:
      '[-s S] <matcher> <ref | --id testID | --text text> [expected] [--attribute name] ' +
      '[--timeout ms]: visible, hidden, text, containText, value, count, enabled, disabled, ' +
      'checked, selected, focused, attribute; above, below, leftOf, rightOf, inside, the ' +
      'expected the other element: a ref, id=testID or text=text; size --min-width dp ' +
      '--min-height dp, pt on iOS; texts \'["a","b"]\' --item id=testID: a list read to its end; or [-s S] ' +
      '<status|json|header|query|requests|item> ' +
      '<METHOD:host/path> <expected> [--header name] [--timeout ms]: the requests sent since the ' +
      'session opened, or since its last verdict or finding, item the JSON of one item of an ' +
      'array in their JSON bodies, as an analytics SDK uploads its events; or [-s S] --ai "question" [--scope eN]: the ' +
      "judge's verdict on the screen now, or with --scope eN on that part of it",
    options: {
      ...SESSION,
      attribute: { type: 'string' },
      header: { type: 'string' },
      ai: { type: 'string' },
      id: { type: 'string' },
      text: { type: 'string' },
      timeout: { type: 'string' },
      scope: { type: 'string' },
      'min-width': { type: 'string' },
      'min-height': { type: 'string' },
      item: { type: 'string' },
    },
    takesArgs: true,
    run: async (values, { deps, args }) => {
      const {
        session: sessionId,
        item,
        attribute,
        header,
        ai,
        id,
        text,
        timeout,
        scope,
        'min-width': minWidth,
        'min-height': minHeight,
      } = values as SessionOptions
      // With --id or --text, what follows the matcher is what it expects: there is no ref
      const located = id !== undefined || text !== undefined
      // A ref with --id or --text would read as the value expected (review 7); a layout matcher's
      // value is the other element, which may be a ref (iter-3)
      const layout = (LAYOUT as readonly string[]).includes(args[0] ?? '')
      if (located && !layout && /^e\d+$/.test(args[1] ?? '')) {
        throw new TurtleError(
          'USAGE',
          `expect takes a ref, --id or --text, not ${args[1]} and one of them`,
          {
            hint: USAGE_HINT,
          },
        )
      }
      const [matcher, ref, expected, ...rest] = located
        ? [args[0], undefined, ...args.slice(1)]
        : args
      if (rest.length > 0) {
        throw new TurtleError('USAGE', 'expect takes a matcher, a ref and the value it expects', {
          hint: USAGE_HINT,
        })
      }
      return (await sessionOps()).expect(
        {
          sessionId,
          matcher,
          ref,
          expected,
          attribute,
          header,
          ai,
          id,
          text,
          timeout,
          scope,
          minWidth,
          minHeight,
          item,
        },
        deps,
      )
    },
  },
  {
    name: 'requests',
    summary:
      '[-s S] [--key METHOD:host/path] [--all] | <seq> [--path a.b[0].c]: the requests the App sent ' +
      'since the last verdict or finding, or since the session opened with --all; a seq shows ' +
      "that one, its request and its response, and saves it in the session's requests/; --path " +
      'prints that field of its response whole',
    options: {
      ...SESSION,
      key: { type: 'string' },
      all: { type: 'boolean' },
      path: { type: 'string' },
    },
    takesArgs: true,
    run: async (values, { deps, args: [seq, ...rest] }) => {
      if (rest.length > 0) {
        throw new TurtleError('USAGE', 'requests takes one seq at most', { hint: USAGE_HINT })
      }
      const { session: sessionId, key, all, path } = values as SessionOptions
      return (await sessionOps()).requests({ sessionId, seq, key, all, path }, deps)
    },
  },
  {
    name: 'fault',
    summary:
      '[-s S] <METHOD:host/path> <hang|garbage|close|delay|status> [--ms n] [--status n] ' +
      '[--body JSON]: make an endpoint go wrong, as net.fault() does in a case; or <key> clear: ' +
      'its rule back as it was, as net.unfault() does. session close puts back every rule the ' +
      'session changed',
    options: {
      ...SESSION,
      ms: { type: 'string' },
      status: { type: 'string' },
      body: { type: 'string' },
    },
    takesArgs: true,
    run: async (values, { deps, args: [key, kind, ...rest] }) => {
      if (rest.length > 0) {
        throw new TurtleError('USAGE', 'fault takes a key and a kind', { hint: USAGE_HINT })
      }
      const { session: sessionId, ms, status, body } = values as SessionOptions
      return (await sessionOps()).fault({ sessionId, key, kind, ms, status, body }, deps)
    },
  },
  {
    name: 'settings',
    summary:
      '[-s S] <name>=<value> …: change device settings, as device.settings() does in a case: ' +
      'animations=off|on, timeFormat=12h|24h, timeZone=Area/City. session close puts them back',
    options: { ...SESSION },
    takesArgs: true,
    run: async (values, { deps, args }) => {
      const { session: sessionId } = values as SessionOptions
      return (await sessionOps()).settings({ sessionId, settings: settingsWords(args) }, deps)
    },
  },
  {
    name: 'screenshot',
    summary: '[-s S] [--scope eN] [-o path]: the screen, or what the ref holds, as a PNG',
    options: { ...SESSION, scope: { type: 'string' }, output: { type: 'string', short: 'o' } },
    run: async (values, { deps }) => {
      const { session: sessionId, scope, output } = values as SessionOptions
      return (await sessionOps()).screenshot({ sessionId, scope, output }, deps)
    },
  },
  {
    name: 'scenario',
    summary:
      "[-s S] <file>: the session's network on another scenario: the rules the session changed go " +
      "back, the file's are applied and tunnel's state starts over; the App is left be",
    options: { ...SESSION },
    takesArgs: true,
    run: async (values, { deps, args: [file, ...rest] }) => {
      if (rest.length > 0) {
        throw new TurtleError('USAGE', 'scenario takes one scenario file', { hint: USAGE_HINT })
      }
      const { session: sessionId } = values as SessionOptions
      return (await sessionOps()).scenario({ sessionId, file }, deps)
    },
  },
  {
    name: 'logs',
    summary:
      "[-s S] [--grep re [--wait ms]] [--all]: the App's log since the last verdict or finding, or " +
      'since the session opened with --all, redacted, and saved in the session; --grep the lines ' +
      'that match, --wait for one of them logged since the call before it ended',
    options: {
      ...SESSION,
      grep: { type: 'string' },
      all: { type: 'boolean' },
      wait: { type: 'string' },
    },
    run: async (values, { deps }) => {
      const { session: sessionId, grep, all, wait } = values as SessionOptions
      return (await sessionOps()).logs({ sessionId, grep, all, wait }, deps)
    },
  },
  {
    name: 'note',
    summary:
      '[-s S] <text> [--file path] [--behavior n | --finding k]: what came from outside the ' +
      'session, as evidence of the behavior under way, a file of it copied into the session; ' +
      "with --behavior or --finding, a remark on that behavior's last verdict or that finding, " +
      'a closed session too',
    options: {
      ...SESSION,
      file: { type: 'string' },
      behavior: { type: 'string' },
      finding: { type: 'string' },
    },
    takesArgs: true,
    run: async (values, { deps, args }) => {
      const { session: sessionId, file, behavior, finding } = values as SessionOptions
      const text = args.length === 0 ? undefined : args.join(' ')
      return (await sessionOps()).note({ sessionId, text, file, behavior, finding }, deps)
    },
  },
  {
    name: 'interrupts',
    summary:
      "[-s S] [off <name> | on <name>]: the interrupt registry's entries, and which are off in the " +
      'session; off turns one off for the calls after it, as interrupts.except() in a case',
    options: { ...SESSION },
    takesArgs: true,
    run: async (values, { deps, args: [action, name, ...rest] }) => {
      if (rest.length > 0) {
        throw new TurtleError('USAGE', 'interrupts takes off <name>, on <name>, or nothing', {
          hint: USAGE_HINT,
        })
      }
      const { session: sessionId } = values as SessionOptions
      return (await sessionOps()).interrupts({ sessionId, action, name }, deps)
    },
  },
  {
    name: 'verdict',
    summary:
      '[-s S] <n> <holds|fails|unchecked> <reason> [--cite 12,14] [--again | --amend] ' +
      "[--unchecked-part text]: behavior n of the session's intent, and why; the calls since the " +
      'last verdict or finding are its evidence, and the earlier ones --cite names by the numbers ' +
      'they printed, #n. A behavior with a verdict takes another with --again, another try of ' +
      'it, or --amend, a correction of the last',
    options: {
      ...SESSION,
      cite: { type: 'string' },
      again: { type: 'boolean' },
      amend: { type: 'boolean' },
      'unchecked-part': { type: 'string' },
    },
    takesArgs: true,
    run: async (values, { deps, args: [behavior, result, ...reason] }) => {
      const options = values as SessionOptions
      const { session: sessionId, cite, again, amend } = options
      const why = reason.length === 0 ? undefined : reason.join(' ')
      return (await sessionOps()).verdict(
        {
          sessionId,
          behavior,
          result,
          reason: why,
          cite,
          again,
          amend,
          uncheckedPart: options['unchecked-part'],
        },
        deps,
      )
    },
  },
  {
    name: 'finding',
    summary:
      '[-s S] <title> [--reason text] [--cite 12,14]: what an exploration found; the calls since ' +
      'the last verdict or finding are its evidence, and the earlier ones --cite names, by the ' +
      'numbers they printed',
    options: { ...SESSION, reason: { type: 'string' }, cite: { type: 'string' } },
    takesArgs: true,
    run: async (values, { deps, args }) => {
      const { session: sessionId, reason, cite } = values as SessionOptions
      const title = args.length === 0 ? undefined : args.join(' ')
      return (await sessionOps()).finding({ sessionId, title, reason, cite }, deps)
    },
  },
]

/** The words after act's action, by the names act takes them as. A swipe without a ref is the
 *  screen's, and one with --id or --text, `located`, takes no ref either */
function actWords(
  [action, ...words]: string[],
  located = false,
): Omit<ActParams, 'sessionId' | 'snapshot'> {
  const names: Record<string, (keyof ActParams)[]> = {
    tap: located ? [] : ['ref'],
    fill: located ? ['text'] : ['ref', 'text'],
    swipe: words.length > 1 && !located ? ['ref', 'direction'] : ['direction'],
    press: ['button'],
    deeplink: ['url'],
  }
  const takes = (action !== undefined && names[action]) || []
  if (words.length > takes.length) {
    throw new TurtleError('USAGE', `act ${action} takes ${takes.join(' and ') || 'nothing more'}`, {
      hint: USAGE_HINT,
    })
  }
  return {
    action,
    ...Object.fromEntries(takes.map((name, i) => [name, words[i]])),
  } as Omit<ActParams, 'sessionId' | 'snapshot'>
}

/** settings' words, each <name>=<value>, as the map settings: is in a md */
function settingsWords(words: string[]): Record<string, string> {
  const settings: Record<string, string> = {}
  for (const word of words) {
    const [, name, value] = /^([^=]+)=(.*)$/.exec(word) ?? []
    if (name !== undefined) settings[name] = value!
  }
  // A word with no =, or a name a second time, is a name fewer than there are words
  if (words.length === 0 || Object.keys(settings).length < words.length) {
    throw new TurtleError(
      'USAGE',
      `settings takes <name>=<value>, each name once, not ${words.join(' ') || 'nothing'}`,
      { hint: USAGE_HINT },
    )
  }
  return settings
}

/** The options every command takes. None takes a value */
const GLOBAL_OPTIONS = {
  json: { type: 'boolean' },
  quiet: { type: 'boolean', short: 'q' },
  help: { type: 'boolean' },
  version: { type: 'boolean' },
} as const satisfies ParseArgsOptionsConfig

const USAGE_HINT = 'turtle --help lists the commands and options'

/** The guide this version ships. As it is, since it gets redirected into files other tools read */
function agents(): Output {
  // Relative to this module, which sits one level down as src/cli.ts and as dist/cli.js alike
  const guide = readFileSync(new URL('../assets/SKILL.md', import.meta.url), 'utf8')
  return { data: { guide }, text: guide }
}

function help(): Output {
  const text = [
    'Usage: turtle <command> [--json] [-q]',
    '',
    'Commands:',
    ...COMMANDS.map(({ name, summary }) => `  ${name.padEnd(12)}${summary}`),
    '',
    'Options:',
    '  --json      print one JSON envelope on stdout, failures included',
    '  -q          print no text on success',
    '  --help      print this help',
    '  --version   print the version',
    '',
  ].join('\n')
  return { data: { help: text }, text }
}

/** observe's --screenshot with no path after it, last or before another option, which parseArgs
 *  cannot take: as an empty one, which observe saves in the session (iter-1) */
function bareScreenshot(argv: readonly string[]): string[] {
  return argv.flatMap((arg, i) => {
    const next = argv[i + 1]
    return arg === '--screenshot' && (next === undefined || next.startsWith('-'))
      ? [arg, '']
      : [arg]
  })
}

function parse(argv: readonly string[]): { values: Values; positionals: string[] } {
  // Only the global flags can come before the command, so its name is the first word that is not a
  // flag: the options it takes are known before the parse
  const name = argv.find((arg) => !arg.startsWith('-'))
  const command = COMMANDS.find((row) => row.name === name)
  try {
    return parseArgs({
      args: name === 'observe' ? bareScreenshot(argv) : [...argv],
      options: { ...GLOBAL_OPTIONS, ...command?.options },
      allowPositionals: true,
    }) as { values: Values; positionals: string[] }
  } catch (error) {
    throw new TurtleError('USAGE', (error as Error).message, { hint: USAGE_HINT })
  }
}

function execute(
  values: Values,
  [name, ...rest]: string[],
  context: { json: boolean; deps: CliDeps; io: CliIo },
): Output | Promise<Output> {
  if (values.version) return { data: { version }, text: `${version}\n` }
  if (values.help) return help()
  const command = COMMANDS.find((row) => row.name === name)
  if (command === undefined) {
    const message = name === undefined ? 'no command given' : `unknown command: ${name}`
    throw new TurtleError('USAGE', message, {
      hint: USAGE_HINT,
      data: { commands: COMMANDS.map((row) => row.name) },
    })
  }
  if (rest.length > 0 && !command.takesArgs) {
    throw new TurtleError('USAGE', `${name} takes no argument: ${rest.join(' ')}`, {
      hint: USAGE_HINT,
    })
  }
  // Its own options alone: the global ones are main()'s, and a session records what a call took
  const own = Object.entries(values).filter(([option]) => !Object.hasOwn(GLOBAL_OPTIONS, option))
  return command.run(Object.fromEntries(own), { ...context, args: rest })
}

/** Runs one turtle command and resolves with its exit code. It never calls process.exit(). What
 *  `given` leaves out is the real thing */
export async function main(
  argv: readonly string[],
  io: CliIo,
  given: Partial<CliDeps> = {},
): Promise<number> {
  const deps: CliDeps = { launch: launchPlaywright, adb, cwd: process.cwd(), ...given }
  // Off argv rather than the parse: a command line that does not parse gets its error as JSON too
  const json = argv.includes('--json')
  try {
    const { values, positionals } = parse(argv)
    const { data, text } = await execute(values, positionals, { json, deps, io })
    if (json) io.stdout.write(`${JSON.stringify({ ok: true, data, warnings: [] })}\n`)
    else if (!values.quiet) io.stdout.write(text)
    return 0
  } catch (error) {
    if (!(error instanceof TurtleError)) throw error
    const { code, message, hint, data, text } = error
    if (json) {
      io.stdout.write(`${JSON.stringify({ ok: false, error: { code, message, hint, data } })}\n`)
    } else {
      // Data written out as text comes first, as a compiler's problems come before its summary
      const lines = text === undefined ? [] : [text]
      lines.push(`${code}: ${message}`)
      if (hint !== undefined) lines.push(`hint: ${hint}`)
      if (data !== undefined && text === undefined) lines.push(`data: ${JSON.stringify(data)}`)
      io.stderr.write(`${lines.join('\n')}\n`)
    }
    return error.exitCode ?? EXIT_CODES[code]
  }
}

/** Node warns, once, that its type stripping is experimental, the first time it loads a .ts file:
 *  turtle.config.ts, for the commands that read it. The warning is about Node, and nothing the user
 *  can act on, so it is dropped. So is the one that the package.json above turtle.config.ts or the
 *  interrupt registry names no "type": `npm i turtle-use` writes one without, and setting it could
 *  break a project's CommonJS. Every other warning goes on to the handlers Node installed, which
 *  print it as ever */
export function dropTypeStrippingWarning(): void {
  const handlers = process.listeners('warning')
  process.removeAllListeners('warning')
  process.on('warning', (warning: Error & { code?: string }) => {
    const typeStripping =
      warning.name === 'ExperimentalWarning' && warning.message.startsWith('Type Stripping ')
    const [url] = /file:\/\/\S+/.exec(warning.message) ?? []
    const typeless =
      warning.code === 'MODULE_TYPELESS_PACKAGE_JSON' &&
      url !== undefined &&
      userModules.has(fileURLToPath(url))
    if (!typeStripping && !typeless) for (const handler of handlers) handler(warning)
  })
}

/** Resolves once what was written to the stream before has gone out */
const flushed = (stream: Writable) => new Promise((resolve) => stream.write('', resolve))

// Run as the turtle command, rather than imported: a test imports main() and calls it. argv[1]
// through realpath, since npm's bin is a symlink and import.meta.filename has its symlinks resolved
if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === import.meta.filename) {
  dropTypeStrippingWarning()
  const code = await main(process.argv.slice(2), process, {
    monitor: async (cwd) => (await monitorModule()).ensureMonitor(cwd),
  })
  // The command is done, so the process ends, even where Mobilewright's driver has left its
  // connection to mobilecli open, as it does when it fails to connect to the device
  await Promise.all([flushed(process.stdout), flushed(process.stderr)])
  process.exit(code)
}
