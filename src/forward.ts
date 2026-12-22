// The way of a real iPhone's App to tunnel (ios-real-device). Over the cable, the iPhone and this Mac
// are on a small network of their own, the CoreDevice tunnel, IPv6, where neither reaches the
// other's 127.0.0.1, where tunnel listens. A forward listens at this Mac's address there, which that
// iPhone alone reaches, and hands each connection on. A run's worker has it in its own process; a
// session, whose commands are a process each, in one of its own, as its mobilecli server is. Each
// holds that network up while it lives.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { type AddressInfo, connect, createServer, type Server } from 'node:net'
import { networkInterfaces } from 'node:os'
import { extname, join } from 'node:path'
import { TurtleError } from './errors.ts'

/** A session's forward, as its process writes it in the session's directory */
export interface Forward {
  pid: number
  host: string
  port: number
  /** tunnel's proxy port, on 127.0.0.1 */
  to: number
}

/** A session's, in its directory */
export const forwardFile = (dir: string): string => join(dir, 'forward.json')

export function readForward(file: string): Forward | undefined {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Forward
  } catch {
    return undefined
  }
}

/** Listens at `host`, on a port the system picks, and hands each connection on to `to` */
export function listen(host: string, to: number): Promise<{ server: Server; port: number }> {
  const server = createServer((socket) => {
    const up = connect({ host: '127.0.0.1', port: to })
    socket.pipe(up).pipe(socket)
    // Either end that fails ends the other
    socket.on('error', () => up.destroy())
    up.on('error', () => socket.destroy())
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, host, () => resolve({ server, port: (server.address() as AddressInfo).port }))
  })
}

const notListening = (host: string, said: string) =>
  new TurtleError(
    'DEVICE_NOT_READY',
    `turtle could not listen at ${host} for the iPhone: ${said}`,
    {
      hint:
        "It is this Mac's address on the iPhone's cable: pull the cable, put it back, and run this " +
        'again. A sandbox that keeps turtle from the network does this too',
      data: { host, error: said },
    },
  )

/** What the holder waits on: a notification nothing posts */
const HOLD_NAME = 'io.github.e2e-next.turtle.hold'

/** How long each holder waits, and so the longest one outlives a process killed that started it */
const HOLD_S = 60

/** Till the next holder, once one has ended: well within the 10 s. One that ends as it starts, as
 *  where the iPhone is off its cable, has the next wait twice as long, to HOLD_AGAIN_MAX_MS, rather
 *  than a devicectl a second for as long as the run or session goes on; once one has held a while,
 *  HELD_MS, it is 1 s again */
const HOLD_AGAIN_MS = 1000
const HOLD_AGAIN_MAX_MS = 30_000
const HELD_MS = 10_000

/** Holds the iPhone's network over the cable up, this Mac's address there with it, till stopped or
 *  this process ends. macOS takes it down some 10 s after the last call that needed it, and the
 *  App's requests reach nothing from then on; a devicectl that waits on the iPhone needs it all the
 *  while. That is how macOS 26.6 and Xcode 27.3 behave, as tried on "Code", and no document says
 *  so: where it holds no more, cutSince() and a session's commands tell */
export function holdNetwork(udid: string): () => void {
  let holder: ChildProcess | undefined
  let stopped = false
  let wait = HOLD_AGAIN_MS
  const start = () => {
    const began = Date.now()
    holder = spawn(
      'xcrun',
      [
        ...['devicectl', '--quiet', '--timeout', String(HOLD_S + 15), 'device', 'notification'],
        ...['observe', '--device', udid, '--name', HOLD_NAME, '--session-timeout', String(HOLD_S)],
      ],
      { stdio: 'ignore' },
    )
    holder.on('error', () => {})
    holder.once('exit', () => {
      if (stopped) return
      if (Date.now() - began >= HELD_MS) wait = HOLD_AGAIN_MS
      setTimeout(start, wait).unref()
      wait = Math.min(wait * 2, HOLD_AGAIN_MAX_MS)
    })
    // It is no reason for this process to go on
    holder.unref()
  }
  const stop = () => {
    stopped = true
    holder?.kill()
    process.off('exit', stop)
  }
  process.once('exit', stop)
  start()
  return stop
}

