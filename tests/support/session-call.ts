// One CLI call in a process of its own, as each turtle command is, on the fake phone of the session
// tests: it shows tests/fixtures/trees/conversations.json. argv: the project directory, then the command
// line. It prints its exit code and the packages the process loaded, as JSON: what the call costs
// before it reaches the device.
import { registerHooks } from 'node:module'

const loaded = new Set<string>()
// First, so that it sees every module the call loads
registerHooks({
  load(url, context, nextLoad) {
    loaded.add(url)
    return nextLoad(url, context)
  },
})

const { readFileSync } = await import('node:fs')
const { Writable } = await import('node:stream')
const { main } = await import('../../src/cli.ts')
const { FakeDriver } = await import('./fake-driver.ts')
const { fakeAdb } = await import('./fake-adb.ts')

const [cwd, ...argv] = process.argv.slice(2)
const tree = JSON.parse(
  readFileSync(new URL('../fixtures/trees/conversations.json', import.meta.url), 'utf8'),
)
const drop = () => new Writable({ write: (_chunk, _encoding, done) => done() })
const code = await main(
  argv,
  { stdout: drop(), stderr: drop() },
  {
    cwd: cwd!,
    adb: fakeAdb().adb,
    driver: () => new FakeDriver(tree) as never,
    server: { ensure: async () => 50_123, stop: async () => 'stopped' as const },
    launch: () => 0,
  },
)
const packages = [...loaded].flatMap(
  (url) => /\/node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(url)?.[1] ?? [],
)
process.stdout.write(`${JSON.stringify({ code, packages: [...new Set(packages)].sort() })}\n`)
