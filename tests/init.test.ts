// turtle init through main(), in process, each time in an empty directory of the test's own: what
// it writes from assets/templates, what it adds to .gitignore and AGENTS.md, and what it leaves as
// it found it.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Writable } from 'node:stream'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { lintCase } from '../src/case/lint.ts'
import { parseCase } from '../src/case/load.ts'
import { main } from '../src/cli.ts'
import type { TurtleError } from '../src/errors.ts'
import { type LoadedConfig, loadConfig } from '../src/load-config.ts'
import { chineseIn } from './support/english.ts'

const template = (name: string) =>
  readFileSync(new URL(`../assets/templates/${name}`, import.meta.url), 'utf8')

/** The line AGENTS.md sends Codex to the guide with */
const POINTER =
  'Working on turtle cases, cases/*.md and their tests? Run `npx turtle agents` first, and ' +
  'follow the guide it prints.'

/** main() in process, in `cwd`: its exit code, and what it wrote as text */
async function turtle(cwd: string, ...argv: string[]) {
  return turtleAt(cwd, empty(), ...argv)
}

/** The same, with `home` for the user's skills */
async function turtleAt(cwd: string, home: string, ...argv: string[]) {
  let out = ''
  let err = ''
  const collect = (keep: (text: string) => void): Writable =>
    new Writable({
      write(chunk, _encoding, callback) {
        keep(String(chunk))
        callback()
      },
    })
  const io = { stdout: collect((text) => (out += text)), stderr: collect((text) => (err += text)) }
  const code = await main(argv, io, { cwd, home })
  return { code, out, err }
}

const empty = () => mkdtempSync(join(tmpdir(), 'turtle-init-'))
const read = (cwd: string, path: string) => readFileSync(join(cwd, path), 'utf8')

test('in an empty directory: the config and the interrupt registry to fill in, an example case, tests/ and scenarios/, and .gitignore; the next step last', async () => {
  const cwd = empty()

  const { code, out, err } = await turtle(cwd, 'init')

  assert.deepEqual([code, err], [0, ''])
  assert.equal(read(cwd, 'turtle.config.ts'), template('turtle.config.ts'))
  assert.equal(read(cwd, 'interrupts.ts'), template('interrupts.ts'))
  assert.equal(read(cwd, 'cases/EXAMPLE-001.md'), template('EXAMPLE-001.md'))
  assert.ok(existsSync(join(cwd, 'tests')) && existsSync(join(cwd, 'scenarios')))
  assert.equal(read(cwd, '.gitignore'), '.turtle/\nruns/\nnode_modules/\n')
  // No agent's files without --claude or --codex
  for (const path of ['.claude', '.agents', '.codex', 'AGENTS.md']) {
    assert.equal(existsSync(join(cwd, path)), false, path)
  }
  const lines = out.trimEnd().split('\n')
  assert.deepEqual(lines.slice(0, -1), [
    'created turtle.config.ts',
    'created interrupts.ts',
    'created cases/EXAMPLE-001.md',
    'created tests/',
    'created scenarios/',
    'created .gitignore',
  ])
  assert.match(lines.at(-1)!, /turtle\.config\.ts.*then run npx turtle doctor$/)
})

test('--json: what init created, added to and skipped', async () => {
  const cwd = empty()
  writeFileSync(join(cwd, '.gitignore'), 'node_modules/\n')
  writeFileSync(join(cwd, 'interrupts.ts'), 'mine\n')

  const { code, out } = await turtle(cwd, 'init', '--json')

  assert.equal(code, 0)
  const { ok, data } = JSON.parse(out)
  assert.equal(ok, true)
  assert.deepEqual(data, {
    created: ['turtle.config.ts', 'cases/EXAMPLE-001.md', 'tests/', 'scenarios/'],
    appended: ['.gitignore'],
    skipped: ['interrupts.ts'],
    upgraded: [],
  })
})

