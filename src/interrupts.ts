// The App's interrupt registry, from the file turtle.config.ts names: the fixtures install it for a
// case, and a session for each call. A module of its own, so that a session loads it without
// Playwright's fixtures.
import { pathToFileURL } from 'node:url'
import type { Interrupt } from './engine/index.ts'
import { TurtleError } from './errors.ts'

/** The registry the file exports, and none without a file */
export async function loadInterrupts(file: string | undefined): Promise<readonly Interrupt[]> {
  if (file === undefined) return []
  const { interrupts } = (await import(pathToFileURL(file).href)) as { interrupts?: unknown }
  if (!Array.isArray(interrupts)) {
    throw new TurtleError('CONFIG_INVALID', `${file} exports no interrupts array`, {
      hint: 'export const interrupts: Interrupt[] = [ … ]',
    })
  }
  return interrupts
}
