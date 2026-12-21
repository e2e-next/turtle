// What turtle does on an iOS simulator besides Mobilewright's calls (ios-driver-errors): the check
// that mobilecli's agent is on the device, this mobilecli's and the device's own, which Mobilewright's
// does not look at, and the simulator's state, which tells a simulator that is shut down from one
// without the agent: mobilecli says the agent is not installed on both.
import { spawnSync } from 'node:child_process'
import { TurtleError } from '../errors.ts'
import { type Exec, ExecFailed } from './ios-app.ts'

/** Runs a command to its end, synchronously: what it wrote, and its exit code. Tests fake it */
export type RunSync = (file: string, args: string[]) => { status: number | null; stdout: string }

export const runSync: RunSync = (file, args) => {
  const { status, stdout, error } = spawnSync(file, args, { encoding: 'utf8' })
  if (error !== undefined) throw error
  return { status, stdout }
}

/** How mobilecli says that its agent on a real iPhone, the runner XCTest started, did not get ready
 *  in its 20 s: on "Code" one ran and never did, three times, and one started anew did at once
 *  (ios-real-device) */
export const AGENT_NOT_READY = /\btimed out waiting for DeviceKit agent to be ready\b/

/** What turtle says once it ended such an agent, which mobilecli starts again at its next call */
export const AGENT_RESTARTED =
  "mobilecli's agent on the iPhone did not get ready; turtle ended it and started it again"

/** An agent that did not get ready, as DEVICE_NOT_READY in mobilecli's words, `said` */
export function agentNotReady(id: string, said: string): TurtleError {
  return new TurtleError(
    'DEVICE_NOT_READY',
    `mobilecli's agent on device ${id} did not get ready: ${said}`,
    {
      hint:
        'Look at the iPhone: where it asks for its passcode before XCTest drives it, as it may after ' +
        'its cable was out, enter it. Else end Turtle Runner on it and try again, or put the agent ' +
        `there anew: npx turtle device prepare --project <its project> --device ${id}`,
      data: { error: said },
    },
  )
}

/** What mobilecli's `agent status` says: ok, or what is wrong, in its words; and the bundle id of
 *  the agent on the device, and its version. It writes JSON, and exits 1 on anything but ok */
export interface AgentStatus {
  ok: boolean
  said: string
  bundleId?: string
  version?: string
}

function agentStatus(run: RunSync, binary: string, id: string): AgentStatus {
  return statusOf(run(binary, ['agent', 'status', '--device', id]).stdout)
}

function statusOf(stdout: string): AgentStatus {
  try {
    const json = JSON.parse(stdout) as {
      status?: string
      error?: string
      data?: { message?: string; agent?: { bundleId?: string; version?: string } }
    }
    return {
      ok: json.status === 'ok',
      said: json.data?.message ?? json.error ?? stdout.trim(),
      bundleId: json.data?.agent?.bundleId,
      version: json.data?.agent?.version,
    }
  } catch {
    return { ok: false, said: stdout.trim() }
  }
}

/** The version of the agent on a device where it is another than mobilecli's own, which a mobilecli
 *  and its agent share; undefined where it is the same, or cannot be read. `agent status` says ok
 *  of any, one that an older mobilecli put there too (mobilewright-upgrade) */
export function otherVersion({ version }: AgentStatus, mobilecli: string): string | undefined {
  return version === mobilecli ? undefined : version
}

/** Whether mobilecli's agent answers on the device, as `agent status` says, without waiting on the
 *  call as ensureAgent does (ios-doctor-run-checks). A status other than ok exits 1 and says why
 *  on stderr */
export async function agentOn(run: Exec, binary: string, id: string): Promise<AgentStatus> {
  try {
    return statusOf(await run(binary, ['agent', 'status', '--device', id]))
  } catch (error) {
    if (!(error instanceof ExecFailed)) throw error
    return { ...statusOf(error.stdout || error.said), ok: false }
  }
}

/** A simulator as simctl lists it */
export interface SimctlDevice {
  udid: string
  name: string
  /** Booted, Shutdown, Booting, Shutting Down */
  state: string
  /** false for one whose runtime is not on this Mac */
  isAvailable?: boolean
}

/** Every simulator on this Mac, as simctl lists them, booted or not: mobilecli lists the booted
 *  ones alone (ios-doctor-run-checks) */
