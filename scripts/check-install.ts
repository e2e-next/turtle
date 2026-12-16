// Checks that the package works once packed and installed:
//
//   npm run check-install
//
// It builds and packs the package, and installs the tarball into a throwaway directory, as a user
// gets it from npm. There the installed turtle --version has to print this version, the project has to
// have a tunnel of 3.3 or later of its own, the tunnel-use that comes with turtle, the library that
// gives an App on an iOS simulator its proxy has to be made from the source in the package, on a Mac
// with Xcode, turtle agents the guide in assets/SKILL.md as it is, turtle init --claude has to start a project, and turtle lint
// has to find no error in the example case init wrote, which loads the config init wrote, through
// the installed package; so has init --device-id with an iOS simulator's udid, whose config has to
// have the project ios-sim alone. Then, in a git repository of an App's, whose root has a
// package.json and a .gitignore of its own, the guide's commands that start a project in turtle/,
// as the guide has them but for doctor: the root has to stay as it was, turtle/ alone new, the installed turtle-use
// a copy rather than a link, and lint has to pass there; with --local, git has to see nothing of
// it (app-repo-layout). It prints a line for each check, exits 1 if one fails, and removes the
// throwaway directory either way. It needs the network to fetch the dependencies.
//
// POSIX only: npx runs the installed turtle through its shebang.
import { execFileSync, type SpawnSyncReturns, spawnSync } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
  version: string
}
const GUIDE = readFileSync(join(ROOT, 'assets', 'SKILL.md'), 'utf8')

/** What init --claude writes, of what the checks after it use */
const INITIALIZED = [
  'turtle.config.ts',
  'interrupts.ts',
  'cases/EXAMPLE-001.md',
  '.claude/skills/turtle/SKILL.md',
]

