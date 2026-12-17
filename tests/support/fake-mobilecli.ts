// A mobilecli of the tests' own, as an executable: Mobilewright's driver starts its server and runs
// its agent status, and neither reaches a device. The server takes WebSocket connections, which is
// all Mobilewright asks of one to call it up, and answers no call.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const SCRIPT = `#!${process.execPath}
const { createHash } = require('node:crypto')
const { appendFileSync } = require('node:fs')
const { createServer } = require('node:http')
const args = process.argv.slice(2)
const home = process.env.MOBILECLI_HOME
appendFileSync(__filename + '.log', JSON.stringify({ pid: process.pid, args, home }) + '\\n')
if (args[0] === 'agent') {
  console.log('{"status":"ok"}')
} else {
  const accept = (key) =>
    createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
  createServer()
    .on('upgrade', ({ headers }, socket) => {
      socket.write(
        'HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\n' +
          'Sec-WebSocket-Accept: ' + accept(headers['sec-websocket-key']) + '\\r\\n\\r\\n',
      )
      // Only a close frame, 0x88, is answered
      socket.on('data', ([head]) => head === 0x88 && socket.end()).on('error', () => {})
    })
    .listen(Number(args.at(-1).split(':').at(-1)), 'localhost')
}
`

/** The executable, in `dir` as in a package of its own, and the command lines it was run with so
 *  far, with the pid of each and the directory it was to keep its daemon in */
export function fakeMobilecli(dir: string) {
  const binary = join(dir, 'mobilecli.cjs')
  writeFileSync(binary, SCRIPT, { mode: 0o755 })
  writeFileSync(join(dir, 'package.json'), '{ "version": "1.0.27" }\n')
  const log = `${binary}.log`
  return {
    binary,
    ran: (): { pid: number; args: string[]; home?: string }[] =>
      existsSync(log)
        ? readFileSync(log, 'utf8')
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line))
        : [],
  }
}
