// A device whose proxy is as adb leaves it: the global http_proxy, the ports adb reverse forwards,
// and the proxy of the network it is on, read and written as Android's own adb does. Any other
// command goes to the adb it wraps, or answers nothing.
import { readFileSync } from 'node:fs'
import type { Adb } from '../../src/engine/android.ts'

export class FakeProxy {
  /** The global http_proxy, as settings get says it */
  global: string
  /** The host's port each port of the device is forwarded to */
  reverse: Record<string, string>
  /** The proxy of the Wi-Fi network it is on: '' for none */
  network: string
  /** What changed it, in order, without -s and the serial */
  readonly writes: string[] = []
  /** A part of the command lines that fail, as of a device that went away */
  failing: string | undefined

  constructor({
    global = ':0',
    reverse = {},
    network = '',
  }: { global?: string; reverse?: Record<string, string>; network?: string } = {}) {
    this.global = global
    this.reverse = { ...reverse }
    this.network = network
  }

  /** The global proxy and the ports forwarded */
  get state(): [string, Record<string, string>] {
    return [this.global, { ...this.reverse }]
  }

  /** adb on this device, `others` for what is none of its proxy's */
  adb(others: Adb = async () => Buffer.from('')): Adb {
    return async (args) => {
      const line = args.slice(2).join(' ')
      if (this.failing !== undefined && line.includes(this.failing)) {
        throw new Error('adb: device offline')
      }
      const answer = this.#answer(line)
      return answer === undefined ? others(args) : Buffer.from(answer)
    }
  }

  #answer(line: string): string | undefined {
    if (line === 'shell settings get global http_proxy') return `${this.global}\n`
    if (line === 'shell dumpsys connectivity') return connectivity(this.network)
    if (line === 'reverse --list') {
      const rules = Object.entries(this.reverse)
      return rules.map(([from, to]) => `UsbFfs tcp:${from} tcp:${to}\n`).join('')
    }
    const put = /^shell settings put global http_proxy (\S+)$/.exec(line)
    const forward = /^reverse tcp:(\d+) tcp:(\d+)$/.exec(line)
    const remove = /^reverse --remove tcp:(\d+)$/.exec(line)
    if (put === null && forward === null && remove === null) return undefined
    this.writes.push(line)
    if (put) this.global = put[1]!
    if (forward) this.reverse[forward[1]!] = forward[2]!
    if (remove) delete this.reverse[remove[1]!]
    return ''
  }
}

/** What dumpsys connectivity says of a device on Wi-Fi, its network's proxy as given */
function connectivity(proxy: string): string {
  const dumped = readFileSync(
    new URL('../fixtures/dumpsys-connectivity.txt', import.meta.url),
    'utf8',
  )
  const [host, port] = proxy.split(':')
  return dumped
    .replace('Active default network: 106', 'Active default network: 107')
    .replace('HttpProxy: [10.0.2.2] 8891', proxy === '' ? '' : `HttpProxy: [${host}] ${port}`)
}