export async function simctlDevices(run: Exec): Promise<SimctlDevice[]> {
  const { devices } = JSON.parse(await run('xcrun', ['simctl', 'list', 'devices', '--json'])) as {
    devices: Record<string, SimctlDevice[]>
  }
  return Object.values(devices).flat()
}

/** The project's simulator not booted, or not on this Mac, as DEVICE_NOT_READY that says which of
 *  this Mac's simulators the project's device describes and the state of each; undefined where one
 *  of them is booted, as mobilecli would list it (ios-doctor-run-checks) */
export function noSimulator(
  project: { name: string; use: { deviceId?: string; deviceName?: RegExp } },
  all: SimctlDevice[],
): TurtleError | undefined {
  const { deviceId, deviceName } = project.use
  const described = all.filter(
    ({ udid, name, isAvailable }) =>
      isAvailable !== false &&
      (deviceId === undefined || udid === deviceId) &&
      (deviceName === undefined || deviceName.test(name)),
  )
  if (described.length === 0) {
    return new TurtleError(
      'DEVICE_NOT_READY',
      `no simulator on this Mac is the one project ${project.name} names`,
      {
        hint:
          'xcrun simctl list devices lists the simulators: name one in turtle.config.ts, by its ' +
          'udid as device.id or by its name as device.name',
        data: { project: project.name },
      },
    )
  }
  if (described.some(({ state }) => state === 'Booted')) return undefined
  const [first] = described
  return new TurtleError(
    'DEVICE_NOT_READY',
    `no simulator of project ${project.name} is booted: ` +
      described.map(({ udid, name, state }) => `${name} (${udid}) is ${state}`).join(', '),
    {
      hint: `Boot it: xcrun simctl boot ${first!.udid}, or open it in Xcode's Simulator`,
      data: { project: project.name, simulators: described },
    },
  )
}

/** The simulator's state as simctl lists it, Booted or Shutdown say; undefined for a udid it does
 *  not list */
export function simulatorState(id: string, run: RunSync = runSync): string | undefined {
  const { stdout } = run('xcrun', ['simctl', 'list', 'devices', '--json'])
  const { devices } = JSON.parse(stdout) as {
    devices: Record<string, { udid: string; state: string }[]>
  }
  return Object.values(devices)
    .flat()
    .find(({ udid }) => udid === id)?.state
}

/** The simulator not booted, or not on this Mac, as DEVICE_NOT_READY that says which; undefined
 *  for one that is booted. `then` is what to do once it is */
export function simulatorDown(
  id: string,
  run: RunSync = runSync,
  data: Record<string, unknown> = {},
  then = 'try again',
): TurtleError | undefined {
  const state = simulatorState(id, run)
  if (state === 'Booted') return undefined
  if (state === undefined) {
    return new TurtleError('DEVICE_NOT_READY', `no simulator ${id} on this Mac`, {
      hint: 'xcrun simctl list devices lists the simulators: name one of them in turtle.config.ts',
      data,
    })
  }
  return new TurtleError('DEVICE_NOT_READY', `simulator ${id} is not booted: ${state}`, {
    hint: `Boot it, with xcrun simctl boot ${id} or in Xcode's Simulator, then ${then}`,
    data: { ...data, state },
  })
}

/** The command that puts mobilecli's agent on a device, as a project runs it */
const installCommand = (id: string) => `npx mobilecli agent install --device ${id}`

/** The other simulator whose directory holds the agent of simulator `id`, by the path simctl
 *  get_app_container gives for it; undefined for its own directory, and for no path. A simulator
 *  cloned from another keeps that one's registrations, in that one's directory, till each App is
 *  installed on it again (ios-sim-agent-port) */
function registeredIn(path: string, id: string): string | undefined {
  const [, udid] = /\/CoreSimulator\/Devices\/([^/]+)\//.exec(path) ?? []
  return udid === id ? undefined : udid
}

/** pgrep's arguments for mobilecli's agents running on this Mac, every simulator's */
const AGENTS = ['-f', 'devicekit-iosUITests-Runner']

/** ps's arguments for the processes pgrep wrote: each on one line, its command and environment */
function psOf(pids: string): string[] {
  return ['-o', 'command=', '-E', '-ww', '-p', pids.trim().split('\n').join(',')]
}

/** What ps says of the agents running on this Mac: nothing where none runs, or where the processes
 *  cannot be read, as in a sandbox */
