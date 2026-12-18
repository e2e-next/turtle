// assets/SKILL.md, the guide `turtle agents` prints, is an interface twice over: the instruction
// source of A§6.12, which a later version cuts at its ## headings into a system prompt, and a
// summary of the CLI, which it must not drift from as the CLI changes.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Writable } from 'node:stream'
import { test } from 'node:test'
import { lintCoverage } from '../src/case/coverage.ts'
import { lintCase } from '../src/case/lint.ts'
import { COMMANDS, main } from '../src/cli.ts'
import { escapeInvisible } from '../src/engine/mobilewright.ts'
import { EXIT_CODES } from '../src/errors.ts'
import type { CaseEntry, RunRecord } from '../src/report/reporter.ts'
import { traceMd } from '../src/report/trace.ts'
import { SETTINGS } from '../src/settings.ts'

const GUIDE = readFileSync(new URL('../assets/SKILL.md', import.meta.url), 'utf8')

/** The sections of A§6.12, in order */
const SECTIONS = [
  'What turtle is',
  'Testing an App',
  'Translating a case',
  'Locators',
  'Assertions',
  'Commands',
  'Errors',
  'Triage',
  'Reviewing a run',
  'Verifying an intent',
  'Writing intents',
  'Never',
  'Writing a case md',
  'Interrupts',
]

interface Section {
  heading: string
  /** Its lines outside its code blocks */
  text: string[]
  /** Its code blocks, each without its fences */
  code: string[]
}

/** The guide cut at its ## headings, as the instruction source cuts it: a ## line in a code block,
 *  a template's, is code and no heading */
function sections(): Section[] {
  const found: Section[] = []
  let block: string[] | undefined
  for (const line of GUIDE.split('\n')) {
    if (line.trimStart().startsWith('```')) {
      if (block !== undefined) found.at(-1)?.code.push(block.join('\n'))
      block = block === undefined ? [] : undefined
    } else if (block !== undefined) {
      block.push(line)
    } else if (line.startsWith('## ')) {
      found.push({ heading: line.slice(3), text: [], code: [] })
    } else {
      found.at(-1)?.text.push(line)
    }
  }
  return found
}

const section = (heading: string): Section =>
  sections().find((candidate) => candidate.heading === heading)!

test('the guide has no character nobody sees: it writes one as the escape turtle shows it as', () => {
  for (const [i, line] of GUIDE.split('\n').entries()) {
    assert.equal(escapeInvisible(line), line, `line ${i + 1}`)
  }
})

test('outside its code blocks, the guide has the ## sections of A§6.12 and Reviewing a run, in order, and no other', () => {
  assert.deepEqual(
    sections().map(({ heading }) => heading),
    SECTIONS,
  )
})