/** This process's, by the iPhone's network: the one a run's worker has for all its cases */
let here:
  | { host: string; to: number; udid: string; port: number; server: Server; stop: () => void }
  | undefined

/** The forward in this process, for as long as it runs: host:port, the host with no brackets. Asked
 *  again, the same one; at another address, or to another tunnel, a new one in its place */
export async function forwardHere(host: string, to: number, udid: string): Promise<string> {
  if (here === undefined || here.host !== host || here.to !== to || here.udid !== udid) {
    const { server, port } = await listen(host, to).catch((error: Error) => {
      throw notListening(host, error.message)
    })
    // It is no reason for this process to go on
    server.unref()
    here?.server.close()
    here?.stop()
    here = { host, to, udid, port, server, stop: holdNetwork(udid) }
  }
  return `${host}:${here.port}`
}

/** Whether this Mac has the address, as the network over the iPhone's cable gives it */
export const onThisMac = (host: string): boolean =>
  Object.values(networkInterfaces()).some((each) =>
    (each ?? []).some(({ address }) => address === host),
  )

/** The address the App was last launched with, and when this Mac lost it, if it has */
let launched: { host: string; cut?: number; timer: NodeJS.Timeout } | undefined

/** How often a worker looks whether this Mac still has it */
const WATCH_MS = 500

/** Watches the address the App is launched with, in place of the one before: a run's report says
 *  from when the App's requests reach nothing, which a failure is not to be put down to the App for */
export function watchAddress(host: string): void {
  if (launched !== undefined) clearInterval(launched.timer)
  const watched: NonNullable<typeof launched> = {
    host,
    timer: setInterval(() => {
      if (watched.cut === undefined && !onThisMac(host)) watched.cut = Date.now()
    }, WATCH_MS).unref(),
  }
  launched = watched
}

/** Whether this process has launched the App with one: a case that failed before then sent nothing */
export const launchedWithAddress = (): boolean => launched !== undefined

/** When this Mac lost the address the App was last launched with: undefined while it has it */
export const cutSince = (): number | undefined => launched?.cut

/** Whether its process runs, by its command line, which has the file: a pid may be another's by now.
 *  Not by a connection: this Mac cannot reach its own address on the iPhone's cable */
const runs = ({ pid }: Forward, file: string): boolean =>
  spawnSync('ps', ['-ww', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8' })
    .stdout?.trim()
    .includes(`${PROCESS} ${file} `) ?? false

/** Its process, as source or as built */
const PROCESS = join(import.meta.dirname, `forward-process${extname(import.meta.filename)}`)

/** A session's forward, as host:port: the one `file` names, where it still runs, for that address
 *  and that tunnel; else one started now, detached, which writes the file, and ends by itself once the file
 *  is gone or names another. No signal ends it, which a sandbox may keep from it */
export async function ensureForward(
  file: string,
  host: string,
  to: number,
  udid: string,
): Promise<string> {
  const found = readForward(file)
  if (found?.host === host && found.to === to && runs(found, file)) {
    return `${host}:${found.port}`
  }
  const child = spawn(process.execPath, [PROCESS, file, host, String(to), udid], {
    detached: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  })
  child.unref()
  const said = await new Promise<{ port?: number; error?: string }>((resolve) => {
    child.once('message', (message) => resolve(message as { port?: number; error?: string }))
    child.once('error', (error) => resolve({ error: error.message }))
    child.once('exit', (code) => resolve({ error: `it ended with ${code}` }))
  })
  // It stays, for the process to see this one end, and does not keep this one
  child.channel?.unref()
  if (said.port === undefined) throw notListening(host, said.error ?? '')
  return `${host}:${said.port}`
}