function agentsRunning(run: RunSync): string {
  try {
    const pids = run('pgrep', AGENTS).stdout
    return pids.trim() === '' ? '' : run('ps', psOf(pids)).stdout
  } catch {
    return ''
  }
}

/** Another simulator's agent running from simulator `id`'s directory, a clone's of it, by what ps
 *  says of the agents, as DEVICE_NOT_READY: mobilecli takes the first process that has `id`'s
 *  directory in its command line or environment for `id`'s agent. It says how to end it, which
 *  turtle does not do itself: another session may be using that simulator; in its message too, as
 *  a run's report shows a case's failure without its hint. Undefined where none does
 *  (ios-sim-agent-port) */
function sharedAgent(ps: string, id: string): TurtleError | undefined {
  const others = ps.split('\n').flatMap((line) => {
    const [, on] = /\sSIMULATOR_UDID=(\S+)/.exec(line) ?? []
    const taken = line.includes(`/Library/Developer/CoreSimulator/Devices/${id}`)
    return on !== undefined && on !== id && taken ? [on] : []
  })
  if (others.length === 0) return undefined
  const all = others.join(', ')
  const again = others.map((other) => `${installCommand(other)} --force`)
  const ways = others.map(
    (other, i) =>
      `Put the agent on ${other} again, ${again[i]}, or shut it down, xcrun simctl shutdown ${other}`,
  )
  return new TurtleError(
    'DEVICE_NOT_READY',
    `mobilecli's agent on simulator ${all}, a clone, runs from simulator ${id}'s directory: ` +
      `what is sent to ${id} can reach ${all}, till the agent is put on it again, ${again.join(', ')}`,
    { hint: `${ways.join('. ')}; then try again`, data: { device: id, others } },
  )
}

/** That the agent on the simulator is its own, and no other simulator's is taken for it. mobilecli
 *  finds a simulator's agent by that simulator's directory in what ps says of its process, and a
 *  clone's runs from the directory of the simulator it was cloned from: what is sent to that one
 *  can reach the clone. On a clone, puts the agent there again, in its own directory, saying so
 *  first; on one whose clone's agent runs now, DEVICE_NOT_READY (ios-sim-agent-port) */
function ownAgent(
  id: string,
  { bundleId }: AgentStatus,
  { binary, run, say }: { binary: string; run: RunSync; say: (line: string) => void },
): void {
  const path = () =>
    bundleId === undefined ? '' : run('xcrun', ['simctl', 'get_app_container', id, bundleId]).stdout
  const other = registeredIn(path(), id)
  if (other !== undefined) {
    say(
      `turtle: simulator ${id} is a clone, with mobilecli's agent registered in simulator ${other}'s ` +
        'directory: putting the agent on it again, which takes a minute or two; once there, it stays',
    )
    const install = run(binary, ['agent', 'install', '--device', id, '--force'])
    const now = path()
    // No path at all: the install took the agent off, and put none there
    if (now.trim() === '' || registeredIn(now, id) !== undefined) {
      throw new TurtleError(
        'DEVICE_NOT_READY',
        `mobilecli could not put its agent on simulator ${id} again, which is a clone with the ` +
          `agent registered in simulator ${other}'s directory`,
        {
          hint: `Put it there by hand, which shows what goes wrong: ${installCommand(id)} --force --verbose`,
          data: { registeredIn: other, install: lastLines(install.stdout) },
        },
      )
    }
  }
  const shared = sharedAgent(agentsRunning(run), id)
  if (shared !== undefined) throw shared
}

/** What ownAgent looks for, read alone, for doctor, which puts nothing on a device: the other
 *  simulator in whose directory the agent of simulator `id` is registered, and another's agent
 *  that runs from `id`'s. What cannot be read is neither (ios-sim-agent-port) */
export async function agentOwner(
  run: Exec,
  id: string,
  { bundleId }: AgentStatus,
): Promise<{ other?: string; shared?: TurtleError }> {
  const read = (file: string, args: string[]) => run(file, args).catch(() => '')
  const path =
    bundleId === undefined ? '' : await read('xcrun', ['simctl', 'get_app_container', id, bundleId])
  const pids = await read('pgrep', AGENTS)
  const ps = pids.trim() === '' ? '' : await read('ps', psOf(pids))
  return { other: registeredIn(path, id), shared: sharedAgent(ps, id) }
}

