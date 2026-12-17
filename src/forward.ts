// The way of a real iPhone's App to tunnel (ios-real-device). Over the cable, the iPhone and this Mac
// are on a small network of their own, the CoreDevice tunnel, IPv6, where neither reaches the
// other's 127.0.0.1, where tunnel listens. A forward listens at this Mac's address there, which that
// iPhone alone reaches, and hands each connection on. A run's worker has it in its own process; a
// session, whose commands are a process each, in one of its own, as its mobilecli server is.
import { spawn, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { type AddressInfo, connect, createServer, type Server } from 'node:net'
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

/** This process's, by the iPhone's network: the one a run's worker has for all its cases */
let here: { host: string; to: number; port: number; server: Server } | undefined

/** The forward in this process, for as long as it runs: host:port, the host with no brackets. Asked
 *  again, the same one; at another address, or to another tunnel, a new one in its place */
export async function forwardHere(host: string, to: number): Promise<string> {
  if (here === undefined || here.host !== host || here.to !== to) {
    const { server, port } = await listen(host, to).catch((error: Error) => {
      throw notListening(host, error.message)
    })
    // It is no reason for this process to go on
    server.unref()
    here?.server.close()
    here = { host, to, port, server }
  }
  return `${host}:${here.port}`
}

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
export async function ensureForward(file: string, host: string, to: number): Promise<string> {
  const found = readForward(file)
  if (found?.host === host && found.to === to && runs(found, file)) {
    return `${host}:${found.port}`
  }
  const child = spawn(process.execPath, [PROCESS, file, host, String(to)], {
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
