// A session's forward (src/forward.ts), started by ensureForward() as node forward-process <file>
// <host> <port>: it writes itself in the file once it listens, and ends once the file is gone or
// names another, as session close, or the next one started, has it, or it is no one's any more.
import { renameSync, writeFileSync } from 'node:fs'
import { type Forward, listen, readForward } from './forward.ts'
import { stillOwned } from './session/state.ts'

/** How often it looks whether it is still the session's */
const LOOK_MS = 500

const [file, host, to] = process.argv.slice(2) as [string, string, string]
try {
  const { port } = await listen(host, Number(to))
  const self: Forward = { pid: process.pid, host, port, to: Number(to) }
  // Whole, for a call that reads it meanwhile
  const part = `${file}.${process.pid}`
  writeFileSync(part, `${JSON.stringify(self)}\n`)
  renameSync(part, file)
  process.send?.({ port })
  setInterval(() => {
    if (readForward(file)?.pid !== process.pid || !stillOwned(file)) process.exit()
  }, LOOK_MS)
} catch (error) {
  process.send?.({ error: (error as Error).message }, () => process.exit(1))
}