/** The agent on a real iPhone that is not there, or is another mobilecli's, as DEVICE_NOT_READY:
 *  turtle device prepare puts the right one there, and a run does not, as it is built and signed for
 *  that iPhone. One of another version may answer a call and not do it: a double tap an older one
 *  takes for a tap. Undefined for this mobilecli's, and one whose version cannot be read
 *  (ios-real-device) */
export function phoneAgent(
  id: string,
  status: AgentStatus,
  version: string,
): TurtleError | undefined {
  const old = otherVersion(status, version)
  if (status.ok && old === undefined) return undefined
  if (!status.ok && AGENT_NOT_READY.test(status.said)) return agentNotReady(id, status.said)
  if (!status.ok && !status.said.includes('not installed')) {
    return new TurtleError(
      'DEVICE_NOT_READY',
      `mobilecli could not say whether its agent is on device ${id}: ${status.said || 'it said nothing'}`,
      {
        hint:
          'Is the iPhone on its cable and unlocked, and does it trust this Mac? ' +
          `npx mobilecli agent status --device ${id} asks again`,
        data: { error: status.said },
      },
    )
  }
  return new TurtleError(
    'DEVICE_NOT_READY',
    status.ok
      ? `mobilecli's agent on device ${id} is version ${old}, and this mobilecli's is ${version}`
      : `mobilecli's agent is not on device ${id}`,
    {
      hint:
        `npx turtle device prepare --project <its project> --device ${id} builds this mobilecli's ` +
        'agent, signs it for the iPhone and puts it there',
      data: status.ok ? { version: old, needs: version } : { error: status.said },
    },
  )
}

/** The end of what an install wrote, where it says what went wrong */
const lastLines = (stdout: string) => stdout.trim().split('\n').slice(-5).join('\n')

/**
 * That mobilecli's agent is on the iOS device, which every call to it goes through. On a booted
 * simulator without it, puts it there, saying so first, since that takes a minute or two; once
 * there it stays. So on one with the agent of another mobilecli, `version` being this one's
 * (mobilewright-upgrade). On a simulator cloned from another, puts the clone's own there
 * (ownAgent). A simulator that is not booted, and a real device without this mobilecli's agent,
 * which needs a signed build of it (phoneAgent), are DEVICE_NOT_READY that say so, as is an agent
 * that would not go on. Mobilewright's own check puts a missing agent on a simulator too, with nothing
 * said, and takes any agent there for the right one; of a simulator that is shut down it has only
 * mobilecli's "Agent is not installed on the device".
 */
export function ensureAgent(
  device: { id: string; type: string },
  {
    binary,
    version,
    run = runSync,
    say = (line) => process.stderr.write(`${line}\n`),
  }: { binary: string; version: string; run?: RunSync; say?: (line: string) => void },
): void {
  const { id, type } = device
  const before = agentStatus(run, binary, id)
  if (type !== 'simulator') {
    const missing = phoneAgent(id, before, version)
    if (missing !== undefined) throw missing
    return
  }
  const old = otherVersion(before, version)
  if (before.ok && old === undefined) return ownAgent(id, before, { binary, run, say })
  const down = before.ok ? undefined : simulatorDown(id, run, { error: before.said })
  if (down !== undefined) throw down
  // Before anything goes there: an install takes the old agent out of the directory a clone's may
  // be running from
  const shared = sharedAgent(agentsRunning(run), id)
  if (shared !== undefined) throw shared
  say(
    before.ok
      ? `turtle: mobilecli's agent on simulator ${id} is version ${old}, and this mobilecli's is ` +
          `${version}: putting that one there, which takes a minute or two; once there, it stays`
      : `turtle: putting mobilecli's agent on simulator ${id}, which takes a minute or two; ` +
          'once there, it stays',
  )
  const install = run(binary, ['agent', 'install', '--device', id])
  const after = agentStatus(run, binary, id)
  if (after.ok && otherVersion(after, version) === undefined) {
    return ownAgent(id, after, { binary, run, say })
  }
  throw new TurtleError(
    'DEVICE_NOT_READY',
    `mobilecli could not put its agent on simulator ${id}`,
    {
      hint: `Put it there by hand, which shows what goes wrong: ${installCommand(id)} --verbose`,
      data: { error: after.said, install: lastLines(install.stdout) },
    },
  )
}
