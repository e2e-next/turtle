// A case as Playwright runs it on a real iPhone (ios-real-device), for tests/phone-run.test.ts:
// turtle's own fixtures, on a device whose screen FakeDriver plays, with xcrun and mobilecli faked
// where this worker starts them, as src/test.ts has them from no one. Its step fails; with
// PHONE_RUN_DIES, the App is gone in it, and it waits till the case's time is up.
import childProcess, { type ChildProcess } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import { appendFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { PassThrough } from 'node:stream'
import { Device } from '@mobilewright/core'
import type { MobilewrightDriver } from '@mobilewright/protocol'
import { ExecFailed } from '../../src/engine/ios-app.ts'
import { mobilecliBinary } from '../../src/engine/mobilewright.ts'
import { type CaseFunction, declareCase, deviceFixture, playwright } from '../../src/test.ts'
import { FakeDriver, node, screenOf } from './fake-driver.ts'
import { APP, iphone, PHONE, phoneExec } from './fake-iphone.ts'

/** The test's: where to write the command lines, and a mobilecli that only listens */
const lines = process.env.PHONE_RUN_LINES!
const listener = process.env.PHONE_RUN_LISTENER!

const driver = new FakeDriver(screenOf(node({ text: 'Alpha' })))
const device = new Device(driver as unknown as MobilewrightDriver)
await device.connect({ platform: 'ios', deviceId: PHONE, deviceType: 'real' } as Parameters<
  Device['connect']
>[0])
// The iPhone's address on its tunnel: this Mac's there, the one a forward listens at, is ::1
const phone = iphone()
// With PHONE_RUN_STUCK, mobilecli's agent runs and does not get ready in the step, as on "Code", till
// turtle ends it: before turtle wraps the driver's calls
const call = driver.call.bind(driver)
driver.call = async (method, params) => {
  if (phone.agentRuns) {
    throw new Error(
      `failed to start agent on device ${PHONE}: failed to wait for agent: timed out waiting for ` +
        'DeviceKit agent to be ready',
    )
  }
  return call(method, params)
}
const { exec } = phoneExec(phone, {
  [`device info details --device ${PHONE}`]: { connectionProperties: { tunnelIPAddress: '::9' } },
})

/** A process that was never started, with the fake iPhone's answer */
function answered(file: string, args: readonly string[]): ChildProcess {
  const [stdout, stderr] = [new PassThrough(), new PassThrough()]
  const child = Object.assign(new EventEmitter(), {
    stdout,
    stderr,
    unref: () => child,
    kill: () => true,
  })
  const end = (status: number, out: string, said = '') => {
    stdout.end(out)
    stderr.end(said)
    setTimeout(() => child.emit('close', status), 5)
  }
  exec(file, args).then(
    (out) => {
      if (args.includes('launch')) driver.bringToFront(APP)
      end(0, out)
    },
    (error: ExecFailed) => end(1, error.stdout, error.said),
  )
  return child as unknown as ChildProcess
}

const { spawn } = childProcess
let listening: ChildProcess | undefined
const faked = (file: string, args: readonly string[], options: object) => {
  if (file !== 'xcrun' && file !== mobilecliBinary()) return spawn(file, args, options)
  appendFileSync(lines, `${[file === 'xcrun' ? file : 'mobilecli', ...args].join(' ')}\n`)
  if (args[1] === 'logs') return (listening = spawn(listener, args, options))
  return answered(file === 'xcrun' ? file : 'mobilecli', args)
}
childProcess.spawn = faked as typeof spawn
syncBuiltinESMExports()

const onPhone = playwright.extend({
  device: async ({}, use) => deviceFixture({ device }, use),
})
const body: CaseFunction = async ({ app, step }) => {
  await app.launch()
  await step(1, async () => {
    // The App logs meanwhile: this worker has heard it as this has
    await once(listening!.stdout!, 'data')
    if (process.env.PHONE_RUN_STUCK) {
      phone.agentRuns = true
      await driver.call('device.apps.foreground')
    }
    if (process.env.PHONE_RUN_DIES) {
      phone.pid = undefined
      await new Promise(() => {})
    }
    throw new Error('it is not there')
  })
}
declareCase(onPhone as never, process.env.TURTLE_CASES_DIR, 'DEMO-RUN', body)