test('a file or directory there already stays as it is, and init says it skipped it', async () => {
  const cwd = empty()
  writeFileSync(join(cwd, 'turtle.config.ts'), 'mine\n')
  mkdirSync(join(cwd, 'cases'))
  writeFileSync(join(cwd, 'cases', 'EXAMPLE-001.md'), 'mine too\n')
  mkdirSync(join(cwd, 'tests'))
  writeFileSync(join(cwd, 'tests', 'A-001.test.ts'), 'a test\n')

  const { code, out } = await turtle(cwd, 'init')

  assert.equal(code, 0)
  assert.equal(read(cwd, 'turtle.config.ts'), 'mine\n')
  assert.equal(read(cwd, 'cases/EXAMPLE-001.md'), 'mine too\n')
  assert.equal(read(cwd, 'tests/A-001.test.ts'), 'a test\n')
  assert.equal(read(cwd, 'interrupts.ts'), template('interrupts.ts'))
  assert.match(out, /^skipped turtle\.config\.ts: it exists, and init overwrites nothing$/m)
  assert.match(out, /^skipped cases\/EXAMPLE-001\.md: /m)
  assert.match(out, /^skipped tests\/: /m)
  assert.match(out, /^created interrupts\.ts$/m)
})

test('.gitignore and AGENTS.md get the lines they lack, at their end after a blank line, and once', async () => {
  const cwd = empty()
  // Without a newline at its end
  writeFileSync(join(cwd, '.gitignore'), 'node_modules/\n.turtle/')
  writeFileSync(join(cwd, 'AGENTS.md'), '# Agents\n\nBe brief.\n')

  const first = await turtle(cwd, 'init', '--codex')

  assert.equal(first.code, 0)
  assert.equal(read(cwd, '.gitignore'), 'node_modules/\n.turtle/\n\nruns/\n')
  assert.equal(read(cwd, 'AGENTS.md'), `# Agents\n\nBe brief.\n\n${POINTER}\n`)
  assert.match(first.out, /^added to \.gitignore: runs\/$/m)
  assert.match(first.out, /^added to AGENTS\.md: /m)

  const again = await turtle(cwd, 'init', '--codex')

  assert.equal(again.code, 0)
  assert.equal(read(cwd, '.gitignore'), 'node_modules/\n.turtle/\n\nruns/\n')
  assert.equal(read(cwd, 'AGENTS.md'), `# Agents\n\nBe brief.\n\n${POINTER}\n`)
  assert.match(
    again.out,
    /^skipped \.gitignore: it has \.turtle\/, runs\/, node_modules\/ already$/m,
  )
  assert.match(again.out, /^skipped AGENTS\.md: it has the line already$/m)
})

test('--local: .gitignore is *, the whole project out of git; added at the end of one there already, its lines kept, and once', async () => {
  const cwd = empty()

  const { code, out } = await turtle(cwd, 'init', '--local')

  assert.equal(code, 0)
  assert.equal(read(cwd, '.gitignore'), '*\n')
  assert.match(out, /^created \.gitignore$/m)

  const kept = empty()
  writeFileSync(join(kept, '.gitignore'), '.turtle/\nmine/\n')

  const first = await turtle(kept, 'init', '--local')
  const again = await turtle(kept, 'init', '--local')

  assert.deepEqual([first.code, again.code], [0, 0])
  assert.equal(read(kept, '.gitignore'), '.turtle/\nmine/\n\n*\n')
  assert.match(first.out, /^added to \.gitignore: \*$/m)
  assert.match(again.out, /^skipped \.gitignore: it has \* already$/m)
})

test("in a subdirectory of a git repository, git sees none of a project's snapshots, sessions, runs or node_modules; with --local, nothing of it at all; the repository's own .gitignore as it was", async () => {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' })
  for (const local of [false, true]) {
    const repo = empty()
    git(repo, 'init', '-q')
    writeFileSync(join(repo, '.gitignore'), 'build/\n')
    const cwd = join(repo, 'turtle')
    mkdirSync(cwd)

    assert.equal((await turtle(cwd, 'init', ...(local ? ['--local'] : []))).code, 0)
    for (const path of [
      '.turtle/snapshots/x.tar',
      '.turtle/sessions/s/session.json',
      'runs/r/run.json',
      'node_modules/turtle-use/package.json',
    ]) {
      mkdirSync(dirname(join(cwd, path)), { recursive: true })
      writeFileSync(join(cwd, path), '{}\n')
    }

    const listed = git(repo, 'status', '--porcelain', '--untracked-files=all')
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => line.slice(3))
    assert.equal(read(repo, '.gitignore'), 'build/\n', String(local))
    if (local) assert.deepEqual(listed, ['.gitignore'])
    else {
      assert.ok(listed.includes('turtle/turtle.config.ts'), listed.join(' '))
      assert.ok(listed.includes('turtle/cases/EXAMPLE-001.md'), listed.join(' '))
      assert.deepEqual(
        listed.filter((path) => /\/(\.turtle|runs|node_modules)\//.test(path)),
        [],
      )
    }
  }
})