const tmp = mkdtempSync(join(tmpdir(), 'turtle-check-install-'))
try {
  execFileSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'inherit' })
  // Packed into tmp, so that no .tgz is left in the repository, and without running prepack: it
  // would build again what was built just above, and what it prints on stdout would come ahead of
  // the --json result
  const packed = execFileSync(
    'npm',
    ['pack', '--json', '--ignore-scripts', '--pack-destination', tmp],
    { cwd: ROOT, encoding: 'utf8' },
  )
  const tarball: { filename: string; files: { path: string }[] } = JSON.parse(packed)[0]
  console.log(`📦 ${tarball.filename}: ${tarball.files.length} files`)

  // A package.json of its own, or npm would install into whatever project it found above
  const project = join(tmp, 'project')
  mkdirSync(project)
  writeFileSync(join(project, 'package.json'), '{"private": true}\n')
  const args = ['install', '--no-audit', '--no-fund', '--no-package-lock']
  execFileSync('npm', [...args, join(tmp, tarball.filename)], { cwd: project, stdio: 'inherit' })

  // --no: should the install have left no turtle behind, npx would otherwise fetch the package of
  // that name, which is not this one. With it, npx takes an option after the command for its own,
  // --version included, but for those after --
  const turtleIn = (cwd: string, ...words: string[]) =>
    spawnSync('npx', ['--no', '--', 'turtle', ...words], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    })
  const turtle = (...words: string[]) => turtleIn(project, ...words)

  const said = turtle('--version')
  if (said.status === 0 && said.stdout === `${version}\n`) {
    pass(`npx turtle --version printed ${version}`)
  } else {
    fail(`npx turtle --version printed ${JSON.stringify(said.stdout)} and exited ${said.status}`)
  }

  // tunnel comes with turtle: a project that installs turtle has the tunnel command of its own, of
  // a version that opens an instance for each device (per-device-tunnel). Its own, not npx's: npx
  // runs a tunnel on the PATH, a global one of any version, where the project has none
  const tunnel = spawnSync(join(project, 'node_modules', '.bin', 'tunnel'), ['--version'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const [major = 0, minor = 0] = (/^tunnel (\d+)\.(\d+)\./.exec(tunnel.stdout ?? '') ?? [])
    .slice(1)
    .map(Number)
  if (tunnel.status === 0 && (major > 3 || (major === 3 && minor >= 3))) {
    pass(`the project's own tunnel, which came with turtle, printed ${tunnel.stdout.trim()}`)
  } else {
    fail(
      `the project has no tunnel 3.3 or later of its own: node_modules/.bin/tunnel --version ` +
        `printed ${JSON.stringify((tunnel.stdout ?? '').trim())} and exited ${tunnel.status}`,
    )
  }

  simulatorLibrary(project)

  const agents = turtle('agents')
  if (agents.status === 0 && agents.stdout === GUIDE) {
    pass('npx turtle agents printed assets/SKILL.md as it is')
  } else {
    const first = JSON.stringify(agents.stdout.split('\n')[0])
    fail(`npx turtle agents printed ${first} first and exited ${agents.status}, not the guide`)
  }

  const init = turtle('init', '--claude')
  const missing = INITIALIZED.filter((path) => !existsSync(join(project, path)))
  if (init.status === 0 && missing.length === 0) {
    pass(`npx turtle init --claude wrote ${INITIALIZED.join(', ')}`)
  } else {
    fail(`npx turtle init --claude exited ${init.status}, without ${missing.join(', ')}`)
  }

  const lint = turtle('lint')
  const summary = lint.stdout.trimEnd().split('\n').at(-1) ?? ''
  if (lint.status === 0 && /\b0 errors\b/.test(summary)) {
    pass(`npx turtle lint on the example case: ${summary}`)
  } else {
    fail(`npx turtle lint exited ${lint.status}: ${lint.stdout.trimEnd()}`)
  }

  initSimulator(project, turtleIn)

  for (const local of [false, true]) inAppRepository(join(tmp, tarball.filename), local, turtleIn)
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

/** The library an App on an iOS simulator loads, made by the installed turtle as a run's first use
 *  of it does, from the source the package carries: in a directory of the project's, not the
 *  user's. Elsewhere than on a Mac, that the source is there */
function simulatorLibrary(project: string): void {
  const installed = join(project, 'node_modules', 'turtle-use')
  if (process.platform !== 'darwin') {
    const source = 'assets/ios/turtle-proxy.m'
    if (existsSync(join(installed, source))) pass(`the package has ${source}`)
    else fail(`the package has no ${source}`)
    return
  }
  const at = (file: string) => JSON.stringify(join(installed, 'dist', 'engine', file))
  const script =
    `const { proxyLibrary } = await import(${at('ios-net.js')}); ` +
    `const { exec } = await import(${at('ios-app.js')}); ` +
    `console.log(await proxyLibrary(exec, ${JSON.stringify(join(project, 'library'))}))`
  const made = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    encoding: 'utf8',
  })
  const library = made.stdout.trim()
  if (made.status === 0 && existsSync(library)) {
    pass(`the installed turtle made ${basename(library)} for an App on an iOS simulator`)
  } else {
    fail(`the installed turtle made no library for an iOS simulator: ${made.stderr.trim()}`)
  }
}

/** turtle init --device-id with an iOS simulator's udid, in a directory of the project that installed
 *  turtle: the config it writes has the project ios-sim alone, on that simulator, and lint passes on
 *  the example case, which names it. init and lint read no device, so the udid is an invented one */
function initSimulator(
  project: string,
  turtleIn: (cwd: string, ...words: string[]) => SpawnSyncReturns<string>,
): void {
  const udid = '1A2B3C4D-0000-4000-8000-00000000000A'
  const cwd = join(project, 'ios')
  mkdirSync(cwd)
  const init = turtleIn(cwd, 'init', '--device-id', udid, '--bundle-id', 'com.example.app')
  const config = existsSync(join(cwd, 'turtle.config.ts'))
    ? readFileSync(join(cwd, 'turtle.config.ts'), 'utf8')
    : ''
  const example = existsSync(join(cwd, 'cases', 'EXAMPLE-001.md'))
    ? readFileSync(join(cwd, 'cases', 'EXAMPLE-001.md'), 'utf8')
    : ''
  const names = [...config.matchAll(/^ {6}name: '([^']*)',$/gm)].map(([, name]) => name)
  if (
    init.status === 0 &&
    names.join() === 'ios-sim' &&
    config.includes(`device: { type: 'simulator', id: '${udid}' },`) &&
    /^devices: \[ios-sim\]$/m.test(example)
  ) {
    pass(`npx turtle init --device-id <udid> wrote the project ios-sim alone, on that simulator`)
  } else {
    fail(
      `npx turtle init --device-id <udid> exited ${init.status}, its config's projects ` +
        `${JSON.stringify(names)}, not ios-sim alone on that simulator, or the example case not on it`,
    )
  }

  const lint = turtleIn(cwd, 'lint')
  const summary = lint.stdout.trimEnd().split('\n').at(-1) ?? ''
  if (lint.status === 0 && /\b0 errors\b/.test(summary)) {
    pass(`npx turtle lint on the example case of ios-sim: ${summary}`)
  } else {
    fail(`npx turtle lint of ios-sim exited ${lint.status}: ${lint.stdout.trimEnd()}`)
  }
}

