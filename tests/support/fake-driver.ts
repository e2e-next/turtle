// A Mobilewright driver that plays synthetic trees back, so that the engine is tested against
// Mobilewright's own Device, Screen and Locator rather than mocks of them. Read n returns the nth
// tree given, and the last one from then on. Every other call is recorded and does nothing, save
// what a test makes a tap do, a launch, which brings the App to the foreground, and a listing of
// the devices, which lists the ones a test gives.
import { Device } from '@mobilewright/core'
import type { DeviceInfo, MobilewrightDriver } from '@mobilewright/protocol'
import type { ViewNode } from '../../src/engine/types.ts'

export class FakeDriver {
  /** Reads of the view tree, which is what a dump costs on a device */
  reads = 0
  /** The calls other than reads, in order, as [method, ...arguments] */
  readonly calls: unknown[][] = []
  /** What a tap does to the screen: show() the screen behind a dialog, say */
  onTap: (() => void) | undefined
  /** What a swipe does to the screen: show() the next screen of a list, say */
  onSwipe: (() => void) | undefined
  /** What typing does to the screen: show() it with the keyboard put away, say */
  onFill: (() => void) | undefined
  /** What connect() was given */
  connected: { platform?: string; deviceId?: string; deviceType?: string } | undefined
  /** The device's type, as Mobilewright's driver keeps it once connected */
  session: { deviceType?: string } | undefined
  /** Reads of the App in front */
  foregroundReads = 0
  /** The devices listDevices() lists */
  devices: DeviceInfo[] = []
  /** The screen's size, as mobilecli's device info gives it: pixels on Android, points on iOS */
  screenSize = { width: 1080, height: 2400, scale: 1 }
  /** Reads of the screen's size, mobilecli's device info */
  sizeReads = 0
  /** mobilecli's raw dump, as its RPC answers device.dump.ui in the raw format; reads of it counted */
  rawData: unknown = undefined
  rawReads = 0
  #trees: ViewNode[][]
  /** The App launched last, which Mobilewright waits to see in the foreground */
  #foreground = ''
  #activity: string | undefined

  constructor(...trees: ViewNode[][]) {
    this.#trees = trees
  }

  /** The trees the next reads return, as after the screen changed */
  show(...trees: ViewNode[][]): void {
    this.#trees = trees
  }

  async getViewHierarchy(): Promise<ViewNode[]> {
    this.reads += 1
    return (this.#trees.length > 1 ? this.#trees.shift() : this.#trees[0]) ?? []
  }

  async connect(config: { platform: 'ios' | 'android'; deviceId?: string; deviceType?: string }) {
    this.connected = config
    this.session = { deviceType: config.deviceType }
    return { deviceId: config.deviceId ?? 'emulator-5554', platform: config.platform }
  }

  async disconnect() {
    this.calls.push(['disconnect'])
  }

  async listDevices(opts?: { platform?: string }) {
    return this.devices.filter(
      ({ platform }) => opts?.platform === undefined || platform === opts.platform,
    )
  }

  async tap(x: number, y: number) {
    this.calls.push(['tap', x, y])
    this.onTap?.()
  }

  async longPress(x: number, y: number, duration?: number) {
    this.calls.push(['longPress', x, y, duration])
  }

  async fill(text: string) {
    this.calls.push(['fill', text])
    this.onFill?.()
  }

  async swipe(direction: string, opts?: object) {
    this.calls.push(['swipe', direction, opts])
    this.onSwipe?.()
  }

  async pressButton(button: string) {
    this.calls.push(['pressButton', button])
  }

  async screenshot(opts?: object) {
    this.calls.push(['screenshot', opts])
    return Buffer.from('png')
  }

  async getScreenSize() {
    this.sizeReads += 1
    return this.screenSize
  }

  async launchApp(bundleId: string, opts?: object) {
    this.calls.push(['launchApp', bundleId, opts])
    this.#foreground = bundleId
  }

  async terminateApp(bundleId: string) {
    this.calls.push(['terminateApp', bundleId])
  }

  async getForegroundApp() {
    this.foregroundReads += 1
    return { bundleId: this.#foreground }
  }

  /** The App in front from now on, as one simctl launched is, and what of it */
  bringToFront(bundleId: string, activity?: string): void {
    this.#foreground = bundleId
    this.#activity = activity
  }

  /** mobilecli's RPC, as Mobilewright's driver makes it: the App in front as mobilecli says it, the
   *  raw dump a test gives, and iOS's double tap */
  async call(method: string, params?: { format?: string }) {
    if (method === 'device.io.doubletap') {
      this.calls.push([method, params])
      return {}
    }
    if (method === 'device.dump.ui' && params?.format === 'raw' && this.rawData !== undefined) {
      this.rawReads += 1
      return { rawData: this.rawData }
    }
    if (method !== 'device.apps.foreground') throw new Error(`no fake of ${method}`)
    this.foregroundReads += 1
    return { packageName: this.#foreground, activity: this.#activity }
  }

  async openUrl(url: string) {
    this.calls.push(['openUrl', url])
  }
}

/** A connected Mobilewright Device on a fake driver. Polls and the stability check go without
 *  pauses, and an element that never shows fails after 1 s rather than 5 */
export function fakeDevice(
  ...trees: ViewNode[][]
): Promise<{ driver: FakeDriver; device: Device }> {
  return fakeDeviceOn('android', ...trees)
}

/** The same on the platform: an iOS simulator's, say, which the façade treats as iOS */
export async function fakeDeviceOn(
  platform: 'android' | 'ios',
  ...trees: ViewNode[][]
): Promise<{ driver: FakeDriver; device: Device }> {
  const driver = new FakeDriver(...trees)
  const device = new Device(driver as unknown as MobilewrightDriver, {
    locatorDefaults: { timeout: 1000, pollInterval: 0, stabilityDelay: 0 },
  })
  await device.connect({
    platform,
    deviceType: platform === 'ios' ? 'simulator' : 'emulator',
  } as Parameters<Device['connect']>[0])
  return { driver, device }
}

/** A synthetic node: visible, enabled, 100 by 40 at the origin, no children, save what is given */
export function node(fields: Partial<ViewNode>): ViewNode {
  return {
    type: 'android.widget.TextView',
    isVisible: true,
    isEnabled: true,
    bounds: { x: 0, y: 0, width: 100, height: 40 },
    children: [],
    ...fields,
  }
}

/** A screen: one full-screen root holding the nodes */
export function screenOf(...children: ViewNode[]): ViewNode[] {
  const bounds = { x: 0, y: 0, width: 1080, height: 2400 }
  return [node({ type: 'android.widget.FrameLayout', bounds, children })]
}
