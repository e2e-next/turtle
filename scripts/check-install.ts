// Checks that the package works once packed and installed:
//
//   npm run check-install
//
// It builds and packs the package, and installs the tarball into a throwaway directory, the way a
// user gets it. There the installed turtle --version has to print this version, turtle agents the
// guide in assets/SKILL.md as it is, turtle init --claude has to start a project, and turtle lint
// has to find no error in the example case init wrote, which loads the config init wrote, through
// the installed package. It prints a line for each check, exits 1 if one fails, and removes the
// throwaway directory either way. It needs the network to fetch the dependencies.
//
// POSIX only: npx runs the installed turtle through its shebang.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
  const turtle = (...words: string[]) =>
    spawnSync('npx', ['--no', '--', 'turtle', ...words], {
      cwd: project,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    })

  const said = turtle('--version')
  if (said.status === 0 && said.stdout === `${version}\n`) {
    pass(`npx turtle --version printed ${version}`)
  } else {
    fail(`npx turtle --version printed ${JSON.stringify(said.stdout)} and exited ${said.status}`)
  }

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
} finally {
  rmSync(tmp, { recursive: true, force: true })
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
