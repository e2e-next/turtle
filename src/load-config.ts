// turtle.config.ts outside a run, for the commands that read it. Node strips its types, by default
// since 22.18, and what it exports is what turtle's defineConfig returned: the Playwright config,
// with turtle's own fields in metadata.turtle.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { TurtleMetadata } from './config.ts'
import { TurtleError } from './errors.ts'

/** What defineConfig returns, as far as the commands read it */
export interface LoadedConfig {
  /** Where the case files are, at any depth */
  testDir: string
  metadata: { turtle: TurtleMetadata }
  projects: {
    name: string
    use: {
      platform: 'android' | 'ios'
      bundleId: string
      deviceType?: 'emulator' | 'simulator' | 'real'
      deviceName?: RegExp
      deviceId?: string
    }
  }[]
}

/** What Node said, and where it stopped when it says: a syntax error's stack starts with the file
 *  and the line */
function why(error: Error): string {
  const [, url, line] = /^(file:\/\/\S+):(\d+)\n/.exec(error.stack ?? '') ?? []
  return url === undefined ? error.message : `${error.message}, at ${fileURLToPath(url)}:${line}`
}

/** How to write a turtle.config.ts that Node loads */
const LOADABLE =
  'Node loads it with its types stripped and nothing more: write no enum (a union of strings ' +
  'does the same), import a type with import type, and install turtle-use beside it ' +
  '(npm i -D turtle-use)'

/** The turtle.config.ts in `dir`. Loading it runs it, which loads Mobilewright: the commands that
 *  need no config never call this. One written wrong is CONFIG_INVALID, which says how */
export async function loadConfig(dir: string): Promise<LoadedConfig> {
  const file = join(dir, 'turtle.config.ts')
  if (!existsSync(file)) {
    throw new TurtleError('CONFIG_INVALID', `no turtle.config.ts in ${dir}`, {
      hint: 'Run turtle in the directory of turtle.config.ts',
    })
  }
  let exported: { default?: Partial<LoadedConfig> | null }
  try {
    exported = await import(pathToFileURL(file).href)
  } catch (error) {
    // What turtle's defineConfig refuses, it says in turtle's words already
    if (error instanceof TurtleError) throw error
    const message = `cannot load turtle.config.ts: ${why(error as Error)}`
    throw new TurtleError('CONFIG_INVALID', message, { hint: LOADABLE })
  }
  const config = exported.default
  if (config === undefined) {
    throw new TurtleError('CONFIG_INVALID', 'turtle.config.ts has no default export', {
      hint: "export default defineConfig({ … }), with defineConfig from 'turtle-use'",
    })
  }
  if (typeof config?.metadata?.turtle !== 'object') {
    throw new TurtleError(
      'CONFIG_INVALID',
      "turtle.config.ts exports a config that turtle's defineConfig did not make",
      {
        hint:
          "import { defineConfig } from 'turtle-use', not Mobilewright's or Playwright's: turtle's " +
          'checks its own fields and keeps them for the commands',
      },
    )
  }
  return config as LoadedConfig
}
