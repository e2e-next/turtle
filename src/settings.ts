// Device settings (iter-1): what a case md or an intent asks of the device besides the App, by a
// name that says what it is rather than by a platform's key, so that an md Android and iOS share
// keeps it, and lint knows each one. Set before the App starts, put back as they were after: a run
// for each case, a session as it closes. animations alone so far: Android's three animation
// scales, which its accessibility setting "Remove animations" turns to 0 together.
import type { Adb } from './engine/android.ts'

/** A setting's values, and Android's keys and what each value writes to them */
interface Setting {
  values: Record<string, string>
  android: { namespace: 'global' | 'secure' | 'system'; keys: string[] }
}

export const SETTINGS: Record<string, Setting> = {
  animations: {
    values: { off: '0', on: '1' },
    android: {
      namespace: 'global',
      keys: ['animator_duration_scale', 'transition_animation_scale', 'window_animation_scale'],
    },
  },
}

/** The settings asked for, by name: `{ animations: 'off' }` */
export type Settings = Record<string, string>

/** What each key held before the settings were set, `global/animator_duration_scale` say: null for
 *  a key that had no value, which the device reads as its default */
export type Previous = Record<string, string | null>

/** What is wrong with a `settings:` of the front matter */
export type SettingsProblem =
  | { kind: 'map' }
  | { kind: 'name'; name: string; known: string[] }
  | { kind: 'value'; name: string; given: string; values: string[] }

/** What is wrong with a `settings:` of the front matter: not a map, a name turtle does not know, a
 *  value the setting does not take. None for a right one */
export function settingsProblems(value: unknown): SettingsProblem[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return [{ kind: 'map' }]
  return Object.entries(value).flatMap(([name, given]): SettingsProblem[] => {
    const setting = SETTINGS[name]
    if (setting === undefined) return [{ kind: 'name', name, known: Object.keys(SETTINGS) }]
    const values = Object.keys(setting.values)
    return values.includes(String(given))
      ? []
      : [{ kind: 'value', name, given: String(given), values }]
  })
}

/** A problem as English says it, for the errors outside lint */
export function settingsMessage(problem: SettingsProblem): string {
  switch (problem.kind) {
    case 'map':
      return "settings is a map of a setting's name to its value, as animations: off"
    case 'name':
      return `no setting ${problem.name}: turtle knows ${problem.known.join(', ')}`
    case 'value':
      return `${problem.name} takes ${problem.values.join(' or ')}, not ${problem.given}`
  }
}

const shell = (adb: Adb, serial: string, ...command: string[]) =>
  adb(['-s', serial, 'shell', ...command]).then((out) => String(out).trim())

/** Each Android key a setting writes, `namespace/key`, and the value it writes there */
function writes(settings: Settings): [string, string][] {
  return Object.entries(settings).flatMap(([name, value]) => {
    const { values, android } = SETTINGS[name]!
    return android.keys.map((key): [string, string] => [
      `${android.namespace}/${key}`,
      values[value]!,
    ])
  })
}

/** Sets the settings on the device, each key read first: what the keys held, for restoreSettings */
export async function applySettings(
  adb: Adb,
  serial: string,
  settings: Settings,
): Promise<Previous> {
  const previous: Previous = {}
  try {
    for (const [at, value] of writes(settings)) {
      const [namespace, key] = at.split('/') as [string, string]
      const was = await shell(adb, serial, 'settings', 'get', namespace, key)
      previous[at] = was === 'null' ? null : was
      await shell(adb, serial, 'settings', 'put', namespace, key, value)
    }
  } catch (error) {
    // The keys set so far go back before the failure is said (review 4): the device may not take
    // that either, which leaves the failure as it was
    await restoreSettings(adb, serial, previous).catch(() => {})
    throw error
  }
  return previous
}

/** Puts the keys back as they were: a key that had no value loses the one set */
export async function restoreSettings(adb: Adb, serial: string, previous: Previous): Promise<void> {
  for (const [at, was] of Object.entries(previous)) {
    const [namespace, key] = at.split('/') as [string, string]
    if (was === null) await shell(adb, serial, 'settings', 'delete', namespace, key)
    else await shell(adb, serial, 'settings', 'put', namespace, key, was)
  }
}

/** Whether any of the animation scales is 0: a run or a session stopped before it put them back */
export async function animationsOff(adb: Adb, serial: string): Promise<boolean> {
  const { namespace, keys } = SETTINGS.animations!.android
  for (const key of keys) {
    if ((await shell(adb, serial, 'settings', 'get', namespace, key)) === '0') return true
  }
  return false
}
