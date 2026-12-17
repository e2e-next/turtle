// What listens to the log of a session's App on a real iPhone (src/phone-log.ts), started by
// startPhoneLog() as node phone-log-process <file> <mobilecli> <udid> <executable>: it adds what it
// keeps to the file, and ends, mobilecli with it, once the file is gone, as session close has it, or
// it is no one's any more.
import { appendFileSync, existsSync, openSync } from 'node:fs'
import { follow } from './phone-log.ts'
import { stillOwned } from './session/state.ts'

/** How often it looks whether the file is still there, and someone's */
const LOOK_MS = 500

const [file, binary, udid, exe] = process.argv.slice(2) as [string, string, string, string]
if (existsSync(file)) {
  // Open all along: a line that comes after the file is gone makes no new one
  const open = openSync(file, 'a')
  const stop = follow(binary, udid, exe, (kept) =>
    appendFileSync(open, `${JSON.stringify(kept)}\n`),
  )
  // A person's kill, as doctor says to, else leaves mobilecli on its own
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.once(signal, () => {
      stop()
      process.exit()
    })
  }
  setInterval(() => {
    if (existsSync(file) && stillOwned(file)) return
    stop()
    process.exit()
  }, LOOK_MS)
}
