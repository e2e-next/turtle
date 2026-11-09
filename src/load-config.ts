// turtle.config.ts outside a run, for the commands that read it. Node strips its types, by default
// since 22.18, and what it exports is what turtle's defineConfig returned: the Playwright config,
// with turtle's own fields in metadata.turtle.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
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

/** The turtle.config.ts in `dir`. Loading it runs it, which loads Mobilewright: the commands that
 *  need no config never call this */
export async function loadConfig(dir: string): Promise<LoadedConfig> {
  const file = join(dir, 'turtle.config.ts')
  if (!existsSync(file)) {
    throw new TurtleError('CONFIG_INVALID', `no turtle.config.ts in ${dir}`, {
      hint: 'Run turtle in the directory of turtle.config.ts',
    })
  }
  const { default: config } = (await import(pathToFileURL(file).href)) as { default: LoadedConfig }
  return config
}
