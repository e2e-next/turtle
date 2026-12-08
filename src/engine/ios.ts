// What turtle does on an iOS simulator besides Mobilewright's calls (ios-driver-errors): the check
// that mobilecli's agent is on the device, which Mobilewright's own throws on before it gets to
// install it, and the simulator's state, which tells a simulator that is shut down from one
// without the agent: mobilecli says the agent is not installed on both.
import { spawnSync } from 'node:child_process'
import { TurtleError } from '../errors.ts'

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
  const { stdout } = run(binary, ['agent', 'status', '--device', id])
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
