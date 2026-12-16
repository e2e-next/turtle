// An adb that answers from a table, so that what turtle does with adb is tested without a device.
// Each call is recorded as its command line, and answered with what the table has for that line,
// or with nothing. A list answers the line's calls in turn, and its last answer from then on.
import type { Adb } from '../../src/engine/android.ts'

/** What adb writes, or the error the call fails with */
type Answer = string | Buffer | Error

export function fakeAdb(answers: Record<string, Answer | Answer[]> = {}): {
  adb: Adb
  /** The command lines, in order, without `adb` */
  calls: string[]
} {
  const calls: string[] = []
  const left = new Map(Object.entries(answers).map(([line, answer]) => [line, [answer].flat()]))
  const adb: Adb = async (args) => {
    const line = args.join(' ')
    calls.push(line)
    const queue = left.get(line) ?? ['']
    const answer = queue.length > 1 ? queue.shift()! : queue[0]!
    if (answer instanceof Error) throw answer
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

/** What the grep of `dumpsys activity activities` for the resumed activity finds: the line of the
 *  activity on top, `com.example.app/.Main` say, in its task, as API 35 writes it */
export function topResumed(component: string, task = 848): string {
  return `    topResumedActivity=ActivityRecord{d5963b6 u0 ${component} t${task}}\n`
}

/** The line turtle reads the screen with */
export const SCREEN_READ =
  'dumpsys power | grep mWakefulness=; dumpsys activity activities | grep KeyguardShowing=; true'

/** What that read finds, as API 37 writes it: a phone in use is `screenState()`, one off and locked
 *  `screenState('Dozing', true)` */
export function screenState(wakefulness = 'Awake', locked = false): string {
  const number = { Asleep: 0, Awake: 1, Dreaming: 2, Dozing: 3 }[wakefulness] ?? 1
  return [
    `  mWakefulness=${wakefulness}`,
    `mWakefulness=${number}`,
    `    isKeyguardShowing=${locked}`,
    `    mKeyguardShowing=${locked}`,
    `   KeyguardShowing=${locked} AodShowing=${locked} KeyguardGoingAway=false DismissalRequested=false  Occluded=false`,
    '',
  ].join('\n')
}

/** What `am stack list` says of these tasks, top to bottom, each its id and its root, the
 *  activity that started it, `com.example.app/com.example.app.Main` say: a root task each, as API
 *  35 lists a task in full screen, cut down to the lines turtle reads */
export function stackList(...tasks: [id: number, root: string][]): string {
  return tasks
    .map(([id, root]) =>
      [
        `RootTask id=${id} bounds=[0,0][1080,2400] displayId=0 userId=0`,
        `  taskId=${id}: ${root} bounds=[0,0][1080,2400] userId=0 visible=true topActivity=ComponentInfo{${root}}`,
        '',
      ].join('\n'),
    )
    .join('\n')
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

/** A device that holds what is set on it: its settings and its zone */
export function stateful(settings: Record<string, string>, zone: string) {
  const state = { settings, zone }
  const adb: Adb = async (args) => {
    const [program, verb, ...rest] = args.slice(3)
    if (program === 'getprop') return Buffer.from(`${state.zone}\n`)
    if (program === 'cmd') state.zone = rest.at(-1)!
    const key = `${rest[0]}/${rest[1]}`
    if (verb === 'get') return Buffer.from(`${state.settings[key] ?? 'null'}\n`)
    if (verb === 'put') state.settings[key] = rest[2]!
    if (verb === 'delete') delete state.settings[key]
    return Buffer.from('')
  }
  return { adb, state }
}
