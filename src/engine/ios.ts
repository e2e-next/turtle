// What turtle does on an iOS simulator besides Mobilewright's calls (ios-driver-errors): the check
// that mobilecli's agent is on the device, which Mobilewright's own throws on before it gets to
// install it, and the simulator's state, which tells a simulator that is shut down from one
// without the agent: mobilecli says the agent is not installed on both.
import { spawnSync } from 'node:child_process'
import { TurtleError } from '../errors.ts'
import { type Exec, ExecFailed } from './ios-app.ts'

/** Runs a command to its end, synchronously as Mobilewright's own agent check does, which its
 *  connect() calls without waiting: what it wrote, and its exit code. Tests fake it */
export type RunSync = (file: string, args: string[]) => { status: number | null; stdout: string }

export const runSync: RunSync = (file, args) => {
  const { status, stdout, error } = spawnSync(file, args, { encoding: 'utf8' })
  if (error !== undefined) throw error
  return { status, stdout }
}

/** What mobilecli's `agent status` says: ok, or what is wrong, in its words. It writes JSON, and
 *  exits 1 on anything but ok */
function agentStatus(run: RunSync, binary: string, id: string): { ok: boolean; said: string } {
  return statusOf(run(binary, ['agent', 'status', '--device', id]).stdout)
}

function statusOf(stdout: string): { ok: boolean; said: string } {
  try {
    const json = JSON.parse(stdout) as {
      status?: string
      error?: string
      data?: { message?: string }
    }
    return { ok: json.status === 'ok', said: json.data?.message ?? json.error ?? stdout.trim() }
  } catch {
    return { ok: false, said: stdout.trim() }
  }
}

/** Whether mobilecli's agent answers on the device, as `agent status` says, without waiting on the
 *  call as ensureAgent does (ios-doctor-run-checks). A status other than ok exits 1 and says why
 *  on stderr */
export async function agentOn(
  run: Exec,
  binary: string,
  id: string,
): Promise<{ ok: boolean; said: string }> {
  try {
    return statusOf(await run(binary, ['agent', 'status', '--device', id]))
  } catch (error) {
    if (!(error instanceof ExecFailed)) throw error
    return { ok: false, said: error.said }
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

/**
 * That mobilecli's agent is on the iOS device, which every call to it goes through. On a booted
 * simulator without it, puts it there, saying so first, since that takes a minute or two; once
 * there it stays. A simulator that is not booted, and a real device without the agent, which
 * needs a signed build of it, are DEVICE_NOT_READY that say so, as is an agent that would not go
 * on. Mobilewright's own check throws on the exit code of `agent status` before it gets to install
 * the agent, with a stack and no more than "Agent is not installed on the device", which mobilecli
 * says of a simulator that is shut down as well.
 */
export function ensureAgent(
  device: { id: string; type: string },
  {
    binary,
    run = runSync,
    say = (line) => process.stderr.write(`${line}\n`),
  }: { binary: string; run?: RunSync; say?: (line: string) => void },
): void {
  const { id, type } = device
  const before = agentStatus(run, binary, id)
  if (before.ok) return
  if (type !== 'simulator') {
    throw new TurtleError('DEVICE_NOT_READY', `mobilecli's agent is not on device ${id}`, {
      hint: `Put it there: ${installCommand(id)}. A real device takes a build of it signed for that device`,
      data: { error: before.said },
    })
  }
  const down = simulatorDown(id, run, { error: before.said })
  if (down !== undefined) throw down
  say(
    `turtle: putting mobilecli's agent on simulator ${id}, which takes a minute or two; ` +
      'once there, it stays',
  )
  const install = run(binary, ['agent', 'install', '--device', id])
  const after = agentStatus(run, binary, id)
  if (after.ok) return
  throw new TurtleError(
    'DEVICE_NOT_READY',
    `mobilecli could not put its agent on simulator ${id}`,
    {
      hint: `Put it there by hand, which shows what goes wrong: ${installCommand(id)} --verbose`,
      data: { error: after.said, install: install.stdout.trim().split('\n').slice(-5).join('\n') },
    },
  )
}
