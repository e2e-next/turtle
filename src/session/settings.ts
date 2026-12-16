// Device settings changed in the middle of a session (settings-mid-case), by turtle settings: set
// over those it opened with, kept by the session outside the device, and in session.json as
// `changed`, apart from `settings`, what it opened with, which the device goes back to first as
// the session closes.
import type { Adb } from '../engine/android.ts'
import type { Exec } from '../engine/ios-app.ts'
import {
  applyIosSettings,
  applySettings,
  heldFirst,
  iosLaunchEnvironment,
  restoreIosSettings,
  restoreSettings,
  setOnIos,
  type Settings,
} from '../settings.ts'
import { findSession, saveSession, type Session } from './state.ts'

/** Where the session is, and what reaches its device */
export interface Reach {
  cwd: string
  adb: Adb
  exec: Exec
}

/** As session.json is now: another call, or a run in the session, may have changed it meanwhile */
const now = (cwd: string, id: string) => findSession(cwd, id, { closed: true })

/** The session with its App's next launch on a simulator in the zone it is set to now: TZ alone, as
 *  the environment has others' names too */
function launchIn(session: Session): Session {
  if (session.device.platform !== 'ios') return session
  const { TZ: _, ...others } = session.app.launchEnvironment ?? {}
  const set = { ...session.settings?.applied, ...session.changed?.applied }
  const launchEnvironment = { ...others, ...iosLaunchEnvironment(set) }
  const none = Object.keys(launchEnvironment).length === 0
  return {
    ...session,
    app: { ...session.app, launchEnvironment: none ? undefined : launchEnvironment },
  }
}

/** Sets the settings on the session's device, over those it has: the session, as saved with them */
export async function setInSession(
  id: string,
  settings: Settings,
  { cwd, adb, exec }: Reach,
): Promise<Session> {
  const { device } = now(cwd, id)
  const ios = device.platform === 'ios'
  const keeping = { id: device.id, by: { session: id, cwd }, more: true as const }
  const held = ios
    ? await applyIosSettings(exec, device.id, settings, keeping)
    : await applySettings(adb, device.serial!, settings, keeping)
  const session = now(cwd, id)
  const changed = {
    applied: { ...session.changed?.applied, ...(ios ? setOnIos(settings) : settings) },
    previous: heldFirst(session.changed?.previous ?? {}, held),
  }
  const saved = launchIn({ ...session, changed })
  saveSession(cwd, saved)
  return saved
}

/** Puts back what the session changed since it opened, and nothing else: the session, as saved
 *  without it. What it opened with stays, on the device and kept */
export async function restoreChanged(id: string, { cwd, adb, exec }: Reach): Promise<Session> {
  const { device, changed, settings: rest } = now(cwd, id)
  if (changed === undefined) return now(cwd, id)
  const kept = { id: device.id, by: { session: id, cwd }, ...(rest && { rest }) }
  if (device.platform === 'ios') {
    await restoreIosSettings(exec, device.id, changed.previous, kept)
  } else await restoreSettings(adb, device.serial!, changed.previous, kept)
  const { changed: _, ...session } = now(cwd, id)
  const saved = launchIn(session)
  saveSession(cwd, saved)
  return saved
}
