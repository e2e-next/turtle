// Device settings changed in the middle of a session (settings-mid-case), by turtle settings and by
// the case of a run in it, run -s: set over those it opened with, kept by the session outside the
// device, and in session.json as `changed`, apart from `settings`, what it opened with. A run's case
// starts from what the session opened with and leaves that, as session close starts by putting it
// back.
import type { Adb } from '../engine/android.ts'
import { type Exec, withHours } from '../engine/ios-app.ts'
import { TurtleError } from '../errors.ts'
import {
  applyIosSettings,
  applySettings,
  type CaseDevice,
  type CaseSettings,
  caseSettings,
  heldFirst,
  type Holder,
  iosLaunchEnvironment,
  keptBy,
  needLocale,
  type Previous,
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

/** What the session changed since it opened, and what each place held before it did; undefined for
 *  nothing. A turtle stopped as it set a place may have kept it outside the device and not here yet:
 *  it held what the session opened with, or what it held before the session */
export function changedIn(session: Session, cwd: string): Session['changed'] {
  const { changed, settings: opened } = session
  const kept = keptBy(session.device.id, { session: session.id, cwd })
  const lost: Previous = {}
  for (const [at, { was, before }] of Object.entries(kept?.places ?? {})) {
    if (!Object.hasOwn(opened?.previous ?? {}, at)) lost[at] = was
    else if (before !== undefined) lost[at] = before
  }
  if (changed === undefined && Object.keys(lost).length === 0) return undefined
  return { applied: changed?.applied ?? {}, previous: heldFirst(changed?.previous ?? {}, lost) }
}

/** The session with its App's next launch on iOS in the zone it is set to now, TZ alone, as the
 *  environment has others' names too, and on a real iPhone with the hours it is set to */
function launchIn(session: Session): Session {
  if (session.device.platform !== 'ios') return session
  const { TZ: _, ...others } = session.app.launchEnvironment ?? {}
  const launchEnvironment = { ...others, ...iosLaunchEnvironment(appliedIn(session)) }
  const none = Object.keys(launchEnvironment).length === 0
  const { launchArguments } = session.app
  return {
    ...session,
    app: {
      ...session.app,
      launchEnvironment: none ? undefined : launchEnvironment,
      ...(isPhone(session) &&
        launchArguments && {
          launchArguments: withHours(launchArguments, appliedIn(session).timeFormat),
        }),
    },
  }
}

/** On a real iPhone, whose settings are all the App's own, at its launch (ios-real-device) */
const isPhone = ({ device }: Session) => device.platform === 'ios' && device.type !== 'simulator'

/** The settings the session's device has now: those it opened with, and those changed since */
const appliedIn = ({ settings, changed }: Session): Settings => ({
  ...settings?.applied,
  ...changed?.applied,
})

/** Sets the settings on the session's device, over those it has: the session, as saved with them */
export async function setInSession(
  id: string,
  settings: Settings,
  { cwd, adb, exec }: Reach,
): Promise<Session> {
  const session = now(cwd, id)
  const { device } = session
  const before = changedIn(session, cwd)
  const ios = device.platform === 'ios'
  const phone = isPhone(session)
  if (phone) needLocale(settings, session.app.launchArguments?.includes('-AppleLocale') === true)
  const keeping = { id: device.id, by: { session: id, cwd }, more: true as const }
  const held = phone
    ? {}
    : ios
      ? await applyIosSettings(exec, device.id, settings, keeping)
      : await applySettings(adb, device.serial!, settings, keeping)
  const changed = {
    applied: { ...before?.applied, ...(ios ? setOnIos(settings) : settings) },
    previous: heldFirst(before?.previous ?? {}, held),
  }
  const saved = launchIn({ ...now(cwd, id), changed })
  saveSession(cwd, saved)
  return saved
}

/** Puts back what the session changed since it opened, and nothing else: the session, as saved
 *  without it. What it opened with stays, on the device and kept, but where the session was closed
 *  before what is kept was set, by a case going on: its close put its own back (review M1) */
export async function restoreChanged(id: string, { cwd, adb, exec }: Reach): Promise<Session> {
  const session = now(cwd, id)
  const { device, closedAt, settings: opened } = session
  const changed = changedIn(session, cwd)
  if (changed === undefined) return session
  const by = { session: id, cwd }
  const since = closedAt !== null && (keptBy(device.id, by)?.at ?? '') > closedAt
  const kept = { id: device.id, by, ...(opened && !since && { rest: opened }) }
  if (device.platform === 'ios') {
    await restoreIosSettings(exec, device.id, changed.previous, kept)
  } else await restoreSettings(adb, device.serial!, changed.previous, kept)
  const { changed: _, ...without } = now(cwd, id)
  const saved = launchIn(without)
  saveSession(cwd, saved)
  return saved
}

/** The session a run is in, `within` as turtle run -s hands it to its workers, where it is open and
 *  the case runs on its device: the case's settings are the session's to keep then, and the
 *  worker's own otherwise */
export function sessionOf(
  within: string | undefined,
  device: string,
): { id: string; cwd: string } | undefined {
  if (within === undefined) return undefined
  const { session, cwd } = JSON.parse(within) as Extract<Holder, { session: string }>
  try {
    const { device: its, id } = findSession(cwd, session)
    return its.id === device ? { id, cwd } : undefined
  } catch (error) {
    // Closed since the run started, or gone
    if (error instanceof TurtleError) return undefined
    throw error
  }
}

/** A case's settings in a run. In the session `within` names, on its device, they are kept as what
 *  turtle settings changes is: the case starts from what the session opened with, its App's time
 *  zone on iOS too, all of it goes back to that as the case ends, and a run stopped
 *  before leaves it to the next run in the session or to session close */
export async function runSettings(
  device: CaseDevice,
  within: string | undefined,
): Promise<CaseSettings> {
  const found = sessionOf(within, device.id)
  if (found === undefined) return caseSettings(device)
  const { id, cwd } = found
  const reach = { cwd, adb: device.adb, exec: device.exec }
  let session = await restoreChanged(id, reach)
  let under: Promise<void> = Promise.resolve()
  const set = async (settings: Settings) => {
    session = await setInSession(id, settings, reach)
  }
  return {
    // As caseSettings() does, and so is the wait
    set: (settings) => (under = under.catch(() => {}).then(() => set(settings))),
    get applied() {
      return appliedIn(session)
    },
    async restore() {
      await under.catch(() => {})
      await restoreChanged(id, reach)
    },
  }
}