test("--claude: a short Skill in .claude/skills/turtle, its trigger and one line that sends the agent to turtle's guide", async () => {
  const cwd = empty()

  const { code, out } = await turtle(cwd, 'init', '--claude')

  assert.equal(code, 0)
  const skill = read(cwd, '.claude/skills/turtle/SKILL.md')
  assert.equal(skill, template('SKILL.md'))
  const [, front, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(skill) ?? []
  assert.match(front ?? '', /^name: turtle$/m)
  assert.match(
    front ?? '',
    /^description: Test an App with turtle against .*cases\/<id>\.md.*verify an intent.*write the intents/m,
  )
  assert.match(front ?? '', /^version: \d+\.\d+\.\d+(-[\w.]+)?$/m)
  // A pointer, not a copy of the guide (spec, revision 7)
  assert.equal(
    body?.trim(),
    'In the directory that holds `turtle.config.ts`, run `npx turtle agents` first, and follow the ' +
      'guide it prints.',
  )
  assert.match(out, /^created \.claude\/skills\/turtle\/SKILL\.md$/m)
  for (const path of ['.agents', '.codex', 'AGENTS.md']) {
    assert.equal(existsSync(join(cwd, path)), false, path)
  }
})

test("--codex: the same Skill in .agents/skills, the line in AGENTS.md, and mobilecli's permission profile in .codex/config.toml, which Codex reads in a project it trusts", async () => {
  const cwd = empty()

  const { code, out } = await turtle(cwd, 'init', '--codex')

  assert.equal(code, 0)
  assert.equal(read(cwd, '.agents/skills/turtle/SKILL.md'), template('SKILL.md'))
  assert.equal(read(cwd, 'AGENTS.md'), `${POINTER}\n`)
  // The profile T11b runs Codex with: the workspace, the network, and ~/.mobilecli to write; and
  // ~/.config/turtle, where turtle keeps which devices trust tunnel's CA (ca-management)
  const config = read(cwd, '.codex/config.toml')
  assert.match(config, /^default_permissions = "turtle"$/m)
  assert.match(config, /^\[permissions\.turtle\]\nextends = ":workspace"$/m)
  assert.match(config, /^\[permissions\.turtle\.network\]\nenabled = true$/m)
  assert.match(
    config,
    /^\[permissions\.turtle\.filesystem\]\n"~\/\.mobilecli" = "write"\n"~\/\.config\/turtle" = "write"$/m,
  )
  assert.match(out, /^created \.agents\/skills\/turtle\/SKILL\.md$/m)
  assert.match(out, /^created AGENTS\.md$/m)
  assert.match(out, /^created \.codex\/config\.toml$/m)
  assert.match(out, /only in a project it trusts/)
  assert.equal(existsSync(join(cwd, '.claude')), false)
})

test("--claude and --codex write that agent's judge and executor into turtle.config.ts, in place of the commented ones, and the config loads with them; without either they stay commented", async () => {
  for (const [flag, program] of [
    ['--claude', 'claude'],
    ['--codex', 'codex'],
  ] as const) {
    const cwd = empty()
    writeFileSync(join(cwd, 'package.json'), '{ "type": "module" }\n')
    mkdirSync(join(cwd, 'node_modules'), { recursive: true })
    symlinkSync(join(import.meta.dirname, '..'), join(cwd, 'node_modules', 'turtle-use'))
    assert.equal((await turtle(cwd, 'init', flag)).code, 0)

    const config = read(cwd, 'turtle.config.ts')
    assert.ok(config.includes(template(`ai-${program}.txt`)), flag)
    assert.doesNotMatch(config, /\/\/ judge: \{/)
    const { judge, executor } = (await loadConfig(cwd)).metadata.turtle
    assert.deepEqual([judge?.command[0], executor?.command[0]], [program, program], flag)
    assert.deepEqual(judge?.env, { ANTHROPIC_API_KEY: null, OPENAI_API_KEY: null })
    // Codex's executor has the profile .codex/config.toml has, given on its command line: each
    // directory that file lets turtle write, ~/.config/turtle with ~/.mobilecli
    if (program === 'codex') {
      const [, paths = ''] =
        /^\[permissions\.turtle\.filesystem\]\n((?:".*" = "write"\n)+)/m.exec(
          template('codex-config.toml'),
        ) ?? []
      const inline = paths.trim().split('\n').join(',').replaceAll(' = ', '=')
      assert.equal(inline, '"~/.mobilecli"="write","~/.config/turtle"="write"')
      assert.ok(executor?.command.includes(`permissions.turtle.filesystem={${inline}}`), flag)
    }
  }
  const plain = template('turtle.config.ts')
  const commented = template('ai-claude.txt')
    .split('\n')
    .slice(3)
    .filter((line) => line !== '')
    .map((line) => `  // ${line.slice(2)}`)
  assert.ok(plain.includes(commented.join('\n')))
})

/** A directory where turtle.config.ts loads: "type": "module", and this turtle as turtle-use */
function loadable() {
  const cwd = empty()
  writeFileSync(join(cwd, 'package.json'), '{ "type": "module" }\n')
  mkdirSync(join(cwd, 'node_modules'), { recursive: true })
  symlinkSync(join(import.meta.dirname, '..'), join(cwd, 'node_modules', 'turtle-use'))
  return cwd
}

/** What lint finds in the example case init wrote, against the projects of the config it wrote */
const lintExample = (cwd: string, config: LoadedConfig) =>
  lintCase(read(cwd, 'cases/EXAMPLE-001.md'), {
    name: 'EXAMPLE-001',
    projects: config.projects.map(({ name }) => name),
    withoutLocale: [],
    root: cwd,
  })

test("--bundle-id, --device-name and --locale go into the config's project, which loads with them and matches that name alone, ( . / and $ in it too; the example case lints against it; the next step is doctor alone", async () => {
  const cwd = loadable()
  const name = 'Pixel 8 (API 35) a.b/c $&'

  const { code, out } = await turtle(
    cwd,
    'init',
    '--bundle-id',
    'com.example.app_two',
    '--device-name',
    name,
    '--locale',
    'en-US',
  )

  assert.equal(code, 0)
  const config = await loadConfig(cwd)
  const [project] = config.projects
  assert.equal(project?.name, 'android-emu')
  assert.equal(project?.use.bundleId, 'com.example.app_two')
  assert.equal(project?.use.deviceType, 'emulator')
  const pattern = project?.use.deviceName
  assert.ok(pattern?.test(name), String(pattern))
  for (const other of [`${name}1`, `x${name}`, name.replace('.', 'x'), 'Pixel 8']) {
    assert.equal(pattern?.test(other), false, other)
  }
  assert.equal(config.metadata.turtle.projects['android-emu']?.locale, 'en-US')
  assert.equal(read(cwd, 'cases/EXAMPLE-001.md'), template('EXAMPLE-001.md'))
  assert.deepEqual(lintExample(cwd, config), [])
  assert.equal(out.trimEnd().split('\n').at(-1), 'Next: run npx turtle doctor')
})

test("--device-id: the project is android-real with { type: 'real', id }, and the example case's devices follow it, which lints against it", async () => {
  const cwd = loadable()

  const { code } = await turtle(cwd, 'init', '--device-id', "device'1", '--bundle-id', 'a.b')

  assert.equal(code, 0)
  const config = await loadConfig(cwd)
  const [project] = config.projects
  assert.equal(project?.name, 'android-real')
  assert.deepEqual(
    [project?.use.deviceType, project?.use.deviceId, project?.use.deviceName],
    ['real', "device'1", undefined],
  )
  assert.match(read(cwd, 'cases/EXAMPLE-001.md'), /^devices: \[android-real\]$/m)
  assert.deepEqual(lintExample(cwd, config), [])
})

test("--device-id of an iOS simulator, a udid: the project is ios-sim, platform ios with { type: 'simulator', id }, its id in capitals as simctl gives it, the template's iOS project in place of its Android one, and the example case's devices follow it, which lints against it (ios-doctor-run-checks)", async () => {
  const cwd = loadable()
  const udid = '1A2B3C4D-0000-4000-8000-00000000000A'

  // As simctl writes it, in capitals, as mobilecli lists it, given in either
  const { code } = await turtle(
    cwd,
    'init',
    '--device-id',
    udid.toLowerCase(),
    '--bundle-id',
    'a.b-c',
  )

  assert.equal(code, 0)
  const config = await loadConfig(cwd)
  assert.deepEqual(
    config.projects.map(({ name, use }) => [name, use.platform, use.deviceType, use.deviceId]),
    [['ios-sim', 'ios', 'simulator', udid]],
  )
  assert.equal(config.projects[0]?.use.bundleId, 'a.b-c')
  assert.doesNotMatch(read(cwd, 'turtle.config.ts'), /android|launchActivity|\/\/ \{/)
  assert.match(read(cwd, 'cases/EXAMPLE-001.md'), /^devices: \[ios-sim\]$/m)
  assert.deepEqual(lintExample(cwd, config), [])
})

test('only --locale: that line alone changes, and the next step is still to change the project', async () => {
  const cwd = empty()

  const { code, out } = await turtle(cwd, 'init', '--locale', 'zh-Hans-CN')

  assert.equal(code, 0)
  assert.equal(
    read(cwd, 'turtle.config.ts'),
    template('turtle.config.ts').replace("locale: 'en',", "locale: 'zh-Hans-CN',"),
  )
  assert.match(out.trimEnd().split('\n').at(-1)!, /^Next: change the project/)
})

test('--device-name with --device-id, an empty one or one with a line break, an App id or language tag that is none, or any of them with --user: USAGE, and nothing written', async () => {
  for (const argv of [
    ['--device-name', 'A', '--device-id', 'B'],
    ['--device-name', ''],
    ['--device-id', ''],
    // Two lines of mobilecli devices, say: a line break ends the pattern or the string it goes in
    ['--device-name', 'Pixel A\nPixel B'],
    ['--device-name', 'Pixel A\u2028'],
    ['--device-id', 'device-1\r'],
    ['--bundle-id', 'app'],
    ['--bundle-id', 'com..app'],
    ['--bundle-id', "com.example.app'"],
    ['--locale', 'en_US'],
    ['--locale', ''],
    ['--user', '--claude', '--bundle-id', 'com.example.app'],
  ]) {
    const cwd = empty()
    const home = empty()

    const { code, err } = await turtleAt(cwd, home, 'init', ...argv)

    assert.equal(code, 2, argv.join(' '))
    assert.match(err, /^USAGE: /, argv.join(' '))
    assert.deepEqual([readdirSync(cwd), readdirSync(home)], [[], []], argv.join(' '))
  }
})

test('a config there already stays as it is, and init says which of the values it did not write', async () => {
  const cwd = empty()
  writeFileSync(join(cwd, 'turtle.config.ts'), 'mine\n')

  const { code, out } = await turtle(
    cwd,
    'init',
    '--bundle-id',
    'com.example.app',
    '--device-id',
    'A1',
  )

  assert.equal(code, 0)
  assert.equal(read(cwd, 'turtle.config.ts'), 'mine\n')
  assert.match(
    out,
    /^skipped turtle\.config\.ts: it exists, and init overwrites nothing: --bundle-id, --device-id not written$/m,
  )
  // The example case goes by the config there, not by the values it did not write
  assert.equal(read(cwd, 'cases/EXAMPLE-001.md'), template('EXAMPLE-001.md'))
  assert.match(out.trimEnd().split('\n').at(-1)!, /^Next: change the project/)
})

test('beside a package.json that says "type": "commonjs", as npm 11\'s npm init -y writes it, init says what loading turtle.config.ts will say, to set "type": "module", before the next step; and leaves package.json as it is', async () => {
  const cwd = empty()
  const pkg = '{\n  "name": "app",\n  "version": "1.0.0",\n  "type": "commonjs"\n}\n'
  writeFileSync(join(cwd, 'package.json'), pkg)

  const { code, out } = await turtle(cwd, 'init')

  assert.equal(code, 0)
  assert.equal(read(cwd, 'package.json'), pkg)
  const { hint } = await loadConfig(cwd).then(
    () => assert.fail('turtle.config.ts loaded'),
    (error: TurtleError) => error,
  )
  assert.match(hint ?? '', /set "type": "module"/)
  const lines = out.trimEnd().split('\n')
  assert.equal(lines.at(-2), hint)
  assert.match(lines.at(-1)!, /^Next: /)

  for (const other of ['{ "type": "module" }\n', '{ "private": true }\n', 'no JSON\n']) {
    const dir = empty()
    writeFileSync(join(dir, 'package.json'), other)

    const again = await turtle(dir, 'init')

    assert.equal(again.code, 0, other)
    assert.doesNotMatch(again.out, /commonjs/, other)
  }
})

test("the config's placeholders say what to change: the project's device and App, the language its cases are written in, launchActivity if need be, the interrupt registry; net is an example in a comment, and so are the registry's entries for Android's permission prompt, by the id of its button that turns it down, and iOS's alert, each its platform's", () => {
  const config = template('turtle.config.ts')

  assert.match(config, /^import \{ defineConfig \} from 'turtle-use'$/m)
  assert.match(config, /\/\/ .*device.*\n\s+device: \{ type: 'emulator', name: \/Pixel\/ \},/)
  assert.match(config, /\/\/ .*package name\n\s+bundleId: 'com\.example\.app',/)
  assert.match(config, /\/\/ The UI language the cases are written in: .*\n\s+locale: 'en',/)
  assert.match(config, /\/\/ Optional: .*\n\s+\/\/ launchActivity: /)
  assert.match(
    config,
    /\/\/ .*interrupt registry.*\n(?:\s+\/\/.*\n)*\s+interrupts: 'interrupts\.ts',/,
  )
  assert.match(
    config,
    /^\s+\/\/ net: \{ adminUrl: 'http:\/\/127\.0\.0\.1:8000', session: '[^']+' \},$/m,
  )

  const registry = template('interrupts.ts')
  assert.match(registry, /^import type \{ Interrupt \} from 'turtle-use'$/m)
  assert.match(registry, /^export const interrupts: Interrupt\[\] = \[\n(?:\s+\/\/.*\n)*\]\n$/m)
  // When to turn them on, then each platform's entry, which the other platform leaves be
  assert.match(registry, /^ {2}\/\/ .*platform keeps it off the other. Enable/m)
  assert.match(
    registry,
    /^ {2}\/\/ .*permission prompt.*\n {2}\/\/ \{\n {2}\/\/ {3}name: 'permission-prompt',\n {2}\/\/ {3}platform: 'android',\n {2}\/\/ {3}when: \(s\) => s\.getByTestId\('permission_deny_button'\),\n/m,
  )
  assert.match(
    registry,
    /^ {2}\/\/ .*permission alert.*\n {2}\/\/ \{\n {2}\/\/ {3}name: 'permission-alert',\n {2}\/\/ {3}platform: 'ios',\n {2}\/\/ {3}when: \(s\) => s\.getByRole\('alert'\),\n {2}\/\/ {3}handle: \(_, s\) => s\.getByText\('Don\u2019t Allow'\)\.tap\(\),\n/m,
  )
})

test("the example case passes lint against the config's project, with no warning either", () => {
  const [, project] = /name: '([^']+)',\n\s+platform:/.exec(template('turtle.config.ts')) ?? []

  assert.deepEqual(
    // As if the project named no locale, which it does: ui-copy, which lint gives only then,
    // included
    lintCase(template('EXAMPLE-001.md'), {
      name: 'EXAMPLE-001',
      projects: [project!],
      withoutLocale: [project!],
      root: empty(),
    }),
    [],
  )
})

test('the example case is in English, as everything else init writes is, and so are the results of a run of it (report-english)', () => {
  const example = template('EXAMPLE-001.md')
  assert.deepEqual(chineseIn(example), [])
  assert.equal(parseCase(example).language, 'en')
})

/** A turtle Skill of `version`, a pointer or the guide */
const skillOf = (kind: 'pointer' | 'guide', version?: string) => {
  const text = kind === 'pointer' ? template('SKILL.md') : guide
  return text.replace(/^version: .*\n/m, version === undefined ? '' : `version: ${version}\n`)
}
const guide = readFileSync(new URL('../assets/SKILL.md', import.meta.url), 'utf8')

test("init --claude upgrades the project's turtle Skill of an older version, or of none, and keeps its kind; one of this version, a newer one, a link, or a skill of another name it leaves be (iter-1)", async () => {
  const at = (cwd: string) => join(cwd, '.claude/skills/turtle/SKILL.md')
  const put = (text: string) => {
    const cwd = empty()
    mkdirSync(dirname(at(cwd)), { recursive: true })
    writeFileSync(at(cwd), text)
    return cwd
  }
  const old = put(skillOf('pointer'))
  const oldGuide = put(skillOf('guide', '0.0.1'))
  const same = put(template('SKILL.md'))
  const newer = put(skillOf('pointer', '99.0.0'))
  const other = put('---\nname: mine\n---\nmine\n')
  const linked = empty()
  mkdirSync(dirname(at(linked)), { recursive: true })
  symlinkSync(fileURLToPath(new URL('../assets/SKILL.md', import.meta.url)), at(linked))

  const outs = await Promise.all(
    [old, oldGuide, same, newer, other, linked].map(
      async (cwd) => (await turtle(cwd, 'init', '--claude')).out,
    ),
  )

  assert.equal(read(old, '.claude/skills/turtle/SKILL.md'), template('SKILL.md'))
  assert.match(outs[0]!, /^upgraded \.claude\/skills\/turtle\/SKILL\.md: no version → \d/m)
  assert.equal(read(oldGuide, '.claude/skills/turtle/SKILL.md'), guide)
  assert.match(outs[1]!, /^upgraded \.claude\/skills\/turtle\/SKILL\.md: 0\.0\.1 → /m)
  assert.match(outs[2]!, /^skipped \.claude\/skills\/turtle\/SKILL\.md: it is version .* already$/m)
  assert.match(outs[3]!, /^skipped .*: it is version 99\.0\.0, newer than this turtle's /m)
  assert.equal(read(newer, '.claude/skills/turtle/SKILL.md'), skillOf('pointer', '99.0.0'))
  assert.match(outs[4]!, /^skipped .*: its name is not turtle$/m)
  assert.match(outs[5]!, /^skipped .*: it links to .*assets\/SKILL\.md, which it follows$/m)
})

test("init --user --claude --codex puts the guide itself in the user's skills, for every repository, and upgrades an older one there, a pointer too; nothing of a project is written; --user alone is USAGE (iter-1)", async () => {
  const cwd = empty()
  const home = empty()
  mkdirSync(join(home, '.agents/skills/turtle'), { recursive: true })
  writeFileSync(join(home, '.agents/skills/turtle/SKILL.md'), skillOf('pointer'))

  const { code, out } = await turtleAt(cwd, home, 'init', '--user', '--claude', '--codex')
  const bare = await turtleAt(cwd, home, 'init', '--user')

  assert.equal(code, 0)
  assert.equal(readFileSync(join(home, '.claude/skills/turtle/SKILL.md'), 'utf8'), guide)
  assert.equal(readFileSync(join(home, '.agents/skills/turtle/SKILL.md'), 'utf8'), guide)
  assert.match(out, /^created ~\/\.claude\/skills\/turtle\/SKILL\.md$/m)
  assert.match(out, /^upgraded ~\/\.agents\/skills\/turtle\/SKILL\.md: no version → /m)
  assert.equal(existsSync(join(cwd, 'turtle.config.ts')), false)
  assert.equal(bare.code, 2)
  assert.match(bare.err, /^USAGE: init --user takes --claude, --codex or both/m)
})
