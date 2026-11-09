// An adb that answers from a table, so that what turtle does with adb is tested without a device.
// Each call is recorded as its command line, and answered with what the table has for that line,
// or with nothing.
import type { Adb } from '../../src/engine/android.ts'

export function fakeAdb(answers: Record<string, string | Buffer> = {}): {
  adb: Adb
  /** The command lines, in order, without `adb` */
  calls: string[]
} {
  const calls: string[] = []
  const adb: Adb = async (args) => {
    const line = args.join(' ')
    calls.push(line)
    const answer = answers[line] ?? ''
    return typeof answer === 'string' ? Buffer.from(answer) : answer
  }
  return { adb, calls }
}

/** `adb devices` listing these, each written `serial state` */
export function devices(...lines: string[]): string {
  return `List of devices attached\n${lines.map((line) => line.replace(' ', '\t')).join('\n')}\n\n`
}

/** `adb emu avd name` of an emulator */
export function avdName(name: string): string {
  return `${name}\r\nOK\r\n`
}

/** What `dumpsys package` says of an App at this version, cut down to the lines turtle reads */
export function dumpsys(versionName: string, versionCode: number): string {
  return [
    'Packages:',
    '  Package [com.example.app] (6c1e2f0):',
    `    versionCode=${versionCode} minSdk=25 targetSdk=36`,
    `    versionName=${versionName}`,
    '',
  ].join('\n')
}

/** What `tar -c` writes: its magic where tar puts it, in the first header */
export function tarBytes(): Buffer {
  const bytes = Buffer.alloc(1024)
  bytes.write('ustar', 257)
  return bytes
}