test('the templates of Writing a case md are code blocks, so that their ## lines are no sections', () => {
  const templates = section('Writing a case md').code.filter((block) => /^## /m.test(block))

  assert.equal(templates.length, 2)
  assert.ok(templates.some((block) => block.includes('## 步骤')))
  assert.ok(templates.some((block) => block.includes('## Steps')))
})

/** main() in process: its exit code, and what it wrote on stdout */
async function turtle(...argv: string[]): Promise<{ code: number; out: string }> {
  let out = ''
  const stdout = new Writable({
    write(chunk, _encoding, done) {
      out += String(chunk)
      done()
    },
  })
  const stderr = new Writable({ write: (_chunk, _encoding, done) => done() })
  return { code: await main(argv, { stdout, stderr }), out }
}

test('the guide and the READMEs no longer have one simulator booted at a time, for a port each agent was said to share: several run at once, and a clone has the agent put on it again (ios-sim-agent-port)', () => {
  const simulators = GUIDE.slice(
    GUIDE.indexOf('### On an iOS simulator'),
    GUIDE.indexOf('## Testing an App'),
  )
  assert.match(simulators, /\*\*Several simulators at once\.\*\*/)
  assert.match(simulators, /clone/)
  const READMES = ['README.md', 'demo/README.md', 'demo/ios/README.md', 'demo/e2e/README.md']
  for (const path of ['assets/SKILL.md', ...READMES]) {
    const text = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
    assert.doesNotMatch(
      text,
      /one simulator(?: booted)? at a time|booted: one at a time|13151/i,
      path,
    )
    assert.match(text, /cloned from another/, path)
  }
})

test('each npx turtle line of Commands names a command the CLI has, with options that command takes', async () => {
  const { out: help } = await turtle('--help')
  const commands = [...help.matchAll(/^ {2}([a-z]\S*)/gm)].map(([, name]) => name)
  const lines = section('Commands')
    .code.join('\n')
    .split('\n')
    .filter((line) => line.startsWith('npx turtle '))

  assert.ok(lines.length > 10, lines.join('\n'))
  for (const line of lines) {
    // The usage before what the line says of it: its words, with [ ] and | left out
    const [usage = ''] = line.slice('npx turtle '.length).split(/ {2,}/)
    const words = usage
      .replace(/[[\]|]/g, ' ')
      .trim()
      .split(/\s+/)
    if (!words[0]!.startsWith('-')) assert.ok(commands.includes(words[0]!), line)
    // With --help, the command line is parsed with the command's options, and nothing runs
    assert.equal((await turtle(...words, '--help')).code, 0, line)
  }
})

test('each command of the CLI has its npx turtle lines in Commands, and they and its help name every option it takes, by its long name or its short one', () => {
  // What Commands says of each command: its npx turtle lines, and the lines under them
  const said = new Map<string, string>()
  let name: string | undefined
  for (const line of section('Commands').code.join('\n').split('\n')) {
    name = /^npx turtle ([a-z]+)/.exec(line)?.[1] ?? name
    if (name !== undefined) said.set(name, `${said.get(name) ?? ''}${line}\n`)
  }

  assert.ok(COMMANDS.length > 20)
  for (const { name: command, summary, options = {} } of COMMANDS) {
    const lines = said.get(command)
    assert.ok(lines !== undefined, `Commands has no npx turtle ${command} line`)
    for (const [option, { short }] of Object.entries(options)) {
      // The option itself: --device is not named by --device-name, nor -s by --scope
      const long = `--${option}(?![a-z-])`
      const named = new RegExp(
        short === undefined ? long : `${long}|(?<![\\w-])-${short}(?![\\w-])`,
      )
      assert.match(summary, named, `turtle --help's ${command} does not name --${option}`)
      assert.match(lines, named, `Commands' ${command} lines do not name --${option}`)
    }
  }
})

test("sync --check's [net-key] warning is explained: what it says, which keys it checks, a tunnel that does not answer, what to do, and that no exit code counts it", () => {
  const { text } = section('Commands')
  const from = text.findIndex((line) => line.startsWith('- **`sync --check`**'))
  const to = text.findIndex((line, i) => i > from && line.startsWith('- **'))
  const said = text.slice(from, to).join(' ').replace(/\s+/g, ' ')

  assert.match(said, /`net key <key> is in neither the scenario nor the recordings \[net-key\]`/)
  assert.match(said, /`net\.request`, `net\.wait`, `net\.fault` and `net\.requests\(\{ key \}\)`/)
  assert.match(said, /a `const` inside the case[^.]* is not checked/)
  assert.match(said, /no tunnel answering, one warning says the recordings were not checked/)
  assert.match(said, /`npx turtle requests`/)
  assert.match(said, /changes no exit code/)
})

test("the session at work numbers its calls as a session does: session open is the transcript's first line and prints no number, so the first call after it is #2", () => {
  const example = section('Translating a case').code.find((block) =>
    block.startsWith('$ npx turtle session open'),
  )

  assert.ok(example !== undefined)
  const calls = example.split(/^\$ npx turtle /m).slice(1)
  assert.deepEqual(
    calls.map((call) => [/^[a-z]+/.exec(call)?.[0], /^#(\d+)$/m.exec(call)?.[1]]),
    [
      ['session', undefined],
      ['observe', '2'],
      ['act', '3'],
      ['observe', '4'],
      ['expect', '5'],
    ],
  )
  // An observe's outline ends with the tree's hash, each time
  for (const call of calls.filter((text) => text.startsWith('observe'))) {
    assert.match(call, /^hash: [0-9a-f]{12}\n#\d+$/m)
  }
})

test("the README says what turtle is, then sends an agent by what it is here to do, installing first: the install ends with init --claude or --codex, which writes the Skill, as doctor's skill line says; the quick start says so again at init, in the order of its commands", () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
  const [top = ''] = readme.split(/^## /m)

  // What turtle is comes before what an agent does about it, and installing before the rest
  const order = [
    'E2E testing for mobile Apps',
    '> **AI agents**',
    '> - **Installing turtle:**',
    '> - **Working on cases, intents or tests:**',
    '> - **Working on turtle itself:**',
  ].map((words) => top.indexOf(words))
  assert.ok(!order.includes(-1), top)
  assert.deepEqual(
    order,
    order.toSorted((a, b) => a - b),
  )
  const [installing = ''] = /^> - \*\*Installing turtle:\*\*[\s\S]*?(?=^> - )/m.exec(top) ?? []
  assert.match(installing, /\[Quick start\]\(#quick-start\) to its end/)
  assert.match(installing, /not done\s+>?\s*until `npx turtle init --claude`/)
  assert.match(installing, /`npx turtle init --codex`/)
  assert.match(installing, /`npx turtle doctor`'s `skill` line/)

  const [, quick = ''] = /^## Quick start\n([\s\S]*?)^## /m.exec(readme) ?? []
  const commands = ['npm i -D', 'npx turtle init --claude', 'npx turtle doctor'].map((words) =>
    quick.indexOf(words),
  )
  assert.ok(!commands.includes(-1), quick)
  assert.deepEqual(
    commands,
    commands.toSorted((a, b) => a - b),
  )
  // turtle-use from npm, its version pinned: no tarball
  assert.match(quick, /^npm i -D --save-exact turtle-use$/m)
  assert.match(quick, /^2\. `npm i` installs .*turtle-use.* from npm/m)
  assert.doesNotMatch(quick, /tarball/i)
  // where it is on npm, and how a project upgrades it
  assert.match(quick, /\[`turtle-use`\]\(https:\/\/www\.npmjs\.com\/package\/turtle-use\)/)
  assert.match(quick, /`npm i -D --save-exact turtle-use@latest`/)
  assert.match(quick, /^npx turtle init --claude .*# or --codex$/m)
  assert.match(quick, /^3\. `init` writes .* the Skill for your agent/m)
  assert.match(quick, /without the\s+Skill, an agent does not know turtle/)
})

test('Commands names the commands of this version, and run takes --project', () => {
  const commands = section('Commands').code.join('\n')
  for (const usage of [
    /^npx turtle init\b/m,
    /^npx turtle doctor\b/m,
    /^npx turtle lint\b/m,
    /^npx turtle sync --check \| --accept/m,
    /^npx turtle triage .*--last/m,
    /^npx turtle session open .*--case/m,
    /^npx turtle session open .*--scenario .*--intent/m,
    /^npx turtle expect .*<status\|json\|header\|query\|requests\|item>/m,
    /^npx turtle verdict /m,
    /^npx turtle finding /m,
    /^npx turtle run --case <id> .*--project/m,
    // Stage 2's
    /^npx turtle run .*--affected <file> .*--workers n/m,
    /^npx turtle quarantine add <id> --reason "…" \| rm <id> \| list/m,
    /^npx turtle stats\b/m,
    /^npx turtle expect .* texts .*--item/m,
    // run-monitor's
    /^npx turtle monitor\b/m,
    // device-selection's
    /^npx turtle session open \[--project p\] \[--device id\]/m,
    /^npx turtle run --case <id> \[--project p\] \[--device id\]/m,
    /^npx turtle run .*--affected <file> .*\[--device id \| --workers n\]/m,
  ]) {
    assert.match(commands, usage)
  }
  assert.match(GUIDE, /`run -s <session>` runs on the session's\s+device and project/)
  assert.match(
    GUIDE,
    /A `settings:` `timeZone` the device did not take names the zone the device has/,
  )
})

test('each row of the Errors table names codes of errors.ts with their exit code, the codes of this version among them', () => {
  const rows = section('Errors')
    .text.filter((line) => line.startsWith('| `'))
    .map((line) => {
      const [, codes = '', exit = ''] = line.split('|')
      return {
        codes: [...codes.matchAll(/`([A-Z_]+)`/g)].map(([, code]) => code),
        exit: exit.trim(),
      }
    })
  const named = rows.flatMap(({ codes }) => codes)

  assert.ok(rows.length > 10)
  for (const { codes, exit } of rows) {
    for (const code of codes) {
      assert.equal(String(EXIT_CODES[code as keyof typeof EXIT_CODES]), exit, code)
    }
  }
  for (const code of [
    'CONFIG_INVALID',
    'TUNNEL_UNREACHABLE',
    'UNMATCHED_REQUEST',
    'APP_CRASHED',
    'APP_NOT_RESPONDING',
    'AI_ASSERTION_FAILED',
    'ACT_FAILED',
    'JUDGE_UNAVAILABLE',
    'JUDGE_BUDGET_EXCEEDED',
    'NO_EXECUTOR',
    'CASE_NOT_FOUND',
    'SYNC_DRIFT',
    'SYNC_UNLOCKED',
    'LINT_FAILED',
  ]) {
    assert.ok(named.includes(code), code)
  }
})

test('the guide has the network matchers of expect.ts and the redaction they read, and no longer says there are none', () => {
  for (const matcher of [
    'toHaveStatus(',
    'toHaveJson(',
    'toHaveHeader(',
    'toHaveQuery(',
    'toHaveLength(',
    'toHaveCount({',
    'toHaveItem(',
  ]) {
    assert.ok(GUIDE.includes(matcher), matcher)
  }
  assert.ok(GUIDE.includes('net!'))
  assert.ok(GUIDE.includes('[REDACTED]'))
  assert.ok(!GUIDE.includes('no network assertions'))
})

test("the guide says how the network coming back is translated: net.unfault(key), not a fault of status 200, and fault <key> clear in a session; and that net.apply makes each rule it names the file's (net-fault-undo)", () => {
  const section = GUIDE.slice(GUIDE.indexOf('**The network comes back**'))
  assert.ok(section.startsWith('**The network comes back** ("恢复网络"'), 'the bullet')
  const bullet = section.slice(0, section.indexOf('\n- '))
  assert.match(bullet, /`net\.unfault\(key\)`/)
  assert.match(bullet, /Not a second\s+`net\.fault\(key, 'status', \{ status: 200 \}\)`/)
  assert.match(bullet, /`npx turtle fault <key> clear` does the same, and prints that line/)
  assert.match(GUIDE, /`net\.apply\(file\)`\*\* puts the case on another scenario mid-case/)
  assert.match(GUIDE, /clear {5}its rule back as it was, as net\.unfault\(\) in a case/)
})

test('the guide says how an event an SDK uploads in batches is checked: toHaveItem in the step that makes it, waited for with a timeout, never a sleep; and expect item in a session', () => {
  const assertions = section('Assertions').text.join('\n')
  const rule = assertions.split('\n- ').find((item) => item.startsWith('**Events an SDK uploads'))
  assert.ok(rule, 'a rule on events an SDK uploads in batches')
  for (const said of [
    /toHaveItem\(/,
    /\{ timeout/,
    /since: net\.since/,
    /the step whose action makes the event/,
    /no sleep/i,
    /expect item/,
    /nothing matched/,
    /none with these fields/,
  ]) {
    assert.match(rule, said)
  }
  // A string that holds JSON, by its content
  assert.match(assertions, /the\s+string's JSON/)
  assert.match(section('Translating a case').text.join('\n'), /npx turtle expect item /)
  assert.match(
    section('Verifying an intent').text.join('\n'),
    /expect status\|json\|header\|query\|requests\|item/,
  )
  assert.match(section('Writing a case md').text.join('\n'), /an event an SDK uploads in batches/)
})

test('Translating a case opens the session on the case, and accepts the lock once the run passes', () => {
  const { text, code } = section('Translating a case')
  const whole = [...text, ...code].join('\n')

  assert.match(whole, /session open --case <id>/)
  assert.match(whole, /sync --accept <id>/)
  assert.doesNotMatch(whole, /tunnel apply/)
})

test('a sandboxed Codex is sent to the profile init --codex writes, not to danger-full-access', () => {
  assert.ok(!GUIDE.includes('danger-full-access'))
  assert.ok(section('Errors').text.join('\n').includes('init --codex'))
})

/** A section's text outside its code blocks, its lines run together as one */
const prose = (heading: string) => section(heading).text.join(' ').replace(/\s+/g, ' ')

test('the DEVICE_NOT_READY row names the device refusing the touch mobilecli injected (device-refused-event)', () => {
  const row = GUIDE.split('\n').find((line) => line.startsWith('| `DEVICE_NOT_READY` |')) ?? ''
  assert.match(row, /refused the touch mobilecli injected \(`device refused MotionEvent`/)
})

test("the Errors table has the DEVICE_NOT_READY row of a device in another language than the project's locale, with the data it has", () => {
  const row = section('Errors').text.find(
    (line) => line.startsWith('| `DEVICE_NOT_READY`') && line.includes('`locale`'),
  )

  assert.ok(row, 'no DEVICE_NOT_READY row for the locale')
  assert.match(row, /`deviceLocale`/)
  assert.match(row, /environment and preconditions/)
})

test("Writing a case md names the settings settings.ts knows; a step that changes one is a step, with device.settings(), and the same thing looked at under each of two settings is two cases, as a step that looks without starting the App again is Android's alone (settings-mid-case); a case drives one device, and the part of a person's two-device case only the server shows is named as not tested (qa-pilot-issues)", () => {
  for (const name of Object.keys(SETTINGS))
    assert.match(GUIDE, new RegExp(`\`${name}(: |\`)`), name)
  assert.match(GUIDE, /`timeFormat: 12h` or `24h`/)
  assert.match(GUIDE, /`timeZone`, an IANA zone such as\s+`Asia\/Tokyo`/)
  const said = GUIDE.replace(/\s+/g, ' ')
  assert.match(said, /A step that changes a setting, "把时区改成东京，重新启动" say, stays a step/)
  assert.match(said, /The same thing looked at under each of two settings makes two cases/)
  assert.match(
    said,
    /where the step does not start the App again, `devices:` names Android projects alone/,
  )
  // In a session, and in the list of what not to touch
  assert.match(said, /`npx turtle settings timeZone=Asia\/Tokyo`/)
  assert.match(said, /where a step changes one, `npx turtle settings` does/)
  assert.match(said, /after `run -s` the device is back to the settings the session opened with/)
  const bullet = GUIDE.slice(GUIDE.indexOf('- **A case drives one device.**'))
  assert.match(
    bullet.slice(0, bullet.indexOf('\n- ')),
    /the other device's part is\s+the scenario's/,
  )
  assert.match(bullet.slice(0, bullet.indexOf('\n- ')), /as not tested/)
})

test("Several devices says that two devices at once through one tunnel are refused, by run --workers and by another device's session, with the ways out, and that a session someone else has open is not yours to close; the CONFIG_INVALID row names it (per-device-tunnel)", () => {
  const bullet = GUIDE.slice(GUIDE.indexOf('- **Several devices**'))
  const text = bullet.slice(0, bullet.indexOf('\n- ')).replace(/\s+/g, ' ')
  assert.match(text, /two devices at once through one tunnel/)
  assert.match(text, /`run --workers` above 1/)
  assert.match(text, /a session of the directory open on another device/)
  assert.match(text, /`--workers 1`/)
  assert.match(text, /not yours to close/)
  const row = GUIDE.split('\n').find((line) => line.startsWith('| `CONFIG_INVALID` |')) ?? ''
  assert.match(row, /two devices at once through one tunnel/i)
})

test("Several devices says each Android device has a tunnel of its own by default, an instance of net.adminUrl's, made the project's again as a run starts and a session opens: where its address is, --base and record start for it, a rule set straight on it, device prepare once each, net.devices, and a tunnel-use too old to open them (per-device-tunnel)", () => {
  const bullet = GUIDE.slice(GUIDE.indexOf('- **Several devices**'))
  const text = bullet.slice(0, bullet.indexOf('\n- ')).replace(/\s+/g, ' ')
  assert.match(text, /a tunnel of its own by default, an instance of `net\.adminUrl`'s tunnel/)
  assert.match(text, /but where a session of the directory is open on the device/)
  assert.match(text, /lasts till its next run or session open/)
  assert.match(text, /`session open` prints its admin URL, `tunnel:`/)
  assert.match(text, /`doctor` a `tunnel` line for each device/)
  assert.match(text, /`npx tunnel --base <url>`/)
  assert.match(text, /`npx tunnel record start --base <url>`/)
  assert.match(text, /once the session is open or the run has started/)
  assert.match(text, /`npx turtle device prepare --device <id>`/)
  // It leaves a proxy that reaches the tunnel, adb reverse too, and restore puts back what it changed
  // (device-proxy-keep-restore)
  assert.match(text, /`127\.0\.0\.1`\s+through `adb reverse`/)
  assert.match(text, /`npx turtle device restore --device <id>` puts back/)
  assert.match(text, /`net\.devices` gives a device a tunnel you start/)
  assert.match(text, /A `tunnel-use` before 3\.3\.0 opens no instances/)
  // ios-net-simulator: a simulator has an instance; each launch sends the App's requests through it,
  // with no code of the App's, and a process turtle did not launch goes past it (net-no-app-change)
  assert.match(text, /An iOS simulator has an\s+instance as well, named for its udid/)
  assert.match(text, /each launch turtle makes sends the App's `URLSession` requests through it/)
  assert.match(text, /the App needs no code for it/)
  assert.match(text, /An App turtle did not launch[^.]*`session open --attach`/)
  // A link turtle opens has iOS start an App that is stopped, not turtle
  assert.match(text, /with the App stopped, `act launch` before `act deeplink`/)
  assert.doesNotMatch(text, /degraded where turtle cannot tell the App reads it/)
  assert.match(text, /installs tunnel's CA in the simulator's trust store/)
})

test('the Network paragraph says net is an auto fixture: the scenario applies whether or not the case takes net', () => {
  assert.match(prose('Assertions'), /`net` is an auto fixture/)
  assert.match(prose('Assertions'), /whether or not the case takes `net`/)
})

test('Writing a case md names the rule lint warns with of expectations that rest on quoted text alone', () => {
  const md =
    '---\nid: X-001\ntitle: T\n---\n## 前置\n- 无\n\n## 步骤\n1. 点 "Home"\n   期望：标题是 "Home"\n'
  // On a project that names no locale: lint does not warn of one that does
  const projects = ['android-emu']
  const [problem, ...others] = lintCase(md, {
    name: 'X-001',
    projects,
    withoutLocale: projects,
    root: '.',
  })

  assert.equal(others.length, 0)
  assert.ok(problem)
  assert.ok(prose('Writing a case md').includes(`\`${problem.rule}\``), problem.rule)
})

test("Reviewing a run has the six checks, review.md's template and its six kinds of problem; Translating a case says when to write expect.ai and agent.act, and that neither covers the md and the screen disagreeing", () => {
  const review = section('Reviewing a run')
  const text = review.text.join('\n')
  assert.ok(review.code.some((block) => block.includes('# Review of runs/<time>')))
  for (const kind of [
    'weaker',
    'different',
    'missing',
    'wrong-target',
    'screen-disagrees',
    'ai-doubtful',
  ]) {
    assert.match(text, new RegExp(`\\*\\*${kind}\\*\\*`), kind)
  }
  assert.match(text, /path\.md/)
  const translating = section('Translating a case').text.join('\n')
  assert.match(translating, /await expect\.ai\(\)/)
  assert.match(translating, /await agent\.act\(/)
  assert.match(translating, /act-cache\/<id>\.json/)
  assert.match(translating, /Never to cover the md and the screen disagreeing/)
  assert.doesNotMatch(GUIDE, /no AI judge|not in this version/)
})

test("Verifying an intent says how iter-2's session records what the trial needed: another scenario mid-session, tries and corrections and a part unchecked, notes and the App's log, a registry entry off; act launch, not BACK, past the system's dialog; fails for a feature the build lacks (iter-2)", () => {
  const verifying = section('Verifying an intent').text.join('\n')

  for (const said of [
    'npx turtle scenario <file>',
    '--again',
    '--amend',
    '--unchecked-part',
    'npx turtle note',
    'npx turtle logs',
    'npx turtle interrupts off <name>',
    'requests\n     <seq>` shows one with its response and saves it as evidence, `--path a.b[0].c`',
    'finding "<title>" --reason',
  ]) {
    assert.ok(verifying.includes(said), said)
  }
  assert.match(verifying, /`fails` when the build does not have it/)
  assert.match(
    verifying,
    /Start over with `act launch`, which got past the dialog where\n {2}`act press BACK` did not/,
  )
  assert.doesNotMatch(verifying, /Close the\s+dialog with `act press BACK` and go on/)
})

test("the guide has iter-3's: the gestures in a case and in a session, the layout matchers, the popup, the attributes Android reports, and a coverage row's behaviors that wait on a question", () => {
  const translating = section('Translating a case').text.join('\n')
  const assertions = section('Assertions').text.join('\n')
  const commands = section('Commands').code.join('\n')
  const verifying = section('Verifying an intent').text.join('\n')
  const writing = section('Writing intents').text.join('\n')

  for (const said of [
    'tap({ position: { x: 0.1, y: 0.5 } })',
    'tap({ times: 2 })',
    "swipe('left', { distance: 0.8, duration: 150 })",
    'app.launch({ resume: true })',
  ]) {
    assert.ok(translating.includes(said), said)
  }
  for (const said of [
    'toBeAbove(y)',
    'toHaveSize({ minWidth: 48, minHeight: 48 })',
    '1 px either way',
  ]) {
    assert.ok(assertions.includes(said), said)
  }
  for (const usage of [
    /^npx turtle act .* tap .*\[--at x,y\] \[--times n \[--interval ms\]\]/m,
    /^npx turtle act .* swipe .*\[--distance share\] \[--duration ms\]/m,
    /^npx turtle act .* launch \[--snapshot name \| --resume\]/m,
    /^npx turtle expect .*<above\|below\|leftOf\|rightOf\|inside>/m,
    /^npx turtle expect .* size .*--min-width dp/m,
  ]) {
    assert.match(commands, usage)
  }
  for (const said of [
    'popup: …',
    '--at 0.1,0.5',
    'act launch --resume',
    'expect size <A>',
    'covered: …',
  ]) {
    assert.ok(verifying.includes(said), said)
  }
  assert.match(section('Commands').text.join('\n'), /`label` is the content-desc/)
  assert.ok(writing.includes('APP-X-I01#2；待确认 Q1'))
})

test('the guide says that a double tap works on iOS, that more taps or an interval are USAGE there with no tap sent, and that taps the md spaces out are a tap() each; nowhere does it say iOS has no double tap (ios-double-tap, mobilewright-upgrade)', () => {
  const text = section('What turtle is').text.join('\n')
  const [, bullet = ''] = /^- \*\*A double tap, no more\*\*(.*?)^- \*\*/ms.exec(text) ?? []
  const said = bullet.replace(/\s+/g, ' ')

  assert.match(said, /`tap\(\{ times: 2 \}\)` and `act tap --times 2` are a double tap/)
  assert.match(said, /`times` above 2, or an `interval`, is `USAGE`, and no tap is sent/)
  assert.match(said, /the md spaces out are a `tap\(\)` each/)
  const whole = GUIDE.replace(/\s+/g, ' ')
  assert.doesNotMatch(whole, /No double tap|iOS has none\. `act swipe|takes no double tap/)
  assert.doesNotMatch(whole, /On iOS more than one/)
})

test('the guide says that a turtle with another mobilecli replaces the agent on a simulator, by itself and once, and that it needs the network, without which the simulator is left with none (mobilewright-upgrade)', () => {
  const text = section('What turtle is').text.join(' ').replace(/\s+/g, ' ')

  assert.match(
    text,
    /The agent of another version of mobilecli, after an upgrade of turtle say, it replaces the same way/,
  )
  assert.match(
    text,
    /needs the network: without it, the old agent is gone, and `turtle run` and `session open` are `DEVICE_NOT_READY` till one puts it there/,
  )
})

test("the guide says on iOS that with net an App's WebSocket does not connect, which ones, and that it is turtle's limit: no bug of the App, and what depends on it goes under not checked, or in part (net-no-app-change)", () => {
  const text = section('What turtle is').text.join('\n')
  const [, bullet = ''] = /^- \*\*No WebSocket with `net`\*\*(.*?)^- \*\*/ms.exec(text) ?? []
  const said = bullet.replace(/\s+/g, ' ')

  assert.match(said, /`ws:\/\/`, and `wss:\/\/` to a host tunnel decrypts, fail/)
  assert.match(said, /turtle's limit and no bug of the App/)
  assert.match(said, /report it under `not checked, or in part`/)
})

test('the guide says on iOS which texts turtle takes as visible that no one sees, and that accessibilityHidden and opacity 0 take a text out of the tree in a ScrollView alone, and not in a LazyVStack or a container inside it (ios-hidden-text-in-tree)', () => {
  const text = section('What turtle is').text.join(' ').replace(/\s+/g, ' ')
  const simulator = text.slice(text.indexOf('### On an iOS simulator'))

  for (const said of ['`.clipped()`', '`.opacity(0)`', '`.accessibilityHidden(true)`']) {
    assert.ok(simulator.includes(said), said)
  }
  assert.match(
    simulator,
    /in a `ScrollView`, except in a `LazyVStack` or a container \(`\.accessibilityElement\(children: \.contain\)`\) inside it/,
  )
})

test('the guide and the docs say what a real iPhone takes and cannot do: the cable alone, device prepare with its limits, TurtleProxy, appPath that installs its build, the keychain, the hours in the locale id, no permissions, AutoFill and what an AI step then gets; nowhere that an iPhone is not supported (ios-real-device)', () => {
  const what = section('What turtle is').text.join(' ').replace(/\s+/g, ' ')
  const phone = what.slice(what.indexOf('### On a real iPhone'))
  const docs = ['README.md', 'docs/app-test-build.md', 'docs/ca.md'].map((path) =>
    readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\s+/g, ' '),
  )
  const [readme, build, ca] = docs as [string, string, string]

  assert.match(phone, /iOS 27 and Xcode 27\.3 alone; not over Wi-Fi/)
  for (const text of [phone, readme]) {
    assert.match(text, /npx turtle device prepare --project <p> --team <\S+( team)?> --prefix </)
    assert.match(text, /7 days/)
    assert.match(text, /before then keeps that day, as Xcode keeps its profile/)
    assert.match(text, /3 devices at most/)
    assert.match(text, /AutoFill(?:\*\*)? may show/)
  }
  assert.match(phone, /what `expect\.ai` and `agent\.act` give the model/)
  for (const text of [phone, build]) {
    assert.match(text, /-TurtleProxy <host>:<port>/)
    assert.match(text, /2\.6 to 4\.9 s for an App of 16 MB/)
    assert.match(text, /The keychain is neither saved nor checked/)
    assert.match(text, /sends that one if it sends its locale to a server/)
    assert.match(text, /`app\.grantPermissions\(\)` is `USAGE`/)
  }
  assert.match(phone, /take effect at its next launch/)
  // After the review: what is left of a session, what a log may lack, what device prepare trusts,
  // and what reports call the iPhone
  assert.match(phone, /`listeners` names a process that a session killed/)
  assert.match(phone, /time was up, that turtle did not wait for one/)
  assert.match(phone, /a line that the iPhone did not answer, and `session close` says so/)
  assert.match(readme, /checks no checksum of it/)
  assert.match(readme, /name an iPhone by its model and its udid/)
  assert.match(build, /split at the last colon/)
  assert.match(build, /The iPhone has the build `appPath` names from then on/)
  assert.match(ca, /needs no proxy set on the iPhone/)
  for (const text of [what, ...docs]) {
    assert.doesNotMatch(text, /(?:not supported|never a real iPhone|does not support a real iOS)/)
  }
})

test("Writing intents has the coverage's sections for the people who confirm it, who confirms what, the decisions, the implicit requirements, the sign-off and the changes, with their rules; and its template is a coverage lint takes (coverage-sections)", () => {
  const writing = section('Writing intents')
  const text = writing.text.join(' ').replace(/\s+/g, ' ')
  const template = writing.code.find((code) => code.includes('## 需求条目'))!

  for (const heading of [
    '## 要各方确认的',
    '## 已决定',
    '## 隐含需求检查',
    '## 确认记录',
    '## 变更记录',
  ]) {
    assert.ok(text.includes(`\`${heading}\``), heading)
    assert.ok(template.split('\n').includes(heading), heading)
  }
  for (const said of [
    '`## Decisions`',
    '`## Implicit requirements`',
    '`## To confirm`',
    '`## Sign-off`',
    '`## Changes`',
    '`PRD §4.4; Decision D1`',
    'the version or the date you read',
    'or says `不单列：<原因>`',
    'says why, and who checks it instead where someone does',
    'A question answered is a decision',
    'in the coverage, wherever the question was',
    'Only an answer from someone who can decide it counts',
    'those behaviors hold either way and stay as they are',
    'apart from the other sources by `；`',
    "takes that role's confirmation again",
    'keep `status: draft` until every role has confirmed',
    'a change goes into the coverage and the intents first',
    'Those you change only when the person asks',
  ]) {
    assert.ok(text.includes(said), said)
  }

  // The template: each section's columns, and a line for each of the twelve kinds
  const lines = template.split('\n')
  for (const header of [
    '| 角色 | 要答的问题 | 要看的条目 |',
    '| # | 日期 | 决定 | 谁定的 | 出处 | 原来的问题 | 落到哪 |',
    '| # | 条目 | 出处 | 意图 |',
    '| 类别 | 要问的 | 着落 |',
    '| 角色 | 谁 | 日期 |',
    '| 日期 | 改了什么 | 为什么 | 谁批准 | 影响到的下游 |',
  ]) {
    assert.ok(lines.includes(header), header)
  }
  const kinds = lines.slice(lines.indexOf('| 类别 | 要问的 | 着落 |') + 2)
  assert.equal(kinds.indexOf(''), 12)
  // And the Errors table says what lint holds a coverage's sources to
  assert.match(
    GUIDE,
    /^\| `LINT_FAILED` .*a decision its source cites \(`；已决定 D1`\) that is not under `## 已决定`, or a citation it cannot read/m,
  )

  // Beside the intent it names, the template has no problem; with its decision gone, it has one
  const dir = mkdtempSync(join(tmpdir(), 'turtle-skill-'))
  writeFileSync(
    join(dir, 'APP-X-I01.md'),
    [
      '---',
      'id: APP-X-I01',
      '---',
      '## 预期行为',
      '1. 合计减去券的金额',
      '2. 第三张券用不上',
      '3. 去掉券后合计复原',
      '',
    ].join('\n'),
  )
  assert.deepEqual(lintCoverage(template, { dir }), [])
  assert.deepEqual(
    lintCoverage(template.replace('| D1 | 11-02 |', '| D2 | 11-02 |'), { dir }).map(
      ({ message }) => message,
    ),
    ['"## 已决定" 里没有 D1：每个决定是那张表里的一行，第一格写 D1'],
  )
})

test("who writes a case md: a person, or you, drafting it from intents or writing it from a person's test cases, for a person to review, with intent:, source: and reviewed:; the one change to it is an action it lists as a guess; and where it and the screen disagree, the steps after go on while their actions can be done (requirement-to-run)", () => {
  const writing = prose('Writing a case md')
  const translating = prose('Translating a case')

  assert.ok(
    prose('What turtle is').includes(
      "or by you, from the intents of a requirement or a person's own test cases, for a person to review",
    ),
  )
  assert.match(
    GUIDE,
    /^cases\/<id>\.md {8}the case, a person's or one you drafted for a person to review: the truth$/m,
  )
  for (const said of [
    '**Drafting from an intent.**',
    'Draft every case before you open a session',
    "never from the App's screens, never from its code",
    'note it under `## 待确认`',
    '`intent`, the behaviors it checks',
    '`reviewed`, empty till the person who reviews it',
    'none of the three is part of the lock',
    '`## 没有用例的行为`',
    'A step you change in a reviewed md empties its `reviewed:`',
    "**Writing from a person's test cases**",
    'Add no step and no expectation of your own',
  ]) {
    assert.ok(writing.includes(said), said)
  }
  for (const said of [
    '**When the md and the screen disagree, the md stands.**',
    'go on to the steps after it while their actions can still be done',
    'Stop at the first step whose action cannot be done',
  ]) {
    assert.ok(translating.includes(said), said)
  }
  assert.ok(
    section('Translating a case').code.some((block) =>
      block.includes('steps written, not run: none |'),
    ),
  )
  assert.ok(
    prose('Never').includes(
      'never an expectation, and an action only of an md you drafted that lists it as a guess under `## 待确认`',
    ),
  )
  assert.match(
    GUIDE,
    /^\| `LINT_FAILED` .*an `intent:` that is no `ID#n` or list of them, or names an intent or a behavior `intents\/` does not have/m,
  )
})

test('the behaviors without a case are a section a coverage gets once the cases are drafted: the template of Writing intents has none, so that it lints clean at the first checkpoint, and Writing a case md has its table, which lint takes after the template (requirement-to-run, review)', () => {
  const template = section('Writing intents').code.find((code) => code.includes('## 需求条目'))!
  const table = section('Writing a case md').code.find((code) => code.includes('| 行为 | 原因 |'))!

  assert.ok(!template.split('\n').includes('## 没有用例的行为'))
  assert.ok(prose('Writing intents').includes('`## Behaviors without a case`'))
  assert.match(
    GUIDE,
    /^\| `LINT_FAILED` .*a row under `## 没有用例的行为` whose behavior is not there or that gives no reason/m,
  )

  const dir = mkdtempSync(join(tmpdir(), 'turtle-skill-'))
  writeFileSync(
    join(dir, 'APP-X-I01.md'),
    [
      '---',
      'id: APP-X-I01',
      '---',
      '## 预期行为',
      '1. 合计减去券的金额',
      '2. 第三张券用不上',
      '3. 去掉券后合计复原',
      '',
    ].join('\n'),
  )
  // The block is indented in its item of the list
  const lines = table.split('\n').map((line) => line.trim())
  const coverage = `${template}\n\n${lines.join('\n')}\n`
  const cased = new Set(['APP-X-I01#1', 'APP-X-I01#3'])
  const row = '| APP-X-I01#2 | 待确认 Q1 |'
  assert.ok(lines.includes('## 没有用例的行为'))
  assert.ok(lines.includes(row))
  assert.deepEqual(lintCoverage(coverage, { dir, cased }), [])
  assert.deepEqual(
    lintCoverage(coverage.replace(row, `${row}\n| APP-X-I01#4 | 不写 |`), { dir, cased }).map(
      ({ message }) => message,
    ),
    ['APP-X-I01 没有第 4 条预期行为：它有 3 条'],
  )
})

test('Testing an App starts from what the files show, stops at two checkpoints, gives each case one of four results, runs them all by their tag and writes summary.md; testing or verifying goes by what the person has, not their words; and the sections it goes through point to it (requirement-to-run)', () => {
  const testing = section('Testing an App')
  const text = prose('Testing an App')
  const tables = testing.text.filter((line) => line.startsWith('| ')).join('\n')

  for (const stage of [
    '| 1 the requirement |',
    '| 2 the cases |',
    '| 3 translating |',
    '| 4 the run |',
    '| 5 the summary |',
  ]) {
    assert.ok(tables.includes(stage), stage)
  }
  for (const start of [
    '| No `intents/<requirement>/` | 1 |',
    '| A document the person gives is newer than the version `sources` names |',
    "| A behavior that no case's `intent:` names and no row under `## 没有用例的行为` lists, or a test case of the person's that no md's `source` names | 2, for those alone |",
    "| An md of the batch whose `reviewed:` is empty; one with no such line, a person's own, needs no review | checkpoint 2 |",
    '| `sync --check` says a case of the batch is `draft`, `unlocked`, `stale` or `invalid` |',
    '| Every case of the batch is `synced` | 4 |',
  ]) {
    assert.ok(tables.includes(start), start)
  }
  for (const said of [
    '**The files decide where to start, not the words.**',
    '**The intents are written**',
    'the two ways on, for the person to choose',
    '**The cases are drafted**',
    'Open no session before it.',
    "A checkpoint is not the roles' sign-off of the intents",
    'Where the person said not to stop',
    'Stages 1 and 2 need no device, and a device that is not ready holds neither of them up.',
    'From stage 3 on, whatever they said, stop when the environment fails',
    '`doctor` says blocked for a project the batch runs on',
    'npx turtle run --tags <requirement>',
    "A batch of a person's own test cases has no requirement, and the first two rows do not hold for it.",
    "Whatever the result, close the case's session before the next one opens",
    '**Testing or verifying**',
  ]) {
    assert.ok(text.includes(said), said)
  }
  for (const result of ['`通过`', '`不符合`', '`待定`', '`没测成`', '`环境`']) {
    assert.ok(tables.includes(result), result)
  }
  const summary = testing.code.find((code) => code.includes('## 按需求条目'))!
  for (const line of [
    '依据：intents/<需求>/coverage.md，意图是草稿，待确认 2 个',
    'run：runs/<time>/trace.md',
    '| # | 条目 | 结果 | 用例 | 说明 |',
    '## 要人看的',
    '- 写了、没跑过的步骤：APP-X-002 第 4 到 6 步',
  ]) {
    assert.ok(summary.split('\n').includes(line), line)
  }

  assert.ok(
    prose('Writing intents').includes('the cases come after the first checkpoint (Testing an App)'),
  )
  assert.ok(prose('Writing a case md').includes('or Testing an App comes to it'))
  assert.match(GUIDE, /^description: Test an App with turtle against a requirement's documents/m)
})

test('where the md and the screen disagree, the guide says one thing everywhere: the md stands and the walk goes on, in AI steps and in the Errors table as in Translating a case (review)', () => {
  for (const stale of [
    /Never to cover the md and the screen disagreeing\*\*: stop and report/,
    /The screen contradicts the md: stop and report/,
    /The screen is not what the md says: stop and report/,
  ]) {
    assert.doesNotMatch(GUIDE, stale)
  }
  assert.match(
    prose('Translating a case'),
    /\*\*Never to cover the md and the screen disagreeing\*\*: assert what the md says and go on, as below\./,
  )
  const errors = section('Errors').text.join('\n')
  assert.match(errors, /The screen contradicts the md: the md stands, as in Translating a case/)
  assert.match(errors, /The screen is not what the md says: the md stands, as for any assertion/)
})

test("What turtle is says where the project is: here, a directory of the repository, or another; how to start one in an App's repository, package.json before npm i, turtle-use from npm, its version pinned, init's values; where each value comes from, asking when there are several, a device's id only copied; git asked once; Codex started in the project or with doctor's -c options; and to read the project's guide when its turtle is another version (app-repo-layout)", () => {
  const what = section('What turtle is')
  const text = prose('What turtle is')
  const steps = what.code.find((code) => code.includes('npm i -D --save-exact'))!
  const order = [
    'mkdir turtle && cd turtle',
    `printf '{ "private": true, "type": "module" }\\n' > package.json`,
    'npm i -D --save-exact turtle-use\n',
    'npx turtle init --claude --bundle-id <',
    "--device-name '<",
    'npx turtle doctor',
  ].map((part) => steps.indexOf(part))

  assert.ok(!order.includes(-1), steps)
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  )
  assert.ok(!GUIDE.includes('find the cases repository first'))
  // turtle is on npm: no tarball to ask the person for
  assert.ok(!/tarball/i.test(GUIDE))
  for (const part of [
    "find . -maxdepth 3 -name turtle.config.ts -not -path '*/node_modules/*'",
    'Several, or none: ask the person',
    'without one here, npm installs into the nearest one above',
    '`--save-exact` pins the version',
    '`--device-id <id>`',
    '`npx mobilecli devices`',
    'never write one from memory or guess it',
    'Ask the person once whether the project goes to git',
    '`--local`',
    "start Codex in the project's directory",
    "the `-c` options `doctor`'s mobilecli check gives",
  ]) {
    assert.ok(text.includes(part), part)
  }
  assert.match(text, /\| the device \| `npx mobilecli devices`.* \| ask /)
  assert.match(text, /\| the App's id \| .* \| ask /)
  const intro = GUIDE.slice(0, GUIDE.indexOf('## What turtle is'))
  assert.match(intro, /`npx turtle --version`[^.]*another version[^.]*`npx turtle agents`/)
})

test("the guide's Triage says what turtle explain's explain.json is: an inference, whose cited evidence is read before it is believed, and whose category changes neither triage nor the exit code", () => {
  const triage = section('Triage').text.join('\n')
  const item = triage.split(/\n\d+\. /).find((one) => one.includes('npx turtle explain'))
  assert.ok(item, 'an item on turtle explain')
  for (const said of [
    /explain\.json/,
    /--last --case <id>\/<project>/,
    /an\s+inference/,
    /read\s+what\s+it\s+cites/,
    /neither\s+triage's\s+category\s+nor\s+the\s+exit\s+code/,
    /judge/,
  ]) {
    assert.match(item, said)
  }
})

test("the guide's Triage names the parts of a failure in trace.md, and its classifications, as trace.md has them in each language, and says that they go by the md (report-english)", () => {
  const triage = section('Triage').text.join('\n')
  const trace = (language: 'en' | 'zh') => {
    const categories = ['app', 'test', 'environment', 'undecided'] as const
    const cases = categories.map((category): CaseEntry => ({
      id: 'DEMO-001',
      title: null,
      project: 'android-emu',
      device: null,
      file: 'tests/DEMO-001.test.ts',
      language,
      result: 'failed',
      status: 'failed',
      durationMs: 0,
      dir: 'DEMO-001/android-emu',
      interrupts: 0,
      sync: null,
      tsBehindMd: false,
      retries: 0,
      quarantined: null,
      steps: [],
      failure: {
        step: null,
        action: null,
        expect: null,
        code: null,
        message: '',
        triage: { category, reason: '', patch: null },
      },
    }))
    const run = { cases, runDir: '/p/runs/1', totals: {}, errors: [] } as unknown as RunRecord
    return traceMd(run, '/p')
  }
  const [en, zh] = [trace('en'), trace('zh')]

  for (const [english, chinese, as] of [
    ['Classification', '分类', (word: string) => `- ${word}`],
    ['What happened', '发生了什么', (word: string) => `### ${word}`],
    ['Screen difference', '屏幕差异', (word: string) => `### ${word}`],
    ['Evidence', '证据', (word: string) => `### ${word}`],
    ['Suggested patch', '建议补丁', (word: string) => `### ${word}`],
    ['Reproduce', '复现', (word: string) => `### ${word}`],
  ] as const) {
    assert.ok(en.includes(`\n${as(english)}`), english)
    assert.ok(zh.includes(`\n${as(chinese)}`), chinese)
    assert.match(triage, new RegExp(`\`${english}\`\\s+\\(\`${chinese}\`\\)`))
  }
  for (const [english, chinese] of [
    ['Test', '测试'],
    ['Environment', '环境'],
    ['Undecided', '待定'],
  ]) {
    assert.ok(en.includes(`\n- Classification: ${english}. `), english)
    assert.ok(zh.includes(`\n- 分类：${chinese}。`), chinese)
    assert.ok(triage.includes(`- **${english}** (\`${chinese}\`)`), english)
  }
  assert.match(triage, /English\s+under\s+`## Steps`,\s+Chinese\s+under\s+`## 步骤`/)
})
