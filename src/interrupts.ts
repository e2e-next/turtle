// The App's interrupt registry, from the file turtle.config.ts names: the fixtures install it for a
// case, and a session for each call. A module of its own, so that a session loads it without
// Playwright's fixtures.
import { pathToFileURL } from 'node:url'
import type { Interrupt } from './engine/index.ts'
import { TurtleError } from './errors.ts'
import { willImport } from './load-config.ts'

/** The registry the file exports, and none without a file: on a device of `platform`, the entries
 *  of that platform and those of none. One that does not load is CONFIG_INVALID, with why: a
 *  session loads it as Node does, which strips its types and compiles nothing, where a run has
 *  Playwright's compiler */
export async function loadInterrupts(
  file: string | undefined,
  platform?: 'android' | 'ios',
): Promise<readonly Interrupt[]> {
  if (file === undefined) return []
  let loaded: { interrupts?: unknown }
  willImport(file)
  try {
    loaded = await import(pathToFileURL(file).href)
  } catch (error) {
    const message = `cannot load the interrupt registry ${file}: ${(error as Error).message}`
    throw new TurtleError('CONFIG_INVALID', message, {
      hint:
        'Node loads it with its types stripped and nothing more: import a type with import type ' +
        "(import type { Interrupt } from 'turtle-use'), write no enum (a union of strings does " +
        'the same), and check that interrupts in turtle.config.ts names the file, relative to it',
    })
  }
  const { interrupts } = loaded
  if (!Array.isArray(interrupts)) {
    throw new TurtleError('CONFIG_INVALID', `${file} exports no interrupts array`, {
      hint: 'export const interrupts: Interrupt[] = [ … ]',
    })
  }
  for (const entry of interrupts as Interrupt[]) {
    if (entry.platform === undefined || ['android', 'ios'].includes(entry.platform)) continue
    throw new TurtleError(
      'CONFIG_INVALID',
      `interrupt ${entry.name} in ${file} has platform ${String(entry.platform)}`,
      { hint: "An interrupt's platform is 'android' or 'ios', or none for both" },
    )
  }
  return (interrupts as Interrupt[]).filter(
    (entry) => platform === undefined || (entry.platform ?? platform) === platform,
  )
}