/** The guide's commands that start a project in the App's repository, its placeholders filled in
 *  and doctor left out, which would look for the device */
function startCommands(tarball: string, local: boolean): string {
  const [, block = ''] = /```sh\n(mkdir turtle[\s\S]*?)```/.exec(GUIDE) ?? []
  const filled = block
    // The guide installs turtle-use from npm: the tarball stands in for the version to publish
    .replace(/^(npm i -D --save-exact) turtle-use$/m, `$1 ${tarball}`)
    .replace('<App id>', 'com.example.app')
    .replace("'<emulator name>'", "'Pixel 9 (API 35)'")
    .replace('[--local]', local ? '--local' : '')
    .replace(/^npx turtle doctor\n/m, '')
  if (/[<[]/.test(filled) || !filled.includes(`npm i -D --save-exact ${tarball}`)) {
    throw new Error(`the guide's commands are not what this script fills in:\n${block}`)
  }
  return filled
}

/** A git repository of an App's, its package.json and .gitignore committed, where the guide's
 *  commands start a project in turtle/: what they leave is the checks' */
function inAppRepository(
  tarball: string,
  local: boolean,
  turtleIn: (cwd: string, ...words: string[]) => SpawnSyncReturns<string>,
): void {
  const label = local ? 'with --local' : 'without --local'
  const repo = mkdtempSync(join(tmpdir(), 'turtle-check-install-app-'))
  try {
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' })
    const rootFiles = {
      'package.json': '{ "name": "app", "private": true, "type": "commonjs" }\n',
      '.gitignore': 'build/\n',
    }
    for (const [path, text] of Object.entries(rootFiles)) writeFileSync(join(repo, path), text)
    git('init', '-q')
    git('add', '.')
    git('-c', 'user.name=check', '-c', 'user.email=check@example.test', 'commit', '-q', '-m', 'app')

    execFileSync('sh', ['-e', '-c', startCommands(tarball, local)], { cwd: repo, stdio: 'inherit' })

    const project = join(repo, 'turtle')
    const changed = Object.entries(rootFiles)
      .filter(([path, text]) => readFileSync(join(repo, path), 'utf8') !== text)
      .map(([path]) => path)
    const status = git('status', '--porcelain', '--untracked-files=normal').trimEnd()
    const expected = local ? '' : '?? turtle/'
    if (changed.length === 0 && status === expected) {
      pass(
        `the guide's commands, ${label}: the root as it was, git status ${JSON.stringify(status)}`,
      )
    } else {
      fail(`the guide's commands, ${label}: ${changed.join(', ')} changed, git status ${status}`)
    }

    const installed = join(project, 'node_modules', 'turtle-use')
    if (existsSync(installed) && lstatSync(installed).isDirectory()) {
      pass(`${label}: turtle/node_modules/turtle-use is a directory, the tarball's copy`)
    } else {
      fail(`${label}: turtle/node_modules/turtle-use is no directory`)
    }

    const lint = turtleIn(project, 'lint')
    const summary = lint.stdout.trimEnd().split('\n').at(-1) ?? ''
    if (lint.status === 0 && /\b0 errors\b/.test(summary)) {
      pass(`${label}: npx turtle lint in turtle/: ${summary}`)
    } else {
      fail(`${label}: npx turtle lint in turtle/ exited ${lint.status}: ${lint.stdout.trimEnd()}`)
    }
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
}

function pass(line: string): void {
  console.log(`✅ ${line}`)
}

/** Prints the line and fails the run */
function fail(line: string): void {
  console.log(`❌ ${line}`)
  // Set rather than passed to process.exit(), which can cut off output still on its way down a pipe
  process.exitCode = 1
}
